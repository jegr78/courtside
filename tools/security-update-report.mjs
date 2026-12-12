import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const repository = fileURLToPath(new URL("..", import.meta.url));
const securityFiles = readdirSync(new URL("../security", import.meta.url))
  .map((name) => `security/${name}`);
const comparisonWorkflow = ".github/workflows/build.yml";
const securityDeployment = "deploy/compose.security.yaml";

function securityToolFiles(listing) {
  return listing.filter((path) => /^tools\/security-[^/]+\.(?:mjs|py)$/.test(path) && !path.includes(".test."));
}

// What a paired run varies: the tools, the deployment both legs start and the files those name.
// The inventories under security/ describe the application both legs scan, so they stay out.
function assessmentInputs(read, listing) {
  const tools = securityToolFiles(listing);
  const job = runtimeContent(comparisonWorkflow, read(comparisonWorkflow)) ?? "";
  const deployment = read(securityDeployment) ?? "";
  const sources = [...tools, securityDeployment, "deploy/Caddyfile.security"].map(read).filter(Boolean).concat(job);
  const named = (path) => sources.some((source) => source.includes(path.slice(path.lastIndexOf("/") + 1)));
  return [...new Set([
    comparisonWorkflow,
    ".github/actions/trivy-databases/action.yml",
    securityDeployment,
    "deploy/Caddyfile.security",
    "frontend/package-lock.json",
    "tools/courtside.mjs",
    "tools/fixture-artifact.mjs",
    ...tools,
    ...listing.filter((path) => path.startsWith("security/") && named(path)),
    ...listing.filter((path) => /^tools\/[^/]+\.(?:mjs|py)$/.test(path) && job.includes(path)),
    ...[...job.matchAll(/uses: \.\/(\.github\/actions\/[\w-]+)/g)].map(([, action]) => `${action}/action.yml`),
    ...listing.filter((path) => path.startsWith("deploy/")
      && new RegExp(`\\./${path.slice("deploy/".length).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w.-])`).test(deployment))
  ])].toSorted();
}

function trackedFiles(revision) {
  try {
    return execFileSync("git", ["ls-tree", "-r", "--name-only", revision], {
      cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
    }).trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

function currentListing() {
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
  }).trim().split("\n").filter(Boolean);
  return tracked.filter((path) => existsSync(new URL(`../${path}`, import.meta.url)));
}

export const securityRuntimeFiles = assessmentInputs(currentFile, currentListing());
const currentSchemaFiles = securityFiles.filter((path) => path.endsWith(".schema.json")).toSorted();

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function baseFile(base, path) {
  try {
    return execFileSync("git", ["show", `${base}:${path}`], {
      cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
    });
  } catch {
    return null;
  }
}

function currentFile(path) {
  const location = new URL(`../${path}`, import.meta.url);
  return existsSync(location) ? readFileSync(location, "utf8") : null;
}

function baseFiles(base, directory, predicate) {
  try {
    return execFileSync("git", ["ls-tree", "-r", "--name-only", base, directory], {
      cwd: repository, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
    }).trim().split("\n").filter(Boolean).filter(predicate);
  } catch {
    return [];
  }
}

function runtimeFiles(base) {
  const baseInputs = assessmentInputs((path) => baseFile(base, path), trackedFiles(base));
  return [...new Set([...securityRuntimeFiles, ...baseInputs])].toSorted();
}

// Only the job that runs the paired assessment, so reshaping the rest of the build starts no paired run.
export function comparisonJob(workflow) {
  const lines = workflow.split("\n");
  const start = lines.indexOf("  tool-update-comparison:");
  if (start < 0) throw new Error(`${comparisonWorkflow} no longer declares the tool-update-comparison job`);
  const end = lines.findIndex((line, index) => index > start && /^ {2}\S/.test(line));
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

function runtimeContent(path, bytes) {
  if (bytes !== null && path === comparisonWorkflow) return comparisonJob(bytes);
  if (bytes === null || path !== "frontend/package-lock.json") return bytes;
  const lock = JSON.parse(bytes);
  const root = lock.packages?.[""];
  if (lock.lockfileVersion !== 3 || !root || root.name !== lock.name
      || root.version !== lock.version || typeof lock.version !== "string"
      || !/^\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?(?:\+[\da-zA-Z.-]+)?$/.test(lock.version)) return bytes;
  delete lock.version;
  delete root.version;
  return JSON.stringify(lock);
}

function combinedDigest(files, reader) {
  return digest(files.map((path) => `${path}\0${runtimeContent(path, reader(path)) ?? "<missing>"}\0`).join(""));
}

function changedRows(files, base) {
  return files.map((path) => {
    const current = runtimeContent(path, currentFile(path));
    const previous = runtimeContent(path, baseFile(base, path));
    return {
      path,
      previous: previous === null ? "not present" : digest(previous),
      current: current === null ? "not present" : digest(current),
      changed: previous === null || previous !== current
    };
  });
}

function jsonLeaves(value, path = "") {
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, child]) =>
      jsonLeaves(child, `${path}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`));
  }
  return [[path || "/", JSON.stringify(value)]];
}

