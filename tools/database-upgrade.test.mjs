import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  selectRepositoryDigest,
  publishedTags,
  emptyOriginNotice,
  gitHistory,
  modifiedUpgradeInputs,
  changedUpgradeInputs,
  lineReleaseOrigins,
  nextReleaseOrigins,
  nightlyUpgradeOrigins,
  pullOrigin,
  previousReleaseTag,
  releaseUpgradeOrigins,
  selectUpgradeOrigins,
  unexplainedChanges,
  originFixture,
  originVerification
} from "./courtside.upgrade-smoke.mjs";
import { retainedNightlyCount } from "./nightly-image-retention.mjs";

const candidateWorkflow = readFileSync(
  fileURLToPath(new URL("../.github/workflows/release-candidate.yml", import.meta.url)),
  "utf8"
);
const gatesWorkflow = readFileSync(
  fileURLToPath(new URL("../.github/workflows/release-gates.yml", import.meta.url)),
  "utf8"
);
const upgradeCompose = readFileSync(
  fileURLToPath(new URL("../deploy/compose.upgrade.yaml", import.meta.url)),
  "utf8"
);
const upgradeRunner = readFileSync(
  fileURLToPath(new URL("./courtside.upgrade-smoke.mjs", import.meta.url)),
  "utf8"
);

test("given patch and minor releases, when selecting upgrade origins, then the latest of each is retained", () => {
  // given
  const tags = ["v0.1.0", "v0.1.1", "v0.2.0", "v0.2.1"];

  // when
  const origins = selectUpgradeOrigins("v0.3.0", tags);

  // then
  assert.deepEqual(origins, ["v0.2.1"]);
});

// A club that ran a candidate has migrated its database, so the release it is a candidate for has
// to upgrade from it.
test("given candidates for this release, when selecting upgrade origins, then every one of them is an origin",
  () => {
    // given
    const tags = ["v0.2.1", "v0.3.0-alpha.1", "v0.3.0-rc.1", "v0.3.0-rc.2"];

    // when
    const origins = selectUpgradeOrigins("v0.3.0", tags);

    // then
    assert.deepEqual(origins, ["v0.2.1", "v0.3.0-alpha.1", "v0.3.0-rc.1", "v0.3.0-rc.2"]);
  });

test("given a candidate as the release, when selecting upgrade origins, then only what precedes it counts",
  () => {
    // given
    const tags = ["v0.2.1", "v0.3.0-rc.1", "v0.3.0-rc.2", "v0.3.0"];

    // when
    const origins = selectUpgradeOrigins("v0.3.0-rc.2", tags);

    // then
    assert.deepEqual(origins, ["v0.2.1", "v0.3.0-rc.1"]);
  });

test("given candidates of another line, when selecting upgrade origins, then they are not origins", () => {
  // given
  const tags = ["v0.2.1", "v0.2.2-rc.1", "v0.4.0-rc.1"];

  // when
  const origins = selectUpgradeOrigins("v0.3.0", tags);

  // then
  assert.deepEqual(origins, ["v0.2.1"]);
});

test("given candidates numbered past nine, when ordering them, then ten follows nine rather than one", () => {
  // given
  const tags = ["v0.2.1", "v0.3.0-rc.2", "v0.3.0-rc.10", "v0.3.0-rc"];

  // when
  const origins = selectUpgradeOrigins("v0.3.0", tags);

  // then
  assert.deepEqual(origins, ["v0.2.1", "v0.3.0-rc", "v0.3.0-rc.2", "v0.3.0-rc.10"]);
});

test("given several patches in the current line, when selecting origins, then patch and previous minor differ", () => {
  // given
  const tags = ["v0.1.1", "v0.2.0", "v0.2.1", "v0.3.0", "v0.3.1"];

  // when
  const origins = selectUpgradeOrigins("v0.3.2", tags);

  // then
  assert.deepEqual(origins, ["v0.3.1", "v0.2.1"]);
});

// Semantic versioning forbids a leading zero, and accepting one would offer the same version twice
// as two origins that only differ in how they were written.
test("given a version written with a leading zero, when selecting upgrade origins, then it is not one", () => {
  // when / then
  assert.deepEqual(selectUpgradeOrigins("v0.3.0", ["v0.2.1", "v0.3.0-rc.01", "v0.3.0-rc.1"]),
    ["v0.2.1", "v0.3.0-rc.1"]);
  assert.throws(() => selectUpgradeOrigins("v01.2.3", []), /not a semantic version/);
  assert.throws(() => selectUpgradeOrigins("v0.3.0-rc.01", []), /not a semantic version/);
});

