import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/build.yml", import.meta.url), "utf8");
const pom = readFileSync(new URL("../pom.xml", import.meta.url), "utf8");
const leadingNode = readFileSync(new URL("../.github/actions/leading-node/action.yml", import.meta.url), "utf8");
const toolDependencies = readFileSync(
  new URL("../.github/actions/tool-dependencies/action.yml", import.meta.url), "utf8");

test("given a pull request head is superseded, when its replacement starts, then only the mergeable head keeps building", () => {
  // when / then
  assert.match(workflow,
    /concurrency:\n\s+group: build-\$\{\{ github\.event\.pull_request\.number \|\| github\.run_id \}\}/);
  assert.match(workflow,
    /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/);
});

test("given profile classification, when the pull request runs, then selected quality jobs control the gate", () => {
  // when / then
  assert.match(workflow, /test-profile-plan:/);
  assert.match(workflow, /test-profile-classifier\.mjs/);
  assert.match(workflow,
    /git worktree add --detach "\$PROFILE_ROOT" "\$BASE_REF"[\s\S]+node "\$PROFILE_ROOT\/tools\/test-profile-classifier\.mjs"/);
  assert.match(workflow, /outputs:[\s\S]+backend: \$\{\{ steps\.selection\.outputs\.backend \}\}/);
  assert.match(workflow,
    /needs: \[docs, backend, backend-coverage, frontend, browser_visual, browser, deployment, tooling, security, gates-image, gates, clock-shift, assessment-runtime, tool-update-comparison, test-profile-plan\]/);
  assert.match(workflow, /pull_request\|push\)\s+test "\$PROFILE_PLAN_RESULT" = success/);
  assert.match(workflow, /schedule\|workflow_dispatch\)\s+test "\$PROFILE_PLAN_RESULT" = skipped/);
  assert.match(workflow,
    /backend:[\s\S]+name: Verify backend[\s\S]+\.\/mvnw -B --no-transfer-progress clean verify -Pjava-only/);
  assert.match(workflow, /docs:[\s\S]+name: Verify documentation[\s\S]+node tools\/docs-check\.mjs --check/);
  assert.match(workflow,
    /docs:\n\s+needs: test-profile-plan\n\s+if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| needs\.test-profile-plan\.outputs\.docs == 'true'\)/);
  assert.match(workflow,
    /frontend:[\s\S]+name: Verify frontend[\s\S]+npm run lint[\s\S]+npm run test:frontend[\s\S]+npm run build/);
  assert.doesNotMatch(workflow, /frontend:[\s\S]+name: Run browser journeys/);
  assert.match(workflow,
    /browser_visual:[\s\S]+COURTSIDE_BROWSER_GROUP: visual[\s\S]+npm run test:e2e/);
  assert.match(workflow,
    /browser:[\s\S]+include:\n(?:\s+- \{ label: [a-z0-9-]+, group: [a-z-]+, shard: [^}]+\}\n)+[\s\S]+COURTSIDE_BROWSER_GROUP: \$\{\{ matrix\.group \}\}\n\s+COURTSIDE_BROWSER_SHARD: \$\{\{ matrix\.shard \}\}/);
  assert.match(workflow,
    /deployment:[\s\S]+name: Exercise Compose wait with a fresh immutable image[\s\S]+node tools\/compose-wait-smoke\.mjs/);
  assert.doesNotMatch(workflow, /\bnpm audit(?! evidence)/);
  assert.match(workflow, /security:[\s\S]+github\/codeql-action\/init@[a-f0-9]{40}/);
  assert.match(workflow, /tooling:[\s\S]+name: Verify repository tooling[\s\S]+npm run test:tools/);
  assert.match(workflow, /tooling:[\s\S]+apt-get install --yes --no-install-recommends imagemagick fonts-dejavu-core[\s\S]+name: Verify repository tooling\n\s+working-directory: frontend\n\s+env:\n\s+COURTSIDE_SHEET_RENDERER: required\n\s+run: npm run test:tools/,
    "the tooling job installs ImageMagick and a font and requires them for the contact sheet tests");
  assert.match(workflow, /tooling:[\s\S]+uses: \.\/\.github\/actions\/tool-dependencies/);
  assert.match(toolDependencies,
    /uses: \.\/\.github\/actions\/npm-network\n\s+- uses: \.\/\.github\/actions\/leading-node\n[\s\S]+working-directory: frontend\n\s+run: npm ci/);
  assert.match(leadingNode,
    /node tools\/node-toolchain\.mjs --github-output "\$GITHUB_OUTPUT"[\s\S]+node-version: \$\{\{ steps\.release\.outputs\.node \}\}[\s\S]+node tools\/node-toolchain\.mjs --check --exact/,
    "CI installs exactly the release the deployment's Node image pins and proves it");
});

