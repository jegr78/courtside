# Quality strategy

Courtside qualifies changes by the product risk they control, not by test count or a global coverage percentage. This document is the maintained quality contract. Feature changes update the affected risks, evidence and residual-risk decision here; implementation details remain in tests, workflows and operational runbooks.

## Priorities and decisions

| Severity | Meaning | Release decision |
|---|---|---|
| P0 | Security breach, privilege escalation, double court occupancy, data loss, unrecoverable release or an unavailable critical journey | Stop merge and release. No exception. |
| P1 | A principal journey is wrong or unavailable, or a durable invariant can be violated without a practical recovery | Stop release. A merge exception requires a documented, time-bounded containment plan. |
| P2 | Material degradation with a safe workaround and no durable integrity or confidentiality loss | May ship only with an owner, rationale and workaround. |
| P3 | Limited defect with low user impact and no effect on a protected invariant | May ship as tracked follow-up work. |

Likelihood never lowers security breaches, privilege escalation, double occupancy, data loss or unrecoverable releases below P0. An exception records the affected risk IDs, owner, compensating controls and evidence. In the current single-maintainer project, one maintainer may approve an exception; the absence of independent review is recorded.

No row carries a review date. A periodic re-reading of the register is the work of whoever operates
an instance, and this repository ships an image rather than running one. A risk row changes when the
code it describes changes, and a vulnerability is reported through private vulnerability reporting
rather than waiting for a calendar to raise it.

## Test levels

| Level | Proves | Does not prove |
|---|---|---|
| Unit | A pure decision, value invariant or error mapping behaves across focused boundaries. | Spring wiring, PostgreSQL behaviour, HTTP serialization or a user journey. |
| PostgreSQL integration | Services, repositories, migrations, constraints, locks and transactions behave on PostgreSQL 19. | Browser behaviour, proxy boundaries or the published container. |
| Module and service integration | Spring wiring and declared Modulith boundaries preserve allowed collaboration. | The public wire contract or complete deployment topology. |
| OpenAPI contract | Implemented routes, generated models, enums and RFC 9457 shapes agree with the authored API document. | Authorization correctness for every identity or client usability. |
| React component | Rendering, state transitions, accessibility semantics and API error handling work with controlled inputs. | Real browser engines, service workers, PostgreSQL or network races. |
| End to end | A packaged application, browser and PostgreSQL complete a representative journey across real HTTP boundaries. | Every browser, production proxy configuration, upgrade or recovery path. |
| Deployment smoke | A built image starts in the reference topology and its TLS, session, persistence and isolation boundaries work. | Historical-schema upgrades, restored backups or sustained capacity. |
| Release qualification | The exact candidate artifact satisfies required functional, upgrade, restore, security and operational evidence. | The absence of unknown defects or vulnerabilities in a club-specific installation. |

The remote npm advisory audit runs every Tuesday, on manual request and during a release. Pull requests use Dependency Review for changed dependencies instead of waiting for that remote service. A release records an npm-reported network failure or HTTP 502, 503 or 504 response as `skipped` and continues; an audit that completed with High or Critical findings still blocks publication, unless the newest published release ships the same finding, as `docs/security-scanning.md` describes. A locally expired process budget remains a failure because it carries no evidence about the service.

Tests are placed at the lowest level that can prove the risk. Database guarantees are never replaced by mocks, and a higher-level journey complements rather than duplicates focused lower-level evidence.

## Gates and budgets

| Gate | Budget | Required evidence |
|---|---:|---|
| Local unit and contract feedback | under 2 minutes | Focused tests for the changed decision and its negative boundary. |
| Required pull-request checks | under 15 minutes | Green required checks plus the pull-request risk and evidence declaration. |
| Nightly qualification | under 90 minutes | Periodic browser, order, concurrency, security and bounded performance evidence assigned by risk. |
| Release qualification | under 45 minutes | Candidate-image, upgrade, restore and release-risk evidence; long soak runs are recorded separately. |

A timeout or unavailable required tool makes a gate incomplete, not successful. Budgets are reviewed when their representative workload changes; tests are not silently removed to meet a budget.

A workflow job's `timeout-minutes` is set from measurement: at least twice the longest recent successful run, rounded up to five minutes.
The accessibility browser projects bound each test by the same rule, at five minutes, so a hang
fails its own test with a trace and the pending step instead of consuming the job. Their slowest
test, the WebKit sweep of every board page on a desk, took at most 84 seconds in fourteen hosted
runs on 13 October 2026. Every other browser project leaves its deadline to the job.


## Evidence rules

- Evidence names the commit or immutable image digest, environment, dataset and tool version needed to interpret it.
- A failure retains privacy-safe diagnostics. Credentials, names, email addresses and request secrets are never evidence.
- A database-reachable error assertion identifies the intended problem type, detail or violation, not only its status.
- A changed feature updates every affected risk ID or states why no maintained risk changes.
- A risk accepted without automation appears in the gap register with an owner and a decision.

### Test-effectiveness evidence

