import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertExactEvidenceLists, compareSecurityToolRuns, comparisonSummary, exhaustedAuthorizationBudget,
  exhaustedAuthorizationRemark, unacknowledgedFindings, untoleratedBaseFailures } from "./security-tool-comparison.mjs";
import { requiredPassiveCheckIds, zapImage } from "./security-passive-deployment.mjs";
import { openApiFuzzPolicy } from "./security-openapi-fuzz.mjs";
import { temporaryDirectory } from "./temporary-directory.mjs";
import { readRunContract } from "./security-tool-images.mjs";

const fingerprint = (character) => `sha256:${character.repeat(64)}`;
const contractPath = new URL("../security/run-contract.json", import.meta.url);
const catalogPath = new URL("../security/assessment-catalog.json", import.meta.url);
const contract = readRunContract(fileURLToPath(contractPath));
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const selectedTests = contract.selectedTests.filter((testId) =>
  catalog.tests.some((entry) => entry.id === testId && entry.profile === "active"));
const tools = contract.tools.filter((tool) => tool.id === "target-identity"
  || tool.testIds.some((testId) => selectedTests.includes(testId)));
const evidenceNames = ["authenticated-zap.json", "openapi-fuzz.json", "authorization-matrix.json"];

const deployedCompose = readFileSync(new URL("../deploy/compose.security.yaml", import.meta.url), "utf8");
const scannerImages = { "authenticated-zap.json": zapImage, "openapi-fuzz.json": openApiFuzzPolicy.image };

function writeEvidence(directory, name, evidence) {
  const image = scannerImages[name];
  writeFileSync(join(directory, name), JSON.stringify(image === undefined ? evidence : { image, ...evidence }));
}

function runtimeRoot(root, name) {
  const runtime = join(root, name);
  for (const directory of ["security", "tools", "deploy", "frontend"]) {
    mkdirSync(join(runtime, directory), { recursive: true });
  }
  for (const path of ["pom.xml", "deploy/Caddyfile.security",
    "frontend/package.json", "frontend/package-lock.json", "tools/courtside.mjs"]) {
    writeFileSync(join(runtime, path), path);
  }
  writeFileSync(join(runtime, "deploy/compose.security.yaml"), deployedCompose);
  const schema = {
    $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", additionalProperties: false,
    required: ["outcome", "candidates"], properties: {
      image: { type: "string" },
      outcome: { enum: ["passed", "failed", "incomplete"] },
      operations: { type: "array" },
      candidates: { type: "array", items: { type: "object", additionalProperties: false,
        required: ["fingerprint"], properties: { fingerprint: { type: "string", pattern: "^sha256:[a-f0-9]{64}$" } } } }
    }
  };
  for (const name of ["authenticated-zap", "openapi-fuzz", "authorization"]) {
    writeFileSync(join(runtime, "security", `${name}-evidence.schema.json`), JSON.stringify(schema));
  }
  return runtime;
}

function runFixture(root, name, overrides = {}) {
  const directory = join(root, name);
  const evidence = join(directory, "evidence");
  mkdirSync(evidence, { recursive: true });
  const manifest = {
    schemaVersion: 1,
    runId: `compare-${name}`,
    attempt: 1,
    status: "finished",
    outcome: "incomplete",
    profile: "active",
    target: "https://127.0.0.1:8443",
    environment: "SECURITY",
    application: { imageDigest: fingerprint("a"), commit: "b".repeat(40) },
    targetFingerprint: fingerprint("c"),
    seedFingerprint: fingerprint("d"),
    instanceFingerprint: fingerprint("e"),
    catalogVersion: catalog.catalogVersion,
    tools,
    selectedTests,
    budgets: contract.profiles.active,
    startedAt: "2026-08-22T00:00:00.000Z",
    finishedAt: "2026-08-22T00:01:00.000Z",
    toolResults: tools.map(({ id, version }) => ({ id, version, outcome: id === "target-identity" ? "passed" : "incomplete" })),
    reason: "Candidate findings require triage",
    usage: { requests: 1, generatedDataMegabytes: 0, evidenceBytes: 100 },
    ...overrides
  };
  const manifestPath = join(directory, "manifest.json");
  writeFileSync(manifestPath, JSON.stringify(manifest));
  for (const evidenceName of evidenceNames) {
    writeEvidence(evidence, evidenceName, ({ outcome: "incomplete",
      candidates: [{ fingerprint: fingerprint("7") }] }));
  }
  return { manifest: manifestPath, evidence };
}