test("given the visual baselines, when the browser shards are scheduled, then they start beside them and the gate still needs both", () => {
  // given
  const browserJob = workflow.match(/\n  browser:\n[\s\S]*?(?=\n  [a-z_-]+:\n)/)?.[0] ?? "";

  // when / then
  assert.match(browserJob, /\n    needs: \[test-profile-plan, frontend\]\n/,
    "a shard waiting for the visual job adds its whole duration to every pull request");
  assert.doesNotMatch(browserJob, /browser_visual/, "no shard condition may depend on the visual job");
  assert.match(workflow, /\n\s+test "\$BROWSER_VISUAL_RESULT" = success\n\s+test "\$BROWSER_RESULT" = success\n/,
    "the aggregate must still require the visual baselines on their own");
});

test("given a selected quality job, when it does not succeed, then the aggregate fails closed", () => {
  // when / then
  assert.match(workflow, /build:\n\s+if: always\(\)/);
  assert.match(workflow,
    /selected="\$\{!selected_variable\}"[\s\S]+?elif \[\[ "\$selected" = true \]\]; then\s+test "\$result" = success\s+else\s+test "\$result" = skipped/);
});

test("given reduced profiles, when jobs are scheduled, then only their conservative job set runs", () => {
  // when / then
  assert.match(workflow,
    /backend:\n\s+name: backend-\$\{\{ strategy\.job-index \}\}\n\s+needs: test-profile-plan\n\s+if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| needs\.test-profile-plan\.outputs\.backend == 'true'\)/);
  assert.match(workflow,
    /frontend:\n\s+needs: test-profile-plan\n\s+if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| needs\.test-profile-plan\.outputs\.frontend == 'true'\)/);
  assert.match(workflow,
    /security:\n\s+needs: \[test-profile-plan, dependency-graph\]\n\s+if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| needs\.test-profile-plan\.outputs\.security == 'true'\)/);
  assert.match(workflow,
    /dependency-graph:\n\s+if: github\.event_name != 'pull_request' \|\| github\.event\.pull_request\.head\.repo\.full_name == github\.repository/);
  assert.match(workflow, /dependency-graph:[\s\S]+contents: write[\s\S]+dependency-snapshot\.mjs/);
  assert.match(workflow, /JOBS=\$\(jq -cer '\.ciJobs'/);
  assert.match(workflow,
    /\(\.ciJobs \| type == "array" and length >= 1 and \(unique \| length\) == length and/);
  assert.match(workflow,
    /SELECTED=\$\(jq -nr --argjson jobs "\$JOBS" --arg job "\$job" '\(\$jobs \| index\(\$job\)\) != null'\)/);
  assert.match(workflow,
    /if \[\[ "\$PROFILES" = '\["full"\]' \]\]; then\s+JOBS='\["docs","backend","frontend","browser_visual","browser","deployment","tooling","security","gates","clock_shift"\]'/);
  assert.doesNotMatch(workflow, /\$job == "frontend" or \$job == "security"/);
});

test("given the classifier fails, when the plan runs, then full selection still reaches the gate", () => {
  // when / then
  assert.match(workflow, /git worktree add[\s\S]+\|\| CLASSIFIER_EXIT=\$\?/);
  assert.match(workflow,
    /if \.plannerOutcome == "failed" then \.isFull and \.profiles == \["full"\] and \.activeSecurity\s+else \$classifierExit == 0 end/);
  assert.match(workflow,
    /else\s+ACTIVE_SECURITY=true\s+PROFILES='\["full"\]'\s+JOBS='\["docs","backend","frontend","browser_visual","browser","deployment","tooling","security","gates","clock_shift"\]'[\s\S]+The classifier did not produce a trustworthy plan/);
});

test("given an unrecognised repository variable, when selecting coverage, then anything but the classified default escalates", () => {
  // when / then
  assert.match(workflow,
    /FORCE_FULL: \$\{\{ vars\.COURTSIDE_TEST_PROFILES != '' && vars\.COURTSIDE_TEST_PROFILES != 'admitted' \}\}/);
  assert.match(workflow, /if \[\[ "\$FORCE_FULL" = "true" \]\]; then\s+LABELS='\["ci:full"\]'/);
  assert.match(workflow, /forces the complete job set[\s\S]+GITHUB_STEP_SUMMARY/);
  assert.match(workflow, /--labels "\$LABELS"/);
  assert.doesNotMatch(workflow, /--mode|PROFILE_MODE|admissionOutcome/);
});

