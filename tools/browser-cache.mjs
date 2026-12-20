import { basename } from "node:path";
import { pinnedBrowserImage } from "../frontend/e2e/container-images.ts";
import { browserCacheDirectory, ensureBrowsers } from "../frontend/e2e/browser-cache.ts";

const [option, modules] = process.argv.slice(2);
const image = pinnedBrowserImage();
if (option === "--ensure" && modules) {
  process.stdout.write(`${ensureBrowsers(modules, { image })}\n`);
} else if (option === "--github-output" && modules) {
  const directory = browserCacheDirectory(modules, image);
  process.stdout.write(`directory=${directory}\nkey=browsers-${basename(directory)}\n`);
} else {
  throw new Error("Usage: node tools/browser-cache.mjs --ensure|--github-output <node_modules of a package that runs Playwright>");
}