export function semanticJsonChanges(previous, current) {
  if (previous === null) return { added: current === null ? [] : ["/"], removed: [], modified: [] };
  if (current === null) return { added: [], removed: ["/"], modified: [] };
  const before = new Map(jsonLeaves(JSON.parse(previous)));
  const after = new Map(jsonLeaves(JSON.parse(current)));
  return {
    added: [...after.keys()].filter((key) => !before.has(key)).toSorted(),
    removed: [...before.keys()].filter((key) => !after.has(key)).toSorted(),
    modified: [...after.keys()].filter((key) => before.has(key) && before.get(key) !== after.get(key)).toSorted()
  };
}

export function semanticChanges(path, base) {
  return semanticJsonChanges(baseFile(base, path), currentFile(path));
}

export function runtimeComparisonRequired(identity) {
  return identity.baseRuntimeDigest !== identity.candidateRuntimeDigest;
}

export function securityRuntimeIdentity(base) {
  const files = runtimeFiles(base);
  return {
    baseRuntimeDigest: combinedDigest(files, (path) => baseFile(base, path)),
    candidateRuntimeDigest: combinedDigest(files, currentFile)
  };
}

export function securityUpdateReport(base) {
  const files = runtimeFiles(base);
  const baseSecurity = baseFiles(base, "security", () => true);
  const policyFiles = [...new Set([...securityFiles, ...baseSecurity])]
    .filter((path) => path.endsWith(".json") && !path.endsWith(".schema.json")).toSorted();
  const baseSchemas = baseFiles(base, "security", (path) => path.endsWith(".schema.json"));
  const schemaFiles = [...new Set([...currentSchemaFiles, ...baseSchemas])].toSorted();
  const runtime = changedRows(files, base);
  const policies = changedRows(policyFiles, base);
  const schemas = changedRows(schemaFiles, base);
  const identity = securityRuntimeIdentity(base);
  const contract = JSON.parse(currentFile("security/run-contract.json"));
  const previousContractBytes = baseFile(base, "security/run-contract.json");
  const toolVersion = ({ id, version, imageService }) =>
    `${id}=${version ?? `${securityDeployment} ${imageService}`}`;
  const previousVersions = previousContractBytes === null ? "not present"
    : JSON.parse(previousContractBytes).tools.map(toolVersion).join(", ");
  const currentVersions = contract.tools.map(toolVersion).join(", ");
  const rows = [...runtime, ...policies, ...schemas].filter((row, index, all) =>
    all.findIndex((candidate) => candidate.path === row.path) === index);
  const semantic = [...policyFiles, ...schemaFiles].map((path) => ({ path, ...semanticChanges(path, base) }))
    .filter(({ added, removed, modified }) => added.length || removed.length || modified.length);
  return [
    "# Security update comparison",
    "",
    `Base: \`${base}\``,
    `Previous runtime tools: ${previousVersions}`,
    `Current runtime tools: ${currentVersions}`,
    `Base runtime digest: \`${identity.baseRuntimeDigest}\``,
    `Candidate runtime digest: \`${identity.candidateRuntimeDigest}\``,
    `Runtime comparison required: ${runtimeComparisonRequired(identity) ? "yes" : "no"}`,
    "",
    "| Runtime, policy or report schema | Previous SHA-256 | Current SHA-256 | Changed |",
    "| --- | --- | --- | --- |",
    ...rows.map((row) => `| \`${row.path}\` | \`${row.previous}\` | \`${row.current}\` | ${row.changed ? "yes" : "no"} |`),
    "",
    "## Rule and report-schema changes",
    "",
    ...(semantic.length === 0 ? ["None."] : semantic.flatMap(({ path, added, removed, modified }) => [
      `### \`${path}\``,
      "",
      `Added JSON paths: ${added.join(", ") || "none"}`,
      `Removed JSON paths: ${removed.join(", ") || "none"}`,
      `Modified JSON paths: ${modified.join(", ") || "none"}`,
      ""
    ])),
    ""
  ].join("\n");
}

export function writeSecurityUpdateReport(base, output, identityOutput) {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, securityUpdateReport(base), { mode: 0o600 });
  if (identityOutput) {
    const identity = securityRuntimeIdentity(base);
    mkdirSync(dirname(identityOutput), { recursive: true });
    writeFileSync(identityOutput, `${JSON.stringify(
      { ...identity, comparisonRequired: runtimeComparisonRequired(identity) }, null, 2)}\n`,
    { mode: 0o600 });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [baseOption, base, outputOption, output, identityOption, identityOutput] = process.argv.slice(2);
  if (baseOption !== "--base" || !base || outputOption !== "--output" || !output
      || (identityOption !== undefined && identityOption !== "--identity-output") || (identityOption && !identityOutput)) {
    throw new Error("Usage: security-update-report.mjs --base <commit> --output <file> [--identity-output <file>]");
  }
  writeSecurityUpdateReport(base, output, identityOutput);
}
