# Client management review

Scope: `functions/api/clients.js`, `client-detect.js`, `_lib/site.js`, `_lib/watchlist.js`, the client screens in `index.tsx`, and everything that hangs off a client.

## Already good (kept)
- Every query is scoped by `org_id`; tests prove another organisation cannot read, edit or delete a client.
- Owners alone can delete; members can add and edit. Edits are audited by field name, never by value.
- Website fetching (for industry detection) is hardened against server-side request forgery: public hostnames only, no IP literals, manual redirect re-checks, timeout, size cap, HTML only, and the page text is treated as untrusted input to the model.
- Logos are limited to small inline images; other schemes and external addresses are refused.
- Names and websites are checked for duplicates; websites have a unique index.

## Gaps found and fixed in this change
| # | Gap | Severity | Fix |
|---|---|---|---|
| 1 | **Deleting a client left its WhatsApp connection and stored messages behind.** The messages (client-related text) outlived the client, and the connection stayed registered. | High (data lifecycle and privacy) | Delete now removes them. |
| 2 | **Deletion was not atomic.** The client was deleted first, then related rows in a second step; a failure between them left orphans. | High | One atomic batch: all or nothing. The audit entry is written only after success. |
| 3 | **Creating and importing clients were not audited.** | Medium | `client.create` and `client.import` are now in the audit log (no website or logo content). |
| 4 | **Client count was one fixed constant (100), not tied to the plan.** | Medium | Plans cap clients (Free 3, Trial 10, Pro 25, Business 100). A downgrade keeps existing clients and only blocks adding more. `/api/plan` reports usage. Existing organisations are on Business, so nothing changes for them. |
| 5 | **Two people editing the same client could silently overwrite each other** (for example both editing the watchlist). | Medium | Optimistic concurrency: the browser sends the version it loaded; a stale edit is refused with a clear message, and the write itself is conditional so simultaneous saves cannot both win. |
| 6 | **Name uniqueness was only a read-then-write check** (a race). | Medium | A unique index on `(org_id, lower(name))` (migration 0020), with the error mapped to a clean message. |
| 7 | **Industry accepted any text** although reports group by the platform's sector list. | Low to medium | New and changed industries must come from the list. An unchanged legacy value is left alone so old data does not block other edits. |

## Open, not changed (and why)
- **Hard delete only.** There is no archive or undo. Recommended: archive first, hard-delete after a retention period (for example 30 days), with a restore button. Needs a product decision on retention.
- **Logos are stored inline in the database** and returned with every list call. At 100 clients that can be several megabytes per page load. Recommended: store logos in R2 and serve them by URL, and paginate the list.
- **Roles are owner or member only.** A read-only viewer role is the usual enterprise request. Members can currently edit watchlists and websites.
- **No per-client permissions** (for example an account manager seeing only their own clients). Common in larger agencies.
- **No bulk import or export for clients** beyond the browser migration path and the organisation-wide export.
- **Client industry detection** uses the shared AI quota (30 per hour, 150 per day per organisation). It is not metered against the monthly plan quota yet.

## Deployment note
Migration 0020 adds the unique name index. It is safe on production today (no clients, no duplicates when checked). The code works without the index but the race protection only applies once it exists.
