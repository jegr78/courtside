import assert from "node:assert/strict";
import test from "node:test";

import {
  applyDeletionPlan,
  describedFetch,
  planNightlyImageRetention,
  validateRetentionSnapshot,
} from "./nightly-image-retention.mjs";

const now = "2026-09-13T12:00:00.000Z";
const old = "2026-09-11T12:00:00.000Z";

function version(id, digest, tags = [], updatedAt = old) {
  return { id, digest, tags, updatedAt };
}

function manifests(...digests) {
  return Object.fromEntries(digests.map((digest) => [digest, { children: [] }]));
}

test("given more than seven dated images, when retention is planned, then only the newest seven dates remain", () => {
  // given
  const versions = Array.from({ length: 9 }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    return version(index + 1, `sha256:${String(index + 1).repeat(64).slice(0, 64)}`,
      [`nightly-202609${day}-abc${String(index).padStart(4, "0")}`]);
  });

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1, 2]);
  assert.deepEqual(plan.keptDatedTags, versions.slice(2).map(({ tags }) => tags[0]).reverse());
});

test("given paired booking seed nightlies, when retention is planned, then their moving and newest dated tags remain", () => {
  // given
  const versions = Array.from({ length: 9 }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    const tags = [`booking-seed-nightly-202609${day}-abc${String(index).padStart(4, "0")}`];
    if (index === 8) tags.push("booking-seed-nightly", "booking-seed-nightly-candidate");
    return version(index + 1, `sha256:${String(index + 1).repeat(64).slice(0, 64)}`, tags);
  });

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1, 2]);
  assert.deepEqual(plan.keepVersionIds, [3, 4, 5, 6, 7, 8, 9]);
});

test("given an expired booking seed release candidate, when retention is planned, then it is deleted", () => {
  // given
  const digest = `sha256:${"e".repeat(64)}`;
  const versions = [version(1, digest,
    [`booking-seed-release-candidate-${"d".repeat(40)}`], "2026-08-29T11:59:59.999Z")];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(digest), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1]);
});

test("given several publications on one date, when retention is planned, then registry time decides which is newest", () => {
  // given
  const versions = Array.from({ length: 8 }, (_, index) => version(index + 1,
    `sha256:${String(index + 1).repeat(64).slice(0, 64)}`,
    [`nightly-20260913-${index === 0 ? "fffffff" : String(index).padStart(7, "0")}`],
    `2026-09-13T${String(index).padStart(2, "0")}:00:00Z`));

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now: "2026-09-15T12:00:00Z" });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1]);
  assert.equal(plan.keptDatedTags.includes("nightly-20260913-fffffff"), false);
});

test("given release and moving nightly tags, when retention is planned, then every named root remains", () => {
  // given
  const versions = [
    version(1, `sha256:${"1".repeat(64)}`, ["nightly"]),
    version(2, `sha256:${"2".repeat(64)}`, ["nightly-candidate"]),
    version(3, `sha256:${"3".repeat(64)}`, ["0.1.0"]),
    version(4, `sha256:${"4".repeat(64)}`, ["nightly-experimental"]),
  ];

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2, 3]);
  assert.deepEqual(plan.deleteVersionIds, [4]);
});

test("given a kept index, when retention follows its manifests, then every platform child remains", () => {
  // given
  const index = `sha256:${"a".repeat(64)}`;
  const amd64 = `sha256:${"b".repeat(64)}`;
  const arm64 = `sha256:${"c".repeat(64)}`;
  const versions = [version(1, index, ["nightly"]), version(2, amd64), version(3, arm64)];

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: { [index]: { children: [amd64, arm64] }, ...manifests(amd64, arm64) }, now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2, 3]);
  assert.deepEqual(plan.deleteVersionIds, []);
});

test("given signature and attestation tags for a kept digest, when closure stabilizes, then their children remain", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const signature = `sha256:${"b".repeat(64)}`;
  const signatureChild = `sha256:${"c".repeat(64)}`;
  const versions = [
    version(1, image, ["nightly"]),
    version(2, signature, [`sha256-${"a".repeat(64)}`]),
    version(3, signatureChild),
  ];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: {
    [image]: { children: [] }, [signature]: { children: [signatureChild] },
    [signatureChild]: { children: [] },
  }, now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2, 3]);
});

