import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID, X509Certificate } from "node:crypto";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { createServer as createHttpServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { GenericContainer, Network, Wait,
  type StartedNetwork, type StartedTestContainer } from "testcontainers";
import type { FullConfig } from "@playwright/test";
import { awaitReadiness } from "./application-readiness";
import { requireBuiltAfterItsSources } from "./build-freshness";
import {
  applicationLogBuffer,
  applicationLogFile,
  applicationTimingRecording,
  collectBrowserDiagnostics,
  retainBrowserDiagnostics,
  type BrowserDiagnostics,
  type FailedTest,
  type BrowserFailureReason
} from "./browser-diagnostics";
import { startJourneyControl } from "./journey-control";
import { startPayPalStub, type StartedPayPalStub } from "./paypal-stub";
import { ensureBrowsers, installedBrowsers } from "./browser-cache";
import { browserExitState, BrowserLifecycleRecorder, browserResourceUsage } from "./browser-lifecycle";
import { completeCleanup } from "./resource-cleanup";
import { runJourneyProcess } from "./process-command";
import { buildInterface, type InterfaceBuild } from "./interface-builds";
import {
  ApplicationLifecycle,
  applicationResourceCommand,
  containerResourceUsage,
  ResourceTimelineRecorder,
  sharedMemoryUsage,
  tickObservations,
  type ResourceObservation,
  type ResourceTarget
} from "./resource-timeline";
import { ResourceSampling } from "./resource-sampling";
import { browserLanguage } from "./browser-language";
import { browserSetupImages, deployedMailSinkImage, deployedPostgresImage, deployedProxyImage, pinnedBrowserImage } from "./container-images";
import { type DatabaseLogRetention, journeyDatabaseCommand, retainDatabaseLog } from "./journey-database";
import { prepareBrowserImages } from "./image-preparation";
import {
  browserContainerLabels,
  ObservableGenericContainer,
  ownedBrowserContainerIds,
  removeOwnedBrowserContainers,
  startOwnedBrowserContainer,
  type BrowserStartupFailureClass
} from "./browser-container-lifecycle";

export type JourneyStart = "seeded" | "empty";

const JOURNEY_EMPTY = "journey_empty";
const JOURNEY_SEEDED = "journey_baseline";

// Every language the guides are published in, because a club's rows carry one name each and the
// club a guide shows has to be one whose language that guide's reader would have chosen.
function publishedLanguages(): string[] {
  const locales = (JSON.parse(readFileSync(resolve("../site/screenshots/captures.json"), "utf8")) as {
    locales: string[];
  }).locales;
  // A catalogue entry reaches a SQL statement and a schema name, so it is a language tag or nothing.
  return locales.map((locale) => {
    if (!/^[a-z]{2}$/.test(locale)) throw new Error(`Not a language the guides can publish: ${locale}`);
    return locale;
  });
}

// The name the certificate is issued for, so browsers reach the proxy the way a member reaches a club.
const CLUB_HOST = "courtside.test";
const ATTACKER_HOST = "attacker.test";
export const PROXY_BOUNDARY_HOST = "proxy-boundary.test";

// A cadence a journey never reaches, rather than "-": that switches the cleanup off, and
// an instance is built to refuse to start when it is off.
const JOURNEY_SESSION_CLEANUP_CRON = "0 0 0 29 2 *";

// Courtside requires STARTTLS of every relay, and Mailpit offers it only when it holds a certificate.
// It names every host Docker may report, so the journey does not lean on the trust exception.
function selfSignedRelayCertificate(): { certificate: string; key: string } {
  const directory = mkdtempSync(resolve(tmpdir(), "courtside-relay-"));
  const certificatePath = resolve(directory, "cert.pem");
  const keyPath = resolve(directory, "key.pem");
  const issued = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:3072", "-nodes", "-days", "1",
    "-subj", "/CN=courtside-mail-sink",
    "-addext", "subjectAltName=DNS:localhost,DNS:host.docker.internal,IP:127.0.0.1",
    "-keyout", keyPath, "-out", certificatePath]);
  if (issued.status !== 0) {
    throw new Error(`Could not issue the mail sink certificate: ${issued.stderr?.toString()}`);
  }
  const issuedCertificate = { certificate: readFileSync(certificatePath, "utf8"), key: readFileSync(keyPath, "utf8") };
  rmSync(directory, { recursive: true, force: true });
  return issuedCertificate;
}

const CLUB_PLAIN_PORT = 8081;
const CADDY_LOCAL_AUTHORITY = "/data/caddy/pki/authorities/local";
const CADDY_ISSUED_CERTIFICATES = "/data/caddy/certificates";

async function readProxyCertificates(proxy: StartedTestContainer, where: string): Promise<string> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const result = await proxy.exec(["sh", "-c", `find ${where} -name '*.crt' -exec cat {} +`]);
    if (result.exitCode === 0 && result.stdout.includes("BEGIN CERTIFICATE")) {
      return result.stdout;
    }
    await new Promise((wait) => setTimeout(wait, 250));
  }
  throw new Error(`The club proxy issued no certificate under ${where}`);
}

function deployedCaddyBlock(marker: string): string {
  const caddyfile = readFileSync(resolve("../deploy/Caddyfile"), "utf8");
  const start = caddyfile.indexOf(marker);
  if (start < 0) throw new Error(`The deployment Caddyfile has no ${marker} block`);
  const opening = start + marker.lastIndexOf("{");
  let depth = 0;
  for (let cursor = opening; cursor < caddyfile.length; cursor += 1) {
    depth += caddyfile[cursor] === "{" ? 1 : caddyfile[cursor] === "}" ? -1 : 0;
    if (depth === 0 && caddyfile[cursor] === "}") return caddyfile.slice(start, cursor + 1);
  }
  throw new Error(`The deployment Caddyfile does not close its ${marker} block`);
}

function replaceRequired(source: string, expected: string, replacement: string): string {
  if (!source.includes(expected)) throw new Error(`The deployment Caddyfile no longer contains ${expected}`);
  return source.replace(expected, replacement);
}

const SECOND_PEER_LOGIN = `const NO_TOKEN = "The club proxy served no cross-site request token";
(async () => {
  const origin = "https://${PROXY_BOUNDARY_HOST}";
  const forwarded = process.argv[1];
  const session = await fetch(origin + "/api/session");
  const token = session.headers.getSetCookie()
    .map((cookie) => cookie.split(";")[0].split("="))
    .find(([name]) => name.endsWith("XSRF-TOKEN"));
  if (!token) throw new Error(NO_TOKEN);
  const response = await fetch(origin + "/api/session", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie: token.join("="),
      "x-xsrf-token": token.slice(1).join("="),
      forwarded: "for=" + forwarded,
      "x-forwarded-for": forwarded
    },
    body: new URLSearchParams({ username: "doe.jane", password: "wrong-password" }).toString()
  });
  const problem = await response.json();
  process.stdout.write(JSON.stringify({ status: response.status, type: problem.type }));
})().catch((error) => {
  process.stderr.write(error && error.message === NO_TOKEN
    ? NO_TOKEN : "The club proxy did not answer the second peer");
  process.exitCode = 1;
});
`;

