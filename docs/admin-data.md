# Using admin data outside the panel

The admin console is a view, not the data's home. Everything it shows lives in
the instance's PostgreSQL database — and for a self-hoster, that database *is*
the integration surface. It is yours, it is what every serious reporting tool
already speaks, and building a second interface to it (CSV buttons, OData, a
token API) would mean maintaining a parallel surface — with its own auth, its
own bugs, and its own security review — to deliver something `psql` already
does. This page is the map of what's in there, and of what was deliberately
not built.

## The tables worth knowing

| Table | What it holds | Kept |
|---|---|---|
| `AnalyticsDaily` | The rollup the Analytics charts read: one row per `(day, metric, key)` — page views, visitors, DAU (`metric='user'`), paths, referrers, outbound clicks, CTR, follows | **Forever** |
| `AnalyticsEvent` | Raw first-party events behind the rollup. No account ids in the rollup; raw events carry one only while signed in, and cascade with the account | 90 days |
| `AdminAction` | The audit log: every moderation and configuration action, with actor, target and metadata. Append-only | **Forever** |
| `ErrorLog` | Unhandled server errors and feed failures, with stack traces | 30 days |
| `FeedFetchLog` | Every feed refresh attempt: outcome, status, duration, items | 7 days |
| `SiteModelUsage` | Every AI call the instance made: latency, tokens, outcome | 30 days |
| `Feed`, `FeedSubscription`, `User`, … | The product itself | — |

The privacy invariants live in `server/src/lib/analytics.ts` and are worth
reading before building anything on `AnalyticsEvent`: no cookies, visitor
hashes are per-day and unrecoverable, search records the tab and a count and
never the words. `AnalyticsDaily` holds no visitor hashes and no account ids
at all — the `user` metric is a count of accounts, never an account.

## Examples

Daily active users, straight from the rollup:

```sql
SELECT day, visitors AS active_users
FROM "AnalyticsDaily"
WHERE metric = 'user' AND key = 'all'
ORDER BY day DESC
LIMIT 30;
```

The audit log, for a record you keep:

```sql
\copy (SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD"H"M") AS when,
              "actorUsername", action, "targetType", "targetLabel"
       FROM "AdminAction" ORDER BY "createdAt" DESC) TO 'audit.csv' CSV HEADER
```

Errors, triaged the way the panel groups them:

```sql
SELECT source, left(message, 120) AS message, count(*) AS times,
       min("createdAt") AS first, max("createdAt") AS last
FROM "ErrorLog"
GROUP BY source, left(message, 120)
ORDER BY times DESC;
```

## Connecting a tool

Point anything that speaks SQL at the same Postgres — Metabase, Grafana,
DBeaver, a spreadsheet via `psql --csv`. Give it a **read-only role scoped to
the tables above**, not the whole database: the product tables include user
accounts, and a reporting role has no business reading them.

```sql
CREATE ROLE newt_reporting LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE newt TO newt_reporting;
GRANT USAGE ON SCHEMA public TO newt_reporting;
GRANT SELECT ON "AnalyticsDaily", "AnalyticsEvent", "AdminAction",
                "ErrorLog", "FeedFetchLog", "SiteModelUsage" TO newt_reporting;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT ON TABLES TO newt_reporting;
```

(Adjust the database name to your compose project; `docker compose exec
postgres psql -U postgres` gets you in.)

## What was deliberately not built, and when to revisit

- **CSV export buttons.** `psql --csv` and `\copy` above are the export, with
  no second surface to keep in step. Revisit if an audience appears that can
  run SQL but not want to.
- **OData.** A full protocol implementation (metadata documents, `$filter`,
  `$orderby`, service conventions) for a dataset that is already queryable by
  every tool that matters would be a large, mostly-unused, admin-authenticated
  surface — the worst trade in the book. The read-only SQL role above is the
  same integration with none of the protocol. Revisit only if a consumer
  genuinely cannot reach the database *and* needs a query protocol.
- **A token-authenticated JSON API.** The one option worth building someday:
  it serves the audience that can't be given database access — managed
  hosting where the DB stays internal. It is also a real auth surface (new
  tokens, scopes, revocation, auditing) and deserves its own plan and
  security review when a concrete need exists, not before.

## Scale ceilings in the panel itself

The console is built for one operator and one instance, not for warehouse-scale
review: the Users list loads every account, and Comments and Posts page at 200
rows with "Load older". Those ceilings are deliberate — a moderation queue
deeper than a few pages is a question for SQL, not for a table. Anything past
them belongs to the database and the tools above.
