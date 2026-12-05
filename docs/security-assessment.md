# Security assessment contract

Courtside maintains a repeatable internal security assessment based on OWASP guidance. It gives a maintainer a bounded, auditable way to exercise known attack classes and prepares evidence for an external tester. It does not replace an independent penetration test and a successful run does not prove that the application has no vulnerabilities.

The machine-readable [`quality/risk-register.json`](../quality/risk-register.json) and its
[`closed schema`](../quality/risk-register.schema.json) own risk levels, review dates, evidence
types, ownership and product invariants. The register renders the maintained tables in
[`docs/quality-strategy.md`](quality-strategy.md). The machine-readable
[`security/assessment-catalog.json`](../security/assessment-catalog.json) maps concrete assessment
work to those risk IDs without copying their meaning. The catalog also has a closed, versioned
schema.

## Standards and versioning

Catalog version 1 uses:

- OWASP Web Security Testing Guide 4.2 as the test method;
- OWASP Application Security Verification Standard 5.0.0 Level 2 as the verification baseline;
- OWASP API Security Top 10 2023 as the API-management view;
- OWASP Top 10 2025 as the management summary; and
- CVSS 4.0 as one input to severity.

ASVS references include the version, for example `v5.0.0-8.2.2`. WSTG references include `v4.2`. A standards upgrade changes the catalog version and must compare renamed, added and removed controls before it replaces an active baseline.

Each catalog entry is an executable coverage unit, not a claim that the listed references exhaust every requirement in a chapter. The control inventory pins all 253 ASVS requirements at Levels 1 and 2 and all 97 WSTG test identifiers from the cited source commits. A control without a more specific automated assessment remains `planned` under #251; this conservative classification prevents an unreviewed control from disappearing as implicitly not applicable. Before the baseline in #253 can pass, every applicable control must be linked to an implemented entry, or explicitly recorded as blocked or not applicable with a rationale. An unclassified or merely planned applicable control makes that baseline incomplete.

## Authorization and targets

The repository owner authorizes work in this framework. Authorization to change the framework does not authorize traffic against an arbitrary Courtside instance.

`safe` contains bounded passive and non-destructive checks. It may run against the disposable `SECURITY` environment, UAT, or an explicitly authorized production instance. Production authorization is target-specific and permits only the selected safe checks. It does not extend to authentication guessing, domain mutation, discovery outside the origin or resource exhaustion.

`active` permits curated mutations, authentication attempts and injection payloads only against the disposable `SECURITY` environment. It requires explicit authorization for the run after the orchestrator has verified the environment marker, run identity, seed fingerprint, target allowlist and immutable application identity.

`destructive` permits bounded resource-exhaustion and protocol-abuse checks only against `SECURITY`. It requires a separate explicit authorization, telemetry, circuit breakers and recovery checks. The name describes the possible effect on that disposable environment; it never permits volumetric denial of service or traffic against public targets.

Redirects, callbacks and discoveries never widen the authorized origin. A profile mismatch, changed target identity, missing marker or failed safety proof stops attack traffic and makes the run incomplete.

## Threat perspectives

The model covers an anonymous caller, every product role, relevant combinations of a member role with a managing role, and a compromised authenticated account. At least two identities per authorization class are required where ownership or horizontal access is relevant.

The catalog inventories the public PWA, authentication and server-side sessions, member booking and participation, facility and membership administration, data exchange, the REST boundary, the reference deployment, release artifacts and operational data. Trust boundaries include browser-to-proxy traffic, trusted proxy metadata, application-to-PostgreSQL access, source-to-image production and operator-held evidence.

A single-tenant deployment reduces cross-club authorization paths but does not remove horizontal access between people in the same club or the need to test configuration and deployment isolation.

