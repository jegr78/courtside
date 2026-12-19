import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { classifyChanges } from "./test-profile-classifier.mjs";
import { ciJobsForProfiles, loadProfileContract } from "./test-profile-contract.mjs";

function deploymentFile(name) {
  return readFileSync(fileURLToPath(new URL(`../deploy/${name}`, import.meta.url)), "utf8");
}

const compose = deploymentFile("compose.yaml");
const stalwart = deploymentFile("compose.stalwart.yaml");
const smoke = readFileSync(fileURLToPath(new URL("courtside.mail-smoke.mjs", import.meta.url)),
  "utf8");
const caddyfile = deploymentFile("Caddyfile.stalwart");
const helper = deploymentFile("mail-certificate.sh");
const reloadScript = deploymentFile("mail-reload.sh");
const mailWorkflow = readFileSync(fileURLToPath(new URL("../.github/workflows/mail-smoke.yml",
  import.meta.url)), "utf8");

function service(name) {
  const start = stalwart.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `compose.stalwart.yaml has no ${name} service`);
  const body = stalwart.slice(start + 1);
  const next = body.slice(1).search(/^ {2}\S/m);
  assert.ok(next >= 0, `${name} is the last block in compose.stalwart.yaml`);
  return body.slice(0, next + 1);
}

