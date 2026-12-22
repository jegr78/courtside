# The data model

This document lists the data Courtside stores and the relationships between its tables. See
`docs/design.md` for the decisions behind the schema.

Courtside uses PostgreSQL 19. Flyway applies the migrations in
`src/main/resources/db/migration`. The diagrams below show the schema after all migrations have
run, not the state created by an individual migration.

## Core model

**Everything that occupies a court is a booking.** A member's game, a training block, a league match
and a court closure are the same row in the same table, differing by one foreign key.

```
booking_card ──< booking ──< court_allocation >── court
                    └──< booking_participant ──> person | participant_card | a guest name
```

| Table | Holds |
|---|---|
| `booking` | One occupancy: the card that classifies it, its status, who booked it, when it was created, cancelled, moved or reminded about |
| `booking_card` | What kind of occupancy this is, its label, its colour, how many players it tracks, whether it counts against a member's limits, whether guests are allowed |
| `court_allocation` | One row per court the booking occupies, with its own start, end and status |
| `booking_participant` | One row per player slot |

A booking holds exactly one card and one `court_allocation` row per court it takes. Nothing in the
schema insists it takes any: a booking series gets a trigger for that, a booking does not, and the
API's own contract is what refuses an empty list of courts. A club that wants a new kind of
occupancy, a tournament, a school session, inserts a `booking_card` row; it does not deploy
anything.

A booking a guardian makes for a dependant is held by the dependant's account in `booked_by`;
`acted_by`, null otherwise, names the guardian's account. An `idempotency_key` is unique per holder
and per account that acted, so a guardian's key never meets one the dependant or another guardian
used. Pseudonymising a booking clears `acted_by` with `booked_by`.

A booking an external booker made carries `amount_minor` and `amount_currency`, the amount the
card's hourly price came to and the club currency when it was made. Every other booking carries
neither, and `booking_amount_in_currency` refuses one without the other or a negative amount.

A booking is `PENDING_PAYMENT`, `CONFIRMED` or `CANCELLED`. A pending booking holds its court: the
exclusion below treats a pending allocation like a confirmed one. `booking_pending_has_expiry`
requires `payment_expires_at` while it is pending, the value stays after confirmation, and
`booking_one_pending_per_account` allows one pending booking per `booked_by`.

A cancelled booking may carry a `cancellation_reason`, one of six codes: five chosen by whoever
cancelled somebody else's booking, and `PAYMENT_EXPIRED` for a hold released unpaid. It is never free
text, so it names nobody. CHECK constraints accept only
the known codes and only on a cancelled booking.

**`court_allocation` is where the product's central guarantee lives.** Two confirmed allocations
can never overlap on the same court, and that is not application logic:

```sql
CONSTRAINT court_allocation_no_overlap EXCLUDE USING gist (
    court_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
) WHERE (status <> 'CANCELLED')
```

`court_allocation_no_overlap` is a GiST exclusion constraint over a `tstzrange` expression,
half-open so that a booking ending at 19:00 and one starting at 19:00 do not collide, and filtered
so a cancelled allocation frees its slot. Concurrency is the database's problem, and every attempt
to book a taken court arrives at the application as a constraint violation to translate, never as
a check the application ran first.

## The facility

| Table | Holds | References |
|---|---|---|
| `court` | A court: its number, an optional name, whether it is active | None |
| `opening_hours_version` | One version of the weekly opening hours and the day it takes effect | None |
| `opening_hours` | When the facility opens and closes on one weekday of one version | `opening_hours_version` |
| `opening_period` | A season or holiday, its name and its first and last day | None |
| `opening_period_hours` | When the facility opens and closes on one weekday of a season or holiday | `opening_period` |
| `court_closure` | Whole days on which one court is closed, with a reason | `court` |
| `access_point` | A door or gate on the way to the courts: its name, an optional static access code, an optional emergency code kept on its keypad, whether every member sees the static code, the optional Loxone user group a booking's user joins for it, whether it is active | None |
| `access_point_court` | Which courts an access point leads to | `access_point`, `court` |

`court.number` is unique and positive, and `active` is what takes a court out of service without
losing it. A version's `effective_from` is a date in the club's time zone and unique; the one
version without it has governed since the beginning, and a partial unique index keeps it the only
one. A day is governed by the latest version that has started on it. `opening_hours` carries at most
one row per version and `day_of_week`, numbered the way `java.time.DayOfWeek` numbers them, 1 is
Monday, with `closes_at` after `opens_at`; a weekday without a row is closed in that version.
Deleting a version deletes its rows.

`opening_period.kind` is `SEASON` or `HOLIDAY`, and `ends_on` is not before `starts_on`, both
inclusive dates in the club's time zone. A GiST exclusion constraint keeps two periods of the same
kind from sharing a day. `opening_period_hours` has the same shape as `opening_hours`; a weekday
without a row is closed on the days the period covers, and deleting a period deletes its rows.
`court_closure` follows the same date rules, and its exclusion constraint keeps the closures of one
court apart.

`access_point.name` is unique (`access_point_unique_name`), not blank (`access_point_name_not_blank`)
and at most 60 characters. `static_code` is null or four to eight digits
(`access_point_static_code_digits`); the exact length a new code needs comes from `club_config` and
is checked by the application, so a stored code survives a later change of that length.
`open_to_members` needs a static code (`access_point_open_to_members_has_code`). `emergency_code` is
null or four to eight digits (`access_point_emergency_code_digits`) and only set without a static code
(`access_point_emergency_code_without_static_code`); that it differs from every static code is checked
by the application.
`loxone_group` is null or a Loxone uuid of the shape `8-4-4-16` lowercase hex digits
(`access_point_loxone_group_shape`).
`access_point_court` has one row per access point and court, and deleting an access point deletes
its rows. Nothing deletes an access point: `active` retires it.

