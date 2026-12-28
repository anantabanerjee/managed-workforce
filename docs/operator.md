# Running a managed pilot

Use Node.js 26. Run one process per business on a trusted workstation. Assign a separate DATA_DIR and PORT to every business. The app binds to 127.0.0.1 and has no user authentication. Keep credentials and exports outside the checkout. Do not put secrets in the team editor.

Run `npm start` for the fictional demo or `node --env-file=/absolute/path/to/private.env src/server.ts` for a configured deployment. Add `--check` after the script path for a single run with a nonzero exit on failure. The report contains business records. Do not publish it.

## Select a source

- Default demo uses fictional fixtures and demo.sqlite.
- Set ORDER_SNAPSHOT to a local JSON path for file replay. Use orders.sqlite. Replace files atomically.
- Set ORDER_SOURCE=live for the API readers. Use connected.sqlite. Never combine with ORDER_SNAPSHOT.

**Before live use** verify a matching external ID, per-SKU unit convention, expected ship timestamp, sample exclusion and split shipment against both portals. These adapters have been exercised with simulated responses. The deployment's actual permissions, field conventions and business rules require a supervised first run. Keep other automations in place until coverage is verified.

### v1.2 · Wholesale fulfillment

Provide FAIRE_APP_CREDENTIALS (base64 of application ID and secret separated by a colon), FAIRE_ACCESS_TOKEN (OAuth with READ_ORDERS), KENTRO_CHANNEL_ID, KENTRO_KEY and KENTRO_SECRET (channel:read restricted to the right channel). KENTRO_SANDBOX=1 selects the Kentro sandbox only. Never pair production order data with a test workspace.

[ Faire orders](https://developers.faire.com/docs#/paths/orders/get) are requested in PROCESSING, PRE_TRANSIT and IN_TRANSIT. A positive line price indicates wholesale activity, not payment settlement. Zero-price-only orders, pending cancellation and Faire fulfillment are excluded. Require expected_ship_date with an offset. Do not substitute ship_after. Kentro externalId must match the Faire API order id exactly. The [Kentro channel API](https://docs.kentro.ai/reference/channel-api-authentication) supplies the order and its shipped lines. Missing mappings halt the check. Tracking is warehouse evidence only. This release does not check marketplace tracking publication or read Shopify.

### v1.3 · Sales

Add SAMPLE_SHEET_ID and GMAIL_LABEL_ID (a dedicated Label_… ID for buyer replies). Use GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REFRESH_TOKEN for recurring checks or GOOGLE_ACCESS_TOKEN for a short test. Provision read-only Sheets and Gmail metadata access. The app does not handle initial consent. The first row of Samples is headers. Columns A–H are unique sample ID, buyer name, email, delivery timestamp or blank, declined TRUE/FALSE, hold TRUE/FALSE, SKU and positive integer quantity. Use ISO timestamps and plain text IDs. Every relevant reply must be labeled. The app matches sender and date only. Unrelated replies from the same sender can suppress a draft.

### v1.4 · Inventory

Set INVENTORY_SHEET=1 and SAMPLE_SHEET_ID with Google authorization. Inventory!A2:D is SKU, available units, incoming units and capture time (ISO with offset, under 24 hours old). The warehouse operator maintains this export. Count only held, undelivered, non-declined requests. Missing inventory means unknown. No automatic shipment release.

### Drafting and recovery

OLLAMA_MODEL enables Suggest wording with a locally installed model at 127.0.0.1:11434. The local model receives the selected case, notes and team guidance. It has no tools. Review all drafts. Templates work without a model.

A failed check blocks decisions. Inspect service logs and the Automatic checks section in Team & settings. Verify access, mappings and capture timestamps. A failed check retries after about a minute. There is no external operator alert yet. Stop the service before copying or restoring DATA_DIR. For offboarding revoke the provider credentials and remove the deployment's database and backups according to the owner's retention instructions.
