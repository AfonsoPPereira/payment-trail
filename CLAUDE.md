# Payment Trail: instructions for Claude Code

Payments that are never lost and never booked twice. Read `docs/PLAN.md` before changing events, the outbox, the inbox or the ledger.

## Structure

npm workspaces, run by Node.js 26 without a build step (only types that can be erased):

- `shared/`: events, outbox, inbox, Kafka and database helpers
- `ledger/`: the service that books entries
- `payments/`: Next.js app (`app/`), worker and queries (`src/`)

## Working rules

- Never commit to `main`. Show the diff and ask before you commit, push or open a pull request.
- Write tests with the code. Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run e2e` and `npm run chaos` before saying a step is done.
- Conventional messages (`feat:`, `fix:`, `chore:`, `test:`, `docs:`).
- Code, interface, comments, commits and docs in English. Talk to the author in European Portuguese.
- No code, data or designs from an employer.

## Domain rules

- Money is integer cents, never floats.
- An event is only sent through the outbox, in the transaction of the change that it announces.
- A message is only handled through `receive`, so that repeating it changes nothing.
- Events only get new optional fields. Old ones stay in the topics.
- Services never read each other's database.
- Entries are never changed.