## Access grants

| Table | Holds | References |
|---|---|---|
| `access_grant` | One booking's dynamic access: the demand last derived for it and what the access-control system last answered | None |
| `access_code` | Every dynamic access code in use, whether a grant holds it or it waits for its last window to end | `access_grant` |

`access_grant.booking_id` is unique (`access_grant_one_per_booking`) and carries no foreign key to
`booking`, so the access module never constrains what the booking module does with its rows. Nothing
deletes a grant. `remote` is
`NONE`, `MAYBE` or `INSTALLED` (`access_grant_remote_known`). `want_points` and `remote_points` are
arrays of access point ids rather than references, because `remote_points` records what was sent and
must not follow a later change of the configuration. A wanted grant carries its window and access
points (`access_grant_wanted_has_demand`), an `INSTALLED` one the window and access points it was
installed with (`access_grant_installed_has_window`), and any grant other than `NONE` an
`exposed_until` (`access_grant_remote_exposed`). A mapping fingerprint has at most 200 characters.
`exposed_until` is the latest window end any install asked for and is never lowered.
`first_accepted_at` records when the system first accepted the current code and is cleared when the
code is released. `attempts`, `rejections`, `refused`, `next_attempt_at` and `last_failure` hold the
retry state; `last_failure` holds the connector's reason with the code and every standalone run of
four to eight digits masked, at most 500 characters. `retry_requested_at` is a board's retry until
the next pass consumes it.

`access_code.code` is the primary key, so a code is drawn by inserting it and a second grant can never
hold a code that is still in use. A draw that equals an access point's `static_code` or `emergency_code` is drawn again. It has four to eight digits (`access_code_digits`). A row with a
`grant_id` is that grant's current code, at most one per grant (`access_code_one_per_grant`), and carries
no `until` (`access_code_held_only_when_detached`). A row without one is held until `until` and deleted
afterwards, or at once when `until` is null.

## Building automation

| Table | Holds | References |
|---|---|---|
| `occupancy_key` | The one key building automation presents when it polls the occupancy signal, as its SHA-256 and when it was created | None |

`occupancy_key` holds at most one row (`occupancy_key_single_row` keeps `id` at 1). `key_hash` is
the hex SHA-256 of a key of 32 random bytes; the key itself is stored nowhere. Creating a key
replaces the row, revoking deletes it, and without a row every poll is refused.

## Cards

| Table | Holds | References |
|---|---|---|
| `booking_card` | A kind of occupancy | None |
| `booking_card_allowed_role` | Which roles may create a booking on this card | `booking_card` |
| `booking_card_managing_role` | Which roles may manage somebody else's booking on this card | `booking_card` |
| `participant_card` | Something that fills a player slot without being a person | None |

The two card tables answer different questions, `booking_card` asks what kind of occupancy this
is, `participant_card` asks what fills a slot, and conflating them is what makes the participant
rules unexpressible. `docs/design.md` argues that at length.

`booking_card.allowed_player_counts` is a `smallint[]`: `{2,4}` for a member card, empty for a card
that tracks no players at all, which is right for training and closures. `show_generic_occupancy`
decides whether the plan renders a neutral occupancy label or the card's own. `grants_access`
decides whether the card's bookings receive access codes; it defaults to false, and
`booking_card_closure_grants_no_access` keeps it false on the closure card. `signals_occupancy`
decides whether the card's bookings count as occupied in the occupancy signal; it defaults to true,
and `booking_card_closure_signals_no_occupancy` keeps it false on the closure card.
`holds_doors_open` decides whether the people on one of the card's bookings may hold its doors
open while checked in; it defaults to false, and `booking_card_closure_holds_no_doors` keeps it
false on the closure card.
`guest_fee_minor` is the price of one guest place in the minor unit of the club currency, 0 by
default and never negative under `booking_card_guest_fee_not_negative`. `external_price_minor` is
what an external booker pays for one court and hour in the same unit, 0 by default and never
negative under `booking_card_external_price_not_negative`.

The role tables replaced a single `required_role` column, because a card that only one role may use
cannot express "trainers and youth directors". Both accept the roles `user_account_role` accepts,
except that `EXTERNAL` never manages a card.

## Player slots

`booking_participant` carries a `kind` of `MEMBER`, `GUEST` or `CARD`, and
`booking_participant_kind_matches_filler` enforces that exactly the matching column is set: a
`person_id`, a `guest_name` or a `card_id`. `position` is unique per booking, and a person may fill
at most one slot in a booking. A `GUEST` row carries `guest_fee_minor` and `guest_fee_currency`,
the card's fee and the club currency when the booking was made or its card was last changed; any other kind carries neither, and
`booking_participant_guest_fee_matches_kind` enforces both. Guests booked before the fee existed
carry 0.

## Recurring appointments

| Table | Holds | References |
|---|---|---|
| `booking_series` | The recipe: start date, start time, duration, weekdays, interval in weeks, and one kind of end | `booking_card` |
| `booking_series_court` | Which courts every occurrence takes, in order | `booking_series`, `court` |

`booking_series_one_kind_of_end` allows either an end date or an occurrence count, never both and
never neither. A series with no court is refused by a deferred constraint trigger raising
`booking_series_has_a_court`, so a transaction may build the two tables in either order and still
cannot commit half a series.

The occurrences a series produces are ordinary `booking` rows. Nothing reads the recipe to decide
whether a court is free.