The reference deployment's closed component and data-flow map lives in
`security/production-architecture.json`. It derives its internal services and published listeners
from the base Compose file and its supported production TLS and database-identity overlays,
Stalwart's configured listeners from its base plan, network-capable
application APIs and configured targets from production Java and `application.yaml`, and its
configurable browser destinations from OpenAPI. Writer-to-reader volume handoffs, Caddy upstreams
and mail delivery routes are exact source-derived relations that each resolve to a boundary.
Each boundary records its direction, allowed target, data,
owner, dependency-failure behavior, software controls and executable evidence. Exact-coverage tests
reject a new service, published or mail-plan listener, deployment relation, outbound client or
browser destination until the map classifies it.
The network inventory closes service membership, each protected service's permitted peer
transitions and every segment's internal-routing and default-gateway posture. Stalwart exposes all
three configured listeners on each of its attached
networks; the inventory records every network-reachable source explicitly. Its scoped credentials,
SMTP authentication and relay policy therefore remain security boundaries even after network
membership has reduced the set of processes that can reach the mail container.
The map includes SMTP submission and delivery, HIBP, ACME, DNS, recipient systems, optional OTLP,
Stalwart's runtime WebUI release download, configured browser destinations, build publication and
operator-held evidence. The machine-readable production-overlay manifest also includes the local
PostgreSQL server-TLS overlay and its database-only private-key handoff. Operational choices
remain assigned to the club operator; the map does not claim that Courtside controls external DNS,
recipient systems, telemetry storage or evidence retention.
Optional OTLP export has explicit connection and response deadlines. Collector refusal and a
stalled response are exercised without changing application request outcomes, and a later export
must succeed while the stalled response remains blocked.

`security/production-workflows.json` is the corresponding workflow view. Every OpenAPI operation
and every scheduled, asynchronous or startup entry point belongs to exactly one principal workflow.
Each workflow names its actors, entry points, state transitions, alternate paths, failure paths,
production files and falsifying tests. Actors are the exact union of callers that the maintained
operation-level authorization contract admits to at least one HTTP entry point in that workflow;
business-rule and object-level refusal remains part of its alternate and failure paths. Adding or
duplicating an entry point, or changing its gateway authorization, fails the inventory contract
instead of leaving the map incomplete.

The production web-server fingerprint review covers successful application responses,
upstream-generated errors, rejected hostnames, malformed requests and an unavailable upstream.
The reference proxy removes `Server` and `Via` at every route it can process. Its explicit error
handler also replaces proxy failures with a generic response carrying the normal browser security
headers, so that failure does not publish Caddy or the upstream implementation. The runtime test
checks both headers and bodies, while the production-site contract makes a newly added direct Caddy
directive require an explicit response-class review.

Operational events use the configured ECS standard-output format. ECS `@timestamp` is offset-aware
and the emitted value uses UTC, while containers share the deployment host's clock rather than
running an independent clock service. Courtside can therefore keep timestamps unambiguous, but
host clock synchronization is an operator responsibility and must be verified for the installation
whose events are being assessed.

## Catalog lifecycle

Every entry has a stable `CSA-<AREA>-<NUMBER>` identifier. Renaming a test does not change that identifier. An incompatible schema change increments `schemaVersion`; coverage changes increment `catalogVersion`.

The four catalog states mean:

- `planned`: there is an owned implementation issue, but no assessment evidence may be claimed yet;
- `implemented`: the listed execution and evidence are available and maintained;
- `blocked`: execution needs a missing capability or external state, with a rationale; and
- `not-applicable`: the control does not apply to the shipped architecture, with a concrete rationale.

**A disposition is a rationale in this catalog, not an issue in the tracker.** A reading that cannot
anchor a control writes down what the control asks, what this architecture actually does, and why
the two do not meet, beside the control, where the next reader finds it. It does not open an issue,
and `blocked` does not require one.

A `trackingIssue` is added only when a **product change** is what closes the gap: something a club
would notice, that somebody will build. It names that change and it goes on the board like any other
work. A control whose only remedy is an inventory, a map, a policy document or a restatement of
evidence we already hold gets a rationale and nothing else. That kind of entry cannot be closed by
building anything, so as an issue it is deferral wearing a ticket number, which the repository
rules forbid, and which this catalog exists to make unnecessary.

The distinction is the remedy, never the severity. A P2 that changes a response a member sees is an
issue; a P2 that produces a document proving what the code already does is a rationale.

An implemented entry can still be incomplete in a particular run. Catalog state describes capability; run outcome describes execution. Controls that require human judgment link to the concrete procedures in the [manual assessment runbook](security-manual-assessment.md). Their retained record is constrained by the closed [`manual-assessment-evidence.schema.json`](../security/manual-assessment-evidence.schema.json) rather than an unaudited checklist.