test("given a profile plan, when the aggregate runs, then every selected and skipped job is explained", () => {
  // when / then
  assert.match(workflow, /name: Summarize selected build results/);
  assert.match(workflow, /if: \$\{\{ !cancelled\(\) && github\.event_name == 'pull_request'/);
  assert.match(workflow, /not selected by the conservative profile plan/);
  assert.match(workflow, /required by the conservative profile plan/);
});

test("given backend and security jobs, when they build java, then maven skips every frontend execution", () => {
  // when / then
  assert.match(pom, /<frontend\.skip>false<\/frontend\.skip>/);
  assert.match(pom, /<frontend\.test\.skip>\$\{skipTests}<\/frontend\.test\.skip>/);
  for (const id of ["node-release", "npm-ci", "npm-lint", "npm-build"]) {
    assert.match(pom, new RegExp(`<id>${id}</id>[\\s\\S]{0,400}?<skip>\\$\\{frontend\\.skip}</skip>`), `${id} follows frontend.skip`);
  }
  assert.match(pom,
    /<id>copy-web-client<\/id>[\s\S]+<skip>\$\{frontend\.skip}<\/skip>/);
  assert.match(pom,
    /<id>java-only<\/id>[\s\S]+<frontend\.skip>true<\/frontend\.skip>[\s\S]+<frontend\.test\.skip>true<\/frontend\.test\.skip>/);
  assert.match(pom,
    /<frontend\.e2e\.skip>\$\{frontend\.skip}<\/frontend\.e2e\.skip>/,
    "the execution-level E2E skip must follow the profile-level frontend skip");
});

test("given remote npm audit is scheduled separately, when dependencies are installed, then regular builds do not call it", () => {
  // when / then
  assert.match(pom,
    /<id>npm-ci<\/id>[\s\S]+?<arguments><argument>ci<\/argument><argument>--no-audit<\/argument><\/arguments>/);
  assert.doesNotMatch(pom, /<id>npm-audit<\/id>/);
});

test("given split coverage artifacts, when the aggregate downloads them, then it uses their archive roots", () => {
  // when / then
  assert.match(workflow, /--java build\/aggregate\/backend\/site\/jacoco\/jacoco\.xml/);
  assert.match(workflow, /--frontend build\/aggregate\/frontend\/lcov\.info/);
  assert.doesNotMatch(workflow, /build\/aggregate\/backend\/target\/site/);
  assert.doesNotMatch(workflow, /build\/aggregate\/frontend\/frontend\/coverage/);
  assert.doesNotMatch(workflow, /build\/aggregate\/frontend\/coverage\/lcov\.info/);
  assert.match(workflow, /arguments\+=\(--java build\/aggregate\/backend\/site\/jacoco\/jacoco\.xml\)/);
  assert.match(workflow, /arguments\+=\(--frontend build\/aggregate\/frontend\/lcov\.info\)/);
});

test("given security finding tools need node modules, when the security job runs, then it installs locked dependencies", () => {
  // when / then
  assert.match(workflow,
    /security:[\s\S]+uses: \.\/\.github\/actions\/leading-node\n\s+- name: Install security toolchain\n\s+working-directory: frontend\n\s+run: npm ci --no-audit[\s\S]+tools\/security-findings\.mjs/);
});

test("given maven downloads fail transiently, when any wrapper command runs, then resolver retries stay bounded", () => {
  // given
  const mavenConfig = readFileSync(new URL("../.mvn/maven.config", import.meta.url), "utf8");
  const expected = new Map([
    ["count", "3"],
    ["interval", "15000"],
    ["intervalMax", "120000"],
    ["serviceUnavailable", "429,502,503,504"]
  ]);

  // when / then
  for (const namespace of ["connector", "transport"]) {
    for (const [property, value] of expected) {
      assert.match(mavenConfig,
        new RegExp(`^-Daether\\.${namespace}\\.http\\.retryHandler\\.${property}=${value}$`, "m"));
    }
  }
});

test("given a maven resolution failure, when any wrapper command fails, then its cause is printed", () => {
  // given
  const mavenConfig = readFileSync(new URL("../.mvn/maven.config", import.meta.url), "utf8");

  // when / then
  assert.match(mavenConfig, /^-e$/m, "maven.config must print the exception chain of a failed build");
});

test("given every workflow and action, when they prepare Node, then only the leading-node action installs it", () => {
  // given
  const files = [".github/workflows", ...readdirSync(new URL("../.github/actions/", import.meta.url))
    .map((name) => `.github/actions/${name}`)].flatMap((directory) => readdirSync(new URL(`../${directory}/`, import.meta.url))
    .filter((name) => /\.ya?ml$/.test(name)).map((name) => `${directory}/${name}`));

  // when
  const offenders = files.flatMap((file) => {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    const maven = /frontend-maven-plugin|install-node-and-npm|node\/node\b|npm-cli\.js/.test(text);
    const setup = /actions\/setup-node@/.test(text) && file !== ".github/actions/leading-node/action.yml";
    return maven || setup ? [file] : [];
  });

  // then
  assert.ok(files.includes(".github/workflows/release-gates.yml"), "every workflow is scanned");
  assert.deepEqual(offenders, [], "Node comes from the leading-node action, never from Maven or a second setup-node");
});

test("given the aggregate only evaluates coverage, when node is prepared, then it does not contact maven central", () => {
  // when / then
  assert.match(workflow,
    /name: Install coverage toolchain\n[^\n]*\n\s+uses: \.\/\.github\/actions\/leading-node/);
  assert.doesNotMatch(workflow,
    /name: Install coverage toolchain[\s\S]{0,300}run: \.\/mvnw/);
  assert.match(workflow, /node tools\/coverage-diff\.mjs/);
});

test("given plan schema 7, when the plan is read, then the release gates and the shifted clock are selectable jobs", () => {
  // when / then
  assert.match(workflow, /'type == "object" and \.schemaVersion == 7 and/);
  assert.match(workflow, /\. == "tooling" or \. == "security" or \. == "gates" or \. == "clock_shift"\)\)/);
  assert.match(workflow, /gates: \$\{\{ steps\.selection\.outputs\.gates \}\}/);
  assert.match(workflow, /clock_shift: \$\{\{ steps\.selection\.outputs\.clock_shift \}\}/);
  assert.equal(workflow.match(/for job in docs backend frontend browser_visual browser deployment tooling security gates clock_shift; do/g)?.length, 3,
    "selection, enforcement and summary all walk the ten jobs");
});

test("given the pull request plan, when the classifier runs, then it names the event that reduces a release bump", () => {
  // when / then
  assert.match(workflow, /--labels "\$LABELS" \\\n {14}--event "\$EVENT_NAME" \\\n/);
});

test("given a push onto a parent with a green full build, when the plan runs, then it tells the classifier the parent is verified", () => {
  // given
  const plan = workflow.match(/\n  test-profile-plan:\n[\s\S]*?(?=\n  [a-z_-]+:\n)/)?.[0] ?? "";

  // when / then
  assert.match(plan, /\n      actions: read\n      contents: read\n/, "reading the parent's runs needs actions: read");
  assert.match(plan, /if \[\[ "\$EVENT_NAME" = push \]\]; then/, "only a push asks for its parent's build");
  assert.match(plan, /::notice::the parent's full build could not be read/, "an unreadable parent leaves a trace");
  assert.match(plan, /node tools\/release-candidate-selection\.mjs --verified-base "\$BASE_REF"/,
    "the plan asks the same rule the candidate's selection applies");
  assert.match(plan, /--event "\$EVENT_NAME" \\\n {14}"\$\{VERIFIED_BASE\[@\]\}" \\\n/);
});

test("given the plan's security decision, when the gates run for a pull request, then only a surface change starts the active assessment", () => {
  // given
  const gates = readFileSync(new URL("../.github/workflows/release-gates.yml", import.meta.url), "utf8");

  // when / then
  assert.match(workflow, /\(\.activeSecurity \| type == "boolean"\) and/);
  assert.match(workflow, /ACTIVE_SECURITY=\$\(jq -r '\.activeSecurity' build\/test-profile\/plan\.json\)/);
  assert.match(workflow, /echo "active_security=\$ACTIVE_SECURITY" >> "\$GITHUB_OUTPUT"/);
  assert.match(workflow, /active_security: \$\{\{ steps\.selection\.outputs\.active_security \}\}/);
  assert.match(workflow, /active-security: \$\{\{ needs\.test-profile-plan\.outputs\.active_security == 'true' \}\}/);
  assert.match(gates, /active-security:\n {8}required: false\n {8}type: boolean\n {8}default: true/,
    "the nightly calls the gates without the input, so it keeps the assessment; a candidate turns it off");
  assert.match(gates, /\n {2}active-security:\n {4}if: \$\{\{ inputs\.active-security != false \|\| \(github\.event_name == 'workflow_dispatch' && github\.workflow == 'release gates'\) \}\}/,
    "a dispatch of the gates themselves has no such input, and a candidate's dispatch must not force it back on");
});

test("given the gates and the shifted clock, when the aggregate decides, then each event demands its own outcome", () => {
  // when / then
  assert.match(workflow, /GATES_IMAGE_RESULT: \$\{\{ needs\.gates-image\.result \}\}/);
  assert.match(workflow, /CLOCK_SHIFT_RESULT: \$\{\{ needs\.clock-shift\.result \}\}/);
  assert.match(workflow,
    /if \[\[ "\$EVENT_NAME" = pull_request && "\$GATES_SELECTED" = true \]\]; then\s+test "\$GATES_IMAGE_RESULT" = success\s+else\s+test "\$GATES_IMAGE_RESULT" = skipped\s+fi/,
    "a selected gate cannot pass on an image that was never built");
  assert.match(workflow,
    /schedule\|workflow_dispatch\)[\s\S]+?test "\$GATES_IMAGE_RESULT" = skipped\s+test "\$GATES_RESULT" = skipped\s+test "\$CLOCK_SHIFT_RESULT" = success/,
    "the nightly path keeps its own registry gates and runs the shifted clock");
  assert.match(workflow,
    /clock-shift:\n\s+needs: test-profile-plan\n\s+if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| \(\(github\.event_name == 'pull_request' \|\| github\.event_name == 'push'\) && needs\.test-profile-plan\.outputs\.clock_shift == 'true'\)\)/,
    "a full push runs the shifted clock, so it verifies a release commit's parent as a night does");
});

