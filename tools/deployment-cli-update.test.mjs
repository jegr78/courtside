import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, readFileSync, realpathSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { executable } from "./deployment-archive.mjs";

import { fixture, releaseArchive, usePostgres17, usePostgres18, useLegacyVolume, run, initialize,
  makeInstalledManifestLegacy } from "./deployment-cli-fixture.mjs";

test("given a newer exact release, when update becomes healthy, then it selects only that verified release", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");

    // when
    const result = run(context.archive, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.1")));
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.1$/m);
    assert.match(readFileSync(join(context.target, "config", ".env"), "utf8"),
      new RegExp(`^COURTSIDE_IMAGE_DIGEST="${"b".repeat(64)}"$`, "m"));
    assert.equal(readdirSync(join(context.target, "backups")).length, 1);
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.match(invocations, /image pull ghcr\.io\/jegr78\/courtside@sha256:/);
    assert.match(invocations, / stop app/);
    assert.match(invocations, / up -d --wait/);
    assert.doesNotMatch(invocations, / down .*--volumes| down --volumes/);
  });
});

test("given an installed PostgreSQL 17 release, when the candidate launcher updates to PostgreSQL 19, then it restores into an isolated volume before switching", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.1")));
    assert.match(readFileSync(join(context.target, "config", ".env"), "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="example-club_db-pg19-0\.1\.1"$/m);
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.match(invocations, /compose\.database-upgrade\.yaml.* up -d --wait db/);
    assert.match(invocations, /compose\.database-upgrade\.yaml.* pg_restore .*--single-transaction/);
    const stopped = invocations.indexOf(" stop app");
    const dumped = invocations.indexOf("pg_dump --format=custom");
    assert.ok(stopped >= 0 && stopped < dumped, "nothing can be written after the dump, because the application stopped before it");
    assert.ok(dumped < invocations.indexOf("pg_restore --no-owner"), "the dump taken after the stop is the one restored");
    assert.doesNotMatch(invocations.slice(stopped, invocations.lastIndexOf(" rm -f app")), / up -d app$/m,
      "the old application stays down until the new release starts");
  });
});

test("given an installed PostgreSQL 18 release, when the candidate launcher updates to PostgreSQL 19, then it restores into an isolated volume and keeps the old one for rollback", () => {
  fixture((context) => {
    // given
    usePostgres18(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    assert.match(readFileSync(join(context.target, "config", ".env"), "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="example-club_db-pg18"$/m);
    const next = releaseArchive(context.root, "0.1.1");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(context.target, "config", ".env"), "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="example-club_db-pg19-0\.1\.1"$/m, "the PostgreSQL 19 cluster gets a volume of its own");
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.match(invocations, /compose\.database-upgrade\.yaml.* pg_restore .*--single-transaction/);
    assert.doesNotMatch(invocations, /volume rm example-club_db-pg18/, "the PostgreSQL 18 volume stays for a rollback");
  });
});

test("given operator roles in the installed PostgreSQL 18 cluster, when the update moves to PostgreSQL 19, then their roles, memberships and settings reach the new cluster before the data", () => {
  fixture((context) => {
    // given
    usePostgres18(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    const carried = readFileSync(join(context.root, "docker-target-globals.sql"), "utf8");
    assert.match(carried, /^CREATE ROLE ops_monitor;$/m, "an operator role is created in the new cluster");
    assert.match(carried, /^GRANT pg_monitor TO ops_monitor /m, "its membership comes along");
    assert.match(carried, /^ALTER ROLE ops_monitor SET statement_timeout TO '5s';$/m, "its own settings come along");
    assert.match(carried, /^ALTER DATABASE courtside SET work_mem TO '8MB';$/m, "the database's settings come along");
    assert.match(carried, /^ALTER DATABASE courtside CONNECTION LIMIT = 50;$/m, "the database's connection limit comes along");
    assert.match(carried, /^COMMENT ON DATABASE courtside IS 'club database';$/m, "the database's comment comes along");
    assert.match(carried, /^REVOKE CONNECT,TEMPORARY ON DATABASE courtside FROM PUBLIC;$/m, "a revoked default privilege stays revoked");
    assert.match(carried, /^GRANT CONNECT ON DATABASE courtside TO ops_monitor;$/m, "a database privilege of an operator role comes along");
    assert.doesNotMatch(carried, /^CREATE DATABASE /m, "the target database is not created a second time");
    assert.match(carried, /^ALTER ROLE reporting IN DATABASE courtside SET search_path TO '\$user', 'public';$/m,
      "a role's settings in the database come along with their list quoting");
    assert.doesNotMatch(carried, /^CREATE ROLE courtside;$/m, "the bootstrap role the target image created is not created twice");
    const guard = /^\\restrict ([A-Za-z0-9]{32,})\n[\s\S]*\n\\unrestrict \1\n$/.exec(carried);
    assert.ok(guard, "the whole carried stream runs inside one restricted block under a fresh key");
    assert.equal(carried.match(/^\\(un)?restrict /gm).length, 2, "no meta-command of the source dump reopens the block");
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.match(invocations, /--project-name example-club .*exec -T db pg_dumpall --globals-only/,
      "the roles are read from the installed cluster");
    assert.match(invocations, /exec -T db pg_dump --create --schema-only --no-owner --exclude-schema=\* /,
      "the database's properties are read without any schema object whose text could look like one");
    const carriedAt = invocations.search(/-database-upgrade-[^\n]* psql -v ON_ERROR_STOP=1/);
    assert.ok(carriedAt >= 0 && carriedAt < invocations.indexOf("pg_restore --no-owner"),
      "the roles exist in the target before the data and its grants are restored");
  });
});

test("given a cluster without operator settings, when the update moves to PostgreSQL 19, then only the roles are carried and the update completes", () => {
  fixture((context) => {
    // given
    usePostgres18(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-no-settings"), "");

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    const carried = readFileSync(join(context.root, "docker-target-globals.sql"), "utf8");
    assert.match(carried, /^CREATE ROLE ops_monitor;$/m, "the roles are still carried");
    assert.doesNotMatch(carried, /DATABASE courtside/, "a database without settings, privileges or comment adds no statement");
  });
});

for (const [marker, situation, reason] of [
  ["docker-fail-globals", "cluster roles that cannot be read", "the installed cluster's roles could not be read"],
  ["docker-fail-schema", "database settings that cannot be read", "the installed database's settings could not be read"],
  ["docker-fail-apply-globals", "cluster roles that cannot be created", "the installed cluster's roles could not be carried over"],
  ["docker-unsafe-schema", "a setting spanning lines and a cast outside any schema",
    "the installed database holds properties the update cannot carry safely"],
  ["docker-missing-role", "a role the new cluster lacks after carrying", "the new cluster lacks roles or memberships: ops_monitor,ops_monitor>pg_monitor"]]) {
  test(`given ${situation}, when the update moves to PostgreSQL 19, then it refuses before release selection and keeps the old release`, () => {
    fixture((context) => {
      // given
      usePostgres18(context.archive);
      const initialized = initialize(context);
      assert.equal(initialized.status, 0, initialized.stderr);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(join(context.root, marker), "");

      // when
      const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);

      // then
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, new RegExp(`PostgreSQL 19 migration failed before release selection: ${reason}`));
      assert.equal(realpathSync(join(context.target, "current")), realpathSync(join(context.target, "releases", "0.1.0")));
      const invocations = readFileSync(context.dockerLog, "utf8");
      assert.doesNotMatch(invocations, /pg_restore --no-owner/, "no data is restored without its roles");
      assert.match(invocations, /-database-upgrade-\d+ [^\n]*down --volumes --remove-orphans/, "the isolated target is removed with its volume");
      assert.deepEqual(readdirSync(context.target).filter((name) => name.startsWith(".database-upgrade.partial.")), [],
        "no runtime directory of the attempt is left behind");
    });
  });
}

test("given an installed PostgreSQL 19 release, when an archive with PostgreSQL 18 is offered, then the update is refused before Docker runs", () => {
  fixture((context) => {
    // given
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const older = releaseArchive(context.root, "0.1.1");
    usePostgres18(older);
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(older, context.target,
      ["update", "--archive", older, "--yes"], context.environment);

    // then
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unsupported bundled PostgreSQL major update 19 to 18/);
    assert.doesNotMatch(readFileSync(context.dockerLog, { encoding: "utf8", flag: "a+" }), /pg_restore|compose.* up /);
  });
});

test("given an installation without an explicit volume, when it updates within its major, then it adopts its existing volume", () => {
  fixture((context) => {
    // given
    useLegacyVolume(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const environmentFile = join(context.target, "config", ".env");
    writeFileSync(environmentFile, readFileSync(environmentFile, "utf8")
      .replace(/^COURTSIDE_DATABASE_VOLUME=.*\n/m, ""));
    const next = releaseArchive(context.root, "0.1.1");

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(environmentFile, "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="example-club_db"$/m);
  });
});

test("given a PostgreSQL 17 restore failure, when update runs, then the old release stays selected and running", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-fail-match"), "pg_restore --no-owner --single-transaction");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /PostgreSQL 19 migration failed before release selection/);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
      /^release=0\.1\.0$/m);
    assert.match(readFileSync(context.dockerLog, "utf8"), /compose\.database-upgrade\.yaml.* down --volumes/);
  });
});

