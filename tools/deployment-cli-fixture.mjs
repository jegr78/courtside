import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync,
  writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { executable } from "./deployment-archive.mjs";

const repository = fileURLToPath(new URL("..", import.meta.url));
export const deploy = join(repository, "deploy");
const bash = "/bin/bash";
export const digest = "a".repeat(64);
const clusterFixtures = join(repository, "tools", "deployment-cli.fixtures");
const revision = "0123456789abcdef0123456789abcdef01234567";

function manifestSigner(version) {
  return version.includes("-nightly.")
    ? "https://github.com/jegr78/courtside/.github/workflows/nightly-image.yml@refs/heads/main"
    : `https://github.com/jegr78/courtside/.github/workflows/release.yml@refs/tags/v${version}`;
}

function fileInventory(root, relative = "") {
  return Object.fromEntries(readdirSync(join(root, relative), { withFileTypes: true })
    .flatMap((entry) => {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return Object.entries(fileInventory(root, path));
      return [[path, createHash("sha256").update(readFileSync(join(root, path))).digest("hex")]];
    }));
}

export function writeRecoveryChecksums(root) {
  const inventory = fileInventory(root);
  delete inventory.SHA256SUMS;
  writeFileSync(join(root, "SHA256SUMS"), `${Object.entries(inventory)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([path, hash]) => `${hash}  ${path}`).join("\n")}\n`, { mode: 0o600 });
}

