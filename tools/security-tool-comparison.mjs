import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deployedSecurityImage, readRunContract, securityComposeFile } from "./security-tool-images.mjs";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const Ajv = require("ajv/dist/2020").default;
const manifestSchema = JSON.parse(readFileSync(new URL("../security/run-manifest.schema.json", import.meta.url), "utf8"));
const contractSchema = JSON.parse(readFileSync(new URL("../security/run-contract.schema.json", import.meta.url), "utf8"));
const comparisonSchema = JSON.parse(readFileSync(new URL("../security/tool-update-comparison.schema.json", import.meta.url), "utf8"));
const manifestAjv = new Ajv({ strict: true, strictRequired: false, allErrors: true });
manifestAjv.addSchema(contractSchema);
const validateManifest = manifestAjv.compile(manifestSchema);
const comparisonAjv = new Ajv({ strict: true, allErrors: true });
const validateComparison = comparisonAjv.compile(comparisonSchema);

function digest(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function runtimeFiles(root) {
  const security = readdirSync(join(root, "security")).map((name) => `security/${name}`);
  const tools = readdirSync(join(root, "tools"))
    .filter((name) => name.startsWith("security-") && !name.includes(".test.") && /\.(?:mjs|py)$/.test(name))
    .map((name) => `tools/${name}`);
  return ["pom.xml", "deploy/compose.security.yaml", "deploy/Caddyfile.security", "frontend/package.json",
    "frontend/package-lock.json", "tools/courtside.mjs", ...security, ...tools];
}

function runtimeDigest(root, otherRoot) {
  const files = [...new Set([...runtimeFiles(root), ...runtimeFiles(otherRoot)])].toSorted();
  const bytes = files.map((path) => {
    const location = join(root, path);
    return `${path}\0${existsSync(location) ? readFileSync(location, "utf8") : "<missing>"}\0`;
  }).join("");
  return createHash("sha256").update(bytes).digest("hex");
}

function fail(message) {
  throw new Error(`Invalid security tool comparison: ${message}`);
}

function fingerprints(directory, excluded = []) {
  const values = new Set();
  for (const name of readdirSync(directory).filter((entry) => entry.endsWith(".json") && !excluded.includes(entry))) {
    const evidence = JSON.parse(readFileSync(join(directory, name), "utf8"));
    for (const candidate of evidence.candidates ?? []) {
      if (typeof candidate?.fingerprint !== "string") fail(`${name} contains an invalid candidate fingerprint`);
      values.add(candidate.fingerprint);
    }
  }
  return [...values].toSorted();
}

const evidenceFiles = {
  "passive-deployment": "passive-deployment.json",
  "authenticated-zap": "authenticated-zap.json",
  "openapi-fuzzer": "openapi-fuzz.json",
  "authorization-matrix": "authorization-matrix.json",
  "resource-abuse": "resource-abuse.json"
};
const evidenceSchemas = {
  "passive-deployment": "passive-deployment-evidence.schema.json",
  "authenticated-zap": "authenticated-zap-evidence.schema.json",
  "openapi-fuzzer": "openapi-fuzz-evidence.schema.json",
  "authorization-matrix": "authorization-evidence.schema.json",
  "resource-abuse": "resource-abuse-evidence.schema.json"
};

function validateEvidence(root, toolId, evidence) {
  const ajv = new Ajv({ strict: true, strictRequired: false, allErrors: true });
  const lifecycle = join(root, "security", "finding-lifecycle.schema.json");
  if (existsSync(lifecycle)) ajv.addSchema(JSON.parse(readFileSync(lifecycle, "utf8")));
  const schema = JSON.parse(readFileSync(join(root, "security", evidenceSchemas[toolId]), "utf8"));
  const validate = ajv.compile(schema);
  if (!validate(evidence)) fail(`${toolId} evidence violates its runtime schema: ${JSON.stringify(validate.errors)}`);
  assertExactEvidenceLists(root, toolId, evidence);
}

const scannerServices = {
  "passive-deployment": "zap", "authenticated-zap": "zap", "openapi-fuzzer": "schemathesis", "resource-abuse": "k6-abuse"
};

// The schemas leave list lengths open so they need no upkeep; the exact lists come from the same root.
export function assertExactEvidenceLists(root, toolId, evidence) {
  const sorted = (values) => JSON.stringify([...values].toSorted());
  const zapPolicy = join(root, "security", "zap-authenticated-policy.json");
  if (toolId === "authenticated-zap" && existsSync(zapPolicy)
      && sorted(JSON.parse(readFileSync(zapPolicy, "utf8")).roles)
        !== sorted((evidence.roles ?? []).map(({ role }) => role))) {
    fail("authenticated-zap evidence does not cover exactly the roles its policy names");
  }
  const passiveModule = join(root, "tools", "security-passive-deployment.mjs");
  if (toolId === "passive-deployment" && existsSync(passiveModule)
      && sorted(createRequire(import.meta.url)(passiveModule).requiredPassiveCheckIds)
        !== sorted((evidence.checks ?? []).map(({ id }) => id))) {
    fail("passive-deployment evidence does not cover exactly its required checks");
  }
  const service = scannerServices[toolId];
  const compose = securityComposeFile(root);
  if (service !== undefined && existsSync(compose)) {
    const image = toolId === "passive-deployment" ? evidence.zap?.image : evidence.image;
    if (image !== deployedSecurityImage(service, readFileSync(compose, "utf8"))) {
      fail(`${toolId} evidence names another scanner image than its tree's Compose file pins`);
    }
  }
}

function expectedPlan(contractPath, catalogPath, profile) {
  const contract = readRunContract(contractPath);
  const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
  const selectedTests = contract.selectedTests.filter((testId) =>
    catalog.tests.some((entry) => entry.id === testId && entry.profile === profile));
  const tools = contract.tools.filter((tool) => tool.id === "target-identity"
    || tool.testIds.some((testId) => selectedTests.includes(testId)));
  return { catalogVersion: catalog.catalogVersion, budgets: contract.profiles[profile], selectedTests, tools };
}

// A refusal that names only the missing candidate leaves its reader looking for which of the six
// routes to an incomplete result actually produced it.
function incompleteCases(evidence) {
  const incomplete = ({ outcome }) => outcome === "incomplete";
  const cases = [
    ...(evidence.operations ?? []).flatMap((operation) => (operation.outcomes ?? []).filter(incomplete)
      .map(({ mode, observation }) => `${operation.method} ${operation.path} ${mode}/${observation}`)),
    ...(evidence.inputCases ?? []).filter(incomplete).map(({ id, observation }) => `input ${id}/${observation}`),
    ...(evidence.importCases ?? []).filter(incomplete).map(({ id, observation }) => `import ${id}/${observation}`),
    ...(evidence.mutationCases ?? []).filter(incomplete)
      .map(({ method, path, observation }) => `mutation ${method} ${path}/${observation}`)
  ];
  return cases.length === 0 ? "none, so the outcome disagrees with every case it was drawn from" : cases.join(", ");
}

export const exhaustedAuthorizationBudget = "The authorization request budget was exceeded";
export const exhaustedAuthorizationRemark = "not comparable: base exhausted its request budget";

// A base toolchain that split its budget before the matrix was planned can run out on the
// candidate's contract; only that one result may be missing, and only when the rest passed.
function exhaustedAuthorizationOnly(manifest) {
  const missing = manifest.tools.filter((tool) => !manifest.toolResults.some((result) => result.id === tool.id));
  return manifest.reason === exhaustedAuthorizationBudget
    && missing.length === 1 && missing[0].id === "authorization-matrix"
    && manifest.toolResults.every(({ outcome }) => outcome === "passed");
}

function normalizeRun(root, manifestPath, evidenceDirectory, runtimeDigest, contractPath, catalogPath,
  allowUnattributedIncomplete = false, allowExhaustedAuthorization = false) {
  const bytes = readFileSync(manifestPath, "utf8");
  const manifest = JSON.parse(bytes);
  if (!validateManifest(manifest)) fail(JSON.stringify(validateManifest.errors));
  if (manifest.status !== "finished" || manifest.finishedAt === null) fail("both runs must be finished");
  if (manifest.attempt !== 1) fail("both runs must be first attempts");
  const expected = expectedPlan(contractPath, catalogPath, manifest.profile);
  for (const property of ["catalogVersion", "budgets", "selectedTests", "tools"]) {
    if (JSON.stringify(manifest[property]) !== JSON.stringify(expected[property])) {
      fail(`${property} differs from the runtime contract and catalog`);
    }
  }
  const authorizationExhausted = manifest.toolResults.length !== manifest.tools.length
    && allowExhaustedAuthorization && exhaustedAuthorizationOnly(manifest);
  if (manifest.toolResults.length !== manifest.tools.length && !authorizationExhausted) {
    fail(`both runs must retain every tool result, and this run ended with: ${manifest.reason ?? "no reason"}`);
  }
  const retainedTools = manifest.tools.filter(({ id }) => !(authorizationExhausted && id === "authorization-matrix"));
  for (const tool of retainedTools) {
    const results = manifest.toolResults.filter((result) => result.id === tool.id && result.version === tool.version);
    if (results.length !== 1) fail("each planned tool must have one result with the planned version");
  }
  const expectedEvidence = retainedTools.filter(({ id }) => id !== "target-identity")
    .map(({ id }) => evidenceFiles[id] ?? fail(`no evidence contract is registered for ${id}`)).toSorted();
  const actualEvidence = readdirSync(evidenceDirectory).filter((name) => name.endsWith(".json")).toSorted();
  if (JSON.stringify(actualEvidence) !== JSON.stringify(expectedEvidence)) {
    fail("evidence files differ from the executed tool set");
  }
  let unattributedIncomplete = false;
  for (const result of manifest.toolResults) {
    if (result.id === "target-identity") {
      if (result.outcome !== "passed") fail("target identity must pass in both runs");
      continue;
    }
    const evidence = JSON.parse(readFileSync(join(evidenceDirectory, evidenceFiles[result.id]), "utf8"));
    validateEvidence(root, result.id, evidence);
    if (evidence.outcome !== result.outcome) fail(`${result.id} evidence outcome differs from its tool result`);
    if (result.outcome === "incomplete" && (!Array.isArray(evidence.candidates) || evidence.candidates.length === 0)
        && !allowUnattributedIncomplete) {
      fail(`${result.id} is incomplete without retained finding candidates,`
        + ` and the cases that ended incomplete are: ${incompleteCases(evidence)}`);
    }
    if (result.outcome === "incomplete" && evidence.candidates.length === 0) unattributedIncomplete = true;
  }
  const toolOutcomes = manifest.toolResults.map(({ outcome }) => outcome);
  const expectedOutcome = authorizationExhausted ? "incomplete" : toolOutcomes.includes("failed") ? "failed"
    : toolOutcomes.includes("incomplete") ? "incomplete" : "passed";
  if (manifest.outcome !== expectedOutcome) fail("run outcome differs from its tool outcomes");
  const startedAt = Date.parse(manifest.startedAt);
  const finishedAt = Date.parse(manifest.finishedAt);
  if (!Number.isFinite(startedAt) || !Number.isFinite(finishedAt) || finishedAt < startedAt) fail("run chronology is invalid");
  return {
    unattributedIncomplete,
    authorizationExhausted,
    identity: {
      profile: manifest.profile,
      application: manifest.application,
      seedFingerprint: manifest.seedFingerprint
    },
    result: {
      runId: manifest.runId,
      attempt: manifest.attempt,
      manifestDigest: digest(bytes),
      runtimeDigest,
      catalogVersion: manifest.catalogVersion,
      tools: manifest.tools,
      selectedTests: manifest.selectedTests,
      outcome: manifest.outcome,
      toolResults: manifest.toolResults,
      durationMilliseconds: finishedAt - startedAt,
      findingFingerprints: fingerprints(evidenceDirectory)
    }
  };
}

function difference(candidate, base) {
  const known = new Set(base);
  return candidate.filter((value) => !known.has(value)).toSorted();
}

export function compareSecurityToolRuns(input) {
  const baseRuntimeDigest = runtimeDigest(input.baseRoot, input.candidateRoot);
  const candidateRuntimeDigest = runtimeDigest(input.candidateRoot, input.baseRoot);
  const base = normalizeRun(input.baseRoot, input.baseManifest, input.baseEvidence, baseRuntimeDigest,
    input.baseContract, input.baseCatalog, true, true);
  const candidate = normalizeRun(input.candidateRoot, input.candidateManifest, input.candidateEvidence, candidateRuntimeDigest,
    input.candidateContract, input.candidateCatalog);
  if (!["active", "destructive"].includes(base.identity.profile) || base.identity.profile !== candidate.identity.profile) {
    fail("paired runs must use the same active or destructive profile");
  }
  if (JSON.stringify(base.identity.application) !== JSON.stringify(candidate.identity.application)
      || base.identity.seedFingerprint !== candidate.identity.seedFingerprint) {
    fail("paired runs must assess the same application and synthetic fixture");
  }
  // One application under both toolchains is what makes a finding difference attributable to the
  // tools; it is the candidate's, because a tool detecting what this branch repairs must pass.
  if (base.identity.application.commit !== input.candidateRef
      || candidate.identity.application.commit !== input.candidateRef) {
    fail("both runs must assess the application of the candidate revision");
  }
  if (candidate.result.outcome === "failed") fail("the candidate runtime produced a failed assessment");
  if (base.unattributedIncomplete && candidate.result.outcome !== "passed") {
    fail("an incomplete baseline without finding candidates requires a passing candidate runtime");
  }
  const candidateMatrix = candidate.result.toolResults.find(({ id }) => id === "authorization-matrix");
  if (base.authorizationExhausted && candidateMatrix?.outcome !== "passed") {
    fail("a baseline that exhausted its authorization budget requires the candidate's matrix to pass");
  }
  const comparable = base.authorizationExhausted
    ? fingerprints(input.candidateEvidence, [evidenceFiles["authorization-matrix"]])
    : candidate.result.findingFingerprints;
  const comparison = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    baseRef: input.baseRef,
    candidateRef: input.candidateRef,
    profile: base.identity.profile,
    application: base.identity.application,
    seedFingerprint: base.identity.seedFingerprint,
    base: base.result,
    candidate: candidate.result,
    newFindings: difference(comparable, base.result.findingFingerprints),
    resolvedFindings: difference(base.result.findingFingerprints, comparable),
    ...(base.authorizationExhausted
      ? { notComparable: [{ tool: "authorization-matrix", reason: exhaustedAuthorizationRemark }] } : {})
  };
  if (!validateComparison(comparison)) fail(JSON.stringify(validateComparison.errors));
  return comparison;
}

