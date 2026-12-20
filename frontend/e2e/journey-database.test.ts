import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { journeyDatabaseCommand } from "./journey-database";

describe("journeyDatabaseCommand", () => {
  it("given the journey database, when it starts, then a slow statement and a lock wait name their process and transaction", () => {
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
        "log_checkpoints=on"
      ]));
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
  });
});
