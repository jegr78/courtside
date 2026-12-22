# Running a Courtside instance

This guide describes the production reference deployment. Each club runs its own Courtside
instance. Take `courtside-deployment-<version>.zip` from the release page rather than cloning this
repository: it holds these files for one released version. Check what you downloaded before you
unpack it, because a checksum published beside the file it describes proves nothing on its own:

```bash
gh attestation verify courtside-deployment-<version>.zip --repo jegr78/courtside \
  --signer-workflow jegr78/courtside/.github/workflows/release.yml \
  --source-ref refs/tags/v<version>
shasum -a 256 -c courtside-deployment-<version>.zip.sha256
```

`gh attestation verify` asks GitHub for the attestation, so `gh` has to be signed in first
(`gh auth login`, or `GH_TOKEN` set); a token with read access to public repositories is enough.
`--source-ref` is what ties the archive to the tag it claims; without it a genuine archive from any
release of this project satisfies the check.

`manifest.json` inside the archive names the release, its digest-pinned application and booking-seed
images, the source revision and the release workflow that attests it, and carries a SHA-256 for
every file beside it. Unpack the archive, configure `.env` and adapt the deployment to your
infrastructure.

You need Docker Engine 27 or newer with Compose 2.33.1 or newer. `compose.yaml` declares the Compose
minimum because older versions cannot select the dedicated egress networks safely. An older engine
cannot give the application network an IPv6 address pool and refuses to create it. Every command
that starts a container (`up`, `update`, `backup`, `rotate-secret`, `seed-bookings` and the `mfa-*`
commands) therefore refuses such an engine before it touches the instance, and `doctor` reports it.
The file also lists every supported production component and overlay under
`x-courtside-production-overlays`; repository checks keep that list in sync with the architecture
map.

The application container may use up to 1 GiB of memory. An idle instance with an empty database
uses about 450 MiB. Increase `COURTSIDE_MEMORY` if the instance reaches its limit.

For the local Dev and UAT environments, use `docs/local-environments.md` in the Courtside
repository. This document covers the production reference deployment only.

To run the image on another platform without these recipes, read the
[container contract](../container-contract.md): what the image requires and what the recipes would
otherwise supply.

## Install with the deployment CLI

The archive's `courtside` launcher is the supported way to turn a recipe into an installation. It
is a Bash program and needs no repository checkout or application runtime. The conventional
location is `/srv/courtside`, but any writable directory works. Create the conventional directory
once as an administrator, then run the launcher as its owner:

```sh
sudo install -d -m 0700 -o "$USER" /srv/courtside
./courtside --directory /srv/courtside init
```

`init` validates the answers, prints its plan and waits for an explicit `yes` before changing the
installation. It publishes the archive as a read-only `releases/<version>` directory, changes the
`current` symlink only after the release and configuration are ready, and keeps mutable state in
private `config`, `secrets` and `backups` directories. The generated bootstrap credential is shown
only through a retrieval command; the command never prints the credential itself. The root gets a
path-bound `.courtside-installation` marker. Initialization refuses a non-empty unmarked directory,
and destructive uninstall refuses entries outside the launcher's known inventory.

For repeatable installation, put decisions in an answer file and confirm non-interactively:

```ini
schema=1
recipe=standard
project=example-club
domain=courts.example.org
bootstrap_username=admin
bootstrap_display_name=Jane Doe
source_url=https://github.com/example/courtside
mail_domain=courts.example.org
mail_reply_to=board@example.org
mail_relay_host=smtp.example.org
mail_relay_username=
recovery_material=included
```

```sh
./courtside --directory /srv/courtside init --answers answers.conf --yes
```

Answer files contain decisions only. Supply an authenticated relay password as
`COURTSIDE_MAIL_PASSWORD` and an external database password as `COURTSIDE_DATABASE_PASSWORD` in
the process environment; the launcher refuses password, token, secret and credential keys in an
answer file. Optional decisions are `overlays` as a comma-separated list, `synthetic_mail`,
`loxone_simulator`, `rootless_port_start`, external-database settings and custom-image settings.
A rootless host may select only a forwarded-ingress recipe such as `funnel` or
`existing-infrastructure` when its unprivileged port threshold excludes ports 80 or 25.

`recovery_material=included` keeps `.env`, local secret files and the MFA key archive inside each private recovery unit.
Use `external-verified` only after a separate secret store has proved that it can restore every
value and file. Recovery units then omit `.env`, `secrets/` contents and the MFA key archive. Restore requires the
matching externally preserved MFA keys when encrypted TOTP enrollments exist.

After installation, use the installed launcher so every command follows the selected release:

```sh
/srv/courtside/current/courtside doctor
/srv/courtside/current/courtside doctor --json
/srv/courtside/current/courtside up
/srv/courtside/current/courtside status
/srv/courtside/current/courtside diagnose
/srv/courtside/current/courtside backup --retain 7
```

`doctor --json` exits 0 for `PASS`, 1 for `WARN` and 2 for `FAIL`. `status` reports infrastructure,
component, bootstrap and club-setup states separately, together with the pinned release identity,
migration mode, mail handover, backup age, free storage and unresolved warnings. `diagnose` emits
only operational metadata; it never reads `.env`, backups, mail or member data.

Put deliberate Compose changes in `config/local.override.yaml`. The launcher applies that file
last and reports its keys as operator-owned and unknown rather than claiming support for them.
Edit `config/installation.conf` only as data: commands strictly parse and validate its schema and
never source it as shell. `reconfigure` takes a complete answer file, validates and shows the new
plan before applying it while preserving `.env` secrets and the local override. Once the bootstrap
password has been replaced in the application, create a recovery unit and then remove its one-time
values:

```sh
/srv/courtside/current/courtside backup --retain 7
/srv/courtside/current/courtside finalize-bootstrap --yes
```

`finalize-bootstrap` refuses until a checksummed recovery unit for the current release exists.