A manual procedure covers whole chapters, so the procedure a control links to says nothing specific about that control. A control that has been reviewed against one named production path also carries `controlEvidence`: the production path it was read against, and one test, written as `<path>#<name>`, that goes red when the behavior stops. The contract test resolves both to readable files and requires either a declared code test or an automated assessment ID from the catalog, so an anchor pointing at a directory, a missing file or a mere substring fails the build. What the build cannot check is that the named test reaches the named path: that the anchor falsifies the control is the reviewer's finding, recorded with it, not something the contract derives.

That anchor is what a pass costs. `validateManualAssessmentEvidence` refuses `pass` for a control that carries no `controlEvidence`, so an outcome derived from a chapter-level template alone cannot be recorded. An automated assessment entry does not stand in for it: `v5.0.0-15.3.3` links to two of them and was still recorded blocked, because a surface-wide dynamic test is not a reading of that control. A control without an anchor can still be recorded `fail`, `not-applicable` or `blocked`; the first complete manual run had no anchors to read and recorded 146 controls as blocked, and [`manual-baseline-control-outcomes.json`](../security/manual-baseline-control-outcomes.json) names which. An anchor added since does not change what that run observed, outcomes come from runs, and the catalog says which controls an anchor is now available for. Run `manual-anchored-20260910` is the run that read them, and [`manual-anchored-control-outcomes.json`](../security/manual-anchored-control-outcomes.json) is what it recorded.

A control-specific reading that finds the product does not meet the requirement carries a
`findingReference` instead of `controlEvidence`. It resolves to the redacted finding in
[`docs/security-findings.md`](security-findings.md), while that finding names its remediation work.
The closed catalog schema makes the two fields mutually exclusive. A known failure therefore cannot
also claim the anchor required for a pass.

## Evidence and outcomes

Evidence identifies the catalog and tool versions, application commit and immutable image digest where applicable, target fingerprint, selected entries, profile, timestamps and first-attempt result. The safe deployment suite retains a closed JSON record and a Markdown summary. Both contain normalized observations and scanner identifiers, never URLs, response bodies, cookies, CSRF tokens or sensitive header values.

The [security finding lifecycle](security-findings.md) defines candidate validation, stable
fingerprints, protected evidence references, risk acceptance, remediation and retests. Scanner
adapters must produce that closed record before their results can affect an assessment outcome.

`passed` means every selected entry executed, all required evidence exists and no validated finding remains outside an unexpired acceptance. An untriaged scanner candidate prevents a final pass until it is validated or rejected reproducibly.

`incomplete` means execution cannot support a security conclusion. Tool failure, missing evidence, stale or mismatched target identity, lost authentication, an unexecuted selected control and an expired exception all produce this outcome. A retry is a separate run and cannot rewrite the first attempt.

`failed` means an expected secure outcome was violated or a validated finding remains unresolved and unaccepted. HTTP status alone is insufficient evidence where a proxy, database constraint or another layer could produce the same status.

## Severity and triage

CVSS 4.0 measures technical severity; Courtside context determines the final P0-P3 priority. Context includes required privileges, reachable club data, cross-person impact, booking integrity, recoverability, default deployment exposure and whether a candidate image has been published.

P0 findings are triaged within 24 hours and block release until fixed and retested. P1 findings are triaged within 72 hours and block release unless a precise, expiring acceptance records compensating controls. P2 findings are triaged within 14 days and need owned remediation or acceptance. P3 findings are triaged within 30 days and remain recorded with product context. These are triage deadlines, not promises of unattended incident response by a volunteer project.

Open exploit details use GitHub private vulnerability reporting. Public issues and regression tests are created only when they do not disclose a usable exploit or sensitive evidence.

## Single-maintainer governance

One maintainer may authorize a run, validate a candidate, accept risk and close a retest. Independent review is recorded whenever it occurs, but its absence does not block action. Every approval still records the actor, timestamp, target, rationale and whether independent review occurred. This exception preserves the ability to operate the project; it does not represent separation of duties that did not happen.

Automated scanner output begins as a candidate. It affects a release only after reproducible validation establishes the affected surface and secure outcome, except that a missing required scanner or report makes the assessment incomplete. Risk acceptance is precise, owned, justified, time-bounded and removed when it no longer matches current evidence.

## Scope boundary

