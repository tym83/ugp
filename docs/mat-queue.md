# Mat queue and club seeding

## Organizer workflow

Open `/organizer/<event>/queue` from the organizer console. Choose a rest interval
(default: three intervening bouts), optionally group medal bouts, and calculate the
queue. Queue scheduling is opt-in per event: `queueRevision = null` means it has
not been enabled. Once enabled, bracket builds and result submission, correction,
and undo recompute it inside the same transaction.

Existing category mat assignments are initially treated as pinned. Select automatic
assignment to release a category, or select a mat to move and pin it. Unpinned
categories use longest-processing-time balancing by actual bout count, excluding
BYEs. A category with real completed or running bouts cannot move, preserving mat
history. Categories remain on one mat. Moving a bout up/down persists priorities;
the entire operation rolls back if it would violate dependencies or rest.

The view refreshes every ten seconds. Only the head of an idle mat's queue can be
called. Calling marks it RUNNING and increments its version. Both feeder bouts must
be completed and both athlete slots populated. An athlete already running on
another mat cannot be called. Event-scoped organizer authorization protects writes;
a revision check rejects stale commands. Changes are audited.

## Scheduling and rest

The pure scheduler in `src/lib/domain/matQueue.ts` produces a topological schedule.
It considers every possible feeder athlete until the actual winner/loser is known,
so planned rest is conservative. Within eligible bouts, manual priorities precede
medal grouping, round order, future athlete demand, position in round, younger age
group, and stable ID. This interleaves categories instead of finishing one bracket
before starting another. It is a deterministic scheduling heuristic, not an exact
minimum-makespan solver.

Completed real bouts count toward rest; BYEs do not. If other bouts cannot fill the
rest interval, gaps in `orderOnMat` represent idle slots. At call time the guard
checks actual completed intervening bouts. When insufficient bouts remain, the
alternative is elapsed rest of `restBouts * category.boutSeconds` since the
athlete's last completed bout on that mat. The UI shows this wait. `scheduledAt` is
only a projected start time and is refreshed when scheduling changes; it is not an
appointment or permission to call. Rest is measured per mat; cross-mat recovery
between different categories is not modeled, apart from preventing concurrent calls.

The existing result-entry and offline workflows remain available, including results
entered without a prior call. Strict call-time rest is enforced by the queue's call
action, not retroactively against offline results. Offline snapshots add optional
`orderOnMat` and `scheduledAt`; old snapshots remain readable. The offline queue is
a preview of the last synchronized plan with completed local bouts removed. Local
results still advance brackets and replay through the existing outbox; the server
replans on sync. Offline users must check rest before starting bouts.

## Notification extension point

Register a server-side subscriber once during process initialization:

```ts
import { onMatQueueEvent } from "@/lib/domain/matQueue";

const unsubscribe = onMatQueueEvent(async event => {
  // event: { type: "second" | "called", eventId, matNumber, matchId }
  // Resolve recipients and enqueue a notification.
});
// Call unsubscribe() on teardown (especially in tests).
```

`second` means the second unfinished bout in mat order, including a RUNNING bout
as the first. It can have unresolved athlete slots; consumers must resolve current
participants before notifying. The previous second is persisted on Mat, so ordinary
recalculation does not re-emit it. Re-entering second position is a new transition.
`called` is emitted after a successful call. Call retries with stale revisions do
not emit twice. All callbacks run after commit; exceptions are isolated using
`Promise.allSettled`. This is a process-local, best-effort hook, not a durable event
bus: process failure between commit and dispatch can lose notifications. The Telegram subscriber is registered by `src/lib/matQueue/events.ts`; server
mutations dispatch through that module. See [Telegram delivery guarantees](telegram.md):
delivery is best-effort with deduplicated attempts. Guaranteed delivery would require
a transactional outbox. Queue operations work without Telegram credentials.

## Additive schema

Only nullable columns are added (compatible with the project's `prisma db push`
workflow): Event.queueRestBouts, Event.queueGroupMedals, Event.queueRevision,
Category.matPinned, Match.queuePriority, Mat.queueSecondMatchId.
Existing Match.matNumber/orderOnMat/scheduledAt and Mat relations carry the queue.
No environment variables are added. Generate the Prisma client after applying the
schema to a local development database. Production has not been accessed or changed.

## Seeding

Explicit positive integer seeds occupy standard seed positions and never move.
Duplicate or out-of-range seeds are rejected. A fixed seed configuration that
would force two BYEs into one match is rejected with an organizer-facing message. Unseeded athletes are Fisher–Yates
shuffled with an optional injected RNG, then recursively distributed by club across
halves, quarters, etc. BYEs go to seeded athletes first (lowest seed number first),
then to standard distributed positions, without empty first-round pairs. Fixed
seeds and BYE slots constrain club separation.

For unconstrained draws, the earliest teammate meeting round for a club of size c
in a bracket of size S is `log2(S) - ceil(log2(c)) + 1`; randomized property tests
check this bound for every club in 1,000 categories. With explicit seeds, fixed
positions take precedence and balancing is performed within the remaining capacity;
the unconstrained bound may be unattainable. Unknown clubs are not treated as one
club. The organizer bracket page warns when a club exceeds half the entrants.
Manual swaps freeze the visible draw before rebuilding, avoiding an accidental
reshuffle of unrelated athletes.

Round-robin uses the circle method with disjoint teammate pairs arranged in round
one. Every pair still meets exactly once and each athlete has at most one bout per
round. For clubs larger than two, all club bouts cannot fit in round one; the
maximum number of disjoint club pairs is placed there. Without club pairs, the
existing circle order is retained.

## Validation

- `npm run typecheck` (fresh installs may need `npx next typegen` first).
- `npm run lint` and `npm test`.
- `npm run test:integration -- test/integration/matQueue.test.ts` uses the project's
  disposable SQLite `test-int.db`, never a production database.

The full integration suite has five baseline failures unrelated to this feature:
S079, S161 and S164 (coach discounts), and S091 and S092 (weigh-in decisions).
They were reproduced with the original HEAD versions of the modified domain and
organizer-action files. No tests were disabled or expectations changed for them.

A local browser smoke check also covered the queue page, saving a recalculation,
the judge's next-bout panel, and the offline snapshot queue, without browser errors.