test("given only candidates before the first release, when selecting origins, then nothing is an upgrade origin",
  () => {
    // when / then
    assert.deepEqual(selectUpgradeOrigins("v0.1.0", []), []);
    assert.deepEqual(selectUpgradeOrigins("v0.1.0", ["v0.1.0-rc.1", "v0.1.0-rc.2"]), [],
      "a candidate schema is not frozen before the first release");
    assert.deepEqual(selectUpgradeOrigins("v0.1.0-rc.4", ["v0.1.0-rc.3"]), []);
  });

test("given the first release of a major, when selecting origins, then the preceding major remains covered",
  () => {
    // given
    const tags = ["v0.8.0", "v0.9.1", "v0.10.0-rc.1", "v1.0.0-rc.1"];

    // when
    const origins = selectUpgradeOrigins("v1.0.0", tags);

    // then
    assert.deepEqual(origins, ["v0.9.1", "v1.0.0-rc.1"]);
  });

test("given the version main records, when a pull request proves its migrations, then the next release's origins are used",
  () => {
    // when / then
    assert.deepEqual(nextReleaseOrigins("0.1.0", ["v0.1.0-rc.12", "v0.1.0"]), ["v0.1.0"],
      "after a release, main carries the next line, which upgrades from that release");
    assert.deepEqual(nextReleaseOrigins("0.2.0-rc.1", ["v0.1.0", "v0.2.0-rc.1"]), ["v0.1.0", "v0.2.0-rc.1"],
      "a published candidate of the line in progress is an origin of its next candidate");
    assert.deepEqual(nextReleaseOrigins("0.2.0", ["v0.1.0", "v0.2.0-rc.1", "v0.2.0"]), ["v0.2.0"],
      "a club is expected to reach the latest release before the next line");
    assert.deepEqual(nextReleaseOrigins("0.1.0-rc.3", ["v0.1.0-rc.2", "v0.1.0-rc.3"]), [],
      "before the first release no schema is frozen");
    assert.throws(() => nextReleaseOrigins("0.2", []), /not a semantic version/);
  });

test("given a release branch, when its next patch resolves origins, then the line's published releases are used", () => {
  // when / then
  assert.deepEqual(lineReleaseOrigins("0.1.0", ["v0.1.0-rc.12", "v0.1.0", "v0.2.0-rc.1"]), ["v0.1.0"],
    "0.1.1 upgrades from the release its branch was cut from, not from main's next candidate");
  assert.deepEqual(lineReleaseOrigins("0.1.1", ["v0.1.0", "v0.1.1", "v0.2.0-rc.1"]), ["v0.1.1"],
    "the next patch upgrades from the latest patch of its line");
  assert.throws(() => lineReleaseOrigins("0.2.0-rc.1", ["v0.1.0"]), /records released versions only/,
    "a branch recording a candidate is not a release branch");
});

test("given a pull request, when it changes a migration, then the next release's published origins prove it", () => {
  // given
  const tool = fileURLToPath(new URL("./courtside.upgrade-smoke.mjs", import.meta.url));
  const origins = (base, candidate) => JSON.parse(execFileSync(process.execPath,
    [tool, "--pull-request-origins", "jegr78/courtside", base, candidate, JSON.stringify(["v0.1.0-rc.12", "v0.1.0"])],
    { encoding: "utf8" }));
  const recorded = JSON.parse(readFileSync(new URL("../.release-please-manifest.json", import.meta.url), "utf8"))["."];
  const expected = nextReleaseOrigins(recorded, ["v0.1.0-rc.12", "v0.1.0"])
    .map((tag) => ({ ref: tag, image: `ghcr.io/jegr78/courtside:${tag.slice(1)}` }));

  // when / then
  assert.ok(expected.length > 0, "a published release exists, so a migration change has an origin");
  assert.deepEqual(origins("70a77fbd^", "70a77fbd"), expected, "70a77fbd modified a migration");
  assert.deepEqual(origins("028d158a^", "028d158a"), expected, "028d158a only added a migration, the one legal change after a release");
  assert.deepEqual(origins("b7645f0a^", "b7645f0a"), [], "a change that touches no migration needs no published origin");
});

