import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { refreshWhileVisible } from "./visibleRefresh";

let visibility: DocumentVisibilityState = "visible";

function becomes(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("given a visible page, when the interval elapses, then it refreshes", () => {
  // given
  const refresh = vi.fn();
  const stop = refreshWhileVisible(refresh, 60_000);

  // when
  vi.advanceTimersByTime(60_000);

  // then
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it("given a hidden page, when the interval elapses, then it does not refresh", () => {
  // given
  const refresh = vi.fn();
  const stop = refreshWhileVisible(refresh, 60_000);
  becomes("hidden");

  // when
  vi.advanceTimersByTime(10 * 60_000);

  // then
  expect(refresh, "a hidden tab sends nothing").not.toHaveBeenCalled();
  stop();
});

it("given a hidden page, when it becomes visible, then it refreshes at once", () => {
  // given
  const refresh = vi.fn();
  const stop = refreshWhileVisible(refresh, 60_000);
  becomes("hidden");
  vi.advanceTimersByTime(5 * 60_000);

  // when
  becomes("visible");

  // then
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it("given a visible page, when the window regains focus, then it refreshes at once", () => {
  // given
  const refresh = vi.fn();
  const stop = refreshWhileVisible(refresh, 60_000);

  // when
  window.dispatchEvent(new Event("focus"));

  // then
  expect(refresh).toHaveBeenCalledTimes(1);
  stop();
});

it("given a stopped refresh, when time passes and the page returns, then nothing refreshes", () => {
  // given
  const refresh = vi.fn();
  refreshWhileVisible(refresh, 60_000)();

  // when
  vi.advanceTimersByTime(60_000);
  becomes("hidden");
  becomes("visible");
  window.dispatchEvent(new Event("focus"));

  // then
  expect(refresh).not.toHaveBeenCalled();
});