test("given the application cannot stop, when a major update runs, then it refuses before the dump and starts the application again", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-fail-match"), "stop app");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /could not stop the application before its dump/);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
      /^release=0\.1\.0$/m);
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.doesNotMatch(invocations, /pg_dump/);
    assert.match(invocations, / up -d app$/m, "the old application runs again");
  });
});

for (const [failure, situation] of [
  ["pg_dump --format=custom", "the dump fails"],
  ["image pull", "the pull fails"],
  ["pg_restore --no-owner --single-transaction", "the restore fails"],
  ["rm -f app", "the stopped application cannot be removed"]]) {
  test(`given ${situation}, when a major update exits, then the old application runs again on the old release`, () => {
    fixture((context) => {
      // given
      usePostgres18(context.archive);
      const initialized = initialize(context);
      assert.equal(initialized.status, 0, initialized.stderr);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(join(context.root, "docker-fail-match"), failure);
      rmSync(context.dockerLog, { force: true });

      // when
      const result = run(next, context.target,
        ["update", "--archive", next, "--yes"], context.environment);

      // then
      assert.notEqual(result.status, 0);
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
        /^release=0\.1\.0$/m);
      const invocations = readFileSync(context.dockerLog, "utf8");
      assert.ok(invocations.search(/ up -d app$/m) > invocations.indexOf(" stop app"), "the stop is taken back");
    });
  });
}

for (const [situation, script, resumes] of [
  ["the new selection cannot be stored", "exit 1", true],
  ["a signal arrives right after the new selection is stored", '"$real" "$@"; kill -TERM "$PPID"; exit 0', false]]) {
  test(`given ${situation}, when a major update exits, then the old application ${resumes ? "runs again" : "stays down"}`, () => {
    fixture((context) => {
      // given
      usePostgres18(context.archive);
      const initialized = initialize(context);
      assert.equal(initialized.status, 0, initialized.stderr);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(join(context.root, "bin", "mv"), `#!/bin/sh
real=${executable("mv")}
case "$*" in *"/.courtside-transaction") ${script} ;; esac
exec "$real" "$@"
`, { mode: 0o755 });
      rmSync(context.dockerLog, { force: true });

      // when
      const result = run(next, context.target,
        ["update", "--archive", next, "--yes"], context.environment);

      // then
      assert.notEqual(result.status, 0);
      const invocations = readFileSync(context.dockerLog, "utf8");
      assert.match(invocations, / rm -f app$/m, "the update reached the point of selection");
      assert.equal(/ up -d app$/m.test(invocations), resumes,
        "writes to the old database after the selection would be lost");
      assert.equal(existsSync(join(context.target, ".courtside-transaction")), !resumes);
    });
  });
}

test("given an application that cannot start again, when a major update exits, then the operator reads how to start it", () => {
  fixture((context) => {
    // given
    usePostgres18(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-fail-match"), " app");

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /The application stays stopped; start it with: \S+\/current\/courtside up/);
  });
});

