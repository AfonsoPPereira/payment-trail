# Payment Trail: design

## 1. Scope

**User story:** I pay someone. Whatever breaks on the way, the payment is decided once, and I can see each step.

| Included | Later | Out |
|---|---|---|
| Payments between wallets | Refunds, as new transactions | Real money, cards, banks |
| Double-entry ledger | Several currencies | Login |
| Recovery from crashes | Alerts when payments wait for too long | |
| Trail of each payment, health of the system | Traces across services | |

## 2. Services

| Service | Owns | Reads | Writes |
|---|---|---|---|
| `payments` (Next.js app and worker) | Payments, a copy of the balances | `ledger.events` | `payments.requested` |
| `ledger` | Accounts, entries | `payments.requested` | `ledger.events` |

Each one has its own database. The Next.js app never talks to Kafka: it only writes to the database, so pages work while Kafka is down. The app asks the ledger for one thing over HTTP, the health numbers, and works without them.

## 3. Guarantees

Kafka delivers **at least once** here. The effect happens **exactly once**, because of three steps:

1. The change and its event are saved in one transaction (`shared/src/outbox.ts`).
2. The relay sends events in order and marks them after Kafka confirms. A crash in between sends them again.
3. The consumer saves the event ID and its own change in one transaction (`shared/src/inbox.ts`). A repeated ID changes nothing.

Kafka transactions were not used: they cover reading from and writing to Kafka, not a change in PostgreSQL.

**Order.** The key of a request is the payer, so payments of one person are decided in the order that they were saved. Payments that involve the same account through different payers can be decided in any order. Accounts are locked in ID order, so they cannot block each other forever.

**Failures**

| What fails | What happens |
|---|---|
| Client gets no answer | Sends the same key again, gets the same payment |
| Kafka is down | Events wait in the outbox |
| Service dies | The next consumer continues after 10 seconds or more. Kafka repeats what was not confirmed |
| Database is down | Requests fail with 500 and nothing is saved. Consumers repeat the same message until it works |
| Message breaks the contract | Goes to `dead_letters`, the next ones go on |

The 10 seconds are the consumer session timeout: how long Kafka waits before it gives up on a dead consumer. The chaos test showed that the default was too slow. Half of the last 200 payments waited 41 seconds or more. With 10 seconds, the same number was between 9 and 22 in the next four runs. It changes a lot, because the crashes are random and can follow each other.

## 4. Ledger rules

- A transaction has one entry that takes and one that gives. A deferred trigger refuses it if they do not add up to zero.
- Entries are never updated or deleted. A correction is a new transaction.
- Money enters through the `bank` account, whose balance is negative. The total of the system is always zero.
- `accounts.balance_cents` exists to check funds quickly, under a lock. The health check recalculates it from the entries.

## 5. Known limits

- **One Kafka broker without replicas.** Losing its disk loses the events that were already published. A real system needs at least three.
- **No login.** Anyone who opens the page can pay from any wallet, so ports listen only on this computer.
- **Outbox and inbox grow forever.** Rows older than the retention of the topics could be deleted.
- **A bug that fails on a valid message stops its partition.** That is on purpose, because skipping it would break the order, but it needs an alert.
- **The health check reads every entry.** Fine for thousands, not for millions.
- **`npm audit` reports `tar` 7.** The installer of the Kafka client uses it to open Confluent's own binary, and does not work with the fixed version 8. The services never open archives.
