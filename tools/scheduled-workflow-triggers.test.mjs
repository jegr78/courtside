import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");
const workflow = (name) => yaml.load(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8"));

const inputs = {
  "security-assessment.yml": ["deploy/compose.security.yaml", "deploy/Caddyfile.security*", "security/**",
    "tools/security-*"],
  "lighthouse.yml": ["lighthouse/**", "tools/courtside.lighthouse.mjs", "deploy/compose.browser.yaml",
    "tools/browser-cache.mjs", "frontend/e2e/browser-cache.ts", ".github/actions/browser-cache/**"]
};

for (const [name, paths] of Object.entries(inputs)) {
  test(`given ${name}, when a pull request changes what it checks, then it runs there and keeps its manual dispatch`, () => {
    // given
    const triggers = workflow(name).on;

    // then
    assert.ok(triggers.workflow_dispatch !== undefined, `${name} keeps its manual dispatch`);
    for (const path of [...paths, `.github/workflows/${name}`]) {
      assert.ok(triggers.pull_request?.paths?.includes(path),
        `${name} runs on a pull request that changes ${path}, which only a dispatch exercised before`);
    }
  });
}

test("given the security assessment on a pull request, when it runs, then it takes the safe profile and attests nothing", () => {
  // given
  const assessment = workflow("security-assessment.yml");

  // then
  assert.equal(assessment.jobs.assessment.env.PROFILE,
    "${{ github.event_name == 'workflow_dispatch' && inputs.profile || 'safe' }}");
  assert.match(assessment.jobs["attest-evidence"].if, /github\.event_name != 'pull_request'/,
    "a pull request token cannot write attestations, so the job would turn every such pull request red");
  assert.match(assessment.concurrency.group, /github\.event_name == 'pull_request'/,
    "a pull request does not queue behind the scheduled assessment");
});

test("given Lighthouse on a pull request, when it runs, then it measures the nightly fixtures", () => {
  // given
  const lighthouse = workflow("lighthouse.yml");
  const text = JSON.stringify(lighthouse.jobs);

  // then
  assert.match(text, /inputs\.fixtures-image \|\| 'ghcr\.io\/jegr78\/courtside:booking-seed-nightly'/);
});