The safe deployment suite runs native TLS, HTTP, proxy and container checks plus the pinned ZAP passive baseline against `SECURITY`. Its native checks include representative sensitive and backup paths, unsafe methods and method-override headers, protocol and cipher negotiation, and the application image's runtime file permissions. ZAP can reach only the internal proxy network. A scanner alert is an untriaged candidate, and a run holding one is incomplete, until a record in [`passive-alert-dispositions.json`](../security/passive-alert-dispositions.json) resolves it. The record carries the reason, who classified it, when and against which source, and either dismisses the alert itself or names an acceptance in [`exceptions.json`](../security/exceptions.json) that must exist, carry this alert's fingerprint and not have expired. A record covers an alert only when the rule, method, route template, risk, confidence, scanner version and rule-specific observation all match what it names, so a louder or different alert on the same route is a new one. The observation is what the rule concluded rather than where it looked: the directive names, the token names. The observation carries every wording the rule used, because the scanner merges them: one rule on one route arrives as a single alert, and a policy wording that names no directive would otherwise leave the directive union unmoved and go unnoticed. Each of rule 10055's ten templates is named, and a wording none of them explains gets a stable name of its own. How often the rule fired is provenance rather than identity: a route template stands for however many URLs the crawl reached, so binding the count would expire a triage decision the next time the crawl found one more asset. The run records the day it read those records, an acceptance stops resolving its alert once that day is past its expiry, and that day cannot precede the records it relied on. An alert no record covers keeps the run incomplete, which is how a new one is noticed. The build recomputes every state as it writes the evidence, which catches a record that has drifted from what the run observed; it is not a check on a published artefact, which is only as trustworthy as the run that produced it. The active suite adds the OpenAPI authorization matrix, authenticated ZAP scans and the pinned Schemathesis boundary suite. The destructive suite adds only the bounded resource-abuse adapter described below. Product vulnerabilities found by a suite are fixed separately so framework changes do not conceal product changes.

## Workflow gates

The required pull-request build runs contract, schema, safety and secret checks. It runs the active
assessment only when the change touches the API or security surface, as `docs/releasing.md`
describes. It retains a comparison of security contracts, policies, report schemas and
pinned tool versions against the pull-request base. The comparison includes the images and adapters
that actually execute. When those bytes change, the required build runs the protected-base and
candidate assessment runtimes against one target: the image the **candidate** revision builds and
qualifies, and the same synthetic fixture. The application is the constant, which is what makes a
finding difference attributable to the tools rather than to anything else that moved. It is the
candidate's application because a tool that detects a weakness the same branch repairs can never
pass against the application it repairs, and a gate that cannot accept such a branch forces the
detector and the repair apart. The comparator refuses a pair whose application is not the candidate
revision's. The previous toolchain therefore meets an application it predates: when the branch
changes a behaviour that toolchain asserts, the base run fails, which the comparison tolerates and
the job summary names, and tolerating it is a named decision: every base tool that ends `failed`
has to appear in `toleratedBaseFailures` in `security/tool-update-acknowledgement.json`, which puts
it in the diff a reviewer reads. The previous toolchain is the one judgement in the pair the branch
did not write, so discarding it silently is not available. Only a failed candidate run fails the
build, and no entry there softens that. A base environment that cannot
start the candidate's image at all is different and stops the job, because a comparison needs both
toolchains to have met the application; tolerating an absent base run would let a branch suppress
the difference it is being measured by. Each side reads its own deployment description; the base worktree is created before any candidate code runs, though both
still share the workspace's git directory, so the independence of the previous toolchain rests on
that ordering rather than on isolation. That worktree is built as well as installed,
because its tooling stages the assessment fixtures out of build output rather than out of the
source tree, and a worktree that only installed Node could not start its target at all. The
synthetic dataset reaches the base target from the candidate. The shipped image no longer carries
the seeders, so a toolchain that predates that change has nothing to seed with, and the candidate
runs its own seeder against the base's project between starting that target and assessing it. That
step builds and removes an image tag of its own, so the fixture image the base built for itself is
never retagged. The seeder is idempotent, so where the base's own description already seeds, the
step verifies the dataset against the candidate's expectation instead of writing it. That
verification is the one check the pair's fixture fingerprint cannot make, because the fingerprint
reads the dataset's properties file and not the code that writes it. It also moves where the base
leg's data comes from. The worktree ordering above keeps the previous toolchain's judgement
independent, and that is a claim about the tools rather than about the fixture: from this change
onwards the dataset both toolchains meet is written by the candidate's seeder, and only the
properties file that seeder reads is fingerprinted. A branch that changed how the dataset is written
would therefore change both legs at once, which the whole-branch review is what stands behind. The workflow
uses the comparator from the protected base revision whenever the two are byte-identical, so a
branch that changes the comparator is judged by its own and the whole-branch review is what stands
behind that. It computes both
runtime digests itself rather than trusting run input. The workflow, not a
committed self-attestation, creates the closed comparison record. It binds both commits,
runtime digests, original manifest digests, image identity, catalog and tool versions, elapsed time
and normalized finding fingerprints. Because both toolchains now read one application, weakening a
detection rule and the surface it reads in the same branch removes the finding from both legs at
once and leaves the difference empty. The summary therefore states how many finding fingerprints
each leg produced; a corpus that shrinks is visible there and in the whole-branch review, and
nowhere else. Missing tools, tests or evidence files, mismatched fixtures and
a failed candidate assessment fail the pull-request build. So does a finding the comparison gained
or lost that `security/tool-update-acknowledgement.json` does not name: the difference is what the
run exists to produce, so it is written to the job summary and has to be recorded in the pull
request before the branch passes. The run itself is triggered by the digest of what a paired run
varies, the assessment's code and contract, the deployment description each side reads, and the
lockfile the tools resolve against. Of `security/` and `deploy/` it counts only the files the
`security-*` tools, the security deployment or the comparison job name, at the base or the candidate.
The inventories that describe the application stay out, because both legs assess the same target
image and an inventory changes neither toolchain. Of the build workflow it counts only the comparison
job, and a build whose comparison job is gone or renamed stops the decision rather than counting the
whole file. The lockfile comparison omits its two consistent root package version fields and JSON formatting. Resolved dependency versions, root dependency constraints and every other field remain part of the comparison. A dependency bump of the application is not a tool update. That
decision is a job of its own, and the comparison is a second job started only by its answer, so a
pull request that varies nothing shows the comparison as skipped rather than as a check that passed
without assessing anything. The report naming what changed is retained either way. An incomplete result remains comparable
only when every planned tool produced its result and the incompleteness comes from retained finding
candidates awaiting triage.

