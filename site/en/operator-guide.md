# Operating Courtside

This handbook helps you choose a deployment recipe and verify an installation. The English guides
inside the release archive are the technical reference. Download the archive from the release page
and verify its attestation and SHA-256 checksum before extracting it.

## Choose a recipe

| Situation | Recipe |
| --- | --- |
| One Linux host, bundled PostgreSQL and an external SMTP relay | `standard` |
| One Linux host with PostgreSQL and self-hosted Stalwart mail | `full-self-hosted` |
| Existing HTTPS ingress, PostgreSQL 19 and SMTP service | `existing-infrastructure` |
| Public access through Tailscale Funnel | `funnel` |

The [generated recipe commands](generated-operator-recipes.md) come from the same recipe files the
deployment CLI reads. Documentation and the rendered Compose model therefore cannot drift without
failing a repository check.

## Install

Create a private target directory and start the launcher from the extracted archive:

```sh
sudo install -d -m 0700 -o "$USER" /srv/courtside
./courtside --directory /srv/courtside init
```

`init` validates the answers, prints its plan and waits for confirmation. Do not put passwords in
an answer file. Pass them only in the process environment. Use the installed launcher afterwards:

```sh
/srv/courtside/current/courtside doctor
/srv/courtside/current/courtside up
/srv/courtside/current/courtside status
```

Sign in with the one-time bootstrap password and replace it immediately. Then create a recovery
unit, exercise it with `restore-check` and remove the bootstrap values with
`finalize-bootstrap --yes`.

## Backups and updates

```sh
/srv/courtside/current/courtside backup --retain 7
/srv/courtside/current/courtside restore-check --recovery <recovery directory>
/srv/courtside/current/courtside --directory /srv/courtside update --release v<version> --yes
```

`update --release` downloads the release archive with `gh`, checks its checksum and attestation and
hands the update to the launcher from the new archive. The host needs a signed-in `gh` and `unzip`
for it. If either is missing, verify and unpack the archive yourself and run its launcher:

```sh
candidate=/srv/courtside/candidate/courtside-deployment-<version>
"$candidate/courtside" --directory /srv/courtside update --archive "$candidate" --yes
```

An update creates a recovery unit first. It does not promise an automatic database downgrade after
a newer application migration has run. For a bundled PostgreSQL major update, from 17 or 18 to 19,
the launcher stops the application before the dump, restores the dump into a new volume and
automatically reactivates the untouched old volume when target startup fails. Retain the previous release and regularly test recovery against
an empty PostgreSQL 19 target.

`prune` removes old releases and recovery units. It keeps the newest recovery units, seven unless
`--retain` says otherwise, and leaves a unit you copied or renamed alone. It keeps the current
release, the version before the last update and every release a remaining recovery unit needs to be
checked. `--dry-run` shows first what would go:

```sh
/srv/courtside/current/courtside prune --retain 3 --dry-run
/srv/courtside/current/courtside prune --retain 3
```

For acceptance testing, each nightly run that builds and qualifies a new image retains
`nightly-deployment-archive` for 14 days. Download it from a successful `main` run. Its
`<release-core>-nightly.<run-id>` version gives the launcher an unambiguous order for later
nightlies. Branch-run artifacts only test the workflow and the official launcher refuses them.

## Tailscale Funnel

The Funnel recipe publishes only the local Caddy listener:

```sh
tailscale funnel --bg http://127.0.0.1:8080
```

`--bg` keeps the service active after the shell session ends. Never point Funnel directly at the
application or management port. That would bypass Caddy's host, request-size, forwarding-header and
response-header policy and create a different API and management boundary.

## What Courtside can verify

`doctor --json` separates Courtside configuration failures from operator-owned conditions. Public
DNS, firewall and routing, certificate issuance, external databases, SMTP providers and mail
reputation belong to the operator. If Courtside cannot observe one of those conditions, it reports
`WARN` or `unknown`, never an automatic `PASS`.

Courtside does not install packages, change firewall or DNS rules, upload diagnostics or enable a
schedule. The systemd and cron examples in the archive remain inert until you review, copy and
enable them.