## Waiting for a taken court

| Table | Holds | References |
|---|---|---|
| `waitlist_entry` | One account waiting for one court and period somebody else holds: the card, note and state, when it joined, and the offer's start and deadline | `user_account`, `court`, `booking_card` |
| `waitlist_participant` | The players named on joining, one row per slot, in the shape of `booking_participant` | `waitlist_entry`, `person`, `participant_card` |

The entries for one court, start and end form that slot's queue, in the order of `joined_seq`. An
entry is `WAITING` or `OFFERED` while it is open and `BOOKED`, `LEFT`, `EXPIRED`, `SKIPPED`,
`WITHDRAWN` or `ENDED` once closed, and `waitlist_entry_open_until_closed` ties `closed_at` to that split.
`waitlist_entry_one_open_per_account` is a GiST exclusion over open rows: an account holds at most
one open entry for a court at any moment, so it cannot stack offer windows with overlapping times. An offer has a deadline no later than the slot's start, and
`waitlist_entry_one_offer` is a GiST exclusion over `OFFERED` rows of the same form as
`court_allocation_no_overlap`, so no two offers ever hold the same court at the same time.

An offered entry reserves its court without a `court_allocation` row. The booking write refuses the
court to every other account while the offer stands, under the same lock that serialises booking
writes, cancellations and the waitlist sweep. `booking_id` names the booking an accepted offer or the
member's own booking of the slot became; it carries no foreign key, because `court_allocation` and
`booking_participant` stay the only rows a removed booking takes with it. The sweep deletes every entry whose slot has ended, and an
account's entries go with the account.

## Offering an open place

| Table | Holds | References |
|---|---|---|
| `partner_invitation` | A booking holder's offer of the place its "looking for a partner" card holds, and when it was offered | `booking`, `booking_participant` |

`partner_invitation_one_per_booking` keeps a booking to one offer. The row names no person: the holder
is the booking's `booked_by`, and the place is the participant row it points at. Taking the place
rewrites that `booking_participant` row from the card into the member and deletes the offer;
withdrawing it deletes the offer too. Like `waitlist_entry.booking_id`, neither reference carries a
foreign key, so `court_allocation` and `booking_participant` stay the only rows a removed booking
takes with it. Every read joins the booking, and a sweep deletes offers whose booking is gone,
cancelled or started, or whose place no longer holds the card.

## Who turned up

| Table | Holds | References |
|---|---|---|
| `attendance_policy` | The one row saying whether the club records attendance and after how many minutes an unattended member booking is released | None |
| `booking_attendance` | What was recorded for one started booking, `ATTENDED` or `NO_SHOW`, who recorded it and when, and when a no-show was lifted | `user_account` |
| `booking_release` | When the release sweep cancelled a booking because nobody had checked in | None |
| `door_hold` | One check-in that holds a booking's doors open: who started it and when, and who ended it and when | `user_account` |
| `booking_rule_rejection` | One row per rule a refused booking, series or cancellation attempt broke: the rule code, the club-local hour it happened in and the card asked for | None |

A booking without a `booking_attendance` row has nothing recorded and is never a no-show. A member's
check-in and a board's record write the same row, and a board's later record replaces it. Lifting a
no-show sets `lifted_at` and keeps the row, so the no-show stays visible but stops counting towards
`NO_SHOW_LIMIT`, which counts the unlifted no-shows of the bookings an account holds. Like
`waitlist_entry.booking_id`, neither `booking_id` carries a foreign key, so `court_allocation` and
`booking_participant` stay the only rows a removed booking takes with it.

A `door_hold` row is running while `ended_at` is null, its booking is confirmed, `held_at` lies in
the booking's current window from `access_lead_minutes` before the start to the end, the end has
not passed, the booking's card is active and still offers holds, none of its courts is closed that day
or out of service and the account in `held_by` is enabled. The partial index `door_hold_unended` keeps the
occupancy poll to unended rows of the last two days. Cancelling, moving or displacing a booking, a named player's withdrawal, closing or disabling the
holder's account and switching its card or the card's holds off and
changing the booking to a card without holds end its unended rows, and a booking that is over holds
nothing open without any row being changed. `door_hold.booking_id` carries no foreign key either, and pseudonymisation clears
`held_by` and `ended_by` with the booking's other actors.
`attendance_policy_release_needs_attendance` refuses a release time while attendance is off.

`booking_rule_rejection` feeds the usage report and names nobody: no person, no account and no
booking. `attempt_id` groups the rules one attempt broke, so the report counts attempts as well as
rules. A refused attempt writes it in a transaction of its own, because the attempt itself rolls back.
`rejected_at` holds only the start of the club-local hour, so a row cannot be matched to a request
in a log by its time, and a day the report counts still starts at club-local midnight.
A refused single booking, booking series and cancellation each write it. Nothing deletes its rows
yet; how long a club keeps them belongs to the retention controls by record category.

## Account factors and controlled recovery

| Table | Holds | References |
|---|---|---|
| `account_mfa` | One account's encrypted active and pending TOTP secret, last consumed step, pending expiry and controlled-recovery block | `user_account`, cascades on deletion |
| `mfa_recovery_code` | Single-use code verifiers and their creation times | `user_account`, cascades on deletion |
| `mfa_challenge` | A pending ceremony's account, security epoch, purpose, session hash, expiry, attempt count and server-generated options | `user_account`, cascades on deletion |
| `mfa_instance_key` | Singleton database installation UUID and encrypted key-check canary for the instance keyring, which also encrypts the PayPal secret | None |
| `user_entities` | Native WebAuthn user handle, opaque account identity and display metadata | `user_account`, one handle per account, cascades on deletion |
| `user_credentials` | Credential ID, public key, signature counter, user-verification and backup flags, transports, original attestation, timestamps and private label | `user_entities`, cascades on deletion |
| `account_mfa_recovery` | Current rescue request ID, security epoch, address verifier, optional issued-code verifier and expiry, and creation time | `user_account`, cascades on deletion |