test("given a native OCI referrer for a kept digest, when closure stabilizes, then the referrer remains", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const attestation = `sha256:${"b".repeat(64)}`;
  const versions = [version(1, image, ["nightly"]), version(2, attestation)];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: {
    [image]: { children: [] },
    [attestation]: { children: [], subject: image },
  }, now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2]);
});

test("given evidence for an expired digest, when retention is planned, then the evidence expires with it", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const signature = `sha256:${"b".repeat(64)}`;
  const versions = [version(1, image), version(2, signature, [`sha256-${"a".repeat(64)}.sig`])];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(image, signature), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1, 2]);
});

test("given a cosign signature for a release digest, when retention is planned, then both remain", () => {
  // given
  const image = `sha256:${"c".repeat(64)}`;
  const signature = `sha256:${"d".repeat(64)}`;
  const versions = [
    version(1, image, ["0.1.0"]),
    version(2, signature, [`sha256-${"c".repeat(64)}.sig`]),
  ];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(image, signature), now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2]);
});

test("given a digest shared by nightly and a release tag, when nightly dates expire, then the version remains", () => {
  // given
  const digest = `sha256:${"d".repeat(64)}`;
  const versions = [version(8, digest, ["nightly-20260801-deadbee", "0.1.0"] )];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(digest), now });

  // then
  assert.deepEqual(plan.keepVersionIds, [8]);
  assert.deepEqual(plan.deleteVersionIds, []);
});

test("given a failed release candidate outlives its evidence, when nightly retention runs, then its complete closure expires", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const child = `sha256:${"b".repeat(64)}`;
  const signature = `sha256:${"c".repeat(64)}`;
  const versions = [
    version(1, image, [`release-candidate-${"d".repeat(40)}`], "2026-08-29T11:59:59.999Z"),
    version(2, child, [], "2026-08-29T11:59:59.999Z"),
    version(3, signature, [`sha256-${"a".repeat(64)}.sig`], "2026-08-29T11:59:59.999Z"),
  ];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: {
    [image]: { children: [child] }, [child]: { children: [] }, [signature]: { children: [] },
  }, now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1, 2, 3]);
});

test("given a recent failed release candidate, when retention runs, then its diagnostic closure remains", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const child = `sha256:${"b".repeat(64)}`;
  const versions = [
    version(1, image, [`release-candidate-${"d".repeat(40)}`], "2026-09-01T12:00:00.000Z"),
    version(2, child, [], "2026-09-01T12:00:00.000Z"),
  ];

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: { [image]: { children: [child] }, [child]: { children: [] } }, now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2]);
  assert.deepEqual(plan.deleteVersionIds, []);
});

test("given a published version shares its digest with a release candidate, when retention runs, then it remains", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const versions = [version(1, image,
    [`release-candidate-${"d".repeat(40)}`, "0.1.0-rc.1"], "2026-08-01T12:00:00.000Z")];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(image), now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1]);
  assert.deepEqual(plan.deleteVersionIds, []);
});

test("given an old candidate digest whose tag moved, when retention is planned, then the orphan is deleted", () => {
  // given
  const current = `sha256:${"e".repeat(64)}`;
  const orphan = `sha256:${"f".repeat(64)}`;
  const versions = [version(1, current, ["nightly-candidate"]), version(2, orphan)];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(current, orphan), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [2]);
});

test("given an unreferenced version at the age boundary, when retention is planned, then only an older version is deleted", () => {
  // given
  const boundary = "2026-09-12T12:00:00.000Z";
  const versions = [
    version(1, `sha256:${"1".repeat(64)}`, [], boundary),
    version(2, `sha256:${"2".repeat(64)}`, [], "2026-09-12T11:59:59.999Z"),
  ];

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [2]);
});

test("given GitHub timestamps without milliseconds, when retention is planned, then they remain valid inputs", () => {
  // given
  const digest = `sha256:${"3".repeat(64)}`;

  // when
  const plan = planNightlyImageRetention({
    versions: [version(3, digest, [], "2026-09-11T12:00:00Z")],
    manifests: manifests(digest),
    now: "2026-09-13T12:00:00Z",
  });

  // then
  assert.deepEqual(plan.deleteVersionIds, [3]);
});

