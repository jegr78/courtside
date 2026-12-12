import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deployedSecurityImage, securityComposeFile } from "./security-tool-images.mjs";

const repository = join(dirname(fileURLToPath(import.meta.url)), "..");
const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");
const digestPattern = /@sha256:[a-f0-9]{64}$/;
const scannerServices = {
  safe: ["zap"],
  active: ["zap", "schemathesis"],
  destructive: ["zap", "schemathesis", "k6-abuse"],
};

function requirePinned(image, source) {
  if (typeof image !== "string" || /[\s$]/.test(image) || !digestPattern.test(image)) {
    throw new Error(`${source} image ${image} must use an immutable sha256 digest`);
  }
  return image;
}

export function assessmentImages(profile, paths = {}) {
  const selected = scannerServices[profile];
  if (!selected) {
    throw new Error(`Unknown security assessment profile: ${profile}`);
  }
  const compose = paths.compose ?? join(repository, "deploy/compose.security.yaml");
  const scannerCompose = readFileSync(securityComposeFile(repository), "utf8");
  const scannerImages = new Map([...new Set(Object.values(scannerServices).flat())].map((service) =>
    [service, requirePinned(deployedSecurityImage(service, scannerCompose), securityComposeFile(repository))]));
  const scanners = selected.map((service) => scannerImages.get(service));
  const inactiveScanners = new Set([...scannerImages.values()].filter((image) => !scanners.includes(image)));
  const candidateImages = new Map([
    ["app", "${COURTSIDE_SECURITY_IMAGE:?required}"],
    ["seeder", "${COURTSIDE_SECURITY_FIXTURES_IMAGE:?required}"]
  ]);
  const services = yaml.load(readFileSync(compose, "utf8"))?.services;
  if (!services || typeof services !== "object" || Array.isArray(services)) {
    throw new Error("Assessment Compose must declare runtime services");
  }
  const infrastructure = Object.entries(services).flatMap(([service, configuration]) => {
    const image = configuration?.image;
    if (typeof image !== "string" || image.length === 0) {
      throw new Error("Assessment runtime image must use an immutable sha256 digest");
    }
    if (image.includes("$")) {
      if (candidateImages.get(service) !== image) throw new Error("Unsupported assessment candidate image variable");
      return [];
    }
    requirePinned(image, compose);
    return Array.isArray(configuration.profiles) && configuration.profiles.includes("assessment")
      && inactiveScanners.has(image) ? [] : [image];
  });
  return [...new Set([...infrastructure, ...scanners])].sort();
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const image of assessmentImages(process.argv[2])) {
    process.stdout.write(`${image}\n`);
  }
}