Active and pending TOTP are separate so an abandoned replacement cannot remove a working method.
A pending ciphertext and its expiry are either both present or both absent. `totp_last_step` starts
at -1 and advances only after valid confirmation or authentication. Ciphertext identifies a key in
the separate instance keyring; the database contains no decryption key.

Recovery-code verifiers are unique within an account and are deleted atomically on use. Challenge
purposes are `LOGIN`, `REAUTHENTICATION` and `WEBAUTHN_REGISTRATION`. Attempt counts are bounded to
0 through 5, option payloads to 65,536 characters. Session identifiers are stored only as hashes.
A generated creation sequence makes pruning to the account's session limit deterministic.

WebAuthn user handles derive from immutable account UUIDs. Native metadata stores opaque names;
the repository resolves current business usernames separately, so renamed or reused usernames
cannot transfer credentials. Signature counters are unsigned 32-bit values held in PostgreSQL
bigints. The original attestation and client data support native signature verification; credential
labels and method details remain private to their holder.

The singleton installation row has ID 1. Its canary authenticates key custody without storing the
key. A rescue row has one unique request ID and at most one unique issued-code verifier. Code hash
and expiry become present together when the mailer issues the message. The pending block remains
separate from the token, so losing or expiring a token cannot restore password-only access.

## People, memberships and accounts

| Table | Holds | References |
|---|---|---|
| `person` | A human being: name and email | None |
| `member` | One period of a person's membership: its type, its first day and the day it no longer holds | `person`, `membership_type` |
| `membership_type` | A kind of membership, the rule set it is measured against, and whether it opens an account on import | `rule_set` |
| `user_account` | Credentials and sign-in state for a person | `person` |
| `user_account_role` | One row per role the account holds | `user_account` |
| `guardian_relationship` | One person allowed to act for another: who acts, for whom, from which day and until which | `person` twice |
| `guardian_relationship_action` | One row per action a relationship grants | `guardian_relationship` |
| `password_reset_token` | The one outstanding reset code an account has: its hash, the address it was mailed to, the epoch it was issued under and when it expires | `user_account` |
| `registration_verification` | A self-registered account still waiting for its address to be verified: the hash of the mailed code, the account's security epoch at registration, when the registration arrived and when it lapses | `user_account` |

**`person` and `user_account` are separate** because not every person has an account, a child, a
name that arrived through a roster import. `user_account.username` is unique; `person.email` is not.

**`user_account.password_hash` is nullable.** It is null until the instance has issued a credential,
and the sign-in path answers such a row exactly as it answers a wrong password.

**`user_account.anonymised_at` marks an account that names nobody.** A closed external account keeps
its `person` and `user_account` rows so bookings and credit ledger entries still refer to it, but the person's name and email
and the username are placeholders. `user_account_anonymised_is_disabled` keeps such an account
disabled and without a password. Closing also empties the notes of the bookings, waitlist entries and
booking series the account made. No chosen username may start with `anonymised-`, so a placeholder
never meets an existing name on `user_account_unique_username`.

**`member` holds one row per period.** `started_on` is required and `ended_on` is the first day the
period no longer holds, so a period covers `[started_on, ended_on)`. Both may lie in the future.
The exclusion `member_periods_disjoint` keeps the periods of one person from overlapping; a period
ending on the day the next begins does not overlap it. Ended periods stay, so a club can still see
who held what and until when. The application refuses a new or corrected period whose end equals its
start, because it would cover no day. The CHECK still allows `ended_on = started_on`: rows written
before periods existed carry it for a membership ended on the day it began, and ending a membership
that began today records it too. Such a row holds on no day and the exclusion ignores it.

**`guardian_relationship` lets one person act for another.** The board creates it; `started_on` is
the day it did, and `ended_on`, nullable, is the first day it no longer holds. The exclusion
`guardian_relationships_disjoint` keeps a guardian from holding two relationships to the same
dependant on one day, and a CHECK refuses a person as their own guardian. The actions it grants
live in `guardian_relationship_action`, one of `VIEW_BOOKINGS`, `BOOK`, `CANCEL_BOOKINGS`,
`READ_MESSAGES` and `ACCOUNT_TASKS` per row; a relationship without one is refused before it is
written. Both people need an account when it is created, and it grants nothing while the guardian's
account is disabled or either account is gone. No birth date is stored: the board ends the
relationship when the dependant comes of age. Removing a former member removes their relationships.

`security_epoch` invalidates every session an account holds; `version` is the optimistic lock;
`credentials_expire_at` bounds an issued one-time credential. `last_login_at` is the instant of the
account's latest successful sign-in and stays null until the first one. A sign-in overwrites it
without touching `version`, and a failed or refused attempt leaves it as it was. A sign-in while
another change holds the account row does not wait for it and leaves the time unrecorded.

