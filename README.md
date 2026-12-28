# Payment Trail

Payments between wallets that are **never lost and never booked twice**, even when a service, Kafka or the database dies halfway. Two services talk only through Kafka: one accepts payments, the other keeps a double-entry ledger.

![Balances, a payment form, the health of the ledger and the last payments](docs/images/home.png)

A demonstration with invented people and money. It has no login and moves nothing real.

## The proof

`npm run chaos` sends 1,000 payments while it kills the ledger, the payments worker, Kafka and the database, eight times in total. Then it compares both databases, payment by payment:

- every accepted payment was decided
- every completed payment has exactly two entries, with the right amounts
- refused payments have none
- the whole ledger adds up to zero, and both services agree on each balance

CI runs it on every pull request. A local run:

```
OK. 593 completed and 407 refused, each one booked exactly once.
43 requests sent again, 83 repeated messages ignored.
```

## How it works

```mermaid
sequenceDiagram
    participant B as Browser or client
    participant P as Payments (Next.js + worker)
    participant K as Kafka
    participant L as Ledger

    B->>P: Pay, with an idempotency key
    P->>P: Save payment + outbox event (one transaction)
    P-->>B: 202 Accepted
    P->>K: payment.requested
    K->>L: At least once
    L->>L: Save event ID + entries + outbox event (one transaction)
    L->>K: payment.booked or payment.refused
    K->>P: At least once
    P->>P: Save event ID + new status and balances (one transaction)
```

The decisions behind it:

- **Outbox.** Writing to the database and then to Kafka loses the event if the process dies in between. Here the event is a row in the same transaction, and a relay publishes it later.
- **Inbox.** Kafka can deliver a message again. Each service saves the event ID in the same transaction as its effect, so the second delivery changes nothing.
- **Idempotency key.** A client that got no answer sends the same request again, and gets the same payment. The same key with other data is refused.
- **The database guards the money.** A transaction that does not add up to zero is refused by a trigger, entries cannot be edited, and a wallet cannot go below zero.
- **Poison messages step aside.** A message that breaks the contract goes to a `dead_letters` table and the next ones go on. Any other failure repeats the same message, so the order is kept.
- **Balances carry a version.** The payments service keeps a copy of the balances. Events can arrive out of order, and the highest version wins.
- **Money is integer cents.**

More in [docs/PLAN.md](docs/PLAN.md), including what this does not solve.

## Stack

- **Web:** Next.js, React Server Components and Server Actions, TypeScript
- **Services:** Node.js running TypeScript directly, Kafka, PostgreSQL (one database per service)
- **Tests:** Vitest on a real PostgreSQL, Playwright with axe, and the chaos test

## Run it

You need Docker, and ports 3030 and 5462 free.

```sh
docker compose up --build --detach --wait
```

Open http://localhost:3030. Then stop the ledger, make a payment, and start it again:

```sh
docker compose stop ledger
```

```sh
docker compose start ledger
```

### Tests

These need Node.js 26 and the system running.

```sh
npm ci
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
npm run chaos
```

`npm test` uses its own databases. The other two add payments to the demonstration.

## License

[MIT](LICENSE)
