import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, readdirSync, rmSync, statSync, utimesSync,
  writeFileSync }
  from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { executable } from "./deployment-archive.mjs";
import { deploy, digest, fixture, answers, run, initialize } from "./deployment-cli-fixture.mjs";

test("given selected mail stores, when reconfiguration changes the domain, then it retains the store pair", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" }).status, 0);
    const file = join(context.target, "config", ".env");
    const pair = 'COURTSIDE_MAIL_CONFIG_VOLUME="example-club_mail-config-stalwart1-test"\nCOURTSIDE_MAIL_DATA_VOLUME="example-club_mail-data-stalwart1-test"\n';
    writeFileSync(file, readFileSync(file, "utf8") + pair);
    // when
    const result = run(context.archive, context.target,
      ["reconfigure", "--answers", answers(context.root, { recipe: "full-self-hosted", mail_relay_host: "", domain: "courts.other.example.org" }), "--yes"], context.environment);
    // then
    assert.equal(result.status, 0, result.stderr);
    assert.ok(readFileSync(file, "utf8").includes(pair));
  });
});

test("given an existing Compose project, when adopt analyses it, then analysis is read-only and ambiguity is refused", () => {
  fixture((context) => {
    // given
    const source = join(context.root, "existing.env");
    writeFileSync(source, 'COURTSIDE_IMAGE_DIGEST="' + digest + '"\n');
    writeFileSync(join(context.root, "docker-compose-list"),
      '[{"Name":"example-club","Status":"running(2)"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");

    // when
    const result = run(context.archive, context.target,
      ["adopt", "--analyze", "--project", "example-club", "--environment", source], context.environment);
    writeFileSync(join(context.root, "docker-compose-list"),
      '[{"Name":"example-club"},{"Name":"example-club-old"}]\n');
    const ambiguous = run(context.archive, context.target,
      ["adopt", "--analyze", "--project", "example-club", "--environment", source], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /analysis=adoptable/);
    assert.ok(!existsSync(join(context.target, "config")));
    assert.equal(ambiguous.status, 2);
    assert.match(ambiguous.stderr, /ambiguous ownership/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / down| rm| stop| up/);
  });
});

test("given unambiguous ownership, when adoption is applied, then existing identities are recorded without resource changes", () => {
  fixture((context) => {
    // given
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    const environment = join(sourceTarget, "config", ".env");
    const before = readFileSync(environment, "utf8");
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club", "--environment", environment,
        "--answers", answers(context.root), "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), before);
    assert.equal(realpathSync(join(context.target, "current")),
      realpathSync(join(context.target, "releases", "0.1.0")));
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / down| rm| stop| up/);
  });
});

test("given an acceptance project running the Loxone simulator, when adoption is applied, then the model it compares "
  + "includes the simulator component", () => {
  fixture((context) => {
    // given
    const selection = { synthetic_mail: "true", loxone_simulator: "true" };
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root, selection), "--yes"], context.environment).status, 0);
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");
    rmSync(context.dockerLog, { force: true });

    // when
    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club", "--environment", join(sourceTarget, "config", ".env"),
        "--answers", answers(context.root, selection), "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    const services = readFileSync(context.dockerLog, "utf8").split("\n")
      .filter((line) => line.endsWith(" config --services"));
    assert.ok(services.length > 0, "adoption compared no Compose model");
    for (const line of services) {
      assert.match(line, /-f \S+\/compose\.loxone-simulator\.yaml config --services$/,
        "adoption compared a model without the simulator component");
    }
    assert.match(readFileSync(join(context.target, "config", "installation.conf"), "utf8"), /^loxone_simulator=true$/m);
  });
});