// The run exists to produce this difference, so it has to be seen before the branch passes. An
// The base toolchain is the one judgement in the pair a branch did not write, so its failure is
// tolerated only where somebody named the tool it came from.
export function untoleratedBaseFailures(comparison, acknowledgement) {
  const tolerated = new Set(acknowledgement?.toleratedBaseFailures ?? []);
  return (comparison.base?.toolResults ?? [])
    .filter(({ outcome }) => outcome === "failed")
    .map(({ id }) => id)
    .filter((id) => !tolerated.has(id))
    .toSorted();
}

// acknowledgement names the fingerprints somebody looked at, and it is read in the pull request.
export function unacknowledgedFindings(comparison, acknowledgement) {
  const acknowledged = new Set(acknowledgement?.acknowledged ?? []);
  return [...comparison.newFindings, ...comparison.resolvedFindings]
    .filter((finding) => !acknowledged.has(finding)).toSorted();
}

export function comparisonSummary(comparison) {
  const named = (findings) => findings.length === 0
    ? "none" : findings.map((finding) => `\`${finding}\``).join(", ");
  return [
    "## Security tool update comparison",
    "",
    `Both runs assessed the application of \`${comparison.candidateRef}\`.`,
    `The tools came from \`${comparison.baseRef}\` and from \`${comparison.candidateRef}\`.`,
    "",
    `The base toolchain ended ${comparison.base.outcome}`
      + ` and the candidate toolchain ended ${comparison.candidate.outcome}.`,
    `The base toolchain produced ${comparison.base.findingFingerprints.length} finding fingerprints,`
      + ` the candidate ${comparison.candidate.findingFingerprints.length}.`,
    "",
    `New findings: ${named(comparison.newFindings)}`,
    `Resolved findings: ${named(comparison.resolvedFindings)}`,
    ...(comparison.notComparable ?? []).map(({ tool, reason }) => `\`${tool}\`: ${reason}`),
    ""
  ].join("\n");
}

