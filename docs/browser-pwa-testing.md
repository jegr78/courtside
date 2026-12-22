# Browser and PWA qualification

Courtside treats Chromium and WebKit as required desktop engines. The merge gate runs Chromium
core and accessibility projects plus core member, administration and installed-PWA journeys in
WebKit. Chromium owns the blocking automated WCAG rule scan. The WebKit plus axe combination runs
in two pull-request browser shards of its own and blocks a merge as well; the scheduled reliability path
repeats it. The scheduled stability workflow adds
Firefox, iPhone/Safari emulation and Android/Chrome emulation. Emulation exercises layout, touch
input and browser-engine behaviour; it is not evidence for operating-system integration or a
physical device.

Journey startup checks every image from `frontend/e2e/container-images.ts` before creating its
resources. Cached images need no pull. Each missing image is pulled once with Docker's progress
output before a browser fixture can start. A daemon inspection error or failed pull stops setup
with the image name and reason. Hosted image preparation and direct local Playwright runs use
the same inventory; a cold cache no longer spends an individual test's fixture deadline pulling it.

The application shell is available offline after installation. Booking, account and administration
operations require the network. The precache holds the member surface and every language bundle,
but not the administration surface. Each administration page is its own chunk under `assets/admin/`,
loaded when an administrator opens it, together with the code only those pages use. The build policy
refuses a build whose entry or precache holds administration code, or that leaves such code outside
`assets/admin/`. Workbox uses `NetworkOnly` for every API request except the member-owned
`GET /api/my/bookings`, `GET /api/my/participations` and `GET /api/my/door-codes`. Those use
`NetworkFirst` with one seven-day cache, which answers only when the network fails or stays silent
for five seconds, because the kept copy is reduced to what a member needs at the door. A page that
already shows the offline view asks for the copy itself, so a silent connection delays it no further,
and a page answered from the copy names its refresh time. It holds the
first page only, of the bookings' `UPCOMING` view; the history and every later page stay
`NetworkOnly`. The bookings and participations keep their access codes, and the door codes keep each
door's name and code. The bookings page also carries the club time zone, the court labels and the
club's name, so the cached response is self-contained and the header can still name the club. The PWA journey inspects Cache Storage after
authenticated activity and offline reloads. A German and an English offline launch must keep that
member's bookings readable with the response's `refreshedAt` instant as the visible refresh time, keep
the club's name in the header, raise no build-identity alarm, state that the court plan cannot be
refreshed, and reconnect without mixed assets. A launch whose session request gets no answer within
five seconds, as on a connection that is up but carries nothing, shows the same offline view; the
request keeps running, and a late answer brings the app back online with that session. Successful login, logout and a server-observed
expired session (`401`) clear the personal cache, and no other write does; logout plus Back and Forward must not reveal an
authenticated view.

The Chromium security journey stores a harmless inert markup payload in every current text shape
that reaches the rendered PWA: club and court names, booking and participant-card labels, rule-set
names, roster names, managed-booking notes and guest names. It then observes the public, member,
administrative and managed-appointment projections. Execution markers must remain untouched, the
payload must not enter console output, and only the locale preference may appear in Web Storage.
IndexedDB remains a closed empty inventory; adding a database requires an explicit security review.
Retained evidence contains storage key names, IndexedDB names, cached request paths, cookie
attributes, console event types and normalized CSP events, never storage or cookie values, response
bodies or credentials. Security journeys disable Playwright traces and screenshots. The build
uploads only the two evidence documents after each has passed its closed JSON Schema.

The shipped browser source uses no legacy plugin elements or APIs such as `applet`, `embed`,
`object`, ActiveX, `navigator.plugins` or `document.write`. A source policy closes that boundary;
Chromium and WebKit journeys separately prove that the maintained browser engines can execute the
current application.

The shared browser world runs Chromium and WebKit through its trusted TLS proxy. Both engines must
accept `__Host-SESSION` and `__Host-XSRF-TOKEN`, complete login and a mutation, clear the cookies on
logout and recover from expiry. The periodic Firefox header smoke remains on the plain origin
because its remote process has a separate certificate store. Backend tests, local development and
the restore and upgrade smokes prove the explicit unprefixed HTTP cookie policy. Evidence retains
cookie names and `Secure`, `HttpOnly`, `SameSite` and path attributes without retaining values.

The installed-PWA compatibility journey uses the trusted TLS origin in Chromium and WebKit. It
proves service-worker registration, sign-in, an authenticated mutation and logout. Chromium alone
runs the offline navigation and worker-update lifecycle because WebKit's remote browser process
does not complete the cached offline navigation reliably enough for a merge gate.