[`security-assessment.yml`](../.github/workflows/security-assessment.yml) runs the bounded `safe`
profile weekly and on manual dispatch. It builds and qualifies one local candidate, resolves its
immutable Docker image ID and runs the assessment once. The artifact retains the redacted gate
record and the run manifest for 14 days, and nothing else. Missing scanners, missing evidence and
incomplete outcomes fail the job; they are never normalized as a clean run.

ASVS 15.1.1 and ASVS 15.2.1 are retested by matching the original Dependabot discovery history
against npm and Trivy summaries bound to the immutable 40-character commit revision under
assessment. The normalized record retains that subject. The review confirms the
original-discovery clock, severity deadline, reachability judgment,
upstream-fix disposition and any exact, unexpired exception. A completed overdue finding must
refuse release readiness; a simulated service outage without a prior confirmed block must produce
`skipped` evidence rather than a clean result or a release block. The assessment record names the
immutable revision and the evidence artifact used for the judgment.

Manual dispatch may select `active` for a focused retest or `baseline` for paired safe and active
evidence. A baseline builds, qualifies and starts one immutable image, records safe as attempt 1 and
continues with active as attempt 2 only after the safe attempt produced complete passive evidence.
Both manifests are gated against the same image, commit and target identity. The weekly schedule of
this workflow selects `safe`. The `active` profile runs every night through the release gates the
scheduled `build` rehearses, against the nightly digest in a disposable loopback environment; a
release binds that run's assessment instead of running its own. Destructive traffic never runs on a schedule.

The assessment publishes its normalized records, the manifests and the gate summaries, and
nothing else. It used to seal the underlying evidence directory into a CMS envelope addressed to a
tracked recipient certificate. That envelope is gone: no private key for it was ever created, so
every envelope it produced is unreadable and stays that way. The mechanism's only safeguard against
exactly this was two dates in a tracked file, which the workflow compared against the current date
and which nothing ever checked against a key.

