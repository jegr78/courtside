import { once } from "node:events";
import type { Readable } from "node:stream";
import { applicationLogFile } from "./browser-diagnostics";

// Process and transaction on every line let a lock wait's holder be matched with its own statements.
export function journeyDatabaseCommand(): string[] {
  return ["postgres",
    "-c", "log_min_duration_statement=250",
    "-c", "log_parameter_max_length=0",
    "-c", "deadlock_timeout=250ms",
    "-c", "log_line_prefix=%m [%p] %x %a ",
    "-c", "log_lock_waits=on",
    "-c", "log_checkpoints=on"];
}

export interface DatabaseLogRetention {
  started: Promise<void>;
  finished: Promise<void>;
}

/** Writes every line the database logs to `path`, redacted, until its log stream ends. */
export function retainDatabaseLog(container: { logs(): Promise<Readable> }, path: string): DatabaseLogRetention {
  const file = applicationLogFile(path);
  const stream = container.logs();
  const started = stream.then(() => undefined);
  const finished = stream.then(async (output) => {
    output.on("data", (chunk: Buffer | string) => file.append(chunk));
    await once(output, "end");
    file.close();
  });
  return { started, finished };
}
