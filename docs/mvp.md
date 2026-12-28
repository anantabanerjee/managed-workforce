# Managed operations assistant

## Product promise

We set up a digital employee that checks recurring work, prepares the next step, and remembers what is still outstanding. The owner gets a short list of decisions in plain language. The service team handles connections, rules, failures, and upkeep.

The customer is a nontechnical business owner with recurring work and too little staff time. The owner describes how the business runs, shows an example, and decides what requires permission. We set up and maintain the rest. Wholesale fulfillment is the first test case. Businesses should see their own language, deadlines, and responsibilities.

## How a business gets started

1. Ask the owner to walk through the last time a task went well and the last time it went wrong. Identify what they have to keep chasing.
2. We handle installation and connect the tools they already use. The owner grants access through the provider when needed. We write down what counts as done, what can happen automatically, when to ask, and what must never happen.
3. Show one real example back to the owner in plain language. Agree on the correct outcome. Run alongside the current process until results match.
4. Put the daily review where the owner already works. Use an existing inbox or a simple secure link. Show only decisions that need them. Give each item a “That’s wrong” option so we can correct the process.
5. We investigate failures and follow up until the business result is verified. The owner can pause a responsibility or change a rule by telling us.

The same experience should fit a service company chasing missing job paperwork or an agency waiting on client sign-off. Validate a second example with fictional records before generalizing. Keep each business’s rules inside its own setup.

## The first job

Every morning, compare accepted wholesale orders with warehouse records. Surface overdue orders without a matching fulfillment, ambiguous matches, and shipments that lack expected tracking. Distinguish recorded shipment from delivery. Exclude samples from paid-order checks. No order acceptance, shipping, sending, purchasing, or financial writes in version one.

### What an owner sees

> **Today · 1 decision**
>
> **North Street Market · Order 1842**
> The warehouse marked all 3 cases shipped yesterday. Tracking is still missing. I checked both records at 8 AM.
>
> **Suggested next step**
> Ask the warehouse for the carrier and tracking number.
>
> “Hi, could you confirm the carrier and tracking number for order 1842? Thanks.”
>
> **Edit draft** · **Approve draft** · **Remind me tomorrow** · **View records**

Fictional example. Approval makes the reviewed text available to copy. Explain that the owner sends it separately. Keep watching for tracking. Show “Waiting for tracking” after review and close only when evidence arrives. A changed order invalidates the old approval. Repeating the same check never creates another card.

Use one mobile-friendly Today page with Decisions, Waiting, and Recently handled. Show last successful check, coverage and source evidence. No prompts, model selectors, workflow editor, or setup wizard for the owner. On a quiet day show the checked count and stay silent. When checks fail, show the missing coverage and alert the service team. Never report all clear from incomplete data.

## Open source and paid service

| Open-source project | Managed subscription |
| --- | --- |
| Runnable application, scheduler, review UI, workflow rules, connector interfaces, included adapters, example data, tests, deployment docs | Installation, hosting, authentication setup, data mapping, business rules, training, monitoring, repairs, backups, updates and support |

The project uses the MIT license. Review dependency licenses before distribution. Study [Hermes Agent](https://github.com/NousResearch/hermes-agent) for job claims, failure handling and execution history. Build independently. Retain upstream notices if incorporating substantial MIT code. Use separate application credentials. Keep customer configuration, records, logs, and secrets outside the public repository.

## Expansion order

1. Operations and supply chain — fulfillment reconciliation, then stock holds and replenishment exceptions.
2. Sales — detect delivered samples due for follow-up, check for replies and exclusions, prepare drafts.
3. Finance — compare invoice balances against payments, isolate uncertain matches, prepare reviewed reminders only after reconciliation.

Each job uses the same evidence, decision, waiting, and completion history. Add a language model only when it improves measured drafting or classification quality. Use deterministic checks for amounts, identifiers, deadlines, and permissions.