const externalDatabase = {
  recipe: "existing-infrastructure",
  database_url: "jdbc:postgresql://database.example.org:5432/courtside",
  database_username: "courtside",
};

test("given an external server on the new major, when the update runs, then it dumps with the new release's tools and moves no volume", () => {
  fixture((context) => {
    // given
    usePostgres18(context.archive);
    const environment = { ...context.environment, COURTSIDE_DATABASE_PASSWORD: "external-private-value" };
    const initialized = initialize(context, externalDatabase, environment);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.1$/m);
    const invocations = readFileSync(context.dockerLog, "utf8");
    assert.match(invocations, /postgres:19-alpine@\S+ pg_dump --host database\.example\.org --port 5432 --username courtside --format=custom --no-owner courtside$/m,
      "older tools refuse a newer server");
    assert.doesNotMatch(invocations, /database-upgrade/);
    assert.doesNotMatch(invocations, /external-private-value/);
    assert.deepEqual(readdirSync(context.target).filter((name) => name.startsWith(".pg-backup.")), []);
  });
});

for (const [version, expected] of [
  ["180006", /release 0\.1\.1 needs PostgreSQL 19 and the external database runs 18; upgrade the server first, then update/],
  ["unreadable", /the external database reports an unknown version/]]) {
  test(`given an external server that reports ${version}, when the update runs, then it refuses before the dump`, () => {
    fixture((context) => {
      // given
      usePostgres18(context.archive);
      const environment = { ...context.environment, COURTSIDE_DATABASE_PASSWORD: "external-private-value" };
      const initialized = initialize(context, externalDatabase, environment);
      assert.equal(initialized.status, 0, initialized.stderr);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(join(context.root, "docker-server-version"), `${version}\n`);
      rmSync(context.dockerLog, { force: true });

      // when
      const result = run(next, context.target, ["update", "--archive", next, "--yes"], environment);

      // then
      assert.equal(result.status, 2);
      assert.match(result.stderr, expected);
      assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /pg_dump| stop app/);
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
    });
  });
}

test("given the stopped application cannot be removed, when the major update exits, then the old release stays selected and the target volume goes", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-fail-match"), "rm -f app");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /update could not remove the stopped application; recovery unit .* is ready/);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
      /^release=0\.1\.0$/m);
    assert.match(readFileSync(context.dockerLog, "utf8"),
      /volume rm example-club_db-pg19-0\.1\.1/);
  });
});

test("given PostgreSQL 19 health fails after selection, when update runs, then it restores the PostgreSQL 17 release automatically", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-fail-target-health"), "once\n");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /restored release 0\.1\.0 with its original PostgreSQL 17 volume/);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
      /^release=0\.1\.0$/m);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.0")));
    assert.ok(readFileSync(context.dockerLog, "utf8").match(/ up -d --wait/g).length >= 3);
  });
});

test("given an operator override, when a PostgreSQL major update is requested, then it refuses before Docker or downtime", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const initialized = initialize(context);
    assert.equal(initialized.status, 0, initialized.stderr);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.target, "config", "local.override.yaml"), "services: {}\n");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /database major update.*local override/);
    assert.ok(!existsSync(context.dockerLog));
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
      /^release=0\.1\.0$/m);
  });
});

test("given a custom image or separated identities, when a PostgreSQL major update is requested, then it fails closed before Docker", () => {
  for (const scenario of [
    {
      changes: {
        overlays: "custom-image",
        custom_image_repository: "registry.example.org/courtside",
        custom_image_digest: "d".repeat(64),
      },
      environment: {},
      expected: /custom image/,
    },
    {
      changes: { overlays: "database-identities" },
      environment: {},
      expected: /database major update is unavailable with the database-identities overlay/,
    },
  ]) {
    fixture((context) => {
      // given
      usePostgres17(context.archive);
      const environment = { ...context.environment, ...scenario.environment };
      const initialized = initialize(context, scenario.changes, environment);
      assert.equal(initialized.status, 0, initialized.stderr);
      const next = releaseArchive(context.root, "0.1.1");
      rmSync(context.dockerLog, { force: true });

      // when
      const result = run(next, context.target,
        ["update", "--archive", next, "--yes"], environment);

      // then
      assert.equal(result.status, 2);
      assert.match(result.stderr, scenario.expected);
      assert.ok(!existsSync(context.dockerLog));
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
        /^release=0\.1\.0$/m);
    });
  }
});

test("given an installed release before booking seed images, when it is backed up and updated, then legacy recovery stays readable", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    makeInstalledManifestLegacy(context.target);
    const backup = run(context.archive, context.target, ["backup"], context.environment);
    assert.equal(backup.status, 0, backup.stderr);
    const legacyRecovery = join(context.target, "backups",
      readdirSync(join(context.target, "backups")).find((entry) => entry.startsWith("recovery-")));
    const next = releaseArchive(context.root, "0.1.1");

    // when
    const update = run(context.archive, context.target,
      ["update", "--archive", next, "--yes"], context.environment);
    const restoreCheck = run(context.archive, context.target,
      ["restore-check", "--recovery", legacyRecovery], {
        ...context.environment,
        COURTSIDE_RESTORE_USERNAME: "doe.jane",
        COURTSIDE_RESTORE_PASSWORD: "restore-private-value",
      });

    // then
    assert.equal(update.status, 0, update.stderr);
    assert.equal(restoreCheck.status, 0, restoreCheck.stderr);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.1")));
  });
});

test("given update pull or health failure, when update runs, then it reports the recoverable state without database rollback", () => {
  for (const [failure, expectedRelease] of [["image pull", "0.1.0"], ["up -d --wait", "0.1.1"]]) {
    fixture((context) => {
      // given
      assert.equal(initialize(context).status, 0);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(join(context.root, "docker-fail-match"), failure);

      // when
      const result = run(context.archive, context.target, ["update", "--archive", next, "--yes"],
        context.environment);

      // then
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /recovery unit/);
      assert.match(result.stderr, /database rollback was not attempted/);
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"),
        new RegExp(`^release=${expectedRelease.replaceAll(".", "\\.")}$`, "m"));
    });
  }
});

