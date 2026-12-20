import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { journeyDatabaseCommand, retainDatabaseLog } from "./journey-database";

describe("journeyDatabaseCommand", () => {
  it("given the journey database, when it starts, then a slow statement and a lock wait name their process and transaction", () => {
    // given
    const loggedAfterMilliseconds = 250;

    // when
    const command = journeyDatabaseCommand();

    // then
    expect(command[0], "the image's own server binary still starts").toBe("postgres");
    const settings = command.slice(1).filter((_, index) => index % 2 === 1);
    expect(command.slice(1).filter((_, index) => index % 2 === 0).every((flag) => flag === "-c"),
      "every setting is passed as a server option").toBe(true);
    expect(settings, "a slow statement is logged with its duration, and a lock wait with its holder").toEqual(
      expect.arrayContaining([
        "log_min_duration_statement=250",
        "log_line_prefix=%m [%p] %x %a ",
        "log_lock_waits=on",
        "log_checkpoints=on",
        `deadlock_timeout=${loggedAfterMilliseconds}ms`
      ]));
    expect(settings, "a lock wait is reported as soon as a statement as slow would be")
      .toContain(`log_min_duration_statement=${loggedAfterMilliseconds}`);
    expect(settings, "a logged statement never carries the member data bound to it").toContain("log_parameter_max_length=0");
  });

  it("given the journey setup, when its database container is built, then it starts with these settings", () => {
    // given
    const setup = readFileSync(resolve(import.meta.dirname, "global-setup.ts"), "utf8");

    // when
    const database = setup.slice(setup.indexOf("new GenericContainer(deployedPostgresImage())"));
    const startedWith = database.slice(0, database.indexOf(".start()"));

    // then
    expect(startedWith, "the database the journeys run against is started with the logging settings")
      .toContain(".withCommand(journeyDatabaseCommand())");
    expect(database, "its log is kept for every run, not only for a failed test")
      .toContain("retainDatabaseLog(postgres, ");
  });

  it("given the database logs in pieces, when the run ends, then every line is kept on disk without secrets", async () => {
    // given
    const output = new PassThrough();
    const path = join(mkdtempSync(join(tmpdir(), "journey-database-")), "postgres.log");
    const opaque = "S3B4ajNzampIdEFFVnd4MTROYU5ic1dibjMwTFJDYmxwNWN0";

    // when
    const retained = retainDatabaseLog({ logs: () => Promise.resolve(output) }, path);
    await retained.started;
    output.write("2026-12-15 21:58:30.574 UTC [482] 2721 LOG:  process 482 still wai");
    output.write("ting for ShareLock\n2026-12-15 21:58:30.574 UTC [482] 2721 DETAIL:  Process holding the lock: 477.\n");
    output.end(`2026-12-15 21:58:34.575 UTC [477] 2720 LOG:  duration: 4999.600 ms  statement: UPDATE x SET y = '${opaque}'`);
    await retained.finished;

    // then
    const lines = readFileSync(path, "utf8").trimEnd().split("\n");
    expect(lines, "every line arrives whole, the unterminated last one included").toHaveLength(3);
    expect(lines[1]).toContain("Process holding the lock: 477.");
    expect(lines[2]).toContain("duration: 4999.600 ms");
    expect(lines.join("\n"), "an opaque value is redacted as the container logs are").not.toContain(opaque);
  });
});
