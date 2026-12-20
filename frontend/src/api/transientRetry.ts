import { abortReason } from "./abortable";
import { ApiError } from "./client";

const PASSING_STATUSES = new Set([429, 502, 503, 504]);
const GROWING_WAITS_SECONDS = [2, 4, 8];
const STEADY_WAIT_SECONDS = 30;

export function passingRefusal(failure: unknown): failure is ApiError {
  return failure instanceof ApiError && PASSING_STATUSES.has(failure.status);
}

/**
 * Repeats a read the server refused for a passing reason until it answers. Any other failure, and
 * an aborted signal, ends the attempts by rejecting.
 */
export async function retryTransient<T>(attempt: () => Promise<T>,
                                        { signal, refused }: { signal?: AbortSignal; refused?: (failure: ApiError) => void } = {}): Promise<T> {
  for (let attempts = 0; ; attempts++) {
    signal?.throwIfAborted();
    try {
      return await attempt();
    } catch (failure) {
      signal?.throwIfAborted();
      if (!passingRefusal(failure)) throw failure;
      refused?.(failure);
      await wait(waitSeconds(failure, attempts) * 1000, signal);
      await visible(signal);
    }
  }
}

function waitSeconds(failure: ApiError, attempts: number): number {
  const advised = failure.retryAfterSeconds;
  if (advised !== undefined && advised > 0) return Math.min(advised, STEADY_WAIT_SECONDS);
  return GROWING_WAITS_SECONDS[attempts] ?? STEADY_WAIT_SECONDS;
}

function wait(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      if (signal) reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}

function visible(signal?: AbortSignal): Promise<void> {
  if (document.visibilityState !== "hidden") return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const shown = () => {
      if (document.visibilityState === "hidden") return;
      stop();
      resolve();
    };
    const cancel = () => {
      stop();
      if (signal) reject(abortReason(signal));
    };
    const stop = () => {
      document.removeEventListener("visibilitychange", shown);
      signal?.removeEventListener("abort", cancel);
    };
    document.addEventListener("visibilitychange", shown);
    signal?.addEventListener("abort", cancel, { once: true });
  });
}