function parseArguments(args) {
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    if (String(args[index]).startsWith("--")) values[String(args[index]).slice(2)] = args[index + 1];
  }
  const required = ["base-root", "base-manifest", "base-evidence", "base-ref", "base-contract", "base-catalog",
    "candidate-root", "candidate-manifest", "candidate-evidence",
    "candidate-ref", "candidate-contract", "candidate-catalog", "output"];
  if (args.length !== required.length * 2
      || required.some((name) => !values[name] || String(values[name]).startsWith("--"))) {
    fail("required arguments are missing");
  }
  return values;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const values = parseArguments(process.argv.slice(2));
    const comparison = compareSecurityToolRuns({
      baseRoot: values["base-root"],
      baseManifest: values["base-manifest"],
      baseEvidence: values["base-evidence"],
      baseRef: values["base-ref"],
      baseContract: values["base-contract"],
      baseCatalog: values["base-catalog"],
      candidateRoot: values["candidate-root"],
      candidateManifest: values["candidate-manifest"],
      candidateEvidence: values["candidate-evidence"],
      candidateRef: values["candidate-ref"],
      candidateContract: values["candidate-contract"],
      candidateCatalog: values["candidate-catalog"]
    });
    writeFileSync(values.output, `${JSON.stringify(comparison, null, 2)}\n`, { mode: 0o600 });
  } catch (failure) {
    process.stderr.write(`${failure.message}\n`);
    process.exitCode = 1;
  }
}
