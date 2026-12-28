# Marnie · Managed Workforce

Marnie checks the routine work and puts the top three decisions on Today. Review a draft, flag a mistake, or defer a decision. Each issue stays open until the records explain what happened.

**[Download the v1.5 walkthrough](https://github.com/anantabanerjee/managed-workforce/releases/download/v1.5.0/Marnie.html)** and open it in Chrome. It uses fictional records and browser storage. No installation or account needed. Use the local service for automatic checks and real connections.

## Try it in five minutes

1. Open Cedar Market. A possible deposit blocks its reminder. Under Try the demo, choose Clear sample balance and confirm the change under Completed. Open Orchard Pantry under Show all to review an unmatched overdue invoice.
2. Open **Team & settings**. Add your business name, signature and a warehouse contact. Choose Tracking, assign the contact and save.
3. Back on Today, review North Street Market. Check the contact, edit the draft and approve. Nothing is sent. Open Waiting to copy it.
4. Under Try the demo, add sample tracking. The issue moves to Completed with proof.
5. Show all the decisions. Inspect the sample follow-up and compare held demand against available stock. Incoming inventory is shown separately.
6. Ask the owner which decisions they would delegate, which evidence is missing and what they would still have to check manually.

## Run the service

Use Node.js 26. Run `npm start` and open [Today](http://127.0.0.1:4317) or [Team & settings](http://127.0.0.1:4317/team). No dependency installation. The process runs checks at startup and every 15 minutes by default, even with the page closed. Keep it running. Settings and decisions persist in SQLite.

The six workers use deterministic checks and editable templates. Optional local Ollama assistance can suggest wording. Notes supply context and never authorize external actions. This is a single-computer pilot. The service has no hosted login, external message delivery, order writes or financial actions.

- [Operator guide and connection requirements](docs/operator.md)
- [Roadmap and design references](docs/roadmap.md)
- `npm test` runs offline tests. `node scripts/smoke.ts` checks the running service.
- `npm run check-orders` runs one check. `node scripts/demo.ts` builds the fictional walkthrough.

MIT licensed.