test("given the proxy, when it is configured, then it manages the mail hostname as well", () => {
  // given / when / then
  assert.match(caddyfile, /^\{\$COURTSIDE_MAIL_HOSTNAME} \{$/m,
    "Caddy issues only for the names it serves, so the mail hostname needs a site of its own");
  assert.match(service("proxy"), /COURTSIDE_MAIL_HOSTNAME: \$\{COURTSIDE_MAIL_HOSTNAME:\?/,
    "the site block reads an environment variable the proxy container does not have");
});

test("given the mail server, when it is configured, then it reads the certificate and not the store",
  () => {
    // given
    const mail = service("mail");

    // when / then
    assert.match(mail, /- mail-tls:\/etc\/stalwart\/tls:ro$/m);
    assert.doesNotMatch(mail, /caddy-data/,
      "the store holds a private key for every name Caddy manages, and the mail server needs one");
  });

test("given the certificate helper, when it is configured, then it keeps the deployment's hardening",
  () => {
    // given
    const service_ = service("mail-certificate");

    // when / then
    assert.match(service_, /image: caddy:[\w.-]+-alpine@sha256:[a-f0-9]{64}$/m);
    assert.match(service_, /no-new-privileges:true/);
    assert.match(service_, /cap_drop:\n {6}- ALL/);
    assert.match(service_, /read_only: true/);
    assert.match(service_, /- caddy-data:\/caddy:ro$/m,
      "the helper reads Caddy's store and must never be able to write into it");
    assert.match(service_, /- mail-tls:\/tls$/m);
    assert.match(service_, /network_mode: none/,
      "the helper carries NET_BIND_SERVICE only because the kernel refuses to exec caddy without "
      + "it, and a container with no network has no port to bind");
  });

test("given the certificate helper, when it publishes, then the mail server can read what it wrote",
  () => {
    // given / when / then
    assert.match(service("mail-certificate"), /user: "0:2000"/,
      "Caddy's store is readable by root alone and Stalwart runs as 2000, so the helper writes "
      + "as root into that group");
    assert.match(helper, /^umask 027$/m,
      "without it the group Stalwart belongs to cannot read the private key the helper just wrote");
  });

test("given a rotation, when the helper reacts, then it waits for an event and not for a duration",
  () => {
    // given / when / then
    assert.match(helper, /inotifyd/,
      "a fixed sleep would publish a half-written pair or a stale one, depending on its length");
  });

test("given a round that arms its watch, when it reads the store, then the watch already exists",
  () => {
    // given
    const round = helper.slice(helper.indexOf("while true; do"));

    // when
    const waits = round.search(/until registered "\$watcher"/);
    const reads = round.search(/^ {2}publish$/m);

    // then
    assert.ok(waits >= 0 && waits < reads,
      "inotifyd arms in the background, so a pair written before its watches exist wakes nobody");
    assert.match(helper, /anon_inode:inotify/,
      "only the watcher's own inotify descriptor says how many watches it holds");
    assert.match(round, /until registered[^\n]*; do\n {4}kill -0 "\$watcher" 2>\/dev\/null \|\| break/,
      "a watcher that died will never finish registering");
    assert.match(round, /until registered[^\n]*; do[\s\S]*?\[ "\$armed" = "\$\(watches\)" \] \|\| break[\s\S]*?\[ "\$attempts" -lt 50 \] \|\| break[\s\S]*?done/,
      "inotifyd keeps running without the watch of a directory that vanished, so registering must not wait forever");
    assert.match(round, /if registered "\$watcher" "\$expected" && \[ "\$armed" = "\$\(watches\)" \] && kill -0 "\$watcher" 2>\/dev\/null; then\n {4}read -r _ <&3/,
      "a round that lacks a watch, or whose watcher died, would wait for an event nobody delivers");
    assert.match(round, /kill -9 "\$watcher" 2>\/dev\/null\n {2}wait "\$watcher"/,
      "inotifyd defers SIGTERM while it writes into a full pipe, and the wait would never return");
    assert.match(round, /wait "\$watcher" 2>\/dev\/null\n(?: {2}#[^\n]*\n)? {2}while read -r -t 0\.05 _ <&3; do :; done\ndone/,
      "lines left in the pipe fill it until the next watcher blocks on its first write");
  });

test("given the shipped plan, when the mail server loads it, then it reads the published pair", () => {
  // given
  const base = deploymentFile("mail/base.ndjson");

  // when / then
  assert.match(base, /"filePath": "\/etc\/stalwart\/tls\/current\/tls\.crt"/);
  assert.match(base, /"filePath": "\/etc\/stalwart\/tls\/current\/tls\.key"/);
  assert.match(base, /"defaultCertificateId"/);
});

test("given the reloader, when it is configured, then it can reach the mail server and nothing else",
  () => {
    // given
    const reloader = service("mail-reload");

    // when / then
    assert.match(reloader, /image: node:[\w.-]+-alpine@sha256:[a-f0-9]{64}$/m);
    assert.match(reloader, /no-new-privileges:true/);
    assert.match(reloader, /cap_drop:\n {6}- ALL/);
    assert.match(reloader, /read_only: true/);
    assert.match(reloader, /- mail-tls:\/tls:ro$/m);
    assert.doesNotMatch(reloader, /caddy-data/,
      "the reloader needs the name of the published pair, never the store it came out of");
  });

test("given the reloader, when it runs, then it cannot read the pair it announces", () => {
  // given
  const reloader = service("mail-reload");

  // when / then
  assert.match(reloader, /user: "1500:1500"/,
    "the published versions are readable by the group the mail server is in, so a reloader "
    + "outside that group is denied the private key it triggers a reload for");
  assert.doesNotMatch(reloader, /user: "\d+:2000"/);
});

test("given a validated certificate, when the helper publishes it, then it retains a public leaf "
  + "fingerprint without exposing the pair", () => {
  // given / when / then
  assert.match(helper, /fingerprints/,
    "the published version has no non-secret identity the reloader can compare with the listener");
  assert.match(helper, /base64 -d[\s\S]*sha256sum/,
    "hashing the PEM text would not match the listener's DER certificate fingerprint");
  assert.match(helper, /chmod 0644/,
    "the reloader is deliberately outside the group that can traverse the certificate versions");
  assert.doesNotMatch(service("mail-reload"), /user: "\d+:2000"/,
    "public fingerprint metadata does not justify granting access to the private-key group");
});

test("given an accepted reload, when health is decided, then the served leaf must match the "
  + "published fingerprint", () => {
  // given / when / then
  assert.match(reloadScript, /mail-certificate-peer\.mjs/,
    "Stalwart can accept a mismatched pair while retaining its old certificate");
  assert.match(reloadScript, /grep -q '\^\[a-f0-9\]\\\{64\\\}\$'/,
    "a crafted current symlink must not select arbitrary metadata paths");
  assert.match(reloadScript, /listener="\$\{COURTSIDE_MAIL_RELOAD_TLS_HOST:-mail}"/,
    "the public hostname is an alias on a network the least-privileged reloader does not join");
  assert.match(service("mail-reload"), /node:[\w.-]+-alpine@sha256:[a-f0-9]{64}$/m,
    "the Alpine base has no client that can both validate SMTP STARTTLS and read its peer leaf");
  assert.match(service("mail-reload"),
    /- \.\/mail-certificate-peer\.mjs:\/mail-certificate-peer\.mjs:ro$/m);
});

function selectedJobs(path) {
  return ciJobsForProfiles(loadProfileContract(), classifyChanges([{ status: "M", path }], []).profiles);
}

test("given a change to the mail certificate peer, when a pull request is classified, then the mail gate runs", () => {
  // when
  const jobs = selectedJobs("deploy/mail-certificate-peer.mjs");

  // then
  assert.ok(jobs.includes("gates"), "the build's gates include the Stalwart journey");
  assert.doesNotMatch(mailWorkflow, /\n {2}pull_request:/, "the build's gate replaces the path-filtered trigger");
});

test("given a change to the code that talks to the relay, when a pull request is classified, then the release gates run", () => {
  // when
  const jobs = selectedJobs("src/main/java/org/courtside/notification/Example.java");

  // then
  assert.ok(jobs.includes("gates"), "a backend change selects the release gates");
  assert.doesNotMatch(smoke, /COURTSIDE_UAT_IMAGE|COURTSIDE_RESTORE_IMAGE|COURTSIDE_UPGRADE_CANDIDATE_IMAGE/,
    "the Stalwart journey starts no application image, so it proves the mail stack and not this code");
});

test("given the temporary bootstrap credential, when the smoke tests legacy metadata, then setup "
  + "keeps its established critical path", () => {
  // given
  const bootstrap = smoke.indexOf("/plan/bootstrap.ndjson");
  const recoveryRemoved = smoke.indexOf("Restarting without the recovery credential");
  const backfill = smoke.indexOf("Backfilling public fingerprint metadata");

  // when / then
  assert.ok(bootstrap >= 0 && recoveryRemoved > bootstrap && backfill > recoveryRemoved,
    "certificate metadata exercises must not delay or perturb first-use administrator setup");
  assert.match(smoke, /bootstrap\.status !== 0[\s\S]*bootstrap-transition-complete/,
    "a lost bootstrap response may proceed only after the persistent registry proves the update won");
  assert.match(smoke, /bootstrap\.output\.includes\("authentication failed \(HTTP 401\)"\)/,
    "an unrelated bootstrap failure must remain fatal even when it happened after a transition");
});

test("given a reload, when the mail server answers, then the reloader reads the answer and not the "
  + "status", () => {
    // given / when / then
    assert.match(reloadScript, /"created"/,
      "a refused action is answered with 200 and a notCreated entry, so a status code cannot "
      + "tell an accepted reload from a forbidden one");
    assert.match(reloadScript, /inotifyd/,
      "a fixed sleep reloads a pair that has not arrived or leaves one waiting");
  });

test("given the helper and the reloader, when either fails, then the deployment can see it", () => {
  // given / when / then
  assert.match(service("mail-certificate"), /healthcheck:/,
    "a failed copy leaves the mail server on the pair before it, which nothing else reports");
  assert.match(service("mail-reload"), /healthcheck:/);
});

test("given the shipped plan, when it creates the reload identity, then that identity can do "
  + "nothing else", () => {
    // given
    const base = deploymentFile("mail/base.ndjson");
    const account = base.split("\n").find((line) => line.includes("{{reloadpassword}}"));

    // when / then
    assert.ok(account, "the plan has no account for the reloader, so it would use an administrator");
    assert.match(account, /"permissions": \{"@type": "Replace"/,
      "Merge would add the reload to whatever the role already grants");
    const enabled = /"enabledPermissions": \{([^}]*)\}/.exec(account);
    assert.ok(enabled, "the account replaces its inherited permissions with none at all");
    assert.deepEqual(enabled[1].match(/"[a-zA-Z]+":/g).sort(),
      ['"actionReloadTlsCertificates":', '"authenticate":', '"sysActionCreate":',
        '"sysCertificateGet":'].sort(),
      "signing in, creating the action, the action itself and reading back what was loaded");
  });

test("given the mail server, when the instance dials it, then it dials the name on its certificate",
  () => {
    // given
    const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");
    const deployment = yaml.load(stalwart);

    // when / then
    assert.match(service("mail"),
      /relay:\n +aliases:\n(?: +#[^\n]*\n)* +- \$\{COURTSIDE_MAIL_HOSTNAME:\?/,
      "the compose network answers for `mail` alone, a name no authority issues a certificate for");
    assert.ok(Object.hasOwn(deployment.services.app.networks, "relay"),
      "the instance is not on the network the name answers on, so it reaches nothing under it");
    assert.match(stalwart,
      /COURTSIDE_MAIL_RELAY_HOST: \$\{COURTSIDE_MAIL_RELAY_HOST:-\$\{COURTSIDE_MAIL_HOSTNAME:\?/,
      "an instance that keeps dialling `mail` cannot authenticate what answers");
    assert.match(compose, /COURTSIDE_MAIL_TRUST_RELAY_CERTIFICATE: \$\{[^}]*:-false\}/,
      "this deployment still accepts whatever certificate the relay presents");
  });

test("given a stack that accepts any relay certificate, when it is read, then it serves that certificate itself",
  () => {
    // given
    const directory = fileURLToPath(new URL("../deploy/", import.meta.url));
    const stacks = readdirSync(directory).filter((name) => /^compose[.\w-]*\.yaml$/.test(name));
    const yaml = createRequire(new URL("../frontend/package.json", import.meta.url))("js-yaml");
    // Compose adds `!reset` and `!override`, which are tags no general YAML reader knows.
    const services = (name) =>
      yaml.load(deploymentFile(name).replaceAll(/!reset\b|!override\b/g, "")).services ?? {};

    // when
    const trusting = stacks.filter((name) => Object.values(services(name)).some((service) =>
      String(service?.environment?.COURTSIDE_MAIL_TRUST_RELAY_CERTIFICATE) === "true"));

    // then
    assert.ok(stacks.includes("compose.yaml"), "no compose file was read at all");
    assert.ok(!trusting.includes("compose.yaml"),
      "the reference deployment accepts whatever certificate the relay presents");
    assert.ok(trusting.length > 0, "no stack sets it, so the loop below reads nothing");
    for (const name of trusting) {
      const host = services(name).app.environment.COURTSIDE_MAIL_RELAY_HOST;
      assert.match(services(name)[host]?.image ?? "", /^axllent\/mailpit:/,
        `${name} accepts any certificate from ${host}, a relay it does not run itself`);
    }
  });

// The third setter the specification names is not a compose stack, so the same line is drawn where
// the browser journey builds its own relay instead.
test("given the browser journey, when it accepts any relay certificate, then it issued that certificate",
  () => {
    // given
    const journey = readFileSync(fileURLToPath(
      new URL("../frontend/e2e/global-setup.ts", import.meta.url)), "utf8");

    // when / then
    assert.match(journey, /COURTSIDE_MAIL_TRUST_RELAY_CERTIFICATE: "true"/,
      "the journey no longer sets it, so the specification names a setter that does not exist");
    assert.match(journey, /const relayCertificate = selfSignedRelayCertificate\(\)/,
      "the journey accepts any certificate without issuing one");
    assert.match(journey, /content: relayCertificate\.certificate/,
      "the journey issues a certificate its own relay never serves");
  });

test("given the mail smoke, when it verifies a certificate, then openssl reports a failure as one",
  () => {
    // given / when / then
    const verifying = smoke.split("s_client").filter((call) => call.includes("-CAfile"));
    assert.ok(verifying.length > 0, "the smoke hands openssl no authority to verify against");
    for (const call of verifying) {
      assert.match(call, /-verify_return_error/,
        "openssl reports a verification failure and carries on unless it is told not to, so this "
        + "check reads the same whether the certificate verified or not");
    }
  });

test("given the setup check, when it reads the mail hostname's public record, then no alias answers "
  + "for it", () => {
    // given / when / then
    assert.doesNotMatch(service("mail-check"), /\n +(?:- relay\b|relay:)/,
      "an alias answers for every container sharing its network, so this check would read the mail "
      + "container's address as the host's A record and report its reverse name as missing");
  });

test("given a failed mail smoke, when its workflow finishes, then the server logs survive the teardown",
  () => {
    // given
    const gates = readFileSync(fileURLToPath(new URL("../.github/workflows/release-gates.yml",
      import.meta.url)), "utf8");
    const kept = smoke.indexOf("keepServerLogs();\n    throw error;");
    const teardown = smoke.indexOf('compose(["down", "-v", "--remove-orphans"]');

    // when / then
    assert.ok(kept > 0 && kept < teardown, "the logs are gone once compose removes the containers");
    assert.match(gates, /run: node tools\/courtside\.mail-smoke\.mjs\n\s+env:\n\s+COURTSIDE_MAIL_SMOKE_LOGS: build\/deployment-mail\/server-logs/,
      "the release gate uploads build/deployment-mail and nothing else");
    assert.match(mailWorkflow, /COURTSIDE_MAIL_SMOKE_LOGS: build\/mail-smoke/,
      "the scheduled smoke must name where its logs go");
    assert.match(mailWorkflow, /if: failure\(\)\n\s+uses: actions\/upload-artifact@[a-f0-9]{40}[^\n]*\n\s+with:\n\s+name: mail-smoke-logs\n\s+path: build\/mail-smoke/,
      "the scheduled smoke keeps no artifact otherwise");
  });