The standalone workflow also retains the schema-validated passive deployment record. It contains fixed route templates, scanner rule IDs and normalized observations. Raw scanner responses and authenticated evidence stay private and are not uploaded. If the first attempt produced no record, the workflow names it in a warning. The release gate does the same for each of its normalized tool records.

What remains is what a reader can act on. The manifests and summaries carry the candidate digest,
the source commit, the target identity and the normalized outcome. GitHub artifact attestation
covers the manifests, so their provenance is still provable:

```bash
gh attestation verify manifest.json --repo jegr78/courtside
```

Evidence that cannot be published in that form is not retained past the run. Reintroducing a
protected channel means creating and holding a key first, and proving it usable by decrypting
something the workflow encrypted, never by recording that somebody did.

The nightly and every pull request that changes an assessed surface run the complete `active`
profile on their own image. A release candidate does not run it again: its security record binds
the active gate of the newest first-attempt nightly whose release gates passed on an ancestor of
the release commit, at most 48 hours old. The record names that gate's commit and digest beside the
candidate digest its image-security summaries name. Publication depends on that record.

Destructive assessments use the local CLI only. They have no GitHub Actions workflow because a
self-hosted runner label cannot prove that the host is ephemeral or guarantee cleanup after runner
loss. The CLI still requires the exact image digest, target identity and run-specific
`authorize-destructive-<run-id>` confirmation. A future remote path needs infrastructure that
creates and destroys a one-job runner outside the assessment job.

## Resource abuse and recovery

The maintained [resource-demand inventory](security-resource-demand.md) derives every HTTP,
scheduled, asynchronous and production-startup entry point and classifies each one exactly once.
Demanding operations state their data and concurrency bounds, execution and failure model, and
caller-timeout behavior; the tooling gate refuses a new or unclassified production entry point.

The destructive suite requires the exact `authorize-destructive-<run-id>` confirmation. Its pinned
k6 container ramps gradually through the request gateway and exercises login hashing and rate
limits, request-body rejection, competing court occupancy, duplicate delivery, participant-card
capacity, maximum series previews and stale-preview mutations. It has no host network, Docker
socket or direct application network. The target runs the shipped login and admission defaults,
and the runner refuses a candidate whose environment overrides either.

Setup signs in one session for each integrity scenario and one for the series pressure before any
pressure starts. Competing occupancy, duplicate delivery and participant capacity each run four
racers that fire on a shared tick, which keeps the account inside its request budget and makes
their requests overlap. A race whose answered requests never overlapped is incomplete. Failed
logins press on the login limits. Anonymous reads start on a fixed clock at 120 a second for 20
seconds, so they offer 2,400 tokens against the 1,800 the shipped address budget admits in that
time however slowly the target answers. When the candidate declares admission control, that
pressure must observe at least one typed `request-rate-limited` refusal with `Retry-After`. After
the integrity races have ended and the account budget has refilled, maximum series previews add
cost pressure; admission queues one principal's series requests, so they are not required to be
refused. A pressure answer passes only as success or as the typed refusal with `Retry-After`,
never by status alone. A typed admission refusal of an
integrity request keeps that scenario and the run incomplete, so a refusal never reads as an
integrity failure or as a pass. During warm-up the pressure runs its own paths once a second.

The orchestrator samples application and PostgreSQL CPU and memory, active and pooled connections,
waiting locks, session rows, database size, request p95 and upstream error rate. Two consecutive
samples beyond a trip threshold stop attack traffic before a separate hard safety limit. Crossing
a hard limit fails the run; reaching only the lower trip threshold makes it incomplete. Passing
requires exactly one surviving competing booking, one stored result for duplicate delivery, a
fail-closed stale preview, no partial operation, no booking for an idempotency key that admission
control only ever refused, restoration of the domain-state fingerprint, a healthy database and a
successful application restart. Evidence binds the mounted policy, k6 script,
request gateway and scanner image by digest. Capacity latency and throughput remain performance
evidence under `performance/`; safety-limit breaches belong to the security run.

## Authentication and authorization method