Every Maven verification produces JaCoCo line and branch reports for hand-written backend code and V8 coverage reports for frontend source. Generated OpenAPI models, generated TypeScript declarations, test support and framework output are excluded because their execution does not demonstrate a Courtside decision. The 2026-09-05 baseline on commit `263d9ff3275dc072669c9978f7a62ede35ae8b59` measured 96.18% line and 83.52% branch coverage with JaCoCo 0.8.15, and 89.79% statement, 85.94% branch, 86.79% function and 92.03% line coverage with Vitest 4.1.11. It ran on Darwin arm64 with Temurin 25.0.2 and Node.js 26.8.1. Verification holds the floors at 96% and 83% for JaCoCo, and 89%, 85%, 86% and 92% for the corresponding Vitest counters. These floors prevent an unnoticed decline; additional assertions remain justified by a risk boundary rather than by chasing a percentage.

In the build workflow the backend tests run on three runners. `tools/backend-test-shards.mjs` gives each a contiguous block of the test classes, balanced by the seconds each class took in a measured build, kept in `ci/backend-test-durations.json`; a class without a measurement counts its source length at the measured classes' rate. When the shard durations of a build drift apart by more than a few minutes, download the `backend-test-evidence-*` artifacts of at least two builds with different cuts and rewrite the file with `node tools/backend-test-durations.mjs <report directories> > ci/backend-test-durations.json`; it keeps each class's shortest time, because a context start lands on whichever class of a shard first needs that context. A test holds the checked-in measurements to an even share within a tenth. A following job merges every runner's JaCoCo data against one runner's compiled classes and applies the same floors, so a split run is held to the coverage of a single one.

Pull requests receive a changed-line summary from `tools/coverage-diff.mjs`. `quality/critical-coverage.json` identifies decisions for rules, booking authorization and idempotency, series and time semantics, identity security, browser session state and booking interactions. An uncovered changed line in those paths requires review of the missing positive or negative boundary; it does not fail solely because it is uncovered. The full reports remain build artifacts for inspecting branch detail.

The monthly and manually runnable mutation workflow targets only rule evaluation, time and opening-window value types, and series scheduling. PIT 1.25.9 on the same commit, host and JDK killed 80 of 106 generated mutations, a 75% mutation score with 23 mutations outside test coverage. The workflow enforces a 74% floor. A surviving mutant is classified as an equivalent implementation, an unprotected material decision or an accepted low-value branch before package-specific targets are introduced. Spring wiring, controllers and generated transport code are outside this mutation scope.

Property tests use fixed, printed QuickTheories seeds and automatic shrinking so a failure includes a repeatable minimized counterexample. Current properties explore interval adjacency and overlap, opening-window boundaries, calendar boundaries, leap years, both DST directions and non-hour zone changes while preserving club wall time. Cursor and database idempotency retain deterministic PostgreSQL integration evidence because their invariant lives in ordering and transactions rather than a pure function. Roster parsing and full-sync properties are required now that the importer is browser-driven: generated rosters are rendered as CSV and read back across every supported separator and both a Unicode and an 8-bit encoding, and a generated file resolved against a generated roster must place each member number in exactly one change.

### Pull-request checklist

The repository pull-request template requires affected risk IDs, positive and negative evidence, residual risk and any contract change. The required build result is linked from the pull request rather than copied into this document.

Local development uses targeted tests and runtime checks for the changed behavior and its failure
paths. Pull requests record those commands and results against the committed head. Agents do not run
a complete local verification or repeat the CI profile plan before pushing. Full integration,
browser, deployment and security verification belongs to CI.

The pull-request workflow uses a conservative test-profile plan to select its required jobs. A push
to `main` plans the same way, from the diff to the previous `main` head, and still skips the release
gates and the shifted clock; the scheduled and dispatched builds always run everything. A pull
request has already proved its change against its base, so a merge spends runners only on what the
merged diff touches, and they stay free for the next pull request. One
closed contract defines each profile's CI jobs and local tasks. CI reads it from the pull request's
base commit and the local runner from its merge base with `origin/main`, so a branch cannot classify
itself with rules it brings, and every file that decides a selection is itself classified `full`.
Modified, explicitly classified paths may select `docs`, `backend`, `frontend`, `tooling`,
`security-tooling`, or an additive combination. Backend changes run backend, tooling and security verification; frontend changes run frontend,
tooling and security verification. Frontend compilation, lint, unit tests and coverage finish before
the browser jobs consume the same packaged candidate. Blocking visual and guide snapshots run beside
four functional shards that cover Chromium, WebKit and the journey catalogue, and each phone layout runs in two shards of its own; the phone layout file runs in parallel mode so Playwright splits it by test rather than handing it whole to one shard. The Chromium and the WebKit accessibility projects each run in two shards of their own. On both phone projects, every page the router declares must render its text
at 10 px or more and keep each control inside the viewport's width. A full selection also starts a fresh Compose project from an image built for
that commit and proves its application, database and log-collector wait contract.
Backend, frontend and full selections can change the image, so they also build and qualify an image
for the merge commit and run the release gates on it: the controlled Stalwart journey, the active
security assessment, backup and restore, the database upgrade from a retained nightly and the
archive reproducibility check. Tooling and full selections run the tool suite a second time under a
clock shifted by 400 days.
Documentation changes run the bounded documentation job and the tooling job. The tooling job travels
with all three because the policies under `tools/` read `src/`, `frontend/` and `docs/`, and a rule
this repository enforces with a test has to run for the change that could break it. The
documentation check itself validates Markdown, internal references and maintained quality contracts;
the tool tests beside it install the locked Node toolchain through Maven, so a documentation-only
check no longer avoids Maven, and it still starts no Java integration test, Vitest or Playwright. Build, workflow, security, deployment, migration, OpenAPI, and
shared test-infrastructure changes select `full`. Added files follow the same closed path rules as
modified files. Playwright specifications and their reviewed visual baselines select `frontend`;
E2E process, container, network and journey orchestration remains `full`. Unknown paths and every
deleted, renamed, copied, type-changed, conflicted or otherwise ambiguous change select `full`. The `ci:full` label can only escalate a
plan. Classifier failures also select `full` and cannot make the required aggregate check pass by
skipping a quality job. The selector executes the classifier from the immutable pull-request base
commit, so a classifier or rule change cannot reduce the verification required for itself.

