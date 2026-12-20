import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import { retryTransient } from "./transientRetry";

const busy = (retryAfterSeconds?: number) => new ApiError(503, {
  type: "urn:courtside:error:database-lock-unavailable", title: "Busy", status: 503
}, retryAfterSeconds);

describe("retryTransient", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("given a refusal that names its wait, when it is retried, then the next attempt follows after that wait", async () => {
    // given
    vi.useFakeTimers();
    const attempt = vi.fn().mockRejectedValueOnce(busy(1)).mockResolvedValue("answer");
    const refused = vi.fn();

    // when
    const result = retryTransient(attempt, { refused });
    await vi.advanceTimersByTimeAsync(999);
    const attemptsBeforeTheWait = attempt.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);

    // then
    expect(attemptsBeforeTheWait, "nothing is asked again before the server's wait is over").toBe(1);
    expect(attempt, "the server's own wait decides when to ask again").toHaveBeenCalledTimes(2);
    await expect(result).resolves.toBe("answer");
    expect(refused).toHaveBeenCalledOnce();
  });

  it("given refusals without a named wait, when they repeat, then the waits grow to thirty seconds and stay there", async () => {
    // given
    vi.useFakeTimers();
    const attemptTimes: number[] = [];
    const attempt = vi.fn(() => {
      attemptTimes.push(Date.now());
      return Promise.reject(new ApiError(502));
    });
    const controller = new AbortController();

    // when
    const result = retryTransient(attempt, { signal: controller.signal }).catch((reason: unknown) => reason);
    await vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 30_000 + 30_000);
    controller.abort();
    await result;

    // then
    const waits = attemptTimes.slice(1).map((time, index) => time - attemptTimes[index]);
    expect(waits, "two, four and eight seconds, then every thirty").toEqual([2_000, 4_000, 8_000, 30_000, 30_000]);
  });

  it("given a refusal that names a very long wait, when it is retried, then the next attempt follows within thirty seconds", async () => {
    // given
    vi.useFakeTimers();
    const attempt = vi.fn().mockRejectedValueOnce(busy(3_600)).mockResolvedValue("answer");

    // when
    const result = retryTransient(attempt);
    await vi.advanceTimersByTimeAsync(30_000);

    // then
    expect(attempt, "a proxy's long wait does not hold the page for an hour").toHaveBeenCalledTimes(2);
    await expect(result).resolves.toBe("answer");
  });

  it.each([429, 502, 503, 504])("given status %i, when it is refused, then it counts as passing", async (status) => {
    // given
    vi.useFakeTimers();
    const attempt = vi.fn().mockRejectedValueOnce(new ApiError(status)).mockResolvedValue("answer");

    // when
    const result = retryTransient(attempt);
    await vi.advanceTimersByTimeAsync(2_000);

    // then
    await expect(result).resolves.toBe("answer");
  });

  it.each([
    ["an unauthenticated answer", new ApiError(401)],
    ["a server error", new ApiError(500)],
    ["a network failure", new TypeError("Failed to fetch")]
  ])("given %s, when it is refused, then it is not asked again", async (_, failure) => {
    // given
    const attempt = vi.fn().mockRejectedValue(failure);
    const refused = vi.fn();

    // when
    const result = retryTransient(attempt, { refused });

    // then
    await expect(result).rejects.toBe(failure);
    expect(attempt).toHaveBeenCalledOnce();
    expect(refused, "only a passing refusal is reported as one").not.toHaveBeenCalled();
  });

  it("given a pending retry, when its caller goes away, then nothing is asked again", async () => {
    // given
    vi.useFakeTimers();
    const attempt = vi.fn().mockRejectedValue(busy(1));
    const controller = new AbortController();
    const outcome = retryTransient(attempt, { signal: controller.signal }).catch((reason: unknown) => reason);
    await vi.advanceTimersByTimeAsync(0);

    // when
    controller.abort();
    await vi.advanceTimersByTimeAsync(60_000);

    // then
    expect((await outcome as Error).name, "the caller learns that it gave up").toBe("AbortError");
    expect(attempt, "a retry for a caller that left would answer nobody").toHaveBeenCalledOnce();
  });

  it("given a hidden page, when the wait is over, then the next attempt waits until the page is shown", async () => {
    // given
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const attempt = vi.fn().mockRejectedValueOnce(busy(1)).mockResolvedValue("answer");
    const result = retryTransient(attempt);
    await vi.advanceTimersByTimeAsync(60_000);
    const attemptsWhileHidden = attempt.mock.calls.length;

    // when
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);

    // then
    expect(attemptsWhileHidden, "a hidden page does not keep asking").toBe(1);
    await expect(result).resolves.toBe("answer");
  });
});