test("given the same or an older release, when update is requested, then Docker never runs it against the current schema", () => {
  for (const version of ["0.1.0", "0.0.9", "0.1.0-rc.9"]) {
    fixture((context) => {
      // given
      assert.equal(initialize(context).status, 0);
      const candidate = releaseArchive(context.root, version);

      // when
      const result = run(context.archive, context.target,
        ["update", "--archive", candidate, "--yes"], context.environment);

      // then
      assert.equal(result.status, 2);
      assert.match(result.stderr, /downgrade needs a complete recovery-unit restore/);
      assert.ok(!existsSync(context.dockerLog));
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
    });
  }
});

test("given numeric release candidates, when update compares them, then semantic identifier order wins", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const older = releaseArchive(context.root, "0.1.0-rc.9");

    // when
    const result = run(context.archive, context.target,
      ["update", "--archive", older, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /downgrade needs a complete recovery-unit restore/);
  }, "0.1.0-rc.10");

  fixture((context) => {
    assert.equal(initialize(context).status, 0);
    const newer = releaseArchive(context.root, "0.1.0-rc.11");
    const result = run(context.archive, context.target,
      ["update", "--archive", newer, "--yes"], context.environment);
    assert.equal(result.status, 0, result.stderr);
  }, "0.1.0-rc.10");
});

test("given consecutive nightly archives, when update compares their run identifiers, then the later run is newer", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const newer = releaseArchive(context.root, "0.1.0-nightly.101");

    // when
    const result = run(context.archive, context.target,
      ["update-check", "--archive", newer], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /update=available/);
  }, "0.1.0-nightly.100");
});

test("given a branch nightly manifest, when init reads its claimed signer, then it refuses the unofficial archive", () => {
  fixture((context) => {
    // given
    const manifest = join(context.archive, "manifest.json");
    const body = JSON.parse(readFileSync(manifest, "utf8"));
    body.signer = "https://github.com/jegr78/courtside/.github/workflows/nightly-image.yml@refs/heads/feature";
    writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);

    // when
    const result = initialize(context);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /does not bind nightly/);
  }, "0.1.0-nightly.100");
});

test("given a recovery unit from the prior release, when the installation has updated, then its own image validates it", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    assert.equal(run(context.archive, context.target,
      ["update", "--archive", next, "--yes"], context.environment).status, 0);
    const recovery = join(context.target, "backups",
      readdirSync(join(context.target, "backups")).find((name) => name.includes("-0.1.0-")));

    // when
    const result = run(context.archive, context.target, ["restore-check", "--recovery", recovery], {
      ...context.environment,
      COURTSIDE_RESTORE_USERNAME: "doe.jane",
      COURTSIDE_RESTORE_PASSWORD: "restore-private-value",
    });

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Recovery unit .*0\.1\.0.* passed login and domain-data probes/);
  });
});

test("given configuration from before recovery material was explicit, when update runs, then it migrates to included recovery", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const configuration = join(context.target, "config", "installation.conf");
    writeFileSync(configuration, readFileSync(configuration, "utf8")
      .split("\n").filter((line) => !line.startsWith("recovery_material=")).join("\n"));
    const next = releaseArchive(context.root, "0.1.1");

    // when
    const result = run(context.archive, context.target,
      ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(configuration, "utf8"), /^recovery_material=included$/m);
    const recovery = join(context.target, "backups", readdirSync(join(context.target, "backups"))[0]);
    assert.ok(existsSync(join(recovery, "configuration", ".env")));
  });
});

function mailVersion(archive, tag) {
  const compose = join(archive, "compose.stalwart.yaml");
  writeFileSync(compose, readFileSync(compose, "utf8")
    .replace(/stalwartlabs\/stalwart:[^@\s]+@sha256:[a-f0-9]{64}/,
      `stalwartlabs/stalwart:${tag}@sha256:${tag === "v0.16.27" ? "c429b311c93db5606598abc1c68225a85a6953183848ae01bee9c6a98885836c" : "baafeacd6cbde77acdd94af49972d41c6709e54a376df48e18a9fe3f445eb3d5"}`));
  const manifest = join(archive, "manifest.json");
  const body = JSON.parse(readFileSync(manifest, "utf8"));
  body.files["compose.stalwart.yaml"] = createHash("sha256").update(readFileSync(compose)).digest("hex");
  writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);
}

function legacyMail(context, tag = "v0.16.27") {
  mailVersion(context.archive, tag);
  const initialized = initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" });
  assert.equal(initialized.status, 0, initialized.stderr);
  writeFileSync(context.dockerLog, "");
  return releaseArchive(context.root, "0.1.1");
}

for (const boundary of ["state", "phase.partial", "target.env"]) {
  test(`given interruption while staging ${boundary}, when the original release starts, then no incomplete journal blocks recovery`, () => {
    fixture((context) => {
      // given
      const next = legacyMail(context);
      const nativeChmod = executable("chmod");
      const fault = join(context.root, "interrupt-journal");
      writeFileSync(fault, "once");
      writeFileSync(join(context.root, "bin", "chmod"), `#!/bin/sh
"${nativeChmod}" "$@" || exit $?
case "$*" in
  *'/${boundary}')
    if [ -f '${fault}' ]; then
      rm '${fault}'
      kill -KILL "$PPID"
      exit 137
    fi
    ;;
esac
`, { mode: 0o755 });
      // when
      const interrupted = run(next, context.target, ["update", "--archive", next,
        "--mail-store-transition", "reinitialize", "--yes"], context.environment);
      assert.ok(interrupted.signal === "SIGKILL" || interrupted.status === 137);
      const activeJournal = existsSync(join(context.target, ".courtside-mail-transition"));
      const recovered = run(next, context.target, ["up"], context.environment);
      // then
      assert.equal(activeJournal, false, "only a complete journal may become active");
      assert.equal(recovered.status, 0, recovered.stderr);
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
      assert.ok(!readdirSync(context.target).some((name) => name.startsWith(".mail-transition.partial.")));
      assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /volume create .*mail-(config|data)-stalwart1/);
    });
  });
}