Every update installs its release next to the previous ones and keeps them. `prune` removes what is
no longer needed. It keeps the newest `--retain` recovery units, seven by default as for `backup`, and
removes the older ones it wrote itself; a unit you copied or renamed is yours and stays. It keeps the
current release, the release the last update replaced, and every release a remaining unit names,
because `restore-check` trusts only the installed release a unit names. Every other installed release
goes, and so does every archive `update --release` downloaded under `candidate/`
more than an hour ago. On `full-self-hosted` it also lists each retained mail transition history with its stores
and recovery unit; it never removes one, and the [Stalwart guide](stalwart.md#interrupted-transitions)
says how to. `--dry-run` lists what prune would remove and removes none of it:

```sh
/srv/courtside/current/courtside prune --retain 3 --dry-run
/srv/courtside/current/courtside prune --retain 3
```

`uninstall --keep-data --yes` removes containers without requesting Compose volume deletion and
leaves the installation files in place. Destructive removal first prints the exact project, path
and its volumes, the databases earlier major updates left included. It accepts only `uninstall --destroy --confirm 'delete <project> at
<absolute-path>'`; it never invokes a global Docker prune. When the operator cannot remove the
installation entry from a root-owned parent such as `/srv`, the command removes the verified
contents, succeeds and prints the exact `sudo rmdir -- ...` command that removes the empty root.

The files under `examples/` are inert systemd and cron examples for backup, doctor, exact-archive
update checks and mail checks. Copy and enable one only after adapting its paths and schedule. The
launcher never installs packages, changes DNS or firewall rules, uploads diagnostics or enables a
timer.

## Choose a recipe

`compose.yaml` holds only the database and the application. Everything else is a component file,
and a recipe names the components that belong together:

| Recipe | Database | Ingress | Mail |
|---|---|---|---|
| `standard` | bundled PostgreSQL | Caddy with public TLS | an external SMTP relay |
| `full-self-hosted` | bundled PostgreSQL | Caddy with public TLS | this deployment's own Stalwart server |
| `existing-infrastructure` | external PostgreSQL 19 | your HTTPS ingress, then Caddy | an external SMTP relay |
| `funnel` | bundled PostgreSQL | Tailscale Funnel, then Caddy | an external SMTP relay |

`existing-infrastructure` reaches its database over a network the deployment does not own, so
combine it with the `database-tls` overlay described below: without it the connection is encrypted
only when the database offers it, and never verified.

Each recipe is a file in `recipes/`. `recipe.sh` turns one into the Compose files it needs, in the
order Compose has to merge them, and refuses a combination that cannot run: a hardening overlay
for a component the recipe does not have, or a privileged port under rootless Docker. Pass the
first port rootless Docker may bind, the value of `net.ipv4.ip_unprivileged_port_start`, as
`--rootless-port-start` when the host runs Docker rootless.

```sh
./recipe.sh files standard | paste -sd: -
```

That prints `compose.yaml:compose.caddy.yaml:compose.caddy-public.yaml:compose.smtp-relay.yaml`. Compose reads
`COMPOSE_FILE` from `.env`, so putting that value there once makes every `docker compose` command
in this guide use the recipe. A hardening overlay described further down is added with
`--overlay`, and its output replaces the `COMPOSE_FILE` value again.

### Acceptance with synthetic mail

`--synthetic-mail` replaces the external SMTP relay with a local Mailpit that keeps every message
and delivers none. It is for trying out an installation, never for running a club: the component
sets `COURTSIDE_ENVIRONMENT` to `UAT`, which marks every page as a test instance, and no value in
`.env` changes that. A recipe with its own mail server has no relay to replace and refuses the flag.
For this mode, `status` reports `mail_handover=synthetic` and `mail-check` verifies that the
controlled Mailpit service is healthy. Neither result claims delivery to an external recipient.

Mailpit requires STARTTLS with a certificate you supply. Keep that operator-owned material beside
the installation rather than inside it:

```sh
sudo install -d -m 0700 -o "$USER" /srv/courtside-acceptance-mail
install -m 0600 cert.pem key.pem /srv/courtside-acceptance-mail/
```

The directory is mode 0700 and both certificate files are mode 0600. Set
`COURTSIDE_ACCEPTANCE_MAIL_CERTIFICATES="/srv/courtside-acceptance-mail"` and set
`COURTSIDE_ACCEPTANCE_MAIL_USER` to the `uid:gid` that owns and can read those files. Do not put the
directory below `secrets/`, where `doctor` permits only regular mode-0600 files and the three
database identity files, or elsewhere below
the installation root, where it would be an unowned entry that blocks destructive uninstall. The
launcher neither backs up nor removes this external directory; remove it explicitly after the
synthetic acceptance deployment has been retired. The messages are readable at
`http://127.0.0.1:${COURTSIDE_ACCEPTANCE_MAIL_PORT}/`.

### A second instance on the same host

A test instance that tries a candidate against the club's real door can run beside an acceptance
instance on one host. Install it under its own operating-system user with its own rootless Docker,
so projects, volumes and networks stay apart, and keep it running after logout with
`loginctl enable-linger`. Only host ports are shared. Give it its own `COURTSIDE_PORT`,
`COURTSIDE_OPERATIONAL_LOG_PORT` and `COURTSIDE_ACCEPTANCE_MAIL_PORT` in `.env`, in quoted
`KEY="value"` form, and its own Mailpit certificate directory in
`COURTSIDE_ACCEPTANCE_MAIL_CERTIFICATES`, because the first one is mode 0700 and owned by the other
user.

Behind Tailscale Funnel the node has one serve configuration for every user. Publish the second
instance on another Funnel port, for example
`sudo tailscale funnel --bg --https=10000 http://127.0.0.1:<COURTSIDE_PORT>`, and set
`COURTSIDE_PUBLIC_URL="https://<node>.ts.net:10000"`. WebAuthn checks that exact origin, and mail
links use it. `tailscale funnel reset` removes every entry on the node, the other instance's
included. Both instances share the host name, so a browser keeps one session and one set of passkeys
for both. Use a separate browser profile per instance.

With an access-control system connected, the instance installs real codes: create its occupancy
key through the Funnel address so the Miniserver gets that address, and never run `seed-bookings`
there, because seeded bookings could install codes on the real door. Each instance signs in to the
Miniserver under a client id derived from its `COURTSIDE_PUBLIC_URL`, so the two keep separate
tokens only while their public addresses differ.

### Sample booking history on an acceptance installation

An installed UAT can add repeatable booking history without a repository checkout, Java, Maven,
Node.js or a local image build. The release manifest pins a separate booking-seed image to the
same source revision as the application. The normal application image contains no fixture classes.

Preview the plan first:

```sh
/srv/courtside/current/courtside seed-bookings
```

The command works only when the installation is an acceptance instance. Synthetic mail selects
`UAT` automatically; another acceptance setup must set `COURTSIDE_ENVIRONMENT="UAT"` in its
installed `.env`. The command targets only the installation's bundled PostgreSQL database and
reuses its selected database identity. External databases, custom application images and local
Compose overrides are refused because the archive cannot bind them to the published seed image and
its recovery path. The preview reports planned, existing, conflicting and unavailable booking
kinds without writing. Apply the plan with the exact project-specific confirmation printed by the
preview. For the default project:

```sh
/srv/courtside/current/courtside seed-bookings \
  --confirm 'seed bookings in courtside'
```

Apply creates and verifies a normal recovery unit before the seed container starts. Existing
accounts, roles, courts, configuration and bookings remain in place. Conflicting sample bookings
are skipped, and deterministic identifiers make a repeated apply add nothing twice. A failed seed
transaction writes no partial plan; retain the printed recovery unit until the result has been
checked in the UI. Use the recovery procedure below if the complete pre-seed database state must
be restored.

### A simulated Miniserver on an acceptance installation

An acceptance installation can run the `loxone` connector against a simulated Miniserver instead
of a real door. Set `loxone_simulator=true` in the answer file of `init` or `reconfigure`. The
launcher then starts the simulator from the release's booking-seed image, serves it at
`https://loxone-miniserver` on an internal network and points the connector at it. Every Compose
command refuses the setting unless synthetic mail is selected or `.env` sets
`COURTSIDE_ENVIRONMENT="UAT"`. It also refuses the setting when the release names no booking-seed
image. The simulator publishes no port.

The simulator offers the normal user groups `Court 1`, `Court 2` and `Members` for the
access-point mapping. Its codes open no door. The door checklist still needs a real Miniserver.

Select one failure at a time and run the connection check in the administration to see its result:

```sh
/srv/courtside/current/courtside loxone-failure offline
/srv/courtside/current/courtside loxone-failure none
```

| Failure | Check that fails | Result |
|---|---|---|
| `wrong-credentials` | login | `access.check.login.refused` |
| `missing-right` | login | `access.check.login.missingRight` |
| `locked-user` | login | `access.check.login.locked` |
| `disabled-user` | login | `access.check.refused`, the device disabled the user |
| `refused-token` | groups | `access.check.refused`, the device refused the token |
| `unknown-group` | groups | `access.check.groups.missing` |
| `offline` | miniserver | `access.check.address.noMiniserver` |

`none` clears the failure and the checks pass again, with two delays a real Miniserver also
imposes. After `locked-user` the connector waits five minutes before it signs in again. Repeated
`missing-right` checks end in the device's own lock, which then behaves like `locked-user`.

While the setting is on, the launcher replaces the five `COURTSIDE_ACCESS_CONTROL_LOXONE_*`
values and the connector from `.env` with the simulator's. The component is applied after
`config/local.override.yaml`, so an override cannot change it.

The simulator keeps its users and grants in memory. A restart of the simulator loses them, and the
hourly reconciliation reinstalls the grants it finds missing, so they can be absent for up to an
hour. Removing the `loxone-caddy-data` volume creates a new certificate authority. Restart the
application container afterwards, for example `docker restart courtside-app-1` for the project
`courtside`, because it reads its trust store only when it starts.

To turn the simulator off, set `loxone_simulator=false` with `reconfigure`. The launcher then
stops passing the component to Compose but leaves its containers behind. Remove them with
`docker rm -f courtside-loxone-simulator-1 courtside-loxone-miniserver-1 courtside-loxone-trust-1`,
again for the project `courtside`.

## Start the instance for the first time

### 1. Create the environment file

```sh
cp .env.example .env
```

`.env.example` selects the `standard` recipe. Replace its `COMPOSE_FILE` line when you chose
another one.

Set these values in `.env`:

- `COURTSIDE_IMAGE_DIGEST`: the 64 lowercase hexadecimal characters after `sha256:` in the `image`
  field of `manifest.json`. The Compose model fixes both repository and digest algorithm, so a
  registry tag cannot decide what the instance runs.
- `POSTGRES_PASSWORD`, with the bundled database: generate one, for example with
  `openssl rand -base64 32`. It is only ever used between the two containers. With an external
  database, set `COURTSIDE_DATABASE_URL`, `COURTSIDE_DATABASE_USERNAME` and
  `COURTSIDE_DATABASE_PASSWORD` instead. The identity overlay below replaces all three passwords
  with files, whichever database you run.
- `COURTSIDE_BOOTSTRAP_ADMIN_USERNAME`: the username of the first local administrator.
- `COURTSIDE_BOOTSTRAP_ADMIN_PASSWORD`: a one-time password of at least 12 characters. The first
  login can do nothing except replace it.
- `COURTSIDE_BOOTSTRAP_ADMIN_DISPLAY_NAME`: the administrator's first and last name.
- `COURTSIDE_DOMAIN`: the name your members will type. Every supported web ingress requires it so
  Caddy can reject requests for another host.
- For an external SMTP relay: `COURTSIDE_MAIL_RELAY_HOST` from your mail provider,
  `COURTSIDE_MAIL_DOMAIN` for the sender address and `COURTSIDE_MAIL_REPLY_TO`. Add
  `COURTSIDE_MAIL_RELAY_USERNAME` and `COURTSIDE_MAIL_PASSWORD` when the relay requires a login;
  leave both empty for a relay that admits this host without one.
  If the provider caps mail per hour, as shared hosting usually does, set
  `COURTSIDE_MAIL_MAX_PER_HOUR` a little below that cap.

The initial club time zone is `Europe/Berlin`. Change it to the club's IANA zone in the admin
configuration before members create bookings.

### 2. Start the containers

```sh
docker compose up -d
```

In the public Caddy recipes, it obtains a certificate for `COURTSIDE_DOMAIN` on its own, so ports
80 and 443 must reach the host and the name must already point at it. In a forwarded recipe, the
outer ingress owns that certificate. The application has no host port in either case. Public
traffic reaches Caddy, and a same-host outer ingress reaches its loopback-only port.

Use a certificate that every member device trusts. Clicking through a browser warning for an
untrusted certificate chain can leave the application usable while the browser still refuses to
install its service worker. Offline use and automatic update notices then remain unavailable. A
private certificate authority works only after the club installs its root certificate in every
member device's trust store, which makes a publicly trusted certificate the practical default.

Flyway runs the migrations on startup. On an empty account table, startup creates exactly one
enabled local account with the `ADMIN` role. Missing bootstrap values stop startup instead of
leaving an instance that nobody can enter. `docker compose ps` shows the application as `healthy`,
and `docker compose logs -f app` shows it reporting `Started CourtsideApplication`.

### 3. Replace the bootstrap password

Sign in with the bootstrap username and password. The response carries
`X-Courtside-Password-Change-Required: true`; until `PUT /api/account/initial-password` replaces
that password, all other authenticated application operations are forbidden. A successful change
ends the session. After signing in with the new password, remove the three
`COURTSIDE_BOOTSTRAP_ADMIN_*` values from `.env`: once any local account exists, later starts ignore
them and never create, reset or modify an account.

The steps above deliberately use one database credential. Clubs that want to keep schema authority
out of the application process can instead use the optional [separate database identities](#separating-database-identities).

## Verifying what you are about to run

Every release is signed keylessly, so you can prove the image came out of this project's release
workflow and not from someone with a registry token:

```sh
cosign verify \
  --certificate-identity-regexp '^https://github\.com/jegr78/courtside/\.github/workflows/release\.yml@refs/tags/v' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  ghcr.io/jegr78/courtside@sha256:<digest>
```

The image also carries an SBOM and provenance attestation:
`docker buildx imagetools inspect ghcr.io/jegr78/courtside@sha256:<digest> --format '{{ json .SBOM }}'`.

### Running an image built elsewhere

The `custom-image` overlay is the deliberate escape hatch for a fork or a locally built image. Set
`COURTSIDE_CUSTOM_IMAGE_REPOSITORY` to its repository, `COURTSIDE_CUSTOM_IMAGE_DIGEST` to the 64
lowercase hexadecimal characters after `sha256:`, and `COURTSIDE_SOURCE_URL` to the corresponding
source. Then add the overlay when resolving the recipe:

```sh
./recipe.sh files standard --overlay custom-image | paste -sd: -
```

Put that output in `COMPOSE_FILE`. The resolver warns that the Courtside release trust guarantee no
longer applies, and the rendered application carries `org.courtside.image-trust=custom`. With
separate database identities, the setup, migration and application processes all use the same
custom image. Keep `COURTSIDE_IMAGE_DIGEST` set to the archive's value; the explicit overlay
replaces that verified official default. The official cosign identity and archive attestation above
say nothing about the custom image; verify it against the source and provenance of whoever built it.

## Nightly images

Nightly images are for acceptance and testing. They are not releases and are not the digest a
club should put into `COURTSIDE_IMAGE_DIGEST` for normal operation. The moving `nightly` tag names the
last published nightly. Each publication also writes an immutable-looking
`nightly-<yyyymmdd>-<sha7>` tag. Pin that tag together with the resolved digest when an acceptance
installation must keep running the exact candidate it tested:

```sh
docker pull ghcr.io/jegr78/courtside:nightly-<yyyymmdd>-<sha7>@sha256:<digest>
```

Each nightly run that builds and qualifies a new image retains `nightly-deployment-archive` for 14
days. Download it from the run's Artifacts section or with an authenticated GitHub CLI:

```sh
gh run download <run-id> --repo jegr78/courtside \
  --name nightly-deployment-archive --dir ./nightly-deployment
(cd ./nightly-deployment && sha256sum --check *.sha256)
```

The archive version is `<release-core>-nightly.<run-id>`. Its numeric run
identifier gives `update-check` and `update` an unambiguous order. Install only an archive from a
successful `main` run. A branch dispatch retains an artifact for workflow testing, but its manifest
names that branch and the official launcher refuses it.

The registry keeps the seven newest dated nightly tags and their image, signature and attestation
manifests. With daily changes to `main`, that is a seven-day availability window. A day without a
new fully verified commit creates no dated image, so the seven retained publications may span
longer. Failed release-candidate images remain for the same 14 days as their diagnostic workflow
evidence, then the nightly retention run removes their complete manifest closure. A candidate that
reached a versioned release tag remains. `nightly-candidate` is the unqualified staging tag and must
not be deployed.

A direct `nightly image` dispatch on a pull-request branch runs the same package, multi-architecture
image, UAT and image-security jobs against that branch head. It never moves either published nightly
tag. After a commit or rebase, dispatch it again so the recorded run still names the current head.

The nightly workflow signs a digest only after amd64 and arm64 qualification. Verify its distinct
identity before testing it:

```sh
cosign verify \
  --certificate-identity 'https://github.com/jegr78/courtside/.github/workflows/nightly-image.yml@refs/heads/main' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  ghcr.io/jegr78/courtside:nightly
```

Resolve `nightly` to a digest once and use that digest for the whole acceptance run. The moving tag
may advance after the run starts. The repository package must be public before an anonymous
installation can pull it.

## IPv6 egress

The application reaches the internet over IPv4 and, where the host has an IPv6 route, over IPv6 as
well. An address that resolves only to IPv6 needs the second, such as a Miniserver behind a DS-Lite
connection, where the clubhouse has no public IPv4 address. `doctor` asks the host and the
application container for `https://api.pwnedpasswords.com/` over IPv6, the breach-check service the
application has to reach anyway. A host that does not reach it over IPv6 keeps running on IPv4
exactly as before, and `doctor` reports the check as `UNKNOWN`, as it does without `curl` or with
the application stopped. A container that misses the IPv6 its host has is a warning.

With rootful Docker nothing is to be done: the engine gives the `app-egress` network a unique local
IPv6 subnet and translates it to the host's address. In the recipes that publish ports 80 and 443,
the `proxy-egress` network has such a subnet too. Without it Docker would hand every IPv6 visitor to
the proxy under one address, and they would share one sign-in and request limit.

Rootless Docker keeps the containers in a network namespace of its own, and that namespace has no
IPv6 route until rootlesskit runs with `--ipv6` on the pasta network driver. Put this into a drop-in
for the user's `docker.service`, for example `~/.config/systemd/user/docker.service.d/ipv6.conf`,
then run `systemctl --user daemon-reload` and `systemctl --user restart docker`:

```ini
[Service]
Environment=DOCKERD_ROOTLESS_ROOTLESSKIT_NET=pasta
Environment=DOCKERD_ROOTLESS_ROOTLESSKIT_PORT_DRIVER=implicit
Environment=DOCKERD_ROOTLESS_ROOTLESSKIT_FLAGS=--ipv6
```

pasta refuses the default `builtin` port driver, and rootlesskit 3.3.0 still logs the pasta driver as
experimental. The default slirp4netns driver gives the namespace no IPv6 default route, and with its
65520-byte MTU a TLS handshake over IPv6 stalls, so a rootless installation that needs IPv6 moves
to pasta.

Run `courtside doctor` afterwards. Its `ipv6-egress` check passes once the application container
reaches IPv6.

## Plain HTTP clients

The reference proxy redirects only `GET` and `HEAD` requests for known browser routes to the
canonical HTTPS origin. API, management, unknown-method and state-changing requests over plain
HTTP receive a fixed `400` response at Caddy. They are not forwarded and their headers or bodies
are not reflected. Configure API clients with an `https://` base URL before sending credentials or
content; following a redirect cannot make bytes already sent over HTTP confidential.

Caddy's automatic certificate management remains enabled. Only its blanket HTTP redirect is
disabled so the explicit browser-route and refusal policy can run; ACME challenges remain Caddy's
responsibility.

## Without a public IP address

A club with no static address, no server and no budget still needs its instance reachable.
[Tailscale Funnel](https://tailscale.com/kb/1223/funnel) does that: it terminates TLS on a
`*.ts.net` name and forwards to a local port, so no port has to be opened on the router.

The `funnel` recipe publishes Caddy on the host's loopback interface. Funnel forwards to Caddy's
loopback listener, and Caddy remains the only route to the application:

```sh
docker compose up -d
tailscale funnel --bg http://127.0.0.1:${COURTSIDE_PORT:-8080}
```

Funnel owns the public `*.ts.net` certificate. Caddy does not ask an ACME authority for another
certificate in this mode and publishes neither port 80 nor 443. It still applies the same request
size, compression, error and browser-header policy as the public Caddy path.
Funnel supplies `X-Forwarded-Proto: https` after terminating that public connection. Caddy refuses
the request if this signal is missing or names another scheme; it never guesses that an outer HTTP
route was secure.

The application sets `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options:
DENY` and `Referrer-Policy: strict-origin-when-cross-origin` on its own responses. Spring Security
also sets `Strict-Transport-Security` when it sees the HTTPS scheme that Caddy supplies. Caddy
repeats nosniff, frame denial and the referrer policy at the edge. It adds HSTS independently;
`Permissions-Policy` is the only response policy here that comes only from Caddy.

Funnel makes the instance reachable from anywhere in the world, just as a public address does.
Everything in "What this deployment does not solve yet" still applies.

Caddy accepts the outer proxy's client address from private source addresses because Docker turns a
same-host connection to the published loopback port into one from its bridge gateway. The loopback
bind is the public boundary: remote hosts cannot reach the listener. Treat other containers on this
host as part of the same operator-controlled boundary, do not attach them to Courtside's `ingress`
or `host-ingress` networks, and never publish this listener on a public interface. Caddy replaces
the remaining forwarding headers before the application sees them.

The `funnel` recipe is one of four, not a dependency: the project must not depend on one vendor,
and every other recipe works without it.

## Your own HTTPS ingress

The `existing-infrastructure` recipe uses the same loopback Caddy listener as Funnel. Your ingress
runs on the same host, terminates public TLS and forwards to
`http://127.0.0.1:${COURTSIDE_PORT:-8080}`. It must discard client-supplied `Forwarded` and
`X-Forwarded-*` values, write the connecting client's address to `X-Forwarded-For` and preserve the
configured `COURTSIDE_DOMAIN` as the host. It must also set `X-Forwarded-Proto: https`; Caddy refuses
the request otherwise. Caddy accepts that metadata inside the operator-controlled host boundary
described above. It then rewrites what the application receives and applies the common proxy policy.

Do not place the external ingress in front of the application port. The application has no host
port in a supported recipe, so doing that requires an untracked local override and leaves the
tested deployment path.

## The club's own mail server

A member's first password is meant to reach that member and nobody else, which an instance cannot
do without a way to send mail. The reference deployment therefore carries its own MTA,
[Stalwart](https://stalw.art), in the `full-self-hosted` recipe and there under the `mail` profile.

Treat it as separate from whatever the club already uses for its own correspondence. It exists to
send from one address, it holds no member's mailbox, and a club that runs its mail elsewhere keeps
running it there.

```sh
docker compose --profile mail up -d
```

Nothing starts it otherwise. The application sends every credential and every notification through
it, so a member's first password waits until this server delivers. Bring it up when you are ready to
work through the DNS below, not before, a server that starts is not a server whose mail arrives.

### Setting it up without touching a wizard

Stalwart normally asks for its configuration through a setup wizard in the browser. This deployment
does not: `mail/` holds the configuration as two plans in NDJSON, one operation per line,
readable and diffable, and `stalwart-cli apply` loads them. The values that differ between clubs
come from `.env`, so `.env` is the only place any of it is written down.

```sh
docker compose up -d proxy
docker compose --profile mail up -d mail mail-certificate
docker compose --profile mail logs mail-certificate
docker compose --profile mail-setup run --rm mail-bootstrap
docker compose --profile mail restart mail
docker compose --profile mail-setup run --rm mail-configure
docker compose --profile mail up -d --force-recreate mail
docker compose --profile mail up -d mail-reload
```

The proxy comes first because `mail-configure` writes a certificate that points at two files, and
Caddy is what puts them there. Read the helper's log before going on: it says `published the
certificate for <hostname>` once the pair has arrived, and until then there is nothing to point at.
`COURTSIDE_MAIL_HOSTNAME` must resolve to this host by then, or Caddy has no way to prove the name.

Two applies with a restart between them, because the first one answers the questions the wizard
would have asked, hostname, domain, whether to generate DKIM keys, and the server only leaves
setup mode on the next start. The second one loads the listeners, the delivery routes, the
administrator account, the certificate and the account the reloader signs in with, which is why
`mail-reload` starts last: before that apply there is nothing for it to authenticate as.

Before the first command, `.env` needs five values: `COURTSIDE_MAIL_HOSTNAME`,
`COURTSIDE_MAIL_DOMAIN`, `COURTSIDE_MAIL_ADMIN_PASSWORD` for the club's mail administrator,
`COURTSIDE_MAIL_RELOAD_PASSWORD` for the account that loads renewed certificates, and
`COURTSIDE_MAIL_SETUP_PASSWORD` together with
`COURTSIDE_MAIL_RECOVERY_ADMIN=admin:$COURTSIDE_MAIL_SETUP_PASSWORD`, the credential the setup
commands authenticate with while the server has no accounts yet.

**Clear `COURTSIDE_MAIL_RECOVERY_ADMIN` when you are done**, which the last command above picks up.
While it is set the server runs in recovery mode and serves nothing but its admin port: no SMTP, no
mail. It is a way back in, not a setting to leave on.

Three credentials are in play here, and which part of which one is temporary is not obvious:

| Credential | Who it is | How long it lives |
|---|---|---|
| `COURTSIDE_MAIL_SETUP_PASSWORD`, through `COURTSIDE_MAIL_RECOVERY_ADMIN` | The built-in `admin`, which exists only while the recovery variable is set | The account is temporary, the password is not. `mail-bootstrap` and `mail-configure` authenticate as `admin` with it on every run, so keep it, and set the recovery variable back to `admin:${COURTSIDE_MAIL_SETUP_PASSWORD}` whenever you need to run either again. |
| `COURTSIDE_MAIL_ADMIN_PASSWORD` | The club's mail administrator | Permanent. This is who signs in to read the DKIM selector or add a relay route. |
| `COURTSIDE_MAIL_PASSWORD` | The account the instance authenticates as | Permanent, and not an administrator. It is an ordinary account that this deployment gives nothing to read: no IMAP or POP3 listener exists, so submitting is all it can reach. |
| `COURTSIDE_MAIL_RELOAD_PASSWORD` | The account `mail-reload` authenticates as | Permanent, and narrower than any of the others. Its permissions replace what its role would grant with four: signing in, creating the action, reloading TLS certificates, and reading back which certificate the server loaded. It is refused every other administrative call, a sibling reload included. |

Two of those four grant full control of the mail server and both live in `.env` permanently, so
that file is a secret in its own right: give it to the account that runs Compose and to nobody else
(`chmod 600`), and keep it out of whatever backs up the rest of this host in the clear.

Afterwards the mail administrator signs in at `http://127.0.0.1:${COURTSIDE_MAIL_ADMIN_PORT}/`,
over an SSH tunnel if the host is remote, because the port is bound to the loopback interface and
belongs on no public address, as `${COURTSIDE_MAIL_ADMIN_USERNAME}@${COURTSIDE_MAIL_DOMAIN}`.

### What the plans do and do not carry

**The DKIM key is never ours.** The plan declares that the domain manages DKIM automatically; the
server then generates its own key pair on first start and rotates it on its own schedule. Nothing
about your signing key comes from this repository, and the selector to publish is the one the
server shows, which is also why `COURTSIDE_MAIL_DKIM_SELECTOR` in `.env` has to be updated after a
rotation.

**No secret is in them either.** `stalwart-cli snapshot`, which is how these plans were produced,
strips secret values by default. The administrator password is substituted from `.env` when the
plan is rendered, and the rendered copy lives in a volume rather than in the repository.

Two things about the mail container are worth knowing regardless:

- The web interface is not pinned by digest. Stalwart fetches the administration bundle from
  `https://github.com/stalwartlabs/webui/releases/download/v2/webui.zip` at runtime. This moving
  major-release tag can change independently of the image. Stalwart requires WebUI major version 2
  and a compatible minimum server version. The bundle controls mail administration. Its integrity depends on TLS to GitHub and
  the upstream release asset. Courtside supplies no separate checksum.
- **One ACME client, two names.** Caddy is still the only thing here that talks to a certificate
  authority, and it now issues for `COURTSIDE_MAIL_HOSTNAME` as well as `COURTSIDE_DOMAIN`. The
  `mail-certificate` helper copies that one certificate and its key into a volume of its own, which
  the mail server mounts read-only. Caddy's store, which holds a private key for every name it
  manages, is never mounted into the mail server. A renewal is loaded by `mail-reload`, a third
  container that reaches the mail server but cannot read the pair it asks it to load, signing in as
  an account whose permissions are that one reload. The instance hands its mail in under
  `COURTSIDE_MAIL_HOSTNAME` and verifies the chain and that name like any other client, so a relay
  serving the wrong certificate stops the mail rather than receiving it. That name answers on a
  network of its own, joined by the instance and the mail server and by nothing else: an alias
  answers for every container sharing its network. `mail-check` instead uses the delivery network,
  where it can resolve the public record and reach port 25 without receiving a mail-administration
  credential. Stalwart listens on ports 25, 587 and 8080 on every network interface, so every
  container sharing any network with it can reach all three listeners. Network membership limits
  which processes reach the container; SMTP authentication, relay policy and Stalwart's scoped
  administration accounts limit what those processes may do. The application and `mail-check`
  receive no administration credential. MTA-STS and DANE remain out of scope.

The remaining Compose networks separate database, reverse-proxy, mail administration and mail
delivery reachability. The application and proxy each also have a single-member egress network:
the application still needs operator-selected SMTP and telemetry targets plus the fixed production
password-range service, while Caddy needs ACME. Separated identities on an external database add
`database-egress`, which carries the setup and migration processes to the operator's host and admits
nothing else. Those networks preserve outbound routing rather than opening one component to another.
`database-egress` is the only one of those with two members, and they are the setup and migration
processes, which `docker compose up` never runs at the same time.

### The certificate the mail server serves

Three containers and one certificate. Caddy obtains it for `COURTSIDE_MAIL_HOSTNAME` and renews it,
`mail-certificate` publishes each new pair into the `mail-tls` volume, and `mail-reload` asks the
mail server to load what has been published. The reloader then connects to the submission listener
and verifies what it actually serves. No
container does two of those jobs, which is what keeps a compromise of any one of them from being a
compromise of the key.

**Where the pair lives, and who can open it.** Caddy's store holds a private key for every name it
manages and is mounted into `mail-certificate` read-only and into nothing else. The helper writes
one certificate and one key into `mail-tls` as root with `umask 027`, in the group the mail server
runs as, so the mail server can read that pair and nothing in the store it came from.
`mail-reload`, the container that asks for the load, runs as a user outside that group: it mounts
the same volume read-only and still cannot open what it points at. The pair is published under
`versions/<digest of the pair>` and `current` is a symlink, because two files cannot be renamed at
once and a mail server reading half a swap would serve a key that does not match its certificate.
The volume also holds a world-readable SHA-256 fingerprint of the public leaf certificate for each
retained version. It never makes the certificate or key readable to `mail-reload`. The reloader
uses this metadata to distinguish a successful handover from a reload that Stalwart accepted
without changing its listener.

**A renewal reaches the listener with nobody present.** Caddy renews at a third of the lifetime
remaining. `mail-certificate` watches the store and publishes within seconds of a renewal landing;
`mail-reload` watches `current` and reloads on the swap. It also re-reads what the server holds
every `COURTSIDE_MAIL_CERTIFICATE_CHECK_INTERVAL` seconds, an hour by default, because a
certificate nobody renews expires quietly between two swaps, and no swap would ever wake anything.
An hour is therefore the worst case for noticing a problem that arrives without a swap, and the
best case for a renewal is seconds.

Both containers write their current state into `/tmp/health`, which is what their healthcheck reads,
so `docker compose ps` is the live signal and `docker compose logs` is the history. They log a state
only when it *changes*: a green run says one line and then stays quiet for weeks. The absence of
recent output is the normal condition, not a stalled container.

```sh
docker compose --profile mail ps mail-certificate mail-reload
docker compose --profile mail logs --tail 20 mail-certificate mail-reload
```

Steady state is `the mail server has the certificate the proxy issued for <hostname>` from
the helper and `the mail server serves the certificate the proxy issued for <hostname>` from the
reloader. Both are `ok` lines, and both are what an unhealthy container has stopped saying.

The JMAP read-back first checks that exactly one certificate is loaded, that it names
`COURTSIDE_MAIL_HOSTNAME`, that its lifetime is under 400 days and that more than a sixth of that
lifetime is left. The reloader then performs SMTP STARTTLS with normal chain and hostname
validation and compares the served leaf with the publisher's fingerprint. A server accepting the
reload request is therefore not enough to become healthy. The sixth is
`COURTSIDE_MAIL_CERTIFICATE_REMAINING_SHARE`, and it is deliberately later than Caddy's own renewal
point: by the time it fires, a renewal has had a full window of its own to fail in first.

**Reading what the mail server is actually serving.** The instance hands its mail to the submission
port over the internal network, and a receiver reaches port 25 from outside. Both listeners present
the same pair. Substitute your own `COURTSIDE_MAIL_HOSTNAME` for `courts.example.org`:

```sh
name=courts.example.org
docker compose --profile mail exec -e NAME="$name" mail sh -c \
  'openssl s_client -starttls smtp -connect "$NAME:587" -verify_hostname "$NAME" \
     -verify_return_error </dev/null 2>&1 | grep "^Verify return code"'
openssl s_client -starttls smtp -connect "$name:25" </dev/null 2>/dev/null \
  | openssl x509 -noout -issuer -dates -ext subjectAltName
```

`Verify return code: 0 (ok)` is the answer, and it is the question the instance asks before it
hands over a message: chain and name, both, against a public trust store. Anything else names the
disagreement, `62` is a certificate that does not carry this name, `20` a chain that does not reach
a known authority, `18` a self-signed one. The second command prints who issued the certificate,
which names it carries and when it runs out, which is what to compare against a `close to expiry`
line in the log. Ask it for the names and not for the subject: Caddy leaves the subject empty and
puts the name in the certificate's `subjectAltName`, so `-subject` prints an empty line.

None of this needs a password and none of it prints one. Reading what the server serves is not
reading the key it serves it with, and no command in this file does the second.

### When the certificate stops arriving

Every state below is one a container writes into its health file, so it is what `docker compose ps`
turns unhealthy and what the log names once, when it starts. Read it there first: the message says
which of the three jobs stopped, and none of these is repaired by deleting a volume.

Nothing has to be restarted afterwards either. `mail-certificate` reacts to the store and
`mail-reload` to the swap, so fixing the cause is the whole procedure, and the next line in the log
is the confirmation.

| What `mail-certificate` says | What it means, and what to do |
|---|---|
| `no certificate for <hostname> in the proxy's store yet` | Caddy has not issued for this name. It is the normal state for a minute after the first start, and a lasting one when `COURTSIDE_MAIL_HOSTNAME` does not resolve to this host or port 80 is closed to the authority. Read `docker compose logs proxy`. |
| `cannot write into <target>, so nothing can be handed over` | The `mail-tls` volume is not writable by the helper. It runs as `0:2000`; a volume restored from a backup with other ownership is the usual cause. |
| `cannot copy the pair for <hostname> out of the proxy's store` | The store was readable a moment ago and is not now, or the host ran out of disk. |
| `the pair for <hostname> is incomplete or mismatched, so the published one stays` | Caddy could not validate the pair: a half-written renewal, or a key that does not match its certificate. The published pair is untouched and the mail server keeps serving it, so this is a warning and not an outage. It clears itself when the renewal completes. |
| `cannot name the new version under <target>` | Same volume, same causes as the write failure above. |
| `cannot retain the public fingerprint for <hostname>` | The pair was valid, but the helper could not write its non-secret fingerprint. It removes the new version instead of publishing something the reloader cannot identify. |
| `the published version for <hostname> no longer matches its contents` | An existing volume names a pair by a digest that no longer matches its files. Restore the volume from a consistent backup or let Caddy publish a new pair. The helper will not create trusted metadata for altered contents. |
| `cannot swap <target>/current, so the mail server still reads the pair before this one` | The new pair is on disk but the symlink could not be replaced. The mail server goes on serving the previous one, which is valid until it is not. |

| What `mail-reload` says | What it means, and what to do |
|---|---|
| `the certificate helper has published no pair for <hostname> yet` | `mail-reload` started before `mail-certificate` got anywhere. Look at the helper, not at this. |
| `the mail server answered the reload request with <status>` | `401` is a credential the server does not accept: `COURTSIDE_MAIL_RELOAD_PASSWORD` was changed in `.env` without `mail-configure` being run again, or the server was left in recovery mode, where that account does not exist. No status at all is an admin port that did not answer. |
| `the mail server refused the reload: <reason>` | `forbidden` is the reload account missing the permission to reload, which leaves the listener serving the pair it already had. `validationFailed` is a pair the server read and could not parse, and **it is the one state with a consequence beyond the certificate**, see below. |
| `the mail server answered with <status> when asked what it loaded` | The reload was accepted and the read-back was not. Same causes as the request failure above. |
| `the mail server holds more than one certificate, so this cannot say which it checked` | Somebody added a second certificate through the admin interface. The reloader refuses to guess which one the listener uses; remove the other. |
| `the mail server loaded a certificate that does not name <hostname>` | The listener is serving something else entirely. Compare it with the second command above. |
| `the mail server did not say how long the certificate for <hostname> is valid` | The read-back came back without usable dates, which a Stalwart upgrade that changed the answer's shape would do. |
| `the mail server serves a certificate it made itself and not the one the proxy issued` | The fallback. The server refused a load at some point and generated its own certificate, valid far beyond any authority's 400 days. Repair the pair and the next reload replaces it. |
| `the certificate for <hostname> is close to expiry, so the proxy stopped renewing it` | Less than a sixth of the lifetime is left, so Caddy's renewal at a third has already failed once without anybody looking. This is the line that arrives before an outage rather than after it, and on a ninety-day certificate it arrives about a fortnight ahead: read `docker compose logs proxy` while the certificate is still valid. The renewal fails for the reasons the first issuance would have: `COURTSIDE_MAIL_HOSTNAME` no longer resolves to this host, something closed port 80 or 443 in front of the proxy, or the authority is refusing the name. Caddy keeps retrying on its own, so the fix is the cause and never a restart. |
| `the certificate helper published an invalid version name` | `current` no longer points to the 64-character digest created by the helper. Treat the volume as inconsistent and restore it from a known-good backup. The reloader refuses the name before using it as a metadata path. |
| `the mail listener did not present a certificate trusted for <hostname>` | The submission listener's chain or hostname validation failed. Read the listener with the command above. A reload response cannot override this failure. |
| `the configured mail listener did not offer STARTTLS` | Port 587 answered as another protocol or Stalwart no longer offers transport security there. Check the listener plan before changing the reloader. |
| `the served leaf fingerprint does not match the published certificate` | Stalwart accepted the reload but kept or served another certificate. The helper has already published a valid pair. Read the mail server logs and compare `current` with the listener before attempting another issuance. |

**A pair the mail server cannot parse is the state that reaches members.** Stalwart does not keep
the pair it had when it refuses a load: the listener falls back to a certificate it generated
itself, the instance refuses to authenticate a relay it cannot verify, and every credential and
notification settles `FAILED` in the admin message list. Repairing the pair does not resend them.
The events still outstanding are replayed when `app` restarts, and a credential the instance sends
again is a new one, because the first exists only as a hash. Anything older than that is re-issued
from the roster, where sending an account new credentials is one action.

Reissuing the certificate itself is the last thing to reach for, not the first. Removing Caddy's
store makes it obtain a new one, and Let's Encrypt issues at most five certificates for the same
name per week and refuses a name whose validation has failed five times in an hour. A loop that
keeps recreating the container spends both quietly and leaves the name unissuable for days, which
is a longer outage than the one it was trying to fix. Read the log to the end first.

### What DNS has to say before anyone believes this server

Six records, all published by you, none of them optional if the mail is to arrive:

| Record | Where | Why |
|---|---|---|
| `A` / `AAAA` | `COURTSIDE_MAIL_HOSTNAME` | The address the server sends from. |
| `PTR` | that address, **at your hosting provider only** | Receivers reject a host whose reverse name disagrees with its forward one. |
| `MX` | `COURTSIDE_MAIL_DOMAIN` | Where bounces and DMARC reports come back to. |
| `SPF`, a `TXT` record | `COURTSIDE_MAIL_DOMAIN` | Names this host as allowed to send, ending in `-all`. `mail-check` reads the sender mechanisms and never the `all` at the end, so `+all`, which authorises the whole internet to send as your domain, passes it. |
| `DKIM`, a `TXT` record | `<selector>._domainkey.<domain>` | The public half of the key Stalwart signs with. |
| `DMARC`, a `TXT` record | `_dmarc.<domain>` | What a receiver should do when the first two disagree. |

Three of them have a catch that costs an evening if nobody says it first:

- **`PTR` is not yours to publish.** It lives in the reverse zone of whoever owns the address, which
  is your hosting provider, a field in their control panel, or a support request, and some ask why.
  A missing or generic reverse name is the single most common reason a small machine's mail is
  refused outright rather than filed as spam, and no amount of SPF and DKIM makes up for it.
- **`DKIM` names a selector you do not choose.** Stalwart generates its own key and shows the
  selector in the admin interface; `COURTSIDE_MAIL_DKIM_SELECTOR` follows it rather than setting it.
  The key lives in the `mail-data` volume with everything else the server stores, so losing that
  volume means a new key, a new selector and a new record, see the backup section below. The
  selector also changes on its own every 90 days, and this deployment publishes DNS by hand:
  after a rotation the server signs with a new selector while `.env` and DNS still describe the
  retired one, and `mail-check` reports `ok` for a record nothing signs with any more. Read the
  selector out of the admin interface, not out of the last green check.
- **`DMARC` is a policy, and starting strict punishes you, not a forger.** Publish
  `v=DMARC1; p=none; rua=mailto:<a mailbox you read>` first, a mailbox somebody opens, not an
  address at this instance, which receives reports and has nobody to read them. Leave it there long
  enough to read what it brings, and tighten to `p=quarantine` and then `p=reject` once they show
  your own mail passing. `mail-check` asks only whether a `v=DMARC1` record is there and never
  which policy it carries, because which policy is right is a question about your domain and not
  about this deployment.

A seventh thing is not DNS and is the one that most often ends the exercise: **most hosting
providers block outbound port 25** until you ask them to unblock it, and some never will. Find out
before a member depends on it rather than after, `mail-check` below opens a connection to a public
MX and tells you in one line, and it costs nothing to run on the day the instance is installed.

If the answer is no, the mail still has somewhere to go: give the server a relay host under
*MTA → Outbound → Routes* in the admin interface, the club's provider, or any server that will
accept authenticated submission, and point the outbound routing strategy at it. That route lives
in the interface and **no environment variable carries it**. `COURTSIDE_MAIL_RELAY_HOST` is a
different hop, the one the application uses to hand a message to this server. Delivery straight to
the recipient is what this deployment does by default, not what it requires.

### Port 25 is public, and a host firewall will not change that

`25:25` binds every interface. That is what an MTA is for, but it is also the one published port in
`compose.stalwart.yaml` that is not pinned to `127.0.0.1`, and Docker installs its forwarding rules ahead of
`ufw` or `nftables`, a host firewall rule will not close it. If you need it restricted, do it in
your provider's security groups or in Stalwart's own configuration.

Inbound port 25 is here so that bounces and DMARC reports arrive at all. What to do with them,
read them, forward them, act on them, has no answer in this deployment yet.

**Everything else stays off the public interface, and that is deliberate.** Submission, IMAP and
POP3 have no published port at all: the application reaches submission over the compose network, and
nobody holds a mailbox here to collect. The admin interface is published on `127.0.0.1` only. Port
25 is this server's entire public surface, and the only thing that changes that is a port added to
`compose.stalwart.yaml`.

### Checking all of it at once

```sh
docker compose --profile mail-check run --rm mail-check
```

Every record it names, `PTR`, `MX`, `SPF`, `DKIM` and `DMARC`, is a row in the table above, in
the same word, so a failing line says which row to go back to.

That resolves every record above, compares each address's reverse name against the forward one,
opens a connection to a public MX to see whether outbound 25 leaves the host, and asks the mail
server to relay a message for a foreign domain, the one state in which a mail
server harms people who are not its members. One line per check, non-zero exit if any failed, so it
also works as a cron job that tells you the day a record expires.

The outbound probe contacts a third party by default. `COURTSIDE_MAIL_OUTBOUND_PROBE` points it
somewhere else if you would rather it did not, and `COURTSIDE_MAIL_RELAY_PROBE` names the foreign
domain the relay test asks about.

### Proving it works before a member depends on it

The Courtside repository's own `courtside.mail-smoke` check, which does not run from this archive,
brings the same mail server up on a scratch Compose project, renders and applies these same plans,
and hands it a message over the submission port the way the application will, authenticated, over
STARTTLS, then reads that message back out of a local sink. Before that it offers the same server
somebody else's mail on port 25, unauthenticated and with the transcript `mail-check.sh` sends, and
requires it to refuse: an open relay is the one state in which an instance harms people who are not
its members, and it is not a state anybody should have to take on trust. It tears the project down
afterwards and needs Docker and `openssl`. The `mail smoke` workflow in that repository runs it
whenever anything under `mail/` or in the application's mail path changes, so the configuration a
club applies is configuration that has been applied.

One thing the run does differently on purpose: its Caddy issues from a local authority rather than
from Let's Encrypt, because a smoke world has no public name to prove. Everything after that is the
shipped path, the same site block, the same helper, the same volume, so the certificate the run's
mail server presents arrived the way yours does.

### The test that counts is a message that arrived somewhere else

Everything above happens on your own machine and can pass while the receiving world still refuses
you. Send one real message to a mailbox you hold at a large provider. Add a person to the roster
with that address, give them an account, issue their credential, and deactivate the account once
the message has been read.

**Not your own administrator account.** Issuing a credential replaces that account's password
immediately and ends its sessions, and the instance can only see that it handed the message to this
server, which is the very thing under test. If it is then refused out there, the password is gone,
and an instance whose only administrator is locked out has no way back that does not go through the
database.

Open the received message and read its full source. The header to find is
`Authentication-Results`, written by the receiver and not by you:

```text
Authentication-Results: mx.example.com;
       dkim=pass header.i=@courts.example.org;
       spf=pass smtp.mailfrom=courts.example.org;
       dmarc=pass header.from=courts.example.org
```

**Three passes, in one message, at a receiver you do not run.** That is the state a member's first
password depends on, and nothing short of it proves you are there. If one of them says `fail` or
`none`, the record it names is the one to go back to; if the message never arrived at all, the
answer is usually the reverse name or outbound port 25 rather than anything in this file.

### Back up the mail volumes too

The CLI recovery unit captures both mail volumes during one controlled Stalwart interruption.
`mail-config` holds one small file naming where the store lives, and **`mail-data` is the store**,
the private DKIM key, every account and its credentials. Losing it means generating a new key and
publishing a new selector; leaking it means somebody can sign mail as your domain until you notice.
Treat the whole recovery unit as a secret and verify its restore before depending on it.

### When the mail administrator password is lost

Set `COURTSIDE_MAIL_RECOVERY_ADMIN` to `admin:${COURTSIDE_MAIL_SETUP_PASSWORD}` and restart the
`mail` service, then sign in as `admin`. The setup commands read that one variable, so choosing any
other password means they can no longer authenticate. An installation managed by the `courtside`
launcher keeps `.env` without interpolation, so write the setup password itself after `admin:` there.
`courtside doctor` fails its `mail-recovery` check when either value starts with `_`, `$` or `{`.

**The server stops accepting and delivering mail while that variable is set**, it runs in recovery
mode and serves only its admin port. Clear it and recreate the container once you are back in.

To change the administrator password instead, run `courtside rotate-secret mail-admin --yes`. The
flow renders and applies the new account plan before it accepts the local value.


## Encrypting the connection to the database

By default the application reaches PostgreSQL over the compose network with whatever the driver
chooses, which is `prefer`: encrypted when the database offers it, verified never. No database port
is published and the network is private to the compose project, so on a single host that is the
whole story. It stops being the whole story when the database is somewhere else.

`COURTSIDE_DB_TLS_MODE` names what the connection guarantees.

| Mode | What it means |
|---|---|
| `prefer` | The default. Courtside configures nothing and the driver encrypts opportunistically without checking who answered. |
| `disable` | No encryption, stated rather than assumed. |
| `verify-full` | Encryption is required, the certificate must chain to the authority you configure, and it must name the host the connection URL names. |

### What each side owns

Courtside owns the inputs and what they enforce: it reads your authority file, refuses to start when
that file is missing, unreadable or holds no certificate, refuses to start when the connection URL
or the pool carries something that would decide the transport instead, and turns an unknown,
expired, not-yet-valid or wrong-name certificate into a sentence rather than a stack trace.

You own the rest: which authority issues the certificate, how it is issued, where the private key
lives, how long it is valid, when it is renewed, how it is revoked and what you do when it is lost.
Courtside ships no authority and generates no production key material.

There are two overlays, because the application requiring a certificate and this deployment's own
database serving one are separate decisions.

### Requiring a verified connection

`compose.database-tls.yaml` mounts your authority into the application read-only and pins the mode.
Name the directory that holds it in `.env`, and call the file inside it `authority.pem`:

```
COURTSIDE_DB_TLS_AUTHORITY=/srv/courtside/tls/authority
```

A directory rather than the file itself, because a bind mount of a single file pins the inode it had
when the container started: renewal that writes a new file and renames it over the old one, which
is what most renewal does, would leave the container reading the file it first saw.

Put nothing else in that directory. The application container can read everything it holds, and the
one thing the application needs is the authority. A private key kept beside it, the database's
own, for instance, would be readable by whatever a flaw in the application can be made to read,
and whoever holds the database's key can be the database.

```bash
./recipe.sh files existing-infrastructure --overlay database-tls | paste -sd: -
docker compose up -d
```

That is the application's side of a database somewhere else. The `existing-infrastructure` recipe
points the application at that host through `COURTSIDE_DATABASE_URL`,
`COURTSIDE_DATABASE_USERNAME` and `COURTSIDE_DATABASE_PASSWORD` and runs no `db` service of its own;
with `compose.database-identities.yaml` the URL is the only one of the three it reads. The
certificate that host serves has to name the host the URL names.

Do not put an `ssl` or `gssEncMode` argument, or a `service` name, in that URL, and do not set one
as a driver property on the pool. Each decides the transport behind the verification, a URL
argument beats the pool's own configuration, a service name pulls in a file of properties, and GSS
encryption is negotiated before TLS is, so the application refuses to start rather than let one
quietly undo it.

### Making this deployment's own database serve one

`compose.database-tls-local.yaml` adds the server side. Issue a certificate whose subject
alternative name includes `DNS:db`, `db` is the name the application connects to on the compose
network, and `verify-full` checks exactly that name. Name the pair in `.env`:

```
COURTSIDE_DB_TLS_CERTIFICATE=/srv/courtside/tls/server/server.crt
COURTSIDE_DB_TLS_KEY=/srv/courtside/tls/server/server.key
```

```bash
./recipe.sh files standard --overlay database-tls --overlay database-tls-local | paste -sd: -
docker compose up -d
```

Both files are mounted read-only, and the overlay installs the key where only root writes under the
ownership PostgreSQL insists on. Keep the key at `0600` on the host, outside the directory the
application mounts; nothing but the database ever needs to read it.

### Renewal

Replacing `authority.pem` inside that directory takes effect for the next connection the pool opens,
without a restart; connections already open keep running until the pool recycles them. A refusal
after a replacement is a refusal, never a fallback to plaintext. Replacing the database's own
certificate and key means restarting the `db` service, because the server reads them once at start.

A certificate that expires while the instance is running is not diagnosed the way one that is wrong
at startup is. The diagnosis is written when the application starts; a pool that later fails to
reconnect reports the driver's own error in the log.

## Separating database identities

The standard deployment remains supported and needs only `POSTGRES_PASSWORD`. The optional
`compose.database-identities.yaml` overlay instead gives three processes different credentials:

| Process | Authority |
|---|---|
| `database-setup` | Creates and reconciles the two bounded roles, installs the required PostgreSQL extension, and owns grants. It receives the database owner's credential. |
| `database-migrate` | Owns the application schema and runs Flyway. It cannot create roles or databases. |
| `app` | Reads and changes application rows and obtains generated values from sequences. It cannot reposition sequences or create or alter schema, roles, databases, or grants. Flyway and JDBC session schema initialization are disabled in this process. |

The owner does not have to be a superuser. It has to own the database and be allowed to create
roles. If the migration or runtime role already exists and the owner did not create it, the owner
also needs ADMIN OPTION on that role, every attribute the role holds, such as `CREATEDB` or
`BYPASSRLS`, and the privileges of any role that granted it a membership: setup removes those
attributes and memberships, and PostgreSQL lets only a role that has an attribute, or acts for the
grantor, remove it. Setup refuses rather than leaving one behind. It makes the owner a member of the
migration role so it can hand the schema over, and it sets passwords as SCRAM verifiers, so a server
that logs statements never records one.

The launcher does the following for a bundled database selected with `overlays=database-identities`.
It creates the three files under `secrets/` with mode `0644`, because the setup, migration and
database processes read them under user ids of their own. The directory above them stays `0700`, so no
other account on the host reaches them, and `doctor` accepts exactly these modes. `reconfigure` adds
the overlay to a standard installation: the existing `courtside` role becomes the owner and keeps its
password. A bundled database does not return to the shared credential afterwards. `rotate-secret`
replaces `database-owner`, `database-migration` or `database-runtime` and proves the new password with
the process that uses it. The rest of this section describes the same steps without the launcher.

Create three files outside the checkout, each containing exactly one password and an optional final
line ending. Keep access as narrow as possible while ensuring that the container process can read
its mounted file: the Courtside image runs as numeric UID `10001`, while the PostgreSQL image reads
the owner file during initialization. On Linux, account for those container identities in the file
owner, group, or ACL instead of relying only on the account that invokes Compose. Point
`COURTSIDE_DB_OWNER_PASSWORD_FILE`, `COURTSIDE_DB_MIGRATION_PASSWORD_FILE`, and
`COURTSIDE_DB_RUNTIME_PASSWORD_FILE` at them. The files are mounted read-only into only the
processes that need them; their contents are neither Compose environment values nor image layers.
Role names default to `courtside_owner`, `courtside_migration`, and `courtside_runtime` and may be
changed with the corresponding `*_USERNAME` variables.

For a new volume, leave `POSTGRES_PASSWORD` empty and start the overlay:

```sh
./recipe.sh files standard --overlay database-identities | paste -sd: -
docker compose up -d
```

PostgreSQL initializes the owner from its password file. Compose then waits for setup and migration
to finish successfully before it starts the application. A missing, multiline, stale, or unreadable
file stops the responsible one-shot process; it never makes the application fall back to the shared
credential.

To adopt the overlay on an existing standard deployment, first make a qualified backup. Set
`COURTSIDE_DB_OWNER_USERNAME=courtside`, put the existing `POSTGRES_PASSWORD` value in the owner
file, remove `POSTGRES_PASSWORD` from `.env`, resolve the recipe again with
`--overlay database-identities`, replace the `COMPOSE_FILE` value with its output, and start it. The
resolver places the overlay where its reset of the shared credential survives the other components,
which a hand-written order does not. Setup transfers existing application objects to the migration
role and reconciles the runtime grants before Flyway runs.

To replace a migration or runtime credential, atomically replace its host file, then recreate the
affected one-shot processes and application:

```sh
docker compose run --rm database-setup
docker compose run --rm database-migrate
docker compose up -d --force-recreate app
```

The old password is refused as soon as setup commits. Recreating the application is deliberate: a
single-file bind mount otherwise keeps the inode it first saw. A database backup contains schema and
data, not PostgreSQL roles or their passwords, so restore the archive into an already provisioned
target and run setup again; do not restore retired credential files with it.

The database TLS and identity overlays are independent. To use both, name both with `--overlay`;
`recipe.sh` lists the identity overlay before `compose.database-tls.yaml`, and all three processes
then mount the same trust anchor, while retaining separate credentials. They do not share the
policy: `compose.database-tls.yaml` sets `verify-full` on the application alone, and setup and
migration read `COURTSIDE_DB_TLS_MODE`, which defaults to `prefer`. Set it to `verify-full` in
`.env` to hold the owner and migration credentials to the same transport.

Courtside owns these inputs, minimum grants, refusal behavior, and the one-shot setup and migration
commands. The operator owns creation and storage of the files, rotation timing, revocation,
destruction, database-owner recovery, and any vault or certificate infrastructure. None of those
systems, a second approver, or this optional overlay is required for normal operation.

### With a database somewhere else

Everything above about the three credentials, their files and their rotation holds here too. What
does not is the bundled database itself: this recipe runs no PostgreSQL container, so nothing
initializes the owner from its password file and `POSTGRES_PASSWORD` has no meaning. The overlay
resolves on `existing-infrastructure`:

```sh
./recipe.sh files existing-infrastructure --overlay database-identities | paste -sd: -
docker compose up -d
```

`COURTSIDE_DATABASE_USERNAME` and `COURTSIDE_DATABASE_PASSWORD` are then neither needed nor read:
the three password files replace that one shared credential, and setup connects as the role
`COURTSIDE_DB_OWNER_USERNAME` names. Set that variable. Its default `courtside_owner` is a name no
provider hands out, and setup cannot authenticate as a role that does not exist. The role is one the
database provider gave the club. It has to own the database and be allowed to create roles, and it
does not have to be a superuser, which is what makes this usable on a managed PostgreSQL.
`COURTSIDE_DATABASE_URL` still names the host.

Give Courtside a database of its own. Setup hands schema `public`, every relation in it and every
function it did not get from an extension to the migration role, and revokes `CREATE` there from
`PUBLIC`, so another application sharing that database would lose the rights to its own objects. It
also revokes `CREATE` and `TEMPORARY` on the database from `PUBLIC`, which stops a job that only ever
needed a temporary table. Roles are not database-scoped: a role already named
`COURTSIDE_DB_MIGRATION_USERNAME` or `COURTSIDE_DB_RUNTIME_USERNAME` anywhere in the cluster is the
one setup reconciles, and it loses its memberships and its password to that. Pick names nothing else
in the cluster uses.

Setup and migration reach that host over an egress network of their own. Nothing else joins it, and
they never join the internal one, which this recipe does not create because it runs no database.

A database the deployment does not own is worth verifying, so combine it with the `database-tls`
overlay. Read what the two overlays being independent means above before you do; the policy is not
shared.

## Encrypting the connection between the proxy and the application

By default the reverse proxy reaches the application over plain HTTP on the compose network. The
application has no host port; only Caddy and the application share the private `ingress` network.
On a single host that is the whole story. It stops being the whole story when the proxy and the
application are not on the same one.

`compose.app-tls.yaml` turns that hop into TLS on both ends at once. The application serves the
certificate you supply, and the proxy dials it over TLS trusting nothing but the authority you name:
an application that authority does not vouch for is refused with a bad gateway, never retried in
plain text.

### What each side owns

Courtside owns the inputs and what they enforce: it refuses to start when the certificate or the key
is missing, unreadable, holds what the other one should, has expired or is not valid yet, or is
protected by a password it is given no way to open, and when Spring's own `server.ssl` configuration
would decide what is served instead. An expired certificate and one whose period has not begun are
told apart, because renewing and fixing a clock are different repairs. The name on the certificate
is checked by the proxy that dials it, so a certificate issued for another name shows as a refused
hop rather than a refused start. One setting drives both ends, so the application and the proxy
cannot disagree about which the hop is.

You own the rest: which authority issues the certificate, how it is issued, where the private key
lives, how long it is valid, when it is renewed, how it is revoked and what you do when it is lost.
Courtside ships no authority and generates no production key material.

### Turning it on

Issue a certificate whose subject alternative name includes `DNS:app`, `app` is the name the proxy
dials on the compose network, and that name is checked. Name the directory holding the pair and the
authority file itself in `.env`:

```
COURTSIDE_APP_TLS_MATERIAL=/srv/courtside/tls/app
COURTSIDE_APP_TLS_AUTHORITY=/srv/courtside/tls/app-authority/authority.pem
```

The directory holds `server.crt` and `server.key`. The authority is named as the one file it is and
mounted as that file, so a directory you happened to keep the key in cannot hand that key to the
proxy along with what it has to trust, and a key readable by whatever a flaw in the proxy can be
made to read is a key somebody else can serve with.

The image runs as `10001:10001`, and nothing in the overlay changes ownership, so the key has to be
readable by that account on the host: `chown 10001:10001 server.key` and `chmod 0600 server.key`.
Making it world-readable instead is the shortcut this paragraph exists to prevent.

```bash
./recipe.sh files standard --overlay app-tls | paste -sd: -
docker compose up -d
```

The application's own health probe then verifies its certificate against that same authority, so a
pair that does not match reports an unhealthy application rather than a bad gateway.

The public or loopback Caddy listener does not change. This overlay protects only the internal hop
from Caddy to `app:8080`; nothing publishes the application port on the host.

### Renewal

Replacing the certificate or the key takes effect when the application restarts, and replacing the
authority when the proxy restarts; both read their material once at start. The pair is mounted as a
directory rather than as two files, because a bind mount of a single file pins the inode it had when
the container started, and renewal that writes a new file and renames it over the old one would
leave a running container reading the file it first saw. The authority is mounted as a file because
it is one, and because a restart resolves the path again.

## Environment variables

These are a published surface: renaming one is a breaking change, and every optional variable has a
default.

| Variable | Default | Meaning |
|---|---|---|
| `COURTSIDE_IMAGE_DIGEST` | *required* | The 64 lowercase hexadecimal characters after `sha256:` in the archive manifest's image. The official repository and algorithm are fixed in the Compose files; an explicit custom-image overlay may replace this default. |
| `COURTSIDE_CUSTOM_IMAGE_REPOSITORY` | *required with `compose.custom-image.yaml`* | Image repository for a fork or local build. Selecting it removes the official release trust guarantee and requires `COURTSIDE_SOURCE_URL` to name that image's source. |
| `COURTSIDE_CUSTOM_IMAGE_DIGEST` | *required with `compose.custom-image.yaml`* | The custom image digest's 64 lowercase hexadecimal characters. The model fixes the `sha256:` algorithm, so this cannot become a moving tag. |
| `POSTGRES_PASSWORD` | *required without `compose.database-identities.yaml`* | Shared database password used by the standard deployment only. Leave it empty when the identity overlay supplies file-backed credentials. |
| `COURTSIDE_DATABASE_VOLUME` | *generated by the launcher* | Exact named volume holding bundled PostgreSQL 19 data. `init` sets it for a new cluster, and a PostgreSQL major update sets it only after restoring the verified backup into that target. Do not edit it independently. |
| `COURTSIDE_DB_OWNER_USERNAME` | `courtside_owner` | Setup role used by `compose.database-identities.yaml`. On an existing standard volume, set this to `courtside`. With an external database the role has to exist already, so the default is almost never right; that combination refuses to resolve until you set this. |
| `COURTSIDE_DB_OWNER_PASSWORD_FILE` | *required with `compose.database-identities.yaml`* | Host path to the current database-owner password file. It is mounted into the setup process, and into PostgreSQL where this deployment runs one. |
| `COURTSIDE_DB_MIGRATION_USERNAME` | `courtside_migration` | Role used only by the one-shot Flyway process. |
| `COURTSIDE_DB_MIGRATION_PASSWORD_FILE` | *required with `compose.database-identities.yaml`* | Host path to the migration role's password file. |
| `COURTSIDE_DB_RUNTIME_USERNAME` | `courtside_runtime` | Bounded role used by the running application. |
| `COURTSIDE_DB_RUNTIME_PASSWORD_FILE` | *required with `compose.database-identities.yaml`* | Host path to the runtime role's password file. |
| `COURTSIDE_DB_LOCK_TIMEOUT` | `5s` | Maximum time a database operation waits for a conflicting row or advisory lock. A refusal is returned as a retryable `503`; increase this only after diagnosing legitimate contention. Accepted range: `1s` to `1m`. |
| `COURTSIDE_DB_REPORT_TRANSACTION_TIMEOUT` | `120s` | How long one statistics, export, subject-access or import request may keep its database transaction open. These paths read or write whole periods and rosters, so they state a longer deadline than other requests. |
| `COURTSIDE_DB_REQUEST_TRANSACTION_TIMEOUT` | `30s` | How long any other request may keep its database transaction open. A transaction past it is rolled back and answered `503` `urn:courtside:error:transaction-timeout`; startup, scheduled and mail work is not held to it. |
| `COURTSIDE_DB_STATEMENT_TIMEOUT` | `15s` | Longest single statement on any application connection, enforced by PostgreSQL. A cancelled statement rolls its transaction back and a request receives `503` `urn:courtside:error:statement-timeout`. |
| `COURTSIDE_DB_TLS_MODE` | `prefer` | What the connection to PostgreSQL guarantees: `prefer`, `disable` or `verify-full`. See *Encrypting the connection to the database*. |
| `COURTSIDE_DB_TLS_AUTHORITY` | *required with `compose.database-tls.yaml`* | Host directory holding `authority.pem`, the certificate authority that issued the database's certificate, and nothing else. The application container reads everything in it. |
| `COURTSIDE_DB_TLS_ROOT_CERTIFICATE` | *unset* | Path **inside the container** to that authority certificate. `compose.database-tls.yaml` sets it to `/etc/courtside/database-tls/authority.pem`; set it yourself only when running the image without that overlay. |
| `COURTSIDE_DB_TLS_CERTIFICATE` | *required with `compose.database-tls-local.yaml`* | Host path to the certificate this deployment's own database serves. Its subject alternative name has to include `DNS:db`. |
| `COURTSIDE_DB_TLS_KEY` | *required with `compose.database-tls-local.yaml`* | Host path to the private key belonging to that certificate. |
| `COURTSIDE_APP_TLS_MODE` | `plaintext` | What the connection from the reverse proxy to the application guarantees: `plaintext` or `serve`. `compose.app-tls.yaml` sets it to `serve` on both services, which is how it is turned on; set it yourself only when running the image without that overlay. Any other value stops the proxy at start without a reason in its log; `docker compose run --rm --no-deps proxy caddy validate --config /etc/caddy/Caddyfile` names it. |
| `COURTSIDE_APP_TLS_CERTIFICATE` | *unset* | Path **inside the container** to the certificate the application serves. `compose.app-tls.yaml` sets it to `/etc/courtside/tls/app/server.crt`; set it yourself only when running the image without that overlay. |
| `COURTSIDE_APP_TLS_KEY` | *unset* | Path **inside the container** to the private key belonging to that certificate. `compose.app-tls.yaml` sets it to `/etc/courtside/tls/app/server.key`; set it yourself only when running the image without that overlay. |
| `COURTSIDE_APP_TLS_MATERIAL` | `/srv/courtside/tls/app` | Host directory holding `server.crt` and `server.key`, the certificate the application serves to the proxy and the key belonging to it. Read by `compose.app-tls.yaml` only. |
| `COURTSIDE_APP_TLS_AUTHORITY` | `/srv/courtside/tls/app-authority/authority.pem` | Host path to the certificate authority that issued it. Mounted as that single file into both the application and the proxy. |
| `COURTSIDE_MFA_KEY_ROOT` | `/var/lib/courtside/mfa-keys` when that directory exists, as in the image; `.courtside/keys` otherwise | Private keyring directory for TOTP secrets and the PayPal secret. It must be writable on every start. Reference containers mount the persistent `mfa-keys` volume there. |
| `COURTSIDE_MFA_KEY_FILE` | *unset* | Optional operator-provided keyring path inside the container. Mount it privately for UID `10001`. Included backups capture this file and restore-check explicitly selects the recovered file. |
| `COURTSIDE_BACKUP_EVIDENCE_FILE` | *unset* | Path **inside the container** to the JSON file the backup job writes after each successful backup, such as `{"completedAt":"2026-10-17T02:00:00Z"}`. The operator health overview and `courtside.backup.age` read the backup age from it. Unset or missing, the backup counts as unavailable. The reference Compose files pass it on but do not mount the file; [Tell the instance when the last backup finished](#tell-the-instance-when-the-last-backup-finished) shows the mount. |
| `COURTSIDE_BOOTSTRAP_ADMIN_USERNAME` | *required on an empty account table* | Username of the first local administrator. |
| `COURTSIDE_BOOTSTRAP_ADMIN_PASSWORD` | *required on an empty account table* | One-time password, at least 12 characters. |
| `COURTSIDE_BOOTSTRAP_ADMIN_DISPLAY_NAME` | *required on an empty account table* | First and last name of the first administrator. |
| `COURTSIDE_DOMAIN` | *required* | The public name Caddy accepts. In the public recipes Caddy obtains its certificate; in a forwarded recipe the outer ingress owns TLS. |
| `COURTSIDE_MAIL_DOMAIN` | *required* | The domain Courtside sends from, and with the mail server the domain SPF, DKIM and DMARC are published for. |
| `COURTSIDE_MAIL_HOSTNAME` | *required with the mail server* | The mail server's own name. Its forward and reverse DNS must agree, and Caddy obtains a certificate for it, so it must point at this host. Only `full-self-hosted` reads it: `compose.stalwart.yaml` adds the site block in `Caddyfile.stalwart` to the proxy, and a recipe without the mail server never asks Caddy for this name. |
| `COURTSIDE_MAIL_DKIM_SELECTOR` | *required with the mail server* | The selector of the DKIM key the setup wizard generated, as it appears in the admin interface. |
| `COURTSIDE_MAIL_CONFIG_VOLUME` | *generated for a mail store transition* | Selected Stalwart configuration volume. Without an explicit pair, Compose uses the project's original `mail-config` volume. The launcher changes this value together with the data volume. |
| `COURTSIDE_MAIL_DATA_VOLUME` | *generated for a mail store transition* | Selected Stalwart data volume. Without an explicit pair, Compose uses the project's original `mail-data` volume. Backups and later updates retain the same selection. Do not edit either name independently. |
| `COURTSIDE_MAIL_ADMIN_PASSWORD` | *required with the mail server* | Password for the club's mail administrator, written into the account by `mail-configure`. |
| `COURTSIDE_MAIL_SETUP_PASSWORD` | *required with the mail server* | Password the setup commands authenticate with while the server still has no accounts. Pair it with `COURTSIDE_MAIL_RECOVERY_ADMIN`. It must not start with `_`, `$` or `{`: the mail server reads such a value as a password hash and rejects every login, and `courtside doctor` reports it. |
| `COURTSIDE_MAIL_ADMIN_USERNAME` | `postmaster` | Local part of the mail administrator's address. |
| `COURTSIDE_MAIL_RECOVERY_MODE` | *unset* | Set to `1` to force recovery mode without a recovery credential. Mail stops while it is set. |
| `COURTSIDE_MAIL_PASSWORD` | *required with the mail server*, *unset* otherwise | Password the instance authenticates with when it hands a message in. With the mail server, written into its sending account by `mail-configure`; the instance is not an administrator of the mail server. With an external relay, set it together with `COURTSIDE_MAIL_RELAY_USERNAME`. |
| `COURTSIDE_MAIL_RELOAD_PASSWORD` | *required with the mail server* | Password `mail-reload` authenticates with to load a renewed certificate. Written into an account whose only permission is that reload. |
| `COURTSIDE_MAIL_RELOAD_USERNAME` | `certificate-reload` | Local part of that account's address. |
| `COURTSIDE_MAIL_CERTIFICATE_REMAINING_SHARE` | `6` | `mail-reload` reports unhealthy once less than this share of the certificate's own lifetime is left. Relative rather than a number of days, so it means the same for a ninety-day certificate and a twelve-hour one. Caddy renews at a third of the lifetime, so a sixth leaves the renewal a full window of its own to fail in first. |
| `COURTSIDE_MAIL_CERTIFICATE_CHECK_INTERVAL` | `3600` | Seconds between two read-backs of what the mail server holds. A swap wakes `mail-reload` immediately; this is what notices a certificate that expires with no swap to announce it, so it bounds how long a problem can stay invisible. |
| `COURTSIDE_MAIL_CERTIFICATE_MAXIMUM_LIFETIME` | `34560000` | Seconds. A loaded certificate valid for longer than this is not one an authority issued, the mail server's own fallback runs to the year 4096, and `mail-reload` reports unhealthy rather than accepting it. 400 days is the longest any public authority issues for. |
| `COURTSIDE_MAIL_REPLY_TO` | *required* | The club's real mailbox, so a member who answers a message reaches somebody. |
| `COURTSIDE_MAIL_SENDER_USERNAME` | `courtside` | Local part of the address the instance sends from, in `COURTSIDE_MAIL_DOMAIN`, and with the mail server also the account it authenticates as. |
| `COURTSIDE_MAIL_RELAY_HOST` | `COURTSIDE_MAIL_HOSTNAME` with the mail server, *required with an external SMTP relay* | Where the instance hands its messages in. With the mail server, that server on the compose network, reached under the name on its certificate rather than under the service name, because the instance authenticates what answers. Otherwise the submission host of the club's mail provider. |
| `COURTSIDE_MAIL_RELAY_USERNAME` | *unset* | The login an external relay issued for submission. Left empty, the instance hands messages in without signing in, which only a relay that admits this host by its address accepts. With the mail server, the instance signs in as `COURTSIDE_MAIL_SENDER_USERNAME` in `COURTSIDE_MAIL_DOMAIN` instead. |
| `COURTSIDE_MAIL_RELAY_PORT` | `587` | Submission port on that host. |
| `COURTSIDE_MAIL_TRUST_RELAY_CERTIFICATE` | `false` | Accept the certificate the relay presents without authenticating it, neither its issuer nor the name on it. Nothing here needs it: the mail server serves Caddy's certificate for `COURTSIDE_MAIL_HOSTNAME` and the instance dials exactly that name. Set it only for a relay whose certificate the instance cannot check, such as one issued by a private authority the container does not hold, and know that whoever can redirect the connection then reads the mail. |
| `COURTSIDE_MAIL_MAX_PER_HOUR` | unset | Paces outgoing mail for a provider that caps SMTP submission per hour and refuses what goes over. The outbox starts at most this many handovers in any 60 minutes, one at most every hour divided by this number, and what waits stays queued without spending an attempt. A handover that the relay answers slowly can end up next to the following one, so set it a little below the provider's cap. Mail somebody is waiting for, such as a password reset code, and the club's everyday mail take the next free slot ahead of an import's welcome messages. Between 1 and 720, since the outbox passes every five seconds; outside that range, or not a number, the instance refuses to start. Unset, mail goes out as fast as the relay accepts it. |
| `COURTSIDE_MAIL_ADMIN_PORT` | `8081` | Host port on the loopback interface for the mail server's admin interface. |
| `COURTSIDE_MAIL_RECOVERY_ADMIN` | *unset* | Temporary credential for the mail server's administrator, as `admin:<password>`, where the password must not start with `_`, `$` or `{`. Needed for the initial setup, and a way back in afterwards. **The server serves no mail while it is set.** |
| `COURTSIDE_MAIL_OUTBOUND_PROBE` | `gmail-smtp-in.l.google.com` | The host `mail-check` opens port 25 to when testing whether outbound mail leaves at all. A third party by default; point it at a server of your own if you would rather not tell one. |
| `COURTSIDE_MAIL_RELAY_PROBE` | `relay-probe.example.com` | The foreign domain `mail-check` asks this instance to relay for, to prove it refuses. |
| `COURTSIDE_MAIL_RELAY_TARGET` | `mail` | Where the relay test connects. The service on the compose network by default, because a host seldom reaches its own published port from inside a container. |
| `COURTSIDE_MAIL_MEMORY` | `512m` | Memory ceiling for the mail server, which is the one container taking unauthenticated traffic from the internet. |
| `COURTSIDE_MEMORY` | `1g` | Memory ceiling for the application container. |
| `COURTSIDE_DATABASE_URL` | *required with an external database* | JDBC URL of the PostgreSQL 19 database the `existing-infrastructure` recipe uses, for example `jdbc:postgresql://database.example.org:5432/courtside`. |
| `COURTSIDE_DATABASE_USERNAME` | *required with an external database and without `compose.database-identities.yaml`* | The role the application signs in as. The identity overlay replaces it with file-backed credentials. |
| `COURTSIDE_DATABASE_PASSWORD` | *required with an external database and without `compose.database-identities.yaml`* | That role's password. |
| `COURTSIDE_ACCEPTANCE_MAIL_CERTIFICATES` | *required with synthetic mail* | Host directory holding `cert.pem` and `key.pem`, the certificate Mailpit serves for STARTTLS. |
| `COURTSIDE_ACCEPTANCE_MAIL_USER` | *required with synthetic mail* | The `uid:gid` Mailpit runs as, one that can read that key. |
| `COURTSIDE_ACCEPTANCE_MAIL_PORT` | `8025` | Host port on the loopback interface where Mailpit shows the messages it kept. |
| `COURTSIDE_COOKIE_SECURE` | `true` | Forces host-bound `__Host-SESSION` and `__Host-XSRF-TOKEN` cookies with `Secure` and `Path=/`. Lower it only for local development or a controlled test environment; production refuses to start. HTTPS requests still receive the host-bound policy, while a plain HTTP request then uses the explicit `SESSION` / `XSRF-TOKEN` test names without `Secure`. |
| `COURTSIDE_ACCESS_CONTROL_CALL_DEADLINE` | `15s` | How long one call to the access-control system may take, all its requests included. A call without an answer by then counts as applied, so a grant it may have installed is revoked later if the booking no longer wants it. |
| `COURTSIDE_ACCESS_CONTROL_CONNECTOR` | `none` | The access-control system that installs a code per booking. `none` installs nothing and records no access grant. `simulated` keeps grants in memory for development and demonstrations; its codes open no door, so the instance refuses to start with it when `COURTSIDE_ENVIRONMENT` is `PRODUCTION` outside the demo profile. `loxone` manages one user per booking on a Loxone Miniserver with firmware V14.2.5.16 or later and needs the four `COURTSIDE_ACCESS_CONTROL_LOXONE_*` variables below for its address and user; an acceptance installation with `loxone_simulator=true` gets these, the connector and an empty lookup user agent from the launcher instead. Any other value is refused at startup. Switching to `none` or to another system while grants are installed leaves them on the old system until their window ends; the access grants page lists what is installed. |
| `COURTSIDE_ACCESS_CONTROL_LOXONE_SERIAL` | unset | With `loxone`, the Miniserver's serial of 12 hexadecimal digits. Courtside asks `connect.loxonecloud.com` for the Miniserver's current relay address and asks again after the relay moves. Since November 2026 Loxone Cloud answers this lookup for third-party clients with 403 or 418, so prefer `COURTSIDE_ACCESS_CONTROL_LOXONE_URL`; the connection check names the refusal. Set this or `COURTSIDE_ACCESS_CONTROL_LOXONE_URL`, not both. |
| `COURTSIDE_ACCESS_CONTROL_LOXONE_URL` | unset | With `loxone`, a fixed `https://` address of the Miniserver whose host name matches its certificate, for a local Miniserver `https://192-168-1-47.{serial}.dyndns.loxonecloud.com:{port}`, with the Miniserver's local address in dashes. The instance must reach that address over HTTPS, through port forwarding at the club or a tunnel into the club network. A relay address under `dyndns.loxonecloud.com` with a Loxone server's IP does not qualify: Loxone reassigns its port when the Miniserver reconnects. A bare IP address fails the certificate check, and `http://` is refused at startup. An address that resolves only to IPv6 needs [IPv6 egress](#ipv6-egress). |
| `COURTSIDE_ACCESS_CONTROL_LOXONE_USER` | unset | With `loxone`, the Miniserver user Courtside signs in as. Its token needs two rights, user management (`0x800`) and changing other users' codes (`0x20`), and Courtside checks each on its own; the user must not be an administrator. The connection check on the access grants page reports a missing right. |
| `COURTSIDE_ACCESS_CONTROL_LOXONE_PASSWORD` | unset | With `loxone`, that user's password. It stays in the deployment environment and never appears in a log, a startup message or the access grants page. |
| `COURTSIDE_ACCESS_CONTROL_LOXONE_USER_AGENT` | unset | With `COURTSIDE_ACCESS_CONTROL_LOXONE_SERIAL`, the `User-Agent` header of the `getip` lookup; requests to the Miniserver keep the client's own. Loxone Cloud decides by this header whether it answers the lookup. Courtside ships no value for it, and `docs/security-risks.md` records what setting one means. Printable ASCII of at most 256 characters; refused at startup otherwise and together with `COURTSIDE_ACCESS_CONTROL_LOXONE_URL`. |
| `COURTSIDE_ADMISSION_ACCOUNT_BURST` | `200` | Request tokens a signed-in account holds when idle. Every handled request spends its operation's cost, from 1 for ordinary work to 20 for exports and imports; a request beyond the remaining tokens receives `429` `urn:courtside:error:request-rate-limited` with `Retry-After` before it reaches a service. |
| `COURTSIDE_ADMISSION_ACCOUNT_PER_SECOND` | `20` | Tokens an account regains per second. The default lets a member work at any human pace and refuses an automated client long before it can occupy the instance. |
| `COURTSIDE_ADMISSION_ADDRESS_BURST` | `600` | Request tokens one client address holds for requests without a signed-in account. It is larger than an account's because a clubhouse network can put many visitors behind one address. |
| `COURTSIDE_ADMISSION_ADDRESS_PER_SECOND` | `60` | Tokens such an address regains per second. |
| `COURTSIDE_LOGIN_ADDRESS_MAX_FAILURES` | `20` | Password-verification attempts allowed per login source, and independently per signed-in account and credential-proof source, within the window. The account limit prevents a stolen session from gaining a fresh budget by changing addresses; a successful proof clears that account's count but not the source's request-volume count. |
| `COURTSIDE_LOGIN_ADDRESS_WINDOW` | `1m` | Counting window for each password-verification limit above. |
| `COURTSIDE_LOGIN_ADDRESS_BLOCK` | `1m` | Temporary block duration after any password-verification limit above is reached. |
| `COURTSIDE_LOGIN_FACTOR_MAX_FAILURES` | `5` | Consecutive failed second-factor proofs of one account before its sign-in, sensitive-action proof and factor checks pause. Failures count until a proof succeeds; waiting out a pause does not reset them. The first pause of a run mails the holder. |
| `COURTSIDE_LOGIN_FACTOR_BLOCK` | `1m` | Length of the first pause. Every further run of failures doubles it. |
| `COURTSIDE_LOGIN_FACTOR_MAX_BLOCK` | `24h` | Longest pause. |
| `COURTSIDE_LOGIN_FACTOR_RETENTION` | `30d` | Time without a failed proof after which an account's run of failures is forgotten. |
| `COURTSIDE_LOGIN_VERIFICATION_CONCURRENCY` | `2` | Maximum simultaneous password verifications in each of two isolated pools: sign-ins reserve this capacity independently from reauthentication and password changes, so a stalled breached-password lookup cannot consume sign-in capacity. Further attempts in the affected pool receive `429` with `Retry-After: 1` and may retry as soon as capacity is free. |
| `COURTSIDE_LOGIN_GLOBAL_THRESHOLD` | `100` | Observed instance-wide login attempts per window before `courtside.login.distributed.thresholds` is incremented and one privacy-safe warning is written. It does not block sign-in. |
| `COURTSIDE_LOGIN_GLOBAL_WINDOW` | `1m` | Window for the instance-wide diagnostic threshold. |
| `COURTSIDE_CREDENTIAL_ISSUE_MAX_PER_WINDOW` | `5` | How often credentials may be requested for one account within the window. It counts requests, not deliveries: a request whose handover fails still spends one. Counted per account, because the account is what a filled mailbox targets; a board sending twice in a row is nowhere near it. |
| `COURTSIDE_CREDENTIAL_ISSUE_WINDOW` | `1h` | Counting window for one account's credentials. |
| `COURTSIDE_CREDENTIAL_ISSUE_RETENTION` | `24h` | How long a counting row is kept after its window started, before the hourly cleanup deletes it. |
| `COURTSIDE_PASSWORD_RESET_MAIL_MAX_PER_WINDOW` | `5` | How many reset codes one account may be sent within the window, and separately how many username reminders. It counts requests, not deliveries: the count is spent when a request is admitted, so one whose handover fails still spends it. A request beyond it is answered exactly like every other request and sends nothing, because a refusal a caller could see would confirm the username they typed. This is the budget the self-service route spends; the board's own reset spends the credential-issue budget above, and neither can exhaust the other. |
| `COURTSIDE_PASSWORD_RESET_MAIL_WINDOW` | `1h` | Counting window for one account's reset codes and for its username reminders. |
| `COURTSIDE_REGISTRATION_MAX_PER_WINDOW` | `5` | How many registrations one client address may send, and one email address may receive, within the window. The address is the one the reverse proxy forwards, so it must forward the real client address. |
| `COURTSIDE_REGISTRATION_WINDOW` | `1h` | Counting window for those registrations, and how long the address stays refused once the count is reached. |
| `COURTSIDE_PASSWORD_RESET_MAIL_RETENTION` | `24h` | How long a counting row is kept after its window started, before the hourly cleanup deletes it. It must not be shorter than the window: a row deleted while its window still runs restarts the count, and the instance refuses to start if it is. |
| `COURTSIDE_OTLP_ENABLED` | `false` | Exports traces and metrics over OTLP/HTTP when enabled. Keep disabled until both collector endpoints are reachable from the application container. |
| `COURTSIDE_OTLP_TRACES_ENDPOINT` | `http://localhost:4318/v1/traces` | Complete OTLP/HTTP trace endpoint. Set a container-network hostname when the collector runs in another container. |
| `COURTSIDE_OTLP_METRICS_ENDPOINT` | `http://localhost:4318/v1/metrics` | Complete OTLP/HTTP metrics endpoint. |
| `COURTSIDE_TRACING_SAMPLING_PROBABILITY` | `0.1` | Share of new traces sampled, from `0.0` to `1.0`. Parent sampling decisions are retained. |
| `COURTSIDE_SESSION_CLEANUP_CRON` | `0 * * * * *` | How often sign-in sessions that are over are deleted from `spring_session`, as a Spring cron expression. It covers both ways of being over: past the inactivity window, and past `COURTSIDE_SESSION_ABSOLUTE_LIFETIME`, whose bound the stored expiry does not carry. A session already stops working the moment it expires; this is what stops its row and the attributes cascading from it from being kept. The cleanup cannot be switched off: `-`, which Spring Session reads as *never*, is refused at startup. |
| `COURTSIDE_SESSION_INACTIVITY_TIMEOUT` | `30m` | How long a sign-in survives without a request. This is the window a member notices: it restarts with every request, so an active session is never interrupted by it. At least one minute, the same floor `COURTSIDE_SESSION_ABSOLUTE_LIFETIME` is held to; below that it is refused at startup. A negative value is not merely short, Spring Session reads it as an interval that never expires. Stated here rather than inherited, because an unset value is whatever the framework defaults to and that can change under an installation. |
| `COURTSIDE_SESSION_ABSOLUTE_LIFETIME` | `24h` | How long a sign-in may live at all, counted from when it began and not restarted by activity. A session past it is ended on its next request and the member signs in again, however busy the session was, the sign-in itself is never what gets refused. The count survives a restart, because it is stored with the session rather than held in memory. It runs from the sign-in, which starts a session of its own even when the browser already carried one, so nobody inherits what a previous sign-in on that browser already spent. At least one minute and at most 30 days; outside that it is refused at startup. It may not be shorter than `COURTSIDE_SESSION_INACTIVITY_TIMEOUT`; that combination is refused at startup, because the inactivity window could then never be reached and setting it would say nothing. |
| `COURTSIDE_SESSION_MAX_CONCURRENT` | `5` | How many sign-ins one account may hold at the same time, a phone, a tablet and a club laptop are three of them. A further sign-in is not refused: it succeeds and the account's least recently active session is ended instead, or sessions, if simultaneous sign-ins had pushed the count past the limit, so nobody is locked out by a device they cannot reach. Sign-ins arriving at the same moment can pass it, because each reads the count before the others are stored. Between 1 and 50; outside that it is refused at startup, because a limit no account reaches is the policy switched off while the variable still reads as if it were set. |
| `COURTSIDE_SESSION_REAUTHENTICATION_WINDOW` | `5m` | How long a successful sign-in or explicit password proof authorizes a security-sensitive account or administrator action. Between one and five minutes; outside that range startup fails, so an installation cannot weaken the approved five-minute maximum. |
| `COURTSIDE_PASSWORD_BREACH_TIMEOUT` | `3s` | Connection and response timeout for the Have I Been Pwned password range request, between 100 ms and ten seconds. If the service cannot answer correctly, password creation and replacement fail closed with `503`; existing sign-ins remain independent of it. The application container therefore needs outbound HTTPS access to `api.pwnedpasswords.com` for password changes. |
| `COURTSIDE_PASSWORD_BREACH_CACHE_ENTRIES` | `128` | Maximum number of successful HIBP prefix ranges retained in memory, between 1 and 512. Failures are never cached. |
| `COURTSIDE_PASSWORD_BREACH_CACHE_LIFETIME` | `24h` | Lifetime of a successful HIBP prefix range in memory, between one minute and 30 days. |
| `COURTSIDE_PASSWORD_TERMS_FILE` | unset | Optional absolute path to a readable UTF-8 file containing one additional forbidden password term per line. Mount the file into the application container separately when used. An unset value is healthy; a configured missing, unreadable or empty file fails startup so an intended local policy cannot silently disappear. |
| `COURTSIDE_IMPORT_MAX_FILE_SIZE` | `8MB` | Largest roster snapshot an upload may carry. An upload above it is answered `413` with a problem document rather than a container error page. |
| `COURTSIDE_IMPORT_PREVIEW_RETENTION` | `7d` | How long a roster-import preview keeps the change set it resolved. The uploaded file itself is never kept, only its SHA-256. Past this bound the row, the file's name and hash and the counts survive, and the change set does not. At most 30 days. |
| `COURTSIDE_IMPORT_SWEEP_INTERVAL` | `1h` | How often previews past their retention are swept, between a minute and a day. The sweep drops the resolved change set and the person fingerprints, and keeps the row, the file's name and hash, and the counts. |
| `COURTSIDE_SLOW_QUERY_THRESHOLD_MS` | `500` | Logs Hibernate queries slower than this threshold in milliseconds. Bind values are not logged. |
| `COURTSIDE_WARM_UP_ENABLED` | `true` | Exercises the instance's busiest request paths before it reports ready. The warm-up reads over the loopback address, previews a series and writes a booking in a transaction it rolls back, and verifies a password it hashed itself, so it leaves no row, message, audit event or login count behind. `false` reports ready as soon as startup completes. |
| `COURTSIDE_WARM_UP_ROUNDS` | `200` | How often the warm-up repeats its steps, between 1 and 2000. The request methods are compiled only after they have run a few hundred times, so far fewer rounds leave the first members to pay for it. The loopback reads stop after 40 rounds, the booking write after 20 and the password verification after 10 whatever this says, because the reads spend the loopback address's request budget and each booking round holds the lock real bookings wait for. |
| `COURTSIDE_WARM_UP_DEADLINE` | `30s` | How long readiness waits for the warm-up, between one second and five minutes. At the deadline the warm-up stops and the instance reports ready anyway; a failing step is logged as a warning and never keeps the instance from starting. The start and this deadline together have to fit the health check's start period of 90 seconds. |
| `COURTSIDE_LOG_LEVEL` | `INFO` | Log level of the application's ordinary loggers. `DEBUG` adds an `Answering` line for every error one of its exception handlers answers. The security-event logger remains at `INFO`, so changing this setting cannot silently remove its successful authentication, session, credential or administrative events. |
| `COURTSIDE_OPERATIONAL_LOG_PORT` | `1514` | Host-loopback UDP port where Docker's fixed application, database and proxy logging drivers reach the collector. |
| `COURTSIDE_OPERATIONAL_LOG_FILE_SIZE` | `2097152` | Maximum bytes in one retained operational-log file, from 1024 through 10485760. |
| `COURTSIDE_OPERATIONAL_LOG_FILES` | `5` | Number of operational-log files retained in the named volume, from 1 through 10. |
| `COURTSIDE_PORT` | `8080` | Host loopback port for Caddy when Funnel or another local ingress owns public TLS. The application is not published. |
| `COURTSIDE_PUBLIC_URL` | `https://` + `COURTSIDE_DOMAIN` | The address members open, which booking messages and their calendar entries link to. Only an absolute `https://` address without path, query or credentials is accepted, such as `https://courts.example.org`; anything else stops the start with a message naming this variable. Set it when members reach the instance under another name than `COURTSIDE_DOMAIN`. An empty value in `.env` counts as unset and falls back to `https://` and the domain. Without it and without `COURTSIDE_DOMAIN`, booking messages go out without a link. An internationalised domain is written into the link in its ASCII form, so `https://bücher.example.org` becomes `https://xn--bcher-kva.example.org`. Messages with a one-time password, a reset code or a username never carry a link or the address. |
| `COURTSIDE_SOURCE_URL` | required | The absolute HTTP or HTTPS address without embedded credentials returned by `GET /api/source`. Point an unchanged installation here and a modified fork at the corresponding source for that fork. Compose refuses to start without this choice. |
| `COURTSIDE_ENVIRONMENT` | `PRODUCTION` | Public environment designation: `PRODUCTION`, `UAT`, `DEVELOPMENT`, `PERFORMANCE` or `SECURITY`. `UAT` and `PERFORMANCE` are visibly marked in the frontend. `SECURITY` belongs to the disposable assessment target and also answers every request with the host and scheme the application observed; a club has no reason to set it. |
| `COURTSIDE_CLOCK_FIXED_INSTANT` | *unset* | Freezes the clock at an ISO-8601 instant so an automated suite reads the same date on every run. A club never sets this: the instance starts with it only while `COURTSIDE_ENVIRONMENT` names `UAT`, `DEVELOPMENT` or `PERFORMANCE`, so a misspelt designation refuses rather than unlocks. |

`COURTSIDE_LOGIN_GLOBAL_MAX_FAILURES` and `COURTSIDE_LOGIN_GLOBAL_BLOCK` are no longer read. The
renewable whole-instance cooldown they configured was removed; use the diagnostic threshold and
verification concurrency settings above instead.

`SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME` and `SPRING_DATASOURCE_PASSWORD` are set by
`compose.yaml`, and by `compose.external-database.yaml` from the `COURTSIDE_DATABASE_*` values when
PostgreSQL runs outside Compose. The application needs PostgreSQL 19 and will not run on anything
else.

## Diagnose slow requests and queries

Enable OTLP export only after a collector is reachable. Standard Spring HTTP, JVM and HikariCP
metrics then identify the affected endpoint and resource pressure. Courtside also exports
the counters `courtside.bookings.created`, `courtside.bookings.rejected` and
`courtside.bookings.conflicts`, plus `courtside.login.distributed.thresholds` when the configured
global login observation threshold is crossed. Rejected bookings carry only the stable rule code as
a tag; the login counter has no identifying tags.

Hibernate writes queries above `COURTSIDE_SLOW_QUERY_THRESHOLD_MS` to the structured application
log. The statement retains placeholders instead of bind values, and a sampled request adds its
`traceId` and `spanId` to the same entry. Find the slow HTTP span in the tracing backend, then search
the application log for that trace ID to identify the parameterised statement. Lower the threshold
temporarily when investigating and restore it afterwards because a low value increases log volume.

The example `http://` OTLP endpoints are safe only on a trusted local container network. A remote
collector must use HTTPS and authentication. Supply credentials through the deployment's secret
management using Spring's
`MANAGEMENT_OPENTELEMETRY_TRACING_EXPORT_OTLP_HEADERS_AUTHORIZATION` and
`MANAGEMENT_OTLP_METRICS_EXPORT_HEADERS_AUTHORIZATION` environment variables; never commit tokens
to `.env`. The collector and its retention policy remain the operator's responsibility.

Courtside's security events use the stable catalogue described in `docs/security-events.md` in the
Courtside repository and remain in the same ECS standard-output stream. The reference deployment's
Docker logging drivers send the application, database and proxy output over host-loopback UDP to a
restricted collector. This path never blocks a request and does not assert that the collector
accepted a datagram. External retention and alerts remain the operator's responsibility.

## Watch the instance from your own monitoring

Courtside needs no monitoring stack. The **Records → Operator health** page answers a board's
question on demand. Alerts at three in the morning need something that keeps asking, and that is a
system you run. Courtside pushes its metrics over OTLP once `COURTSIDE_OTLP_ENABLED` is `true`. It
offers no scrape endpoint, keeps no metric history and sends no alert. Storage, retention and alert
routing stay with you.

Three metrics answer the questions the overview answers:

| Metric | Type | Labels | Meaning |
|---|---|---|---|
| `courtside.backup.age` | gauge, seconds | none | Time since the completion your backup job recorded in `COURTSIDE_BACKUP_EVIDENCE_FILE`. `NaN` while no record exists. |
| `courtside.events.pending` | gauge | none | Event publications between modules that have not completed. A value that keeps growing means work the instance accepted is not finishing. `NaN` when the database cannot be read. |
| `courtside.login.failures` | counter | `reason` | Refused sign-ins. `reason` is one of `bad_credentials`, `disabled`, `locked`, `credentials_expired` or `other`. |

No metric carries an account, a username, a person or an address, and no label takes a value from a
request. A backend that names metrics the Prometheus way usually shows them as
`courtside_backup_age_seconds`, `courtside_events_pending` and `courtside_login_failures_total`.
Check the names in your own backend, because the translation is the collector's.

### An OpenTelemetry Collector in front of Prometheus

The collector receives OTLP from the application and offers the values to Prometheus. Run it on the
same container network and keep its ports off the public interface. When the collector runs in
Compose, give its service no `ports:` entry, so it is reachable on the internal network only:

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
exporters:
  prometheus:
    endpoint: 127.0.0.1:8889
service:
  pipelines:
    metrics:
      receivers: [otlp]
      exporters: [prometheus]
```

Point Courtside at it in `.env`:

```sh
COURTSIDE_OTLP_ENABLED=true
COURTSIDE_OTLP_METRICS_ENDPOINT=http://otel-collector:4318/v1/metrics
COURTSIDE_OTLP_TRACES_ENDPOINT=http://otel-collector:4318/v1/traces
```

The same switch exports traces, so give the collector a traces pipeline as well or point the traces
endpoint at a backend that accepts them. A collector that forwards to a hosted backend instead uses
that backend's OTLP exporter in place of `prometheus`.

### Prometheus alert rules

Courtside sets no limits. These rules use example values, so set your own:

```yaml
groups:
  - name: courtside
    rules:
      - alert: CourtsideBackupTooOld
        expr: courtside_backup_age_seconds > 2 * 86400
        for: 15m
        annotations:
          summary: The latest recorded backup is older than two days.
      - alert: CourtsideBackupNotEvidenced
        expr: >
          (courtside_backup_age_seconds != courtside_backup_age_seconds)
          or absent(courtside_backup_age_seconds)
        for: 1h
        annotations:
          summary: No usable backup age arrives from Courtside.
      - alert: CourtsidePublicationsStuck
        expr: min_over_time(courtside_events_pending[30m]) > 0
        annotations:
          summary: Event publications have stayed incomplete for half an hour.
      - alert: CourtsideSignInFailuresHigh
        expr: sum(rate(courtside_login_failures_total[10m])) * 600 > 50
        annotations:
          summary: More than 50 refused sign-ins in ten minutes.
```

`CourtsideBackupNotEvidenced` fires alike when the series never existed, when its samples stop
arriving and when a value arrives as `NaN`, the only value unequal to itself, so it does not depend
on whether your collector carries `NaN` through unchanged.

### Grafana

With Prometheus as a data source, a Grafana-managed alert rule takes the same expressions. Query
`courtside_backup_age_seconds / 3600`, reduce it with *Last* and alert when it is above your limit in
hours. Set *Alert state if no data or all values are null* to *Alerting*, so a silent instance does
not count as a healthy one. A stat panel on the same query and a time series of
`sum by (reason) (rate(courtside_login_failures_total[5m]))` cover the dashboard side.

### Spring Boot Admin

Spring Boot Admin can be attached, but Courtside never needs it. It reads actuator endpoints over
HTTP, and the image exposes only `health`. Showing more means widening
`MANAGEMENT_ENDPOINTS_WEB_EXPOSURE_INCLUDE`, which the container contract leaves outside its
guarantees. Endpoints such as `env`, `loggers` or `heapdump` reveal configuration and memory
contents or change the running instance, so they must never reach the reverse proxy. Registering
needs either the Spring Boot Admin client library, which the image does not carry, or a discovery
service the reference deployment does not run. What it would add over the overview and the
metrics above is a second user interface with its own accounts to protect. If you run it anyway,
keep it on the container network and expose only `health` and `metrics` to it.

## Inspect recent operational logs in the administration

The **Records → Operational log** page gives an administrator recent diagnostics without shell
access. It covers only the Courtside application, bundled PostgreSQL and reference Caddy proxy.
Filters for source, severity, club-local time, message text and trace ID travel in a protected JSON
body rather than the URL. The page states separately when collection is unavailable, rotation has
removed older entries, input was dropped or a read was incomplete.

The collector redacts request bodies, credentials, cookies, addresses and common direct identifiers
before writing a record. Unknown service tags and malformed records are dropped. Treat the remaining
messages as private operational data anyway: only administrators can read them, and they must not be
copied into a public issue without another review.

The displayed source is a claimed source, not an authenticated identity. Any process with access to
the host loopback interface can imitate one of the three fixed tags. Courtside therefore timestamps
accepted records when the collector receives them instead of trusting a supplied timestamp. The
collector accepts at most 50 datagrams per second, counts excess input as dropped and writes its
status at most once per second during continuous traffic. Use authenticated central logging when
source authenticity or audit evidence is required.

The defaults retain at most five files of 2 MiB each. Change
`COURTSIDE_OPERATIONAL_LOG_FILE_SIZE` between 1024 and 10485760 bytes and
`COURTSIDE_OPERATIONAL_LOG_FILES` between 1 and 10 only when the host has a reason to trade disk
space for a longer window. `COURTSIDE_OPERATIONAL_LOG_PORT` defaults to 1514 and binds only to
127.0.0.1. A local host process can still send untrusted datagrams there, so the fixed tags,
redaction, receive-time timestamps and rate limits remain mandatory.

The named `operational-logs` volume survives ordinary image updates. UDP delivery remains lossy:
records emitted before the collector starts, while it is unavailable or faster than it can write
may be absent. This page is for recent diagnosis, not audit evidence, durable central logging,
alerting or arbitrary host and container logs. Use the machine's logging system or an external
collector for those jobs.

The reference stack reports the collector as healthy only while its status heartbeat is fresh.
The database and proxy wait for that state, so `docker compose up --wait` does not report a ready
stack whose first service logs have nowhere to go. If the collector is unhealthy, inspect
`docker compose logs log-collector`; deleting the retained volume is not a repair procedure.

## When a member reports an error

An error a member causes leaves no `Answering` line at `INFO`: the handler that answers the request
says nothing about it. A failure on the instance's own side is louder, a 5xx at `WARN`, with the
exception attached because that is an incident and not a member's mistake, and an error no handler
claims at `ERROR`, but a member's mistake stays invisible until you lower the level.
Set `COURTSIDE_LOG_LEVEL=DEBUG` in `.env`, run `docker compose up -d app`, and ask the member to
repeat what they did. Every error one of the application's exception handlers answers then adds one
entry. The log is JSON, so `docker compose logs app | grep Answering` is the quickest way to read
them. Each line names the status and the problem type, the same `type` URN the member's error
carries, so the line and the response share one token to search on, and then whatever that
response holds beyond it: the violation code and its parameters where it reports one, the names of
the request fields where validation rejected them, and nothing where the response adds nothing to
say. That is enough to tell a member's mistake from the instance's. Restore the level and restart
once you have what you need.

Signing in and authorization decisions use the separate security-event inventory at every ordinary
application log level. Search for `"logger":"org.courtside.security.events"` and select the stable
`event.code`, `event.reason` or `event.action`; the records deliberately contain no submitted
username, address, credential or request body. A rejected request still carries the member-facing
detail, including its problem `type` and a rate limit's `Retry-After`, while the event supplies
the privacy-safe operational correlation.

`DEBUG` is for diagnosis and not a level to run a club on. It is loud, it pushes the record of
everything else out of the rotated log files sooner, and every line it adds is one more line to keep
private. What it does not add is anyone's data. Every line it adds is built from the response the
handler is about to return, never from the exception's message, which is free text a throw site
may have assembled from what the request submitted. A line can therefore hold nothing the member
on the other end has not already been shown, which leaves out a name, an address and a rejected
password alike. Tests drive each place such a value is known to arrive, a failed validation, a
body the JSON parser could not read, a constraint the database rejected, and a domain failure
whose own message names what it turned down, and assert that it stays out of the line.

## Upgrading

On a host with `gh` signed in and `unzip`, one command fetches and applies a published release:

```sh
/srv/courtside/current/courtside --directory /srv/courtside update --release v<version> --yes
```

It downloads the deployment archive and its checksum into `/srv/courtside/candidate/`, checks the
checksum and the provenance attestation against this repository's release workflow and the tag,
unpacks it and hands the update to the launcher inside that archive. A failed download, checksum or
attestation stops it before anything is unpacked.

Without those tools, download, attest, verify and unpack the new release archive as described at the
top of this guide. Use the launcher from that exact archive to inspect and apply it. This is
required when an older installed launcher predates an infrastructure migration:

```sh
candidate=/srv/courtside/candidate/courtside-deployment-<version>
"$candidate/courtside" --directory /srv/courtside update-check --archive "$candidate"
"$candidate/courtside" --directory /srv/courtside update --archive "$candidate" --yes
```

`update` refuses a Docker Engine older than 27. Check `docker version` and upgrade the engine
before the first update to a release that gives the application IPv6 egress.

`update` accepts one newer, exact release. It verifies the archive inventory and signer identity,
shows the archive's upgrade notes, creates and validates a recovery unit, pulls the digest-pinned
image, stops the old application, migrates the configuration atomically and waits for component
health. A pull failure leaves the old release selected. For an ordinary application migration, a
startup failure leaves the new release selected because an older application may not read the new
schema safely.

A bundled PostgreSQL major update, from 17 or 18 to 19, is different. The launcher detects the
installed and the target major before downtime and refuses a downgrade, custom
images, local overrides and the `database-identities` overlay, whose roles the bootstrap role of
the new cluster cannot stand in for. It stops the application before it takes the backup, so
nothing is written that the backup lacks, and the club is offline until the new release is healthy.
If the update ends before the new release is selected, the launcher starts the old application
again. After a power loss or a killed launcher, run `courtside up` yourself. It restores the verified backup into a new explicitly named PostgreSQL 19 volume. Before the data it carries over what a single-database backup leaves out:
the cluster's roles with their passwords, memberships and settings, and the database's settings,
privileges, connection limit and comment. A monitoring or reporting role an operator created keeps
working. The update stops before release selection when those cannot be read or created, when the
new cluster afterwards lacks a role or membership of the old one, and when the database holds a
setting, privilege or comment it cannot carry line by line: a value with a line break, or an
object outside any schema other than an extension, such as a cast or a publication. Reset or
remove it and run the update again. It does not
change the old data directory. Only a complete isolated restore is selected. If the new release
then fails its health check, the launcher atomically restores the prior configuration and release,
starts the old PostgreSQL on its untouched volume and reports the rollback. The new target volume
is removed only after that old installation is healthy again.

With `existing-infrastructure` the server is yours, and the launcher never migrates it. When a
release needs a newer PostgreSQL major, proceed in this order:

1. Stop the application with `docker compose stop app` in the installation's project, and back up
   the database with your own tools.
2. Upgrade the server to the major the release notes name and restore the data.
3. Run `update`. It reads the server's version, refuses a server on another major, and dumps the
   database with the new release's PostgreSQL tools, because older tools refuse a newer server.

A full-self-hosted installation using Stalwart 0.16.27 can explicitly initialize fresh mail stores
when updating to 1.x. This requires `--mail-store-transition reinitialize`; `--yes` alone is
insufficient. It retains the old stores and recovery unit, configures new stores and checks local
TLS and sender authentication before application startup. It does not copy old mail state and
requires new DKIM DNS records. Follow the [Stalwart procedure](stalwart.md#upgrading-older-mail-stores),
including its interrupted-update recovery instructions. An interrupted preparation keeps `backup`,
`restore-check`, `diagnose`, `doctor` and `status` working; `update --mail-store-transition abandon
--yes` returns to the original release without starting a new attempt. When a PostgreSQL major update accompanies
this mail transition, a failure retains the selected transaction and complete recovery unit instead
of automatically reverting the database independently of the mail stores.

An update within one PostgreSQL major recreates neither the database volume nor the
`operational-logs` volume. Existing club data and retained diagnostic records therefore remain in
place; the latter can still expire through their normal bounded rotation while the updated services
run. A PostgreSQL major update deliberately creates a separate database volume as described above.

Migrations run on the application's startup, or in the one-shot migration command when the database
identities are separated, and support skipping versions, so an instance that has not been updated
for a year goes to the current release directly. Read the release notes first: every release opens
with upgrade notes, names the database versions exercised by the release gate, and identifies any
change to a published surface. If a migration is rejected, do not attempt to reverse Flyway or
edit an applied migration. An older application may not run against a newer schema unless its
release explicitly declares that combination. Restore the complete earlier recovery unit instead.

## Recovery units

Create a recovery unit before a configuration or infrastructure change:

```sh
/srv/courtside/current/courtside backup --retain 7
```

The private directory under `backups/` contains a validated PostgreSQL custom-format dump produced
with `pg_dump -Fc`, the
exact release and effective image identity, installation configuration, optional local override, restore
instructions and a checksum inventory. With local secret recovery it also contains `.env` and the
local secret files and `mfa-keys.tar`. The archive preserves the separate `mfa-keys` volume,
including every retained key after rotation. `recovery_material=external-verified` omits this archive
and records `mfa_keys=external-required`. Produce the archive for the external secret store with
`/srv/courtside/current/courtside mfa-export-keys --output /private/mfa-keys.tar`. The output
directory must be operator-owned with mode `0700`; the command writes a mode-`0600` file and never
replaces an existing one. Export again after every key rotation. Pass that archive to
`restore-check --mfa-keys /private/mfa-keys.tar`. Without it, `restore-check` counts the encrypted
TOTP enrollments in the restored database and fails with that count when there are any, and it
fails as well when the database holds an encrypted PayPal secret; a unit without either passes and
its application creates fresh keys. A full-self-hosted backup stops Stalwart once, captures
`mail-config` and `mail-data` from that same interval, then waits for mail health before publishing
the unit.
The launcher stages the directory with `mktemp`, checks the dump with `pg_restore --list`, and
publishes it only with `mv "$temporary" "$backup"` after every artifact is durable. Restore uses
`pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error`
and starts the matching Courtside image for its behavioral probe. A unit holds the database, not
the cluster: PostgreSQL roles an operator created, their passwords and their grants are not part of
it, so recreate them after rebuilding an installation from a unit.
For `custom-image`, the recovery metadata records that repository and digest with an explicit
custom trust mode rather than substituting the official release image.
Retention reads and verifies only recovery units directly below the configured `backups/`
directory. An unknown or malformed target stops pruning.

Prove a recovery unit in a disposable PostgreSQL 19 target. Supply an existing account whose
persisted password and court data should survive the restore. In a private shell, read the password
without echo into <code>COURTSIDE_RESTORE_PASSWORD</code>, export it, set
<code>COURTSIDE_RESTORE_USERNAME</code>, and run
<code>/srv/courtside/current/courtside restore-check --recovery
/srv/courtside/backups/recovery-&lt;timestamp&gt;-&lt;version&gt;-&lt;id&gt;</code>. Unset the password
variable when the check finishes.

For an MFA-enabled account, set `COURTSIDE_RESTORE_MFA_CODE_FILE` to an operator-owned
mode-`0600` file containing a fresh six-digit TOTP or unused recovery code. The probe posts it only
after the password leaves the session unauthenticated. It verifies the completed session. The code is read through a private JSON file and is never printed or included
in command arguments. Remove the input file and unset its path when the check finishes. A recovery
code is consumed only in the disposable restored database, so the original backup still contains
its verifier.

`restore-check` refuses a changed checksum or a pre-existing database or MFA key volume. It
reserves both volumes with a unique run owner, verifies ownership before key extraction and deletes
only resources still owned by that run. It restores with
`--single-transaction --exit-on-error` and without privileges, because a recovery unit holds no
roles to grant them to and the check signs in as the bootstrap role. It starts the matching
image, signs in and reads persisted court data. It executes the restore model only from the
corresponding locally installed and manifest-verified immutable release; the release copy inside the recovery unit is evidence, not
executable input. Host curl configuration and proxy variables are excluded from the login probe.
It then removes the isolated target, including after an interrupted or failed check. This command
proves the unit; restoring a live installation remains an explicit replacement of the complete
installation state, never an in-place database rollback. Keep installed releases for as long as
their recovery units must remain verifiable.

### MFA key custody and restored domains

The application initializes its instance key automatically. The image runs as `10001:10001`,
keeps its root filesystem read-only and writes keys only to its private persistent `mfa-keys`
volume. Restarting, recreating or updating the application keeps that volume. A database's
installation UUID selects its own keyring inside the volume, so different databases do not share
an encryption key. Local development uses the ignored `.courtside/keys` directory.

Keep `database.dump` and `mfa-keys.tar` together in protected recovery storage. The key archive is
separate from the database and can decrypt that database's TOTP secrets and its PayPal secret.
Restrict access to both.
`restore-check` validates archive paths and file types, imports keys into its fresh private volume,
and waits until the matching application has completed its key checks. A missing or wrong key
prevents health. It never clears enrollments or generates replacement keys over encrypted data.
Older database dumps without encrypted MFA factors remain importable and initialize keys on start.
A database-only dump with encrypted TOTP requires the matching keyring, including its old retained
keys. A PayPal secret needs it as well. When the keyring is lost for good and no TOTP enrollment
needs it, remove the stored PayPal credentials with
`docker compose exec -T db psql -U courtside -d courtside -c 'DELETE FROM paypal_settings'` before
the application starts; the treasurer then enters them again. WebAuthn credentials and
recovery-code verifiers reside in the database and cannot replace missing encryption keys at
startup.

For a live recovery, stop the old application and restore the complete unit onto a fresh,
separate installation. Preserve its database and key volume together. Prove the unit with
`restore-check` before directing traffic to it. Never overwrite a retained keyring with an older
snapshot or discard old keys after rotation. Rotation adds a new active key and retains every
previous key so existing ciphertext remains decryptable. Back up the resulting complete keyring
before resuming normal operation. Use `courtside mfa-rotate-keys` against the existing database and
key volume. An operator-provided `COURTSIDE_MFA_KEY_FILE` may be mounted outside the normal key
root. Mount its private parent directory writable for the application user so locking and atomic
rotation can replace the file. Included backups capture the actual configured file as `provided/mfa.keys` in the same
archive. `restore-check` detects this mode and sets its application to that restored file inside
its private volume. With external recovery material, preserve the same normalized archive, as
`courtside mfa-export-keys` writes it, in the external secret store and supply it through `--mfa-keys`. For migration to a fresh standard
installation, restore the archive into `mfa-keys` with ownership `10001:10001`, directories at
`0700` and files at `0600`. Set `COURTSIDE_MFA_KEY_FILE` in the new `.env` to
`/var/lib/courtside/mfa-keys/provided/mfa.keys` before starting the matching database. Existing
keyrings must retain all old keys. UAT records this configured path automatically during restore.

WebAuthn binds credentials to the hostname derived from the explicit `COURTSIDE_PUBLIC_URL`.
The standard recipe derives that URL from `COURTSIDE_DOMAIN`. Keep the public hostname stable.
After a hostname change, use TOTP or a recovery code to sign in and enroll a new device at the new
address. A credential registered for an unrelated hostname does not transfer. If no other factor
or recovery code remains, use the controlled account recovery procedure.

### Account-specific MFA recovery with server access

Use the installed launcher when the only administrator has lost every second factor and recovery
code. Confirm the holder's identity outside Courtside first. Select the account by its UUID.
The command never disables MFA for other accounts and never prints a password or recovery code.
It starts the installed application as a maintenance process against the existing database and
key volume, with no published ports. The database must already be running.

```sh
/srv/courtside/current/courtside mfa-recover --account-id <account-uuid> --identity-checked
```

Initiation blocks the old login and ends the target account's sessions. The holder receives the
expiring single-use recovery message through the configured email channel. Only redemption with
a new permanent password removes the old factors and recovery codes. Ordinary password reset
and credential issuance keep MFA.

If the stored email address cannot receive the message, prepare an operator-owned mode-`0600`
UTF-8 file containing only the corrected address and an optional final newline. Create it without
hard links in a private mode-`0700` directory. Every parent must belong to the operator or root
and prevent writes by other users. A root-owned sticky temporary directory is accepted when its
direct child is the operator's private directory. The address may occupy at most 254 bytes.
Correct it through the audited command, then initiate recovery:

```sh
/srv/courtside/current/courtside mfa-correct-email --account-id <account-uuid> --identity-checked --email-file /private/corrected-email
/srv/courtside/current/courtside mfa-recover --account-id <account-uuid> --identity-checked
```

The launcher sends the email file through standard input into a mode-`0600` file on the
maintenance container's `/tmp` tmpfs. It checks the opened descriptor and reads only that
descriptor after validation. The address never enters command arguments or environment
values. Courtside tells the previous address that the account's email changed, without naming the
new one. Delete the host input file after the operation. Both operations record the target account
UUID in the security audit. Server access authorizes this rescue path; the product's ordinary
administrator recovery path still requires the administrator's own MFA and fresh proof.

Rotate encryption keys while preserving all previous keys:

```sh
/srv/courtside/current/courtside backup --retain 7
/srv/courtside/current/courtside mfa-rotate-keys
/srv/courtside/current/courtside backup --retain 7
```

The rotation uses the same persistent key configuration as the application. It neither removes
old key entries nor clears encrypted enrollments. Keep the complete keyring with the matching
backup. Restore to a fresh volume or use the current retained-key archive when an older backup's
keyring differs from the running installation.

### Tell the instance when the last backup finished

The operator health overview under **Records** and the `courtside.backup.age` metric report the age
of the newest backup only when the backup job leaves evidence of it. Courtside cannot see the host,
so without that evidence the overview shows the backup as unavailable, never as healthy.

After each successful backup, the job writes a small JSON file with the completion time in UTC and
replaces the old one atomically:

```sh
evidence=/srv/courtside/backup-evidence/last-backup.json
/srv/courtside/current/courtside backup --retain 7 \
  && printf '{"completedAt":"%s"}\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$evidence.tmp" \
  && mv "$evidence.tmp" "$evidence"
```

The file must be a regular file or a link to one, may hold at most 4 KiB and must be readable by UID
10001. A pipe or a device reads as failing. The application reads it on every
request to the overview and on every metric collection. Set `COURTSIDE_BACKUP_EVIDENCE_FILE` in
`.env` to the path inside the container. The reference Compose files do not mount the directory yet,
so add the mount in a `compose.override.yaml`:

```yaml
services:
  app:
    volumes:
      - /srv/courtside/backup-evidence:/run/courtside/backup-evidence:ro
```

```sh
COURTSIDE_BACKUP_EVIDENCE_FILE=/run/courtside/backup-evidence/last-backup.json
```

A missing file reads as "no backup recorded", an unreadable one or a time in the future as failing.
Courtside sets no maximum age. Alert on `courtside.backup.age` with the limit your club accepts.

## Adoption and secret rotation

Analyse an existing Compose installation without changing it:

```sh
./courtside --directory /srv/courtside adopt --analyze \
  --project example-club --environment /path/to/existing/.env
```

The analysis requires one exact Compose project, consistent project and volume labels, and the
immutable application image of the archive that runs it. Apply also requires exact service,
Compose configuration-hash, named-volume and network sets. A second related project, foreign image
or inconsistent storage makes ownership ambiguous. Apply repeats those checks after confirmation
to close the operator decision window and publishes the same private environment snapshot that was
validated. Bundled PostgreSQL adoption accepts only the launcher's generated hexadecimal password
format; external database credentials remain operator-owned.
`adopt --apply` additionally requires a complete answer file and `--yes`; it records the existing
environment without recreating containers, identities or volumes.

Rotate one supported identity at a time with `rotate-secret <name> --yes`. The names are
`postgres`, `database-owner`, `database-migration`, `database-runtime`, `mail-admin`, `mail-setup`,
`mail-reload` and `mail-relay`. Separate database-identity rotation currently applies to the
bundled database. An external database owns its role rotation. Each flow changes the backing
identity before restarting its dependent component and restores the previous value when the
component rejects the change. For `mail-relay`, change the provider credential first and pass the
new value only through <code>COURTSIDE_NEW_SECRET</code>; answer files and command arguments never
carry it.
If the restart then fails, the CLI retains that new local value because it cannot roll the provider
back and says so in the diagnostic.
Rotation state is journalled privately before either side changes. A later invocation of the same
rotation deterministically restores the old local and backing identity first; mail-relay instead
retains the provider-first new value. Other lifecycle commands stop while such recovery is due.

## Image updates between releases

Every image the recipe files name other than Courtside itself, `postgres:19-alpine`,
`caddy:2-alpine`, `stalwartlabs/stalwart` and `alpine:3` among them, is pinned by digest, not by
floating tag,
so `docker compose pull` alone will never change them. That is deliberate: a club's database, its
reverse proxy and its mail server should not change without anyone deciding they should. It also
means the digests do not update themselves. Dependabot opens a pull request against this repository
when one of them gets a new patch release; a maintainer bumping the digest here is how it reaches
your instance, use the verified release archive and the launcher update command to apply it.
Until then, you can raise it yourself: look up the current tag's digest with
`docker buildx imagetools inspect postgres:19-alpine` (or any of the others) and replace the
`@sha256:…` suffix in the Compose file that names it.

## One setting to review for your domain

- `Strict-Transport-Security` carries `includeSubDomains`. If `COURTSIDE_DOMAIN` is your club's
  apex domain rather than a subdomain, that forces HTTPS on every other subdomain you own,
  including a club website that may still speak plain HTTP.

Configure the club logo with a root-relative path served by this instance where possible. A remote
logo must use HTTPS and discloses each visitor's IP address and the Courtside origin to its host.

## What this deployment does not solve yet

- **No collector is included.** Courtside can export metrics and traces over OTLP and emits ECS
  application and security logs to standard output, but routing, operating, securing and retaining
  telemetry remains the operator's responsibility.
- **Inbound mail arrives and nothing reads it.** Port 25 is open so bounces and DMARC reports
  reach the instance rather than vanishing, but nothing acts on them. The instance records that it
  handed a message to this server and learns nothing after that, so a bounce arriving here
  afterwards is the answer nobody reads, and DMARC reports have no reader either.
- **A reload the mail server refuses leaves it serving a certificate it generated itself.**
  Stalwart does not keep the pair it had when a reload fails. That was measured on 0.16.20, and no
  changelog entry up to the pinned release changes it: the server answers `notCreated`, drops the
  certificate, and the listener falls back to a self-signed one valid from 1975 to 4096. Nothing
  about the fallback is silent here, the reload stays owed until one is accepted, so `mail-reload`
  names the refusal, retries it, and stays unhealthy while it is owed, and the instance stops
  handing messages over rather than handing them to something it cannot authenticate. That is
  visible in two places, neither of them a queue: `mail-reload` stays unhealthy, and every message
  settles `FAILED` with its reason in the admin message list. Repairing the pair resends none of
  them; the events still outstanding are replayed when `app` restarts, and a replayed credential is
  a new one, because the first exists only as a hash. Nothing undoes the fallback either, short of
  fixing the pair and reloading again. What bounds it is that `mail-certificate` swaps `current`
  only after Caddy has validated the pair behind it, so a reload is asked for a pair that has
  already been read once.
- **MTA-STS and DANE are not provided.** Neither is published, and neither is planned by this
  work.
