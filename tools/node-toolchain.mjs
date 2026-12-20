import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const deploy = fileURLToPath(new URL("../deploy/", import.meta.url));
const LEADING_SOURCE = "deploy/compose.stalwart.yaml";
const exactRelease = /^\d+\.\d+\.\d+$/;

/** Returns the one Node release the digest-pinned `node:<x.y.z>-alpine` images in `files` name. */
export function leadingNodeRelease(files) {
  const releases = new Set();
  const digests = new Set();
  for (const [name, text] of Object.entries(files)) {
    for (const [, reference] of text.matchAll(/image:\s*["']?(?:docker\.io\/(?:library\/)?)?(node:[^\s"']+)/g)) {
      const pinned = /^node:(\d+\.\d+\.\d+)-alpine@sha256:([a-f0-9]{64})$/.exec(reference);
      if (!pinned) throw new Error(`${name} names ${reference}; Node images are pinned as node:<x.y.z>-alpine@sha256:<digest>`);
      releases.add(pinned[1]);
      digests.add(pinned[2]);
    }
  }
  if (releases.size === 0) throw new Error("The deployment names no Node image");
  if (releases.size > 1) throw new Error(`The deployment names Node ${[...releases].join(" and ")}; it must name one release`);
  if (digests.size > 1) throw new Error(`The deployment pins Node ${[...releases][0]} under ${digests.size} digests; it must name one`);
  return [...releases][0];
}

export function repositoryNodeRelease(directory = deploy) {
  const files = Object.fromEntries(readdirSync(directory).filter((name) => /\.ya?ml$/.test(name))
    .map((name) => [name, readFileSync(join(directory, name), "utf8")]));
  return leadingNodeRelease(files);
}

export function writeGitHubOutputs(release, outputPath) {
  if (typeof release !== "string" || !exactRelease.test(release)) throw new Error("The Node release is not an exact release");
  if (typeof outputPath !== "string" || outputPath.length < 1) throw new Error("GitHub output path is invalid");
  appendFileSync(outputPath, `node=${release}\n`, { encoding: "utf8" });
}

export function checkNodeRelease(running, leading, { exact }) {
  const actual = running.replace(/^v/, "");
  if (exact && actual !== leading) {
    throw new Error(`Node ${running} runs, but CI must run exactly ${leading}, the release ${LEADING_SOURCE} pins`);
  }
  if (actual.split(".")[0] !== leading.split(".")[0]) {
    throw new Error(`Node ${running} runs, but this build needs Node ${leading.split(".")[0]} (${leading} is the release `
      + `${LEADING_SOURCE} pins). Install that major and put it on PATH.`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [option, value] = process.argv.slice(2);
  try {
    const leading = repositoryNodeRelease();
    if (option === "--github-output" && value) writeGitHubOutputs(leading, value);
    else if (option === "--check") checkNodeRelease(process.version, leading, { exact: value === "--exact" });
    else throw new Error("Usage: node tools/node-toolchain.mjs --github-output <path> | --check [--exact]");
  } catch (failure) {
    process.stderr.write(`${failure.message}\n`);
    process.exitCode = 1;
  }
}