export function fixture(use, releaseVersion = "0.1.0") {
  const root = mkdtempSync(join(tmpdir(), "courtside-cli-"));
  const archive = join(root, `courtside-deployment-${releaseVersion}`);
  cpSync(deploy, archive, { recursive: true });
  writeFileSync(join(archive, "manifest.json"), `${JSON.stringify({
    schema: 1,
    version: releaseVersion,
    revision,
    image: `ghcr.io/jegr78/courtside@sha256:${digest}`,
    bookingSeedImage: `ghcr.io/jegr78/courtside@sha256:${"b".repeat(64)}`,
    signer: manifestSigner(releaseVersion),
    recipes: ["existing-infrastructure", "full-self-hosted", "funnel", "standard"],
    files: fileInventory(archive),
  }, null, 2)}\n`);
  const bin = join(root, "bin");
  const dockerLog = join(root, "docker.log");
  mkdirSync(bin);
  writeFileSync(join(bin, "docker"), `#!/bin/sh
if [ "$1 $2" = "compose version" ]; then echo 'Docker Compose version v2.33.1'; exit 0; fi
if [ "$1" = "info" ]; then printf '%s\\n' "\${FAKE_DOCKER_SECURITY:-[]}"; exit 0; fi
if [ "$1" = "version" ]; then cat "${join(root, "docker-engine-version")}" 2>/dev/null || echo 29.9.3; exit 0; fi
printf '%s\\n' "$*" >> "${dockerLog}"
case "$*" in *' exec -T app curl '*) [ ! -f "${join(root, "docker-app-no-ipv6")}" ] || exit 7 ;; esac
env | grep -E '^COURTSIDE_(LOXONE_SIMULATOR|ACCESS_CONTROL)_' | sort | sed 's/^/environment /' >> "${dockerLog}"
previous=''
for argument in "$@"; do
  if [ "$previous" = '--env-file' ] && [ -f "$argument" ]; then
    sed -n 's/^COURTSIDE_RECOVERY_IMAGE_//p' "$argument" | sed 's/^/recovery-image=/' >> "${dockerLog}"
    sed -n '/^COURTSIDE_BOOKING_SEED_/p' "$argument" >> "${dockerLog}"
  fi
  previous=$argument
done
if [ -f "${join(root, "docker-echo-mail-secrets")}" ]; then
  case "$*" in
    *'run --rm mail-bootstrap'* | *'run --rm mail-configure'*)
      cat "${join(root, "docker-echo-mail-secrets")}"
      case "$*" in *'run --rm mail-configure'*)
        if [ -f "${join(root, "docker-kill-after-echo")}" ]; then
          kill -KILL "$(cat "$(cat "${join(root, "docker-kill-after-echo")}")")"
          exit 9
        fi
        ;;
      esac
      ;;
  esac
fi
if [ -f "${join(root, "docker-fail-match")}" ]; then
  failure=$(cat "${join(root, "docker-fail-match")}")
  case "$*" in *"$failure"*) exit 9 ;; esac
fi
if [ -f "${join(root, "docker-fail-target-health")}" ]; then
  case "$*" in
    *'compose.database-upgrade.yaml'*) ;;
    *' up -d --wait'*) rm -f "${join(root, "docker-fail-target-health")}"; exit 9 ;;
  esac
fi
if [ -f "${join(root, "docker-fail-mail-activation")}" ]; then
  case "$*" in *' up -d --wait') rm -f "${join(root, "docker-fail-mail-activation")}"; exit 9 ;; esac
fi
case "$*" in
  *' config --hash '*)
    if [ -f "${join(root, "docker-mutate-adoption-source")}" ]; then
      source=$(cat "${join(root, "docker-mutate-adoption-source")}")
      printf '%s\n' 'COURTSIDE_MAIL_REPLY_TO="changed@example.org"' >> "$source"
      rm -f "${join(root, "docker-mutate-adoption-source")}"
    fi
    ;;
esac
case "$*" in
  *' up -d --wait app')
    if [ -f "${root}/docker-steal-restore-keys" ]; then
      for owner_file in "${root}"/restore-owner-*_mfa-keys; do printf '%s\\n' 'foreign' > "$owner_file"; done
      exit 9
    fi
    ;;
esac
[ "\${COURTSIDE_IMAGE_DIGEST+x}" != x ] || printf '%s\\n' 'leaked COURTSIDE_IMAGE_DIGEST' >> "${dockerLog}"
[ "\${POSTGRES_PASSWORD+x}" != x ] || printf '%s\\n' 'leaked POSTGRES_PASSWORD' >> "${dockerLog}"
case "$*" in
  *"tar --exclude="*) tar -cf - -T /dev/null ;;
  *' pg_dumpall --globals-only '*) [ ! -f "${join(root, "docker-fail-globals")}" ] || exit 5; cat "${join(clusterFixtures, "pg-globals.sql")}" ;;
  *" pg_dump --create --schema-only --no-owner --exclude-schema=* "*)
    [ ! -f "${join(root, "docker-fail-schema")}" ] || exit 5
    if [ -f "${join(root, "docker-no-settings")}" ]; then cat "${join(clusterFixtures, "pg-create-schema-plain.sql")}"
    elif [ -f "${join(root, "docker-unsafe-schema")}" ]; then cat "${join(clusterFixtures, "pg-create-schema-unsafe.sql")}"
    else cat "${join(clusterFixtures, "pg-create-schema.sql")}"; fi ;;
  *'pg_auth_members'*)
    case "$*" in
      *'-database-upgrade-'*) if [ -f "${join(root, "docker-missing-role")}" ]; then printf '%s\\n' 'courtside,reporting'; else printf '%s\\n' 'courtside,ops_monitor,ops_monitor>pg_monitor,reporting'; fi ;;
      *) printf '%s\\n' 'courtside,ops_monitor,ops_monitor>pg_monitor,reporting' ;;
    esac ;;
  *'-database-upgrade-'*' psql -v ON_ERROR_STOP=1 '*) cat > "${join(root, "docker-target-globals.sql")}"; [ ! -f "${join(root, "docker-fail-apply-globals")}" ] || exit 6 ;;
  *'show server_version_num'*) if [ -f "${join(root, "docker-server-version")}" ]; then cat "${join(root, "docker-server-version")}"; else printf '%s\\n' '190000'; fi ;;
  *' pg_dump '*) printf '%s\\n' 'PGDMP courtside fixture' ;;
  *' pg_restore --list'*) case "$*" in *' exec -T '* | 'run --rm -i '*) cat >/dev/null ;; *) echo 'input file is too short' >&2; exit 1 ;; esac ;;
  *"select count(*) from pg_tables where schemaname = 'public'"*) printf '%s\\n' '0' ;;
  *"to_regclass('public.account_mfa')"*) printf '%s\\n' 't' ;;
  *'from account_mfa where totp_secret is not null'*) if [ -f "${join(root, "docker-encrypted-totp")}" ]; then cat "${join(root, "docker-encrypted-totp")}"; else printf '%s\\n' '0'; fi ;;
  *"to_regclass('public.paypal_settings')"*) printf '%s\\n' 't' ;;
  *'select count(*) from paypal_settings'*) if [ -f "${join(root, "docker-encrypted-paypal")}" ]; then cat "${join(root, "docker-encrypted-paypal")}"; else printf '%s\\n' '0'; fi ;;
  *' tar -C /source -cf - .'*) printf '%s\\n' 'TAR courtside fixture' ;;
  *'compose ls --format json') [ ! -f "${join(root, "docker-compose-list")}" ] || cat "${join(root, "docker-compose-list")}" ;;
  *'ps --all --filter name='*) [ ! -f "${join(root, "docker-containers")}" ] || cat "${join(root, "docker-containers")}" ;;
  *'volume ls --filter name='*) [ ! -f "${join(root, "docker-database-volumes")}" ] || cat "${join(root, "docker-database-volumes")}" ;;
  *'volume ls --filter label=com.docker.compose.project='*) [ ! -f "${join(root, "docker-volumes")}" ] || cat "${join(root, "docker-volumes")}" ;;
  *'volume create '*)
    name=''; owner=''
    for argument in "$@"; do
      name=$argument
      case "$argument" in org.courtside.restore-owner=*|org.courtside.mail-transition-owner=*) owner=\${argument#*=} ;; esac
    done
    case "$name" in *_mfa-keys) [ ! -f "${root}/docker-race-restore-keys" ] || owner=foreign ;; esac
    printf '%s\\n' "$owner" > "${root}/restore-owner-$name"
    printf '%s\\n' "$name"
    ;;
  *'volume inspect '*'org.courtside.restore-owner'*) cat "${root}/restore-owner-$3" ;;
  *'volume inspect '*'org.courtside.mail-transition-owner'*)
    if [ -f "${root}/docker-foreign-mail-owner" ]; then echo foreign; else cat "${root}/restore-owner-$3"; fi ;;
  *'volume rm '*restore-check-*) rm -f "${root}/restore-owner-$3" ;;
  *'volume inspect '*'--format'*) if [ -f "${join(root, "docker-volume-labels")}" ]; then cat "${join(root, "docker-volume-labels")}"; else printf '%s\n' 'example-club|db'; fi ;;
  *'volume inspect '*'_mfa-keys') [ -f "${join(root, "docker-mfa-volume-exists")}" ] && exit 0 || exit 1 ;;
  *'volume inspect '*) [ -f "${join(root, "docker-volume-exists")}" ] && exit 0 || exit 1 ;;
  *'network ls --filter label=com.docker.compose.project='*) printf '%s\n' 'example-club_default' ;;
  *'network inspect '*'--format'*) printf '%s\n' 'example-club|default' ;;
  *'ps -a --filter label=com.docker.compose.project='*'{{.Label "com.docker.compose.service"}}|{{.Image}}'*) if [ -f "${join(root, "docker-adoption-containers")}" ]; then cat "${join(root, "docker-adoption-containers")}"; else printf '%s\n' 'app|ghcr.io/jegr78/courtside@sha256:${digest}' 'db|postgres:19-alpine' 'proxy|caddy:2'; fi ;;
  *'ps -a --filter label=com.docker.compose.project='*'com.docker.compose.config-hash'*) printf '%s\n' 'app hash-app' 'db hash-db' 'proxy hash-proxy' ;;
  *'ps -a --filter label=com.docker.compose.project='*'{{.Label "com.docker.compose.service"}}'*) if [ -f "${join(root, "docker-adoption-services")}" ]; then cat "${join(root, "docker-adoption-services")}"; else printf '%s\n' 'app' 'db' 'proxy'; fi ;;
  *' config --services') if [ -f "${join(root, "docker-expected-services")}" ]; then cat "${join(root, "docker-expected-services")}"; else printf '%s\n' 'app' 'db' 'proxy'; fi ;;
  *' config --hash *') printf '%s\n' 'app hash-app' 'db hash-db' 'proxy hash-proxy' ;;
  *' config --volumes') printf '%s\n' 'db' ;;
  *' config --networks') printf '%s\n' 'default' ;;
  *' ps -a --format json') printf '%s\\n' '[]' ;;
  *' port app 8080') printf '%s\\n' '127.0.0.1:49152' ;;
  *' ps --format json') if [ -f "${join(root, "docker-ps-json")}" ]; then cat "${join(root, "docker-ps-json")}"; else printf '%s\\n' '[{"Service":"app","State":"running","Health":"healthy"},{"Service":"mail","State":"running","Health":"healthy"},{"Service":"proxy","State":"running","Health":""}]'; fi ;;
  *' ps --format {{.Service}}='*) if [ -f "${join(root, "docker-components")}" ]; then cat "${join(root, "docker-components")}"; else printf '%s\\n' 'app=healthy' 'mail=healthy' 'proxy=running'; fi ;;
esac
`, { mode: 0o755 });
  writeFileSync(join(bin, "curl"), `#!/bin/sh
printf '%s\\n' "$*" >> "${join(root, "curl.log")}"
[ ! -f "${join(root, "curl-fail")}" ] || exit 22
case "$*" in *' --ipv6 '*) [ ! -f "${join(root, "curl-no-ipv6")}" ] || exit 7 ;; esac
[ "\${HTTP_PROXY+x}" != x ] || printf '%s\\n' 'leaked HTTP_PROXY' >> "${join(root, "curl.log")}"
[ "\${HTTPS_PROXY+x}" != x ] || printf '%s\\n' 'leaked HTTPS_PROXY' >> "${join(root, "curl.log")}"
[ "\${ALL_PROXY+x}" != x ] || printf '%s\\n' 'leaked ALL_PROXY' >> "${join(root, "curl.log")}"
[ "\${CURL_HOME+x}" != x ] || printf '%s\\n' 'leaked CURL_HOME' >> "${join(root, "curl.log")}"
[ "\${HOME+x}" != x ] || printf '%s\\n' 'leaked HOME' >> "${join(root, "curl.log")}"
previous=''
for argument in "$@"; do
  if [ "$previous" = '-c' ]; then
    printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' '127.0.0.1' 'FALSE' '/' 'FALSE' '0' 'XSRF-TOKEN' 'restore-xsrf' > "$argument"
  fi
  previous=$argument
done
case "$*" in
  *'/api/session/mfa'*) touch "${join(root, "curl-mfa-completed")}"; printf '%s\\n' '{}' ;;
  *'/api/session'*) if [ -f "${join(root, "curl-mfa-required")}" ] && [ ! -f "${join(root, "curl-mfa-completed")}" ]; then printf '%s\\n' '{"authenticated":false}'; elif [ -f "${join(root, "curl-member-role")}" ]; then printf '%s\\n' '{"authenticated":true,"roles":["MEMBER"]}'; else printf '%s\\n' '{"authenticated":true,"roles":["ADMIN"]}'; fi ;;
  *'/api/public/courts'*) printf '%s\\n' '[{"id":"court-1"}]' ;;
esac
`, { mode: 0o755 });
  const environment = {
    PATH: `${bin}:${process.env.PATH}`,
    COURTSIDE_TEST_SECRET: "member-private-value",
  };
  const chmod = executable("chmod");
  try {
    return use({ root, archive, target: join(root, "instance"), dockerLog, environment });
  } finally {
    spawnSync(chmod, ["-R", "u+w", root]);
    rmSync(root, { recursive: true, force: true });
  }
}