test("given the incident backlog, when retention is planned, then every eligible version is returned", () => {
  // given
  const versions = Array.from({ length: 64 }, (_, index) => version(index + 1,
    `sha256:${index.toString(16).padStart(64, "0")}`));

  // when
  const plan = planNightlyImageRetention({ versions,
    manifests: manifests(...versions.map(({ digest }) => digest)), now });

  // then
  assert.equal(plan.plannedDeletionCount, versions.length);
  assert.deepEqual(plan.deleteVersionIds, versions.map(({ id }) => id));
});

test("given incomplete package tag metadata, when retention validates the snapshot, then it refuses cleanup", () => {
  // given
  const versions = [{ id: 1, digest: `sha256:${"a".repeat(64)}`, updatedAt: old }];

  // when / then
  assert.throws(() => validateRetentionSnapshot(versions), /tags are invalid/);
});

test("given no moving nightly tag, when retention validates the snapshot, then it refuses cleanup", () => {
  // given
  const versions = [version(1, `sha256:${"a".repeat(64)}`, ["nightly-20260913-deadbee"])];

  // when / then
  assert.throws(() => validateRetentionSnapshot(versions), /nightly tag is unavailable/);
});

test("given an unreadable kept manifest, when retention is planned, then it refuses an unsafe deletion plan", () => {
  // given
  const digest = `sha256:${"a".repeat(64)}`;

  // when / then
  assert.throws(() => planNightlyImageRetention({ versions: [version(1, digest, ["nightly"])],
    manifests: {}, now }), /manifest .* is unavailable/);
});

test("given a tag moves after planning, when deletion starts, then no stale version id is deleted", async () => {
  // given
  const digest = `sha256:${"a".repeat(64)}`;
  const initial = [version(1, digest)];
  const changed = [version(1, digest, ["0.1.0"], "2026-09-13T12:01:00Z")];
  const deleted = [];

  // when / then
  await assert.rejects(() => applyDeletionPlan({
    expectedVersions: initial,
    deleteVersionIds: [1],
    loadVersions: async () => changed,
    loadVersionCount: async () => changed.length,
    loadNewestVersions: async () => changed,
    loadVersion: async (id) => changed.find((item) => item.id === id) ?? null,
    deleteVersion: async (id) => deleted.push(id),
  }), /registry changed after retention planning/);
  assert.deepEqual(deleted, []);
});

test("given a version outside the plan changes before deletion starts, when the plan is applied, then nothing is deleted", async () => {
  // given
  const planned = version(1, `sha256:${"a".repeat(64)}`);
  const kept = version(2, `sha256:${"b".repeat(64)}`, ["nightly"]);
  const changed = [planned, version(2, kept.digest, ["nightly", "0.3.0"], "2026-09-13T12:01:00Z")];
  const deleted = [];

  // when / then
  await assert.rejects(() => applyDeletionPlan({
    expectedVersions: [planned, kept],
    deleteVersionIds: [1],
    loadVersions: async () => changed,
    loadVersionCount: async () => changed.length,
    loadNewestVersions: async () => [],
    loadVersion: async (id) => changed.find((item) => item.id === id) ?? null,
    deleteVersion: async (id) => deleted.push(id),
  }), /registry changed after retention planning/);
  assert.deepEqual(deleted, [], "a change anywhere in the registry before the first deletion must stop the run");
});

function registry(size, changes = {}, { order = (left, right) => right.id - left.id, updatedAt = () => old } = {}) {
  const state = Array.from({ length: size }, (_, index) => version(index + 1,
    `sha256:${(index + 1).toString(16).padStart(64, "0")}`, [], updatedAt(index + 1)));
  const listed = () => state.toSorted(order)
    .map((item) => ({ ...item, tags: [...item.tags] }));
  const expectedVersions = state.map((item) => ({ ...item, tags: [...item.tags] }));
  const calls = { pages: 0, counts: 0, newest: 0, versions: 0, deletes: 0 };
  const deleted = [];
  return { expectedVersions, calls, deleted, operations: {
    loadVersions: async () => {
      calls.pages += Math.floor(state.length / 100) + 1;
      return listed();
    },
    loadVersionCount: async () => {
      calls.counts += 1;
      return state.length;
    },
    loadNewestVersions: async (pages) => {
      calls.newest += pages;
      return listed().slice(0, pages * 100);
    },
    loadVersion: async (id) => {
      calls.versions += 1;
      const found = state.find((item) => item.id === id);
      return found === undefined ? null : { ...found, tags: [...found.tags] };
    },
    deleteVersion: async (id) => {
      calls.deletes += 1;
      state.splice(state.findIndex((item) => item.id === id), 1);
      deleted.push(id);
      changes[deleted.length]?.(state);
    },
  } };
}

