import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { checkNodeRelease, leadingNodeRelease, repositoryNodeRelease, writeGitHubOutputs } from "./node-toolchain.mjs";
import { temporaryDirectory } from "./temporary-directory.mjs";

const pinned = (release) => `    image: node:${release}-alpine@sha256:${"a".repeat(64)}\n`;

test("given compose files that name one exact Node image, when the release is read, then it is that tag", () => {
  // given
  const files = { "compose.stalwart.yaml": pinned("26.13.1") + pinned("26.13.1"), "compose.mail-smoke.yaml": pinned("26.13.1") };

  // when
  const release = leadingNodeRelease(files);

  // then
  assert.equal(release, "26.13.1");
});

test("given the repository's deployment, when the release is read, then Dependabot's compose tag decides it", () => {
  // when
  const release = repositoryNodeRelease();

  // then
  assert.match(release, /^\d+\.\d+\.\d+$/, "deploy/ names one exact, digest-pinned Node image");
});

for (const [name, files, message] of [
  ["two releases", { "a.yaml": pinned("26.13.1"), "b.yaml": pinned("26.15.1") }, /26\.13\.1.*26\.15\.1|26\.15\.1.*26\.13\.1/],
  ["a floating major", { "a.yaml": `    image: node:26-alpine@sha256:${"a".repeat(64)}\n` }, /node:26-alpine/],
  ["no digest", { "a.yaml": "    image: node:26.13.1-alpine\n" }, /node:26\.13\.1-alpine/],
  ["no Node image", { "a.yaml": "    image: postgres:19-alpine\n" }, /names no Node image/],
  ["a quoted floating major", { "a.yaml": `    image: "node:26-alpine@sha256:${"a".repeat(64)}"\n` }, /node:26-alpine/],
  ["a registry-qualified floating major", { "a.yaml": `    image: docker.io/library/node:26-alpine@sha256:${"a".repeat(64)}\n` },
    /node:26-alpine/],
  ["one release under two digests", { "a.yaml": pinned("26.13.1") + `    image: node:26.13.1-alpine@sha256:${"b".repeat(64)}\n` },
    /two digests|digests/]
]) {
  test(`given ${name}, when the release is read, then it fails naming the cause`, () => {
    // when / then
    assert.throws(() => leadingNodeRelease(files), message);
  });
}

test("given the leading release, when writing GitHub outputs, then only the validated release is emitted", () => {
  // given
  const output = join(temporaryDirectory("courtside-toolchain-"), "output");

  // when
  writeGitHubOutputs("26.13.1", output);

  // then
  assert.equal(readFileSync(output, "utf8"), "node=26.13.1\n");
  assert.throws(() => writeGitHubOutputs("26.13.1\nforged=true", output), /not an exact release/);
});

test("given a Node of the leading major, when checked locally, then a different patch or minor is accepted", () => {
  // when / then
  assert.doesNotThrow(() => checkNodeRelease("v26.15.1", "26.13.1", { exact: false }));
});

test("given a Node of another major, when checked, then the build stops naming both releases and the source", () => {
  // when / then
  assert.throws(() => checkNodeRelease("v24.11.0", "26.13.1", { exact: false }),
    /Node v24\.11\.0[\s\S]*26\.13\.1[\s\S]*deploy\/compose\.stalwart\.yaml/);
});

test("given CI asks for the exact release, when another patch runs, then the check fails", () => {
  // when / then
  assert.throws(() => checkNodeRelease("v26.15.1", "26.13.1", { exact: true }), /exactly 26\.13\.1/);
  assert.doesNotThrow(() => checkNodeRelease("v26.13.1", "26.13.1", { exact: true }));
});
