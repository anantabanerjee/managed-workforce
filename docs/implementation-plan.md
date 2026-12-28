# Managed operations assistant implementation plan

**Goal** — Prove one order-to-warehouse check can run unattended and produce a trustworthy review list. See [product specification](mvp.md).

**Proposed stack** — TypeScript, Node.js, SQLite, server-rendered HTML, and a scheduled command in a single deployment per business. Start with synthetic files and no API keys. Use one repository and one application. Avoid shared customer storage during the pilot.

## 0. Validate the experience

- [ ] Walk through the daily review with an owner. Can they tell what happened, what needs them and what happens next without explanation? Record confusion and revise the wording.
- [ ] Keep scheduling, evidence, decisions and follow-up independent of wholesale terminology. Put the first job under src/jobs/fulfillment/. Use a fictional missing job sheet from a service business to verify the same review view works without order fields. Do not build a second integration yet.

## 1. Establish the data contract

- [ ] Create README.md, package.json, tsconfig.json, src/records.ts, fixtures/demo/ and tests/records.test.ts. Provide npm test, npm run check-orders and npm run dev. Document a clean offline demo.
- [ ] Define each snapshot by source, captured time, covered period, completeness and records. Orders carry channel, external order ID, kind, status, accepted time, promised ship date and SKU quantities. Shipments carry stable shipment ID, external reference, status, SKU quantities, shipped time, carrier and tracking. Preserve source links or row references.
- [ ] Reject missing required columns and invalid time zones. Treat missing optional evidence as unknown. Test a malformed file, a partial export and multiple rows belonging to one order. Never require buyer addresses.

## 2. Build reconciliation before the UI

- [ ] In tests/reconcile.test.ts define expected results for matched, unmatched, duplicate, split, partially shipped, canceled, scheduled, sample, held, missing tracking and stale data cases. Include a weekend deadline and a boundary at the exact cutoff.
- [ ] Implement src/jobs/fulfillment/reconcile.ts as a pure function of snapshots, policy and clock. Match by exact channel and external reference. Sum unique active shipments by SKU. Two legitimate partial shipments can complete one order. Flag conflicting IDs or excess quantities for investigation. Never infer duplicates from retailer name alone.
- [ ] Use configured business time, grace period and explicit holds. Missing or stale sources block automatic closure and missing-order claims. Only infer missing marketplace tracking if the source actually exposes that field.

## 3. Make repeated checks safe

- [ ] Add migrations/001.sql, src/store.ts and src/check-orders.ts. Store runs, evidence, cases, decisions and source health. Uniquely claim each scheduled time slot. Expire abandoned claims and record failed attempts.
- [ ] Upsert one active case per channel, order and issue. Record a revision when material facts change. Keep approval separate from resolution. Reopen a recurring issue with history intact.
- [ ] In tests/runs.test.ts replay identical imports, race two jobs, interrupt a run, restore a source and confirm a snoozed case returns when due. Confirm zero duplicate cards and zero false resolutions.

## 4. Build the review experience

- [ ] Implement src/web.ts, src/views/today.ts and public/app.css. Show a plain explanation, evidence, recommended action and editable template on each decision. Route “That’s wrong” to the service team and suspend that recommendation. Keep technical diagnostics in the operator view.
- [ ] Add authenticated owner and operator sessions, CSRF protection, source link validation and revision checks before network exposure. Record actor, time and exact approved text. Reject outdated approvals. No external write credentials.
- [ ] In tests/review.test.ts verify editing, approving, deferring, stale approvals, access boundaries and restart persistence. Walk through the fictional example on mobile and desktop. Verify approval never sends a message.

## 5. Deliver the managed pilot

- [ ] Implement src/sources/ for the first verified read-only feeds. Keep file import for replay. Add pagination, freshness checks, bounded retries, run cost counters and operator alerts. Manual uploads only validate the prototype.
- [ ] Write docs/operator.md covering installation, credentials, mapping, time zone, outage response, backup and restore, offboarding, and data deletion. Test revoking a connection. Verify the owner sees incomplete coverage and the operator sees a repair task.
- [ ] Compare five business days of manual work with ten business days of shadow checks. Independently review the full source population for misses. Extend if volume is too low to exercise exceptions. Track owner minutes including review, missed cases, duplicate cards, false alerts, support minutes and monthly cost.
- [ ] Proposed release gates are zero missed eligible cases in the audited sample, zero duplicate cards, zero external actions, at least 50% less owner time, and a viable monthly delivery cost. Report raw counts and sample size. Do not infer reliability from a quiet week.

**First coding milestone** — A clean checkout can run a fictional reconciliation twice, print exactly one missing-tracking case, then close it when tracking appears. No network or model required.
