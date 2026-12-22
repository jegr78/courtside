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

it("given the username field of the registration, when names are checked against it, then it allows what the server allows", () => {
  // given
  const [, pattern] = / pattern="([^"]+)"/.exec(sources["../views/RegisterView.tsx"])!;
  const allowed = new RegExp(`^(?:${pattern})$`, "v");

  // when / then
  expect(["roe.john", "doe_jane-2"].every((name) => allowed.test(name))).toBe(true);
  expect(["Jane", "jane doe", "jane@example.org", ""].some((name) => allowed.test(name))).toBe(false);
});