test("given the adoption source changes during validation, when apply publishes, then it uses the validated snapshot", () => {
  fixture((context) => {
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    const environment = join(sourceTarget, "config", ".env");
    const before = readFileSync(environment, "utf8");
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");
    writeFileSync(join(context.root, "docker-mutate-adoption-source"), environment);

    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club", "--environment", environment,
        "--answers", answers(context.root), "--yes"], context.environment);

    assert.equal(result.status, 0, result.stderr);
    assert.notEqual(readFileSync(environment, "utf8"), before);
    assert.equal(readFileSync(join(context.target, "config", ".env"), "utf8"), before);
  });
});

test("given an unsafe adopted bundled database password, when apply starts, then it refuses SQL-capable input", () => {
  fixture((context) => {
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    const environment = join(sourceTarget, "config", ".env");
    writeFileSync(environment, readFileSync(environment, "utf8").replace(/^POSTGRES_PASSWORD=.*$/m,
      'POSTGRES_PASSWORD="a\'; SELECT pg_sleep(10); --"'));
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");

    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club", "--environment", environment,
        "--answers", answers(context.root), "--yes"], context.environment);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /generated 48-character hexadecimal password/);
    assert.ok(!existsSync(context.target));
  });
});

test("given misleading Compose ownership labels, when adoption is analysed, then it refuses the project", () => {
  fixture((context) => {
    const source = join(context.root, "existing.env");
    writeFileSync(source, 'COURTSIDE_IMAGE_DIGEST="' + digest + '"\n');
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");
    writeFileSync(join(context.root, "docker-adoption-containers"),
      "app|ghcr.io/foreign/application@sha256:" + digest + "\n");

    const result = run(context.archive, context.target,
      ["adopt", "--analyze", "--project", "example-club", "--environment", source], context.environment);
    rmSync(join(context.root, "docker-adoption-containers"));
    writeFileSync(join(context.root, "docker-volume-labels"), "foreign-project|db\n");
    const foreignStorage = run(context.archive, context.target,
      ["adopt", "--analyze", "--project", "example-club", "--environment", source], context.environment);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /does not run the selected immutable image/);
    assert.equal(foreignStorage.status, 2);
    assert.match(foreignStorage.stderr, /inconsistent Compose labels/);
    assert.ok(!existsSync(context.target));
  });
});

test("given an adopted environment cannot render, when apply is requested, then no local state or resource changes occur", () => {
  fixture((context) => {
    // given
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db\n");
    writeFileSync(join(context.root, "docker-fail-match"), "config --quiet");

    // when
    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club",
        "--environment", join(sourceTarget, "config", ".env"),
        "--answers", answers(context.root), "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /does not render/);
    assert.ok(!existsSync(context.target));
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / down| rm| stop| up/);
  });
});

test("given matching adoption services but foreign storage topology, when apply is requested, then it publishes nothing", () => {
  fixture((context) => {
    const sourceTarget = join(context.root, "source-instance");
    assert.equal(run(context.archive, sourceTarget,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    writeFileSync(join(context.root, "docker-compose-list"), '[{"Name":"example-club"}]\n');
    writeFileSync(join(context.root, "docker-volumes"), "example-club_foreign\n");
    writeFileSync(join(context.root, "docker-volume-labels"), "example-club|foreign\n");

    const result = run(context.archive, context.target,
      ["adopt", "--apply", "--project", "example-club",
        "--environment", join(sourceTarget, "config", ".env"),
        "--answers", answers(context.root), "--yes"], context.environment);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /volume set does not match/);
    assert.ok(!existsSync(context.target));
  });
});

test("given an installed secret, when one identity rotates, then unrelated identities stay byte-identical", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" }).status, 0);
    const envPath = join(context.target, "config", ".env");
    const before = readFileSync(envPath, "utf8");

    // when
    const result = run(context.archive, context.target,
      ["rotate-secret", "mail-reload", "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    const after = readFileSync(envPath, "utf8");
    assert.notEqual(after.match(/^COURTSIDE_MAIL_RELOAD_PASSWORD=(.+)$/m)?.[1],
      before.match(/^COURTSIDE_MAIL_RELOAD_PASSWORD=(.+)$/m)?.[1]);
    for (const key of ["POSTGRES_PASSWORD", "COURTSIDE_MAIL_ADMIN_PASSWORD", "COURTSIDE_MAIL_SETUP_PASSWORD"]) {
      assert.equal(after.match(new RegExp(`^${key}=(.+)$`, "m"))?.[1],
        before.match(new RegExp(`^${key}=(.+)$`, "m"))?.[1]);
    }
    assert.match(readFileSync(context.dockerLog, "utf8"), / up -d --wait mail-reload/);
    assert.doesNotMatch(result.stdout + result.stderr, /[0-9a-f]{48}/);
  });
});