export function releaseArchive(root, version, imageDigest = "b".repeat(64)) {
  const archive = join(root, `candidate-release-${version}`);
  cpSync(deploy, archive, { recursive: true });
  writeFileSync(join(archive, "manifest.json"), `${JSON.stringify({
    schema: 1,
    version,
    revision: "fedcba9876543210fedcba9876543210fedcba98",
    image: `ghcr.io/jegr78/courtside@sha256:${imageDigest}`,
    bookingSeedImage: `ghcr.io/jegr78/courtside@sha256:${"c".repeat(64)}`,
    signer: manifestSigner(version),
    recipes: ["existing-infrastructure", "full-self-hosted", "funnel", "standard"],
    files: fileInventory(archive),
  }, null, 2)}\n`);
  return archive;
}

export function usePostgres17(archive) {
  usePostgresMajor(archive, 17);
}

export function usePostgres18(archive) {
  usePostgresMajor(archive, 18);
}

function usePostgresMajor(archive, major) {
  const compose = join(archive, "compose.yaml");
  const pinned = readFileSync(compose, "utf8")
    .replace(/postgres:[0-9]+-alpine@sha256:[a-f0-9]{64}/, `postgres:${major}-alpine@sha256:${String(major % 10).repeat(64)}`);
  writeFileSync(compose, major !== 17 ? pinned : pinned
    .replace("db:/var/lib/postgresql", "db:/var/lib/postgresql/data")
    .replace(/^\s+name: \$\{COURTSIDE_DATABASE_VOLUME[^\n]*\}\n/m, ""));
  const manifest = join(archive, "manifest.json");
  const body = JSON.parse(readFileSync(manifest, "utf8"));
  rmSync(manifest);
  body.files = fileInventory(archive);
  writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);
}