test("given a pull request, when the gates resolve upgrade origins, then published origins join the nightly one", () => {
  // given
  const gates = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml").load(gatesWorkflow);
  const resolve = gates.jobs["upgrade-origins"].steps.find((step) => step.id === "resolve");

  // when / then
  assert.equal(resolve.env.GH_TOKEN, "${{ github.token }}", "the published releases are read through the API");
  assert.match(resolve.run, /if \[ -n "\$UPGRADE_BASE" \]; then[\s\S]+node tools\/published-release-tags\.mjs[\s\S]+--pull-request-origins "\$GITHUB_REPOSITORY" "\$UPGRADE_BASE" "\$SOURCE_COMMIT" "\$published"/);
  assert.match(resolve.run, /\$nightly \+ \$proven/, "a published origin is added to the nightly one, never instead of it");
  assert.ok(resolve.run.indexOf("--pull-request-origins") < resolve.run.indexOf(`if [ "$origins" = '[]' ]`),
    "a migration change with a published origin is no empty-origin notice");
});

// A tag whose run never reached publish names no image, so an origin resolved from it would pull
// something that does not exist and block the whole line.
test("given a release that was drafted or never published, when reading the tags, then it is not one", () => {
  // given
  const releases = [
    { tag_name: "v0.2.0", draft: false },
    { tag_name: "v0.3.0-rc.1", draft: false },
    { tag_name: "v0.3.0", draft: true }
  ];

  // when / then
  assert.deepEqual(publishedTags(releases), ["v0.2.0", "v0.3.0-rc.1"]);
  assert.deepEqual(publishedTags([]), []);
});

test("given the published releases, when anchoring the upgrade notes, then a candidate is never the anchor",
  () => {
    // when / then
    assert.equal(previousReleaseTag("v0.3.0", ["v0.2.0", "v0.2.1", "v0.3.0-rc.2"]), "v0.2.1");
    assert.equal(previousReleaseTag("v0.3.0-rc.2", ["v0.2.1", "v0.3.0-rc.1"]), "v0.2.1");
    assert.equal(previousReleaseTag("v0.1.0", ["v0.1.0-rc.1"]), null);
    assert.equal(previousReleaseTag("v0.1.0", []), null);
  });

test("given repository digests, when resolving an origin, then only the expected repository is accepted", () => {
  // given
  const digests = [
    "ghcr.io/example/other@sha256:bbbb",
    "ghcr.io/example/courtside@sha256:aaaa"
  ];

  // when / then
  assert.equal(selectRepositoryDigest("example/courtside", "v0.2.0", digests),
    "ghcr.io/example/courtside@sha256:aaaa");
  assert.throws(() => selectRepositoryDigest("example/courtside", "v0.2.0", [digests[0]]),
    /exactly one digest/);
});

test("given the upgrade verifier, when it is inspected, then representative row contents are captured", () => {
  // given
  const verification = readFileSync(fileURLToPath(new URL("../upgrade/verify.sql", import.meta.url)), "utf8");

  // when / then
  for (const checksum of [
    "personRows", "accountRows", "roleRows", "memberRows", "courtRows", "ruleSetRows", "ruleRows",
    "bookingRows", "allocationRows", "participantRows", "seriesRows", "seriesCourtRows", "sessionRows",
    "loginLimitRows", "configuration"
  ]) {
    assert.match(verification, new RegExp(`'${checksum}'`), checksum);
  }
  assert.doesNotMatch(verification, /SELECT id::text AS value/);
  assert.doesNotMatch(verification, /md5\(string_agg/);
});

test("given the proof captures whole rows, when a column is secret-sounding, then one rule redacts it", () => {
  // given
  const verification = readFileSync(fileURLToPath(new URL("../upgrade/verify.sql", import.meta.url)), "utf8");

  // when
  const rules = verification.match(/key ~\* '\([^']+\)'/g) ?? [];

  // then
  assert.equal(rules.length, 1, "the redaction must exist once, not once per captured table");
  for (const name of ["password", "secret", "token", "credential", "hash", "key"]) {
    assert.match(rules[0], new RegExp(`\\b${name}\\b`), name);
  }
  const captured = [...verification.matchAll(/SELECT '(\w+)',/g)].map((match) => match[1]);
  const served = [...verification.matchAll(/FROM redacted WHERE name = '(\w+)'/g)]
    .map((match) => match[1]);
  assert.deepEqual([...new Set(captured)].sort(), [...new Set(served)].sort(),
    "every captured table is served through the redaction, and none bypasses it");
});

