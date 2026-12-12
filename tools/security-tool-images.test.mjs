import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  deployedSecurityImage, imageTag, readRunContract, readSecurityPolicy, resolveRunContract
} from "./security-tool-images.mjs";
import { temporaryDirectory } from "./temporary-directory.mjs";

const digest = "a".repeat(64);
const compose = (tag) => [
  "services:",
  "  zap:",
  `    image: zaproxy/zap-stable:2.17.1@sha256:${digest}`,
  "  schemathesis:",
  `    image: schemathesis/schemathesis:${tag}@sha256:${digest}`,
  "  k6-abuse:",
  "    image: grafana/k6:2.4.0",
  ""
].join("\n");

function tree(tag, contract, policy) {
  const root = temporaryDirectory("security-tool-images-");
  mkdirSync(join(root, "deploy"));
  mkdirSync(join(root, "security"));
  writeFileSync(join(root, "deploy", "compose.security.yaml"), compose(tag));
  if (contract) writeFileSync(join(root, "security", "run-contract.json"), JSON.stringify(contract));
  if (policy) writeFileSync(join(root, "security", "openapi-fuzz-policy.json"), JSON.stringify(policy));
  return root;
}

test("given a Compose service pinned by digest, when its image is read, then the pin and its tag come back", () => {
  // when
  const image = deployedSecurityImage("schemathesis", compose("v4.35.2"));

  // then
  assert.equal(image, `schemathesis/schemathesis:v4.35.2@sha256:${digest}`);
  assert.equal(imageTag(image), "v4.35.2");
  assert.equal(imageTag(`registry.example.org:5000/zap:2.18.0@sha256:${digest}`), "2.18.0");
});

test("given a service that is missing or not pinned by digest, when its image is read, then the refusal names it", () => {
  // when / then
  assert.throws(() => deployedSecurityImage("k6-abuse", compose("v4.35.2")), /k6-abuse service/);
  assert.throws(() => deployedSecurityImage("absent", compose("v4.35.2")), /absent service/);
});

test("given a contract tool that names an image service, when the contract is resolved, then it carries that image's tag", () => {
  // given
  const contract = { schemaVersion: 1, tools: [
    { id: "target-identity", version: "1.0.0", testIds: [] },
    { id: "openapi-fuzzer", imageService: "schemathesis", testIds: ["CSA-API-001"] }
  ] };

  // when
  const resolved = resolveRunContract(contract, compose("v4.36.0"));

  // then
  assert.deepEqual(resolved.tools, [
    { id: "target-identity", version: "1.0.0", testIds: [] },
    { id: "openapi-fuzzer", version: "v4.36.0", testIds: ["CSA-API-001"] }
  ]);
  assert.deepEqual(Object.keys(resolved.tools[1]), ["id", "version", "testIds"],
    "the gate compares tool identities as serialized JSON, so the resolved key order is fixed");
});

test("given an older contract that still names its versions, when it is resolved, then it is unchanged", () => {
  // given
  const contract = { schemaVersion: 1, tools: [{ id: "openapi-fuzzer", version: "v4.34.4", testIds: [] }] };

  // when / then
  assert.deepEqual(resolveRunContract(contract, null), contract);
});

test("given two trees with different Compose pins, when each contract file is read, then each resolves against its own tree", () => {
  // given
  const contract = { schemaVersion: 1, tools: [{ id: "openapi-fuzzer", imageService: "schemathesis", testIds: [] }] };
  const base = tree("v4.35.2", contract);
  const candidate = tree("v4.36.0", contract);

  // when
  const versions = [base, candidate].map((root) =>
    readRunContract(join(root, "security", "run-contract.json")).tools[0].version);

  // then
  assert.deepEqual(versions, ["v4.35.2", "v4.36.0"]);
});

test("given a policy without an image, when it is read, then the Compose pin of its service is added", () => {
  // given
  const root = tree("v4.36.0", null, { schemaVersion: 1, maxExamples: 3 });

  // when
  const policy = readSecurityPolicy("openapi-fuzz-policy.json", "schemathesis", root);

  // then
  assert.equal(policy.image, `schemathesis/schemathesis:v4.36.0@sha256:${digest}`);
  assert.equal(policy.maxExamples, 3);
});

test("given a policy that still names an image, when it is read, then it is refused as a second pin", () => {
  // given
  const root = tree("v4.36.0", null, { schemaVersion: 1, image: "schemathesis/schemathesis:v4.35.2" });

  // when / then
  assert.throws(() => readSecurityPolicy("openapi-fuzz-policy.json", "schemathesis", root),
    /names its own image/);
});

test("given the repository, when every scanner policy is read, then it runs the image Compose pins", () => {
  // given
  const pinned = (service) => deployedSecurityImage(service,
    readFileSync(new URL("../deploy/compose.security.yaml", import.meta.url), "utf8"));

  // when / then
  for (const [file, service] of [["zap-authenticated-policy.json", "zap"], ["openapi-fuzz-policy.json", "schemathesis"],
    ["resource-abuse-policy.json", "k6-abuse"]]) {
    assert.equal(readSecurityPolicy(file, service).image, pinned(service), `${file} runs the ${service} pin`);
  }
});
