# The tracker

The project board [Courtside](https://github.com/users/jegr78/projects/2) is the overview. Every
open issue that is *work* is on it, in `Todo`, `In Progress` or `Done`. A piece of work that is not
on the board is a bug in the tracker, not a gap in the board.

* **Status lives in two places and no hand-maintained third copy.** The board says what is moving.
  A parent issue's sub-issue panel says how far its children have got. The parent's *body* says the problem, the
  scope and what "done" means, and it never repeats the panel: no `- [ ] #nnn` checklist, no
  "Delivered" or "Open" section.

  A hand-maintained copy beside a real link is the copy that rots, and it rots silently because
  nothing verifies it. This tracker has already carried a parent claiming that delivered work was
  open, that a resolved question still needed a decision, and that a shipped navigation bar did not
  exist. Every one of those sentences was true on the day it was written.

  The 0.1.0 release parent is the one deliberate exception: its marked status comment is generated
  from the native sub-issue relationships, milestone and published release rather than edited by a
  person or agent. `tools/release-plan-sync.mjs` verifies its editable contract against those
  relationships, updates only that comment after relevant issue changes and on a daily safety run,
  and reopens the parent if somebody closes it before its work and release are complete. A plan
  relationship or contract change is not finished until that sync succeeds locally or through its
  dispatch workflow. Locally, pass a current token only to that process with
  `GH_TOKEN="$(gh auth token)" node tools/release-plan-sync.mjs --repository jegr78/courtside
  --issue 826`. Never edit the generated comment.

* **Scope a parent records is scope somebody tracks.** When a parent body settles a shape for four
  subjects and only three of them become sub-issues, the fourth is a decision nobody holds: it does
  not appear in the panel, so the parent reads as complete while part of what it agreed is
  unbuilt. Either the fourth gets a child issue or the body stops claiming it.

* **A closed sub-issue is not a closed parent.** Before closing a parent, read its own "Done when"
  against the code rather than the count in the panel.

* **Not every tracker entry is work.** `.github/ISSUE_TEMPLATE` carries the kinds. A `bug` behaves
  differently from what the documentation or the UI promises, `debt` is a shortcoming with no
  decision behind it, and an `operations` requirement binds whoever deploys and runs an instance.
  A `decision` records a completed choice; a `known-limit` records a consciously accepted product
  limitation. Both close once their reasoning and reopen condition are written down, retain their
  record label and stay off the board. Read them with `is:closed label:decision` and
  `is:closed label:known-limit`. A choice that still needs a maintainer answer uses `question`,
  remains open on the board, and includes a concrete recommendation, alternatives and the work it
  blocks. A limitation planned for remediation is work: replace `known-limit` with the appropriate
  work label and put it on the board and in its target milestone. The scheduled-run tracker owns the
  `nightly` issues: it opens one per failure class and reopens it if that class returns. It never
  closes one. A person closes it after recording its cause, its answer and evidence for the affected
  check. A correction that only GitHub can exercise needs a real run of that check; an external
  outage may close once its logs establish the cause. An unrelated failure elsewhere in the same
  workflow does not keep the incident open.