[`security/authorization-policy.json`](../security/authorization-policy.json) is the normative
function-, object- and field-level rule catalog. It assigns every shipped OpenAPI operation to one
rule, names the resource attributes used by each decision, and identifies each decision's
production paths plus positive and negative tests. The generated
[`authorization-policy.md`](authorization-policy.md) is the readable view. Its contract rejects a
new or duplicate operation, product role, protected field or decision that the maintained policy
does not resolve. Every reachable field is explicitly classified as ordinary or assigned to a
narrower protected rule. Fingerprints over the OpenAPI fields, those classifications and named
production authorization methods make additions, removals and enforcement changes fail closed
until the catalog is reviewed. Source-derived discovery also rejects a new authorization method
that uses a supported enforcement primitive but has no decision. The contract rejects dead source
or test anchors and generated-document drift as well.

The active suite generates its operation inventory from OpenAPI. Every operation records an explicit result for anonymous access, all seven product roles and an initial-password session. A second independently authenticated identity for every role verifies that the result is not tied to one seeded account. Separate object checks substitute booking and series identifiers between two members, try administrative field injection and compare domain state before and after the rejected requests. The matrix retries a typed `request-rate-limited` or `operation-capacity-exhausted` refusal at most twice after its `Retry-After` of up to five seconds, and every retry spends the suite's request budget. The runner sizes that budget before the first request from the suite's own plan for the assessed contract and adds one retry per four planned requests. The Schemathesis suite is sized from its own inventory the same way: every generated operation and mode at the cases the policy lets the scanner produce, plus a native reserve that follows the curated cases the contract produces. Authenticated ZAP receives the rest up to its policy limit. A contract the active profile cannot hold is refused before any request, with both numbers named. An operation, object or identity check that still meets such a refusal is incomplete, not passed and not failed. A request-boundary check keeps failing on one, because CSRF, CORS and proxy trust sit before admission control.

Every mutation receives a missing-CSRF request, a hostile-origin preflight, a hostile Host request and an untrusted forwarded-host request. The Host probe must observe the proxy's canonical upstream host. The retained record contains only operation identifiers, actors, normalized outcomes, status codes and Courtside problem URNs. [`security/authorization-evidence.schema.json`](../security/authorization-evidence.schema.json) rejects additional fields, and semantic validation rejects a missing operation, actor, object check or request boundary.

Login enumeration uses twelve paired samples for an existing synthetic account and a missing account. The request order alternates between pairs, and a successful synthetic login clears the address counter before the next pair. The suite compares the two medians and fails when their relative difference exceeds 0.5. It retains the sample count and aggregate medians, not usernames, passwords or individual timings. A separate sequence sends twenty failed requests through the encoded login path and requires the next canonical request to return the typed `login-rate-limited` problem.

Session invalidation remains part of the packaged-browser regression suite. Login rotates the session identifier; logout invalidates it; password, username, role, account-status and membership changes advance the account security epoch. The server compares that durable epoch on every authenticated request, so an already loaded session cannot restore stale authority after a concurrent response saves it.

Browser security reuses that packaged PWA suite rather than starting a second browser environment. Chromium projects inert stored markup through the maintained rendering-context inventory, records normalized CSP violations, and inventories console event types, Web Storage keys and cache request paths without retaining their values. It repeats the storage, cache and cookie inventory after logout and browser-history navigation. Security journeys retain no raw trace or screenshot. WebKit and periodic Firefox runs verify the CSP and clickjacking headers. The service-worker lifecycle journey admits only the current member's `/api/my/bookings` response while authenticated, proves its bounded offline use, and requires login, logout and a server-observed session expiry to delete it; the worker-update path rechecks CSP and the closed API-cache allowlist.

Authenticated ZAP uses a separate synthetic session for each role. The scanner receives the cookie only through a mode-`0600` file in its container tmpfs. It spiders read-only routes for all roles with one thread and runs the two curated query-only active rules for `MEMBER` and `ADMIN` with one thread and a 100 ms delay between requests, which keeps each role inside its account's request budget. ZAP raises no alert for an attack the target refused, so the request gateway counts every typed admission refusal it relays and a count above zero leaves the attempt incomplete. The gateway rejects non-canonical paths, other methods and foreign origins before the request reaches Caddy. Every role proves its session again after its scan jobs. A scanner-only response exposes a harmless header that the pinned passive rule must detect. The runner then recreates the gateway without that header and uses a separate, closed ZAP plan to prove that the same rule no longer reports the exact canary path. The retained lifecycle proof binds validation, remediation, fix and successful retest to their event times, the retest request count and its protected report digest. Product candidates remain separate and keep the attempt incomplete until triage resolves them. A missing canary, failed retest, lost session, missing role coverage or unexpected rule also makes the attempt incomplete. Raw ZAP reports and cookies are discarded with the container. Retained evidence binds the policy and all executed plans by digest and contains normalized candidate fingerprints but no URLs, payloads, response bodies or authentication material.

