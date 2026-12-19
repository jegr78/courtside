import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const packages = ["frontend", "acceptance", "lighthouse", "site"];
const manifest = (name) => JSON.parse(readFileSync(new URL(`../${name}/package.json`, import.meta.url), "utf8"));

function literalOverrides(overrides, path = []) {
  return Object.entries(overrides ?? {}).flatMap(([name, value]) => typeof value === "object"
    ? literalOverrides(value, [...path, name])
    : value.startsWith("$") ? [] : [[...path, name].join(" > ") + ` = ${value}`]);
}

test("given every npm package, when its overrides are read, then each names a direct dependency Dependabot moves", () => {
  // given / when
  const literals = packages.flatMap((name) => literalOverrides(manifest(name).overrides).map((entry) => `${name}: ${entry}`));

  // then
  assert.deepEqual(literals, [], "Dependabot never moves an override, so it references a direct dependency with $name");
});

test("given every npm package, when a $ override is read, then the dependency it names is declared directly", () => {
  // given
  const references = packages.flatMap((name) => {
    const pkg = manifest(name);
    const direct = { ...pkg.dependencies, ...pkg.devDependencies };
    const names = (overrides) => Object.values(overrides ?? {}).flatMap((value) =>
      typeof value === "object" ? names(value) : value.startsWith("$") ? [value.slice(1)] : []);
    return names(pkg.overrides).map((reference) => [name, reference, direct[reference]]);
  });

  // when / then
  for (const [name, reference, version] of references) {
    assert.ok(version, `${name} overrides with $${reference}, which it does not declare`);
  }
});