The reference deployment guide is documentation even though it lives below `deploy/`. A modified
`deploy/README.md` selects `docs`; deleting or renaming it remains a structural change and selects
`full`. Executable deployment files and environment examples stay in the full profile.

`CLAUDE.md` and its `AGENTS.md` indirection are documentation inputs. Modifying either selects the
bounded documentation profile, which checks every tracked Markdown file and the maintained quality
contracts. Deleting, renaming or otherwise changing their structure still selects `full`.

The tooling profile installs the locked Node dependencies and runs every repository tool, policy
and contract test without Java integration tests, Vitest or Playwright. Selecting it also
requires the security job in CI; hosted CodeQL has no local equivalent. The tooling job itself also
runs for the documentation, backend and frontend profiles, and a documentation-only change is the
one selection that runs it without the security job beside it. A closed manifest assigns every tracked
file below `tools/` explicitly. Reviewed test files select `tooling`, while build, profile,
security, release, restore, upgrade and other execution-critical runners remain `full`. An
unlisted new tool, duplicate assignment or stale manifest entry fails closed. The classifier reads
both committed versions of the manifest when a pull request only adds entries for newly added tool
tests. If the old inventory remains unchanged and the head inventory is complete, those tests
select their declared profiles. Adding a runner or helper, removing an entry, changing an existing
assignment, registering a file that was not added in the same change, or adding an invalid inventory
still selects `full`.

A release pull request runs the documentation profile, so only `docs` and `tooling`, which carries
the changelog and version guards. The classifier grants that only to a pull request whose every
change modifies the release manifest, `CHANGELOG.md` or a file `release-please-config.json` writes
the version into, and only when each of those files equals its base once the manifest's old version
is replaced by the new one. Both versions must be release versions, and each file must hold the old
version exactly as often as the configuration names version fields in it, so a dependency that
happens to share the version cannot ride along. Any other change or byte keeps the plan `full`. The push build of the merged
release commit applies the same rule only when a green scheduled or dispatched build, which is
always full, verified its parent on `main`. The candidate then takes that build as the release
commit's test evidence. Without one the push build plans full, as it did before.

The `security-tooling` profile covers the tools that start, observe and clean up the disposable
security environment. Nothing else in a full run executes them: Maven, the browser journeys and the
other release gates never load them, so the full run adds cost but no evidence for such a change.
The profile runs the tool suite, packages the application from the change, qualifies an image of
that package with the UAT gate and runs the active security gate on it. The qualification stays,
because the assessment accepts only an image whose digest that gate qualified. In CI it selects the tooling, security, release-gate and shifted-clock jobs. The
scanner normalizers, the assessment gate, the supply-chain and finding tools and every tool a
workflow calls stay `full`, as does the mail relay helper the restore and performance runs share.
Three local first attempts of the declared tooling tasks completed in 14, 11 and 11 seconds, for an
11-second median. Each attempt reinstalled the locked dependencies and passed the complete tool suite.

A second closed manifest assigns every tracked `.github/` file. Markdown issue and pull-request
templates select `docs`, and the documentation job runs their validators itself: `docs-check.mjs`
names the test files it executes, and the template tests are among them. Dependabot metadata and the
PR-title workflow select `tooling` because closed structural tests validate their supported fields,
permissions and pinned action. Build, release, security, nightly and every other central workflow
remain `full`. Every reduced entry names a validator that a job of its own profiles actually
executes, derived from what those jobs run rather than from which profile happens to own the test
file. Unknown files, missing validators, a validator no selected job runs, and stale or
duplicate manifest entries fail closed.

CI downloads the matching official actionlint archive and
verifies its GitHub attestation before running the same workflow check. ShellCheck remains a
separate repository concern, so this invocation checks GitHub workflow structure, expressions, job
dependencies and permissions without making a platform's optional ShellCheck installation part of
the result. The one ignored diagnostic names a permission that GitHub documents but the pinned
actionlint release does not yet know; `ci/actionlint.json` keeps that exception next to the version
that requires it.

