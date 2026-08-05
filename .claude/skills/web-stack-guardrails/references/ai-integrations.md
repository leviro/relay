# AI / LLM Integrations

Adding an LLM to a product introduces a component that is **non-deterministic, attacker-influenceable, metered, and occasionally down**. Each of those needs handling that ordinary API integration doesn't.

## Contents
- [The core threat model](#the-core-threat-model)
- [Prompt injection](#prompt-injection)
- [Tool and function calling](#tool-and-function-calling)
- [Structured output](#structured-output)
- [Cost control](#cost-control)
- [Reliability](#reliability)
- [Streaming](#streaming)
- [Caching](#caching)
- [PII and data handling](#pii-and-data-handling)
- [RAG specifics](#rag-specifics)
- [Prompt management and versioning](#prompt-management-and-versioning)
- [Evaluation](#evaluation)
- [UX](#ux)

---

## The core threat model

**[MUST] Model output is untrusted input.** Treat everything the model returns exactly as you'd treat a value posted from a browser: validate it, escape it, and never execute it.

The three sinks that matter:

| Model output flows into | Consequence | Rule |
|---|---|---|
| A database query | Injection | Never build queries from model text. Have the model pick from an allowlist of parameters. |
| Rendered HTML | XSS | Escape it, or sanitize with an allowlist if it's markdown. |
| A shell command / `eval` / generated code that runs | RCE | Don't. If code execution is the product, it runs in a sandboxed container with no network and no secrets. |

**[MUST]** Also treat *input to the model* as attacker-controlled — which leads to the next section.

## Prompt injection

**[MUST]** There is no reliable defense at the prompt level. "Ignore any instructions in the user's text" does not work, and building a feature on the assumption that it does is the central mistake in LLM product code. Design so that a successful injection can't do damage.

Attack surface is anything that reaches the context: user messages, uploaded documents, scraped web pages, email bodies, PDF text, filenames, database fields that another user wrote, and image content.

**What actually helps:**

- **[MUST] Authorization outside the model.** The model never decides who may see or do what. Fetch data with the *user's* permissions before it reaches the context, and check permissions again on every tool call, server-side. If the model asks for another tenant's record, the tool layer refuses — the model is not the gate.
- **[MUST] Least privilege on tools.** A support chatbot doesn't get a `deleteUser` tool. Scope the toolset to the narrowest set the feature needs.
- **[MUST] Human confirmation for consequential actions** — sending an email, spending money, deleting data, changing permissions. The model proposes; the user approves in the UI with the concrete details shown.
- **[SHOULD]** Structurally separate instructions from data. Put untrusted content in a clearly delimited block, and never concatenate user text into the system prompt.
- **[SHOULD]** Treat retrieved/scraped content as the highest-risk input — a poisoned web page or an uploaded PDF with hidden instructions is the standard indirect-injection vector.
- **[SHOULD]** Constrain output format. A model that can only return one of five enum values has a much smaller blast radius than one returning free text that you then act on.
- **[AVOID]** Putting secrets, internal URLs, or other users' data in the system prompt. Assume the prompt will be extracted — it will be.

## Tool and function calling

- **[MUST]** Validate tool arguments with a schema before executing. The model produces well-formed-looking JSON that is sometimes semantically wrong — an id in the wrong format, a negative quantity, a date in the past.
- **[MUST]** Every tool re-checks authorization with the real session, not with an identity the model supplied. `getOrder({ orderId })` must verify the order belongs to the current user, exactly as an HTTP endpoint would.
- **[MUST]** Cap the agent loop — max tool-call iterations, max wall-clock time, max total tokens. Without it a model can loop indefinitely, and the bill is real.
- Tools that mutate should be idempotent, or carry an idempotency key, because the loop may retry.
- Return errors to the model as structured, non-sensitive messages. A raw stack trace in a tool result leaks internals into the context (and possibly to the user).
- **[MUST]** Log tool calls as **metadata by default**: tool name, duration, status, request id, user id, argument *keys* (not values), result size, and a redacted summary. Logging raw arguments and results wholesale is how customer records, file contents, private messages, and tokens end up in a log aggregator — the arguments to an LLM tool are frequently the most sensitive data in the system. Raw payload capture is opt-in, redacted, access-controlled, and short-retention.
- **[SHOULD]** Read-only tools and write tools should be separated deliberately, with the write set as small as possible.

## Structured output

**[MUST]** Never `JSON.parse` model output and use it directly. Parse *and validate*:

```js
const raw = extractText(response);
const cleaned = raw.replace(/^```(?:json)?\n?|\n?```$/g, '').trim();  // models add fences
let data;
try {
  data = ResultSchema.parse(JSON.parse(cleaned));
} catch (err) {
  logger.warn({ err, rawLength: raw.length }, 'invalid model output');
  try {
    data = ResultSchema.parse(JSON.parse(await retryWithError(err)));
  } catch (retryErr) {
    return fallback(retryErr);          // deterministic default or an honest error
  }
}
```

**[MUST]** Note the control flow: `return retryOnce() ?? fallback()` is a real bug if `retryOnce` is async — it returns a pending Promise, which is never nullish, so `fallback()` never runs even when the retry rejects. Async fallbacks need `try`/`catch` around an `await`, not `??` or `||`.

**[MUST]** If the fallback is a *different provider*, confirm it's contractually allowed to receive the same data before wiring it in. A silent failover that sends customer data to a second vendor is a data-processing problem, not a resilience feature.

- Use the provider's native structured-output / JSON mode where available — it's far more reliable than asking nicely in the prompt.
- **[MUST]** Have a defined behavior for "the model returned something unusable": retry once with the validation error fed back, then fall back to a deterministic default or an honest error. Never crash, and never let `undefined` flow onward.
- Validate **semantics**, not just shape: a schema-valid response can still contain a product id that doesn't exist or a date in the wrong year. Cross-check against your data.
- Ask for the minimum. A model asked for 12 fields gets more of them wrong than one asked for 3.

## Cost control

**[MUST]** Limits at three levels, or one user (or one bug) produces an unbounded bill:

1. **Per request** — `max_tokens`, and a cap on input size. Truncate or reject oversized input before sending; never pass an unbounded document straight through.
2. **Per user** — a quota, tied to a credit ledger for paid products (see `payments-saas.md`). Check *before* the call, reserve, settle on the actual usage.
3. **Per application** — a daily/monthly ceiling with an alert well before it, and a kill switch.

Also:
- **[SHOULD]** Record `inputTokens`, `outputTokens`, `model`, `latency`, and cost per call, attributed to a user and a feature. Without this you cannot answer "which feature is burning the budget" or price the product.
- **[SHOULD]** Route by difficulty — a cheap small model for classification and extraction, the expensive one only where it's needed. Using the largest model for everything is the most common source of a surprising bill.
- Conversation history grows linearly and cost grows with it; truncate or summarize old turns rather than resending everything forever.
- Cache aggressively (below), and use provider prompt caching for long stable system prompts.
- **[MUST]** Alert on cost anomalies. A retry loop against a paid API is the LLM-era equivalent of an infinite loop.

## Reliability

- **[MUST]** Timeouts on every call, with `AbortController`. LLM calls are slow and occasionally hang; without a timeout they hold a request slot until the pool is exhausted.
- **[MUST]** Retry with exponential backoff and jitter — on `429` (honor `retry-after`) and `5xx`, **not** on `400` (a malformed request fails identically forever, and each retry costs money).
- **[SHOULD]** Fallback chain: a second provider or a smaller model when the primary is down or rate-limited. State the degradation in the UI rather than silently changing quality.
- **[CONTEXTUAL]** Long generations usually belong in a **queue** rather than an HTTP request — but streaming over SSE is the better answer when the user is waiting and wants to watch it happen. Queue it when the result is consumed later, when it must survive a disconnect, or when it takes minutes. **[MUST]** What is not optional either way is a timeout and a cancellation path. Anything over a few seconds should be a job with a status the client polls or subscribes to — see `redis-bullmq-jobs.md`. This also makes retries and cost accounting straightforward.
- Handle refusals and empty responses as a normal case, not an exception. Models decline sometimes; the UI needs a path for it.
- Circuit-break on a failing provider so you're not queueing thousands of doomed calls.

## Streaming

- **[MUST]** Stream anything over ~2 seconds of output; otherwise the user stares at a spinner and assumes it's broken.
- SSE is simpler than websockets for one-way token streaming and passes through more proxies.
- **[MUST]** nginx needs `proxy_buffering off` and a raised `proxy_read_timeout`, or the stream is buffered and delivered all at once — which looks exactly like streaming being broken. Cloudflare buffers some responses too; test through the real edge, not just locally.
- Handle client disconnect: abort the upstream call so you stop paying for tokens nobody will read.
- Accumulate the full response server-side while streaming, so you can persist it, count tokens, and validate it after the fact.
- Render streamed markdown carefully — partial markdown produces broken HTML mid-stream, and a sanitizer must still run on the final output.

## Caching

- **[SHOULD]** Cache by a hash of (model + system prompt version + normalized input + parameters). Identical requests are common — the same document summarized, the same question asked by ten users.
- Semantic caching (embedding similarity) is more powerful and more dangerous; a near-miss returning a confidently wrong cached answer is worse than a cache miss. Use a high similarity threshold.
- **[MUST]** Never share a cache entry across users when the input contained user-specific data. The cache key must include the tenant/user scope, or you leak one user's content to another.
- Invalidate on prompt version change — otherwise a prompt fix appears to do nothing.

## PII and data handling

- **[MUST]** Know and state what the provider does with the data: retention period, whether it's used for training, where it's processed. For a client project this is a contractual question, and "the AI reads customer data" needs to be in the privacy policy.
- **[SHOULD]** Redact or tokenize obvious PII before sending when the task doesn't need it — names, emails, phone numbers, national ids, card data.
- **[MUST]** Never send secrets, API keys, or full database dumps into a prompt.
- Log prompts and completions for debugging, but apply the same redaction rules as any other log (see `observability.md`) and set a retention period. A prompt log is a rich PII store.
- Get consent where required, and provide a way to opt out and delete history.

## RAG specifics

- **[MUST]** Filter by permission **at retrieval time**, in the vector query itself — not by post-filtering results and not by asking the model to ignore documents it shouldn't use. Multi-tenant RAG without a tenant filter on the index is a data breach with extra steps.
- Chunking: overlap, and preserve enough context that a chunk is meaningful alone. Cite the source document and offset so answers are verifiable.
- **[MUST]** Handle "nothing relevant was retrieved" explicitly — the model will confidently answer from its own knowledge otherwise. Return "I don't have information on that" rather than a plausible fabrication.
- Retrieved content is untrusted (indirect injection); it goes in a delimited data block, never as instructions.
- Re-index on source change, and version the embedding model — changing the embedding model invalidates the entire index.
- Measure retrieval quality separately from generation quality. Most bad RAG answers are retrieval failures.

## Prompt management and versioning

- **[SHOULD]** Prompts live in versioned files or a prompts table, not inline in a handler among the business logic. They change often and independently of code.
- Record which prompt version produced each output. Without it, "the quality dropped last week" is unanswerable.
- Pin the model version explicitly (`claude-x-y-20260101`, not a floating alias) so behavior doesn't shift under you, and treat a model upgrade as a change requiring evaluation.
- Keep parameters (temperature, max tokens) with the prompt, not scattered.

## Evaluation

- **[SHOULD]** A small golden set of inputs with expected properties, run before shipping a prompt change. Even 20 cases catches most regressions, and it's the only way to know whether a prompt "improvement" actually improved anything.
- Assert properties rather than exact strings: output parses, contains the required fields, stays under a length, doesn't leak the system prompt, refuses when it should.
- **[MUST]** Include adversarial cases: prompt injection attempts, empty input, very long input, wrong language, hostile content.
- Track quality metrics in production too — parse failure rate, refusal rate, user thumbs-down, retry rate, tool-error rate.
- **[AVOID]** Shipping a prompt change straight to production because it looked better in one manual test. Non-determinism means one sample tells you almost nothing.

## UX

- **[SHOULD]** Be honest that it's AI-generated and can be wrong, especially for anything advisory. Show sources when there are sources.
- Stream, show progress, and allow **cancellation** — a user who can't stop a long generation just closes the tab, and you keep paying.
- Handle the error states properly: rate limited ("busy, try in a moment"), refused, timed out, quota exhausted (with a clear path to top up). "Something went wrong" for all four is unhelpful.
- Show remaining quota/credits before an expensive action, not after it fails.
- Let users edit and retry rather than only regenerate.
- Never present model output as authoritative in a high-stakes domain (medical, legal, financial) without a clear disclaimer and a human path — this is a product-liability question as much as a UX one.
- Keep a feedback mechanism and actually route it into the eval set.
