import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

function source(path) {
  return readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");
}

test("given a deployment pull request, when CI plans tooling, then archive, handbook and recipe drift block it", () => {
  // given
  const build = source("../.github/workflows/build.yml");
  const toolingStart = build.indexOf("\n  tooling:");
  const toolingEnd = build.indexOf("\n  clock-shift:");
  assert.ok(toolingStart >= 0 && toolingEnd > toolingStart, "the build workflow must keep its tooling job");
  const tooling = build.slice(toolingStart, toolingEnd);
  const manifest = JSON.parse(source("../ci/tool-profile-manifest.json"));
  const toolTests = manifest.entries.filter((entry) => entry.test).map((entry) => entry.path);

  // when / then
  assert.match(tooling, /name: Check generated deployment recipes for drift/);
  assert.match(tooling, /node tools\/deployment-handbook\.mjs[\s\S]+--check/);
  assert.match(tooling, /--site-english site\/en\/generated-operator-recipes\.md/);
  assert.match(tooling, /run: npm run test:tools/);
  for (const path of ["tools/deployment-archive.test.mjs", "tools/deployment-recipes.test.mjs"]) {
    assert.ok(toolTests.includes(path), `${path} must run with the repository tooling`);
  }
  assert.doesNotMatch(tooling, /node --test/, "the tooling job runs each tool test once, through test:tools");
});

test("given a release candidate archive, when release qualification starts, then every recipe reads that exact archive", () => {
  // given
  const candidate = source("../.github/workflows/release-candidate.yml");
  const qualification = candidate.slice(candidate.indexOf("\n  qualify:"), candidate.indexOf("\n  gates:"));

  // when / then
  assert.match(qualification, /needs: \[select, archive, image\]/);
  assert.match(qualification, /name: deployment-archive/);
  assert.match(qualification, /deployment-qualification\.mjs --inspect-archive/);
  assert.match(qualification, /--recipes standard,full-self-hosted,existing-infrastructure,funnel/);
  assert.match(qualification,
    /IMAGE: ghcr\.io\/\$\{\{ github\.repository \}\}@\$\{\{ needs\.image\.outputs\.digest \}\}/);
  assert.match(qualification, /--image "\$IMAGE"/);
  assert.match(qualification, /courtside\.uat-smoke\.mjs --confirm courtside-uat/);
});

test("given the self-hosted mail recipe, when a release is cut, then its controlled Stalwart journey blocks publication", () => {
  // given
  const candidate = source("../.github/workflows/release-candidate.yml");
  const gates = source("../.github/workflows/release-gates.yml");

  // when / then
  assert.match(gates, /\n  mail:\n    runs-on: ubuntu-latest/);
  assert.match(gates, /node tools\/courtside\.mail-smoke\.mjs/);
  assert.match(candidate, /\n  gates:\n    needs: \[select, release-build, image, archive, qualify\]/);
  assert.match(candidate, /archive-artifact: deployment-archive/);
  assert.match(candidate, /\n  evidence:\n    needs: \[select, release-build, image, archive, qualify, gates, security-record\]/);
});

test("given main or nightly qualification, when the image is exercised, then a candidate archive is inspected on both architectures", () => {
  // given
  const build = source("../.github/workflows/build.yml");
  const nightly = source("../.github/workflows/nightly-image.yml");
  const archiveJob = nightly.match(/\n  archive:\n([\s\S]+?)\n  qualify:/)?.[1] ?? "";
  const qualifyJob = nightly.match(/\n  qualify:\n([\s\S]+?)\n  publish:/)?.[1] ?? "";
  const uploadedArtifact = archiveJob.match(
    /uses: actions\/upload-artifact@[a-f0-9]{40}[\s\S]+?name: ([^\n]+)/)?.[1];
  const downloadedArtifact = qualifyJob.match(
    /uses: actions\/download-artifact@[a-f0-9]{40}[\s\S]+?name: ([^\n]+)/)?.[1];

  // when / then
  assert.match(build, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(nightly, /version=.*-nightly\.\$\{GITHUB_RUN_ID\}/);
  assert.match(nightly, /name: nightly-deployment-archive/);
  assert.match(nightly, /--workflow nightly-image\.yml[\s\\]+--ref "\$GITHUB_REF"/);
  assert.match(nightly, /uses: actions\/upload-artifact@[a-f0-9]{40}/);
  assert.match(nightly, /uses: actions\/download-artifact@[a-f0-9]{40}[\s\S]+name: nightly-deployment-archive/);
  assert.equal(downloadedArtifact, uploadedArtifact);
  assert.match(nightly, /deployment-qualification\.mjs --inspect-archive/);
  assert.match(nightly, /--recipes standard,full-self-hosted,existing-infrastructure,funnel/);
  assert.match(nightly, /architecture: amd64[\s\S]+architecture: arm64/);
});

test("given release-relevant deployment qualification, when PostgreSQL changes major, then the installed nightly upgrade blocks publication", () => {
  // given
  const workflows = [source("../.github/workflows/release-candidate.yml"),
    source("../.github/workflows/nightly-image.yml")];

  // when / then
  for (const workflow of workflows) {
    const qualification = workflow.match(/\n  qualify:\n([\s\S]+?)\n  (?:gates|mail|publish):/)?.[1] ?? "";
    assert.match(qualification,
      /uses: actions\/checkout@[a-f0-9]{40}[\s\S]+?fetch-depth: 0/);
    assert.match(qualification,
      /name: Upgrade installed PostgreSQL 17 and 18 releases through the shipped launcher/);
    assert.match(qualification, /if: matrix\.architecture == 'amd64'/);
    assert.match(qualification,
      /node tools\/installed-upgrade-smoke\.mjs[\s\S]+--confirm installed-postgresql-upgrade/);
    assert.match(qualification, /build\/installed-database-upgrade/);
  }
});
