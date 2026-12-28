# Managed Workforce

An open-source assistant for small business owners. It checks recurring work, explains exceptions, and remembers what still needs attention.

The first workflow compares wholesale orders with warehouse records. The owner can review evidence, edit a draft, ask for a reminder, or flag a mistake. Approving a draft never sends it. Only a later check can confirm the issue is resolved.

## Local demo

This project is under active development. The target runtime is Node.js 26 with built-in SQLite. The first release uses fictional records and runs on one computer. Keep customer files and credentials outside this repository.

## Design

- [Owner experience and managed service](docs/mvp.md)
- [Build sequence and acceptance tests](docs/implementation-plan.md)
- [Reliability and release criteria](docs/release-criteria.md)

## License

MIT
