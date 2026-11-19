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

## Second pass: the open items, now built
| Item | What it does now |
|---|---|
| **Archive before delete** | Deleting a client archives it: hidden everywhere, WhatsApp collection paused, restorable by an owner for 30 days. After 30 days the scheduled pull deletes it for good (with its objectives, indicators, WhatsApp data and logo). "Delete now" is available once archived. A restore still respects the plan's client cap. An archived client keeps its name until it is purged. |
| **Logos in R2, paginated list** | Logos are stored in R2 and served at `/api/client-logo` to people who may see the client. The list carries an address, not the image. Older inline logos keep working until the client is next edited. `GET /api/clients` takes `q`, `limit` (max 100), `offset` and returns `total`. |
| **Viewer role** | A read-only role, enforced in one place (the API middleware): a viewer can read what they may see but cannot change anything, except their own two-step sign-in and sessions. Owners invite viewers from the Team page. |
| **Per-client access** | An owner can restrict a client to chosen people. Restricted clients, and everything keyed to them (objectives, pitches, indicators, WhatsApp connections and messages, risk flags, coverage, reputation, reports, the logo), are hidden from everyone else. One module (`_lib/clientaccess.js`) holds the rule, and a test fails if an API file reads client data without it. |
| **CSV import and export** | Export the clients you can see (spreadsheet formulas neutralised, audited). Import validates every row first (a dry-run preview) and then adds the good rows, honouring the plan cap, sector list, website rules and duplicates. |
| **Metering** | Website industry detection now counts against the plan (Free 5, Trial 30, Pro 200 a month; Business unlimited). |

### Known limits of the new pieces
- **Organisation-level totals still include every client.** The dashboard's pitch counts and the report's outreach totals are plain counts across the whole organisation. Names and content of restricted clients are never exposed, but a count can include them.
- **Restricting a client does not hide the people.** Members can still see each other on the Team page.
- **An owner who is removed or demoted** keeps no special access: they are then a normal member and the restriction applies to them.
- **Cloudflare cache is not used for logos** beyond the browser's private one-hour cache. Fine at this scale.
- **Restoring an archived client leaves WhatsApp collection paused** on purpose; the owner turns it back on.
- **The UI for these features has not been exercised in a browser.** The API behaviour is covered by tests; please click through the Clients page and the edit window once.

## Still open
- Per-client roles (for example "can edit but not delete") rather than see-or-not.
- Scheduled export of clients to the customer's own storage.
- A bulk "restrict" action for many clients at once.

## Deployment note
**Apply migration 0021 before deploying.** Every client query now reads the new columns, so deploying first would break the Clients page. `/api/health` reports `"schema": "behind"` until it is applied.