test("given a large registry, when a plan is applied, then each deletion costs a fixed number of requests", async () => {
  // given
  const { expectedVersions, calls, deleted, operations } = registry(1_400);
  const deleteVersionIds = expectedVersions.slice(0, 182).map(({ id }) => id);

  // when
  await applyDeletionPlan({ expectedVersions, deleteVersionIds, ...operations });

  // then
  assert.deepEqual(deleted, deleteVersionIds);
  assert.deepEqual(calls, { pages: 15, counts: 182, newest: 182, versions: 182, deletes: 182 },
    "the full version list must be read once, not once per deletion");
});

test("given a planned version gains a tag during deletion, when its turn comes, then it is not deleted", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(150, {
    2: (state) => { state.find(({ id }) => id === 3).tags.push("0.3.0"); },
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3, 4],
    ...operations }), /registry changed after retention planning/);
  assert.deepEqual(deleted, [1, 2], "a version tagged after planning must survive");
});

test("given a version is published outside the first listing page, when the next deletion starts, then it is refused", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(10, {
    1: (state) => { state.push(version(11, `sha256:${"f".repeat(64)}`, ["nightly"], now)); },
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations, loadNewestVersions: async () => [] }), /registry changed after retention planning/);
  assert.deepEqual(deleted, [1], "a new version may reference a planned digest, so nothing further is deleted");
});

test("given a recent version is retagged during deletion, when the next deletion starts, then it is refused", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(10, {
    1: (state) => { state.find(({ id }) => id === 10).tags.push("release-candidate-retagged"); },
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /registry changed after retention planning/);
  assert.deepEqual(deleted, [1], "a newly kept version may reference a planned digest, so nothing further is deleted");
});

test("given a recent version on a later listing page, when it is retagged during deletion, then it is refused", async () => {
  // given
  const { expectedVersions, calls, deleted, operations } = registry(150, {
    1: (state) => { state.find(({ id }) => id === 5).tags.push("release-candidate-retagged"); },
  }, { updatedAt: (id) => (id === 5 ? now : old) });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /version 5 is unknown or changed/);
  assert.deepEqual(deleted, [1], "a recent version on a later listing page must still be checked");
  assert.equal(calls.newest, 4, "both pages up to the last recent version are read before each deletion");
});

function swapAtFirstDeletion(state) {
  state.splice(state.findIndex(({ id }) => id === 50), 1);
  state.push(version(151, `sha256:${"f".repeat(64)}`, ["nightly"], now));
}

test("given an old version is swapped for a new one during deletion, when the next deletion starts, then it is refused", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(150, { 1: swapAtFirstDeletion });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /version 151 is unknown or changed/);
  assert.deepEqual(deleted, [1], "a deleted and a published version keep the count, so the new one must be seen");
});