test("given separate database identities, when the runtime identity rotates, then owner and migration stay unchanged", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { overlays: "database-identities" }).status, 0);
    const paths = Object.fromEntries(["owner", "migration", "runtime"].map((name) =>
      [name, join(context.target, "secrets", `database-${name}-password`)]));
    const before = Object.fromEntries(Object.entries(paths).map(([name, path]) =>
      [name, readFileSync(path, "utf8")]));

    // when
    const result = run(context.archive, context.target,
      ["rotate-secret", "database-runtime", "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(paths.owner, "utf8"), before.owner);
    assert.equal(readFileSync(paths.migration, "utf8"), before.migration);
    assert.notEqual(readFileSync(paths.runtime, "utf8"), before.runtime);
    const calls = readFileSync(context.dockerLog, "utf8");
    assert.match(calls, /psql .*courtside_owner[\s\S]*up -d --no-deps --force-recreate --wait app/,
      "a running container keeps the password file it was started with");
  });
});

test("given separate database identities, when owner or migration rotates, then its one-shot process proves the new file", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { overlays: "database-identities" }).status, 0);

    for (const [name, process] of [["database-owner", "database-setup"], ["database-migration", "database-migrate"]]) {
      // when
      const result = run(context.archive, context.target, ["rotate-secret", name, "--yes"], context.environment);

      // then
      assert.equal(result.status, 0, result.stderr);
      assert.match(readFileSync(context.dockerLog, "utf8"), new RegExp(` run --rm --no-deps ${process}\\n`));
      assert.equal(statSync(join(context.target, "secrets", `${name}-password`)).mode & 0o777, 0o644);
    }
  });
});

test("given separate database identities, when the shared postgres secret should rotate, then it names the identities instead", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { overlays: "database-identities" }).status, 0);

    // when
    const result = run(context.archive, context.target, ["rotate-secret", "postgres", "--yes"], context.environment);

    // then
    assert.equal(result.status, 2);
    assert.match(result.stderr, /rotate database-owner, database-migration or database-runtime/);
    assert.ok(!existsSync(context.dockerLog), "it refuses before it touches a container");
  });
});

test("given separate database identities, when the installation is initialised, then only their readers' files are readable inside the private directory", () => {
  fixture((context) => {
    // given / when
    assert.equal(initialize(context, { overlays: "database-identities" }).status, 0);

    // then
    const secrets = join(context.target, "secrets");
    const modes = Object.fromEntries(readdirSync(secrets).map((name) =>
      [name, (statSync(join(secrets, name)).mode & 0o777).toString(8)]));
    assert.deepEqual(modes, { "bootstrap-admin-password": "600", "database-migration-password": "644",
      "database-owner-password": "644", "database-runtime-password": "644" });
    assert.equal(statSync(secrets).mode & 0o777, 0o700, "no other host account reaches the readable files");
    const healthy = run(context.archive, context.target, ["doctor", "--json"], context.environment);
    assert.match(healthy.stdout, /"state":"PASS","name":"secret-files"/);
    chmodSync(join(secrets, "database-runtime-password"), 0o600);
    const unreadable = run(context.archive, context.target, ["doctor", "--json"], context.environment);
    assert.match(unreadable.stdout, /database identity with mode 0644/);
  });
});