function loginSubject(address: string): string {
  return createHash("sha256").update(`login:${address}`, "utf8").digest("hex");
}

function clubProxyConfiguration(applicationPort: number): string {
  const applicationHeaders = deployedCaddyBlock("(applicationHeaders) {");
  const publicIngress = deployedCaddyBlock("(publicIngress) {");
  const plaintext = replaceRequired(
    deployedCaddyBlock("(plaintext) {"), "app:8080", `host.docker.internal:${applicationPort}`);
  const productionSite = replaceRequired(
    replaceRequired(deployedCaddyBlock("{$COURTSIDE_SITE_ADDRESS} {"),
      "{$COURTSIDE_SITE_ADDRESS}", `https://${PROXY_BOUNDARY_HOST}`),
    "import {$COURTSIDE_INGRESS_MODE:publicIngress}", "import publicIngress");
  return `{
	admin off
	local_certs
}

https://${CLUB_HOST} {
	reverse_proxy host.docker.internal:${applicationPort}
}

${applicationHeaders}

${publicIngress}

${plaintext}

${productionSite}

https://${ATTACKER_HOST} {
	respond "<!doctype html><title>Cross-origin probe</title>" 200
}

http://${CLUB_HOST}:${CLUB_PLAIN_PORT} {
	reverse_proxy host.docker.internal:${applicationPort}
}
`;
}

// Chromium reads NSS rather than the system store, and the image carries no certutil to write it.
// Naming the keys this proxy actually serves beats disabling certificate validation for the browser.
function publicKeyFingerprints(certificates: string): string[] {
  return [...certificates.matchAll(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g)]
    .map((match) => new X509Certificate(match[0]).publicKey.export({ type: "spki", format: "der" }))
    .map((key) => createHash("sha256").update(key).digest("base64"));
}

async function waitForApplication(application: ChildProcess, baseURL: string): Promise<void> {
  await awaitReadiness({
    exitCode: () => application.exitCode,
    signalCode: () => application.signalCode,
    probe: async () => {
      try {
        return (await fetch(`${baseURL}/actuator/health`)).ok;
      } catch {
        return false;
      }
    },
    pause: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))
  }, baseURL);
}

async function seedJourneyData(postgres: StartedTestContainer, visualDate: string): Promise<void> {
  const sql = `
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000101', 'Jane', 'Doe', 'jane.doe@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000102',
      '00000000-0000-0000-0000-000000000101', 'doe.jane', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO user_account_role (user_account_id, role)
    VALUES ('00000000-0000-0000-0000-000000000102', 'MEMBER');
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000106', 'Richard', 'Miles', 'richard.miles@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000107',
      '00000000-0000-0000-0000-000000000106', 'configuration-admin', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO user_account_role (user_account_id, role)
    VALUES ('00000000-0000-0000-0000-000000000107', 'ADMIN');
    INSERT INTO person (id, first_name, last_name, email) VALUES
      ('00000000-0000-0000-0000-000000000108', 'Mary', 'Major', 'sport.major@example.org'),
      ('00000000-0000-0000-0000-000000000109', 'Richard', 'Miles', 'youth.miles@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000110',
      '00000000-0000-0000-0000-000000000108', 'sport.major', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000111',
      '00000000-0000-0000-0000-000000000109', 'youth.miles', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000112', 'John', 'Roe', 'keeper.roe@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000113',
      '00000000-0000-0000-0000-000000000112', 'keeper.roe', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000118', 'John', 'Doe', 'trainer.doe@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000119',
      '00000000-0000-0000-0000-000000000118', 'trainer.doe', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO user_account_role (user_account_id, role) VALUES
      ('00000000-0000-0000-0000-000000000110', 'SPORT_DIRECTOR'),
      ('00000000-0000-0000-0000-000000000111', 'YOUTH_DIRECTOR'),
      ('00000000-0000-0000-0000-000000000113', 'GROUNDSKEEPER'),
      ('00000000-0000-0000-0000-000000000113', 'MEMBER'),
      ('00000000-0000-0000-0000-000000000119', 'TRAINER'),
      ('00000000-0000-0000-0000-000000000119', 'MEMBER');
    INSERT INTO member (id, person_id, membership_type_id, started_on)
    VALUES ('00000000-0000-0000-0000-000000000105',
      '00000000-0000-0000-0000-000000000101', 'cccccccc-0000-0000-0000-000000000001', DATE '2026-01-01');
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000103', 'Mary', 'Major', 'mary.major@example.org');
    INSERT INTO member (id, person_id, membership_type_id, started_on)
    VALUES ('00000000-0000-0000-0000-000000000104',
      '00000000-0000-0000-0000-000000000103', 'cccccccc-0000-0000-0000-000000000001', DATE '2026-01-01');
    INSERT INTO member (id, person_id, membership_type_id, started_on)
    VALUES ('00000000-0000-0000-0000-000000000114',
      '00000000-0000-0000-0000-000000000112', 'cccccccc-0000-0000-0000-000000000001', DATE '2026-01-01');
    INSERT INTO person (id, first_name, last_name, email)
    VALUES ('00000000-0000-0000-0000-000000000115', 'Jane', 'Roe', 'jane.roe@example.org');
    INSERT INTO user_account
      (id, person_id, username, password_hash, locale, enabled, password_change_required)
    SELECT '00000000-0000-0000-0000-000000000116',
      '00000000-0000-0000-0000-000000000115', 'roe.jane', password_hash, 'en', true, false
    FROM user_account WHERE username = 'bootstrap-admin';
    INSERT INTO user_account_role (user_account_id, role)
    VALUES ('00000000-0000-0000-0000-000000000116', 'MEMBER');
    INSERT INTO member (id, person_id, membership_type_id, started_on)
    VALUES ('00000000-0000-0000-0000-000000000117',
      '00000000-0000-0000-0000-000000000115', 'cccccccc-0000-0000-0000-000000000001', DATE '2026-01-01');

    INSERT INTO court (id, number, name) VALUES
      ('dddddddd-0000-0000-0000-000000000002', 2, NULL),
      ('dddddddd-0000-0000-0000-000000000003', 3, NULL),
      ('dddddddd-0000-0000-0000-000000000004', 4, NULL);

    INSERT INTO booking_series (id, card_id, starts_on, start_time, duration_minutes, interval_weeks,
      weekdays, occurrence_count, created_by)
    VALUES ('73000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
      DATE '${visualDate}', TIME '09:00', 60, 1, ARRAY[1], 2, '00000000-0000-0000-0000-000000000102');
    INSERT INTO booking_series_court (booking_series_id, court_id, position)
    VALUES ('73000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', 0);

    INSERT INTO booking (id, card_id, status, booked_by, note) VALUES
      ('70000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'CONFIRMED', '00000000-0000-0000-0000-000000000102', NULL),
      ('70000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), NULL),
      ('70000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), NULL),
      ('70000000-0000-0000-0000-000000000004', '33333333-3333-3333-3333-333333333333', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), 'Prepare score sheets'),
      ('70000000-0000-0000-0000-000000000005', '44444444-4444-4444-4444-444444444444', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), NULL),
      ('70000000-0000-0000-0000-000000000006', '33333333-3333-3333-3333-333333333333', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), 'Cancellation journey'),
      ('70000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'CONFIRMED', (SELECT id FROM user_account WHERE username = 'bootstrap-admin'), 'Withdrawal journey');
    UPDATE booking SET series_id = '73000000-0000-0000-0000-000000000001'
    WHERE id = '70000000-0000-0000-0000-000000000001';

    INSERT INTO booking_participant (id, booking_id, kind, person_id, position) VALUES
      ('71000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 'MEMBER', '00000000-0000-0000-0000-000000000101', 0),
      ('71000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000001', 'MEMBER', '00000000-0000-0000-0000-000000000103', 1),
      ('71000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000002', 'MEMBER', '00000000-0000-0000-0000-000000000101', 0),
      ('71000000-0000-0000-0000-000000000004', '70000000-0000-0000-0000-000000000002', 'MEMBER', '00000000-0000-0000-0000-000000000103', 1),
      ('71000000-0000-0000-0000-000000000005', '70000000-0000-0000-0000-000000000007', 'MEMBER', '00000000-0000-0000-0000-000000000101', 0);

    INSERT INTO court_allocation (id, booking_id, court_id, starts_at, ends_at, status) VALUES
      ('72000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 'dddddddd-0000-0000-0000-000000000001', (DATE '${visualDate}' + TIME '09:00') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + TIME '10:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000002', '70000000-0000-0000-0000-000000000002', 'dddddddd-0000-0000-0000-000000000002', (DATE '${visualDate}' + TIME '09:00') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + TIME '10:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000003', '70000000-0000-0000-0000-000000000003', 'dddddddd-0000-0000-0000-000000000003', (DATE '${visualDate}' + TIME '08:30') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + TIME '10:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000004', '70000000-0000-0000-0000-000000000004', 'dddddddd-0000-0000-0000-000000000004', (DATE '${visualDate}' + TIME '10:00') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + TIME '12:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000005', '70000000-0000-0000-0000-000000000005', 'dddddddd-0000-0000-0000-000000000001', (DATE '${visualDate}' + TIME '10:30') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + TIME '11:30') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000006', '70000000-0000-0000-0000-000000000006', 'dddddddd-0000-0000-0000-000000000004', (DATE '${visualDate}' + 1 + TIME '10:00') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + 1 + TIME '12:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED'),
      ('72000000-0000-0000-0000-000000000007', '70000000-0000-0000-0000-000000000007', 'dddddddd-0000-0000-0000-000000000002', (DATE '${visualDate}' + 2 + TIME '09:00') AT TIME ZONE 'Europe/Berlin', (DATE '${visualDate}' + 2 + TIME '10:00') AT TIME ZONE 'Europe/Berlin', 'CONFIRMED');
  `;
  const result = await postgres.exec([
    "psql", "-U", "courtside", "-d", "courtside", "-v", "ON_ERROR_STOP=1", "-c", sql
  ]);
  if (result.exitCode !== 0) {
    throw new Error(`Could not seed the journey data: ${result.stderr}`);
  }
}