test("given a pull request's build, when a newer push cancels it, then every job doing work stops instead of holding the concurrency group", () => {
  // given
  const jobConditions = [...workflow.matchAll(/^  ([a-z0-9_-]+):\n(?:(?: {4}.*)?\n)*? {4}if: (.+)$/gm)]
    .map(([, job, condition]) => ({ job, condition }));
  const reportingOnly = ["build", "nightly-image", "release-gates", "nightly-release-evidence"];

  // when
  const working = jobConditions.filter(({ job }) => !reportingOnly.includes(job));

  // then
  assert.ok(working.some(({ job }) => job === "gates"), "the scan must reach the gates job");
  for (const { job, condition } of working) {
    assert.doesNotMatch(condition, /always\(\)/,
      `${job} uses always(), which GitHub keeps running after a cancellation; use !cancelled()`);
  }
});

test("given a merge to main, when its push build plans, then it diffs against the previous main head like a pull request", () => {
  // given
  const plan = workflow.match(/\n  test-profile-plan:\n[\s\S]*?(?=\n  [a-z_-]+:\n)/)?.[0] ?? "";

  // when / then
  assert.match(plan, /\n    if: github\.event_name == 'pull_request' \|\| github\.event_name == 'push'\n/);
  assert.match(plan, /BASE_REF: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}/,
    "a push names the previous head; an all-zero or unknown one fails the worktree and falls back to full");
  assert.match(plan, /HEAD_REF: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/);
  assert.match(plan, /LABELS_JSON: \$\{\{ github\.event_name == 'pull_request' && toJSON\(github\.event\.pull_request\.labels\.\*\.name\) \|\| '\[\]' \}\}/);
  assert.match(plan, /EVENT_NAME: \$\{\{ github\.event_name \}\}/);
});