test("given separate database identities, when a backup runs, then the owner that exists dumps the database", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { overlays: "database-identities" }).status, 0);

    const runtime = join(context.target, "secrets", "database-runtime-password");
    chmodSync(runtime, 0o600);

    // when
    const result = run(context.archive, context.target, ["backup"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(context.dockerLog, "utf8"), / pg_dump --format=custom --no-owner -U courtside_owner courtside/);
    assert.equal(statSync(runtime).mode & 0o777, 0o644, "a file an older launcher left private becomes readable");
  });
});

test("given a standard installation, when reconfiguration separates its identities, then the existing superuser becomes the owner and there is no way back", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const environment = join(context.target, "config", ".env");
    writeFileSync(environment, readFileSync(environment, "utf8") + 'COURTSIDE_DB_OWNER_USERNAME="courtside_owner"\n');
    const shared = readFileSync(environment, "utf8").match(/^POSTGRES_PASSWORD="?([0-9a-f]{48})"?$/m)[1];

    // when
    const result = run(context.archive, context.target,
      ["reconfigure", "--answers", answers(context.root, { overlays: "database-identities" }), "--yes"],
      context.environment);
    const back = run(context.archive, context.target,
      ["reconfigure", "--answers", answers(context.root), "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(context.target, "secrets", "database-owner-password"), "utf8").trim(), shared);
    assert.deepEqual(readFileSync(environment, "utf8").match(/^COURTSIDE_DB_OWNER_USERNAME=.*$/gm)
      .map((line) => line.replaceAll('"', "")), ["COURTSIDE_DB_OWNER_USERNAME=courtside"]);
    assert.equal(back.status, 2);
    assert.match(back.stderr, /cannot return to the shared credential/);
  });
});

test("given a durable interrupted rotation, when that identity is retried, then old state is recovered first", () => {
  fixture((context) => {
    assert.equal(initialize(context).status, 0);
    const environmentPath = join(context.target, "config", ".env");
    const oldEnvironment = readFileSync(environmentPath, "utf8");
    const newEnvironment = oldEnvironment.replace(/^POSTGRES_PASSWORD=.*$/m,
      'POSTGRES_PASSWORD="' + "b".repeat(48) + '"');
    writeFileSync(environmentPath, newEnvironment, { mode: 0o600 });
    const journal = join(context.target, ".courtside-rotation");
    mkdirSync(journal, { mode: 0o700 });
    writeFileSync(join(journal, "meta"), "name=postgres\nkind=env\n", { mode: 0o600 });
    writeFileSync(join(journal, "old.env"), oldEnvironment, { mode: 0o600 });
    writeFileSync(join(journal, "new.env"), newEnvironment, { mode: 0o600 });

    const result = run(context.archive, context.target,
      ["rotate-secret", "postgres", "--yes"], context.environment);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Recovered interrupted postgres rotation/);
    assert.ok(!existsSync(journal));
    assert.doesNotMatch(readFileSync(environmentPath, "utf8"), new RegExp("b{48}"));
  });
});

test("given an atomically retired rotation journal, when the next command starts, then it discards the tombstone", () => {
  fixture((context) => {
    assert.equal(initialize(context).status, 0);
    const tombstone = join(context.target, ".rotation.complete.interrupted");
    mkdirSync(tombstone, { mode: 0o700 });
    writeFileSync(join(tombstone, "old.env"), "discard\n", { mode: 0o600 });

    const result = run(context.archive, context.target, ["status"], context.environment);

    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(tombstone));
  });
});

test("given local and external mail, when mail-check runs, then only the local service is asserted", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { recipe: "full-self-hosted", mail_relay_host: "" }).status, 0);

    // when
    const local = run(context.archive, context.target, ["mail-check"], context.environment);

    // then
    assert.equal(local.status, 0, local.stderr);
    assert.match(readFileSync(context.dockerLog, "utf8"), /--profile mail-check run --rm mail-check/);
  });
  fixture((context) => {
    assert.equal(initialize(context).status, 0);
    const external = run(context.archive, context.target, ["mail-check"], context.environment);
    assert.equal(external.status, 1);
    assert.match(external.stdout, /external-relay-is-operator-owned/);
  });
});