function applicationJar(): string {
  const target = resolve("../target");
  const candidates = readdirSync(target)
    .filter((name) => /^courtside-.+\.jar$/.test(name) && !name.endsWith(".jar.original"))
    .map((name) => ({ path: resolve(target, name), modified: statSync(resolve(target, name)).mtimeMs }))
    .sort((left, right) => right.modified - left.modified);
  if (!candidates[0]) {
    throw new Error("No packaged Courtside application was found");
  }
  return candidates[0].path;
}


export const journeyInstant = "2026-05-12T10:00:00Z";

function dayAfterInBerlin(instant: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((entry) => entry.type === type)?.value);
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day") + 1)).toISOString().slice(0, 10);
}

export const journeyDate = dayAfterInBerlin(journeyInstant);

export interface PeerLoginSubjects {
  browser: string;
  secondPeer: string;
}

export interface PeerLoginAttempt {
  status: number;
  type: string;
}

export interface ServedInterface {
  index: string;
  adminRoutes: string;
  adminPage: string;
}

export interface JourneyService {
  baseURL: string;
  plainBaseURL: string;
  mailboxURL: string;
  visualDate: string;
  pinnedBrowser(browserName: string, locale?: string): Promise<string>;
  releasePinnedBrowser(browserName: string): Promise<void>;
  browserDiagnostics(browserName: string, reason: BrowserFailureReason,
    failedTest?: FailedTest): Promise<BrowserDiagnostics>;
  recordBrowserTest(browserName: string, projectName: string, testPosition: number,
    phase: "start" | "end"): Promise<void>;
  peerLoginSubjects(browserName: string): Promise<PeerLoginSubjects>;
  failedLoginFromSecondPeer(forwardedFor: string): Promise<PeerLoginAttempt>;
  executeSql(sql: string): Promise<string>;
  holdDatabaseLock(sql: string, signal?: AbortSignal): Promise<DatabaseLock>;
  publishServiceWorkerUpdate(): Promise<void>;
  serveInterfaceBuild(variant: string, version?: string): Promise<ServedInterface>;
  reset(start?: JourneyStart, language?: string): Promise<void>;
  restart(): Promise<void>;
}

