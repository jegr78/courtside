import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repository = join(dirname(fileURLToPath(import.meta.url)), "..");
const frontendRequire = createRequire(join(repository, "frontend", "package.json"));
const Ajv2020 = frontendRequire("ajv/dist/2020").default;
const ts = frontendRequire("typescript");
const fixtures = readFileSync(new URL("../frontend/e2e/fixtures.ts", import.meta.url), "utf8");
const playwright = readFileSync(join(repository, "frontend/playwright.config.ts"), "utf8");
const viteConfiguration = readFileSync(join(repository, "frontend/vite.config.ts"), "utf8");
const eslintConfiguration = readFileSync(join(repository, "frontend/eslint.config.js"), "utf8");
const typescriptConfiguration = readFileSync(join(repository, "frontend/tsconfig.app.json"), "utf8");
const frontendPackage = JSON.parse(readFileSync(join(repository, "frontend/package.json"), "utf8"));
const REVIEWED_PASSWORD_FIELDS = [
  "frontend/src/views/AccountRecoveryView.tsx#controlled-mfa-password",
  "frontend/src/views/AccountRecoveryView.tsx#controlled-mfa-password-confirm",
  "frontend/src/views/AccountRecoveryView.tsx#recovery-new-password",
  "frontend/src/views/AccountSecurityView.tsx#confirm-password",
  "frontend/src/views/AccountSecurityView.tsx#current-password",
  "frontend/src/views/AccountSecurityView.tsx#new-password",
  "frontend/src/views/AccountSecurityView.tsx#reauthentication-password",
  "frontend/src/views/AdminCreditView.tsx#admin-reauthentication-password",
  "frontend/src/views/AdminMessageWordingView.tsx#admin-reauthentication-password",
  "frontend/src/views/AdminPayPalView.tsx#admin-reauthentication-password",
  "frontend/src/views/AdminPayPalView.tsx#paypal-secret",
  "frontend/src/views/AdminPersonView.tsx#admin-reauthentication-password",
  "frontend/src/views/AdminRetentionView.tsx#retention-reauthentication-password",
  "frontend/src/views/DependantsView.tsx#dependant-reauthentication-password",
  "frontend/src/views/InitialPasswordView.tsx#confirm-password",
  "frontend/src/views/InitialPasswordView.tsx#new-password",
  "frontend/src/views/LoginView.tsx#password",
  "frontend/src/views/RegisterView.tsx#registration-password",
  "frontend/src/views/import/ImportExecutionPanel.tsx#import-reauthentication-password"
];
const pom = readFileSync(join(repository, "pom.xml"), "utf8");
const buildWorkflow = readFileSync(join(repository, ".github/workflows/build.yml"), "utf8");
const stability = readFileSync(join(repository, ".github/workflows/test-stability.yml"), "utf8");
const pwa = readFileSync(join(repository, "frontend/e2e/pwa-lifecycle.spec.ts"), "utf8");
const firstInstall = readFileSync(join(repository, "frontend/e2e/pwa-first-install.spec.ts"), "utf8");
const supported = readFileSync(join(repository, "frontend/e2e/supported-browser.spec.ts"), "utf8");
const browserSecurity = readFileSync(join(repository, "frontend/e2e/browser-security.spec.ts"), "utf8");
const browserSecuritySmoke = readFileSync(join(repository, "frontend/e2e/browser-security-smoke.spec.ts"), "utf8");
const catalog = JSON.parse(readFileSync(join(repository, "security/assessment-catalog.json"), "utf8"));
const browserEvidenceSchema = JSON.parse(readFileSync(join(repository, "security/browser-security-evidence.schema.json"), "utf8"));
const renderingContexts = JSON.parse(readFileSync(join(repository, "security/browser-rendering-contexts.json"), "utf8"));
const documentation = readFileSync(join(repository, "docs/browser-pwa-testing.md"), "utf8");

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [path];
  });
}

