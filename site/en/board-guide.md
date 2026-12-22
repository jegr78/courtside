# Board handbook

This handbook covers initial setup and routine administration of a Courtside instance. Button and
menu names appear in *italics*. Each club chooses its own opening hours, deadlines and limits.

## Who sees the administration

Enabled accounts with the **Administrator** role can open the complete administration. Other
accounts only see *Club appointments*, and only when an active booking card names one of their
roles other than *Member* as a managing role or lets one of their roles book it without a player
list. The list shows
what the managing roles cover, the series form what the booking roles allow. An account no card
grants either cannot enter, not even by typing the address directly. Board members change this on
the booking cards. Accounts with the **Treasurer** role also see *Guest fees* and *Credit* in the administration.
Accounts with the **Groundskeeper** role see *Door codes* there, even when no card grants them
anything.

The sidebar leads to the overview at the top and divides administration below it into four areas:

| Area | Contents |
|---|---|
| **Club** | Setup, club profile, deadlines and reminders, booking rules, message wording |
| **Facility** | Courts, access points, door codes, opening hours, booking cards and slot fillers |
| **People** | People, accounts, membership types, imports and credit |
| **Records** | Statistics, usage, data exports, retention, change log and message log |

The same sidebar returns you to the court plan.

![The administration navigation with four areas and the link to the court plan.](../screenshots/en/admin-navigation.png)

### Club appointments

*Club appointments* initially shows at most 20 upcoming appointments, nearest first. Switch to
*History* for past and cancelled appointments. You can filter by court or booking type and load
further matches page by page. Loaded occurrences of one series start grouped and collapsed. A
series heading names its first and last date and counts all of its appointments, past and cancelled
ones included, however many are loaded. *Details* remains directly available; *Cancel* sits under
*Actions*, next to *Edit*, which corrects the note, the booking type and the names of the guests, also after the
appointment. When you change the type of somebody else's booking, they and their players receive a message.
Guests then owe the guest fee of the new booking type. While an appointment is running, it does not change to a
type that counts against booking limits. A booking still waiting for its PayPal payment is marked as such and has no actions; its
hold ends by itself. Create a new series at the top of the page.

When you cancel somebody else's appointment, you may choose a reason: court condition, weather, club
event, maintenance work or another reason. The member who booked and the players are told it. There
is no free text. Once the appointment has started, the guest fee and the hours stay with the member
who booked. If you name a reason, both are dropped. When you cancel or move dates of somebody else's series, its holder receives one
message covering every affected date.

## The overview

Administration opens on the *Overview*. It shows today's bookings and the ones still to come, the
people without a password of their own, refused or failed messages and the latest changes. Each
part leads to the page where you continue, already filtered.

Above them, four key figures show utilisation of the last 7 days, bookings this week, active
members of the last 30 days with their share of all members, and members in total with the joins of
the last 30 days. Each says how it changed against the period of equal length before it. This week
runs from Monday to Sunday and already counts bookings made for the days still ahead, so early in
the week it trails the whole week before. Selecting a figure opens the statistics for its period.

While a required setup step is still open, setup sits unfolded at the top. Once all of them are
done, the overview sums setup up in one line. Selecting it unfolds the steps again.

