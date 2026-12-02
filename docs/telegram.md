# Telegram athlete notifications

## Configuration

New server-only variables:

- `TELEGRAM_BOT_TOKEN`: BotFather token; also signs subscription links (128-bit truncated HMAC-SHA256).
- `TELEGRAM_BOT_USERNAME`: bot username, without `@`.
- `TELEGRAM_WEBHOOK_SECRET`: independent random secret accepted by Telegram (1–256 ASCII letters, digits, `_`, `-`).

Without the bot token, notifications and webhook processing are no-ops and subscription links are hidden. Without the username, links are hidden. Without the webhook secret, an enabled webhook fails closed.

Schema additions are `TelegramSubscription`, `TelegramChat`, and `NotificationLog`. No existing models or columns change. The models work with the existing local SQLite provider and production PostgreSQL. Generate the client with `npm run db:generate`; apply the additive schema through the repository's normal `prisma db push` procedure. No database or production changes were performed during implementation.

After applying the schema and serving the application on an HTTPS host, register the webhook explicitly:

```sh
# Variables must be present in the shell, or loaded by Node's --env-file option.
npx tsx scripts/telegram-webhook.ts https://your-host.example
```

The script registers `/api/telegram/webhook`, the secret header, `allowed_updates: ["message"]`, and one webhook connection. It does not discard pending updates. Do not run it against a live bot until the intended host is ready.

## Subscription behavior

The athlete link subscribes one private Telegram chat to the athlete across categories and future registrations. Multiple chats can follow the same athlete. Links are reusable bearer capabilities for public sporting notifications, not account authentication. Rotating the bot token invalidates old links but preserves existing subscriptions.

Links appear in `/me`, participant editing, coach rows, and public category participants. The coach link expands into the coach's **current** athletes at `/start`, including athletes submitted through their event entries. New athletes added later require opening the coach link again. `/list` shows current subscriptions and categories; `/stop` removes every subscription for that chat. Groups are ignored. Names of minors use existing public masking, including in subscription confirmations; no phone, birth date, payment or parent information is sent.

## Tournament integration

The [mat queue](mat-queue.md) is the single source of truth for call actions and readiness. Enable it from `/organizer/<event>/queue`. Telegram has no separate call endpoint or call buttons in judge/offline views.

- The queue's organizer action validates authorization, revision, head position, dependencies, athlete availability and rest before marking a bout `RUNNING`. Telegram does not mutate bout status.
- Server mutations dispatch committed queue events through `src/lib/matQueue/events.ts`, which registers the Telegram subscriber once alongside the domain event bus. The subscriber schedules delivery with Next.js `after()`. Bracket builds, queue changes, result submission/correction/undo all use this dispatcher.
- `second` schedules `READY` for that exact bout; `called` schedules `CALLED`. Second means the second unfinished bout in the queue, counting a running bout as first. There is no Telegram-specific sorting or category fallback. Both athlete slots must be resolved to notify; unresolved events are skipped, without an automatic retry when slots later fill.
- Successful `submitResult` commits still schedule `RESULT` for both athletes and category completion checks. This shared path covers judge actions and `/api/result`, including offline outbox sync. Advancement happens before notification selection, so the result can include the next known bout and opponent.
- A category finishes when all bracket matches are completed, including bronze. `PLACE` uses the existing placement calculation; unresolved round-robin ties wait for the manual places action. Non-medal athletes receive a category-finished message without an invented numeric place.
- Before sending, readiness checks the persisted `Mat.queueSecondMatchId`, current mat and participants; calls check that the bout is still running. Corrections do not resend an already logged kind. All Telegram Russian wording remains in `src/lib/telegram/texts.ts`.

**Calls require connectivity and are never queued offline.** Results entered offline produce notifications only after successful server sync. Readiness/call notifications are checked again just before sending to suppress stale states during backlog sync. No calls are inferred from recorded results.

## Delivery guarantees and limits

Sending uses plain `fetch` with a four-second timeout, scheduled through Next.js `after()` outside the judge/organizer response. A serial process-local queue spaces requests by at least 1.1 seconds, and retries explicit Telegram 429 responses up to twice using `retry_after` (up to 30 seconds per wait). Longer limits defer subsequent queue work but fail the current delivery. Deploy one application process for this simple throttle; multiple processes need a shared dispatcher for aggregate rate limiting.

The unique `(matchId, chatId, kind)` database claim is written before network I/O. One notice groups all subscribed athletes in a bout for the chat; long texts are split into Telegram-sized messages. `sentAt` is set only after successful delivery. Category-finish notices use a deterministic match ID from the category as their dedup key. Bracket rebuilds retain the log.

This deliberately provides **at-most-once attempts**, not guaranteed delivery. Telegram offers no idempotency key for `sendMessage`: timeouts, process termination, stale-message suppression, and failed deliveries leave `sentAt = null` and do not automatically retry. This avoids duplicate calls after ambiguous responses. A durable outbox/worker and an explicit retry policy would be needed for stronger delivery guarantees. A blocked bot (403) removes that chat's subscriptions. Logs never contain bot tokens, chat IDs, names, or Telegram response bodies.

Webhook commands are committed before acknowledgement. Persistence failures return 503 so Telegram can retry; per-chat update IDs reject duplicates and older commands. Confirmation messages are best-effort after the response.

## Try locally or on a test host

1. Use a separate test bot and test database. Apply the additive schema, set the three variables and run the app.
2. Make the test app accessible over HTTPS and register its webhook with the script above.
3. Open an athlete link from `/me` or a public category. Repeat from another Telegram account; test `/list`, duplicate `/start`, and `/stop`.
4. Create categories with playable pairs, subscribe to athletes, then calculate the mat queue in the organizer queue page. The second pair receives readiness (including across categories). Call the first bout there: its athletes receive the call, and it still counts as first until completed.
5. Record a result: check win/loss and next-bout messages. Finish the category and verify places, including a bronze match and a tied round robin resolved manually.
6. Record offline results, reconnect, and verify messages appear only after sync. Repeated sync/call requests must not duplicate notices. Disconnect before a call: it must fail visibly and not be replayed later.
7. Disable the token and repeat normal judge/result operations; no Telegram requests or subscription UI should appear.

Automated coverage under `src/lib/telegram/*.test.ts` includes tokens and webhook secrets, command scope/replay, queue hook dispatch, persisted second-position checks, unresolved slots, final places/ties, formatting, concurrent dedup, missing configuration, 429 delays, stale subscriptions, and delivery isolation. Unit tests use mocked persistence/network; no real Telegram messages are sent.

Reference: [Telegram deep links](https://core.telegram.org/bots/features#deep-linking), [setWebhook](https://core.telegram.org/bots/api#setwebhook), [rate limits](https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this).
