# Operator guide

**Node 26+** required. Start: `npm start` → `http://127.0.0.1:4317` (override `PORT`). Binds **127.0.0.1** only; wrong `Host` → 403.

| Env | Default | Role |
|-----|---------|------|
| `ORDER_SNAPSHOT` | (none) | Path to live JSON; omit for demo (“Clover Foods”, fixture data). |
| `DATA_DIR` | `.data` | Per-business dir (`0700`). DB: `orders.sqlite` or `demo.sqlite`. |
| `PORT` | `4317` | Listen port. |

Per business: `DATA_DIR=/var/mw/acme ORDER_SNAPSHOT=/exports/acme.json npm start`

## Checks while running

Startup + **every 60s**: read snapshot (or demo), validate, sync cases to SQLite. UI: `POST /api/check`; decisions run a check first. `/api/today` → `health`: `ok` | `incomplete`.

Batch: `ORDER_SNAPSHOT=/path/snap.json npm run check-orders` — prints `/api/today` JSON, exit 0/1.

## `ORDER_SNAPSHOT` fields

Root (`src/check.ts`): **`captured`** (ISO with `Z`/offset, under 24h old), **`complete`: true**, **`orders`**, **`shipments`**.

**Order:** `id`, `buyer`, `kind` ∈ `sale`|`sample`|`hold`|`cancelled`, `due` (ISO), `items` { SKU: positive int } — unique ids/SKUs.

**Shipment:** `id`, `order`, `items`, `tracking` (string; empty → finding).

Only **past-due `sale`** orders are checked (no shipment, qty mismatch, or missing tracking).

```json
{
  "captured": "2026-12-27T18:00:00Z",
  "complete": true,
  "orders": [{"id":"1001","buyer":"Acme","kind":"sale","due":"2026-12-26T12:00:00Z","items":{"sku-a":2}}],
  "shipments": [{"id":"S1","order":"1001","items":{"sku-a":2},"tracking":"1Z999"}]
}
```

Bad snapshots → `incomplete`; decisions return 409 until a check passes.

## Backups

Stop the process before copying **`DATA_DIR`**. Restore the directory while stopped and restart using the same business configuration. Keep source exports separate.

## Limitations

Localhost-only; no email send (approve → copy draft yourself). Stale/incomplete snapshots fail. Non–past-due and non-sale orders skipped. One snapshot path per process (replace file + wait for poll or hit `/api/check`).