![The overview with key figures, today's bookings, accounts without a password of their own, messages and changes.](../screenshots/en/admin-overview.png)

## Saving changes

Every administration page saves the same way. As soon as you change a field, a bar appears at the
bottom. It names the page or entry whose changes are not saved yet. *Save* commits every change on
the page at once. *Discard changes* restores what is stored.

Courtside saves the parts of a page in the order they appear there. If it refuses a part, the
message names that part. Everything before it is saved; the refused part and everything after it
stay in the bar until you correct them and save again.

If you leave a page with unsaved changes, Courtside asks first. This also applies when you reload or
close the tab.

Only actions that act independently of the rest of the page have a button of their own, for
example creating something, uploading or removing a logo, deactivating something or sending
credentials. Their label says what they do.

![The bar with unsaved changes to the courts, save and discard.](../screenshots/en/save-bar.png)

## The guided path: Setup

Open *Club → Setup*. The checklist checks the current state and marks every step as complete, open
or optional. A check mark stands for complete, an arrow for open and a circle for optional.

Complete the steps in this order:

1. **Configure the club.** Enter its name, colours, logo, language and time zone.
2. **Prepare the facility.** Add at least one enabled court and one open weekday.
3. **Offer membership types.** Connect membership types to booking rules and account rights.
4. **Add members.** Record at least one current membership.
5. **Import members.** This is only needed when another membership system holds the authoritative
   list.

You can leave the checklist at any time. Courtside recalculates its state when you return.

![The setup checklist with five steps and their current state.](../screenshots/en/admin-setup.png)

## Club → Club profile

Open *Club → Club profile* to edit who the club is and how Courtside presents it.

### Club and appearance

Enter the club name, primary colour, accent colour and logo. Courtside shows each colour's contrast
against light and dark text. Normal text requires a ratio of at least 4.5 to 1.

Logos must be PNG or JPEG files. The file may be at most 1 MiB and 2048 by 2048 pixels. An uploaded
file replaces the logo URL until you remove it.

A member who adds Courtside to a phone's home screen gets an app icon made from the uploaded logo.
A logo entered only as a URL is not enough for that, and the icon then shows the Courtside mark.
About twelve characters fit under the icon. Enter a **Short name** for it, or Courtside shortens
the club name to its leading words. The installed app's status bar takes the primary colour the next
time it opens.

![Primary and accent colours with contrast values, a preview and the club logo.](../screenshots/en/club-appearance.png)

### Links, language and time

* Enter the club's own pages under **Imprint** and **Privacy policy**.
* Under **Documentation** you can link a guide of your own. Left empty, the footer link opens the
  Courtside documentation. The link is always visible, and the address you enter is readable
  without signing in, like the imprint and privacy links. Do not enter anything there that should
  stay private.
* The **Default language** applies to people who have not selected one.
* Enter a valid IANA time zone such as `Europe/Berlin`. You can only change it while there are no
  future bookings.
* The **Booking grid** determines the rows in the court plan and the permitted start times.
* The **Currency** is a three-letter ISO code such as `EUR` or `CHF`. Guest fees and prices for external players are stated in it.
  A change converts nothing: the fees of the booking types keep their number, and guests already
  booked keep their amount. While any account holds credit or a paid booking has not ended yet,
  Courtside refuses the change. Pay the credit out first.
* **Admit external bookings** opens booking cards that name the *External* role to people outside
  the club. Without it nobody with that role books, even on a card that names it. While it is on,
  the sign-in page offers registration, and two fields take the **registration text** in German
  and English. The registration page shows it as plain text, for example how guests pay.
  Registration stays closed until whoever runs the instance has set its public address, because the
  confirmation mail links to it.

## Club → Deadlines and reminders

Open *Club → Deadlines and reminders*.

* Set **Reminder before a booking** to 0 to disable reminders. Any other value sets the interval in
  hours.
* Set separate lifetimes for one-time passwords issued to new and reset accounts.
* A password reset code may remain valid for between 15 minutes and one day. The member must
  request a new code after it expires.
* **Waitlist offer window** sets how many minutes a freed court stays reserved for the member whose
  turn it is on its waitlist. 15 minutes is the suggested value. The offer ends when the time starts
  at the latest. While it stands, other members and trainers cannot book the court, and their series
  skip that date. The board and a closure go first: when an admin books the court, creates a series
  over it or moves one onto it, or someone closes the court, the offer ends. The member sees this in
  *My bookings*.
* Under **Attendance** you switch recording on. Members then check in from 15 minutes before the
  start until the end of their booking in *My bookings*, and in an appointment that has started you
  record under *Appointments* whether its players came. A booking with nothing recorded never counts
  as a no-show. **Free the court after** cancels a member booking nobody checked in for 5 to 120
  minutes after its start and frees the court. Left empty, Courtside frees no court. The booker and
  the players receive a message when a court is freed. A freed court does not count as a no-show,
  but the guest fee and the hours stay. If the club had closed the court, both are dropped.

![Lifetimes for one-time passwords and codes and the reminder before a booking.](../screenshots/en/deadlines.png)

## Facility → Courts

A court needs a unique number and a name. Edit both directly in the list and save all changed
courts together.

Deactivate a court that the club no longer uses. It disappears from the court plan but remains in
past bookings and reports. Courtside notifies members whose future bookings are affected. Those
bookings stay; a booking an external player paid for is cancelled instead, and the amount goes back
to their credit.

![The court list with number, name, state and the form for a new court.](../screenshots/en/courts.png)

## Facility → Access points

An access point is a door or gate on the way to the courts. Give it a name and choose the courts it
leads to. Several courts may share one access point, and one court may be reached through several.
If the access point has a keypad, enter its code. It consists of digits only and has as many digits
as **Digits of an access code** on the same page sets.

Under **Access times and codes**, **Access before play starts** and **Access after play ends** set
how many minutes before and after a booking its access code works, 0 to 240 each, 15 suggested.
**Digits of an access code** sets how many digits a new code has, 4 to 8. Codes already stored keep
working after a change.

Change name, courts and code at any time with *Edit*. An empty code field removes the code.
Deactivate an access point that no longer exists. The audit log records that a code changed, never
the code itself.

When a code newly reaches a booking, its booker and every co-player with an account receive a
message with the codes that apply now. That happens when you change a code, create or reactivate an
access point with a code, add a court to an access point with a code, or switch a booking card to
*Bookings receive the access code*. Removing a code or a court and deactivating an access point
send nothing.

**Open to every member** shows an access point's code to every current member at the top of *My
bookings*, with or without a booking, for example for the clubhouse door. The mark needs a code, and
while it is set the code cannot be cleared. When you change the code, set the mark or activate the
access point again, every current member receives a message with the code. Somebody who is no
longer a member no longer sees the code but knows it until you change it.

A court closure opens no door and grants no code. So that the groundskeeper still reaches a closed
court, *Facility → Door codes* shows the fixed code and the emergency code of every active door. With
the groundskeeper role they open the administration there and see this page, and the club
appointments when a booking card names the groundskeeper as a managing role. They cannot change
anything; you keep changing the codes here under *Access points*. Every visit to the door codes is
recorded with their account in the log. When you take the role away, they are signed out and no
longer see the codes, but know them until you change them.

![The access times and code digits, the form for a new access point and an access point with its courts and code.](../screenshots/en/access-points.png)

Whether a booking's players receive the code is decided by its booking card.

An access point without a static code, whose codes a connected access-control system issues, may
keep an **Emergency code**. Set it up permanently on the keypad. It has as many digits as an access
code and must not equal any static code. Courtside never sends it with a booking. Bookers and
co-players ask for it in *My bookings* when their own code is missing or does not work, and only
while their booking's access code is valid. Every request is in the audit log with the account, the
booking and the access point, never the code. Whoever asked for it once knows it until you change
it. Change it from time to time, and after any misuse.

When a Loxone Miniserver is the connected access-control system, you pick a **Loxone group** for each
access point without a static code. A booking's Miniserver user joins that group, so the group
decides which door its code opens. The choice lists the groups Courtside read when it last checked
the Miniserver. When it is empty, a hint takes its place. Press **Check connection** under *Access grants*
then, and the groups appear after the check. A stored group the Miniserver no longer knows shows as
*Unknown group* in the choice. Pick another one or remove it. An access point without a group opens
for no booking code. Its grants fail with the reason *access point has no Loxone group* until you pick
a group.

### Building automation

Floodlight and irrigation stay with your building automation. It asks Courtside at regular intervals
whether a court is occupied and how many minutes remain until its next booking. Courtside never
switches anything itself. Under **Building automation** at the end of this page, **Create key**
creates a key. Courtside shows it and the ready address exactly once, so copy both right away.
**Create new key** replaces it and **Revoke key** refuses every request. Both take effect on the next
request. Without a key, Courtside refuses every request. After creating a new key, enter the new
address in Loxone right away: until then Loxone keeps the last value, so an occupied court stays
occupied there.

The address answers two lines per active court, named after its court number:

```
court1.occupied=1
court1.minutes=0
court2.occupied=0
court2.minutes=37
```

`occupied` is 1 while a booking runs whose card carries *Bookings count as occupied for building
automation*, otherwise 0. `minutes` counts the whole minutes until the next such booking starts,
rounded down. While the court is occupied it reads 0, and when nothing starts within the next 24
hours it reads 1440. A court closure never counts as occupied. A deactivated court is left out of the
answer, and the other courts keep their numbers. Changing a court's number moves its values to a
different command in Loxone.

In Loxone Config, create:

1. one **Virtual HTTP Input** with the address from Courtside as its **URL**, for example
   `https://courts.example.org/api/public/occupancy?key=…`, and a **Polling cycle** of 60 seconds;
2. below it one **Virtual HTTP Input Command** per court and value, for court 1 with the **Command
   recognition** `\icourt1.occupied=\i\v` and a second one with `\icourt1.minutes=\i\v`.

The reference deployment accepts requests over HTTPS only, so your Miniserver then has to poll an
HTTPS address. If you run Courtside behind your own proxy, it is your choice whether this address is
also reachable over plain HTTP. The key then travels unencrypted and reveals occupancy and which doors are held open, never who booked.

A polling cycle of 60 seconds is enough. A shorter one gains nothing, because `minutes` changes only
once a minute. If Courtside or the network is down, Loxone keeps the last value until the next
request is answered again.

What the values trigger is up to you in Loxone:

- **Floodlight**: on while a court is occupied or its minutes are at most your lead time, say 10, and
  it is dark enough, for example from a brightness sensor or the twilight.
- **Irrigation** per court or pair of courts: blocked while one of the courts is occupied or its
  minutes are fewer than run time plus drying time. If the Loxone weather service reports rain, the
  run is skipped.

Two more lines follow for every active access point, named by its id: `door.<id>.open` is 1 while
someone checked in on a booking of one of its courts holds the doors open, and for an access point
open to all members while any hold runs. `door.<id>.expires` gives in Unix seconds how long the
answer holds, two minutes after the poll. A controller that keeps a lock open from it may trust
`open` only while the polls arrive: Loxone keeps the last value when a poll fails or the key is
revoked, and a command's error output does not report it. In Loxone Config:

1. On the Virtual HTTP Input, turn on **Show diagnostic inputs** and set **Number of allowed
   timeouts** to 2. An **Online status** appears below it and drops to 0 as soon as the polls fail.
2. Per door, one command with `\idoor.<id>.open=\i\v` and an **AND** with that command on I1 and the
   online status on I2.
3. Route the line from the Code Touch block to the door output through an **OR**: the Code Touch
   output on I1, the AND on I2, the OR on the door output. Codes then open as before, and holding
   the door open comes on top.

While the online status is 0, every AND is off and the door is closed, even if `open` still shows 1.
Check that before you wire a lock: with a character appended to the key in the URL, the online status
must read 0 within three minutes. Ask your electrician as well whether the door output may stay on for
an hour and longer, because some door openers are built for short pulses only. If it may not, the
hold unlocks the bell instead of holding the door open: a second **AND** takes the door's AND on I1
and the Code Touch's **Bell** output on I2 and goes to I2 of the OR in place of the first. During the
booking a press on the bell then opens the door as long as a code does. Because a press is shorter
than the pulse an active lock needs to unlock, an **Off-Delay** with the Code Touch's `Don`, about
3 seconds, sits between the second AND and the OR. Other controllers
without such a status compare `expires` with their clock. Poll at least once a minute. Before you
wire a lock to these lines, issue a new key and poll over
HTTPS with certificate verification only: whoever can change the answer on its way can otherwise
hold the door open. Codes keep working without this signal.

If Courtside cannot reach the Miniserver to create codes, checking in alone opens the doors. Leave
`COURTSIDE_ACCESS_CONTROL_CONNECTOR` at `none`, turn *Bookings receive the access code* off and
*Doors may be held open while checked in* on for every booking card, member play and guest bookings
included. A player of the booking then checks in from *Access before play starts*, and the door of
its courts stays open until check-out or the booking's end. An access point open to all members
stays open while anyone is checked in, so on a busy evening it stays open throughout. Courtside does
not check that anyone is on site: checking in works from anywhere.

Whoever knows the key learns occupancy and minutes per court and which doors are held open right
now, never who booked or with which card. The key is part of the address and can therefore show up in the log of a router or proxy.
Replace it if it has reached the wrong hands.

## Connecting a Loxone Miniserver

When a Loxone Miniserver is the access-control system, Courtside creates one user on the Miniserver
for every booking with an access code. It is valid only within the booking's window, carries its
code and belongs to the group of its access point. At the end of the window the Miniserver deletes
it by itself. You set this up once, and Courtside then checks the connection whenever you ask.

In Loxone Config you set up:

1. a user group for Courtside with the group rights **Manage users and permissions** and
   **Website/Apps**. Do not give it **Full access** or a permission for any keypad. Without
   **Website/Apps** the Miniserver issues no token. Courtside also needs the right to manage users
   and the right to change their codes, and checks both. If one of these rights is missing, the
   **Login** check reports it.
2. a technical user with a password of its own that belongs to this group only. It is not an
   administrator.
3. one normal group per door or keypad that holds the permission for that access point in the
   keypad's rights. You pick this group in Courtside under *Facility → Access points* as its
   **Loxone group**.
4. no keypad permission for the group **All**. Otherwise every code the Miniserver knows opens there.

Your operator sets in the instance's environment: `COURTSIDE_ACCESS_CONTROL_CONNECTOR=loxone`, a
fixed address of the Miniserver in `COURTSIDE_ACCESS_CONTROL_LOXONE_URL`, and the technical user's
name and password in `COURTSIDE_ACCESS_CONTROL_LOXONE_USER` and
`COURTSIDE_ACCESS_CONTROL_LOXONE_PASSWORD`. The connection applies after the instance restarts.

The fixed address reads `https://192-168-1-47.<serial number>.dyndns.loxonecloud.com:<port>`, with
the Miniserver's local address in dashes. The instance must reach it over HTTPS, through port
forwarding at the clubhouse or a tunnel into the club network. When the clubhouse has only an IPv6
address, as behind DS-Lite, the instance needs IPv6 egress. The operations guide describes it under
*IPv6 egress*, and `courtside doctor` shows whether the host and the application reach IPv6. Since
November 2026 Loxone Cloud refuses the way through the serial number in
`COURTSIDE_ACCESS_CONTROL_LOXONE_SERIAL` to programs other than the Loxone app and Loxone Config,
and the connection check then says so. A relay address taken from the Loxone app or a browser is no
fixed address: Loxone assigns its port anew whenever the Miniserver reconnects, and it may then lead
to somebody else's Miniserver. Without a connection, checking in alone opens the doors on cards that
hold doors open, as described under *Building automation*.

Then press **Check connection** under *Records → Access grants*. In its next pass Courtside checks
five points and reads the groups again. Reload the page a moment later, and each point is listed
with its outcome below the button:

* **Miniserver**: Courtside reaches the Miniserver through the fixed address or Loxone Cloud, its
  certificate is valid and its version is at least 14.2.5.16.
* **Login**: The technical user logs in and may manage users and change codes.
* **Groups**: Every active access point without a static code has a Loxone group, and the
  Miniserver knows it as a normal group. The message names every access point where that fails.
* **Test user**: Courtside creates a user without a group and without a code for two minutes, reads
  it back and deletes it again. If it stays behind, the Miniserver deletes it after two minutes.
* **Keypad** always reads *check at the door*. The Miniserver's interface does not show whether a
  keypad accepts a code. You check that with the door acceptance.

Courtside checks the groups and the test user only after a successful login; otherwise they read
*skipped*.

![Access grants with Check connection, the five checks of a Miniserver, a failing grant with its reason and an installed one.](../screenshots/en/access-grants.png)

### Door acceptance

Run the door acceptance after the setup and after every change to groups or keypads. You need a
booking whose card grants access, on a court behind the access point. You find its code under
*My bookings*. Note it down first: after the window and after a cancellation Courtside no longer
shows it. Setting **Access before play starts** and **Access after play ends** to a few minutes for
the acceptance saves waiting a quarter of an hour each time. Set them back afterwards.

1. The time in the Loxone app matches the clock in the clubhouse, and the booking's user shows the
   same window in the app as Courtside does under *Access grants*.
2. Before the window the keypad refuses the code, within the window it opens, afterwards it refuses
   the code again. An access point that does not lead to the booking's courts refuses it within the
   window too.
3. After a cancellation the keypad refuses the code within a minute.
4. When you move a series appointment to a court behind another access point, the code opens the
   new access point and no longer the old one. A single booking cannot be moved, so create a series
   with one appointment under *Administration → Club appointments* for this.
5. The static code of an access point with a static code still opens as before.
6. Building control: the **Virtual HTTP Input Command** for `occupied` reads 1 while a booking runs
   whose card counts as occupied, and 0 otherwise. The command for `minutes` counts down to the next
   such booking. A court closure reads 0. After **Revoke key** Loxone keeps the last value, because
   Courtside refuses every poll.

The keypad's permission cannot be read through the interface. Courtside therefore never checks it
itself, and points 2 to 5 are its only evidence.

## Facility → Opening hours

1. Enter an opening and closing time for every open weekday.
2. Mark days without play as closed.
3. Use *Apply the same times* to copy one period to several days.
4. Under *Applies from*, choose the first day the week governs. It is today by default.
5. Save the week with the bar at the bottom.

A day in the future schedules the week in advance, such as winter hours from 1 November. Until
then the current hours stay. Past weeks always keep the hours they had. *Weeks* lists the week in
force and every scheduled one. You can edit a scheduled week, move it to another day or remove it.
You do not remove the week in force; you replace it from a day with a new one.

*Closed* is the wrong tool for a temporary closure. *Seasons, holidays and court closures* has
entries of their own for that, see the next section.

Courtside does not save a day when either time is missing. Members cannot book outside the opening
hours. If you shorten opening hours later, Courtside notifies members with affected bookings. Those
bookings stay and remain visible in the court plan. A booking an external player paid for is cancelled instead, and the amount goes back to their credit.

![Winter hours from 2 November, scheduled beside the week in force and open for editing.](../screenshots/en/opening-hours.png)

## Facility → Opening hours → Seasons, holidays and court closures

The link below *Weeks* leads to entries that govern a range of days.

- A **season** replaces the weekly hours from its first to its last day, with hours of its own
  for every weekday. Seasons do not overlap.
- A **holiday** governs before seasons and weekly hours. It has one window of its own or is
  closed all day. A new holiday starts with the weekly hours of its first day; it closes only when
  you tick *Closed*. A holiday may lie inside a season; two holidays do not overlap.
- A **court closure** takes one court out of the plan for whole days, such as a renovation. The
  other courts stay open. Two closures of the same court do not overlap.

An entry starts today or later. Until its first day you can change everything or remove it. Once it
has started, its first day and hours stay fixed; you can still rename it or end it earlier. Ended
entries stay as they were, so past days keep their hours.

Bookings already on a closed day stay, except a booking an external player paid for: Courtside
cancels it and puts the amount back on their credit. Courtside refuses new bookings and moves there. The court
plan names a holiday, and a closed court reads *Court closed*.

When an entry affects existing bookings, the form shows how many before you save. On saving, the
booker and the other players get a message in Courtside and by mail. It names the day, the court
and whether a holiday, a season or a closure is the reason, but not the name you gave the entry.
Whoever has been told hears nothing a second time when you extend the same entry.

![A winter break as a closed holiday and one court closed for a week.](../screenshots/en/availability.png)

## Facility → Booking cards

Booking cards distinguish types of court occupancy, such as a member game, training, league match
or closure. Add one card for every type the club needs.

| Setting | Effect |
|---|---|
| **Label and colour** | Appearance in the court plan. Courtside shows the contrast of the label against the colour and warns below 4.5 to 1 |
| **Allowed roles** | Roles that may book with the card. With no selection, everybody whose membership runs today may book. An account without a membership books only cards that name one of its roles. **External** opens the card to people outside the club, but only while *Admit external bookings* is set in the club profile. External is never a managing role |
| **Managing roles** | Roles that may open, inspect, edit and cancel every booking made with this card |
| **Allowed player counts** | Permitted participant counts. With no value, the card records no participants |
| **Counts against booking limits** | Counts the booking towards the member's open-booking limit |
| **Guests allowed** | Allows named guests |
| **Guest fee per guest** | The amount in the club currency one guest place costs. 0 charges nothing. Each guest keeps the fee that applied when they were booked, unless the booking changes its type |
| **Price per court and hour for external players** | Appears once *External* is among the allowed roles. The amount in the club currency an external player pays for one court and one hour. Other durations cost proportionally, rounded to the cent. 0 charges nothing. Each booking keeps the amount that applied when it was made |
| **Show neutral occupancy** | Shows *Occupied* instead of the card label in the public plan |
| **Bookings receive the access code** | Bookings on this card are the ones the code of their courts' access points applies to. The *Court closed* card does not offer it |
| **Bookings count as occupied for building automation** | Bookings on this card report their court as occupied to the building automation, see *Building automation* under *Access points*. New cards carry it, the *Court closed* card does not offer it |
| **Doors may be held open while checked in** | The booker, a player named on the booking, an administrator or a managing role of the card checks in on a booking from *My bookings* or the managed appointment, and Courtside counts its doors as held open until check-out or the booking's end. Guests check in on their own booking. The person who checked in may extend the booking by 30 minutes at a time, or by one slot when slots are longer, while that time is free. Guests do not extend. Off for new cards, the *Court closed* card does not offer it |

Administrators may use and manage every card. A booking with the *Court closed* card goes before a
reservation from the waitlist. If you clear its allowed roles, every member may close a
court and so end any waitlist offer.

A neutral display does not hide the label from
technical access because the public API still returns it. Do not use confidential labels.

Deactivate cards that are no longer needed. Existing bookings remain in place. A booking an external player paid for is cancelled instead, and the amount goes back to their credit.

![A booking card with label, colour, roles, player counts and further options.](../screenshots/en/booking-card.png)

## Facility → Slot fillers

A slot filler occupies a player slot without representing a person. Examples include a ball
machine or a "looking for a partner" entry.

Enter a label and an optional available count. An empty count allows any number of simultaneous
uses. If all limited items are booked, Courtside refuses further selections for that period.

![The slot filler list with labels, counts and the form.](../screenshots/en/slot-fillers.png)

## Booking rules

Open *Club → Booking rules*. A membership type points to a rule set. The overview shows every rule set
with its state and the membership types it applies to. Choose a rule set there to edit its rules. The *In this rule set* box beside each rule decides whether the set contains it. Each rule set may contain these rules once:

| Rule | Setting |
|---|---|
| Advance booking window | Highest number of days in advance |
| Open bookings | Highest number of open bookings at the same time |
| Maximum booking duration | Highest duration in minutes |
| Cancellation deadline | Minimum number of minutes before the booking |
| Booking barred | Prevents members from booking and moving without another setting |
| Booking hours | Earliest start and latest end of a booking on every weekday |
| Weekly booked hours | Highest number of hours a member may have booked from Monday to Sunday |
| Minimum booking duration | Shortest duration in minutes |
| No-shows | From this many recorded no-shows over the last days Courtside takes no booking of the member |

Opening hours and the booking grid apply across the club, so they sit outside rule sets. Booking
hours narrow the opening hours for one membership type and never widen them. With the facility
open until 11:00 PM, for example, a youth rule set can allow bookings until 8:00 PM. Like the opening
hours, booking hours end at 11:59 PM at the latest. For a window that lasts until closing, enter the
facility's closing time as the latest end. The weekly booked hours count the confirmed bookings and
those awaiting payment that a member booked, by the week they start in. Booking kinds that do not count against limits, such as training
or closures, stay out, and so do cancelled bookings. A booking cancelled or freed only after its
start still counts, unless the club named a reason. Administrators may override the booking
prohibition, the booking hours, the weekly booked hours and the minimum duration for
administrative work. Time and court constraints still apply to them.

Retiring a rule set does not stop it from applying to membership types already assigned to it. It
only removes the set from new selections. Assign another rule set first if the affected members
should receive different rules.

Below the overview, select a rule set for people without a current membership type if
membership-related rules should still apply to them. Opening hours and the booking grid apply even
without this selection.

The selected rule set's name and rules and the rule set for people without a membership type are
saved together. If you choose another rule set before saving, Courtside asks first, because the name
and the rules belong to the selected set.

![Booking rules with the overview of rule sets, permitted ranges and links to global settings.](../screenshots/en/booking-rules.png)

## Club → Message wording

Open *Club → Message wording*. Courtside ships every message in German and English. Here you give a
message your club's own subject and text.

* Choose the **Message** and the **Language**. The page says whether the shipped wording or your own
  applies.
* The list below names the placeholders this message fills, such as `{firstName}` or
  `{instanceLink}` for the address of your Courtside. Placeholders marked *(required)* must stay in
  the text: the username and one-time password, the username and code. A one-time password or code
  may not appear in the subject and stands on its own in the text, separated by spaces, so it never
  becomes part of a link. The subject stays on one line.
* *Preview* fills your draft with example values and stores nothing.
* *Save wording* may ask for your password once more, because the wording also covers messages that
  carry sign-in details. The next message of this kind and language uses it.
* *Restore shipped wording* removes your wording for that language.

The wording changes only what a message says. Who receives it, whether it is sent and whether a
member may switch it off stay the same. If Courtside cannot fill a stored wording when it sends the
message, the shipped wording goes out. Every change appears in the change log.

![Message wording with the choice of message and language, placeholders, subject and text.](../screenshots/en/message-wording.png)

## People → Membership types

A membership type has a label, a rule set and an import setting. The overview shows each type in
one row, or one card on a phone, so the rule sets of all types can be compared one below the
other. *Edit rules* opens exactly the rule set the type uses.

Enable **Open an account on import** if imported members of this type should receive an account.
Courtside sends a welcome message and then the one-time password to the recorded email address.
If your instance limits outgoing mail per hour, a large import's messages go out over several hours,
and the message statistics show how many are still waiting. A member who asks for a password reset
meanwhile gets the code ahead of the waiting import messages.
Existing accounts remain unchanged.

Retiring a type preserves existing assignments and booking rules. The type can no longer be
assigned to new memberships.

![Membership types with rule set, state and the account setting for imports.](../screenshots/en/membership-types.png)

## People → People and accounts

Add a new person at the top. Below it, the overview shows name, username, account state, access,
membership type and roles, together with the number of people the search and filters match. A
disabled account carries a colour and a mark of its own. The access column says whether credentials
have not been issued yet, are issued or have expired, or whether the member has chosen a password of
their own. The **Access** filter set to **No password of their own yet** lists everybody who has not
chosen one yet. On a phone, sort with **Sort by** and **Order**. You can correct first name, last
name and email address later. The search finds people by name or email
address. When somebody with the same email address already exists, Courtside names them before the
new person is created. A second click on **Create** creates the new person anyway.

![The people list with search, filters and the main account details.](../screenshots/en/admin-roster.png)

After opening a person, you can edit these areas:

* **Person** contains first name, last name and email address.
* **Membership** contains type, start and end. End a membership instead of deleting it. You can
  correct the end date later. The end is the first day the person is no longer a member.
* **Membership periods** lists every period of this person, including a change of type or a
  return. A period may begin in the future and holds from its first day only. Two periods may not
  overlap. Correct or remove a period recorded by mistake there.
* **Account** contains username, the language used for notifications, roles, state and credentials.
  An account requires an email address.

### Send credentials

Before sending, Courtside shows the destination address and warns about shared addresses. The
one-time password goes directly to the member and is not displayed to the board. A new account
receives a welcome message first; new credentials for an existing account do not.

New credentials replace an existing password and end every session for the account. Only use this
function when the member cannot recover the account without help.

Administrators can change an email address and then request new credentials. Courtside then tells
the previous address that the account's email changed, without naming the new one, so correcting a
mistyped address also sends that notice to the mistyped mailbox. The change log records
both actions with their time and acting account, but it records neither the address nor the
password. Organisational controls, such as sharing responsibility between several people, remain
the club's responsibility.

### Lift no-shows

For a person with an account the **No-shows** section lists the recorded no-shows that still count.
**Lift the no-shows** keeps them recorded but stops them counting, which ends the block of the
*No-shows* rule. A no-show recorded later counts again.

### An external person becomes a member

When somebody who registered as an external person joins the club, do not create a new person.
Find them by name or email address, open them and enter the new membership under **Membership
periods** or **Membership**. Username, password and bookings stay. Courtside adds the
*Member* role unless the membership is already over. The *External* role stays until you clear it
under **Account**. The audit log records the new period and the added role. The import never links
to an existing person by itself.

### Deactivate an account

Deactivate the account when a person should no longer have access. Courtside ends every session.
Bookings and reports remain intact. You can enable the account again later.

### Export one person's data

*Answer a data access request* creates a file containing data about this person. It includes person
and account details, membership, bookings with the time an open place was offered, series, the
person's own waitlist entries and the waitlists that name them, messages, notification entries with
the booking or waitlist entry each concerns, opt-outs, import references and related change-log
entries. It also includes credit entries with their reason, PayPal payments and refunds, recorded
attendance, doors held open, and the name and times of second factors. It leaves out passwords, codes
and keys, running sessions, and import previews, which end by themselves. The reason of a credit entry
is free text and may name other people. Inspect the file before sharing it. Creating the file is itself written
to the change log.

You can export the whole people list as CSV. It may also include member numbers from one import
source.

## People → Import

Use the import when another membership system holds the club's authoritative list. The process has
three stages: source, preview and execution.

### Example acceptance run

The [complete example file](/examples/roster-import-example.csv) contains 24 fictional people:
18 adults and 6 juniors. The
[changed example file](/examples/roster-import-example-update.csv) contains 23 of those people.
It changes the email address of `EX-1001`, assigns `EX-1002` to the `Junior` category and omits
`EX-2006`. Every address uses the reserved `example.org` domain.

Prepare a fresh test instance for a repeatable run:

1. Create active membership types named `Adult` and `Junior`. Enable *Open an account on import* for
   both when the run should also exercise account creation.
2. Create an import source named `Acceptance example` with UTF-8 and a semicolon separator.
3. Map the columns as follows:

| CSV column | Courtside field |
|---|---|
| `Member number` | Member number |
| `First name` | First name |
| `Last name` | Last name |
| `Email` | Email address |
| `Category` | Category |

4. Map `Adult` to the membership type with that name and `Junior` to the membership type with that
   name. Mark first name, last name, email address and category as fields owned by the source.

Run the files in this order:

| Step | File and mode | Expected result |
|---|---|---|
| First import | complete file, complete list | The preview shows 24 new people, 18 `Adult` and 6 `Junior`. With account creation enabled, it plans 24 accounts. After execution, a roster that previously contained only the administrator account contains 24 additional people. |
| Repeat | complete file, complete list | The preview contains no person change, new membership or new account. |
| Partial list | changed file, partial list | The preview changes two people. `EX-2006` keeps an active membership because a partial list ignores missing rows. |
| Restore the baseline | complete file, partial list | The two changed values return to their original values. All 24 imported memberships are active in their original state. |
| Complete list | changed file, complete list | The preview changes two people and warns about one ending membership. After execution, all 24 people remain stored and 23 have an active membership. The member-only account belonging to `EX-2006` is disabled. |

Run the last step only on a test instance. A later import does not automatically enable an account
or restore a member role removed by a complete-list import.

### 1. Describe the source

Enter the label, separator, character set and column mapping. Map external categories to membership
types in Courtside.

If your export also lists resigned or deceased members, choose *Not in the roster* for their
category. Courtside reads only the category of such a row, stores nothing of it and shows only
their number in the preview. Someone already imported whose row carries such a category in the
next complete list loses their membership like someone missing from the file. A category that is
neither mapped nor left out still stops the import.

If your export gives young people and adults the same category, you can *Split by birth year*. Map
a column to the *Birth date* for that. Courtside reads `DD.MM.YYYY`, `YYYY-MM-DD` or the year alone.
Each age band starts at an age, the first at 0, and names a membership type. The age a person
reaches in the current calendar year counts, so someone who reaches a bound next year moves with
the first import of that year. A row without a readable birth date gets the type mapped to the
category itself, and the preview counts such rows. Courtside stores neither the birth date nor the
year and shows in the preview only that a type came from an age band. A split requires the source
to own the membership type. Guardian relationships are still ended by the board.

Mark the fields that this source should own. Every later import overwrites owned fields on existing
people. Unmarked fields remain unchanged. New people still receive every mapped value from the
file during their first import.

Review this choice carefully for the email address. Courtside sends one-time passwords and account
recovery codes there.

The example file used for mapping stays in the browser and is not uploaded.

If your export has no header row, choose *By position*. Courtside then shows the first rows of the
example file in numbered columns, and you give each field a column number. The form takes the
number of columns from the example file. If the browser cannot show the character set, you enter
it yourself. If the first row looks like a header, the form says so, because read by position it
would be imported as a member.

Courtside refuses a file with a different number of columns before it reads a single row. That
way no value lands in the wrong field when the club software adds or drops a column. If you switch
a saved source to the other way of reading, the form asks before it saves. The next file is then
read the new way.

![The import source with file format, column mapping and fields owned by the source.](../screenshots/en/import-source.png)

### 2. Review the file

An upload first creates a preview and does not change any person. The preview shows the file name,
row count, checksum, changes, skipped rows, possible duplicates, shared email addresses and planned
accounts.

If Courtside refuses the file, the reason appears right below the button. A preview of the
previous file then disappears, so nobody takes it for the result of the new one.

Courtside does not store the file itself. It keeps the calculated changes, including names,
addresses and member numbers, until the preview expires.

Choose the correct mode:

* A **partial list** only changes people contained in the file.
* A **complete list** ends memberships whose rows are missing. Accounts with only the member role
  are deactivated. Accounts with additional roles remain enabled but lose the member role. Both
  cases end their sessions.

An import identifies people only by source and member number. Link people who already exist before
execution, or the import will create duplicates. Review similar names and shared email addresses by
hand.

### 3. Run the import

Review the summary and select *Run import*. If the share of ending memberships exceeds the source's
threshold, Courtside requires another confirmation. It saves the complete set of changes in one
database transaction.

A later correct import does not automatically reactivate accounts or restore removed member roles.
After importing an incomplete file by mistake, enable affected accounts and assign their member
roles again.

## People → Credit

External players can hold credit with the club, for example after paying cash at the clubhouse. The
*Credit* page is open to administrators and the **Treasurer** role. Without a search it lists every
account that holds credit. The search finds external accounts by name, email address or username.
Administrators find the page under *People*, treasurers directly in the sidebar.

![An external player's credit with balance, entries, a cancelled PayPal payment to return and the form for credits and payouts.](../screenshots/en/credit.png)

A chosen account shows its entries, newest first, with the balance after each. **Credit** adds money
to an external account, **Payout** returns credit. An entry lies between 0.01 and 10,000.00 in the
club currency and needs a reason of at most 200 characters. The player sees it in their account, so
write nothing they should not read. Courtside refuses a payout beyond the balance. Without a fresh
password proof Courtside asks for your password.

Entries can be neither changed nor deleted. You correct a mistake with an entry in the other
direction. The change log records every entry with amount and kind, without the reason. A player
holding credit cannot close their account until you have paid it out.

When an external player books a priced booking type, Courtside takes the amount from their credit.
If it does not cover the amount, they pay the whole amount by PayPal when you have switched PayPal
on; otherwise Courtside refuses the booking. A cancellation before the deadline
returns the amount, a cancellation by the club does until the booking starts. Both entries appear in the ledger as
*Booking paid* and *Refund after cancellation*. You cannot record either by hand. A PayPal payment
appears as *Paid with PayPal* next to *Booking paid*, so the balance stays the same. A PayPal payment
that arrives after Courtside has released the court becomes credit and appears as *Late PayPal
payment as credit*.

### Returning a PayPal payment

When a player wants the money of a cancelled PayPal booking back in their PayPal account instead of
as credit, you return the whole payment through PayPal. Such a payment shows **Return to PayPal** in
the ledger. Courtside names the amount first and takes the credit from the payment back in the same
step, shown as *PayPal refund*. Without a fresh password confirmation, Courtside asks for your
password.

You can only return a payment whose booking was cancelled and refunded, or a late PayPal payment that
became credit. There are no partial amounts. When the player has already spent the credit, the ledger
shows the reason instead of the button. The same applies when PayPal is switched off or the payment
comes from the other environment or from another PayPal account. Each payment can be returned once.

Next to the refund the ledger shows how it ended. *Returned through PayPal* means the money is on its
way and the player gets a message. When PayPal refuses, the reason appears next to it and Courtside
puts the credit back as *PayPal refund reversed*. Another attempt through PayPal is then not possible,
so pay out by hand. *Unclear, check the PayPal account* means PayPal gave no clear answer. Courtside
asks again every few minutes and keeps the credit taken meanwhile. If it stays unclear, look in the
club's PayPal account. If the money did not go back, put the amount back with a **Credit** entry.

## PayPal

The *PayPal* page is open to administrators and the **Treasurer** role and sits next to *Credit*.
There you enter the client id and secret from the club's PayPal developer account, choose
**Sandbox** for trying it out or **Live**, and switch payment by PayPal on or off.

![The PayPal settings with the sandbox warning, client id, environment, switch, secret state and a checked connection.](../screenshots/en/paypal.png)

You can enter the secret but never read it again. Courtside encrypts it with the instance key and
shows only since when one is stored. Leave the field empty when saving and the stored secret stays.
You can switch PayPal on only once one is stored. When you change the client id or the environment,
enter the matching secret again. Saving and removing ask for a fresh password proof. The change log records
what changed, without the client id and the secret.

While sandbox credentials are stored, the page warns you: in the sandbox Courtside confirms
bookings with test money, and the club receives no real money for them. Switch to **Live** for real
payments.

While a player pays at PayPal, Courtside holds their court for 15 minutes, at most until the
booking starts. If you cancel such a booking or close the court, the hold ends without a message. When you change the client id or the
environment, switch PayPal off or remove the credentials, Courtside ends the open payments of the
old credentials and frees their courts. If PayPal had already collected money, the player usually
gets their booking or credit as soon as PayPal shows the payment. In rare cases the payment shows
only in the club's PayPal account, and the club returns it there.

**Check connection** asks PayPal with the stored credentials, not with what the form currently
holds, so save first. If PayPal refuses, Courtside shows the reason PayPal gives. If PayPal cannot
be reached, Courtside says so.

The instance key is not in the database. Whoever runs the instance backs it up with the database
backup. If it is missing after a restore, Courtside does not start.

## Records

The **Records** area has nine views. The next section describes *Retention*.

* **Statistics** opens on the last full month. At the top you choose another period: 7 days, 1, 3,
  6 or 12 months up to today, everything since the first booking, the previous calendar year or two
  dates of your own. The period is part of the page address, so a bookmark opens the same figures
  again. Every key figure states its change against the equally long period before. All figures
  are totals and name nobody.
  * Utilisation shows occupancy, booked and closed time, the progression week by week or month by
    month, a table by weekday and hour, and the figures per court and per booking card. Occupancy
    is booked time divided by open time without closures. Each day uses the opening hours in force
    on it. Time played outside the opening hours does not count.
  * Booking behaviour shows confirmed and cancelled bookings, the cancellation rate, series and
    single bookings, guests and the slot fillers used.
  * Members shows the members at the end of the period, joins, leavings, active members, membership
    types and accounts. An active member holds a membership at the end of the period and booked or
    was entered into a confirmed booking within it. For periods whose bookings have been
    pseudonymised, this figure is unavailable.
  * Messages counts per kind how many are in progress, handed over, refused or failed.
* **Usage** answers four questions for a period, by default the last full month, or for two dates
  of your own. It counts the bookings that start in the period and names nobody.
  * Capacity shows which booking card and membership type took how much of the open court time.
  * Cancellations splits into those by the member, by the club and the bookings released without a
    check-in. The club's cancellations appear by the reason it gave.
  * Attendance counts attended bookings, no-shows that still count and lifted ones. A booking with
    nothing recorded counts in none of them.
  * Refused by the rules counts the booking, series and cancellation attempts the rules refused,
    by rule.

  A card or membership type fewer than three members stand behind never appears on its own line.
  It joins *Other*, so the totals stay whole and nobody can be read from a small group.
* **Data export** creates CSV files for bookings, members, the change log and the message log. You
  pick the separator and character set for each download; the import source's settings stay as they
  are. The booking export omits the person who booked. The member export contains personal data and
  creates no change-log entry. Without a period the two log exports hold every entry up to the
  moment of the download, with names as the log views show them. Each log export appears in the
  change log with "Whole instance" as its subject. A value starting with `=`, `+`, `-` or `@` gets a
  leading apostrophe, so the spreadsheet reads it as text and runs no formula.
* **Change log** lists administrative changes with time, subject and acting account. A booking
  appears as its courts and its current time, a series as its courts and its current first
  appointment, even for an entry recorded before a later move. Search by a subject name, a court
  name or a username and narrow the result by kind of change and time range when needed. *Load
  more* keeps the active filters; *Clear filters* returns to the complete log.
* **Message log** shows delivery state. *Handed over* only means that the mail server accepted the
  message. Final delivery is recorded by the mail server, not Courtside.
* **Operational log** shows recent records from the application, database and reverse proxy after
  pre-storage redaction. Filter by reported source, severity, club-local time, message or trace ID. Warnings
  about unavailable, expired or incomplete evidence are part of the result. The view is not a
  durable log archive and cannot inspect arbitrary server containers. The source is not
  authenticated: a local process on the server can imitate one of the fixed source names.
* **Operator health** shows what the instance can prove about itself: version, database schema,
  mail handover, public address and latest backup. Each check is *Healthy*, *Failing* with the place
  that fails, or *Not evidenced*. Not evidenced does not mean healthy. It means Courtside holds no
  evidence. The latest backup stays not evidenced until the operator records its time. The view
  checks when it opens and when you press **Check again**. It raises no alarm on its own. A warning
  about a backup that is too old belongs in the operator's own monitoring.

![Operator health with healthy checks, a failing one naming its mail server and a backup without evidence.](../screenshots/en/operator-health.png)

* **Access grants** shows which codes a connected access-control system holds per booking. Every
  booking whose card grants access receives its own code there for the access points of its courts.
  An access point with a static code gets no code per booking: only its static code opens it.
  Courtside installs the code once the booking is as close as members may book ahead. More distant
  dates of a series follow later. A grant is *Waiting*, *Installed*, *Being removed* or *Failing*.
  Failing ones come first, with the access-control system's last answer. Courtside tries again after
  one, five, fifteen and sixty minutes. After the fifth failure or a refusal the grant is failing.
  Fix the cause in the access-control system and press **Send again**. Courtside keeps trying a
  removal without end. Above the list you see what the access-control system answered when it was
  last checked. **Check connection** checks the connection step by step, as *Connecting a Loxone
  Miniserver* describes. The view never shows the code itself. Without a connected access-control
  system the list stays empty and bookings work as before.

![Statistics with the period choice and the utilisation key figures with their change.](../screenshots/en/utilisation.png)

## Records → Guest fees

The *Guest fees* page shows which member brought how many guests in a period and what they owe for
them. Administrators and the **Treasurer** role may open it. Administrators reach it from *Data
export*, treasurers directly from the sidebar.

![A year's guest fees with member number, guest places and amount per member.](../screenshots/en/guest-fees.png)

Without a choice of your own it covers the current calendar year, and a period spans at most 366
days. Every guest place with a fee above zero counts when its booking is confirmed, started within
the period and is over. Cancelled bookings and bookings not yet played do not count, unless they
were cancelled or freed only after their start. If such a booking should cost nothing, name a reason
when you cancel it. If it is already cancelled, leave the amount out when you charge the member. The fee belongs
to the account the booking was made for, also when a guardian booked for their child. If the club
changed its currency, a member has one row per currency. Guest places from bookings that no longer
name a member after the retention period, or whose account was closed and anonymised, appear only
as a count.

*Download the file* saves the list as a CSV file with one member number column per import source, first
name, last name, email address, guest places, amount and currency. With a semicolon as separator the
amount carries a decimal comma (`25,00`), otherwise a decimal point (`25.00`). Courtside marks nothing as
invoiced. Every opening and every download is in the change log with its period, without names or
amounts.

## Records → Retention

Here the club decides how long it keeps personal records after they end. Courtside sets no period.
A category without a period stays untouched, however old its records are. Which period is lawful
is the club's decision as the controller. The [privacy kit](privacy-kit.md) helps to document that
decision but is no legal advice.

There are three categories, each with a period in months from 1 to 1200:

* **Bookings** pseudonymises bookings and series that ended before the period. Bookers, the
  accounts that cancelled or moved them, notes, member players and guest names disappear. Card,
  courts, times, status and the number of guest places stay, so utilisation, usage and booking
  counts keep counting these bookings.
* **Former members** removes a person whose membership ended before the period and whose accounts
  have neither signed in nor been opened since. Their accounts and everything attached to them go
  with them.
* **External accounts** anonymises the account of an external player without any membership that
  was neither opened nor signed in since the period and has no booking of its own from that day,
  an upcoming one included. Name, email address, username and password go, and its bookings stay
  without a name. An account the player closed is already anonymous and is not counted. An account
  holding credit stays until you have paid it out. Its credit entries stay without their reasons.

Before you set a booking period, know what you lose: for pseudonymised periods the statistics no
longer count active members, and usage can no longer attribute that capacity to a membership type.
A departure is not handled by retention: a member who leaves is recorded with *End membership*,
and only the period removes the person later.

A run always starts with *Create preview*. The preview changes nothing. It counts how many
bookings, series, former members, accounts and external accounts a run would cover now and names the people it cannot
reach yet, with the reason:

* An account of the person holds the *Administrator* role.
* A booking or series that stays still names the person.
* The person is waiting for a court.
* An account of the person has credit entries. They are never deleted, so the person stays.

*Open person* takes you to that person so you can resolve the reason. Only after you confirm in the
form that the run cannot be undone does *Run for good* apply exactly that preview. Without a fresh
password proof Courtside asks for your password. A preview is valid for 30 minutes, only the
account that created it can run it, and it runs at most once. Anybody who signed in again since the
preview is skipped and counted. The change log records the periods and the figures of a run, never
the names.

![Retention with its three categories and one period per category.](../screenshots/en/retention.png)

## Two rules that hold everywhere

Courtside keeps the domain history. Deactivate or retire courts, booking cards, rule sets,
membership types and accounts. End memberships. Do not delete these records if past activity must
remain traceable. Only *Retention* removes personal records once a period has passed.

Input mistakes remain correctable. Edit names, usernames and dates in the relevant administration
page. No direct database access is needed.

![An editable membership with type, start, end and the action for ending it.](../screenshots/en/person-membership.png)