test("given the restore proof, when it is produced, then it reads the same file and stays strict", () => {
  // given
  const restoreRunner = readFileSync(
    fileURLToPath(new URL("./courtside.restore-smoke.mjs", import.meta.url)), "utf8");

  // when / then
  assert.match(restoreRunner, /join\(root, "upgrade", "verify\.sql"\)/);
  assert.match(restoreRunner, /assert\.deepEqual\(after, before/);
  assert.doesNotMatch(restoreRunner, /unexplainedChanges/);
});

test("given a comparison that spans a migration, when a run makes it, then only losses fail the run", () => {
  // when / then
  assert.match(upgradeRunner, /unexplainedChanges\(JSON\.parse\(before\), JSON\.parse\(after\)\)/);
});

test("given a comparison within one schema version, when a run makes it, then nothing may be added either", () => {
  // when / then
  assert.match(upgradeRunner, /assert\.equal\(afterInterruption, before/);
  assert.match(upgradeRunner, /assert\.equal\(afterRecoveryProof, before/);
  assert.doesNotMatch(upgradeRunner, /unexplainedChanges\([^)]*afterInterruption/);
  assert.doesNotMatch(upgradeRunner, /unexplainedChanges\([^)]*afterRecoveryProof/);
});

test("given concurrent upgrade runs, when resources are named, then projects and ports are isolated", () => {
  // when / then
  assert.match(upgradeRunner, /randomBytes\(4\)/);
  assert.match(upgradeRunner, /courtside-upgrade-\$\{suffix}-\$\{runId}/);
  assert.match(upgradeCompose, /127\.0\.0\.1::8080/);
  assert.doesNotMatch(upgradeCompose, /127\.0\.0\.1:8084:8080/);
});

test("given an interrupted candidate, when the origin is recovered, then usability and unchanged data are proven", () => {
  // when / then
  assert.match(upgradeRunner, /verifyApplication\(password, publishedPort\(project, originEnvironment\), false\)/);
  assert.match(upgradeRunner, /origin usability proof changed fixture data/);
});

test("given a release candidate, when release qualification runs, then every supported database origin blocks publication", () => {
  // when / then
  assert.match(candidateWorkflow, /id: upgrade-origins/);
  assert.match(candidateWorkflow, /--release-origins "\$GITHUB_REPOSITORY"/);
  assert.match(candidateWorkflow, /upgrade-origins: \$\{\{ needs\.release-build\.outputs\.upgrade-origins \}\}/);
  assert.match(gatesWorkflow, /node tools\/courtside\.upgrade-smoke\.mjs --confirm courtside-upgrade/);
  assert.match(gatesWorkflow,
    /\n  upgrade:\n[\s\S]+?uses: \.\/\.github\/actions\/gate-image\n[\s\S]+?digest: \$\{\{ inputs\.image-digest \}\}/);
  assert.match(gatesWorkflow, /COURTSIDE_UPGRADE_CANDIDATE_IMAGE: \$\{\{ steps\.image\.outputs\.reference \}\}/);
  assert.match(gatesWorkflow, /COURTSIDE_UPGRADE_ORIGIN_IMAGE: \$\{\{ matrix\.origin\.image \}\}/);
  assert.match(candidateWorkflow, /Supported database upgrade origins/);
  assert.match(candidateWorkflow, /\n  evidence:\n    needs: \[select, release-build, image, archive, qualify, gates, security-record\]/,
    "no candidate evidence exists without the upgrade gate");
});

test("given a migration that adds a column, when comparing the proof, then the new column is not a change", () => {
  // given
  const before = { members: 2, memberRows: [{ id: "a", person_id: "p" }] };
  const after = { members: 2, memberRows: [{ id: "a", person_id: "p", started_on: "2026-01-01" }] };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), []);
});

test("given a migration that rewrites a value, when comparing the proof, then the change is reported", () => {
  // given
  const before = { memberRows: [{ id: "a", membership_type_id: "old" }] };
  const after = { memberRows: [{ id: "a", membership_type_id: "new" }] };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), ["memberRows[0].membership_type_id"]);
});

test("given a migration that drops a column, when comparing the proof, then the loss is reported", () => {
  // given
  const before = { memberRows: [{ id: "a", membership_type_id: "t" }] };
  const after = { memberRows: [{ id: "a" }] };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), ["memberRows[0].membership_type_id"]);
});

test("given a migration that loses a row, when comparing the proof, then the row count is reported", () => {
  // given
  const before = { memberRows: [{ id: "a" }, { id: "b" }] };
  const after = { memberRows: [{ id: "a" }] };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), ["memberRows: 2 rows before, 1 after"]);
});

test("given a migration that changes a count, when comparing the proof, then the count is reported", () => {
  // given
  const before = { members: 2, people: 3 };
  const after = { members: 1, people: 3 };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), ["members"]);
});

test("given a table the fixture leaves empty, when comparing the proof, then null stays null", () => {
  // given
  const before = { seriesRows: null };
  const after = { seriesRows: null };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), []);
});