**A `registration_verification` row exists at most 24 hours after a self-registered account was
created or the board last corrected its email address.** The account stays disabled until the mailed
code is redeemed, which deletes the row and enables the account. A code no longer redeems once the
board has acted on the account, which moves its security epoch, or once the club stops admitting
external bookings. Ending sessions is not such an act, because a disabled account has none. The code hash is empty until the mailer issues the message. Correcting the email
address empties the hash, so the code mailed to the old address stops redeeming, sets `expires_at`
to 24 hours after the correction and queues a new message to the corrected address. Once the row has lapsed, the hourly
identity cleanup removes it together with a still disabled account and its person, but only while
the account still carries the epoch the row recorded and no role beyond `EXTERNAL`; it rechecks that
under a lock on the account. An account the board acted on, or a person other rows refer to, stays.

**`password_reset_token` holds at most one row per account**, because `account_id` is its primary
key. Asking again replaces the code that was outstanding, the delete and the insert are what do
that, under an advisory lock on the account so two requests arriving together cannot mail a code
that was never stored. Neither the code nor the address is
stored, only their SHA-256. The row also carries the account's `security_epoch` and the fingerprint
of the address the code went to, and redemption compares both against the account as it is then, so
a board-issued credential, a self-service password change, a deactivation or an address correction
withdraws an outstanding code without anything having to listen for those events.

## Rules

| Table | Holds | References |
|---|---|---|
| `rule_set` | A named set of booking rules | None |
| `rule_definition` | One rule: its type and its parameters as `jsonb` | `rule_set` |

Rules are data. A rule type is a validator class plus a row rather than a column, and the parameters
live in `params` so a new rule kind needs no new column. The `rule_definition_rule_type_known` CHECK
names every type, so a new type extends it in a migration of its own. A time-of-day parameter such
as the `BOOKING_HOURS` window holds minutes after midnight. A rule set holds each type at most once.

Which rule set applies to a booking comes from the booker's `membership_type`, or, for a person
holding none, from `club_config.no_membership_type_rule_set_id`.

## The club's own configuration

`club_config` is a single row, pinned by `club_config_single_row` to one fixed id. It carries what a
board can change without a deployment: the club name and the short name shown under an installed
app's icon, the two brand colours, an uploaded logo, the imprint, privacy and documentation links,
the default locale, the time zone, the booking slot length,
how long issued credentials stay valid, how many minutes a mailed reset code stays redeemable,
how many hours before a booking the reminder goes out, and how many minutes a freed court stays
reserved for the member whose turn it is on its waitlist, 1 to 1440 and 15 by default, and how
many days a read notification is kept, `read_notification_days`, 1 to 3650 and 90 by default. Three
columns govern access codes: `access_lead_minutes` and `access_lag_minutes`, 0 to 240 and 15 by
default, extend a booking's time on either side, and `access_code_length`, 4 to 8 and 6 by default,
is the number of digits a new static code has. `currency` is an ISO 4217 code, `EUR` by default,
kept to three capital letters by `club_config_currency_code`; every amount the instance records is
stated in it. `external_bookings`, off by default, decides whether a card naming the `EXTERNAL` role
admits anybody holding it. `user_account_role` and `booking_card_allowed_role` know `EXTERNAL`;
`booking_card_managing_role` does not. `registration_text_de` and `registration_text_en` hold the plain text
the registration page shows in each language, at most 2000 characters each, and are empty until the
club writes one.

The time zone is checked against `pg_timezone_names` by a trigger, so a typo is refused where it is
written rather than at the next reminder. The logo is stored in the row itself, content, media type
and digest together or not at all, at most one megabyte, PNG or JPEG. The short name is optional;
`club_config_short_name_fits_an_icon_label` keeps a stored one between one and twelve characters and
not blank.

`message_template_override` holds a club's own wording of a message: one row per message kind and
language, with a subject and a body. No row means the shipped wording applies, and a reset deletes
the row. CHECK constraints accept only `de` and `en`, keep the subject on one line between 1 and 200
characters and the body between 1 and 10,000. The row stores placeholders such as `{username}`, never
filled text. Which placeholders a wording may use is checked by the application when it is saved and
again when a message is composed, so a row that no longer passes falls back to the shipped wording.

## Importing a roster

| Table | Holds | References |
|---|---|---|
| `import_source` | A described file format: separator, encoding, whether columns are found by header or by position and, by position, how many a file has, default membership type, the removal threshold that triggers a warning | `membership_type` |
| `import_column_mapping` | Which column header carries which canonical field, for a source read by header | `import_source` |
| `import_column_position` | Which numbered column carries which canonical field, for a source read by position | `import_source` |
| `import_type_mapping` | Which value in the file means which membership type | `import_source`, `membership_type` |
| `import_left_out_category` | Which category values mark a row as not in the roster | `import_source` |
| `import_age_band` | For a category value split by age, from which age a membership type applies | `import_source`, `import_type_mapping`, `membership_type` |
| `import_owned_field` | Which fields the file owns, and may therefore overwrite | `import_source` |
| `import_external_reference` | The link between a number in the file and a person here | `import_source`, `person` |
| `import_preview` | What a file would change, with the hash of the file it was taken from | `import_source` |
| `import_run` | What a preview actually did, counted by kind of change | `import_source`, `import_preview` |

A category value sits in `import_type_mapping` or `import_left_out_category`, never in both; the
application refuses a source that names one value in both. A preview keeps only the number of
rows each left-out value removed, never the rows themselves. A split value keeps its own
`import_type_mapping` row as the fallback for a row without a readable birth date, which
`import_age_band_split_has_fallback` enforces. The import reads a birth date only to select a type
and stores nothing of it.

A run points at the preview it executed and `import_run_one_per_preview` allows only one, so a
preview a board has read cannot be applied twice. Both carry the file hash, so a run that executed
a different file than the one previewed is visible after the fact.

## Credit an account holds

