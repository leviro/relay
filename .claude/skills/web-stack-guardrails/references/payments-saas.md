# Payments, Credits & SaaS Billing

Money code has a different bar than the rest of the app: a bug doesn't just annoy a user, it takes money from them or gives away product for free, and both are hard to unwind. The recurring theme is that **payment providers deliver at-least-once, out of order, and sometimes not at all** — so correctness has to come from your side.

## Contents
- [Money representation](#money-representation)
- [Never trust the client](#never-trust-the-client)
- [Payment state machine](#payment-state-machine)
- [Webhooks](#webhooks)
- [Idempotency](#idempotency)
- [Reconciliation](#reconciliation)
- [Credit and wallet ledgers](#credit-and-wallet-ledgers)
- [Subscriptions](#subscriptions)
- [Refunds and chargebacks](#refunds-and-chargebacks)
- [Audit log](#audit-log)
- [Compliance and data](#compliance-and-data)
- [Testing](#testing)

---

## Money representation

**[MUST] Integer minor units.** `1999` piastres, not `19.99` EGP. Floats accumulate error across every calculation, and `0.1 + 0.2 !== 0.3` becomes a real reconciliation discrepancy at scale.

- Store `amountMinor: Int` plus `currency: String` — **always together**. An amount without a currency is a bug waiting for the second market.
- Postgres: `bigint` for minor units, or `numeric(19,4)` if you need fractional cents (FX, per-unit pricing). Never `float`/`double`.
- Mongo: `Int32`/`Int64`, or `Decimal128`. Never `Number` for money.
- **[MUST]** Zero-decimal currencies exist (JPY, KWD has three decimals). Don't hardcode `/100`; derive the exponent from the currency.
- **[MUST]** Decide and document the rounding rule (banker's vs half-up) and apply it in exactly one place. Tax and discount splits that round differently in two code paths produce off-by-one-piastre discrepancies that take days to find.
- **[MUST]** Never sum in JS floats then convert. Sum in minor units.
- Format only at the display edge with `Intl.NumberFormat`.
- **[MUST]** Split calculations must be exact: when splitting 100 into 3, distribute the remainder deterministically (`34, 33, 33`) rather than rounding each and losing a unit. Assert that the parts sum to the whole.

## Never trust the client

**[MUST]** Recompute every amount server-side from server-side data. The classic exploit is a checkout that accepts `{ items, total }` from the browser.

- Price comes from the database at the moment of charge, not from the cart payload.
- Discounts and coupons validated server-side: exists, not expired, not already used by this user, applies to these items, within usage limits.
- Quantity validated against stock, with an **atomic** decrement (see `mongodb-mongoose.md`), not check-then-write.
- Currency chosen server-side from the product/region, never from the request.
- **[MUST]** Verify the charged amount against the order **when the webhook arrives**, not only when you create the intent. If they don't match, do not fulfil — alert.

## Payment state machine

**[SHOULD]** Model payment as an explicit state machine with allowed transitions, not a set of booleans (`isPaid`, `isRefunded`, `isFailed`). Booleans permit impossible combinations, and you will eventually see a row that is both paid and failed.

```
pending → processing → succeeded → { refunded | partially_refunded | disputed }
   ↓          ↓
 failed    failed
             ↓
        (retry) → processing
```

- **[MUST]** Transitions are enforced in the database, not in application `if`s: a conditional update whose filter contains the expected current state. That makes the transition atomic and rejects out-of-order events for free.

```js
const updated = await Payment.findOneAndUpdate(
  { _id: id, status: { $in: ['pending', 'processing'] } },   // guard
  { $set: { status: 'succeeded', providerRef, paidAt: new Date() } },
  { returnDocument: 'after' },
);
if (!updated) { logger.warn({ id }, 'ignored out-of-order or duplicate transition'); return; }
```

- **[MUST]** Terminal states are terminal. A `succeeded` payment must never be moved back to `pending` by a late-arriving event.
- **[MUST]** Fulfilment is triggered by the transition, not by the webhook. If the transition was a no-op (already succeeded), fulfilment must not run again — otherwise a redelivered webhook grants the product twice.
- Record `providerPaymentId`, `providerStatus`, and the raw event on every transition. When you're arguing with a provider's support, that's the evidence.
- Handle `pending` that never resolves: a job that ages out stale pending payments and queries the provider for the real status.

## Webhooks

**[MUST] Verify the signature on every webhook.** Without it, anyone who discovers the URL can POST `payment.succeeded` and receive free product. This is the single most consequential omission in generated payment code.

- **[MUST]** Signature verification needs the **raw body bytes**. A global `express.json()` parses and discards them, so verification then fails or — worse — someone "fixes" it by re-stringifying the parsed object, which produces a different byte sequence and a check that passes only by accident. Mount the raw parser on the webhook route specifically:

```js
app.post('/webhooks/stripe',
  express.raw({ type: 'application/json' }),
  (req, res) => { const event = stripe.webhooks.constructEvent(req.body, sig, secret); ... });
```

- **[MUST]** Check the event timestamp and reject events older than a few minutes (replay protection). Stripe's tolerance parameter does this; other providers need it manually.
- **[MUST]** Compare signatures with `crypto.timingSafeEqual`, not `===`.
- **[MUST]** Return `2xx` **fast**, before doing the work. Providers time out in seconds and retry, so a slow handler creates duplicates. Verify → persist the event → return 200 → process asynchronously from a queue.
- **[MUST]** Events arrive **out of order**. `charge.succeeded` before `payment_intent.created` is normal. The state machine guards above handle this; sequential assumptions do not.
- **[MUST]** Events are delivered **more than once**, sometimes days later. Dedupe on the provider's event id.
- Handle unknown event types without crashing — providers add types.
- Never disable CSRF globally to make a webhook work; exempt the specific route.
- Log every received event (id, type, signature result) before processing, so you can prove what arrived.

## Idempotency

**[MUST]** Two directions, both required.

**Outbound** — when *you* call the provider, send an idempotency key so a retry after a timeout doesn't charge twice:

```js
await stripe.paymentIntents.create({...}, { idempotencyKey: `order:${orderId}:attempt:${attempt}` });
```

A network timeout on a charge request is the dangerous case: you don't know whether it succeeded. Without a key, the retry is a second charge. With one, the provider returns the original result.

**Inbound** — an inbox table keyed by the provider event id. The naive version has a gap that loses events permanently:

```js
// BROKEN — if the process dies between the insert and the processing,
// every redelivery is rejected as a duplicate and the event is never handled.
try { await WebhookEvent.create({ providerEventId, type, payload }); }
catch (e) { if (e.code === 11000) return; throw e; }
await process(event);
```

The row records *receipt*, not *completion*. Give it a status and only treat `processed` as terminal:

```js
// unique index on providerEventId
const inbox = await WebhookEvent.findOneAndUpdate(
  { providerEventId },
  {
    $setOnInsert: { type, payload, receivedAt: new Date() },
    $set: { status: 'received' },
  },
  { upsert: true, returnDocument: 'after' },
);
if (inbox.status === 'processed') return;      // genuine replay — no-op

// claim with a lease, same shape as the job pattern
const claimed = await WebhookEvent.findOneAndUpdate(
  { providerEventId, status: { $in: ['received', 'failed'] } },
  { $set: { status: 'processing', leaseUntil: new Date(Date.now() + 120_000) } },
  { returnDocument: 'after' },
);
if (!claimed) return;                          // another attempt holds it

await handleEvent(claimed);
await WebhookEvent.updateOne({ providerEventId }, { $set: { status: 'processed', processedAt: new Date() } });
```

**[MUST]** A sweeper job re-drives anything left in `received`/`failed`, or `processing` past its lease. Without it the crash gap simply moves rather than closing.

**[SHOULD]** The stronger form is a **transactional inbox/outbox**: write the inbox row and the domain change in one transaction, and publish downstream effects from an outbox table drained by a separate worker. Then "the row exists" and "the effect happened" cannot disagree. Worth it once money and a third party are both involved.

**[MUST]** Support `Idempotency-Key` on your own payment-initiating endpoints too — mobile clients retry, users double-tap, and networks drop responses. Store the key with the response and return the stored response on replay.

## Reconciliation

**[MUST]** Webhooks get lost. Networks fail, your server was down, the provider had an incident, a deploy dropped an in-flight request. **A system that relies solely on webhooks will silently miss payments.**

A scheduled reconciliation job is not optional for anything handling real money:

- Pull the provider's transactions for a window (last 24–48h, overlapping) and compare against your records.
- Three discrepancy classes to handle: **paid at provider, not recorded locally** (fulfil it, alert), **recorded locally, unknown at provider** (investigate — possible fraud or a bug), **amount mismatch** (alert, never auto-correct).
- **[MUST]** Reconciliation must be read-only for anything ambiguous. Auto-correcting money based on a heuristic creates worse problems than the discrepancy.
- Run daily, alert on any non-zero discrepancy count, and keep the report.
- Also reconcile the other direction: orders stuck in `pending` for more than an hour get their real status queried from the provider.

## Credit and wallet ledgers

**[MUST] Never mutate a balance field.** `$inc: { balance: -10 }` gives you a number with no history: you cannot answer "why is it 340", you cannot audit, you cannot fix a bug retroactively, and concurrent operations produce lost updates that are undetectable after the fact.

**Use an append-only ledger** and derive the balance:

```js
// entries are immutable; nothing ever updates or deletes one
{
  userId, 
  deltaMinor: -1000,              // signed
  currency: 'EGP',
  type: 'consumption',            // topup | consumption | refund | adjustment | expiry | bonus
  reason: 'api_call',
  referenceId: 'job_abc123',      // what caused it
  idempotencyKey: 'job_abc123',   // unique index — replay-safe
  balanceAfter: 4200,             // running balance, for fast reads and integrity checks
  createdAt,
}
```

- **[MUST]** Unique index on `idempotencyKey` — that's what makes "deduct credits for this job" safe to retry.
- **[MUST]** The deduction must be **atomic and conditional on sufficient balance**, or two concurrent requests both pass the check and the balance goes negative:

**[MUST] The balance decrement and the ledger entry must be one atomic unit.** Two separate writes means a crash between them leaves a balance that decreased with no entry explaining it — which contradicts "the ledger is the source of truth" and makes the discrepancy unresolvable, because you cannot tell it apart from a genuine bug.

```js
// Requires a replica set. Every operation takes { session }.
await session.withTransaction(async () => {
  const acct = await Account.findOneAndUpdate(
    { userId, balanceMinor: { $gte: cost } },   // guard inside the write, not before it
    { $inc: { balanceMinor: -cost } },
    { returnDocument: 'after', session },
  );
  if (!acct) throw new InsufficientCreditsError();   // aborts the transaction

  await Ledger.create([{
    userId, deltaMinor: -cost, currency, type: 'consumption',
    referenceId, idempotencyKey, balanceAfter: acct.balanceMinor,
  }], { session });                              // note: array form when using a session
});
```

**[CONTEXTUAL]** If transactions genuinely aren't available (standalone MongoDB, shared hosting), invert the order — **write the ledger entry first**, then apply it to the cached balance, and have a reconciliation job recompute the balance from unapplied entries. An entry without a balance update is recoverable; a balance update without an entry is not.

**[MUST]** `withTransaction` may re-run its callback (see `mongodb-mongoose.md`), so the `idempotencyKey` unique index is what stops a retried transaction from writing a second entry.

Keep a cached balance for reads (that's `Account.balanceMinor`) but treat the ledger as the source of truth, and run a periodic job asserting `sum(deltas) === cachedBalance`. A mismatch is a bug you want to hear about immediately.

- **[MUST]** Reserve-then-settle for work of unknown cost (an AI call, a long job): hold the maximum, then adjust to actual on completion, and release the hold if the job fails. Deducting only on success means users can run unlimited work by cancelling.
- **[SHOULD]** Expiry (credits valid 12 months) is a scheduled job writing an `expiry` ledger entry, never a deletion of old entries.
- Corrections are new compensating entries of type `adjustment` with a reason, never edits to existing rows.
- Free tier, bonus, and paid credits often need separate buckets with a consumption order (use free first, expiring soonest first). Decide this before launch; retrofitting bucket logic into a single balance is painful.

## Subscriptions

- **[MUST]** Entitlement is derived from subscription state, checked **server-side on every gated action** — not from a `isPro` boolean set once at checkout that never gets cleared when the card fails.
- **[MUST]** Handle the full lifecycle: `trialing`, `active`, `past_due`, `canceled` (at period end vs immediately), `unpaid`, `paused`. `past_due` is the one that gets skipped, and it's where dunning lives — the user should keep access briefly while retries happen, then lose it.
- Store `currentPeriodEnd` and grant access until then even after cancellation, unless the cancellation was immediate.
- **[MUST]** Proration on upgrade/downgrade: let the provider compute it. Hand-rolled proration math is a reliable source of disputes.
- Grace periods and dunning emails driven by provider events, not by your own timers guessing at their retry schedule.
- **[SHOULD]** Handle the "webhook says canceled but the user is mid-request" case — check entitlement at the start of the action, not only at page load.
- Plan changes, price changes, and grandfathering: store the price the user actually agreed to on the subscription record, not a lookup to a mutable plans table.

## Refunds and chargebacks

- **[MUST]** Refunds are their own state and their own ledger entries — never delete or edit the original payment. Partial refunds mean tracking `refundedAmountMinor` and validating that cumulative refunds never exceed the charge.
- **[MUST]** Reverse the entitlement when refunding: revoke credits, cancel access, restock inventory. A refund that only moves money and leaves the product granted is a free-product exploit.
- If the credits were already consumed, the ledger goes negative or an `adjustment` records the shortfall — decide the policy explicitly rather than letting the balance silently clamp at zero.
- Chargebacks/disputes arrive as webhooks and usually mean fraud: suspend the account, revoke access, and preserve evidence (IP, device, order trail, delivery proof) — providers give you a short window to respond.
- Keep a refund reason and an operator id on every manual refund.

## Audit log

**[MUST]** Append-only, for anything touching money, entitlements, or roles:

`who` (user or system or admin id), `what` (action), `on` (resource id), `before`/`after`, `when`, `from` (IP, user agent), `why` (reason, ticket id).

- Separate from application logs, retained far longer, and not editable by the application (append-only permission at the database level if possible).
- **[MUST]** Admin actions especially — a manual credit grant or a manual refund with no record is how internal fraud goes undetected.
- Never log full card numbers or CVV (you should never have them; see below).

## Compliance and data

- **[MUST] Never store raw card numbers, CVV, or full track data.** Use the provider's hosted fields / tokenization (Stripe Elements, Paymob's iframe) so card data never touches your server. Handling raw PAN puts you in PCI-DSS scope, which is a compliance program, not a code change.
- Store only: last four digits, brand, expiry month/year, and the provider's token.
- **[MUST]** Provider secret keys server-side only. A secret key in a `NEXT_PUBLIC_` variable or a mobile bundle is a total compromise. Publishable keys are the only ones that go to the client.
- Rotate keys on a schedule and after any staff change.
- Invoices and tax: local requirements matter (e-invoicing mandates, VAT registration thresholds, receipt retention periods). Say plainly that this is a question for the client's accountant rather than guessing — getting it wrong is a legal problem, not a bug.
- Retention: financial records typically must be kept for years, which conflicts with data-deletion requests. Anonymize the personal fields, keep the financial ones.

## Testing

- **[MUST]** Provider sandbox/test mode with the documented test cards, including the failure cards (declined, insufficient funds, 3DS required, fraudulent).
- **[MUST]** Webhook tests with real captured payloads: valid signature, tampered body (must reject), replayed event (must be a no-op), out-of-order sequence, unknown event type.
- **[MUST]** Concurrency test on credit deduction: N simultaneous requests against a balance that only covers one — exactly one succeeds, balance never negative.
- Test the refund → entitlement revocation path, and the `past_due` → access loss path. These are the ones that only run in production otherwise.
- Assert ledger integrity in tests: sum of deltas equals the cached balance after any sequence of operations.
- **[SHOULD]** A staging environment pointed at the provider's sandbox, with reconciliation running, so the whole loop is exercised before real money is involved.