test("given a proof that gains a whole entry, when comparing it, then the addition is not a change", () => {
  // given
  const before = { members: 1 };
  const after = { members: 1, membershipPeriods: 1 };

  // when / then
  assert.deepEqual(unexplainedChanges(before, after), []);
});

test("given the files a later release reads from this tag, when the tree is inspected, then both exist", () => {
  // when
  const missing = [originFixture, originVerification]
    .filter((path) => !existsSync(fileURLToPath(new URL(`../${path}`, import.meta.url))));

  // then
  assert.deepEqual(missing, [], "a later upgrade proof reads these paths from this release's tag");
});

test("given published releases, when the release names its upgrade origins, then each is checked out and pulled "
  + "by its version", () => {
  // when / then
  assert.deepEqual(releaseUpgradeOrigins("example/courtside", ["v0.1.0", "v0.2.3"]), [
    { ref: "v0.1.0", image: "ghcr.io/example/courtside:0.1.0" },
    { ref: "v0.2.3", image: "ghcr.io/example/courtside:0.2.3" }
  ]);
  assert.deepEqual(releaseUpgradeOrigins("example/courtside", []), []);
});

test("given the retained dated nightlies, when the night rehearses an upgrade, then it starts from the earliest "
  + "one whose shipped migrations the candidate still carries unchanged", () => {
    // given
    const tags = ["nightly", "nightly-20261001-91740c9", "release-candidate-5c0a946e", "nightly-20260930-2a3b6f7",
      "booking-seed-nightly-20260920-0000000", "nightly-20260930-7e6adcc", "nightly-20260929-aaaaaaa", "0.1.0"];
    const committedAt = { "91740c9": 40, "2a3b6f7": 20, "7e6adcc": 10, aaaaaaa: 5 };
    const history = { committedAt: (ref) => committedAt[ref], unchangedSince: (ref) => ref !== "aaaaaaa" };

    // when / then
    assert.deepEqual(nightlyUpgradeOrigins("example/courtside", tags, history),
      [{ ref: "7e6adcc", image: "ghcr.io/example/courtside:nightly-20260930-7e6adcc" }],
      "a migration corrected in place since aaaaaaa would fail Flyway's checksum, and 7e6adcc precedes 2a3b6f7");
    assert.deepEqual(nightlyUpgradeOrigins("example/courtside", ["nightly"], history), [],
      "without a dated nightly there is nothing to upgrade from");
  });

test("given more dated nightlies than retention keeps, when an upgrade origin is chosen, then it is one retention "
  + "will not delete during the run", () => {
    // given
    const tags = ["nightly", "nightly-candidate", "nightly-20261007-d0ba80a", "nightly-20261007-93a767d",
      "nightly-20261007-c64503f", "nightly-20261007-e28098a", "nightly-20261007-e70aad1", "nightly-20261008-0fafd2f",
      "nightly-20261008-1b088f5", "nightly-20261008-5744158", "nightly-20261008-6761d91", "nightly-20261008-69aec3f",
      "nightly-20261008-70c3f7d", "nightly-20261008-bb1c226", "booking-seed-nightly-20261007-d0ba80a"];
    const order = ["d0ba80a", "93a767d", "c64503f", "e28098a", "e70aad1", "70c3f7d", "1b088f5", "0fafd2f", "69aec3f",
      "5744158", "6761d91", "bb1c226"];
    const history = { committedAt: (ref) => order.indexOf(ref), unchangedSince: () => true };

    // when
    const [origin] = nightlyUpgradeOrigins("example/courtside", tags, history);

    // then
    assert.equal(origin.ref, order.at(-retainedNightlyCount),
      "retention deletes every dated nightly older than the newest it keeps, so the oldest of those is the "
      + "earliest origin that survives the run");
  });

test("given a commit rebuilt under a newer date, when an upgrade origin is chosen, then it is the fresh "
  + "publication retention keeps rather than the stale one", () => {
    // given
    const tags = ["nightly", "nightly-20261020-931bc00", "nightly-20261021-33fd183", "nightly-20261021-50ffed7",
      "nightly-20261021-84aaa28", "nightly-20261021-8e3acde", "nightly-20261021-931bc00", "nightly-20261021-bd8267a",
      "nightly-20261021-d139c0a"];
    const order = ["931bc00", "bd8267a", "d139c0a", "84aaa28", "33fd183", "50ffed7", "8e3acde"];
    const history = { committedAt: (ref) => order.indexOf(ref), unchangedSince: () => true };

    // when
    const [origin] = nightlyUpgradeOrigins("example/courtside", tags, history);

    // then
    assert.deepEqual(origin, { ref: "931bc00", image: "ghcr.io/example/courtside:nightly-20261021-931bc00" },
      "retention keeps the seven latest publications, and 20261020-931bc00 is the eighth");
  });

