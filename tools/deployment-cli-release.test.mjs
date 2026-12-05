import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { fixture, releaseArchive, run, initialize } from "./deployment-cli-fixture.mjs";

function publishRelease(context, version) {
  const source = releaseArchive(context.root, version);
  const zip = `courtside-deployment-${version}.zip`;
  writeFileSync(join(context.root, "bin", "gh"), `#!/bin/sh
printf '%s\\n' "$*" >> "${join(context.root, "gh.log")}"
case "$1 $2" in
  'release download')
    [ ! -f "${join(context.root, "gh-download-fail")}" ] || exit 1
    directory=''
    previous=''
    for argument in "$@"; do
      [ "$previous" != --dir ] || directory=$argument
      previous=$argument
    done
    printf '%s' 'archive bytes' > "$directory/${zip}"
    sum=$(sha256sum "$directory/${zip}" | cut -d' ' -f1)
    [ ! -f "${join(context.root, "gh-bad-checksum")}" ] || sum=${"0".repeat(64)}
    printf '%s  %s\\n' "$sum" '${zip}' > "$directory/${zip}.sha256"
    ;;
  'attestation verify') [ ! -f "${join(context.root, "gh-attestation-fail")}" ] || exit 1 ;;
  *) exit 2 ;;
esac
`, { mode: 0o755 });
  writeFileSync(join(context.root, "bin", "unzip"), `#!/bin/sh
printf '%s\\n' "$*" >> "${join(context.root, "unzip.log")}"
previous=''
for argument in "$@"; do
  [ "$previous" != -d ] || destination=$argument
  previous=$argument
done
cp -R "${source}" "$destination/courtside-deployment-${version}"
`, { mode: 0o755 });
}

test("given a published release, when update names its tag, then the launcher downloads, verifies and installs it", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1", "--yes"],
      context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.1")), "the tagged release is installed");
    const gh = readFileSync(join(context.root, "gh.log"), "utf8");
    assert.match(gh, /^release download v0\.1\.1 --repo jegr78\/courtside /m, "the tag is downloaded");
    assert.match(gh, /^attestation verify .*courtside-deployment-0\.1\.1\.zip --repo jegr78\/courtside --signer-workflow jegr78\/courtside\/\.github\/workflows\/release\.yml --source-ref refs\/tags\/v0\.1\.1$/m,
      "the provenance is bound to the release workflow and the tag");
  });
});

test("given a download whose checksum does not match, when update names its tag, then nothing is unpacked or installed", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");
    writeFileSync(join(context.root, "gh-bad-checksum"), "");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1", "--yes"],
      context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /checksum of courtside-deployment-0\.1\.1\.zip does not match/);
    assert.equal(existsSync(join(context.root, "unzip.log")), false, "an unverified archive is not unpacked");
    assert.equal(existsSync(join(context.target, "releases", "0.1.1")), false);
  });
});

test("given a download without valid provenance, when update names its tag, then nothing is unpacked or installed", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");
    writeFileSync(join(context.root, "gh-attestation-fail"), "");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1", "--yes"],
      context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /attestation of courtside-deployment-0\.1\.1\.zip could not be verified/);
    assert.equal(existsSync(join(context.root, "unzip.log")), false, "an unattested archive is not unpacked");
  });
});

test("given a failed download, when update names its tag, then the refusal names the tag", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");
    writeFileSync(join(context.root, "gh-download-fail"), "");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1", "--yes"],
      context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /download of release v0\.1\.1 failed/);
  });
});

test("given a value that is not a release tag, when update is asked for it, then it refuses before downloading", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "../v0.1.1", "--yes"],
      context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--release needs a tag such as v1\.2\.3 or v1\.2\.3-rc\.1/);
    assert.equal(existsSync(join(context.root, "gh.log")), false, "nothing is downloaded");
  });
});

test("given both an archive and a release, when update runs, then it refuses the ambiguity", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");
    const next = releaseArchive(context.root, "0.1.2");

    // when
    const result = run(context.archive, context.target,
      ["update", "--release", "v0.1.1", "--archive", next, "--yes"], context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /update takes either --archive or --release/);
  });
});

test("given a published release, when update names its tag, then the launcher inside that release performs the update", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");
    const hook = join(context.root, "launcher-hook.sh");
    const started = join(context.root, "launchers.log");
    writeFileSync(hook, `printf '%s\\n' "$0" >> "${started}"\n`);

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1", "--yes"],
      { ...context.environment, BASH_ENV: hook });

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(started, "utf8"),
      /\/candidate\/release-0\.1\.1\.[^/]+\/courtside-deployment-0\.1\.1\/courtside$/m,
      "the update ran under the downloaded release's own launcher");
  });
});

test("given an update by tag without --yes, when nobody confirms, then the downloaded release is not installed", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");

    // when
    const result = run(context.archive, context.target, ["update", "--release", "v0.1.1"],
      context.environment, "no\n");

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /plan was not confirmed/);
    assert.equal(existsSync(join(context.target, "releases", "0.1.1")), false);
  });
});

test("given an abandoned mail transition, when a release tag is named too, then the launcher refuses the combination", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    publishRelease(context, "0.1.1");

    // when
    const result = run(context.archive, context.target,
      ["update", "--release", "v0.1.1", "--mail-store-transition", "abandon", "--yes"], context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--mail-store-transition abandon takes no release/);
    assert.equal(existsSync(join(context.root, "gh.log")), false, "nothing is downloaded");
  });
});