The selection has no separate admission step. What keeps it honest is that both inventories are
closed and everything unrecognised fails closed: an unclassified path, a structural change such as a
rename or a deletion, a manifest entry whose file no longer exists and a classifier that throws all
select `full`. The repository variable `COURTSIDE_TEST_PROFILES` forces the complete job set for every
pull request and push to `main` unless it is empty or reads `admitted`, so a typo escalates rather than silently
reducing, and the run summary says when it did. That is the immediate rollback. The retained local
profile runner is diagnostic tooling, not an agent finalisation requirement. Local pre-push evidence
comes from the focused checks for the change; CI enforces the selected complete job set.


A release relies on the nightly for one thing: the active assessment its security record binds,
taken from the newest first-attempt nightly whose retained verification record says the build, the
nightly image and the release gates all succeeded on an ancestor of the release commit. Open nightly
failure issues do not hold a release; they are work on the board. The nightly build also answers to
`workflow_dispatch`, so its checks and their verification record can be summoned rather than waited
for. A summoned run cannot create or reopen a nightly issue.

Every workflow that runs on a schedule feeds that tracker, not the nightly build alone. The tracker
names them, but the set is not maintained by hand: a test reads every workflow file, collects the
ones that carry a schedule and requires the tracker to name exactly those, so a new periodic gate
cannot join the repository without joining the tracking. An issue is an incident record, not a
reliability counter. It closes when somebody records its cause, its answer and evidence for the
affected check. A repository change carries its targeted test or runtime proof; a GitHub permission
or hosted-runner correction needs a real run of that check; an external outage may close on evidence
that establishes the external cause. A later, unrelated failure elsewhere in the workflow neither
invalidates that proof nor keeps the incident open. The tracker reopens the issue if the same class
returns, so nothing rests on a count of quiet nights. A recorded failure carries the tracker's own
label rather than the one product defects use, and it is assigned to the repository owner where that
owner is a user account, so a red gate reaches somebody instead of waiting in a list to be found. An
organisation cannot be an assignee, so an instance owned by one is told by the label alone. Where
the failing workflow is the one behind the required check, the issue says so, because every open
pull request inherits that failure until it is fixed. Each failed job owns at most one issue. Its
first failed or timed-out step is the primary class, and later failures remain context on the same
occurrence. A cancelled job is one job-level occurrence rather than one issue per cancelled or
cleanup step.

A scheduled regression is not the first execution of a changed periodic-only runtime path. Every
scheduled workflow remains manually dispatchable. Before such a change merges, its direct local
entry point and a hosted branch dispatch both exercise the changed path; the pull request records
the command and run. The local execution proves the repository-controlled behavior, while the
hosted execution covers runner permissions, filesystem semantics and services that a developer
machine cannot faithfully stand in for. The later schedule then detects regressions instead of
discovering whether the change ever worked in its target environment.

### Release checklist

- [ ] Identify the candidate commit and immutable image digest.
- [ ] Confirm every required risk has current evidence at its assigned frequency.
- [ ] Confirm the exact candidate image passed deployment qualification.
- [ ] Confirm every supported database upgrade path and backup restore passed.
- [ ] Confirm security scans completed and no unaccepted P0 or P1 finding remains.
- [ ] Review open P2/P3 exceptions and automation gaps for ownership and a current decision.
- [ ] Record browser, accessibility, PWA and performance evidence required for this release.
- [ ] Link the resulting workflow runs and protected artifacts from the release record.

## Risk matrices

[`quality/risk-register.json`](../quality/risk-register.json) is the source for these generated tables.
Its closed schema owns each risk's review schedule and evidence metadata. Run
`node tools/risk-register.mjs --check` to reject drift; `--write` replaces only the marker-bounded tables.
Each row is about a material invariant rather than an individual test. Frequency values are `PR`,
`nightly`, `release` or `periodic`. Ownership names a maintained area, not a person.

<!-- risk-register:identity-and-security:start -->
### Identity and security

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| ID-1 | P0 | Medium | Anonymous and lower-privileged callers cannot reach another role's operation or data. | Each role performs its permitted operations on owned data. | Anonymous, lower-privileged, non-owner and stale-session access is rejected. | PostgreSQL integration, OpenAPI contract, E2E | PR, release | Testcontainers, packaged app | Two accounts per relevant role and ownership class | Required build and role-journey reports | Identity | Full browser role matrix is tracked by #218. |
| ID-2 | P0 | High | Login, initial-password, CSRF, session and rate-limit controls fail closed without exposing credentials or account existence. | Valid login, password transition, CSRF token and session lifecycle succeed. | Incorrect credentials, encoded paths, missing CSRF, concurrency, restart and logout cannot bypass controls. | Unit, PostgreSQL integration, E2E, deployment smoke | PR, nightly, release | Testcontainers, reference proxy | Bootstrap admin and synthetic accounts | Required build, session journey and deployment report | Identity | Adversarial timing analysis remains assigned to #218. |
| ID-3 | P0 | Low | Secrets and personal data do not enter public responses, logs, unrelated caches or retained artifacts. | Approved public and role-scoped data, including the bounded offline cache of a member's own bookings, remains available to its intended caller. | Success, error and diagnostic paths expose no credentials, unrelated personal data or retained secrets. | Unit, contract, static analysis, E2E, deployment and image smoke | PR, release | Packaged app and proxy | Approved placeholder identities only | Wire assertions, CodeQL, Trivy and redacted artifacts | Security and operations | Automated scanning cannot prove the absence of unknown vulnerabilities. |
<!-- risk-register:identity-and-security:end -->

