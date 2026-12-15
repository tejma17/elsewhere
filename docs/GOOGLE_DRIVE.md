# Google Drive — set up once by the site owner

Travelers only sign in with Google and allow elsewhere to manage files it creates. No traveler creates a Supabase/Firebase project, supplies a key, configures a workspace, or installs anything. Uploads count against the **uploader's** Google account. Someone's Google One subscription does not increase other travelers' space.

## Operator setup

1. For a fresh project, run all seven SQL migrations in filename order: `001_elsewhere.sql`, `002_user_drive.sql`, then `003_banners_and_place_details.sql`, then `004_finance_sync.sql`, then `005_profiles.sql`, then `006_commons_thumbnail_host.sql`, then `007_trip_currency.sql`. For an existing project, apply only migrations that have not already run. Keep `elsewhere_private` out of exposed schemas. Do not grant browser roles access to it or to `ew_drive_service`.
2. In the Google Cloud project used for Supabase's Google OAuth client, enable **Google Drive API**. Leave Cloud Billing unlinked. Use a Web Application OAuth client with the exact Supabase callback URL. Configure your app name, verified domains, support contact, homepage, privacy policy and consent audience for your actual deployment.
3. Declare `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.file`. The app requests these scopes together with offline access. **Do not add the full `drive` scope**. See [Google's scope guide](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).
4. Enable only Google in Supabase Auth. Put the OAuth client ID and secret in its Google provider settings. Set the production Site URL and exact allowed `/auth/callback` redirects as described in the README.
5. In **Supabase → Edge Functions → Secrets**, set:

   | Secret | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | The same OAuth client ID used by Supabase Auth |
   | `GOOGLE_CLIENT_SECRET` | The matching secret, entered directly in the provider console |
   | `DRIVE_TOKEN_KEY` | A securely generated 32-byte AES key, base64 encoded |
   | `APP_ORIGINS` | Comma-separated exact website origins, without trailing slashes; e.g. `https://YOUR-PROJECT.web.app,https://YOUR-PROJECT.firebaseapp.com` |

   Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` inside the function. Never copy privileged values to `public/config.js`, source control, screenshots or chat. Generate and transfer the encryption key locally into the console using a password manager; keep a secured backup. Replacing it without re-encrypting existing rows requires travelers to reconnect Drive. The function never logs tokens or file contents; do not enable request-body tracing in external monitoring.

6. Deploy `supabase/functions/drive/index.ts` **and its sibling `handler.mjs`** as the function named `drive`. Use the [standalone Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) release (no Node application):

   ```sh
   /absolute/path/to/supabase login
   /absolute/path/to/supabase functions deploy drive --project-ref YOUR-PROJECT-REF --no-verify-jwt --use-api
   ```

   Run from the travel-planner directory. `--use-api` bundles remotely without requiring Docker. `supabase/config.toml` contains the same JWT setting. The gateway's legacy JWT check is disabled to support current signing keys; **the handler itself verifies every non-preflight request with Supabase Auth `/auth/v1/user`**, rejects missing/invalid sessions and requires a Google identity. CORS allowlisting is additional protection, not authorization. Do not replace the handler with a version that trusts an unverified JWT payload.

7. Fill only the public Supabase URL/publishable key into `public/config.js`, then deploy Firebase Hosting. No Google client secret, Drive token or encryption key goes into browser settings.
8. Use the live tests in `ACCEPTANCE.md` with synthetic files before inviting travelers.

OAuth apps in **Testing** mode must list test users and their offline refresh tokens can expire after seven days. Publish the audience/consent configuration appropriately before a general launch, complete any Google branding/verification requirements shown for your project, and test sign-in from the final origin. Narrow `drive.file` access has a simpler verification path; it does not waive Google's publishing policies. [Google OAuth expiration rules](https://developers.google.com/identity/protocols/oauth2#expiration) · [Supabase Google OAuth guidance](https://supabase.com/docs/guides/auth/social-login/auth-google).

## File access and recovery

- New uploads create a folder named **elsewhere Travel Documents** in the uploader's My Drive. No public or per-participant Drive permissions are created. Shared files are downloaded through the function after a current membership check. Private documents and metadata remain uploader-only in the app. Site operators run the trusted backend; this is not end-to-end encryption of files.
- The function exchanges and verifies the provider refresh token against the configured OAuth client and the signed-in Google identity, then encrypts it with AES-GCM bound to the Supabase user UUID. The browser's auth storage strips Google provider tokens before persisting its app session. Other travelers never receive the uploader's Google credentials, internal Drive IDs, or public URLs.
- Google sign-in always requests the account chooser, including after logout. Normal login uses `prompt=select_account`; Drive reconnect uses `prompt=select_account consent` to request authorization again. No Google Console setting or new credential is needed for this frontend change.
- Google access persists server-side so shared files can be opened when their uploader is signed out. A Google access revocation produces a reconnect message; use **Documents → Reconnect Google Drive** with the same Google account. App sign-out does not remove files or revoke this authorization. **View Profile → Revoke authorization** explicitly revokes the Google grant and deletes its encrypted server-side connection after confirmation. Files stay in Drive. Google revokes the combined app authorization, so the next Google sign-in may request consent again. Deploy the updated Drive function after migration 005 to enable this action.
- A pending metadata record and a stable generated Drive ID precede file creation. Transfers pass through the managed function, with a hard 10 MB bound and exact byte-count/type verification. Completion is validated against Drive's metadata and the app's document ID. Browser cancellation stops waiting/sending; a request already processing can still complete. Check **My uploads** before uploading another copy. Failed requests retain their mapping and a five-minute lease; after that, **Try finishing** validates arrived bytes or **Delete your upload** removes the Drive file before its app record.
- Removing a shared upload permanently deletes it from the uploader's Drive and the planner. Only its uploader can do this, even after leaving a trip. Older Supabase uploads remain on their original private storage path; migration 002 does not copy them automatically.
- If an uploader independently shares the Drive folder/files, those recipients can access them outside the planner. Deleting a file, changing its content/type, trashing it, or revoking app access directly in Drive may break access for the trip. Downloaded copies cannot be recalled.

## Capacity and cost

There is no central 10 GB allocation. A traveler's available Google storage may be larger or smaller, and is shared with other Google products. The app does not purchase space or upgrade plans. [Google storage guidance](https://support.google.com/drive/answer/9312312?hl=en).

Drive file capacity and Supabase transfer capacity are separate. The proxy design avoids exposing uploader credentials and applies immediate membership changes, but both uploads/downloads use managed-function bandwidth. Supabase Free currently includes 5 GB egress and 500,000 function invocations. This cannot deliver unlimited downloads merely because Drive has spare space. Monitor usage, keep billing disabled and reduce use when limits are reached. [Supabase pricing](https://supabase.com/pricing) · [Function quotas](https://supabase.com/docs/guides/functions/pricing).

Google documents no additional cost for standard Drive API usage within its applicable limits; quota and future overage policies can change. Leave billing unlinked and review the current [Drive limits](https://developers.google.com/workspace/drive/api/guides/limits) before wider launch. The app has no upgrade/payment flow.