test("given activation failed after store selection, when update is retried, then the journal resumes the same selected pair", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    writeFileSync(join(context.root, "docker-fail-mail-activation"), "once");
    const args = ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"];
    const failed = run(next, context.target, args, context.environment);
    assert.equal(failed.status, 2, failed.stderr);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.1$/m);
    const selected = readFileSync(join(context.target, "config", ".env"), "utf8");
    writeFileSync(context.dockerLog, "");
    // when
    const blocked = run(next, context.target, ["up"], context.environment);
    const result = run(next, context.target, args, context.environment);
    // then
    assert.equal(blocked.status, 2);
    assert.match(blocked.stderr, /interrupted mail transition/);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), selected);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), false);
    const calls = readFileSync(context.dockerLog, "utf8");
    assert.doesNotMatch(calls, /volume create|run --rm mail-bootstrap/);
    assert.match(calls, /run --rm --no-deps mail-ready/);
  });
});

test("given an interrupted mail transition and an engine older than 27, when update is retried, then it is refused before the transition resumes", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    writeFileSync(join(context.root, "docker-fail-mail-activation"), "once");
    const args = ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"];
    assert.equal(run(next, context.target, args, context.environment).status, 2);
    writeFileSync(join(context.root, "docker-engine-version"), "26.1.4\n");
    writeFileSync(context.dockerLog, "");

    // when
    const result = run(next, context.target, args, context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Courtside needs Docker Engine 27 or newer/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / up | run /);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), true);
  });
});

function failedPreparation(context) {
  const next = legacyMail(context);
  writeFileSync(join(context.root, "docker-fail-match"), "run --rm mail-configure");
  const failed = run(next, context.target, ["update", "--archive", next,
    "--mail-store-transition", "reinitialize", "--yes"], context.environment);
  assert.equal(failed.status, 2, failed.stderr);
  rmSync(join(context.root, "docker-fail-match"));
  writeFileSync(context.dockerLog, "");
  return next;
}

test("given a failed mail preparation, when routine commands run, then backup, restore-check and status still work", () => {
  fixture((context) => {
    // given
    const next = failedPreparation(context);
    const journal = join(context.target, ".courtside-mail-transition");
    const recovery = readFileSync(join(journal, "state"), "utf8").match(/^recovery=(.*)$/m)[1];
    // when
    const backup = run(next, context.target, ["backup"], context.environment);
    const restore = run(next, context.target, ["restore-check", "--recovery", recovery], {
      ...context.environment, COURTSIDE_RESTORE_USERNAME: "doe.jane", COURTSIDE_RESTORE_PASSWORD: "restore-private-value" });
    const status = run(next, context.target, ["status"], context.environment);
    const up = run(next, context.target, ["up"], context.environment);
    // then
    assert.equal(backup.status, 0, backup.stderr);
    assert.equal(restore.status, 0, restore.stderr);
    assert.equal(status.status, 0, status.stderr);
    assert.match(status.stdout, /^mail_transition=preparing$/m, "status must name the interrupted transition");
    assert.equal(up.status, 2, "up must stay refused while the journal is active");
    assert.ok(existsSync(join(journal, "state")), "routine commands must not retire the journal");
    assert.ok(existsSync(recovery), "a backup must not prune the journal's recovery unit");
  });
});

test("given a failed mail preparation, when the transition is abandoned, then the source runs and no new attempt starts", () => {
  fixture((context) => {
    // given
    const next = failedPreparation(context);
    const before = readFileSync(join(context.target, "config", ".env"), "utf8");
    // when
    const result = run(next, context.target,
      ["update", "--mail-store-transition", "abandon", "--yes"], context.environment);
    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^attempt_mail_config=example-club_mail-config-stalwart1-[a-f0-9]{48}$/m,
      "the plan must label the abandoned stores as the attempt's, not as the retained source");
    assert.doesNotMatch(result.stdout, /^retained_mail_config=/m);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), false);
    assert.equal(readdirSync(join(context.target, "backups")).filter((name) => name.startsWith("mail-transition-")).length, 1);
    assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), before);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
    const calls = readFileSync(context.dockerLog, "utf8");
    assert.match(calls, /up -d --wait mail mail-certificate mail-reload/, "abandon must restart the certificate reloader");
    assert.match(calls, /up -d app/);
    assert.doesNotMatch(calls, /volume create|run --rm mail-bootstrap|volume rm|down --volumes/);
    assert.equal(run(context.archive, context.target, ["backup"], context.environment).status, 0);
  });
});

test("given the target release is selected, when the transition is abandoned, then refuse and point at recovery", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    writeFileSync(join(context.root, "docker-fail-mail-activation"), "once");
    assert.equal(run(next, context.target, ["update", "--archive", next,
      "--mail-store-transition", "reinitialize", "--yes"], context.environment).status, 2);
    writeFileSync(context.dockerLog, "");
    // when
    const result = run(next, context.target,
      ["update", "--mail-store-transition", "abandon", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /abandon.*recovery unit/);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), true);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
  });
});

test("given no interrupted mail transition, when abandon is requested, then refuse without Docker", () => {
  fixture((context) => {
    // given
    legacyMail(context);
    // when
    const result = run(context.archive, context.target,
      ["update", "--mail-store-transition", "abandon", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /no interrupted mail transition/);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
  });
});

test("given a target volume acquired a foreign owner, when activation is retried, then no service starts", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    const args = ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"];
    writeFileSync(join(context.root, "docker-fail-mail-activation"), "once");
    assert.equal(run(next, context.target, args, context.environment).status, 2);
    writeFileSync(join(context.root, "docker-foreign-mail-owner"), "foreign");
    writeFileSync(context.dockerLog, "");
    // when
    const result = run(next, context.target, args, context.environment);
    // then
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /ownership/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / up | stop |volume rm/);
  });
});