<!-- risk-register:booking:start -->
### Booking

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| BK-1 | P0 | Medium | No two active allocations occupy the same court and time range. | Single and series allocations accept free and exactly adjacent ranges. | Overlapping ranges, retries and concurrent commits cannot create double occupancy. | PostgreSQL integration, E2E | PR, nightly | PostgreSQL 19, packaged app | Fixed courts, slots and competing accounts | Constraint and coordinated-race results | Booking | Browser-visible concurrent races remain assigned to #218. |
| BK-2 | P1 | Medium | Creation, move, cancellation and series previews apply the intended rules, authorization and calendar semantics. | Authorized changes succeed across DST directions and month or year boundaries. | Partial conflicts, inactive cards or courts, rule violations and non-owner actions are rejected completely. | Unit, PostgreSQL integration, contract, E2E | PR, release | Club time zone with PostgreSQL | Deterministic bookings and rule sets | Required build and journey traces | Booking and rules | Series preview limitations remain explicitly tracked in existing issues. |
| BK-3 | P0 | Low | Retry and failure paths create one logical operation or no partial state. | An identical idempotent retry returns the one completed operation. | Mismatched keys, timeouts, constraint failures and concurrent delivery leave no duplicate or partial state. | PostgreSQL integration, E2E | PR, nightly | PostgreSQL 19 | Stable request and operation IDs | Row-state and typed-error assertions | Booking | Cross-browser ambiguous-timeout evidence remains assigned to #218. |
| BK-4 | P1 | Medium | A member finds every booking that records them as a co-player without having made it, and can take themselves out of it, and neither operation resolves another person's name. | Listing and withdrawing work across pages, for a booking that has already happened as much as for one ahead. | Own bookings, a booking they are not recorded in and a repeated withdrawal are refused identically, and no response carries a name. | Unit, PostgreSQL integration, contract, React, E2E | PR | PostgreSQL 19, packaged app | Two members and a booking naming one of them | Row state, typed-error and wire assertions | Booking and identity | Removing oneself from a managed card's roster reaches the managing role through the appointment detail, not through a notification. |
<!-- risk-register:booking:end -->

<!-- risk-register:membership-and-synchronization:start -->
### Membership and synchronization

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| MB-1 | P0 | Medium | Person, account, role and membership changes cannot cross authorization or leak another person's data. | Authorized create, update, deactivate and membership transitions persist for the intended person. | Duplicate identities and every unauthorized role or cross-person operation are rejected without disclosure. | PostgreSQL integration, contract, React, E2E | PR, release | PostgreSQL 19, packaged app | Approved placeholder roster | Required build and administration journey | Membership and identity | A membership type does not yet gate account creation or booking; that is tracked by #354. |
| MB-2 | P0 | Medium | A full synchronization creates new records, updates matched records and handles absent records without partial state or account takeover. | First and repeated imports create, match, update and deactivate by stable external reference. | Duplicate or missing references, malformed rows and conflicting usernames cannot cause partial state or account takeover. | Unit, property, PostgreSQL integration, React, E2E | PR, release | PostgreSQL 19, packaged app | NetXP-like and eBusy-like CSV fixtures with no real data | Preview, transaction and post-sync invariants, and seeded parsing and partition properties | Membership and integration | An import does not create accounts for the people it creates; that is tracked by #354. |
<!-- risk-register:membership-and-synchronization:end -->

<!-- risk-register:administration:start -->
### Administration

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| AD-1 | P1 | Medium | Configuration changes validate at both HTTP and service boundaries and take effect consistently. | Valid time zones, opening windows, numbering, URLs, active states and rule references take effect. | Invalid values are rejected at the request edge and guarded again where used. | Unit, PostgreSQL integration, contract, React, E2E | PR | Testcontainers, packaged app | Example Tennis Club configuration | Typed-error and member-impact assertions | Configuration and facility | Deactivating every court remains a known limit tracked by #41. |
| AD-2 | P1 | Medium | Concurrent or failed administration writes neither lose confirmed state nor display stale success. | A confirmed write remains the final persisted and displayed state. | Double submits, out-of-order responses, constraint conflicts and refresh failures cannot claim stale success. | PostgreSQL integration, React, E2E | PR, nightly | PostgreSQL 19, browser | Deterministic conflicting updates | Final row state and UI trace | Administration | None open: writers of one account row serialize on it instead of refusing the later one, so a confirmed change is the final state, and a browser journey proves that a court and a role changed behind an open dialog fail closed. |
<!-- risk-register:administration:end -->