| Table | Holds | References |
|---|---|---|
| `credit_account` | One row per account that ever had a ledger entry; its row lock serialises every write to that account's balance | `user_account` |
| `credit_entry` | One change of a balance: kind, signed amount in the minor unit, currency, when it was recorded and by which account, in the order of `position`, for a booking's payment or refund the booking, and for an entry the treasury recorded the request's idempotency key and fingerprint | `credit_account` |
| `credit_entry_note` | The reason given for an entry | `credit_entry` |

Entries are appended and never changed: the trigger `credit_entry_append_only` refuses every
`UPDATE` and `DELETE`, `credit_entry_no_truncate` refuses a `TRUNCATE`, also one cascading from
`credit_account`, and `credit_entry_note_append_only` refuses rewriting a reason. A reason can still be
deleted, which is how anonymising an account removes it. `credit_entry_kind_sign` keeps a `CREDIT` and a `BOOKING_REFUND` positive and a
`PAYOUT` and a `BOOKING_DEBIT` negative, and `credit_entry_amount_bounded` holds an entry the treasury
records within 10,000.00. `PAYPAL_PAYMENT`, `PAYPAL_LATE_CAPTURE` and `PAYPAL_REFUND_REVERSED` are
positive like a `CREDIT`, `PAYPAL_REFUND` is negative like a `PAYOUT`.
`credit_entry_booking_reference` requires `booking_id` exactly on the booking and PayPal kinds,
`credit_entry_paypal_order_reference` requires `paypal_order_id` exactly on the four PayPal kinds, the
unique index `credit_entry_paypal_order` allows an order one payment or late capture,
`credit_entry_paypal_order_kind` one entry of each kind per order, the unique index
`credit_entry_idempotency_by_recorder` one entry per recording account and idempotency key, and the unique index
`credit_entry_booking_kind` allows one debit and one refund per booking. The balance is the sum of an
account's entries in the club currency and is stored nowhere. The reason sits in its own table because it is
free text that may name somebody: anonymising the account deletes it and leaves the entry.
Pseudonymising a booking leaves its entries, so they tie it to the account until that account is anonymised.
`recorded_by` and `booking_id` have no foreign key, so removing the treasurer who recorded an entry or a
booking an entry paid leaves the entry.

## Payment provider

| Table | Holds | References |
|---|---|---|
| `paypal_settings` | The club's PayPal client id, encrypted secret and since when it is stored, sandbox or live, whether PayPal payment is on, and when and by which account the row last changed | None |
| `paypal_order` | One PayPal order per held booking: order id, booking, account, sandbox or live, amount in the minor unit, currency, status (`CREATED`, `CAPTURED`, `LATE_CAPTURED`, `REJECTED`, `VOIDED`), the capture id, the SHA-256 fingerprint of the client id that created it, when Courtside last asked PayPal to capture it or released its booking while PayPal still showed it unresolved, the address PayPal sends the payer to for approval, and when it was created and last changed or checked | None |
| `paypal_refund` | One refund of a captured order through PayPal: the order, the paying account, amount in the minor unit, currency, status (`PENDING`, `COMPLETED`, `FAILED`), PayPal's refund id, PayPal's reason for a failure, which account asked for it and when, and when it last changed | `paypal_order` |

`paypal_settings_single_row` keeps at most one row, and removing the credentials deletes it.
`paypal_settings_secret_stored` keeps the ciphertext and its timestamp together, and
`paypal_settings_enabled_with_secret` allows PayPal payment only while a secret is stored.
`paypal_settings_environment` allows `SANDBOX` and `LIVE`, `paypal_settings_client_id_length` 1 to
200 characters. `secret_ciphertext` identifies a key in the instance keyring and is bound to its
purpose; the database contains no decryption key. `updated_by` has no foreign key, so removing the
account that last saved the settings leaves them.

`paypal_order.booking_id` and `account_id` have no foreign key, like `credit_entry.booking_id`, so an
order outlives the booking or account it paid for. `booking_id` is unique.
`paypal_order_capture_id` requires a capture id exactly on `CAPTURED` and `LATE_CAPTURED` orders.
`paypal_order_client_fingerprint` allows 64 lower-case hex digits; the fingerprint is empty only on an
order from before it was kept that the upgrade could not tie to the stored client id: one of another
environment, or one created before the stored secret, since a new client id always comes with a new
secret.

`paypal_refund_one_per_order` allows an order one refund in any status. `paypal_refund_status` allows
`PENDING`, `COMPLETED` and `FAILED`, `paypal_refund_completed_has_id` requires PayPal's refund id on a
completed refund, and `paypal_refund_failure_reason` requires a reason exactly on a failed one, of 1 to
200 characters by `paypal_refund_failure_reason_length`. `account_id` and `requested_by` have no
foreign key, like those of `paypal_order`.

## Keeping personal records

| Table | Holds | References |
|---|---|---|
| `retention_policy` | For one record category, how many months the club keeps it after it ended | None |
| `retention_preview` | What a reviewed retention run will apply: the cut-off of each category, the former members it would remove and the external accounts it would anonymise | `user_account` |

A category without a `retention_policy` row is never touched, and nothing seeds one, because the
period is the club's decision. `retention_policy_retain_months_range` accepts 1 to 1200 months.
`retention_preview_covers_a_category` refuses a preview with no cut-off, and
`retention_preview_members_need_a_cutoff` refuses former members without the membership cut-off they
were judged against; `retention_preview_externals_need_a_cutoff` does the same for external accounts
and `externals_inactive_before`. A preview row is deleted when its run starts, when the board changes or removes
a period it applies, by the preview sweep once it has expired, and with the account that created it.