const shippedBrowserSources = [join(repository, "frontend", "index.html"),
  ...sourceFiles(join(repository, "frontend", "src"))]
  .filter((path) => /\.(?:html|js|jsx|ts|tsx)$/.test(path))
  .filter((path) => !/\.(?:test|spec)\.[^.]+$|\.d\.ts$|setupTests\.ts$/.test(path))
  .map((path) => ({ path, source: readFileSync(path, "utf8") }));

const publicFiles = sourceFiles(join(repository, "frontend", "public"));
const metadataRouteSources = [
  ...publicFiles,
  ...sourceFiles(join(repository, "src", "main"))
    .filter((path) => /\.(?:html|java|json|properties|txt|xml|ya?ml)$/.test(path)),
  join(repository, "deploy", "Caddyfile")
];

test("given supported desktop browsers, when qualifying a pull request, then Chromium and WebKit run core smoke journeys", () => {
  assert.match(playwright, /name: "chromium"/);
  assert.match(playwright, /supported-browser\\\.spec\\\.ts/);
  assert.doesNotMatch(pom, /playwright install/);
  assert.match(playwright, /name: "webkit-core".*use: \{ browserName: "webkit"/);
  assert.doesNotMatch(playwright, /name: "webkit-core".*metadata: \{ plainOrigin: true \}/);
  // Firefox's periodic process cannot use the shared local CA, so it retains the explicit HTTP path.
  assert.match(playwright, /name: "firefox-periodic".*metadata: \{ plainOrigin: true \}/);
  assert.match(fixtures, /project\.metadata\.plainOrigin === true/);
  assert.match(supported, /isSecureContext\)\)\.toBe\(overTls\)/);
  assert.match(supported, /typeof crypto\.randomUUID === "function"\)\)\.toBe\(overTls\)/);
});

test("given shipped browser sources, when enforcing the client technology boundary, then legacy plugin APIs stay absent", () => {
  const legacyTechnology = new RegExp([
    String.raw`<(?:applet|embed|object)\b`,
    String.raw`\b(?:ActiveXObject|navigator\.plugins|document\.write)\b`,
    String.raw`\b(?:document|React)(?:\.createElement|\[\s*["']createElement["']\s*\])`
      + String.raw`\s*\(\s*["'](?:applet|embed|object)["']`
  ].join("|"), "i");
  const offenders = shippedBrowserSources
    .filter(({ source }) => legacyTechnology.test(source))
    .map(({ path }) => path.slice(repository.length + 1));
  assert.deepEqual(offenders, []);
});

test("given public metadata paths, when reviewing the shipped web root, then none advertises hidden application paths", () => {
  const metadataNames = new Set([
    "robots.txt", "sitemap.xml", "security.txt", "humans.txt", "ads.txt",
    "crossdomain.xml", "clientaccesspolicy.xml"
  ]);
  const published = metadataRouteSources
    .filter((path) => metadataNames.has(path.slice(path.lastIndexOf("/") + 1).toLowerCase())
      || [...metadataNames].some((name) => readFileSync(path, "utf8").includes(`/${name}`)))
    .map((path) => path.slice(repository.length + 1));

  assert.deepEqual(published, [],
    "A web metadata file needs a control reading before it may expose paths or deployment details");
});

