# Sign in with an emailed link

People who already have an account can sign in without a password: they enter their email address, and a one-time link arrives in their inbox.

How it behaves:

- **It never creates an account.** Sign-up is still by invitation or trial link.
- **It does not reveal who has an account.** Asking for a link always gets the same answer, whether or not the address is known. Reserved addresses (the admin account) never get a link.
- **One link, one use, 15 minutes.** A new request cancels the earlier link. Asking is limited to 5 a hour per address and 10 an hour per network address.
- **Email scanners cannot use it up.** Opening the link loads the app, and the app's own script then redeems the token. A scanner that only fetches the address does not run that script.
- **Two-step sign-in still applies.** An account with an authenticator app must still give its code after the link.
- **It confirms the address.** An account still waiting for email confirmation is confirmed when its link is used.
- Each sign-in is recorded in the audit log as `login.success.link`.
- It needs email sending to be set up (the mail relay or Email Routing). Without it, asking for a link answers that email sign-in is not available yet.

A link is as strong as the inbox it goes to: anyone who can read that mailbox can sign in. The authenticator-app step is the protection for accounts that need more.

## Email must be set up in production

Sending goes through the private mailer Worker. The app needs `MAIL_RELAY_URL` and `EMAIL_FROM` (plain settings, kept in `wrangler.jsonc` under `vars`) and `MAIL_RELAY_SECRET` (a secret, set in the Cloudflare dashboard). Pages drops plain settings that exist only in the dashboard when a project has a `wrangler.jsonc`, which is why these two live in the file. Check with `GET /api/auth/config`-style calls: `POST /api/auth/forgot` answers `emailEnabled: true` when sending is configured.
