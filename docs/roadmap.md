# From a local review list to a managed employee

The v1.5 pilot includes invoice review. Verify connections and coverage with each business before replacing its existing workflow. Future milestones depend on the business granting access and confirming which existing systems already do the work. Each release has a concrete test. Keep setup and troubleshooting with the operator.

| Version | Work the owner can hand off | Evidence needed to move on |
| --- | --- | --- |
| 1.1 | Check accepted wholesale orders against warehouse shipments. Prepare a draft, save decisions and check again. | Replay fictional data, survive restart, reject stale decisions and close a case on tracking. |
| 1.2 | Check Faire and Kentro automatically. Include Shopify only where it owns the order. | Verify account access, field coverage, pagination, stable IDs and deadlines against a split order, a held sample and a cancellation. Prove a failed connection reaches support. |
| 1.3 | Watch a designated Gmail inbox and a sample sheet. Link buyer replies to orders and prepare follow-ups. | Stop on declines, recent replies, duplicate contacts and holds. One request creates one case across sources. No personal inbox access. |
| 1.4 | Compare held requests by flavor with warehouse stock and confirmed incoming inventory. | Never promise a restock date, release a sample or ship a partial order without approval. Verify the warehouse record after any approved action. |
| 1.5 | Compare Brex payment evidence with QuickBooks invoices. | Suppress reminders for uncertain matches. Review partial payments, credits and mismatched references with the owner. No ledger changes or payment actions. |
| 1.6 | Deliver one prioritized daily list in the owner's chosen channel. Keep watching all lower priority work. | Verify identity, review expiration, role permissions, opt-in delivery, quiet hours and recovery after downtime. No repeated pings for unchanged work. |
| 2.0 | Operate these responsibilities together with reusable connections, business rules and optional AI drafting. | Replay a week of work against an independent checklist. Confirm coverage of each existing routine before retirement. Measure missed items, duplicates, owner time, operator time, and total monthly cost. |

## Small plugin interface

A connector reports what it read, when, which business it belongs to, what it could not reach and where to verify each record. A responsibility turns those facts into a proposed decision or verified completion. The operator owns credential rotation, retries, spending limits, pause controls and recovery. Keep write permissions separate from read access. Bind approval to the exact content, recipient, record revision and expiry. Verify the result before retrying an uncertain write.

## Design references

- [Hermes Agent scheduler](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py) claims work when execution starts and records failed starts. The local version runs one synchronous check at a time and applies results in one SQLite transaction. Add durable job claims before introducing concurrent workers.
- [LangGraph interrupts](https://github.com/langchain-ai/langgraph/blob/main/libs/langgraph/langgraph/types.py) pause work for human input. Here a saved case waits while other checks continue.
- [OpenAI Agents SDK run state](https://github.com/openai/openai-agents-python/blob/main/src/agents/run_state.py) associates approval with a specific pending action. Here each decision is bound to a case revision and never grants standing permission.

These are design references. No upstream runtime or copied implementation is required.


[CopilotKit OpenBot memory](https://github.com/CopilotKit/OpenBot/blob/main/api/openapi/memory.yaml) and its [memory isolation test](https://github.com/CopilotKit/OpenBot/blob/main/agent-claude-sdk/tests/test_memory_is_data.py) informed the distinction between operator instructions and saved context. The local pilot stores operator-authored notes per responsibility in each business database. It does not learn or retrieve memories across businesses.