export function waitForProcessMarker(
  client: ChildProcess,
  marker: string,
  errors: () => string,
  signal?: AbortSignal
): Promise<void> {
  const stdout = client.stdout;
  if (!stdout) return Promise.reject(new Error("Process stdout is unavailable"));
  return new Promise((resolve, reject) => {
    let output = "";
    let cancelling = false;
    const finish = (result: () => void) => {
      stdout.off("data", onData);
      client.off("error", onError);
      client.off("exit", onExit);
      signal?.removeEventListener("abort", onAbort);
      result();
    };
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (!cancelling && output.includes(marker)) finish(resolve);
    };
    const onError = (error: Error) => finish(() => reject(error));
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => finish(() => reject(new Error(cancelling
      ? `Database lock acquisition was cancelled: ${errors()}`
      : `Database lock client stopped with code ${code ?? "none"} and signal ${signal ?? "none"}: ${errors()}`)));
    const onAbort = () => {
      cancelling = true;
      if (!client.kill()) {
        finish(() => reject(new Error(`Database lock client could not be terminated: ${errors()}`)));
      }
    };
    stdout.on("data", onData);
    client.once("error", onError);
    client.once("exit", onExit);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
}

export async function waitForProcessExit(
  client: ChildProcess,
  failure: () => Error | undefined
): Promise<[number | null, NodeJS.Signals | null]> {
  const failed = failure();
  if (failed) throw failed;
  if (client.exitCode !== null || client.signalCode !== null) {
    return [client.exitCode, client.signalCode];
  }
  return await once(client, "exit") as [number | null, NodeJS.Signals | null];
}

export function retainProcessUntilClose(clients: Set<ChildProcess>, client: ChildProcess): () => Error | undefined {
  let failure: Error | undefined;
  const onError = (error: Error) => { failure = error; };
  const onClose = () => {
    clients.delete(client);
    client.off("error", onError);
  };
  clients.add(client);
  client.on("error", onError);
  client.once("close", onClose);
  return () => failure;
}

interface StartedJourneyService extends JourneyService {
  stop(): Promise<void>;
}

export interface DatabaseLock {
  waitForWaiters(count: number): Promise<string>;
  release(): Promise<void>;
}

async function availableLoopbackPort(): Promise<number> {
  const server = createNetServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolveClose, rejectClose) =>
    server.close((error) => error ? rejectClose(error) : resolveClose()));
  return port;
}