test("given the night rebuilt the oldest commit, when an upgrade origin is chosen, then the tags are ranked by "
  + "publication date as retention ranks them", () => {
    // given
    const tags = ["nightly-20261007-0000000", "nightly-20261008-1111111", "nightly-20261008-2222222",
      "nightly-20261008-3333333", "nightly-20261008-4444444", "nightly-20261008-5555555", "nightly-20261008-6666666",
      "nightly-20261009-0000000"];
    const history = { committedAt: (ref) => Number(ref[0]), unchangedSince: () => true };

    // when
    const [origin] = nightlyUpgradeOrigins("example/courtside", tags, history);

    // then
    assert.deepEqual(origin, { ref: "1111111", image: "ghcr.io/example/courtside:nightly-20261008-1111111" },
      "the rebuild is the latest publication, so 20261007-0000000 is the stale tag outside the seven");
  });

test("given the planned nightly deleted before its pull, when the upgrade pulls its origin, then it chooses "
  + "again from the tags retention left", async () => {
    // given
    const evicted = "ghcr.io/example/courtside:nightly-20261020-931bc00";
    const left = ["nightly-20261021-33fd183", "nightly-20261021-931bc00", "nightly-20261021-bd8267a"];
    const order = ["931bc00", "bd8267a", "33fd183"];
    const pulled = [];
    const pull = (image) => {
      pulled.push(image);
      if (image === evicted) throw new Error("manifest unknown");
    };
    const history = { committedAt: (ref) => order.indexOf(ref), unchangedSince: () => true };

    // when
    const origin = await pullOrigin({ ref: "931bc00", image: evicted },
      { pull, listTags: async () => left, history, repository: "example/courtside" });

    // then
    assert.deepEqual(origin, { ref: "931bc00", image: "ghcr.io/example/courtside:nightly-20261021-931bc00" },
      "the run upgrades from what the registry holds at the pull, not from what it held at resolution");
    assert.deepEqual(pulled, [evicted, origin.image]);
  });

test("given a nightly the registry still lists but refuses, when the upgrade pulls its origin, then it fails "
  + "instead of looping", async () => {
    // given
    const image = "ghcr.io/example/courtside:nightly-20261021-931bc00";
    const pull = () => { throw new Error("connection reset"); };
    const history = { committedAt: () => 0, unchangedSince: () => true };
    let listings = 0;
    const listTags = async () => {
      listings += 1;
      if (listings > 1) throw new Error("the registry was asked again for the same answer");
      return ["nightly-20261021-931bc00"];
    };

    // when / then
    await assert.rejects(pullOrigin({ ref: "931bc00", image },
      { pull, listTags, history, repository: "example/courtside" }),
    /connection reset/, "the same choice again means the registry has not deleted it, so the pull error stands");
  });

test("given a fallback nightly that fails and is chosen again, when the upgrade pulls its origin, then the error "
  + "names that nightly", async () => {
    // given
    const evicted = "ghcr.io/example/courtside:nightly-20261020-931bc00";
    const refused = "ghcr.io/example/courtside:nightly-20261021-931bc00";
    const pull = (image) => { throw new Error(image === evicted ? "manifest unknown" : `${image} refused`); };
    const history = { committedAt: () => 0, unchangedSince: () => true };

    // when / then
    await assert.rejects(pullOrigin({ ref: "931bc00", image: evicted },
      { pull, listTags: async () => ["nightly-20261021-931bc00"], history, repository: "example/courtside" }),
    { message: `${refused} refused` }, "the run reports the image that refused it, not the one retention deleted");
  });

test("given the upgrade runner, when it falls back to another nightly, then it judges it against the candidate "
  + "commit and names the run by the origin it tested", () => {
  // when / then
  assert.match(upgradeRunner, /history: gitHistory\(candidateCommit\)/);
  assert.doesNotMatch(upgradeRunner, /gitHistory\("HEAD"\)/, "the checkout may have moved on since the gate resolved");
  assert.match(gatesWorkflow, /COURTSIDE_UPGRADE_CANDIDATE_COMMIT: \$\{\{ inputs\.source-commit \}\}/);
  assert.match(upgradeRunner, /const suffix = runSuffix\(pulled\.ref\)/,
    "the build directory and compose project carry the tested origin");
  assert.match(gatesWorkflow, /id: upgrade\n/);
  assert.match(gatesWorkflow, /name: \$\{\{ inputs\.run-label \}\}-database-upgrade-\$\{\{ steps\.upgrade\.outputs\.origin \|\| matrix\.origin\.ref \}\}/,
    "the artifact is named by the origin the step tested");
});