test("given synthetic Mailpit, when status and mail-check run, then the controlled handover is reported", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context, { recipe: "funnel", synthetic_mail: "true" }).status, 0);
    writeFileSync(join(context.root, "docker-ps-json"),
      '[{"Service":"app","State":"running","Health":"healthy"},{"Service":"mailpit","State":"running","Health":"healthy"},{"Service":"proxy","State":"running","Health":""}]\n');
    writeFileSync(join(context.root, "docker-components"), "app=healthy\nmailpit=healthy\nproxy=running\n");

    // when
    const status = run(context.archive, context.target, ["status"], context.environment);
    const checked = run(context.archive, context.target, ["mail-check"], context.environment);

    // then
    assert.match(status.stdout, /mail_handover=synthetic/);
    assert.equal(checked.status, 0, checked.stderr);
    assert.match(checked.stdout, /mail_check=pass/);
    assert.match(checked.stdout, /synthetic-mailpit-running/);
  });
});

test("given bootstrap is still live, when finalization has no verified backup, then it keeps the credential", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);

    // when
    const refused = run(context.archive, context.target, ["finalize-bootstrap", "--yes"], context.environment);
    const backup = run(context.archive, context.target, ["backup"], context.environment);
    const completed = run(context.archive, context.target, ["finalize-bootstrap", "--yes"], context.environment);

    // then
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /verified backup/);
    assert.equal(backup.status, 0, backup.stderr);
    assert.equal(completed.status, 0, completed.stderr);
    assert.ok(!existsSync(join(context.target, "secrets", "bootstrap-admin-password")));
  });
});

test("given destructive removal, when the exact installation phrase is confirmed, then only its project and path are removed", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const phrase = `delete example-club at ${realpathSync(context.target)}`;
    writeFileSync(join(context.root, "docker-volumes"),
      "example-club_db\nexample-club_db-pg19-0.1.1\n");

    // when
    const refused = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", "delete example-club"], context.environment);
    assert.equal(refused.status, 2);
    assert.ok(existsSync(context.target));
    const removed = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", phrase], context.environment);

    // then
    assert.equal(removed.status, 0, removed.stderr);
    assert.ok(!existsSync(context.target));
    assert.match(readFileSync(context.dockerLog, "utf8"), / down --volumes --remove-orphans/);
    assert.match(readFileSync(context.dockerLog, "utf8"), /volume rm example-club_db-pg19-0\.1\.1/);
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), /system prune|volume prune/);
  });
});

test("given a volume a database major update created, when the installation is destroyed, then it goes and a neighbour's stays", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const phrase = `delete example-club at ${realpathSync(context.target)}`;
    writeFileSync(join(context.root, "docker-database-volumes"), [
      "example-club_db-pg19-0.6.0 example-club-database-upgrade-4711",
      "example-club_db-pg19 example-club",
      "example-club_db-pg18-copy another-project", "another_example-club_db-pg19-0.6.0 example-club-database-upgrade-12",
      "example-club-restore-check-99_db example-club-restore-check-99",
      "example-club_db-pg18-manual ", ""].join("\n"));
    writeFileSync(join(context.root, "docker-containers"),
      "c0ffee example-club-database-upgrade-4711\nbeef00 example-club-shop\nfacade example-club\n");
    writeFileSync(join(context.root, "docker-volumes"), "example-club_db-pg19\n");

    // when
    const removed = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", phrase], context.environment);

    // then
    assert.equal(removed.status, 0, removed.stderr);
    assert.match(removed.stdout, /^example-club_db-pg19-0\.6\.0$/m, "the plan names every database it deletes");
    const rm = readFileSync(context.dockerLog, "utf8").split("\n").filter((line) => line.includes("volume rm "));
    assert.deepEqual(rm.map((line) => line.split(" ").at(-1)).sort(), ["example-club-restore-check-99_db", "example-club_db-pg19", "example-club_db-pg19-0.6.0"]);
    const calls = readFileSync(context.dockerLog, "utf8");
    assert.deepEqual(calls.match(/rm --force \w+/g), ["rm --force c0ffee"], "only a temporary project loses containers");
    assert.ok(calls.indexOf("rm --force") < calls.indexOf("down --volumes"), "a volume in use cannot be removed");
  });
});

