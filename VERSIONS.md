# Versions

Inbox moves version by version. A version is finished when its exit gate passes, with evidence in `quality/EVIDENCE.md`. No task of a later version is worked on before the gate of the one before it has passed. The standard the gates point at is `QUALITY.md` in the planning repo (levels 1, 2 and 3).

**Where things stand (2026-11-21):** the V1 gate has **not** passed. Code for V2, V3 and V4 exists because all 200 tasks were worked through in hours; that code stays, but its ticks do not count. In `TASKS.md` those are marked `[~]`: built early, to be verified again when its version is reached.

| Version | Tasks | State |
|---|---|---|
| V1 | 1 to 24 | Built. Gate not passed. Being audited now: `QUALITY-AUDIT.md` |
| V2 | 25 to 76 | Built early. Not verified. Does not count |
| V3 | 77 to 156 | Built early. Not verified. Does not count |
| V4 | 157 to 200 | Built early. Not verified. Does not count |

## V1: it works from one command, it is honest, it is safe

- **Roadmap month:** December. Tasks 1 to 24.
- **The user's problem:** "Messages from customers reach me in three places and I am afraid to let software answer for me."
- **After V1 a user can:** start a demo with one command and no key; see website chat, email and text arrive in one list; read a drafted reply; send it, change it or throw it away; take a chat over from the AI; trust that nothing is sent without their yes, that nothing is sent twice, that a stop request is kept, and that another account cannot see their data.
- **Exit gate: QUALITY level 2 (public release), for the V1 scope.** Pass or fail:
  1. Every level 1 and level 2 check passes for the V1 code, each with a line in `quality/EVIDENCE.md`, or is ruled not to apply by the owner in writing.
  2. `npm test` passes from a clean clone with no key and no network (C1), and on CI on the default branch (C2).
  3. Each of the four core rules has been broken on purpose and seen to turn a named test red (C4).
  4. The answer flow has at least one recorded run against a real model (C6, D2). **Gate item: needs the owner's key.**
  5. Every README claim has a row in `quality/CLAIMS.md` (L1), and `KNOWN_ISSUES.md` lists every failing check (N1).
  6. The owner has walked `MANUAL_TEST.md` steps 1 to 19 and said yes (N3). **Gate item: needs the owner.**
  7. The owner has ruled on the conflicts listed in `QUALITY-AUDIT.md` (word matching, deleting rows, hard limits, chat answers without a yes). **Gate item: needs the owner.**
- **Tag when passed:** `v1`.

## V2: a working desk that answers well on realistic inputs

- **Roadmap months:** January to March. Tasks 25 to 76.
- **The user's problem:** "I can see the messages. Now I need to work through them as a team, and I need the answers to be right."
- **After V2 a user can:** run a day's queue with status, owner, priority, tags, notes, saved replies and search; keep a knowledge base with versions; see where each answer came from and get "I do not know" when there is no source; have conversations routed to the right people in business hours with reply-time targets; receive a clean hand-off from the AI with a summary.
- **Exit gate: QUALITY level 2, for the V2 scope**, and in particular: an eval set of realistic questions with a recorded real-model pass rate and zero wrong answers given (D1 to D4); the hand-off and routing rules proven on inputs not written by the author of the rules; every V2 claim in the README mapped to proof.
- **Gate items:** a model key; realistic (still made-up) inputs reviewed by the owner.
- **Tag when passed:** `v2`.

## V3: channels, actions, analytics and enterprise controls

- **Roadmap months:** April to August. Tasks 77 to 156.
- **The user's problem:** "I want to run this on my real mailbox and text line, let it act in my other systems, see what is happening over time, and pass my company's review."
- **After V3 a user can:** connect a real mailbox and a text line; add a messaging channel; let the desk look up an order or fill a form, each held for a yes; read honest reports; set roles, single sign-on, retention; export or erase a person; check the audit trail.
- **Exit gate: QUALITY level 2 for the V3 scope, plus the level 3 checks that V3 itself claims** (G3, G4, H3, H5, H6, K4). One real send by email and one by text to addresses the owner controls, recorded.
- **Gate items:** a mailbox, a carrier account, a sign-in system, the owner.
- **Tag when passed:** `v3`.

## V4: a platform, at scale, 1.0

- **Roadmap months:** September to November. Tasks 157 to 200.
- **The user's problem:** "I want to build on it, host it properly, and rely on it."
- **After V4 a user can:** use the public API and client; move in from another desk; run it on a Postgres server in a container; upgrade, back up and restore; use it in another language and with assistive technology.
- **Exit gate: QUALITY level 3 (enterprise ready), all 84 checks.** Includes an SBOM, signed releases, a restore drill, Docker run and recorded, the manual test on a second machine, a named maintainer, and an independent security review.
- **Gate items:** Docker, a second machine, a host, a maintainer, a reviewer.
- **Tag when passed:** `v1.0.0`.

## About the tag `v1.0.0-rc.1`

It was put on the private repository before this plan existed, and it claims more than has been verified. It should be removed. It is left in place until the owner or the lead session says to delete it, because deleting a pushed tag is not something to do unasked.

## After the 200

`TASKS-NEXT.md` (201 to 240) was started before this plan. Twelve of its tasks were built. They are also "built early" and do not count. No more of it is worked on until V1 passes.