test("given paired immutable runs, when comparing a tool update, then new findings and provenance remain bound", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const base = runFixture(root, "base");
  const candidate = runFixture(root, "candidate");
  writeEvidence(base.evidence, "authenticated-zap.json", ({ outcome: "incomplete", candidates: [{ fingerprint: fingerprint("f") }] }));
  writeEvidence(candidate.evidence, "authenticated-zap.json", ({ outcome: "incomplete", candidates: [{ fingerprint: fingerprint("9") }] }));

  // when
  const comparison = compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40),
    candidateContract: contractPath, candidateCatalog: catalogPath
  });

  // then
  assert.deepEqual(comparison.newFindings, [fingerprint("9")]);
  assert.deepEqual(comparison.resolvedFindings, [fingerprint("f")]);
  assert.equal(comparison.baseRef, "2".repeat(40));
  assert.match(comparison.candidate.runtimeDigest, /^[a-f0-9]{64}$/);
  assert.deepEqual(comparison.base.toolResults.map(({ outcome }) => outcome).toSorted(),
    ["incomplete", "incomplete", "incomplete", "passed"]);
});

test("given an unattributed incomplete baseline, when the candidate passes, then the repair can be compared", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const base = runFixture(root, "base", {
    toolResults: tools.map(({ id, version }) => ({ id, version,
      outcome: id === "openapi-fuzzer" ? "incomplete" : "passed" }))
  });
  const candidate = runFixture(root, "candidate", {
    outcome: "passed", reason: null,
    toolResults: tools.map(({ id, version }) => ({ id, version, outcome: "passed" }))
  });
  for (const evidenceName of evidenceNames) {
    writeEvidence(base.evidence, evidenceName, ({
      outcome: evidenceName === "openapi-fuzz.json" ? "incomplete" : "passed", candidates: []
    }));
    writeEvidence(candidate.evidence, evidenceName, ({ outcome: "passed", candidates: [] }));
  }

  // when
  const comparison = compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40), candidateContract: contractPath, candidateCatalog: catalogPath
  });

  // then
  assert.equal(comparison.base.outcome, "incomplete");
  assert.equal(comparison.candidate.outcome, "passed");
  assert.deepEqual(comparison.newFindings, []);
  assert.deepEqual(comparison.resolvedFindings, []);
});

test("given an unattributed incomplete baseline, when the candidate stays incomplete, then comparison fails closed", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const base = runFixture(root, "base");
  const candidate = runFixture(root, "candidate");
  writeEvidence(base.evidence, "openapi-fuzz.json", ({ outcome: "incomplete", candidates: [] }));
  writeEvidence(candidate.evidence, "openapi-fuzz.json", ({ outcome: "incomplete", candidates: [],
      operations: [{ operationId: "uploadClubLogo", method: "POST", path: "/api/admin/config/logo",
        outcomes: [{ mode: "negative", outcome: "incomplete", observation: "candidate-requires-triage" }] }] }));

  // when / then
  assert.throws(() => compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40), candidateContract: contractPath, candidateCatalog: catalogPath
  }), /POST \/api\/admin\/config\/logo negative\/candidate-requires-triage/);
});

test("given runs for different fixtures or incomplete tool evidence, when comparing them, then the report fails closed", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const base = runFixture(root, "base");
  const otherFixture = runFixture(root, "other", { seedFingerprint: fingerprint("8") });
  const missingTool = runFixture(root, "missing", { toolResults: [] });
  const wrongTool = runFixture(root, "wrong", {
    toolResults: [{ id: "different-tool", version: "1.0.0", outcome: "incomplete" }]
  });
  const failedCandidate = runFixture(root, "failed", {
    outcome: "failed",
    toolResults: tools.map(({ id, version }) => ({ id, version, outcome: id === "openapi-fuzzer" ? "failed" : "passed" }))
  });
  writeEvidence(failedCandidate.evidence, "authenticated-zap.json", ({ outcome: "passed" }));
  writeEvidence(failedCandidate.evidence, "openapi-fuzz.json", ({ outcome: "failed" }));
  writeEvidence(failedCandidate.evidence, "authorization-matrix.json", ({ outcome: "passed" }));
  const invalidEvidence = runFixture(root, "invalid-evidence");
  writeEvidence(invalidEvidence.evidence, "openapi-fuzz.json", ({ outcome: "incomplete", candidates: [{ fingerprint: fingerprint("7") }], rawResponse: "secret" }));
  const input = {
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateEvidence: otherFixture.evidence,
    candidateRef: "b".repeat(40), candidateContract: contractPath, candidateCatalog: catalogPath
  };

  // when / then
  assert.throws(() => compareSecurityToolRuns({ ...input, candidateManifest: otherFixture.manifest }));
  assert.throws(() => compareSecurityToolRuns({
    ...input, candidateManifest: missingTool.manifest, candidateEvidence: missingTool.evidence
  }), /Candidate findings require triage/);
  assert.throws(() => compareSecurityToolRuns({
    ...input, candidateManifest: wrongTool.manifest, candidateEvidence: wrongTool.evidence
  }));
  assert.throws(() => compareSecurityToolRuns({
    ...input, candidateManifest: failedCandidate.manifest, candidateEvidence: failedCandidate.evidence
  }));
  assert.throws(() => compareSecurityToolRuns({
    ...input, candidateManifest: invalidEvidence.manifest, candidateEvidence: invalidEvidence.evidence
  }));
});