A run sets `booking.pseudonymised_at` and `booking_series.pseudonymised_at`.
`booking_pseudonymised_names_nobody` and `booking_series_pseudonymised_names_nobody` then require
the booker, the canceller, the mover, the creator and the notes to be empty.
`booking_move_actor_complete` still allows a mover only beside a move time, and
`booking_move_actor_kept_until_pseudonymised` lets a move time outlive its mover only on a
pseudonymised booking. The run also deletes the `MEMBER` rows of `booking_participant`, empties
`guest_name` on its `GUEST` rows and clears who recorded or lifted an attendance, so court time,
status, card and the number of guest places stay countable. For the bookings and series it
pseudonymised, the run clears `actor_account_id` and every payload field ending in `personId` or
`accountId` from the `domain_event` entries that name them, while their type, time and subject stay. An
entry about an account, such as a payment, loses the `bookingId` of every pseudonymised booking instead;
it deletes the `notification` rows and queued `message_record` rows that carry their ids, and the
unfinished `event_publication` rows that mention them. Removing a former member deletes their
`person`, `member`, `import_external_reference` and `user_account` rows, and the account takes its
own rows with it. `domain_event` keeps its entries, which then name an identifier nobody holds.

## What the instance records

| Table | Holds | References |
|---|---|---|
| `domain_event` | The change log: event type, the entity it concerns, the account that caused it, when, and the payload | None |
| `message_record` | The mail outbox: one row per message the instance is to deliver, and what became of it | `user_account` |
| `mail_relay_pace` | One row: the earliest time the outbox may hand the next message to the relay while outgoing mail is paced | None |
| `message_optout` | A message kind an account has declined, on every channel | `user_account` |
| `message_channel_optout` | A channel an account receives no messages on besides the notification centre | `user_account` |
| `notification` | The notification centre: one row per message addressed to an account, and when the account read it | `user_account` |
| `event_publication` | Spring Modulith's transactional outbox for events between modules | None |

`domain_event.subject_id` names the entity an entry concerns. It is empty only for an activity about
the whole instance: `dataexchange.log.exported`, which records an export of the audit log or the
message log, `booking.occupancyKey.created` and `booking.occupancyKey.revoked`, which record a
board creating or revoking the occupancy key and never carry the key,
`access.control.checkRequested`, which records a board asking for a connection check of the
access-control system, `dataexchange.guestFees.read`, which records a read of the guest fee report,
and `facility.doorCodes.read`, which records a read of every door's code and names the doors, never a
code.
`domain_event_subject_required` refuses an empty subject for every other event type.

`domain_event.event_type` is a dotted name whose first segment says which module published it, and
the table holds two kinds of entry. Seven segments are the administrative surfaces, one per thing a
board configures: `facility.court.added` and `facility.accessPoint.changed`, which names the changed
fields and never a static code, `card.bookingCard.changed`, `config.club.changed`,
`rules.ruleSet.changed`, `roster.person.corrected`, `dataexchange.source.described` and
`notification.template.changed`, each with siblings, among them `facility.accessPoint.codeChanged`,
which names the access point and the courts its code newly opens, `facility.accessPoint.membersDoorCodeChanged`,
which names an access point whose code every current member is told, and `card.bookingCard.accessGranted`,
which names a card that starts granting access, and `access.grant.retryRequested`, which names the
access grant a board sent again and its booking. The treasury's credit ledger records
`credit.entry.recorded`, which names the account, the entry, its kind, amount and currency, the
booking a payment or refund belongs to, and never the reason. The PayPal settings record
`payment.paypal.settings.changed`, which names the environment, the switch and whether the client id or
the secret changed, and `payment.paypal.credentials.removed`; neither names the client id or the secret.
A PayPal refund records `payment.paypal.refund.requested` with the order id, amount, currency and
environment, then `payment.paypal.refunded` with the same and PayPal's refund id and the payer's
account, or `payment.paypal.refundFailed` with the same and PayPal's reason; none of them names a person.
A message wording has no row id of its own, so
its entries name a subject derived from the message kind and language. The other two arrive in the course of ordinary use, because the writer records every
event a module publishes rather than a list it keeps: `booking.booking.confirmed` and the
other entries beginning with `booking.`, and `identity.account.credentialsRequested`, which names the account a
credential was issued for and says in `accountCreated` whether the account was opened by the same
request. A board's request is written beside
`roster.account.credentialsRequested`, which names the person, because the roster reaches
`AccountCredentials` and publishes its own event as well. A member who asked for the credential
themselves produces the `identity.` entry alone, so the pair says which of the two happened. Read the first segment as the publisher and not as a table, the `roster.`
entries come from `member`.

`message_record.kind` and `message_optout.kind` are governed by CHECK constraints that have grown
with the product; read the constraint rather than a list here. A message somebody declined leaves no
row at all: it did not fail, it was not sent.

A `QUEUED` row is a message waiting in the outbox. An account's first password is not claimed while
an earlier welcome for that account is still `QUEUED`. Its `parameters` hold what the message is written
from: a booking id, a waitlist entry id, a series id, the comma-separated ids of the series occurrences a change touched,
a closure kind, a cancellation reason code, the previous start and end of moved occurrences or the
person who withdrew. They never hold rendered text, an address, a credential or an access code: a message is
composed from the current rows when it is handed over, and a generated credential exists only in
that transaction. A reset, recovery or registration code is committed as a hash before the handover. The one exception is `previous_address`, which only an
`ACCOUNT_ADDRESS_CHANGED` notice fills: it is the address the account held before a change, which
the person row no longer carries, and the notice goes there. The `notification` row never receives it. `next_attempt_at` says when the row is next due, `attempts` counts
the claims made for it and `retries` the failed handovers that were scheduled again. On a `QUEUED`
row, `reason` names the last failed attempt; on a settled row it names why the message failed or was
refused. Settling a row clears `parameters`, `previous_address` and `next_attempt_at`, and CHECK
constraints refuse a settled row that keeps any of them, and `parameters` that are anything but an
object of strings. `access_code_follows` survives settling: a handed-over confirmation that said the
booking's own code follows keeps that booking's id there until the grant is installed, when it is
cleared and the code mail queued; a partial index serves that lookup.