test("given a listing ordered by update time, when an old version is swapped during deletion, then it is refused", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(150, { 1: swapAtFirstDeletion }, {
    order: (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || right.id - left.id,
    updatedAt: (id) => new Date(Date.parse(old) + (id % 7) * 1_000).toISOString(),
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /version 151 is unknown or changed/);
  assert.deepEqual(deleted, [1], "a listing with the newest update first also shows a new version on page one");
});

test("given equal update times and ascending ids, when an old version would be swapped, then nothing is deleted", async () => {
  // given
  const { expectedVersions, calls, deleted, operations } = registry(150, { 1: swapAtFirstDeletion }, {
    order: (left, right) => left.id - right.id,
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /package versions are not listed newest first/);
  assert.deepEqual(deleted, [], "equal timestamps do not establish an order that puts a new version on page one");
  assert.equal(calls.newest, 0, "ambiguous order is refused before the first deletion");
});

test("given a full first page of equal update times and ascending ids, when an old version would be swapped, then nothing is deleted", async () => {
  // given
  const { expectedVersions, calls, deleted, operations } = registry(150, { 1: swapAtFirstDeletion }, {
    order: (left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt) || left.id - right.id,
    updatedAt: (id) => id > 50 ? now : old,
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /package versions are not listed newest first/);
  assert.deepEqual(deleted, [], "a new version with a tied timestamp could fall behind the first hundred versions");
  assert.equal(calls.newest, 0);
});

test("given a listing that is not newest first, when an old version would be swapped during deletion, then nothing is deleted", async () => {
  // given
  const { expectedVersions, calls, deleted, operations } = registry(150, { 1: swapAtFirstDeletion }, {
    order: (left, right) => left.id - right.id,
    updatedAt: (id) => new Date(Date.parse(old) + id * 1_000).toISOString(),
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations }), /package versions are not listed newest first/);
  assert.deepEqual(deleted, [], "a version published during deletion may sort onto a page no check reads");
  assert.equal(calls.newest, 0, "the order is refused from the listing already read");
});

test("given a listing that is not newest first, when nothing is planned for deletion, then the run succeeds", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(150, {}, {
    order: (left, right) => left.id - right.id,
    updatedAt: (id) => new Date(Date.parse(old) + id * 1_000).toISOString(),
  });

  // when
  const outcome = await applyDeletionPlan({ expectedVersions, deleteVersionIds: [], ...operations })
    .then(() => "applied", (error) => error.message);

  // then
  assert.equal(outcome, "applied", "an empty plan has no deletion a hidden swap could affect");
  assert.deepEqual(deleted, []);
});

test("given a planned version disappears during deletion, when its turn comes, then deletion stops", async () => {
  // given
  const { expectedVersions, deleted, operations } = registry(10, {
    1: (state) => {
      state.splice(state.findIndex(({ id }) => id === 2), 1);
      state.push(version(11, `sha256:${"f".repeat(64)}`));
    },
  });

  // when / then
  await assert.rejects(() => applyDeletionPlan({ expectedVersions, deleteVersionIds: [1, 2, 3],
    ...operations, loadNewestVersions: async () => [] }), /registry changed after retention planning/);
  assert.deepEqual(deleted, [1], "a version that left the registry outside the plan must stop the run");
});

test("given run-unique candidate tags inside the promotion window, when retention runs, then both images remain", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const seed = `sha256:${"b".repeat(64)}`;
  const versions = [
    version(1, image, [`release-candidate-${"d".repeat(40)}-37211926309`], "2026-09-01T12:00:00.000Z"),
    version(2, seed, [`booking-seed-release-candidate-${"d".repeat(40)}-37211926309`], "2026-09-01T12:00:00.000Z"),
  ];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(image, seed), now });

  // then
  assert.deepEqual(plan.keepVersionIds, [1, 2], "a candidate the promotion may still read must not be deleted");
  assert.deepEqual(plan.deleteVersionIds, []);
});

test("given run-unique candidate tags past the promotion window, when retention runs, then they expire", () => {
  // given
  const image = `sha256:${"a".repeat(64)}`;
  const seed = `sha256:${"b".repeat(64)}`;
  const versions = [
    version(1, image, [`release-candidate-${"d".repeat(40)}-37211926309`], "2026-08-29T11:59:59.999Z"),
    version(2, seed, [`booking-seed-release-candidate-${"d".repeat(40)}-37211926309`], "2026-08-29T11:59:59.999Z"),
  ];

  // when
  const plan = planNightlyImageRetention({ versions, manifests: manifests(image, seed), now });

  // then
  assert.deepEqual(plan.deleteVersionIds, [1, 2], "candidate tags must not accumulate forever");
});

test("given a registry request that fails below HTTP, when it is sent, then the error names the request and the network cause but not the token", async () => {
  // given
  const failing = async () => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error("Connect Timeout Error"), { code: "UND_ERR_CONNECT_TIMEOUT" }) });
  };
  const init = { method: "DELETE", headers: { Authorization: "Bearer secret-token" } };

  // when / then
  await assert.rejects(
    describedFetch("https://api.github.com/users/example/packages/container/courtside/versions/42?per_page=100", init, failing),
    (error) => {
      assert.equal(error.message,
        "DELETE api.github.com/users/example/packages/container/courtside/versions/42 failed: UND_ERR_CONNECT_TIMEOUT");
      assert.doesNotMatch(error.message, /secret-token/, "the token stays out of the job log");
      return true;
    });
});