test("given a run that assessed another revision's application, when comparing, then the report fails closed", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const elsewhere = { imageDigest: fingerprint("a"), commit: "7".repeat(40) };
  const base = runFixture(root, "base", { application: elsewhere });
  const candidate = runFixture(root, "candidate", { application: elsewhere });

  // when / then — the constant both runs share has to be the revision being merged, not just equal
  assert.throws(() => compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40),
    candidateContract: contractPath, candidateCatalog: catalogPath
  }), /application of the candidate revision/);
});

test("given runs that assessed the base revision's application, when comparing, then the report fails closed", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const beforeTheChange = { imageDigest: fingerprint("a"), commit: "2".repeat(40) };
  const base = runFixture(root, "base", { application: beforeTheChange });
  const candidate = runFixture(root, "candidate", { application: beforeTheChange });

  // when / then — a tool that detects what this branch repairs can never pass against the
  // application it repairs, so the application both runs share is the one being merged.
  assert.throws(() => compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40),
    candidateContract: contractPath, candidateCatalog: catalogPath
  }), /application of the candidate revision/);
});

// A base toolchain that finishes and does not pass is the one judgement in the pair the branch did
// not write itself, so tolerating it is a named decision rather than a rule that always applies.
test("given a base toolchain that failed, when nobody named it, then the difference is reported", () => {
  // given
  const failedThere = { base: { toolResults: [
    { id: "authenticated-zap", version: "2.17.0", outcome: "passed" },
    { id: "authorization-matrix", version: "1.0.0", outcome: "failed" }] } };

  // when / then
  assert.deepEqual(untoleratedBaseFailures(failedThere, { toleratedBaseFailures: [] }),
    ["authorization-matrix"]);
  assert.deepEqual(untoleratedBaseFailures(failedThere, {}), ["authorization-matrix"]);
  assert.deepEqual(untoleratedBaseFailures(failedThere,
    { toleratedBaseFailures: ["authorization-matrix"] }), []);
});

test("given a candidate toolchain that failed, when the base names it, then the toleration does not reach it", () => {
  // given
  const failedHere = {
    base: { toolResults: [{ id: "authorization-matrix", version: "1.0.0", outcome: "passed" }] },
    candidate: { toolResults: [{ id: "authorization-matrix", version: "1.0.0", outcome: "failed" }] }
  };

  // when / then — the candidate's own failure is fatal in the comparator and nothing here softens it
  assert.deepEqual(untoleratedBaseFailures(failedHere,
    { toleratedBaseFailures: ["authorization-matrix"] }), []);
});

test("given a finding difference the acknowledgement does not name, when comparing, then it is reported", () => {
  // given
  const comparison = { newFindings: [fingerprint("9")], resolvedFindings: [fingerprint("f")] };

  // when / then — a difference is the point of the run, so it has to be seen before it passes
  assert.deepEqual(unacknowledgedFindings(comparison, { acknowledged: [fingerprint("9")] }),
    [fingerprint("f")]);
  assert.deepEqual(unacknowledgedFindings(comparison,
    { acknowledged: [fingerprint("f"), fingerprint("9")] }), []);
  assert.deepEqual(unacknowledgedFindings(
    { newFindings: [], resolvedFindings: [] }, { acknowledged: [] }), []);
});