test("given a published release origin, when its pull fails, then the error stands without a new choice",
  async () => {
    // given
    const pull = () => { throw new Error("manifest unknown"); };
    const listTags = async () => { throw new Error("a release origin is never chosen again"); };

    // when / then
    await assert.rejects(pullOrigin({ ref: "v0.2.0", image: "ghcr.io/example/courtside:0.2.0" },
      { pull, listTags, history: {}, repository: "example/courtside" }), /manifest unknown/,
    "the release a club runs is the origin, so another one would prove a different upgrade");
  });

test("given a retained nightly whose commit this checkout lacks, when an upgrade origin is chosen, then it still "
  + "holds its retention slot and is never chosen", () => {
    // given
    const tags = ["nightly-20261007-1111111", "nightly-20261007-2222222", "nightly-20261008-ffffff1",
      "nightly-20261008-3333333", "nightly-20261008-4444444", "nightly-20261008-5555555", "nightly-20261008-6666666",
      "nightly-20261008-7777777"];
    const known = { 1111111: 1, 2222222: 2, 3333333: 3, 4444444: 4, 5555555: 5, 6666666: 6, 7777777: 7 };
    const history = { committedAt: (ref) => known[ref] ?? Number.POSITIVE_INFINITY, unchangedSince: (ref) => ref in known };

    // when
    const [origin] = nightlyUpgradeOrigins("example/courtside", tags, history);

    // then
    assert.equal(origin.ref, "2222222",
      "the unknown nightly is one of the seven retention keeps, so the window ends one known commit earlier");
  });

