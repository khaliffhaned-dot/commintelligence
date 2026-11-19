# Platform standards

What every module gets from the platform, where it is enforced, and what is still missing. The route-by-route detail is in `docs/API.md` (generated).

## Enforced for every module, in one place (`functions/api/_middleware.js`)
| Standard | How |
|---|---|
| **Authentication** | Session cookie (HttpOnly, hashed in the database, sliding and absolute expiry). Optional two-step sign-in. |
| **Authorisation** | Roles: owner, member, viewer. Viewers are read-only on every route, enforced centrally (the only writes allowed are their own sign-in security). Owner-only actions use `requireOwner`; platform-admin actions need a named admin with two-step sign-in. |
| **Tenant isolation** | Every query is scoped to the organisation. Restricted clients are scoped further by one module (`_lib/clientaccess.js`); a test fails if an endpoint reads client data without it. |
| **Request tracing** | Every response carries `X-Request-Id`. Any unexpected error becomes a JSON 500 that quotes that id and leaks no internal detail; the full error is logged under the same id. |
| **Audit trail** | Every successful state change is audited automatically (`<resource>.<create/update/delete>` plus the request id), unless the route wrote its own specific entry. A short, reviewed exemption list is pinned by a test. Content is never copied into the log. |
| **Abuse limits** | A per-organisation cap on state-changing requests (600 per 10 minutes), a body-size cap (8 MB), burst limits on cost-bearing routes, CSRF header on every write. |
| **Plans and quotas** | Monthly metering for AI, claim checks, image checks and website checks; standing caps for clients. Enforced atomically; a downgrade never deletes data. |
| **Deployment safety** | Migrations are checked, applied before code, and `/api/health` reports when the database is behind. Local `npm run verify` and a pre-push hook run the migration check, typecheck and tests. |

## By module
| Module | Standards in place | Still missing |
|---|---|---|
| **Dashboard** | Org-scoped objectives, restricted-client aware, shared news cache | Per-user saved views |
| **Monitor** (feed, WhatsApp, risk) | Signed WhatsApp webhooks, per-client access on connections and messages, owner-only risk settings, audited | Per-source retention settings per organisation |
| **Verify** (claim check, narrative integrity, deepfake) | Every claim check stored with evidence, model, prompt version and hash; human confirm/override; plan quota; accuracy evaluation set | Full-article evidence, published fact-check feeds |
| **Insights** (regions, sectors) | Read-only, cached, org-independent public-news data | None specific |
| **Protect** (reputation, scenarios) | Client-scoped and access-checked, rate-limited | Alerting on new high-risk coverage |
| **Communicate** (comms, campaigns) | AI calls metered and rate-limited, grounded in stored headlines | Approval workflow before publishing |
| **Due Diligence** (entity search) | Searches stored coverage only; semantic search rate-limited | Saved searches and watchlists |
| **Team** | Invites with expiry, role change (last owner protected), removal ends sessions and clears client access, two-step sign-in, session list, audit log, organisation rename | SSO (SAML/OIDC), SCIM, IP allow-lists |
| **Outreach** | Org-scoped contacts and pitches, CSV import with preview, client-linked pitches respect client access, audited | Email sending integration, bulk edit |
| **Measure** (objectives, indicators, reports) | Objectives and indicators scoped to visible clients, objectives editable, snapshots in R2, audited | Scheduled report delivery |
| **Clients** | Archive with 30-day restore, atomic permanent delete, R2 logos, per-client access, CSV import/export, plan cap, edit conflicts refused | Per-client roles |
| **Account and data** | Owner export and permanent organisation deletion, privacy policy, retention periods | Customer-managed encryption keys, data residency options |

## Not built, and the honest reason
- **SSO and SCIM:** needs an identity-provider test tenant and a real customer to validate against.
- **API keys for integrations:** needs a decision on which routes are public API and how they are versioned.
- **Billing:** needs your payment provider and tax details.
- **A security review by a third party:** commission one before large customers.