test("given a comparison, when summarising it, then the constant, both toolchains and both outcomes are named", () => {
  // when
  const summary = comparisonSummary({
    baseRef: "2".repeat(40), candidateRef: "b".repeat(40),
    base: { outcome: "failed", findingFingerprints: [fingerprint("1"), fingerprint("2")] },
    candidate: { outcome: "passed", findingFingerprints: [fingerprint("1"), fingerprint("2"),
      fingerprint("3"), fingerprint("4"), fingerprint("5")] },
    newFindings: [fingerprint("9")], resolvedFindings: []
  });

  // then — the artifact nobody downloads is why this exists
  assert.match(summary, new RegExp(`assessed the application of .${"b".repeat(40)}`));
  assert.match(summary, new RegExp("2".repeat(40)));
  assert.match(summary, new RegExp(`New findings: .${fingerprint("9")}`));
  assert.match(summary, /Resolved findings: none/);
  // A base run the comparison tolerates is silent unless the summary says it fell.
  assert.match(summary, /base toolchain ended failed/);
  assert.match(summary, /candidate toolchain ended passed/);
  // Weakening a tool and the surface it reads together removes a finding from both legs at once,
  // so the difference stays empty and only these two counts show the corpus shrinking.
  assert.match(summary, /base toolchain produced 2 finding fingerprints, the candidate 5/);
});

// The parser pairs tokens positionally, so an argument whose value is missing silently takes the
// next option as its value and the comparison runs against a path nobody passed.
test("given an option where a value belongs, when the comparator starts, then it refuses the run", () => {
  // given
  const names = ["base-root", "base-manifest", "base-evidence", "base-ref", "base-contract", "base-catalog",
    "candidate-root", "candidate-manifest", "candidate-evidence",
    "candidate-ref", "candidate-contract", "candidate-catalog", "output"];
  const args = names.flatMap((name) => [`--${name}`, name === "output" ? "--sneaky" : name]);

  // when / then
  const failure = spawnSync(process.execPath,
    [new URL("./security-tool-comparison.mjs", import.meta.url).pathname, ...args],
    { encoding: "utf8" });
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /required arguments are missing/);
});

function exhaustedRun(root, name, { reason = exhaustedAuthorizationBudget, missing = "authorization-matrix",
  others = "passed" } = {}) {
  const run = runFixture(root, name, { outcome: "incomplete", reason,
    toolResults: tools.filter(({ id }) => id !== missing).map(({ id, version }) => ({ id, version,
      outcome: id === "target-identity" ? "passed" : others })) });
  rmSync(join(run.evidence, { "authorization-matrix": "authorization-matrix.json",
    "openapi-fuzzer": "openapi-fuzz.json" }[missing]));
  for (const evidenceName of readdirSync(run.evidence)) {
    writeEvidence(run.evidence, evidenceName, ({ outcome: others,
      candidates: others === "passed" ? [] : [{ fingerprint: fingerprint("7") }] }));
  }
  return run;
}

function passingRun(root, name, matrixOutcome = "passed") {
  const run = runFixture(root, name, { outcome: matrixOutcome, reason: null,
    toolResults: tools.map(({ id, version }) => ({ id, version,
      outcome: id === "authorization-matrix" ? matrixOutcome : "passed" })) });
  for (const evidenceName of evidenceNames) {
    const matrix = evidenceName === "authorization-matrix.json";
    writeEvidence(run.evidence, evidenceName, ({ outcome: matrix ? matrixOutcome : "passed",
      candidates: matrix ? [{ fingerprint: fingerprint("8") }] : [] }));
  }
  return run;
}

function comparePair(root, base, candidate) {
  return compareSecurityToolRuns({
    baseRoot: runtimeRoot(root, "base-runtime"), baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot: runtimeRoot(root, "candidate-runtime"), candidateManifest: candidate.manifest,
    candidateEvidence: candidate.evidence, candidateRef: "b".repeat(40),
    candidateContract: contractPath, candidateCatalog: catalogPath
  });
}

test("given a base toolchain that ran out of authorization requests on the candidate's contract, when the candidate's matrix passes, then the matrix is recorded as not comparable and the rest is compared", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = exhaustedRun(root, "base");
  const candidate = passingRun(root, "candidate");

  // when
  const comparison = comparePair(root, base, candidate);

  // then
  assert.deepEqual(comparison.notComparable, [{ tool: "authorization-matrix", reason: exhaustedAuthorizationRemark }]);
  assert.deepEqual(comparison.newFindings, [], "a matrix the base never ran contributes no difference");
  assert.match(comparisonSummary(comparison), /`authorization-matrix`: not comparable: base exhausted its request budget/);
});

test("given a base run that lost its matrix for any other reason, when comparing, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = exhaustedRun(root, "base", { reason: "The authorization suite has no remaining request budget" });
  const candidate = passingRun(root, "candidate");

  // when / then
  assert.throws(() => comparePair(root, base, candidate), /both runs must retain every tool result/);
});

