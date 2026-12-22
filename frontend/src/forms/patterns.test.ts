import { expect, it } from "vitest";

const sources = import.meta.glob<string>("../**/*.tsx", { query: "?raw", import: "default", eager: true });

it("given every pattern a form states, when a browser compiles it, then none is dropped as invalid", () => {
  // given
  const patterns = Object.entries(sources).filter(([file]) => !file.includes(".test."))
    .flatMap(([file, source]) => [...source.matchAll(/ pattern="([^"]+)"/g)].map(([, pattern]) => ({ file, pattern })));

  // when / then
  expect(patterns.length, "the registration form states one").toBeGreaterThan(0);
  patterns.forEach(({ file, pattern }) =>
    expect(() => new RegExp(pattern, "v"), `${file} states ${pattern}`).not.toThrow());
});
