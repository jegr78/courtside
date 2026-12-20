import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { browserCacheDirectory, ensureBrowsers, installedBrowsers } from "./browser-cache";

const IMAGE = `mcr.microsoft.com/playwright:v1.66.0-noble@sha256:${"a".repeat(16)}${"b".repeat(48)}`;

function installComplete(directory: string): void {
  for (const revision of ["chromium-1260", "firefox-1589", "webkit-2414"]) {
    mkdirSync(join(directory, revision), { recursive: true });
    writeFileSync(join(directory, revision, "INSTALLATION_COMPLETE"), "");
  }
}

function modulesAt(release: string): string {
  const modules = mkdtempSync(join(tmpdir(), "browser-cache-modules-"));
  mkdirSync(join(modules, "playwright-core"));
  writeFileSync(join(modules, "playwright-core", "package.json"), JSON.stringify({ version: release }));
  return modules;
}

describe("browser cache", () => {
  it("given an npm release, a base image and an architecture, when the cache is named, then all three decide it", () => {
    // given
    const root = "/cache";

    // when
    const named = browserCacheDirectory(modulesAt("1.66.0"), IMAGE, root, "x64");
    const otherRelease = browserCacheDirectory(modulesAt("1.66.1"), IMAGE, root, "x64");
    const otherBase = browserCacheDirectory(modulesAt("1.66.0"), IMAGE.replace(/a{16}/, "c".repeat(16)), root, "x64");
    const otherArchitecture = browserCacheDirectory(modulesAt("1.66.0"), IMAGE, root, "arm64");

    // then
    expect(named, "release, architecture and base digest name the directory").toBe(`/cache/1.66.0-x64-${"a".repeat(16)}`);
    expect(otherRelease, "browsers of another release are other browsers").not.toBe(named);
    expect(otherBase, "a base of another distribution needs builds made for it").not.toBe(named);
    expect(otherArchitecture, "the digest names a multi-architecture index").not.toBe(named);
  });

  it("given an installed cache, when browsers are needed, then nothing is installed again", () => {
    // given
    const root = mkdtempSync(join(tmpdir(), "browser-cache-"));
    const modules = modulesAt("1.66.0");
    const directory = browserCacheDirectory(modules, IMAGE, root);
    installComplete(directory);
    writeFileSync(join(directory, ".installed"), "");
    const run = vi.fn();

    // when
    const found = ensureBrowsers(modules, { image: IMAGE, root, run, user: "0:0" });

    // then
    expect(found).toBe(directory);
    expect(run, "a complete cache is used as it is").not.toHaveBeenCalled();
  });

  it("given no cache, when browsers are needed, then the base image installs the npm release's browsers", () => {
    // given
    const root = mkdtempSync(join(tmpdir(), "browser-cache-"));
    const modules = modulesAt("1.66.0");
    const run = vi.fn((_command: string, args: string[]) => {
      const staging = args[args.indexOf("-v") + 1].split(":")[0];
      installComplete(staging);
      return { status: 0, stderr: "" };
    });

    // when
    const directory = ensureBrowsers(modules, { image: IMAGE, root, run, user: "1000:1000" });

    // then
    const [command, args] = run.mock.calls[0];
    expect(command).toBe("docker");
    expect(args, "the install runs inside the base image, whose distribution the builds must fit")
      .toEqual(expect.arrayContaining([IMAGE, "node", "/modules/playwright-core/cli.js", "install", "chromium", "firefox", "webkit"]));
    expect(args).toEqual(expect.arrayContaining(["--user", "1000:1000", `${modules}:/modules:ro`]));
    expect(existsSync(join(directory, ".installed")), "only a finished install is marked complete").toBe(true);
    expect(installedBrowsers(directory), "the revisions installed are what a run records")
      .toEqual(["chromium-1260", "firefox-1589", "webkit-2414"]);
  });

  it("given no cache and no way to install, when browsers are needed, then the failure names the install command", () => {
    // given
    const root = mkdtempSync(join(tmpdir(), "browser-cache-"));
    const modules = modulesAt("1.66.0");
    const run = vi.fn(() => ({ status: 1, stderr: "getaddrinfo ENOTFOUND cdn.playwright.dev" }));

    // when / then
    expect(() => ensureBrowsers(modules, { image: IMAGE, root, run, user: "0:0" }))
      .toThrow(new RegExp(`Playwright 1\\.66\\.0[\\s\\S]*node tools/browser-cache\\.mjs --ensure ${modules}[\\s\\S]*ENOTFOUND`));
    expect(existsSync(browserCacheDirectory(modules, IMAGE, root)), "a failed install leaves no cache behind").toBe(false);
    expect(readFileSync(join(modules, "playwright-core", "package.json"), "utf8")).toContain("1.66.0");
  });

  it("given a cache whose restore stopped halfway, when browsers are needed, then it is installed again", () => {
    // given
    const root = mkdtempSync(join(tmpdir(), "browser-cache-"));
    const modules = modulesAt("1.66.0");
    const directory = browserCacheDirectory(modules, IMAGE, root);
    mkdirSync(join(directory, "webkit-2414"), { recursive: true });
    writeFileSync(join(directory, ".installed"), "");
    const run = vi.fn((_command: string, args: string[]) => {
      installComplete(args[args.indexOf("-v") + 1].split(":")[0]);
      return { status: 0, stderr: "" };
    });

    // when
    ensureBrowsers(modules, { image: IMAGE, root, run, user: "0:0" });

    // then
    expect(run, "a marker without every browser's own completion mark is no cache").toHaveBeenCalledOnce();
    expect(installedBrowsers(directory)).toEqual(["chromium-1260", "firefox-1589", "webkit-2414"]);
  });

  it("given caches unused for a month and an abandoned install, when browsers are ensured, then both are removed", () => {
    // given
    const root = mkdtempSync(join(tmpdir(), "browser-cache-"));
    const modules = modulesAt("1.66.1");
    const current = browserCacheDirectory(modules, IMAGE, root);
    installComplete(current);
    writeFileSync(join(current, ".installed"), "");
    const stale = join(root, `1.65.0-x64-${"a".repeat(16)}`);
    installComplete(stale);
    writeFileSync(join(stale, ".installed"), "");
    const abandoned = join(root, ".installing-abc123");
    mkdirSync(abandoned);
    const longAgo = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    utimesSync(join(stale, ".installed"), longAgo, longAgo);
    utimesSync(abandoned, longAgo, longAgo);
    utimesSync(join(current, ".installed"), longAgo, longAgo);

    // when
    ensureBrowsers(modules, { image: IMAGE, root, run: vi.fn(), user: "0:0" });

    // then
    expect(existsSync(current), "the cache in use is kept and marked used").toBe(true);
    expect(existsSync(stale), "a release nobody ran for a month is pruned").toBe(false);
    expect(existsSync(abandoned), "an interrupted install leaves nothing behind for long").toBe(false);
  });
});

