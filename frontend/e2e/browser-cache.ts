import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync }
  from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const BROWSERS = ["chromium", "firefox", "webkit"];
const INSTALLED = ".installed";
const UNUSED_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

export type InstallRun = (command: string, args: string[]) => { status: number | null; stderr: string };

export interface BrowserCacheOptions {
  image: string;
  root?: string;
  run?: InstallRun;
  user?: string;
}

export function browserRelease(modules: string): string {
  return (JSON.parse(readFileSync(join(modules, "playwright-core", "package.json"), "utf8")) as { version: string }).version;
}

export function browserCacheRoot(environment: NodeJS.ProcessEnv = process.env): string {
  return environment.COURTSIDE_BROWSER_CACHE ?? join(homedir(), ".cache", "courtside", "ms-playwright");
}

// A browser build fits the distribution it was made for, so the base image is part of the name.
export function browserCacheDirectory(modules: string, image: string, root = browserCacheRoot(),
  architecture: string = process.arch): string {
  const digest = /@sha256:([a-f0-9]{64})$/.exec(image)?.[1];
  if (!digest) throw new Error(`The browser image ${image} is not pinned by digest`);
  return join(root, `${browserRelease(modules)}-${architecture}-${digest.slice(0, 16)}`);
}

function complete(directory: string): boolean {
  if (!existsSync(join(directory, INSTALLED))) return false;
  const entries = readdirSync(directory);
  return BROWSERS.every((browser) => entries.some((entry) => entry.startsWith(`${browser}-`)
    && existsSync(join(directory, entry, "INSTALLATION_COMPLETE"))));
}

function prune(root: string, kept: string): void {
  const now = Date.now();
  for (const entry of readdirSync(root)) {
    const path = join(root, entry);
    if (path === kept) continue;
    const marker = entry.startsWith(".installing-") ? path : join(path, INSTALLED);
    const limit = entry.startsWith(".installing-") ? ABANDONED_AFTER_MS : UNUSED_FOR_MS;
    if (existsSync(marker) && now - statSync(marker).mtimeMs > limit) rmSync(path, { recursive: true, force: true });
  }
}

function used(directory: string, root: string): string {
  const now = new Date();
  utimesSync(join(directory, INSTALLED), now, now);
  prune(root, directory);
  return directory;
}

/** Returns the directory holding the browsers of the npm release in `modules`, installing them first if needed. */
export function ensureBrowsers(modules: string, { image, root = browserCacheRoot(), run = dockerRun, user }:
  BrowserCacheOptions): string {
  const directory = browserCacheDirectory(modules, image, root);
  if (complete(directory)) return used(directory, root);
  mkdirSync(root, { recursive: true });
  const staging = mkdtempSync(join(root, ".installing-"));
  const args = ["run", "--rm", "--user", user ?? containerUser(), "-e", "HOME=/tmp",
    "-e", "PLAYWRIGHT_BROWSERS_PATH=/browsers", "-v", `${staging}:/browsers`, "-v", `${resolve(modules)}:/modules:ro`,
    image, "node", "/modules/playwright-core/cli.js", "install", ...BROWSERS];
  const result = run("docker", args);
  if (result.status !== 0) {
    rmSync(staging, { recursive: true, force: true });
    throw new Error(`The browsers of Playwright ${browserRelease(modules)} are not in ${directory} and could not be `
      + `installed. Install them with: node tools/browser-cache.mjs --ensure ${modules}\n${result.stderr.slice(-2_000)}`);
  }
  writeFileSync(join(staging, INSTALLED), `${new Date().toISOString()}\n`);
  if (existsSync(directory) && !complete(directory)) rmSync(directory, { recursive: true, force: true });
  try {
    renameSync(staging, directory);
  } catch (error) {
    if (!complete(directory)) throw error;
    rmSync(staging, { recursive: true, force: true });
  }
  return used(directory, root);
}

export function installedBrowsers(directory: string): string[] {
  return readdirSync(directory).filter((name) => !name.startsWith(".")).sort();
}

// Rootless Docker maps container root to the host user; any other UID lands on an unrelated sub-UID.
export function containerUser(rootless = dockerIsRootless()): string {
  return rootless ? "0:0" : `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`;
}

function dockerIsRootless(): boolean {
  const result = spawnSync("docker", ["info", "--format", "{{json .SecurityOptions}}"], { encoding: "utf8" });
  return !result.error && result.status === 0 && /name=rootless/.test(result.stdout ?? "");
}

function dockerRun(command: string, args: string[]): { status: number | null; stderr: string } {
  const result = spawnSync(command, args, { encoding: "utf8", stdio: ["ignore", 2, "pipe"] });
  return { status: result.status, stderr: `${result.stderr ?? ""}${result.error ? String(result.error) : ""}` };
}