export function useLegacyVolume(archive) {
  const compose = join(archive, "compose.yaml");
  writeFileSync(compose, readFileSync(compose, "utf8")
    .replace(/^\s+name: \$\{COURTSIDE_DATABASE_VOLUME[^\n]*\}\n/m, ""));
  const manifest = join(archive, "manifest.json");
  const body = JSON.parse(readFileSync(manifest, "utf8"));
  rmSync(manifest);
  body.files = fileInventory(archive);
  writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);
}

export function answers(root, changes = {}) {
  const values = {
    schema: "1",
    recipe: "standard",
    overlays: "",
    synthetic_mail: "false",
    rootless_port_start: "",
    project: "example-club",
    domain: "courts.example.org",
    bootstrap_username: "admin",
    bootstrap_display_name: "Jane Doe",
    source_url: "https://github.com/example/courtside",
    mail_domain: "courts.example.org",
    mail_reply_to: "board@example.org",
    mail_relay_host: "smtp.example.org",
    mail_relay_username: "",
    database_url: "",
    database_username: "",
    ...changes,
  };
  const file = join(root, `answers-${Math.random().toString(16).slice(2)}.conf`);
  writeFileSync(file, `${Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n")}\n`);
  return file;
}

export function run(archive, target, args, environment = {}, input) {
  return spawnSync(bash, [join(archive, "courtside"), "--directory", target, ...args], {
    encoding: "utf8",
    input,
    env: { ...process.env, ...environment },
  });
}

export function initialize(context, changes = {}, environment = {}) {
  return run(context.archive, context.target,
    ["init", "--answers", answers(context.root, changes), "--yes"],
    { ...context.environment, ...environment });
}

export function makeInstalledManifestLegacy(target) {
  const release = realpathSync(join(target, "current"));
  const manifest = join(release, "manifest.json");
  const body = JSON.parse(readFileSync(manifest, "utf8"));
  delete body.bookingSeedImage;
  chmodSync(manifest, 0o600);
  writeFileSync(manifest, `${JSON.stringify(body, null, 2)}\n`);
  chmodSync(manifest, 0o400);
  const digest = createHash("sha256").update(readFileSync(manifest)).digest("hex");
  const configuration = join(target, "config", "installation.conf");
  writeFileSync(configuration, readFileSync(configuration, "utf8")
    .replace(/^release_manifest_sha256=.*$/m, `release_manifest_sha256=${digest}`));
}
