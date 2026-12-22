# Frontend design

The court plan is the product surface. It answers whether a court is available at a particular
time before it asks a member to manage an account or a booking. Product screens therefore use the
court plan as their visual reference rather than a generic application component library.

## Colour

The structural palette has five named values:

| Token | Dark value | Meaning |
| --- | --- | --- |
| Shade | `#17211D` | Dark surfaces and text in the light theme |
| Clay | `#B85C38` | Standard occupied-court colour |
| Ball | `#D7E24B` | Own booking and deliberate attention |
| Line | `#FCFBF9` | Court lines, light surfaces and dark-theme text |
| Dust | `#E8DDD4` | Closed courts and quiet light-theme surfaces |

The default primary action colour and the `--cs-clay` token use the darker `#AF5030`; Clay's
`#B85C38` is the member booking card's colour in the court plan.

CSS uses semantic surface, text, border and form tokens derived from this palette. Dark is the
default theme. Light changes those semantic tokens but does not introduce a second palette. Large
gradients are not part of the product surface.

Notices and the environment banner are the exception: their `--cs-notice-*` and
`--cs-environment-*` tokens take red, amber and emerald from Tailwind's palette, because an error,
a warning and a success need colours the court palette does not carry. A notice has four tones.
Error announces itself as an alert; warning, info and success announce themselves as a status,
because nothing failed.

A page whose first read failed shows the error notice with a secondary control that repeats that
read. A refused action gets no such control, because its own button already repeats it.

Club configuration controls the logo, name, primary action colour and focus accent. Club colours
must not replace free, own, occupied or closed court states. Action text is selected for contrast
against the configured primary colour.

## Type

Archivo is the product and interface typeface. Geist Mono is limited to times, dates and compact
values where tabular alignment carries meaning. Both variable fonts are bundled through Fontsource
and served by the application. Their SIL Open Font License 1.1 notices are distributed as
`font-licenses.txt` with the web client.

## Brand ownership

The configured club logo and club name lead the application. If no logo exists, the monochrome
Courtside court mark is the neutral fallback. Courtside's own identity remains subordinate in an
installed single-club instance. Where the mark stands on its own, as `icon.svg` and the installed
app icon, it is drawn in the palette: Line court lines on a Shade tile, with the alley in Clay.

A root-relative logo keeps the request within the club instance and is preferred. An HTTPS logo on
another origin remains supported for clubs without a local asset route, but its host receives the
visitor's IP address and the Courtside origin through the browser request. Plain HTTP logos are
rejected.

## Language and theme

German is the initial language and English is available at every point in the application. An
explicit browser choice wins over an account locale and persists locally. Theme selection follows
the same rule, with dark as the initial value. Neither preference depends on translated text or an
authenticated session.

The account-menu control shows the active username before it opens. Long usernames wrap instead
of being clipped. My account is its single account destination; Profile appears before Account
security on the shared page. Existing security links still reach that section directly, with
scroll and keyboard focus on its heading. The phone's primary navigation gains no destination.
Profile fields are read-only text with translated assigned roles and an explicit empty-role
state. Unavailable or offline identity is labelled as unavailable, without inventing name parts
or displaying the offline booking fallback's synthetic role as an account assignment.

Date and time editors follow the application language even when the browser uses another language.
Submitted values retain their ISO format. They accept single-digit days, months and hours and
refuse a two-digit year. An entry that cannot be read never replaces the stored value: the field
names the expected format once it is left, and its form, save bar or dialog action refuses to run
until the entry is corrected or cleared.

File fields follow the application language as well. The native file input stays in place for
keyboard and assistive technology, while the visible trigger and the chosen file name come from
the application's messages.

## Saving

Every administrative page commits its edits through one save bar. The bar appears once a field
differs from what the instance stored, names the page or entry it saves and offers to save or to
discard. It holds the page's one entry in the unsaved-changes registry, so leaving the page or
reloading it asks first. Opening another entry on the same page asks too when that would replace
the open form. An answer to a save keeps what was typed since the save was sent. A page that writes several records sends them one after another in the
order the page shows them and stops at the first refusal. What was written stays written, the
refused part and everything after it stay unsaved, and the message names the refused part.

Actions that stand apart from a page's fields keep a button of their own, labelled with what it
does: creating something, uploading or removing a logo, activating or deactivating, ending a
membership and sending credentials.

## Accessibility

Colour is never the sole carrier of state. A setup step's badge adds a symbol and an outline to
its tone: a check mark on a solid border when complete, an arrow on a heavier border while open and
a circle on a dashed border when optional. Interactive controls retain visible keyboard focus,
and reduced-motion preferences suppress non-essential transitions. Times use tabular numerals.
Modal surfaces, inputs and controls consume the same semantic tokens as the page instead of
maintaining theme-specific component variants.
Checkboxes and radios stay native elements and draw their box from the control tokens and their
checked fill from the club's action colour; under forced colours the system draws them. A file
input's trigger reads as a secondary button, and every colour field offers hex entry beside the
picker.