test("given a partially configured target, when update is retried, then it retains the old attempt and allocates separate stores", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    const args = ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"];
    writeFileSync(join(context.root, "docker-fail-match"), "run --rm mail-configure");
    assert.equal(run(next, context.target, args, context.environment).status, 2);
    const oldTarget = readFileSync(join(context.target, ".courtside-mail-transition", "target.env"), "utf8");
    rmSync(join(context.root, "docker-fail-match"));
    writeFileSync(context.dockerLog, "");
    // when
    const result = run(next, context.target, args, context.environment);
    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^retained_mail_config=example-club_mail-config$/m, "the retry plan must name the source stores");
    assert.match(result.stdout, /^retained_mail_data=example-club_mail-data$/m);
    const selected = readFileSync(join(context.target, "config", ".env"), "utf8");
    assert.notEqual(selected.match(/^COURTSIDE_MAIL_CONFIG_VOLUME=.*$/m)?.[0], oldTarget.match(/^COURTSIDE_MAIL_CONFIG_VOLUME=.*$/m)?.[0]);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /volume rm|down --volumes/);
    assert.equal(readdirSync(join(context.target, "backups")).filter((name) => name.startsWith("mail-transition-")).length, 2);
  });
});

test("given retained mail transition histories, when prune runs, then it lists their stores and removes none", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    const args = ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"];
    writeFileSync(join(context.root, "docker-fail-match"), "run --rm mail-configure");
    assert.equal(run(next, context.target, args, context.environment).status, 2);
    rmSync(join(context.root, "docker-fail-match"));
    assert.equal(run(next, context.target, args, context.environment).status, 0);
    const histories = readdirSync(join(context.target, "backups")).filter((name) => name.startsWith("mail-transition-"));
    const selected = readFileSync(join(context.target, "config", ".env"), "utf8").match(/^COURTSIDE_MAIL_CONFIG_VOLUME="(.*)"$/m)[1];
    writeFileSync(context.dockerLog, "");
    // when
    const dryRun = run(next, context.target, ["prune", "--dry-run"], context.environment);
    const pruned = run(next, context.target, ["prune"], context.environment);
    // then
    assert.equal(dryRun.status, 0, dryRun.stderr);
    assert.equal(pruned.status, 0, pruned.stderr);
    for (const history of histories) {
      const owner = history.slice("mail-transition-".length);
      assert.match(dryRun.stdout, new RegExp(`Kept mail transition history .*${history}: stores example-club_mail-config-stalwart1-${owner} example-club_mail-data-stalwart1-${owner} \\((selected|unused)\\)`));
      assert.ok(existsSync(join(context.target, "backups", history)), "prune must keep every mail transition history");
    }
    assert.match(dryRun.stdout, new RegExp(`${selected} \\S+ \\(selected\\)`));
    assert.match(dryRun.stdout, /\(unused\)/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /volume rm/);
  });
});

test("given legacy mail, when an explicit transition is previewed, then exact consequences are reported without mutation", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    const file = join(context.target, "config", ".env");
    const before = readFileSync(file, "utf8");
    // when
    const result = run(next, context.target,
      ["update-check", "--archive", next, "--mail-store-transition", "reinitialize"], context.environment);
    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /mail_transition=reinitialize/);
    assert.match(result.stdout, /v0\.16\.27@sha256:[a-f0-9]{64}/);
    assert.match(result.stdout, /mail_target_image=stalwartlabs\/stalwart:v1\.\d+\.\d+@sha256:[a-f0-9]{64}/);
    assert.match(result.stdout, /not copied/);
    assert.match(result.stdout, /DKIM.*DNS/);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.deepEqual(readdirSync(join(context.target, "backups")), []);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
    assert.equal(existsSync(join(context.target, "releases", "0.1.1")), false);
  });
});

test("given legacy mail and explicit opt-in, when the update succeeds, then new stores are configured before the app starts", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 0, result.stderr);
    const environment = readFileSync(join(context.target, "config", ".env"), "utf8");
    assert.match(environment, /^COURTSIDE_MAIL_CONFIG_VOLUME="example-club_mail-config-stalwart1-[a-f0-9]+"$/m);
    assert.match(environment, /^COURTSIDE_MAIL_DATA_VOLUME="example-club_mail-data-stalwart1-[a-f0-9]+"$/m);
    assert.doesNotMatch(environment, /^COURTSIDE_MAIL_RECOVERY_(ADMIN|MODE)=.+$/m);
    assert.equal(realpathSync(join(context.target, "current")), realpathSync(join(context.target, "releases", "0.1.1")));
    const calls = readFileSync(context.dockerLog, "utf8");
    assert.match(calls, /run --rm mail-bootstrap/);
    assert.match(calls, /run --rm mail-configure/);
    assert.match(calls, /run --rm --no-deps mail-ready/);
    assert.ok(calls.indexOf("stop app") < calls.indexOf("run --rm mail-bootstrap"));
    assert.ok(calls.indexOf("run --rm --no-deps mail-ready") < calls.lastIndexOf("up -d --wait"));
    assert.doesNotMatch(calls, /volume rm example-club_mail-(config|data)(\s|$)|down --volumes/);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), false);
    assert.equal(readdirSync(join(context.target, "backups")).filter((name) => name.startsWith("recovery-")).length, 1);
  });
});

for (const failure of ["run --rm mail-bootstrap", "run --rm mail-configure", "run --rm --no-deps mail-ready"]) {
  test(`given a mail transition failure at ${failure}, when update exits, then source selection and recovery remain intact`, () => {
    fixture((context) => {
      // given
      const next = legacyMail(context);
      writeFileSync(join(context.root, "docker-fail-match"), failure);
      const before = readFileSync(join(context.target, "config", ".env"), "utf8");
      // when
      const result = run(next, context.target,
        ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
      // then
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, /mail transition.*recovery/i);
      assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), before);
      assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
      const calls = readFileSync(context.dockerLog, "utf8");
      assert.doesNotMatch(calls, /volume rm example-club_mail-|down --volumes/);
      assert.match(calls.slice(calls.lastIndexOf(failure)),
        /--env-file \S+\/config\/\.env .*up -d --wait mail mail-certificate mail-reload/,
        "the source must restart with its certificate reloader");
      assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), true);
    });
  });
}

for (const options of [[], ["--mail-store-transition", "reinitialize"]]) {
  test(`given Stalwart from before 0.16.27, when update runs with ${options.length ? "" : "no "}transition option, then refuse with the route through 0.3.0`, () => {
    fixture((context) => {
      // given
      const next = legacyMail(context, "v0.16.26");
      // when
      const result = run(next, context.target, ["update", "--archive", next, ...options, "--yes"], context.environment);
      // then
      assert.equal(result.status, 2);
      assert.match(result.stderr, /only the pinned 0\.16\.27 .*update to Courtside 0\.3\.0 first/);
      assert.equal(readFileSync(context.dockerLog, "utf8"), "");
      assert.deepEqual(readdirSync(join(context.target, "backups")), []);
    });
  });
}