test("given a downloaded release, when prune or a destructive removal runs, then the download goes and an operator's copy stays with prune", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const downloads = join(context.target, "candidate");
    const download = join(downloads, "release-0.1.1.abc123");
    mkdirSync(join(download, "courtside-deployment-0.1.1"), { recursive: true });
    mkdirSync(join(downloads, "courtside-deployment-0.1.1"));
    chmodSync(join(download, "courtside-deployment-0.1.1"), 0o555);
    const twoHoursEarlier = new Date(statSync(download).mtimeMs - 7_200_000);
    utimesSync(download, twoHoursEarlier, twoHoursEarlier);
    mkdirSync(join(downloads, "release-0.1.2.running"));

    // when
    const planned = run(context.archive, context.target, ["prune", "--dry-run"], context.environment);
    assert.ok(existsSync(download));
    const pruned = run(context.archive, context.target, ["prune"], context.environment);

    // then
    assert.match(planned.stdout, /^Would remove download .*release-0\.1\.1\.abc123$/m);
    assert.equal(pruned.status, 0, pruned.stderr);
    assert.deepEqual(readdirSync(downloads).sort(), ["courtside-deployment-0.1.1", "release-0.1.2.running"],
      "a fresh download may belong to an update under way");

    // when
    const removed = run(context.archive, context.target, ["uninstall", "--destroy", "--confirm",
      `delete example-club at ${realpathSync(context.target)}`], context.environment);

    // then
    assert.equal(removed.status, 0, removed.stderr);
    assert.ok(!existsSync(context.target));
  });
});

test("given a killed backup, when the next command runs, then its partial recovery unit is gone", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const partial = join(context.target, "backups", ".recovery.partial.killed");
    mkdirSync(partial, { mode: 0o700 });
    writeFileSync(join(partial, "database.dump"), "PGDMP\n", { mode: 0o600 });

    // when
    const result = run(context.archive, context.target, ["status"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(partial), "a dump of the member database must not stay behind");
  });
});

test("given an external database, when reconfiguration selects the bundled one, then its volume is named", () => {
  fixture((context) => {
    // given
    const external = { ...context.environment, COURTSIDE_DATABASE_PASSWORD: "external-placeholder" };
    assert.equal(run(context.archive, context.target, ["init", "--answers", answers(context.root, {
      recipe: "existing-infrastructure", database_url: "jdbc:postgresql://database.example.org:5432/courtside",
      database_username: "courtside" }), "--yes"], external).status, 0);

    // when
    const result = run(context.archive, context.target,
      ["reconfigure", "--answers", answers(context.root), "--yes"], context.environment);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(join(context.target, "config", ".env"), "utf8"),
      /^COURTSIDE_DATABASE_VOLUME="?example-club_db-pg19"?$/m, "Compose refuses every command without it");
  });
});

test("given current becomes a dangling symlink, when destructive removal runs, then it does not chmod the symlink", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const phrase = `delete example-club at ${realpathSync(context.target)}`;
    const systemChmod = executable("chmod");
    writeFileSync(join(context.root, "bin", "chmod"), `#!/bin/sh
last=''
for argument in "$@"; do last=$argument; done
if [ -L "$last" ]; then
  printf '%s\n' 'refusing chmod on symbolic link' >&2
  exit 91
fi
exec '${systemChmod}' "$@"
`, { mode: 0o755 });

    // when
    const removed = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", phrase], context.environment);

    // then
    assert.equal(removed.status, 0, removed.stderr);
    assert.ok(!existsSync(context.target));
  });
});