test("given a base run that lost a tool other than the matrix, when its reason names the exhausted budget, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = exhaustedRun(root, "base", { missing: "openapi-fuzzer" });
  const candidate = passingRun(root, "candidate");

  // when / then
  assert.throws(() => comparePair(root, base, candidate), /both runs must retain every tool result/);
});

test("given an exhausted base beside another tool that did not pass, when comparing, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = exhaustedRun(root, "base", { others: "incomplete" });
  const candidate = passingRun(root, "candidate");

  // when / then
  assert.throws(() => comparePair(root, base, candidate), /both runs must retain every tool result/);
});

test("given a candidate that lost its matrix to the same exhausted budget, when comparing, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = passingRun(root, "base");
  const candidate = exhaustedRun(root, "candidate");

  // when / then
  assert.throws(() => comparePair(root, base, candidate), /both runs must retain every tool result/);
});

test("given an exhausted base and a candidate matrix that did not pass, when comparing, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const base = exhaustedRun(root, "base");
  const candidate = passingRun(root, "candidate", "incomplete");

  // when / then
  assert.throws(() => comparePair(root, base, candidate), /requires the candidate's matrix to pass/);
});

test("given ZAP evidence that lost a role its policy names, when the runs are compared, then the comparison refuses it", () => {
  // given
  const root = temporaryDirectory("courtside-tool-comparison-");
  const baseRoot = runtimeRoot(root, "base-runtime");
  const candidateRoot = runtimeRoot(root, "candidate-runtime");
  const roles = ["MEMBER", "ADMIN"];
  for (const runtime of [baseRoot, candidateRoot]) {
    writeFileSync(join(runtime, "security", "zap-authenticated-policy.json"), JSON.stringify({ roles }));
    writeFileSync(join(runtime, "security", "authenticated-zap-evidence.schema.json"), JSON.stringify({
      $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
      required: ["outcome", "candidates", "roles"], properties: {
        outcome: { enum: ["passed", "failed", "incomplete"] }, candidates: { type: "array" },
        roles: { type: "array", minItems: 1 } } }));
  }
  const base = runFixture(root, "base");
  const candidate = runFixture(root, "candidate");
  const zap = (covered) => JSON.stringify({ image: zapImage, outcome: "incomplete",
    candidates: [{ fingerprint: fingerprint("7") }], roles: covered.map((role) => ({ role, outcome: "passed" })) });
  writeFileSync(join(base.evidence, "authenticated-zap.json"), zap(roles));
  writeFileSync(join(candidate.evidence, "authenticated-zap.json"), zap(roles.slice(1)));
  const compare = () => compareSecurityToolRuns({
    baseRoot, baseManifest: base.manifest, baseEvidence: base.evidence,
    baseRef: "2".repeat(40), baseContract: contractPath, baseCatalog: catalogPath,
    candidateRoot, candidateManifest: candidate.manifest, candidateEvidence: candidate.evidence,
    candidateRef: "b".repeat(40), candidateContract: contractPath, candidateCatalog: catalogPath
  });

  // when / then
  assert.throws(compare, /does not cover exactly the roles its policy names/);
  writeFileSync(join(candidate.evidence, "authenticated-zap.json"), zap(roles));
  assert.doesNotThrow(compare);
});

test("given passive evidence that lost one of its checks, when its lists are read against its runtime, then it is refused", () => {
  // given
  const repository = fileURLToPath(new URL("..", import.meta.url));
  const complete = { checks: requiredPassiveCheckIds.map((id) => ({ id })), zap: { image: zapImage } };
  const shortened = { checks: complete.checks.slice(1) };

  // when / then
  assert.doesNotThrow(() => assertExactEvidenceLists(repository, "passive-deployment", complete));
  assert.throws(() => assertExactEvidenceLists(repository, "passive-deployment", shortened),
    /does not cover exactly its required checks/);
});

test("given evidence from a scanner its tree's Compose file does not pin, when its lists are read, then it is refused", () => {
  // given
  const repository = fileURLToPath(new URL("..", import.meta.url));
  const foreign = (image) => image.replace(/:[\w.-]+@/, ":9.9.9@");
  const passive = { checks: requiredPassiveCheckIds.map((id) => ({ id })), zap: { image: foreign(zapImage) } };
  const fuzz = { image: foreign(openApiFuzzPolicy.image) };

  // when / then
  assert.throws(() => assertExactEvidenceLists(repository, "passive-deployment", passive), /another scanner image/);
  assert.throws(() => assertExactEvidenceLists(repository, "openapi-fuzzer", fuzz), /another scanner image/);
  assert.doesNotThrow(() => assertExactEvidenceLists(repository, "openapi-fuzzer", { image: openApiFuzzPolicy.image }));
});