function echoedMailCredentials(context) {
  const file = join(context.target, "config", ".env");
  const keys = ["COURTSIDE_MAIL_PASSWORD", "COURTSIDE_MAIL_SETUP_PASSWORD", "COURTSIDE_MAIL_ADMIN_PASSWORD",
    "COURTSIDE_MAIL_RELOAD_PASSWORD"];
  const decoded = keys.map((key, index) => `Jane"Doe\\${index}-${createHash("sha256").update(key).digest("hex").slice(0, 16)}`);
  const escaped = decoded.map((value) => value.replaceAll("\\", "\\\\").replaceAll('"', '\\"'));
  let environment = readFileSync(file, "utf8");
  keys.forEach((key, index) => {
    environment = environment.replace(new RegExp(`^${key}=.*$`, "m"), () => `${key}="${escaped[index]}"`);
  });
  writeFileSync(file, environment);
  const header = Buffer.from(`admin:${decoded[1]}`).toString("base64");
  writeFileSync(join(context.root, "docker-echo-mail-secrets"),
    `${decoded.join("\n")}\n{"secret": "${escaped.join('", "secret": "')}"}\nAuthorization: Basic ${header}\n`);
  return [...decoded, ...escaped, header];
}

for (const interruption of ["failure", "kill"]) {
  test(`given Stalwart tooling echoes credentials, when a mail transition ends by ${interruption}, then no attempt log carries any form of them`, () => {
    fixture((context) => {
      // given
      const next = legacyMail(context);
      const forms = echoedMailCredentials(context);
      if (interruption === "kill") writeFileSync(join(context.root, "docker-kill-after-echo"), join(context.target, ".courtside.lock", "owner"));
      else writeFileSync(join(context.root, "docker-fail-match"), "run --rm --no-deps mail-ready");
      // when
      const result = run(next, context.target,
        ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
      // then
      assert.ok(interruption === "kill" ? result.signal === "SIGKILL" : result.status === 2, result.stderr);
      for (const name of ["bootstrap.log", "setup.log"]) {
        const log = readFileSync(join(context.target, ".courtside-mail-transition", name), "utf8");
        for (const form of forms) assert.ok(!log.includes(form), `${name} must not carry a mail credential form`);
        assert.match(log, /\[REDACTED\]/, `the fixture must have echoed credentials into ${name}`);
      }
    });
  });
}

test("given a local override, when mail reinitialization is requested, then refuse before backup or Docker", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    writeFileSync(join(context.target, "config", "local.override.yaml"), "services: {}\n");
    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /mail.*override/);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
    assert.deepEqual(readdirSync(join(context.target, "backups")), []);
  });
});

test("given simultaneous PostgreSQL and mail transitions, when the database restore fails, then source configuration remains selected", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const next = legacyMail(context);
    const before = readFileSync(join(context.target, "config", ".env"), "utf8");
    writeFileSync(join(context.root, "docker-fail-match"), "pg_restore --no-owner --single-transaction");
    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /PostgreSQL 19 migration failed before release selection/);
    assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), before);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /volume rm example-club_mail-/);
    assert.equal(existsSync(join(context.target, ".courtside-mail-transition")), true);
  });
});

test("given successful PostgreSQL and mail preparation, when activation fails, then neither selected target is reverted independently", () => {
  fixture((context) => {
    // given
    usePostgres17(context.archive);
    const next = legacyMail(context);
    writeFileSync(join(context.root, "docker-fail-mail-activation"), "once");
    // when
    const result = run(next, context.target,
      ["update", "--archive", next, "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2, result.stderr);
    const selected = readFileSync(join(context.target, "config", ".env"), "utf8");
    assert.match(selected, /^COURTSIDE_DATABASE_VOLUME="example-club_db-pg19-0\.1\.1"$/m);
    assert.match(selected, /^COURTSIDE_MAIL_CONFIG_VOLUME="example-club_mail-config-stalwart1-[a-f0-9]+"$/m);
    assert.match(readFileSync(join(context.target, ".courtside-mail-transition", "target.env"), "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="example-club_db-pg19-0\.1\.1"$/m, "the mail candidate must render the target database volume");
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.1$/m);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /volume rm example-club_(db-pg19|mail-)/);
  });
});

test("given an unsupported source image, when reinitialization is requested, then it refuses before backup", () => {
  fixture((context) => {
    // given
    mailVersion(context.archive, "v0.16.26");
    assert.equal(initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" }).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(context.dockerLog, "");
    // when
    const result = run(next, context.target, ["update", "--archive", next,
      "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /unsupported Stalwart store migration/);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
    assert.deepEqual(readdirSync(join(context.target, "backups")), []);
  });
});

test("given a stopped application container, when the new release starts, then Compose creates it afresh on the release's networks", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(context.archive, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    const calls = readFileSync(context.dockerLog, "utf8").split("\n");
    const stop = calls.findIndex((line) => line.endsWith(" stop app"));
    const removal = calls.findIndex((line) => line.endsWith(" rm -f app"));
    const start = calls.findLastIndex((line) => line.endsWith(" up -d --wait"));
    assert.ok(stop >= 0 && stop < removal && removal < start,
      "a reused container keeps a recreated network's old id and Compose 2.33 cannot start it");
  });
});

test("given a Docker Engine older than 27, when an update is requested, then it is refused before backup", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    writeFileSync(join(context.root, "docker-engine-version"), "26.1.4\n");

    // when
    const result = run(context.archive, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /Docker Engine 26\.1\.4 cannot give the application network an IPv6 address pool/);
    assert.deepEqual(readdirSync(join(context.target, "backups")), []);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
  });
});

test("given a target outside Stalwart 1, when reinitialization is requested, then it refuses before backup", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    mailVersion(next, "v2.0.0");
    // when
    const result = run(next, context.target, ["update", "--archive", next,
      "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /only the pinned 0\.16\.27 to 1\.x transition is supported/);
    assert.equal(readFileSync(context.dockerLog, "utf8"), "");
    assert.deepEqual(readdirSync(join(context.target, "backups")), []);
  });
});