A separate CSP probe creates a blocked inline script and requires an attributable
`securitypolicyviolation` event. The Chromium and WebKit smoke also inserts a hostile `<base>` and
proves that `base-uri 'none'` keeps a relative link on the Courtside origin. Chromium runs the
complete projection, storage, cache and CSP suite. Firefox runs the header smoke in the periodic
browser qualification. The existing service-worker transition journey also rechecks the CSP and
API-cache boundary after activating the updated worker.
`security/browser-rendering-contexts.json` is the maintained inventory of club-controlled browser
contexts. Its policy test requires every entry to have a matching journey assertion.

Vite registers updates in prompt mode. A waiting worker stays inactive until the localized update
control is accepted, then activates and reloads the application as one asset version. The prompt
appears only while a waiting worker would replace an active one. A first install also passes
through the waiting slot, and Firefox can still hold it there when the next page registers. The
first-install journey samples six fresh contexts, each opening a person page right after the first
visit, and requires no prompt in any of them. In WebKit it opens the person page only once the
worker is active, because Playwright's WebKit leaves an install stuck when its page navigates away
during it. Only Firefox reproduces the waiting worker without an active one, and not on every
visit, so its periodic project carries the regression check. It reaches the TLS origin with
certificate errors ignored because its remote process does not read the shared CA. A green run in
Chromium or WebKit shows that nothing breaks there; it does not prove the race absent. Additive API
changes remain compatible with an already open client. A breaking published API change follows the
compatibility policy and requires an explicit client reload path before release; it cannot be
qualified by silently mixing incompatible assets.

## The journey catalogue

Thirty-one journeys walk a club's way through the product, one per case: installing the instance,
importing a member list, booking as a member, a trainer, a sport director and a groundskeeper,
paying and returning a booking by PayPal, looking after an account, and reading what the club did.
Eleven of them are things somebody does at the club with a phone in their hand and run on the desktop
and on both emulated phones; the twenty a board does at a desk run on the desktop alone. Every
journey runs in German and in English, which is 106 runs, executed serially.

A journey may only open the application, activate something a person can see, and type into
something a person can type into. `journey-policy.ts` refuses navigation by address, `fill`,
`click`, `tap`, evaluating script, raising events, forcing a click, its own requests and reaching
the database, and `journey-policy.test.ts` proves both directions of each rule against a corpus.
Two steps happen outside the browser and are narrow: a journey hands the file picker a path to a
fixture file in the repository, and the mailbox helper reads the one-time password an instance
sends. Building the uploaded file in the test and fetching the mailbox from a journey both stay
refused.

A date and a time field are the one place a journey hands a value over rather than typing it. Their
segments are read in the order the browser prints them, and that order comes from the browser's own
locale and not the product's, so digits typed into them measure which build the container holds
rather than what the club did.

Each journey declares the production workflow or workflows it walks as a Playwright annotation.
`journey-coverage.test.ts` reads that declaration out of `--list --reporter=json`, so the guard
sees what Playwright resolves rather than a list kept beside it, and it fails when a workflow in
`security/production-workflows.json` is walked by nothing. `build-and-source-discovery` is the one
exemption: its two operations are the build identifier and the web manifest, which no club performs
as a task.

The merge gate runs the catalogue once, on the desktop, in German, recording nothing. The full
matrix runs only behind `COURTSIDE_JOURNEY_RUN`, and the way to produce it is:

```bash
node tools/journey-run.mjs
```

That writes video, trace and screenshots per journey into `build/journeys/<timestamp>/`, which is
git-ignored and carries the moment of the run so a later one cannot overwrite the one a release
cites. It generates `index.md` from the run's own report, journey, device, language, outcome,
duration and a link to each artefact, and prints the absolute path of both.

It also writes Playwright's own report to `report/` inside that directory, which plays the video,
opens the trace and lists the steps of a run in a browser. The reporter keeps its own copy of every
attachment, so a recorded matrix takes about twice the disk a bare run takes.

## Physical-device evidence

Before 1.0, every major UI release and every release that changes the PWA lifecycle, run this short
smoke on one current iOS/Safari device and one current Android/Chrome device:

1. Record the candidate commit, image digest, device model, operating-system version, browser
   version and UTC timestamp.
2. Install Courtside from the browser and launch it from the home screen.
3. Sign in with a synthetic account, open personal bookings, open and close a booking dialog and
   sign out.
4. Disable networking, relaunch the installed application and verify the localized offline state.
5. Restore networking and verify that the court plan returns without a second sign-in or an update
   loop.
6. Install the preceding UI, start the candidate backend and verify the compatible core journey.
7. Publish a changed candidate UI, accept its update prompt and verify one coherent build identity.
8. Open personal bookings, inspect browser storage and confirm that the only cached API path is
   `/api/my/bookings`; sign out and confirm that no `/api/` response remains.

Attach the completed record to the release and link it from the release checklist. Use placeholder
identities only. Screenshots must not contain cookies, credentials, personal bookings or real club
data. A missing device, browser version, image digest, failed step or absent link leaves browser
qualification incomplete; it is not converted into success by repeating the run.