<!-- risk-register:pwa-and-ui:start -->
### PWA and UI

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| UI-1 | P1 | Medium | Core public, member and administration journeys are keyboard-operable and meet automatable WCAG 2.2 AA requirements. | German and English journeys remain operable by keyboard with correct dialog and focus behaviour. | Error states, zoom and user preferences introduce no automatable WCAG 2.2 AA violation or focus loss. | React, E2E, manual | PR, release | Browser matrix | Stable accessible fixtures | Axe, journey trace and release checklist | Frontend | Full automation and manual evidence are tracked by #216. |
| UI-2 | P0 | Low | PWA caching and browser history serve only the current member's bounded booking cache offline and never retain it after logout, a server-observed expiry or account change. | Install, update, offline launch and reconnect keep personal bookings readable with an honest refresh time while the live court plan stays unavailable. | Logout, a server-observed expiry, account change, Back or Forward, old assets and multiple tabs cannot reveal a previous member's cached data. | React, E2E, deployment smoke | PR, nightly, release | Chromium, WebKit and periodic Firefox | Synthetic member sessions | Browser traces, cache inspection and linked device record | Frontend and identity | Physical-device evidence remains manual because emulation cannot prove operating-system integration. |
| UI-3 | P2 | Medium | Layout, localization and interaction remain usable at supported viewports and content extremes. | Supported mobile, tablet and desktop layouts work in both themes and locales. | Long content and empty, single or many-court states do not hide or block interaction. | React, E2E | PR, periodic | Chromium plus supported matrix, including a WebKit and a Chromium phone viewport on every frontend change | Deterministic visual dataset | Semantic assertions and reviewed pixel baselines | Frontend | Broad locale, theme and viewport captures remain diagnostic; the principal surfaces have blocking stable baselines, three of them at phone width, rendered in a pinned browser image. |
<!-- risk-register:pwa-and-ui:end -->

The blocking Chromium pixel suite fixes locale, theme, viewport, timezone, journey data, fonts,
animations, caret rendering, and dynamic-field masks. Each assertion captures the surface under test
rather than the whole page, so a change to one surface cannot move a neighbour's baseline: the
series-preview and booking dialogs are captured as dialogs, not as dialogs over the page behind
them. Build identity needs no mask, the footer carrying it sits outside every captured surface. It
covers each page and dialog an acceptance contact sheet shows, in at least one state: the court
plan for a visitor and a member, the booking, waitlist, validation, cancellation and move dialogs,
personal bookings with an open place and a waitlist offer, the dependants page, messages with a
notification and the notification choices, the preferences menu, the account page, sign-in with its
refusal, the password reset, and every administration page together with the states a board passes through
there: unsaved settings, an opening-hours impact, a retention preview, an import preview and its
refusal, a person with a guardian, a managed appointment and a series preview.

**The renderer is pinned, not the host.** Every project starts its browser in the Playwright image
`deploy/compose.browser.yaml` pins by digest, as a browser server the journey service reaches over
`connect`. The image is the base system, with the libraries, fonts and tools the browsers need. The
browsers themselves are those of the `playwright-core` release the lockfiles resolve:
`tools/browser-cache.mjs` installs them inside that same image into a cache named after the release,
the architecture and the image digest, and every browser container mounts the cache read-only over
the image's own `/ms-playwright`. The release is therefore written only in the npm lockfiles, which
Dependabot moves in one stream, and `browser-lifecycle.json` names the revisions the cache held for a
run. Nothing installs browsers or system packages on the runner's host, so no gate waits on
distribution packages. The digest addresses a multi-architecture image index, however;
Docker selects an architecture-specific image beneath it. GitHub's x64 runner is therefore the
canonical blocking pixel environment. A local run on another architecture remains a valuable
compatibility check, but a passing run on one host does not prove identical rendering everywhere.
There is exactly one reviewed PNG per surface and no platform suffix.

**Browsers reach the application the way a member does.** The journey service puts the same
digest-pinned Caddy the reference deployment uses in front of the application, issuing a certificate
from its own local authority, and the browsers reach it by the name that certificate is issued for.
A secure origin is what the PWA journeys need: `navigator.serviceWorker`, `crypto.subtle` and
`crypto.randomUUID` exist only there. The proxy also serves a plain-HTTP site, and one project uses
it, so the club that serves Courtside without TLS keeps its cover, down to a booking whose
idempotency key comes from the fallback generator.

Trust is distributed where a browser will take it. The local authority goes into each browser
container's system store, which WebKit reads; Firefox keeps its own store and therefore runs on the
origin that needs no certificate. Chromium reads NSS and the image carries no `certutil`, so it is
started with the public keys this proxy serves on its exemption list. That list is a narrower test
bypass than disabling certificate validation, not a pinning primitive: Chromium matches it against
the chain a server presents, before verifying it. The distinction matters only inside this network,
where the sole reachable server is the proxy the test started.

Launch arguments are baked into the browser server, which therefore never runs in the mode that
lets a connecting client choose its own launch options, an executable path among them. That mode is
what the alternative server command would have required. Its client limit is the price: the launch
server accepts any number of connections and offers no way to cap them, so the endpoint path, an
unguessable per-run value, is the only thing standing in front of it.

A deliberate UI change creates a baseline candidate with:
`npx playwright test visual-regression.spec.ts --project=visual --update-snapshots`, then
review and commit what changed so the x64 pull-request gate can verify it before merge. The suite pins
`updateSnapshots: "missing"`; the values nobody may reach are
`changed` and `all`, under which a missing baseline is created and the run **passes**, so a deleted
baseline would go unnoticed. The pull request must expose the changed PNG baselines for review.
Unreviewed dimension-only screenshots remain diagnostic artifacts and never replace these
assertions.