test("given a target volume belongs to another attempt, when it is allocated, then target setup never starts", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    writeFileSync(join(context.root, "docker-foreign-mail-owner"), "foreign");
    // when
    const result = run(next, context.target, ["update", "--archive", next,
      "--mail-store-transition", "reinitialize", "--yes"], context.environment);
    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /belongs to another attempt/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /run --rm mail-bootstrap|volume rm example-club_mail-/);
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
  });
});

test("given a completed mail transition, when a backup and patch update run, then they retain the selected stores", () => {
  fixture((context) => {
    // given
    const next = legacyMail(context);
    assert.equal(run(next, context.target, ["update", "--archive", next,
      "--mail-store-transition", "reinitialize", "--yes"], context.environment).status, 0);
    const file = join(context.target, "config", ".env");
    const pair = readFileSync(file, "utf8").match(/^COURTSIDE_MAIL_(CONFIG|DATA)_VOLUME=.*$/gm);
    assert.equal(pair.length, 2);
    const patch = releaseArchive(context.root, "0.1.2");
    writeFileSync(context.dockerLog, "");
    // when
    const backup = run(next, context.target, ["backup"], context.environment);
    const update = run(patch, context.target, ["update", "--archive", patch, "--yes"], context.environment);
    // then
    assert.equal(backup.status, 0, backup.stderr);
    assert.equal(update.status, 0, update.stderr);
    assert.deepEqual(readFileSync(file, "utf8").match(/^COURTSIDE_MAIL_(CONFIG|DATA)_VOLUME=.*$/gm), pair);
    const calls = readFileSync(context.dockerLog, "utf8");
    for (const line of pair) assert.ok(calls.includes(`${line.split('"')[1]}:/source:ro`));
    assert.doesNotMatch(calls, /example-club_mail-(config|data):\/source:ro/);
  });
});

for (const previous of ["v0.16.27", "unknown"]) {
  test(`given managed mail stores at ${previous}, when a Stalwart 1 update is requested, then refuse before backup or release selection`, () => {
    fixture((context) => {
      // given
      mailVersion(context.archive, previous);
      assert.equal(initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" }).status, 0);
      const next = releaseArchive(context.root, "0.1.1");
      writeFileSync(context.dockerLog, "");
      const configuration = readFileSync(join(context.target, "config", "installation.conf"), "utf8");
      const selected = realpathSync(join(context.target, "current"));
      // when
      const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);
      // then
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, /Stalwart.*store.*migration/);
      assert.equal(readFileSync(context.dockerLog, "utf8"), "");
      assert.equal(realpathSync(join(context.target, "current")), selected);
      assert.equal(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), configuration);
      assert.deepEqual(readdirSync(join(context.target, "backups")), []);
      assert.equal(existsSync(join(context.target, "releases", "0.1.1")), false);
    });
  });
}

for (const recipe of ["full-self-hosted", "standard"]) {
  test(`given ${recipe} on compatible mail stores, when an exact release is updated, then preserve the supported update path`, () => {
    fixture((context) => {
      // given
      assert.equal(initialize(context, { recipe, ...(recipe === "full-self-hosted" ? { mail_relay_host: "" } : {}) }).status, 0);
      const next = releaseArchive(context.root, "0.1.1");
      // when
      const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);
      // then
      assert.equal(result.status, 0, result.stderr);
      assert.equal(realpathSync(join(context.target, "current")), realpathSync(join(context.target, "releases", "0.1.1")));
    });
  });
}

test("given a private installation, when update stages a verified release after backup, then restricted container identities can read public bind material", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);
    const release = join(context.target, "releases", "0.1.1");
    const directory = statSync(join(release, "mail")).mode & 0o777;
    const renderer = statSync(join(release, "mail", "render.sh")).mode & 0o777;
    const readiness = statSync(join(release, "mail-ready.mjs")).mode & 0o777;

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(directory, 0o555, "the bind-mounted directory must admit a different container identity");
    assert.equal(renderer & 0o444, 0o444, "the renderer must be readable without DAC override");
    assert.equal(readiness & 0o444, 0o444, "the unprivileged readiness identity must read its program");
    assert.equal((directory | renderer | readiness) & 0o222, 0, "release material must remain immutable");
    assert.equal(statSync(context.target).mode & 0o777, 0o700);
    assert.equal(statSync(join(context.target, "releases")).mode & 0o777, 0o700);
    assert.equal(statSync(join(context.target, "config", ".env")).mode & 0o777, 0o600);
  });
});

test("given an owner-only staged target, when update retries, then verified container bind material becomes readable", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    const failure = join(context.root, "docker-fail-match");
    writeFileSync(failure, "image pull");
    assert.equal(run(next, context.target, ["update", "--archive", next, "--yes"], context.environment).status, 2);
    const release = join(context.target, "releases", "0.1.1");
    chmodSync(join(release, "mail"), 0o500);
    chmodSync(join(release, "mail", "render.sh"), 0o500);
    chmodSync(join(release, "mail-ready.mjs"), 0o400);
    rmSync(failure);

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(statSync(join(release, "mail")).mode & 0o777, 0o555);
    assert.equal(statSync(join(release, "mail", "render.sh")).mode & 0o444, 0o444);
    assert.equal(statSync(join(release, "mail-ready.mjs")).mode & 0o777, 0o444);
    assert.equal(statSync(join(context.target, "config", ".env")).mode & 0o777, 0o600);
  });
});

test("given the simulator selected, when the target release has no booking-seed image, then the update refuses before Docker", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { synthetic_mail: "true", loxone_simulator: "true" }).status, 0);
    const next = releaseArchive(context.root, "0.1.1");
    const manifest = join(next, "manifest.json");
    const body = JSON.parse(readFileSync(manifest, "utf8"));
    delete body.bookingSeedImage;
    writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(next, context.target, ["update", "--archive", next, "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /loxone_simulator needs a release that provides a booking-seed image/);
    assert.ok(!existsSync(context.dockerLog), "the update reached Docker before it refused");
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^release=0\.1\.0$/m);
  });
});
