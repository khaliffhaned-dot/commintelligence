# Sign in with Google

Google sign-in is for people who **already have a PRVAIL account**. It never creates an account: new accounts still start from an invitation or trial link, so Google cannot be used to get around invitation-only access.

How it behaves:

- The server checks the token Google gives the browser: its signature (against Google's published keys), that it was issued by Google for this app's client ID, that it has not expired, and that Google has verified the email address. A token works once.
- The person is matched to an account by email address.
- An account with two-step sign-in still has to give its authenticator code after Google sign-in.
- It is recorded in the audit log as `login.success.google`.
- If `GOOGLE_CLIENT_ID` is not set, the button does not appear and `/api/auth/google` answers 503.

## Turning it on

1. In the Google Cloud Console, open **APIs and services, Credentials, Create credentials, OAuth client ID**. If asked, set up the consent screen first (app name, support email, and your domain).
2. Choose **Web application**. Under **Authorized JavaScript origins** add `https://peranti.app` (and any other address the app is served from). No redirect URI is needed.
3. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`). It is public, not a secret.
4. In Cloudflare, add it to the Pages project as a plain variable named `GOOGLE_CLIENT_ID` (Production), then redeploy.

The Content-Security-Policy in `public/_headers` already allows Google's sign-in paths (`https://accounts.google.com/gsi/` only).