The pull-request browser gate makes two separate product claims. The blocking visual and guide
snapshots run beside the functional shards rather than before them, and the gate requires both.
Chromium runs the blocking
automated WCAG 2.2 AA rule scan in a shard of its own, while WebKit runs blocking core compatibility journeys. WebKit
plus axe runs in a blocking shard of its own. Browser process loss, an internal engine error, a lost target or a test-level
timeout makes the harness outcome incomplete. A failed product assertion remains a product
failure. The retained browser outcome records those claims separately, and neither class can turn
the other green.

A failed test retains what an analysis needs after the run is over: which test failed, its errors as
text rather than as the colour codes Playwright writes them in, the last lines the application
logged, and the state of the browser, proxy and database containers, one JSON file per failure
under `frontend/test-results/browser-diagnostics`, uploaded with the run. A container's log keeps
both of its streams with their timestamps, since Caddy and PostgreSQL write to stderr. The journey
database logs every statement slower than 250 ms with its duration, never with the values bound to
it, and every lock wait longer than 250 ms with its holder. Each of its lines names the process, the
transaction and the client, so a lock's holder can be matched with its own statements by process.
Every line it writes goes to `postgres.log` beside the JSON files, redacted as `application.log` is,
for every run and not only a failed one. Beside the
JSON files the run keeps `application-access.log`, which holds each request's arrival and end at
Tomcat by path without its query, and one `application-jvm-<pid>.log` of garbage collection and
safepoint pauses per application process. Together they tell a request held before the application,
inside it and by a stopped JVM apart. Neither file carries a value that needs redaction. Every line
the application writes goes to `application.log` in the same directory, so a lock or a background
job that held requests up can be named after any run, green or red. The console stays quiet during
a run; `COURTSIDE_VERBOSE_TEST_LOGS=true` enables live output for an explicit diagnosis. Retained
logs pass the same redaction a container log does before they are written: URLs lose their path and query, a value behind a password, token, cookie or
authorization key is replaced, and any opaque run of 24 characters or more goes. That covers what
the application itself prints, not every shape a browser harness can quote, the suite signs in with
fixtures this repository publishes, so what it types is not a secret to begin with. A run that goes
red for reasons nobody can reproduce is answered from that file, not from a rerun.

#### WebKit reliability evidence

Run `npm run reliability:webkit -- --order configured` from `frontend` for the same bounded
first-attempt sequence used by the scheduled and path-scoped pull-request workflow. Use `reversed`
for the alternate project order. The command runs WebKit core, installed-PWA and axe projects
without a retry and writes one immutable record below `test-results/webkit-reliability`. A
diagnostic repetition gets a new attempt identity and cannot replace the original result.

The run observes available Docker capacity and samples application, proxy, PostgreSQL and browser
CPU, memory, process and shared-memory use. These measurements are diagnostic evidence, not a
minimum-runner contract. Courtside neither sums independently observed peaks into a fictitious
reservation nor rejects a runner because it is smaller than one development machine. The same
semantic test path must complete on GitHub's standard `ubuntu-latest` runner; local Docker executes
that path with the resources actually available there. A repeatable failure on the supported CI
runner must be diagnosed or the affected scheduled job removed instead of being hidden by a retry,
a longer timeout or a larger-machine assumption.

Use `npm run reliability:webkit-experiment -- --pairs 20 --order configured` for the browser
isolation comparison. Each pair runs the project-scoped and test-scoped browser lifecycle against
the same commit, image digest, project order, resource-observation mode and planned test population. The
starting variant alternates between pairs. Every first attempt remains an immutable record. The
comparison rejects fewer than twenty pairs, unequal sample sizes or mixed conditions. Existing
records remain below `target/webkit-isolation-experiment` even when a later attempt fails. Check
them with `npm run reliability:compare -- <directory>`.

The runner verifies Docker before Playwright starts. It owns the test process tree, first requests
an orderly stop at its execution deadline and then ends the tree after a short cleanup grace period.
The hosted job reserves separate budgets for packaging, execution, validation and artifact upload,
so its outer limit cannot normally erase the bounded runner's result.
Docker observations, host telemetry and container cleanup end with their subprocess. They carry no
shorter process deadline that can turn a loaded runner into a false browser failure.

Every browser container carries a random journey identity and a separate startup-attempt identity.
Creation becomes visible before port publication, so a failed start retains its bounded failure
class, container state and network attachment before the exact container is removed. Global teardown
also inventories every browser with that journey identity on the journey network before removing the
network. A failed diagnostic or removal remains a harness failure; it cannot skip the remaining
cleanup or turn the first attempt green.

The closed record retains the commit and whether its working tree was clean, the pinned toolchain,
non-identifying host capacity, project order, browser-isolation variant, resource-observation mode,
experiment and pair identity, planned test-population fingerprint, browser-process identity,
lifetime, test position, one-second CPU, memory, PID and shared-memory samples, container state,
exit state, duration and outcome classes.
It retains
no test title, URL, log, request, cookie or credential. Raw traces and diagnostics expire after 14
days; the safe records remain available for 90 days. Validate one record with
`npm run reliability:validate -- <record>` and summarize downloaded records with
`npm run reliability:summarize -- <directory>`.