async function startBreachCheckStub(): Promise<{ endpoint: string; close: () => Promise<void> }> {
  const server: Server = createHttpServer((request, response) => {
    if (request.method !== "GET" || !/^\/range\/[A-F0-9]{5}$/.test(request.url ?? "")
        || request.headers["add-padding"] !== "true") {
      response.writeHead(400).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "text/plain; charset=us-ascii" });
    response.end(`${"0".repeat(35)}:0\n`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;
  return {
    endpoint: `http://127.0.0.1:${port}/range/`,
    close: () => new Promise<void>((resolveClose, rejectClose) =>
      server.close((error) => error ? rejectClose(error) : resolveClose()))
  };
}

async function snapshotJourneyData(postgres: StartedTestContainer, schema: string): Promise<string[]> {
  const tablesResult = await postgres.exec([
    "psql", "-U", "courtside", "-d", "courtside", "-At", "-c",
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'flyway_schema_history' ORDER BY tablename"
  ]);
  if (tablesResult.exitCode !== 0) {
    throw new Error(`Could not inspect the journey schema: ${tablesResult.stderr}`);
  }
  const tables = tablesResult.stdout.trim().split("\n").filter(Boolean);
  const snapshot = `CREATE SCHEMA ${schema}; ${tables.map((table) =>
    `CREATE TABLE ${schema}.${table} AS TABLE public.${table};`).join(" ")}`;
  const snapshotResult = await postgres.exec([
    "psql", "-U", "courtside", "-d", "courtside", "-v", "ON_ERROR_STOP=1", "-c", snapshot
  ]);
  if (snapshotResult.exitCode !== 0) {
    throw new Error(`Could not capture the journey baseline: ${snapshotResult.stderr}`);
  }
  return tables;
}

// Silently falling back would walk a journey through a club speaking another language than the one
// the project publishes, which is exactly the thing these snapshots exist to prevent.
export function journeyWorldIn(start: JourneyStart, worlds: ReadonlyMap<string, string>,
                               language: string | undefined, shipped: string): string {
  const wanted = language ?? shipped;
  if (start === "empty") {
    if (wanted !== shipped) {
      throw new Error(`No empty journey world was taken for a club speaking ${wanted}`);
    }
    return JOURNEY_EMPTY;
  }
  const schema = worlds.get(wanted);
  if (schema === undefined) {
    throw new Error(`No journey world was taken for a club speaking ${wanted}`);
  }
  return schema;
}

async function resetJourneyData(postgres: StartedTestContainer, tables: string[], schema: string): Promise<void> {
  const sql = `
    SET session_replication_role = replica;
    TRUNCATE TABLE ${tables.map((table) => `public.${table}`).join(", ")} RESTART IDENTITY CASCADE;
    ${tables.map((table) => `INSERT INTO public.${table} SELECT * FROM ${schema}.${table};`).join(" ")}
    SET session_replication_role = origin;
  `;
  const result = await postgres.exec([
    "psql", "-U", "courtside", "-d", "courtside", "-v", "ON_ERROR_STOP=1", "-c", sql
  ]);
  if (result.exitCode !== 0) {
    throw new Error(`Could not restore the journey baseline: ${result.stderr}`);
  }
}

async function emptyMailbox(mailboxURL: string): Promise<void> {
  const response = await fetch(`${mailboxURL}/api/v1/messages`, { method: "DELETE" });
  if (!response.ok) throw new Error(`Could not empty the journey mailbox: ${response.status}`);
}

export async function startJourneyService(): Promise<StartedJourneyService> {
  await prepareBrowserImages(browserSetupImages());
  const retainReliabilityResources = process.env.COURTSIDE_WEBKIT_RELIABILITY === "true";
  let postgres: StartedTestContainer | undefined;
  let application: ChildProcess | undefined;
  let breachCheck: Awaited<ReturnType<typeof startBreachCheckStub>> | undefined;
  // As many lines as a container hands over, so both sides of a failed run read alike.
  const applicationLog = applicationLogBuffer(200);
  let staticDirectory: string | undefined;
  let interfaceDirectory: string | undefined;
  const journeyId = randomUUID();
  const browserServers = new Map<string, { container: StartedTestContainer; endpoint: string; locale?: string }>();
  const browserLifecycle = new BrowserLifecycleRecorder();
  const browserLifecyclePath = resolve("test-results", "browser-lifecycle.json");
  const resourceTimeline = new ResourceTimelineRecorder(1_000);
  const applicationLifecycle = new ApplicationLifecycle();
  const resourceTimelinePath = resolve("test-results", "resource-timeline.json");
  const resourceEnvironmentPath = resolve("test-results", "resource-environment.json");
  mkdirSync(resolve("test-results"), { recursive: true });
  rmSync(browserLifecyclePath, { force: true });
  rmSync(resourceTimelinePath, { force: true });
  rmSync(resourceEnvironmentPath, { force: true });
  const retainBrowserLifecycle = () => {
    writeFileSync(browserLifecyclePath, `${JSON.stringify(browserLifecycle.evidence(), null, 2)}\n`, { mode: 0o600 });
  };
  const dockerText = async (args: string[]): Promise<string> => {
    return runJourneyProcess("docker", args);
  };
  const dockerJson = async (args: string[]): Promise<unknown> => JSON.parse(await dockerText(args));
  const resourceEnvironment: {
    schemaVersion: 1;
    docker?: { cpuCount: number; memoryBytes: number; memoryLimit: boolean; pidsLimit: boolean };
  } = { schemaVersion: 1 };
  const retainResourceEnvironment = () => writeFileSync(resourceEnvironmentPath,
    `${JSON.stringify(resourceEnvironment, null, 2)}\n`, { mode: 0o600 });
  const containerObservation = async (target: Exclude<ResourceTarget, "application">,
    container: StartedTestContainer, includeProcessId = false): Promise<ResourceObservation> => {
    const [usage, sharedMemory, state] = await Promise.all([
      dockerJson(["stats", "--no-stream", "--format", "{{json .}}", container.getId()]),
      container.exec(["sh", "-c", "df -k /dev/shm"]),
      includeProcessId ? dockerJson(["inspect", "--format", "{{json .State}}", container.getId()]) : undefined
    ]);
    if (sharedMemory.exitCode !== 0) throw new Error(`${target} shared memory could not be measured`);
    const processId = (state as { Pid?: unknown } | undefined)?.Pid;
    if (includeProcessId && (!Number.isInteger(processId) || (processId as number) < 1)) {
      throw new Error("Docker reported no browser process ID");
    }
    return {
      target,
      containerId: container.getId(),
      ...includeProcessId ? { processId: processId as number } : {},
      ...containerResourceUsage(usage),
      sharedMemoryUsageBytes: sharedMemoryUsage(sharedMemory.stdout)
    };
  };
  const retainResourceSample = async (): Promise<void> => {
    const observations: Array<Promise<ResourceObservation | undefined>> = [];
    if (application?.pid) {
      const telemetry = applicationResourceCommand(process.platform, application.pid);
      observations.push(applicationLifecycle.observe(application,
        () => runJourneyProcess(telemetry.command, telemetry.args), telemetry.memoryUnit));
    }
    if (clubProxy) observations.push(containerObservation("proxy", clubProxy));
    if (postgres) observations.push(containerObservation("postgres", postgres));
    const browser = browserServers.values().next().value?.container;
    if (browser) observations.push(containerObservation("browser", browser, true));
    if (observations.length === 0) return;
    const observed = tickObservations(await Promise.all(observations));
    if (!observed) return;
    resourceTimeline.append(observed, new Date().toISOString());
    writeFileSync(resourceTimelinePath, `${JSON.stringify(resourceTimeline.evidence(), null, 2)}\n`, { mode: 0o600 });
  };
  const resourceSampling = new ResourceSampling(retainResourceSample, 1_000);
  let resourceSamplingStopped = false;
  const startResourceSampling = async () => {
    resourceSamplingStopped = false;
    await resourceSampling.start();
  };
  const captureResourceBoundary = async () => {
    await resourceSampling.captureBoundary();
  };
  const resumeResourceSampling = () => {
    resourceSampling.resume();
  };
  const stopResourceSampling = async () => {
    resourceSamplingStopped = true;
    await captureResourceBoundary();
  };
  const stopBrowser = async (browserName: string): Promise<void> => {
    const browser = browserServers.get(browserName);
    if (!browser) return;
    const id = browser.container.getId();
    try {
      if (process.env.COURTSIDE_WEBKIT_RELIABILITY === "true") {
        await captureResourceBoundary();
      }
      await completeCleanup([
        async () => {
          await browser.container.stop({ remove: false });
          browserLifecycle.finish(browserName,
            browserExitState(await dockerJson(["inspect", "--format", "{{json .State}}", id])), new Date().toISOString());
          retainBrowserLifecycle();
        },
        () => runJourneyProcess("docker", ["rm", "-f", id])
      ]);
    } finally {
      browserServers.delete(browserName);
      if (process.env.COURTSIDE_WEBKIT_RELIABILITY === "true" && !resourceSamplingStopped) {
        resumeResourceSampling();
      }
    }
  };
  let clubNetwork: StartedNetwork | undefined;
  let clubProxy: StartedTestContainer | undefined;
  let mailSink: StartedTestContainer | undefined;
  let payPalStub: StartedPayPalStub | undefined;
  let databaseLog: DatabaseLogRetention | undefined;
  let secondPeer: StartedTestContainer | undefined;
  let startingSecondPeer: Promise<StartedTestContainer> | undefined;
  const stopContainers = async () => {
    await completeCleanup([
      () => completeCleanup([...browserServers.keys()].map((browserName) => () => stopBrowser(browserName))),
      async () => {
        if (clubNetwork) await removeOwnedBrowserContainers(journeyId, clubNetwork.getId(), dockerText);
      },
      async () => { await secondPeer?.stop(); },
      async () => { await clubProxy?.stop(); },
      async () => { await mailSink?.stop(); },
      async () => { await payPalStub?.container.stop(); },
      async () => {
        await postgres?.stop();
        await databaseLog?.finished;
      },
      async () => { await clubNetwork?.stop(); }
    ]);
  };
  try {
    breachCheck = await startBreachCheckStub();
    if (retainReliabilityResources) {
      const dockerCapacity = await dockerJson(["info", "--format", "{{json .}}"]);
      const capacity = dockerCapacity as { NCPU: number; MemTotal: number; MemoryLimit: boolean; PidsLimit: boolean };
      resourceEnvironment.docker = { cpuCount: capacity.NCPU, memoryBytes: capacity.MemTotal,
        memoryLimit: capacity.MemoryLimit, pidsLimit: capacity.PidsLimit };
      retainResourceEnvironment();
    }
    const visualDate = journeyDate;
    postgres = await new GenericContainer(deployedPostgresImage())
      .withEnvironment({
        POSTGRES_DB: "courtside",
        POSTGRES_USER: "courtside",
        POSTGRES_PASSWORD: "courtside"
      })
      .withCommand(journeyDatabaseCommand())
      .withExposedPorts(5432)
      .start();
    mkdirSync(resolve("test-results", "browser-diagnostics"), { recursive: true });
    databaseLog = retainDatabaseLog(postgres, resolve("test-results", "browser-diagnostics", "postgres.log"));
    if (retainReliabilityResources) await startResourceSampling();
    const relayCertificate = selfSignedRelayCertificate();
    mailSink = await new GenericContainer(deployedMailSinkImage())
      .withEnvironment({
        MP_SMTP_TLS_CERT: "/etc/mailpit/cert.pem",
        MP_SMTP_TLS_KEY: "/etc/mailpit/key.pem",
        // A club's relay refuses an address that does not exist, and a journey cannot show what
        // becomes of a refused message against a sink that accepts every one of them.
        MP_SMTP_ALLOWED_RECIPIENTS: "@example\\.org$"
      })
      .withCopyContentToContainer([
        { content: relayCertificate.certificate, target: "/etc/mailpit/cert.pem" },
        { content: relayCertificate.key, target: "/etc/mailpit/key.pem" }
      ])
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp("/readyz", 8025))
      .start();
    const mailboxURL = `http://${mailSink.getHost()}:${mailSink.getMappedPort(8025)}`;
    clubNetwork = await new Network().start();
    payPalStub = await startPayPalStub(clubNetwork);
    const java = process.env.JAVA_HOME ? `${process.env.JAVA_HOME}/bin/java` : "java";
    requireBuiltAfterItsSources(resolve("dist"), resolve("src"), "npm run build");
    requireBuiltAfterItsSources(applicationJar(), resolve("../src/main"), "./mvnw package -DskipTests");
    staticDirectory = mkdtempSync(resolve(tmpdir(), "courtside-pwa-"));
    cpSync(resolve("dist"), staticDirectory, { recursive: true });
    interfaceDirectory = mkdtempSync(resolve(tmpdir(), "courtside-interfaces-"));
    const interfaceBuilds = new Map<string, Promise<InterfaceBuild>>();
    const resetStaticAssets = () => {
      rmSync(staticDirectory!, { recursive: true, force: true });
      cpSync(resolve("dist"), staticDirectory!, { recursive: true });
    };
    // Last, because a reserved port is only reserved until it is closed: anything started in
    // between can be handed the same number before Tomcat ever binds it.
    const port = await availableLoopbackPort();
    const baseURL = `http://127.0.0.1:${port}`;
    const diagnosticsDirectory = resolve("test-results", "browser-diagnostics");
    mkdirSync(diagnosticsDirectory, { recursive: true });
    const timing = applicationTimingRecording(diagnosticsDirectory);
    const applicationLogPath = resolve(diagnosticsDirectory, "application.log");
    const retainedApplicationLog = [applicationLogFile(applicationLogPath), applicationLogFile(applicationLogPath)];
    const applicationEnvironment = {
      ...process.env,
      ...timing.environment,
      SERVER_PORT: String(port),
      SPRING_DATASOURCE_URL: `jdbc:postgresql://${postgres.getHost()}:${postgres.getMappedPort(5432)}/courtside`,
      SPRING_DATASOURCE_USERNAME: "courtside",
      SPRING_DATASOURCE_PASSWORD: "courtside",
      SPRING_PROFILES_ACTIVE: "journey",
      COURTSIDE_SESSION_CLEANUP_CRON: JOURNEY_SESSION_CLEANUP_CRON,
      LOGGING_LEVEL_ORG_HIBERNATE_ORM_JDBC_ERROR: "ERROR",
      COURTSIDE_ENVIRONMENT: "DEVELOPMENT",
      COURTSIDE_ACCESS_CONTROL_CONNECTOR: "simulated",
      COURTSIDE_PUBLIC_URL: "https://courtside.test",
      COURTSIDE_CLOCK_FIXED_INSTANT: journeyInstant,
      COURTSIDE_COOKIE_SECURE: "false",
      COURTSIDE_PASSWORD_BREACH_ENDPOINT: breachCheck.endpoint,
      COURTSIDE_BOOTSTRAP_ADMIN_USERNAME: "bootstrap-admin",
      COURTSIDE_BOOTSTRAP_ADMIN_PASSWORD: "temporary-password",
      COURTSIDE_BOOTSTRAP_ADMIN_DISPLAY_NAME: "Bootstrap Administrator",
      COURTSIDE_MAIL_RELAY_HOST: mailSink.getHost(),
      COURTSIDE_MAIL_RELAY_PORT: String(mailSink.getMappedPort(1025)),
      COURTSIDE_MAIL_TRUST_RELAY_CERTIFICATE: "true",
      COURTSIDE_MAIL_FROM: "no-reply@example.org",
      COURTSIDE_MAIL_REPLY_TO: "board@example.org",
      COURTSIDE_PAYMENT_PAYPAL_SANDBOX_ENDPOINT: payPalStub.endpoint,
      SPRING_WEB_RESOURCES_STATIC_LOCATIONS: `file:${staticDirectory}/,classpath:/static/`
    };
    const startApplication = async () => {
      application = spawn(java, [...timing.javaArguments, "-jar", applicationJar()], {
        env: applicationEnvironment,
        stdio: ["ignore", "pipe", "pipe"]
      });
      for (const [index, stream] of [application.stdout, application.stderr].entries()) {
        stream?.on("data", (chunk: Buffer) => {
          applicationLog.append(chunk);
          retainedApplicationLog[index].append(chunk);
          if (process.env.COURTSIDE_VERBOSE_TEST_LOGS === "true") process.stdout.write(chunk);
        });
      }
      applicationLifecycle.running();
      await waitForApplication(application, baseURL);
    };
    const stopApplication = async () => {
      if (!application || application.exitCode !== null) return;
      const stopped = once(application, "exit");
      applicationLifecycle.stopping();
      application.kill();
      await stopped;
      for (const log of retainedApplicationLog) log.close();
    };
    const executeSql = async (sql: string) => {
      const result = await postgres!.exec([
        "psql", "-U", "courtside", "-d", "courtside", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql
      ]);
      if (result.exitCode !== 0) throw new Error(`Journey SQL failed: ${result.stderr}`);
      return result.stdout.trim();
    };
    const heldLocks = new Set<DatabaseLock>();
    const lockClients = new Set<ChildProcess>();
    const holdDatabaseLock = async (sql: string, signal?: AbortSignal): Promise<DatabaseLock> => {
      const client = spawn("docker", [
        "exec", "-i", postgres!.getId(), "psql", "-U", "courtside", "-d", "courtside",
        "-v", "ON_ERROR_STOP=1", "-At"
      ], { stdio: ["pipe", "pipe", "pipe"] });
      const clientFailure = retainProcessUntilClose(lockClients, client);
      let errors = "";
      client.stderr.on("data", (chunk: Buffer) => { errors += chunk.toString(); });
      const lockReady = waitForProcessMarker(client, "COURTSIDE_LOCK_READY", () => errors, signal);
      client.stdin.write(`BEGIN;\n${sql};\nSELECT 'COURTSIDE_LOCK_READY';\n`);
      await lockReady;
      let released = false;
      const lock: DatabaseLock = {
        waitForWaiters: async (count) => {
          let diagnostics = "";
          for (let attempt = 0; attempt < 100; attempt += 1) {
            diagnostics = await executeSql(`
              SELECT pid, wait_event_type, wait_event, state, query
              FROM pg_stat_activity
              WHERE datname = current_database() AND pid <> pg_backend_pid()
                AND wait_event_type = 'Lock'
              ORDER BY pid
            `);
            if (diagnostics.split("\n").filter(Boolean).length >= count) return diagnostics;
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          throw new Error(`Expected ${count} database lock waiters, observed:\n${diagnostics}`);
        },
        release: async () => {
          if (released) return;
          released = true;
          try {
            if (client.exitCode === null && client.signalCode === null && !clientFailure()) {
              client.stdin.end("COMMIT;\n\\q\n");
            }
            const [code, signal] = await waitForProcessExit(client, clientFailure);
            if (code !== 0) {
              throw new Error(`Database lock client failed with code ${code ?? "none"}`
                + ` and signal ${signal ?? "none"}: ${errors}`);
            }
          } finally {
            heldLocks.delete(lock);
          }
        }
      };
      heldLocks.add(lock);
      return lock;
    };
    await startApplication();
    // Journey 1 installs a club: what it must find is the state the migrations ship and nothing a
    // seed added, so the empty snapshot is taken before the seeding rather than derived from it.
    await snapshotJourneyData(postgres, JOURNEY_EMPTY);
    await seedJourneyData(postgres, visualDate);
    const tables = await snapshotJourneyData(postgres, JOURNEY_SEEDED);
    const shippedLanguage = await executeSql("SELECT default_locale FROM club_config");
    const seededPerLanguage = new Map([[shippedLanguage, JOURNEY_SEEDED]]);
    // Writing the locale straight into the database reaches no listener, so the naming a club's
    // language drives runs at startup - and taking each world once here beats once per capture.
    for (const language of publishedLanguages().filter((named) => named !== shippedLanguage)) {
      await executeSql(`UPDATE club_config SET default_locale = '${language}'`);
      await stopApplication();
      await startApplication();
      const schema = `${JOURNEY_SEEDED}_${language}`;
      await snapshotJourneyData(postgres, schema);
      seededPerLanguage.set(language, schema);
    }
    clubProxy = await new GenericContainer(deployedProxyImage())
      .withNetwork(clubNetwork)
      .withNetworkAliases(CLUB_HOST, ATTACKER_HOST, PROXY_BOUNDARY_HOST)
      .withCopyContentToContainer([
        { content: clubProxyConfiguration(port), target: "/etc/caddy/Caddyfile" }
      ])
      // Reaching the host the way deploy/Caddyfile.dev does. The Testcontainers host tunnel runs
      // inside this process, and its socket errors are uncaught when the application restarts.
      .withExtraHosts([{ host: "host.docker.internal", ipAddress: "host-gateway" }])
      .withWaitStrategy(Wait.forLogMessage(/serving initial configuration/))
      .start();
    const rootCertificate = await readProxyCertificates(clubProxy, CADDY_LOCAL_AUTHORITY);
    const browserCache = ensureBrowsers(resolve("node_modules"), { image: pinnedBrowserImage() });
    browserLifecycle.installed(installedBrowsers(browserCache));
    const servedKeys = publicKeyFingerprints(
      rootCertificate + await readProxyCertificates(clubProxy, CADDY_ISSUED_CERTIFICATES));
    // The peer needs a TLS client rather than a browser, and the pinned browser image is the only
    // image this harness already vouches for.
    const startSecondPeer = (): Promise<StartedTestContainer> => {
      startingSecondPeer ??= new GenericContainer(pinnedBrowserImage())
        .withNetwork(clubNetwork!)
        .withCopyContentToContainer([
          { content: rootCertificate, target: "/etc/courtside/club-authority.pem" }
        ])
        .withEnvironment({ NODE_EXTRA_CA_CERTS: "/etc/courtside/club-authority.pem" })
        .withCommand(["node", "-e",
          "console.log('second peer ready'); setInterval(() => {}, 1 << 30);"])
        .withWaitStrategy(Wait.forLogMessage(/second peer ready/))
        .start()
        .then((container) => {
          secondPeer = container;
          return container;
        });
      return startingSecondPeer;
    };
    const startPinnedBrowser = async (browserName: string, locale?: string): Promise<string> => {
      const running = browserServers.get(browserName);
      if (running) {
        // A project owns its browser for as long as it runs, so a second language means the first
        // container was not released and a capture would be taken in the wrong one.
        if (running.locale !== locale) {
          throw new Error(`A ${browserName} browser is already running for ${running.locale ?? "no locale"}`);
        }
        return running.endpoint;
      }
      const language = browserLanguage(browserName, locale);
      // Docker publishes the mapped port on every interface and the server has no authentication,
      // so the unguessable endpoint path is what keeps a reachable port from being a browser.
      const wsPath = `/${randomUUID()}`;
      const startupId = randomUUID();
      const options = {
        port: 3000, host: "0.0.0.0", wsPath,
        args: browserName === "chromium"
          ? [`--ignore-certificate-errors-spki-list=${servedKeys.join(",")}`] : [],
        ...language.launchOptions
      };
      const startupDiagnostics = async (containerId: string, failureClass: BrowserStartupFailureClass) => {
        let networkAttachments: string[] | undefined;
        let networkAttachmentInspectionFailed = false;
        try {
          const networks = await dockerJson(["inspect", "--format", "{{json .NetworkSettings.Networks}}", containerId]) as
            Record<string, { NetworkID?: unknown }>;
          networkAttachments = Object.values(networks)
            .map(({ NetworkID }) => NetworkID).filter((value): value is string => typeof value === "string");
        } catch {
          networkAttachments = undefined;
          networkAttachmentInspectionFailed = true;
        }
        retainBrowserDiagnostics(await collectBrowserDiagnostics(containerId, browserName,
          "browser-startup-failure", undefined, 5_000, {
            relatedContainers: { proxy: clubProxy!.getId(), postgres: postgres!.getId() },
            applicationLog: () => applicationLog.text(),
            applicationState: {
              pid: application?.pid,
              exitCode: application?.exitCode ?? null,
              signalCode: application?.signalCode ?? null,
              killed: application?.killed ?? false
            },
            startupFailureClass: failureClass,
            networkAttachments,
            networkAttachmentInspectionFailed
          }));
      };
      const container = await startOwnedBrowserContainer(
        async (created) => new ObservableGenericContainer(pinnedBrowserImage(), created)
          .withLabels(browserContainerLabels(journeyId, startupId))
          .withNetwork(clubNetwork!)
          // The image's own browsers are hidden: the npm release decides which ones run.
          .withBindMounts([{ source: browserCache, target: "/ms-playwright", mode: "ro" }])
          .withCopyDirectoriesToContainer([
            { source: resolve("node_modules/playwright"), target: "/opt/courtside/node_modules/playwright" },
            { source: resolve("node_modules/playwright-core"), target: "/opt/courtside/node_modules/playwright-core" }
          ])
          .withEnvironment(language.environment)
          // The image ships libhyphen without dictionaries, so WebKit could not hyphenate German.
          .withCopyFilesToContainer([
            { source: resolve("e2e/hyphenation/hyph_de_DE.dic"), target: "/usr/share/hyphen/hyph_de_DE.dic" }
          ])
          .withCopyContentToContainer([
            { content: rootCertificate, target: "/usr/local/share/ca-certificates/courtside-club.crt" },
            { content: JSON.stringify(options), target: "/tmp/launch-options.json" }
          ])
          // Baking the arguments into the server keeps the mode out of the picture under which a
          // connecting client may set launch options, an executable path among them.
          .withCommand(["bash", "-c", "update-ca-certificates >/dev/null"
            + ` && node /opt/courtside/node_modules/playwright/cli.js launch-server --browser ${browserName}`
            + " --config /tmp/launch-options.json"])
          .withExposedPorts(3000)
          .withWaitStrategy(Wait.forLogMessage(/ws:\/\//))
          .start(),
        () => ownedBrowserContainerIds(journeyId, undefined, dockerText, startupId),
        startupDiagnostics,
        (containerId) => runJourneyProcess("docker", ["rm", "-f", containerId])
      );
      const endpoint = `ws://${container.getHost()}:${container.getMappedPort(3000)}${wsPath}`;
      browserServers.set(browserName, { container, endpoint, locale });
      browserLifecycle.start(browserName, container.getId(), new Date().toISOString());
      retainBrowserLifecycle();
      if (retainReliabilityResources) {
        await captureResourceBoundary();
        resumeResourceSampling();
      }
      return endpoint;
    };
    const releasePinnedBrowser = async (browserName: string): Promise<void> => {
      await stopBrowser(browserName);
    };
    return {
      baseURL: `https://${CLUB_HOST}`,
      plainBaseURL: `http://${CLUB_HOST}:${CLUB_PLAIN_PORT}`,
      mailboxURL,
      visualDate,
      pinnedBrowser: startPinnedBrowser,
      releasePinnedBrowser,
      browserDiagnostics: async (browserName, reason, failedTest) => {
        const browser = browserServers.get(browserName);
        if (!browser) throw new Error(`No pinned ${browserName} browser exists`);
        const diagnostics = await collectBrowserDiagnostics(browser.container.getId(), browserName, reason, undefined, 5_000, {
          relatedContainers: {
            proxy: clubProxy!.getId(),
            postgres: postgres!.getId()
          },
          failedTest,
          applicationLog: () => applicationLog.text(),
          applicationState: {
            pid: application?.pid,
            exitCode: application?.exitCode ?? null,
            signalCode: application?.signalCode ?? null,
            killed: application?.killed ?? false
          }
        });
        retainBrowserDiagnostics(diagnostics);
        return diagnostics;
      },
      recordBrowserTest: async (browserName, projectName, testPosition, phase) => {
        const browser = browserServers.get(browserName);
        if (!browser) throw new Error(`No pinned ${browserName} browser exists`);
        const usage = await dockerJson(["stats", "--no-stream", "--format", "{{json .}}", browser.container.getId()]);
        browserLifecycle.sample(browserName, projectName, testPosition, phase, browserResourceUsage(usage), new Date().toISOString());
        retainBrowserLifecycle();
      },
      peerLoginSubjects: async (browserName) => {
        const browser = browserServers.get(browserName);
        if (!browser) throw new Error(`No pinned ${browserName} browser exists`);
        const network = clubNetwork!.getName();
        return {
          browser: loginSubject(browser.container.getIpAddress(network)),
          secondPeer: loginSubject((await startSecondPeer()).getIpAddress(network))
        };
      },
      failedLoginFromSecondPeer: async (forwardedFor) => {
        const peer = await startSecondPeer();
        const attempt = await peer.exec(["node", "-e", SECOND_PEER_LOGIN, forwardedFor]);
        if (attempt.exitCode !== 0) {
          throw new Error(`The second peer could not complete a login: ${attempt.stderr.trim()}`);
        }
        return JSON.parse(attempt.stdout) as PeerLoginAttempt;
      },
      executeSql,
      holdDatabaseLock,
      publishServiceWorkerUpdate: () => {
        appendFileSync(resolve(staticDirectory!, "sw.js"), `\nself.addEventListener("message",event=>{if(event.data==="COURTSIDE_TEST_VERSION")event.source.postMessage({courtsideVersion:2})});\n`);
        return Promise.resolve();
      },
      serveInterfaceBuild: async (variant, version) => {
        const key = `${variant}:${version ?? ""}`;
        const pending = interfaceBuilds.get(key)
          ?? buildInterface(variant, version, resolve(interfaceDirectory!, String(interfaceBuilds.size)));
        interfaceBuilds.set(key, pending);
        const build = await pending;
        rmSync(staticDirectory!, { recursive: true, force: true });
        cpSync(build.directory, staticDirectory!, { recursive: true });
        return { index: build.index, adminRoutes: build.adminRoutes, adminPage: build.adminPage };
      },
      reset: async (start, language) => {
        await Promise.all([...heldLocks].map((lock) => lock.release()));
        resetStaticAssets();
        await emptyMailbox(mailboxURL);
        await resetJourneyData(postgres!, tables,
          journeyWorldIn(start ?? "seeded", seededPerLanguage, language, shippedLanguage));
      },
      restart: async () => {
        // The same port again, not a new one: the club proxy is already configured against it.
        await stopApplication();
        await startApplication();
      },
      stop: async () => {
        await Promise.all([...heldLocks].map((lock) => lock.release()));
        await Promise.all([...lockClients].map(async (client) => {
          if (client.exitCode !== null || client.signalCode !== null) return;
          const stopped = once(client, "exit");
          if (!client.kill()) throw new Error("Database lock client could not be stopped");
          await stopped;
        }));
        await completeCleanup([
          () => {
            if (applicationLog.text().includes("Swept previews past their retention")) {
              return Promise.reject(new Error("Scheduled preview expiry ran in the shared journey world"));
            }
            return Promise.resolve();
          },
          () => process.env.COURTSIDE_WEBKIT_RELIABILITY === "true" ? stopResourceSampling() : Promise.resolve(),
          stopApplication,
          stopContainers,
          () => breachCheck?.close() ?? Promise.resolve(),
          () => {
            rmSync(staticDirectory!, { recursive: true, force: true });
            rmSync(interfaceDirectory!, { recursive: true, force: true });
            return Promise.resolve();
          }
        ]);
      }
    };
  } catch (error) {
    await resourceSampling.pause();
    application?.kill();
    try {
      await completeCleanup([stopContainers, () => breachCheck?.close() ?? Promise.resolve()]);
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], "Journey startup and cleanup failed", { cause: cleanupError });
    } finally {
      if (staticDirectory) rmSync(staticDirectory, { recursive: true, force: true });
      if (interfaceDirectory) rmSync(interfaceDirectory, { recursive: true, force: true });
    }
    throw error;
  }
}

export default async function globalSetup(config: FullConfig): Promise<() => Promise<void>> {
  if (config.workers !== 1) throw new Error("The shared journey world requires exactly one Playwright worker");
  rmSync(resolve("test-results", "visual-journeys"), { recursive: true, force: true });
  const service = await startJourneyService();
  try {
    const control = await startJourneyControl(service);
    process.env.COURTSIDE_JOURNEY_CONTROL = JSON.stringify(control.reference);
    return async () => {
      try {
        await control.close();
      } finally {
        await service.stop();
      }
    };
  } catch (error) {
    await service.stop();
    throw error;
  }
}