Schemathesis inventories every OpenAPI operation under a fixed seed. Its examples, coverage and fuzzing phases exercise read-only operations with valid and invalid requests. The source-document route is excluded because the qualified SECURITY proxy deliberately does not expose it; the source contract remains complete. Every included mutation receives a deterministic malformed body or path value while authenticated, so invalid authentication cannot turn into a valid write when the scanner supplies credentials. Valid mutations remain in the packaged journeys and authorization suite so the state comparison has one meaning. Authentication transitions and import execution have explicit exclusions. The coverage phase also probes each documented path with methods that path does not declare. It sends only the methods the request gateway relays, because a method the gateway refuses is answered by the harness and not by the deployment under assessment; `TRACE`, `CONNECT` and `TRACK` are rejected at the proxy and observed there by the safe deployment suite instead. Deterministic HTTP cases cover missing, duplicate and unknown fields, Unicode normalization, control characters, nested JSON, body size, numeric, cursor, date-time and idempotency-key boundaries. Four multipart cases cover invalid UTF-8, duplicate columns, an oversized cell and a conflicting external reference. Schemathesis waits for `Retry-After` and retries a `429` up to three times, and its positive and negative data checks do not accept `429`, so a refusal that survives the retries is a counterexample and leaves its operation incomplete. Operations whose own login, credential or account-recovery limiters advertise long waits never reach Schemathesis, and the inventory refuses one that would. The deterministic cases retry a typed admission refusal once after its `Retry-After` and record one that survives as incomplete. The runner fingerprints roster, booking and configuration state immediately before and after the rejected-input phase. It excludes session counters and immutable preview records from that comparison.

Each active adapter receives an isolated authentication budget. Before the authorization matrix starts, the environment owner clears only the synthetic login-attempt counters after revalidating the exact run identity; domain fixtures and sessions remain unchanged. Sensitive operations accept a full authentication proof for five minutes, so the matrix renews each signed-in actor's proof through `reauthenticate` before a case once its last sign-in or renewal is four minutes old. The application's guard stays unchanged, and an actor still marked for an initial password change is never renewed.

The scanner runs with one worker and an in-memory generation database. Its image, policy and OpenAPI bytes are digest-bound. Raw responses and authentication data stay in container tmpfs and are deleted with the container. A scanner-side adapter replaces every failure with one closed structural reason before NDJSON leaves the container. Reasons contain only status classes, normalized media types, public-schema JSON pointers and validation keywords, or enumerated protocol disagreements. An unknown type or extra field aborts normalization and leaves the assessment incomplete. Retained evidence contains operation IDs, path templates, modes, the seed, redacted minimized requests and these reasons. A documented `4xx` can explain a positive-data rejection only when it is not an authentication, authorization, proxy-routing or rate-limit response. The qualified SECURITY proxy policy can separately explain a negative-input `421`. Every negative-input `2xx`, authentication loss and `5xx` remains actionable. Each accepted observation remains in a closed disposition register with its check, status, request shape, reproduction digest and decision. Reproduction digests bind the reason and request to the candidate; structurally different failures remain separate candidates. The runner compares Spring Boot's live handler mappings with OpenAPI, so a registered API operation absent from the document becomes a finding candidate. Repeated status observations from related scanner checks become evidence entries on one candidate while retaining each check's provenance. A missing operation, changed state or incomplete boundary case prevents a pass. Domain property tests remain separate because they exercise Java value spaces without HTTP, proxy, authentication or serialization behavior.

The disposable target is described in [`security-environment.md`](security-environment.md). Its run-specific marker, synthetic role matrix, network isolation and cleanup are prerequisites for every `active` or `destructive` assessment.

The same document describes the bounded CLI workflow. The machine-readable run contract and manifest schema fix its budgets, first-attempt evidence and interruption semantics before assessment tools are added.

The redacted result of the first safe-and-active execution is recorded in
[`security-baseline.md`](security-baseline.md). Its incomplete state is deliberate: a scanner run
does not become a passing baseline until every candidate and manual control has an auditable
outcome.