The summary counts attempts, streaks and first-attempt failure rates, and a streak is not a failure
rate. Zero failures in thirty trials still leave substantial statistical uncertainty, so a historical
streak never becomes a broader reliability claim. These records exist to explain a concrete failure
when one happens, not to earn an admission: WebKit plus axe already blocks a merge in its own shard,
so there is no threshold for the streak to reach.

<!-- risk-register:operations-and-release:start -->
### Operations and release

| ID | Impact | Likelihood | Invariant | Positive boundaries | Negative boundaries | Level | Frequency | Environment | Synthetic data | Evidence | Owner | Open gap |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| OP-1 | P0 | Medium | The exact released image starts securely behind the reference proxy and preserves data across restart. | The exact image starts on an empty database and preserves data across a controlled restart. | Read-only filesystem, non-root execution, TLS, cookie and management-isolation checks cannot be bypassed. | Deployment smoke, release qualification | release | Reference Compose topology | Production-shaped synthetic club | Archive- and image-digest qualification report on both architectures | Operations and release | The public network and host remain operator-owned and are reported separately from software results. |
| OP-2 | P0 | Medium | Every supported upgrade preserves data and either completes atomically or fails without serving inconsistent state. | Previous patch, minor and supported skipped-version upgrades preserve data and invariants. | Interrupted or invalid migrations fail without serving an inconsistent schema. | CLI contract, release qualification | PR, release | PostgreSQL 19 and candidate image | Version-owned synthetic dataset | CLI state-transition tests, migration logs and invariant checksums | Database and release | No downgrade is promised after a newer schema has run; recovery uses the pre-update recovery unit. |
| OP-3 | P0 | Low | A documented backup restores into an empty compatible environment and passes functional and integrity checks. | The application writes a synthetic club through its public API; its backup and the upgrade-origin fixture each restore into empty PostgreSQL 19, and the matching image reads the restored login, booking and logo. | A corrupt archive leaves no database objects, an interrupted restore preserves the usable database, and the restored exclusion constraint still rejects overlap. | CLI contract, release qualification | PR, periodic, release | Fresh PostgreSQL 19 | API-written and upgrade-origin synthetic datasets, including an outstanding queued message | CLI recovery-unit checks, before-and-after table and sequence evidence, backup sizes, image ID and schema version | Operations | The relay is stopped before a second API booking so the backup contains an application-written message still queued in the outbox; remote storage remains operator-owned. |
| OP-4 | P1 | Medium | Required gates are reproducible, isolated, diagnosable and cannot turn a missing tool or retry into success. | Independent fixtures pass under normal and varied order with retained first-attempt evidence. | Concurrency timeout, tool outage, cleanup failure and rerun cannot be reported as a clean first attempt. | All levels | PR, nightly | CI and reference runners | Independent deterministic fixtures | First-attempt result and privacy-safe diagnostics | Build and quality | Periodic backend order and configured/reversed browser-project runs measure isolation without retries. |
<!-- risk-register:operations-and-release:end -->

## Automation gap register

This table is generated from the same register. Every gap names at least one maintained risk.

<!-- automation-gap-register:start -->
| ID | Risks | Gap | Owner | Decision | Issue |
|---|---|---|---|---|---|
| GAP-COURT-DEACTIVATION | AD-1 | The product permits an administrator to deactivate every court. | Configuration and facility | The existing issue remains authoritative; do not duplicate it. | [#41](https://github.com/jegr78/courtside/issues/41) |
<!-- automation-gap-register:end -->

New material gaps are added here or linked to an existing authoritative issue before the change is considered qualified. A gap closes when the automation it names exists, not when a date passes.

## Flake policy

A flaky test is a product-quality defect. The first attempt remains visible and a retry is recorded separately; retries never convert a failed required check into clean evidence. Quarantine requires a linked issue, owner, affected risk IDs, containment, expiry and a replacement signal. P0 tests are not quarantined. Periodic order variation and repeated concurrency runs measure flake rate; the target is below 0.5% first-attempt failures per gate and zero unexplained failures in release qualification. A publishing call to an external service, such as the dependency snapshot upload or a Sigstore attestation, is not a test: it is attempted again after a failure, and each failed attempt stays in the log.

Pull-request feedback has a p95 target of 15 minutes for normal change profiles. CI timing records keep the first attempt separate from reruns and report run duration, time to first failure and runner minutes. A sample with fewer than twenty first attempts is explicitly insufficient for a reliability or duration conclusion.

## Maintenance

Pull requests update the machine-readable register when they add a product surface, alter an
invariant, change supported environments, introduce an accepted risk or move evidence between
gates. The documentation check renders and validates this contract on pull requests and on the
scheduled build, and it reads no calendar: schema, uniqueness and referential integrity hold on any
day, so the check answers the same way whenever it runs. A release review
checks every row whose frequency includes `release`. The document stays at risk level: individual
classes, methods and scanner rules remain discoverable from executable configuration and must not
be copied here.