test("given a protected parent directory, when destructive removal empties the installation, then it reports the privileged final rmdir without failing", () => {
  fixture((context) => {
    // given
    const protectedParent = join(context.root, "protected");
    const target = join(protectedParent, "instance");
    mkdirSync(protectedParent);
    assert.equal(run(context.archive, target,
      ["init", "--answers", answers(context.root), "--yes"], context.environment).status, 0);
    const phrase = `delete example-club at ${realpathSync(target)}`;
    chmodSync(protectedParent, 0o500);

    // when
    let removed;
    try {
      removed = run(context.archive, target,
        ["uninstall", "--destroy", "--confirm", phrase], context.environment);
    } finally {
      chmodSync(protectedParent, 0o700);
    }

    // then
    assert.equal(removed.status, 0, removed.stderr);
    assert.ok(existsSync(target));
    assert.deepEqual(readdirSync(target), []);
    assert.match(removed.stdout, /sudo rmdir --/);
  });
});

test("given a writable parent and an unexpected rmdir failure, when destructive removal finishes, then it reports failure", () => {
  fixture((context) => {
    // given
    assert.equal(initialize(context).status, 0);
    const phrase = `delete example-club at ${realpathSync(context.target)}`;
    const systemRmdir = executable("rmdir");
    writeFileSync(join(context.root, "bin", "rmdir"), `#!/bin/sh
case "$*" in
  *'/instance') exit 1 ;;
  *) exec '${systemRmdir}' "$@" ;;
esac
`, { mode: 0o755 });

    // when
    const removed = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", phrase], context.environment);

    // then
    assert.equal(removed.status, 2);
    assert.match(removed.stderr, /could not remove the empty installation path/);
  });
});

test("given an unknown installation entry, when destructive removal is confirmed, then it preserves the root", () => {
  fixture((context) => {
    assert.equal(initialize(context).status, 0);
    const sentinel = join(context.target, "..operator-owned.txt");
    writeFileSync(sentinel, "keep\n");
    const phrase = `delete example-club at ${realpathSync(context.target)}`;

    const result = run(context.archive, context.target,
      ["uninstall", "--destroy", "--confirm", phrase], context.environment);

    assert.equal(result.status, 2);
    assert.match(result.stderr, /unowned installation entry/);
    assert.equal(readFileSync(sentinel, "utf8"), "keep\n");
    assert.doesNotMatch(readFileSync(context.dockerLog, "utf8"), / down --volumes/);
  });
});

test("given scheduler examples, when the archive is inspected, then they install or enable nothing", () => {
  for (const file of ["examples/courtside-backup.service", "examples/courtside-backup.timer",
    "examples/courtside-maintenance.cron"]) {
    const path = join(deploy, file);
    assert.ok(existsSync(path), `${file} is missing`);
    const content = readFileSync(path, "utf8");
    assert.doesNotMatch(content, /systemctl\s+(?:enable|start)|apt(?:-get)?|dnf|yum|crontab\s/);
    if (!file.endsWith(".timer")) assert.match(content, /\/srv\/courtside\/current\/courtside/);
  }
});

test("given no answer file, when init is used interactively, then it plans and confirms before writing", () => {
  fixture((context) => {
    // given
    const input = ["standard", "example-club", "courts.example.org", "admin", "Jane Doe",
      "https://github.com/example/courtside", "courts.example.org", "board@example.org",
      "smtp.example.org", "", "yes"].join("\n") + "\n";

    // when
    const result = run(context.archive, context.target, ["init"], context.environment, input);

    // then
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Plan: install release 0\.1\.0 with recipe standard/);
    assert.ok(existsSync(join(context.target, "config", "installation.conf")));
  });
});
