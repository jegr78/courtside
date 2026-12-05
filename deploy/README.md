# Install Courtside

Use the deployment archive attached to a Courtside release. It contains one immutable application
release, the lifecycle CLI and the four supported recipes. A source checkout is not an installation
input.

Verify the archive before unpacking it:

```sh
gh attestation verify courtside-deployment-<version>.zip --repo jegr78/courtside \
  --signer-workflow jegr78/courtside/.github/workflows/release.yml \
  --source-ref refs/tags/v<version>
shasum -a 256 -c courtside-deployment-<version>.zip.sha256
```

Docker Engine 27 or newer with Compose 2.33.1 or newer is required. `update --release` also needs
a signed-in `gh` and `unzip`; every other command runs without them. Courtside does not install host
packages, change DNS or firewall rules, upload diagnostics or enable scheduled jobs. `courtside
doctor` asks `api.pwnedpasswords.com` over IPv6 from the host and from the application container.
It shows whether the application has IPv6 egress, which an IPv6-only address such as a Miniserver
behind DS-Lite needs. Rootful Docker provides it as is; rootless Docker needs the pasta setup under
"IPv6 egress" in `guides/operations.md`.

## Choose a recipe

| Your installation | Recipe | Guide |
| --- | --- | --- |
| One host, bundled PostgreSQL and an external SMTP relay | `standard` | [Standard](guides/standard.md) |
| One host, bundled PostgreSQL and self-hosted Stalwart mail | `full-self-hosted` | [Full self-hosted](guides/full-self-hosted.md) |
| An existing HTTPS ingress, PostgreSQL 19 and SMTP service | `existing-infrastructure` | [Existing infrastructure](guides/existing-infrastructure.md) |
| Tailscale Funnel, bundled PostgreSQL and an external SMTP relay | `funnel` | [Funnel](guides/funnel.md) |

Every recipe routes browser traffic through the Courtside-managed Caddy policy. The application
port is never published. The generated [recipe commands](guides/generated-recipes.md) come from the
same recipe files that the CLI reads.

## Install

Create a private installation directory, then start the launcher from the extracted archive:

```sh
sudo install -d -m 0700 -o "$USER" /srv/courtside
./courtside --directory /srv/courtside init
```

`init` validates the answers, prints the plan and asks for an exact confirmation before it writes
anything. It separates read-only releases from mutable configuration, secrets and backups. Verified
public release files remain readable by restricted container identities, while the installation and
releases parent directories stay owner-only. For an
unattended install, use the answer-file example in the selected recipe guide and pass secrets only
through the process environment.

For bundled PostgreSQL, the launcher writes `COURTSIDE_DATABASE_VOLUME` itself. The explicit name
keeps a PostgreSQL 19 cluster bound to the volume the launcher created or migrated; operators do not
set or change it independently.

For self-hosted mail, an incompatible 0.16.27 to 1.x update requires an explicit transition.
The launcher can initialize separate stores while retaining the originals and the recovery unit.
It does not copy legacy mail contents. Read the [Stalwart transition procedure](guides/stalwart.md#upgrading-older-mail-stores)
before selecting this path. New mail-volume names, when present, belong to the launcher and remain
paired across backups and later updates.

After installation, use the installed launcher for ordinary lifecycle commands. Updates use the
launcher from the verified candidate archive as the operations handbook describes:

```sh
/srv/courtside/current/courtside doctor
/srv/courtside/current/courtside up
/srv/courtside/current/courtside status
```

## Operate and harden

- [Operations handbook](guides/operations.md) covers bootstrap completion, diagnosis, backup,
  restore checks, acceptance-data seeding, updates, adoption, rotation and removal.
- [Stalwart guide](guides/stalwart.md) covers the self-hosted mail plan, DNS, certificates and
  delivery checks.
- [Optional hardening](guides/hardening.md) covers separate database identities and verified TLS.
- [Container contract](container-contract.md) is the platform-neutral contract for operators who do
  not use these Compose recipes.

Sign-in, account recovery and external registration count requests per client address. A reverse
proxy in front of the bundled one must therefore forward the real client address in
`X-Forwarded-For`, as the [operations handbook](guides/operations.md) describes; otherwise every
visitor shares one budget.

The club owns its host, external services, credentials, backups and availability. Courtside checks
the software-controlled part of the selected recipe. Public DNS, routing, certificate issuance,
mail reputation and third-party delivery remain operator-owned conditions.

The application needs the persistent `mfa-keys` volume as well as PostgreSQL. It creates its own
private keys there without an additional setup variable. They encrypt TOTP secrets and the PayPal
secret the treasurer enters. Keep this volume across image updates
and container recreation. Included recovery units contain `mfa-keys.tar` separately from
`database.dump`. External recovery material must include a matching private key archive. See the
[recovery procedure](guides/operations.md#recovery-units).
