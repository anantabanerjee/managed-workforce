# What owners should be able to count on

These are acceptance criteria, not a list of shipped capabilities.

| Owner expectation | Local MVP check | Required before a managed rollout |
| --- | --- | --- |
| It starts work on its own | Check on startup and a schedule | Recover missed runs and alert the operator when checks stop |
| It knows how we work | Match using explicit evidence and business deadlines | Validate each business’s rules with examples, track rule changes and support pausing |
| I can see why it asked | Show facts, proposed next step and last check | Link to authorized source records and show coverage by connection |
| I stay in control | Review, edit, defer or report mistakes. No external writes | Authenticate reviewers, enforce permissions and record exactly what was approved |
| It remembers | Preserve decisions on restart and avoid duplicate requests | Restore from backup and verify separation between businesses |
| It follows through | Distinguish waiting from completed and recheck outcomes | Escalate overdue work to the right person and offer a clear handoff |
| I know when a check failed | Incomplete inputs cannot produce an all clear | Detect expired access, retry safely and notify support |
| The bill is predictable | No metered service required for the demo | Track per-business usage, limit retries and require approval for spending above budget |

## Design references

- [OpenAI scheduled tasks](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt) informs recurring work, pauses and connection checks.
- [Microsoft Copilot Studio autonomous agents](https://learn.microsoft.com/en-us/microsoft-copilot-studio/guidance/autonomous-agents) informs triggers, approval boundaries and verification.
- [Zapier Agents usage](https://help.zapier.com/hc/en-us/articles/26559132765325-How-is-Zapier-Agents-usage-measured) informs activity limits and cost controls.
- [Hermes scheduler](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py) illustrates claiming scheduled jobs and tracking failures.