test("given the production browser build, when reviewing page-content leakage, then debug sources stay unpublished", () => {
  assert.match(viteConfiguration, /build:\s*\{\s*minify:\s*["']oxc["'],\s*sourcemap:\s*false\s*\}/s);
  assert.match(frontendPackage.scripts.build,
    /vite build && node \.\.\/tools\/browser-build-policy\.mjs dist$/);
  const disclosureMarkers = shippedBrowserSources
    .filter(({ source }) => /[#@]\s*sourceMappingURL=|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(source))
    .map(({ path }) => path.slice(repository.length + 1));
  assert.deepEqual(disclosureMarkers, []);
});

test("given shipped browser code, when enforcing comparisons, then coercive equality stays absent", () => {
  assert.match(typescriptConfiguration, /"strict":\s*true/);
  assert.match(eslintConfiguration, /eqeqeq:\s*\[\s*["']error["'],\s*["']always["']\s*\]/);
  const offenders = shippedBrowserSources.flatMap(({ path, source }) => {
    if (!/\.(?:js|jsx|ts|tsx)$/.test(path)) return [];
    const kind = path.endsWith(".tsx") ? ts.ScriptKind.TSX
      : path.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS;
    const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
    const found = [];
    function visit(node) {
      if (ts.isBinaryExpression(node)
          && [ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]
            .includes(node.operatorToken.kind)) {
        found.push(`${path.slice(repository.length + 1)}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
    return found;
  });
  assert.deepEqual(offenders, []);
});

test("given shipped password inputs, when enforcing browser credential handling, then every field remains masked and password-manager compatible", () => {
  // given
  const passwordFields = shippedBrowserSources.flatMap(({ path, source }) =>
    jsxPasswordFields(path, source));

  // when / then
  assert.deepEqual(passwordFields.map((field) => `${field.path}#${field.id}`).sort(), REVIEWED_PASSWORD_FIELDS,
    "Every added or removed password field needs an explicit credential-handling review");
  for (const field of passwordFields) {
    assert.equal(field.type, "password", `${field.path}:${field.line} exposes a password as ${field.type}`);
    assert.ok(["current-password", "new-password"].includes(field.autoComplete),
      `${field.path}:${field.line} gives password managers no standard purpose`);
    assert.equal(field.onPaste, false, `${field.path}:${field.line} intercepts paste`);
  }
  const pasteInterceptors = shippedBrowserSources
    .filter(({ source }) => /\bonPaste(?:Capture)?\s*=|addEventListener\s*\(\s*["']paste["']/.test(source))
    .map(({ path }) => path.slice(repository.length + 1));
  assert.deepEqual(pasteInterceptors, []);
});

test("given shipped identity contracts, when enforcing the authentication-factor boundary, then password hints and knowledge questions stay absent", () => {
  // given
  const identitySources = [
    ...sourceFiles(join(repository, "src", "main", "java", "org", "courtside", "identity")),
    join(repository, "src", "main", "resources", "api", "openapi.yaml"),
    ...shippedBrowserSources.map(({ path }) => path)
  ];
  // when
  const offenders = knowledgeFactorSources(identitySources.map((path) => ({
    path: path.slice(repository.length + 1), source: readFileSync(path, "utf8")
  })));

  // then
  assert.deepEqual(offenders, []);
});

test("given cryptographic MFA ceremonies, when enforcing the knowledge-factor boundary, then random challenges remain permitted", () => {
  // given
  const sources = [
    { path: "identity/MfaChallenges.java", source: "UUID challenge = UUID.randomUUID();" },
    { path: "identity/MfaLogin.java", source: "return challenges.consume(challenge);" },
    { path: "api/openapi.yaml", source: "challenge: { type: string, format: byte }" },
    { path: "frontend/security/webauthn.ts", source: "navigator.credentials.get({ publicKey: { challenge: decode(options.challenge) } });" }
  ];

  // when / then
  assert.deepEqual(knowledgeFactorSources(sources), []);
});

test("given knowledge-based recovery hidden in MFA sources, when enforcing the factor boundary, then hints and personal questions stay forbidden", () => {
  // given
  const path = "identity/MfaLogin.java";
  const forbidden = [
    'String securityQuestion = "Where did you grow up?";',
    'String passwordHint = "my old address";',
    'String secretAnswer = "saved response";',
    'String challengeQuestion = "Which school did you attend?";',
    'String recoveryAnswer = "saved response";',
    'String challenge = "Where did you meet your spouse?";',
    '"challenge": "Which school did you attend?"',
    'String prompt = "Mother\'s maiden name";',
    'String prompt = "Favourite colour";',
    'String prompt = "Birth city";',
    'String prompt = "First pet name";'
  ];

  // when / then
  for (const source of forbidden) {
    for (const context of [source, `UUID challenge = UUID.randomUUID(); ${source}`]) {
      assert.deepEqual(knowledgeFactorSources([{ path, source: context }]), [path], context);
    }
  }
});

function knowledgeFactorSources(sources) {
  const knowledgeChallenge = /password[\s_-]*hint|(?:security|secret|challenge|recovery|authentication)[\s_-]*(?:question|answer)|knowledge[\s_-]*based|mother(?:s|['’]s)?[\s_-]*maiden[\s_-]*name|favou?rite[\s_-]*(?:colou?r|place|teacher)|birth[\s_-]*(?:place|city)|first[\s_-]*pet[\s_-]*name/i;
  const humanChallenge = /\bchallenge\b["']?\s*[:=]\s*["'](?:(?:what|where|when|who|which|how)\b|[^"'\r\n]*\?)/i;
  return sources.filter(({ source }) => knowledgeChallenge.test(source) || humanChallenge.test(source))
    .map(({ path }) => path);
}

function jsxPasswordFields(path, source) {
  if (!/\.(?:jsx|tsx)$/.test(path)) return [];
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const fields = [];
  function visit(node) {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      const type = jsxAttribute(node, "type");
      const name = jsxAttribute(node, "name");
      const id = jsxAttribute(node, "id");
      if (type === "password" || /password/i.test(`${name ?? ""} ${id ?? ""}`)) {
        fields.push({
          path: path.slice(repository.length + 1),
          line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
          id,
          type,
          autoComplete: jsxAttribute(node, "autoComplete"),
          onPaste: node.attributes.properties.some((attribute) =>
            ts.isJsxAttribute(attribute) && attribute.name.text === "onPaste")
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return fields;
}

function jsxAttribute(node, name) {
  const attribute = node.attributes.properties.find((candidate) =>
    ts.isJsxAttribute(candidate) && candidate.name.text === name);
  if (!attribute || !ts.isJsxAttribute(attribute) || !attribute.initializer) return undefined;
  if (ts.isStringLiteral(attribute.initializer)) return attribute.initializer.text;
  if (ts.isJsxExpression(attribute.initializer)
      && attribute.initializer.expression && ts.isStringLiteral(attribute.initializer.expression)) {
    return attribute.initializer.expression.text;
  }
  return undefined;
}

test("given the phone layout journey, when a pull request runs, then a device project covers it unswitched", () => {
  // given — qualifying a browser is periodic work; whether the product lays out on a phone is a
  // product check, and the gate that merges a change has to run it
  const gated = configurationBetween("COURTSIDE_PERIODIC_BROWSERS", "const projectOrder");
  const configured = configurationBetween("const configuredProjects", "const projects =");

  // when / then — name, specification and device tied together, so retargeting one of them is not
  // a way past this
  assert.doesNotMatch(gated, /responsive-mobile/);
  assert.match(configured, /name: "iphone".*responsive-mobile.*spec.*devices\["iPhone/);
  assert.match(configured, /name: "android".*responsive-mobile.*spec.*devices\["Pixel/);
  // The two legitimate switches reach this region as spreads, so an inline one is a new gate.
  assert.doesNotMatch(configured, /process\.env/);
});

function configurationBetween(start, end) {
  const from = playwright.indexOf(start);
  const to = playwright.indexOf(end);
  assert.ok(from >= 0 && to > from, `playwright.config.ts no longer holds ${start} before ${end}`);
  return playwright.slice(from, to);
}

test("given periodic browser qualification, when the stability workflow runs, then Firefox and mobile devices produce evidence", () => {
  assert.doesNotMatch(stability, /playwright install/);
  assert.match(stability, /--project=firefox-periodic/);
  assert.match(stability, /--project=iphone$/m);
  assert.match(stability, /--project=android$/m);
  assert.match(stability, /--reporter=line,json/);
  assert.match(stability, /test-results\/browser-compatibility\.json/);
});

test("given the installed PWA, when its lifecycle is qualified, then bounded booking availability and API cache privacy are asserted", () => {
  assert.match(pwa, /serviceWorker\.ready/);
  assert.match(pwa, /context\.setOffline\(true\)/);
  assert.match(pwa, /caches\.keys/);
  assert.match(pwa, /bookings-offline-as-of/);
  assert.match(pwa, /court-plan-offline/);
  assert.match(pwa, /expectNoApiResponseInCache/);
  assert.match(viteConfiguration, /pathname === "\/api\/my\/bookings"/);
  assert.match(viteConfiguration, /pathname === "\/api\/my\/participations"/,
    "a player's code has to be readable at the door as much as a booker's");
  assert.match(viteConfiguration, /access: booking\.access/, "the offline copy keeps the access codes it is read for");
  assert.doesNotMatch(viteConfiguration, /handler: "StaleWhileRevalidate"/,
    "the reduced offline copy must never answer a member who is online");
  assert.match(viteConfiguration, /handler: "NetworkOnly"/);
});

test("given personal reads, when the service worker routes them, then the network answers first and the bookings cache only when it stays silent", () => {
  const route = /urlPattern: (\(\{ request, url \}\) => (?:(?!handler:)[\s\S])+?),\n\s+handler: "NetworkFirst",\s+options: \{\s+networkTimeoutSeconds: 5,\s+cacheName: "([^"]+)",\s+plugins: personalBookingsPlugins/
    .exec(viteConfiguration);
  assert.ok(route, "one NetworkFirst route keeps personal data, and a connection that carries nothing falls back in five seconds");
  const routes = new Function(`return ${route[1]}`)();
  const kept = (path, method = "GET") => routes({
    request: new Request(`http://localhost${path}`, { method }), url: new URL(`http://localhost${path}`)
  });
  for (const path of ["/api/my/door-codes", "/api/my/bookings?limit=50", "/api/my/participations?limit=50"]) {
    assert.equal(kept(path), true, `${path} stays readable at the door`);
  }
  for (const path of ["/api/my/bookings?limit=50&cursor=next", "/api/my/bookings?view=HISTORY", "/api/admin/access-points",
    "/api/grounds/door-codes"]) {
    assert.equal(kept(path), false, `${path} never reaches the offline copy`);
  }
  assert.equal(kept("/api/my/bookings", "POST"), false);
  assert.equal(route[2], "courtside-personal-bookings", "sign-out deletes this cache");
  assert.match(viteConfiguration, /request\.headers\.has\("X-Courtside-Kept-Copy"\)[\s\S]+?handler: "CacheOnly",\s+options: \{\s+cacheName: "courtside-personal-bookings",\s+plugins: personalBookingsPlugins/,
    "an offline page reads the copy at once instead of waiting for a silent connection");
  assert.match(viteConfiguration, /Array\.isArray\(body\) \? body\.map\(\(door[^)]*\) => \(\{\s+accessPointName: door\.accessPointName,\s+code: door\.code\s+\}\)\)/,
    "the offline copy keeps a door's name and code and nothing else");
});

test("given the installed PWA, when checking supported engines, then Chromium and WebKit run its signed-in journey", () => {
  assert.match(playwright, /name: "webkit-pwa".*pwa-browser-compatibility\\\.spec\\\.ts/);
  assert.match(playwright, /name: "chromium"/);
});

test("given a first service-worker install, when browsers are qualified, then Firefox and WebKit check that no update is offered", () => {
  assert.match(playwright, /name: "firefox-periodic", testMatch: \/[^/]*pwa-first-install\\\.spec\\\.ts/);
  assert.match(playwright, /name: "webkit-pwa", testMatch: \/[^/]*pwa-first-install\\\.spec\\\.ts/);
  assert.match(firstInstall, /ignoreHTTPSErrors: browserName === "firefox"/);
  const [opened, navigated] = [firstInstall.indexOf('await page.goto("/")'), firstInstall.indexOf("await page.goto(personPage)")];
  assert.ok(opened >= 0 && navigated > opened, "the journey opens the first page and then the person page");
  const firstPage = firstInstall.slice(opened, navigated);
  assert.match(firstPage, /if \(browserName === "webkit"\) \{\s*const installed = await page\.evaluate\(\(\) => Promise\.race\(\[\s*navigator\.serviceWorker\.ready/,
    "WebKit must wait for the worker before it navigates, or its install sticks");
  assert.equal(firstPage.match(/serviceWorker\.ready/g)?.length, 1,
    "only WebKit may wait for the worker on the first page, or Firefox no longer navigates during the install");
});

test("given a release on physical devices, when recording evidence, then both mobile platforms and immutable candidate identity are required", () => {
  assert.match(documentation, /iOS\/Safari/);
  assert.match(documentation, /Android\/Chrome/);
  assert.match(documentation, /candidate commit, image digest/);
  assert.match(documentation, /link it from the release checklist/);
});

test("given browser-controlled and stored values, when qualifying the PWA, then security evidence covers injection and retention", () => {
  assert.match(browserSecurity, /securitypolicyviolation/);
  assert.match(browserSecurity, /localStorage/);
  assert.match(browserSecurity, /sessionStorage/);
  assert.match(browserSecurity, /indexedDB\.databases/);
  assert.match(browserSecurity, /indexedDbNames\)\.toEqual\(\[\]\)/);
  assert.match(browserSecurity, /context\(\)\.cookies/);
  assert.match(browserSecurity, /caches\.keys/);
  assert.match(browserSecurity, /URL and fragment payloads/);
  assert.match(browserSecurity, /page\.on\("console"/);
  assert.match(browserSecurity, /cross-role/);
  assert.match(browserSecuritySmoke, /content-security-policy/);
  assert.match(playwright, /browser-security-smoke\\\.spec\\\.ts/);
  assert.match(stability, /--project=firefox-periodic/);
  assert.match(browserSecurity, /test\.use\(\{ trace: "off", screenshot: "off", video: "off" \}\)/);
  assert.match(buildWorkflow, /browser-security\/browser-storage-evidence\.json/);
  assert.match(buildWorkflow, /browser-security\/browser-csp-evidence\.json/);
  assert.match(buildWorkflow, /!frontend\/test-results\/browser-security-\*\/trace\.zip/);
  assert.equal(catalog.tests.find(({ id }) => id === "CSA-PWA-001")?.status, "implemented");
});

test("given retained browser security evidence, when validating it, then only closed redacted records are accepted", () => {
  const validate = new Ajv2020({ strict: true, allErrors: true }).compile(browserEvidenceSchema);
  assert.equal(validate({
    kind: "browser-csp", executed: false,
    events: [{ directive: "script-src-elem", blockedReason: "inline" }]
  }), true);
  assert.equal(validate({
    kind: "browser-csp", executed: false,
    events: [{ directive: "script-src-elem", blockedReason: "inline", cookie: "secret" }]
  }), false);
  const inventory = {
    localStorageKeys: ["courtside.locale"],
    sessionStorageKeys: [],
    indexedDbNames: [],
    cacheRequests: ["/.courtside/personal-bookings-generation", "/index.html"],
    storageContainsSensitiveData: false,
    cookies: []
  };
  assert.equal(validate({
    kind: "browser-storage", authenticated: inventory, postLogout: inventory, consoleEventTypes: []
  }), true);
  assert.equal(validate({
    kind: "browser-storage",
    authenticated: { ...inventory, cacheRequests: ["/api/my/bookings"] },
    postLogout: inventory,
    consoleEventTypes: []
  }), false);
});

test("given club-controlled rendering contexts, when checking the security journey, then every inventoried sink is bound to a test", () => {
  const expectedIds = [
    "club-name-text", "club-name-title", "club-name-app-title", "court-name-text", "court-name-admin-text", "court-name-form-value", "booking-card-label",
    "participant-card-label", "rule-set-name", "person-fields", "account-username",
    "membership-type-name", "import-source-name", "external-reference-id",
    "booking-note", "guest-name", "audit-projection", "logo-url", "imprint-url", "privacy-url",
    "documentation-url", "location-input"
  ];
  assert.deepEqual(renderingContexts.contexts.map(({ id }) => id).toSorted(), expectedIds.toSorted());
  for (const context of renderingContexts.contexts) {
    assert.deepEqual(Object.keys(context).toSorted(), ["field", "id", "journey", "sink"]);
    assert.match(browserSecurity, new RegExp(`"${context.id}"`));
  }
});