test("given a push build that ran only part of the jobs, when the image would publish, then only a full plan publishes it", () => {
  // given
  const image = workflow.match(/\n  nightly-image:\n[\s\S]*?(?=\n  [a-z_-]+:\n)/)?.[0] ?? "";

  // when / then
  assert.match(image, /\n    needs: \[test-profile-plan, build\]\n/);
  assert.match(image, /github\.event_name != 'push' \|\| needs\.test-profile-plan\.outputs\.profiles == '\["full"\]'/,
    "the nightly image publishes only a commit whose every job ran");
});

test("given a push build, when the aggregate decides, then each planned job passed and the pull-request-only jobs stayed out", () => {
  // given
  const enforce = workflow.match(/name: Enforce required build results[\s\S]*?\n {6}- name:/)?.[0] ?? "";

  // when / then
  assert.match(enforce, /pull_request\|push\)\s+test "\$PROFILE_PLAN_RESULT" = success/,
    "a push whose plan failed to run has no selection and must fail closed");
  assert.match(enforce,
    /if \[\[ "\$EVENT_NAME" = push && "\$job" = gates \]\]; then\n\s+test "\$result" = skipped/,
    "a push build runs no release gates, and the shifted clock whenever its plan selects it");
  assert.match(enforce, /if \[\[ "\$EVENT_NAME" = pull_request && "\$GATES_SELECTED" = true \]\]; then\n\s+test "\$GATES_IMAGE_RESULT" = success/);
});