A `notification` row is written with the outbox row in the same transaction, and also when no mail
is queued because the account has no address or switched email off. Its `parameters` keep only the
booking id, the waitlist entry id, the closure kind and the cancellation reason code; the person who withdrew, the series
id, the occurrence ids and the previous times stay in the outbox. `read_at` is empty until
the account marks the entry read, and a partial index over each account's unread entries serves the
unread count. An hourly job deletes a row whose `read_at` lies further back than
`club_config.read_notification_days`; a partial index over `read_at` serves it, and an unread row
is never deleted. `notification.kind` follows the same CHECK as `message_record.kind`, and
`message_channel_optout.channel` accepts `EMAIL`. No row in `message_channel_optout` means the
channel is on, which is how every account received mail before the choice existed.
A subject-access answer lists each entry with its kind, both times and the booking id, waitlist entry
id, closure kind and cancellation reason it stored, whether or not that booking or entry still exists.

`event_publication` is not domain data. Spring Modulith writes it so an event survives a listener
that was not running, and Courtside neither reads nor migrates it by hand.

## State that is not domain data

| Table | Holds |
|---|---|
| `login_attempt_limit` | Sign-in failures and accepted recovery requests counted per scope and hashed subject, and how long that subject stays blocked |
| `credential_issue_limit` | How often a credential was issued for an account inside the current window |
| `password_reset_mail_limit` | How many reset codes were mailed to an account inside the current window |
| `spring_session` | Server-side sign-in sessions, including creation, last access, expiry and the associated principal |
| `spring_session_attributes` | The serialized attributes belonging to a server-side session |

The first three are rate-limit bookkeeping and all three are expired by their `window_started_at`.
A `FACTOR` row of `login_attempt_limit` counts an account's consecutive failed second-factor proofs
and uses that column for the last failure. It lives for 30 days after it and never while its pause
lasts.
They are keyed differently on purpose: a sign-in attempt is counted against a *hash* of its subject,
because the subject is an address somebody typed, while a credential or a reset code is for an
`account_id` that is already in the database. The two account-keyed budgets are separate so that
anonymous asking cannot spend what a board needs to answer with. Nothing outside the mechanism they
protect reads any of these tables.

Spring Session manages `spring_session` and `spring_session_attributes`; Courtside migrates their
schema so the bounded runtime identity never needs DDL authority. Removing a session cascades to its
attributes, and the configured cleanup schedule removes expired rows.

## What a fresh instance holds

A database that has just been migrated is not empty. Flyway seeds a facility a club can start from:

- one `court`, number 1, and one opening-hours version since the beginning with 08:00 to 22:00 on
  all seven days
- four booking cards: **Member booking** (two or four players, guests allowed, counts against
  limits), **Training**, **League match** and **Court closed**
- two participant cards: **Ball machine**, which fills one slot, and **Looking for a partner**,
  which fills one without capacity
- two rule sets, **Standard** and **Youth**, each with an advance window and a limit on open
  bookings, and two membership types, **Active** and a youth one, pointing at them
- one `club_config` row named Courtside, in German, in `Europe/Berlin`

Those names are not what a club reads. The migrations seed them in English, and at startup each
module names its own seeded rows in the language `club_config.default_locale` holds. A fresh
instance uses German, so the four cards read *Mitgliederbuchung*, *Training*, *Punktspiel* and *Platz
gesperrt*. A row is recognised by the id it was seeded with, and renamed only while it still carries
one of the names this image ships for it and the new name is free. A board that gives a row a name
of its own keeps it, and so does whatever already holds the name the row would take. Changing the
language changes the rows that are still shipped-named, without a restart.

What it does not seed is an account. The first one is created at startup from the
`courtside.bootstrap-admin` configuration, which is why an instance has an administrator before
anybody has signed in, see `deploy/README.md` for the variables that carry it.

Everything else in that list is a row a board changes in the admin surface: courts, opening hours,
booking cards, participant cards, rule sets, membership types and the club configuration all have
one.

## What each column is, in protection terms

This document says what a table holds and why. What each *column* counts as under data protection,
one of `personal`, `pseudonymous`, `secret` or `operational`, and which mechanism ends its life is
in [`security/data-protection-inventory.json`](../security/data-protection-inventory.json), one
entry per column, beside the same classification for every URL parameter the API declares.

It is there and not here because a prose table would be a second copy of the schema, maintained by
hand, and this repository has watched that kind of copy rot. `DataProtectionInventoryTest` reads
`information_schema.columns` after Flyway has run and requires an entry for every column it finds,
so a migration that adds a column fails the build until somebody says what the column is. The
lifecycle each entry names is the mechanism the data-protection section of `docs/design.md`
describes, not a separate promise.

## Reading this against the code

`ModularityTests` keeps the module boundaries the tables are grouped by, and
`tools/data-model-documentation.test.mjs` keeps this document and the migrations from drifting: a
table nobody documented, a table this document invented, a constraint it cites that no longer
exists, or a seed it promises that no migration writes all fail the build.