test("given a history where a shipped migration was corrected, when git is asked, then only origins before an "
  + "addition qualify and commit time orders them", () => {
  // given
  const directory = mkdtempSync(join(tmpdir(), "courtside-upgrade-history-"));
  const git = (args, date = "2026-09-01T00:00:00Z") => execFileSync("git", args, { cwd: directory, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: "Jane Doe",
      GIT_AUTHOR_EMAIL: "jane@example.org", GIT_COMMITTER_NAME: "Jane Doe", GIT_COMMITTER_EMAIL: "jane@example.org" }
  }).trim();
  const commit = (path, content, date) => {
    mkdirSync(join(directory, path, ".."), { recursive: true });
    writeFileSync(join(directory, path), content);
    git(["add", "."], date);
    git(["commit", "-q", "-m", path], date);
    return git(["rev-parse", "--short", "HEAD"]);
  };
  const migration = "src/main/resources/db/migration";

  try {
    git(["init", "-q"]);
    const first = commit(`${migration}/V1__base.sql`, "create table a();", "2026-09-01T00:00:00Z");
    const added = commit(`${migration}/V2__more.sql`, "create table b();", "2026-09-02T00:00:00Z");
    const verified = commit("upgrade/verify.sql", "select 1;", "2026-09-03T00:00:00Z");
    const corrected = commit(`${migration}/V1__base.sql`, "create table a(id int);", "2026-09-04T00:00:00Z");

    // when
    const beforeCorrection = gitHistory(verified, directory);
    const afterCorrection = gitHistory(corrected, directory);

    // then
    assert.ok(beforeCorrection.unchangedSince(first), "a migration added later does not disqualify an origin");
    assert.ok(beforeCorrection.committedAt(first) < beforeCorrection.committedAt(added));
    assert.ok(!afterCorrection.unchangedSince(added), "Flyway would refuse V1's changed checksum");
    assert.ok(afterCorrection.unchangedSince(corrected));
    assert.ok(!afterCorrection.unchangedSince("0000000"), "a commit this checkout lacks is never an origin");
    assert.equal(afterCorrection.committedAt("0000000"), Number.POSITIVE_INFINITY,
      "a commit this checkout lacks ranks as newest instead of stopping the selection");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given a nightly before the upgrade verification read more, when git is asked, then that nightly stays an origin", () => {
  // given
  const { directory, commit, base } = upgradeHistory();
  try {
    const extended = commit("upgrade/verify.sql", "select 1; select 2;");

    // when
    const history = gitHistory(extended, directory);

    // then
    assert.ok(history.unchangedSince(base),
      "each origin's own verify.sql takes the snapshot before the upgrade, so a richer check compares what both hold");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

function upgradeHistory() {
  const directory = mkdtempSync(join(tmpdir(), "courtside-upgrade-change-"));
  const git = (args) => execFileSync("git", args, { cwd: directory, encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "Jane Doe", GIT_AUTHOR_EMAIL: "jane@example.org",
      GIT_COMMITTER_NAME: "Jane Doe", GIT_COMMITTER_EMAIL: "jane@example.org" } }).trim();
  const commit = (path, content) => {
    mkdirSync(join(directory, path, ".."), { recursive: true });
    writeFileSync(join(directory, path), content);
    git(["add", "."]);
    git(["commit", "-q", "-m", path]);
    return git(["rev-parse", "HEAD"]);
  };
  git(["init", "-q", "-b", "main"]);
  commit("upgrade/verify.sql", "select 1;");
  const base = commit("src/main/resources/db/migration/V1__base.sql", "create table a();");
  return { directory, git, commit, base };
}

test("given a change that corrects a shipped migration, when no nightly origin remains, then the gate passes with a notice", () => {
  // given
  const { directory, git, commit, base } = upgradeHistory();
  try {
    git(["switch", "-q", "-c", "change"]);
    const candidate = commit("src/main/resources/db/migration/V1__base.sql", "create table a(id int);");

    // when
    const paths = modifiedUpgradeInputs(base, candidate, directory);

    // then
    assert.deepEqual(paths, ["src/main/resources/db/migration/V1__base.sql"]);
    assert.equal(emptyOriginNotice(paths), "no comparable upgrade origin: this change modifies "
      + "src/main/resources/db/migration/V1__base.sql; the next nightly covers the upgrade");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given a change that rewrites the upgrade verification, when no nightly origin remains, then the empty origin set fails", () => {
  // given
  const { directory, git, commit, base } = upgradeHistory();
  try {
    git(["switch", "-q", "-c", "change"]);
    const candidate = commit("upgrade/verify.sql", "select 2;");

    // when
    const paths = modifiedUpgradeInputs(base, candidate, directory);

    // then
    assert.deepEqual(paths, [], "a changed verification keeps every nightly an origin, so it explains no empty set");
    assert.throws(() => emptyOriginNotice(paths), /no upgrade origin/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given a change that only adds a migration, when no nightly origin remains, then the empty origin set fails", () => {
  // given
  const { directory, git, commit, base } = upgradeHistory();
  try {
    git(["switch", "-q", "-c", "change"]);
    const candidate = commit("src/main/resources/db/migration/V2__more.sql", "create table b();");

    // when
    const paths = modifiedUpgradeInputs(base, candidate, directory);

    // then
    assert.deepEqual(paths, [], "an added migration upgrades from every nightly before it");
    assert.throws(() => emptyOriginNotice(paths), /no upgrade origin/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given a change that only adds a migration, when the pull request selects its proof, then the added file counts", () => {
  // given
  const { directory, git, commit, base } = upgradeHistory();
  try {
    git(["switch", "-q", "-c", "change"]);
    const candidate = commit("src/main/resources/db/migration/V2__more.sql", "create table b();");

    // when / then
    assert.deepEqual(changedUpgradeInputs(base, candidate, directory), ["src/main/resources/db/migration/V2__more.sql"],
      "an added migration is a migration change the published releases must prove");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given a base that corrected a migration after the change branched, when the change is read, then only its own diff counts", () => {
  // given
  const { directory, git, commit, base } = upgradeHistory();
  try {
    git(["switch", "-q", "-c", "change"]);
    const candidate = commit("src/main/resources/db/migration/V2__more.sql", "create table b();");
    git(["switch", "-q", "main"]);
    const advanced = commit("src/main/resources/db/migration/V1__base.sql", "create table a(id int);");

    // when / then
    assert.notEqual(advanced, base);
    assert.deepEqual(modifiedUpgradeInputs(advanced, candidate, directory), [],
      "a correction on the base branch is not this change's reason to skip the upgrade");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("given an empty origin set, when the gate resolves origins, then only a pull request with its own base may pass it", () => {
  // when / then
  assert.match(gatesWorkflow, /UPGRADE_BASE: \$\{\{ inputs\.upgrade-base \}\}/);
  assert.match(gatesWorkflow,
    /if \[ "\$origins" = '\[\]' \]; then\s+test -n "\$UPGRADE_BASE"\s+notice=\$\(node tools\/courtside\.upgrade-smoke\.mjs --empty-origin-notice "\$UPGRADE_BASE" "\$SOURCE_COMMIT"\)/,
    "registry mode has no upgrade base and keeps failing on an empty set");
  assert.match(gatesWorkflow, /echo "::notice::\$notice"/);
  assert.match(gatesWorkflow, /echo "\$notice" >> "\$GITHUB_STEP_SUMMARY"/);
});
