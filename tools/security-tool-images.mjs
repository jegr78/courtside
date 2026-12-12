import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repository = join(dirname(fileURLToPath(import.meta.url)), "..");
let yaml;
function loadYaml(text) {
  yaml ??= createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");
  return yaml.load(text);
}
const digestPinned = /^[^\s@$]+:[\w.-]+@sha256:[a-f0-9]{64}$/;

export function securityComposeFile(root = repository) {
  return join(root, "deploy", "compose.security.yaml");
}

export function deployedSecurityImage(service, composeText = readFileSync(securityComposeFile(), "utf8")) {
  const image = loadYaml(composeText ?? "")?.services?.[service]?.image;
  if (typeof image !== "string" || !digestPinned.test(image)) {
    throw new Error(`deploy/compose.security.yaml pins no image by digest for the ${service} service`);
  }
  return image;
}

export function imageTag(image) {
  const at = image.indexOf("@");
  return image.slice(image.lastIndexOf(":", at) + 1, at);
}

export function resolveRunContract(contract, composeText) {
  return {
    ...contract,
    tools: contract.tools.map(({ id, version, imageService, testIds }) => ({
      id,
      version: imageService === undefined ? version : imageTag(deployedSecurityImage(imageService, composeText)),
      testIds
    }))
  };
}

export function readRunContract(contractLocation) {
  const contractPath = contractLocation instanceof URL ? fileURLToPath(contractLocation) : contractLocation;
  const contract = JSON.parse(readFileSync(contractPath, "utf8"));
  const compose = securityComposeFile(dirname(dirname(contractPath)));
  const needsCompose = contract.tools.some(({ imageService }) => imageService !== undefined);
  return resolveRunContract(contract, needsCompose ? readFileSync(compose, "utf8") : null);
}

export function readSecurityPolicy(file, service, root = repository) {
  const policy = JSON.parse(readFileSync(join(root, "security", file), "utf8"));
  if (Object.hasOwn(policy, "image")) {
    throw new Error(`security/${file} names its own image; deploy/compose.security.yaml pins the ${service} service`);
  }
  return { ...policy, image: deployedSecurityImage(service, readFileSync(securityComposeFile(root), "utf8")) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.stdout.write(`${deployedSecurityImage(process.argv[2])}\n`);
}
