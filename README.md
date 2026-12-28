# Marnie · Managed Workforce

An open-source operations assistant for small businesses. Marnie checks orders against warehouse shipments, surfaces the top three exceptions and prepares a message for review.

## Try v1.1 locally

**For owners** — [Download the standalone demo](https://github.com/anantabanerjee/managed-workforce/releases/download/v1.1.0/Marnie.html) and open it in a browser. It uses fictional orders and saves progress in the browser when storage is available. It simulates incoming tracking. No setup or account required.

Use Node.js 26. Download and unpack the source, open the project directory and run `npm start`. Open [Today](http://127.0.0.1:4317). No package installation, account or API key is needed.

1. Review North Street Market. Edit and approve the draft. Nothing is sent.
2. Open Waiting to see the approved message. The shipment still needs tracking.
3. Open Try the demo and choose Add sample tracking. The case moves to Completed.
4. Flag an incorrect recommendation or defer a review for 24 hours. Reset demo clears fictional decisions.

Checks run at startup and every minute while the process is running. Closing the page is fine. Stopping the process stops checks. Start again to resume with saved decisions.

This is a single-computer pilot using synthetic data or a local snapshot. It uses rules and message templates. It has no hosted login, live business connectors, model calls, sending or financial actions.

## Verify and operate

- `npm test` runs the automated tests.
- `npm run check-orders` processes one snapshot and prints the review list.
- `node scripts/smoke.ts` checks the running demo.
- `node scripts/demo.ts` builds the standalone walkthrough from the fictional fixture.
- [Operator guide](docs/operator.md)
- [Product specification](docs/mvp.md) · [Release criteria](docs/release-criteria.md) · [Roadmap to v2](docs/roadmap.md)

MIT licensed.
