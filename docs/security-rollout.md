# Security rollout steps (2026-12-27)

What the code already supports, and the manual steps that switch it on. Nothing here is on until these steps are done.

## 1. Order of a deploy that contains the security-log and temporary-password change

1. Functions first: `reportSecurityEvent` and `confirmPasswordChanged` must exist before a site calls them.
2. The three sites. Hosting refuses to deploy when an inline script is missing from the policy (`tools/csp-hashes.mjs --check`).
3. Firestore rules last. A page still open from before cannot clear a temporary password after this step: reload it.
4. Android: `changePasswordAndClearFlag` (EmailAuthHelper.kt, not released yet) must call `confirmPasswordChanged` after
   `updatePassword` instead of writing `mustChangePassword`; the rules refuse that write.

After changing an inline script: build the sites, run `node tools/csp-hashes.mjs`, and commit `firebase.json`.

## 2. App Check

The Android app does not send App Check tokens (its libraries are commented out in `app/build.gradle.kts`). The version in work on
2026-12-27 calls the same functions as the sites, so **do not go past `monitor` until an Android release with App Check (Play
Integrity) is out and old versions are gone**. For the same reason do not press "Enforce" for Firestore, Storage or Authentication
in the console.

1. Google Cloud console > reCAPTCHA Enterprise: the site key in `web-*/src/lib/firebase.ts` must list `nexoraedu.app`,
   `www.nexoraedu.app`, `teachers.nexoraedu.app`, `platform-admin.nexoraedu.app` and the three `web.app` addresses.
2. Firebase console > App Check: register the web app(s) with that key.
3. Set `VITE_APP_CHECK=true` in `.env.production` of the three sites, build, deploy the sites.
4. Set `APP_CHECK_MODE=monitor` in `functions/.env.<project>` and deploy the functions. Calls still pass; calls without a token are
   logged as `app-check missing (monitor): <function>`.
5. After a few days with almost no such lines: `APP_CHECK_MODE=enforce`, deploy the functions.

Back: `APP_CHECK_MODE=off` and deploy the functions. The emulators never check, so the E2E tests need no token.

## 3. EasyKash secrets

Both functions refuse every call until this is done. A deploy fails if a function names a secret that does not exist, so create first:

```
firebase functions:secrets:access EASYKASH_API_KEY        # already used by createPaymentSession; create it only if missing
firebase functions:secrets:set EASYKASH_SECRET_KEY
firebase functions:secrets:set DATA_ENCRYPTION_KEY        # 32 random bytes: openssl rand -hex 32. Never change it later: old phones become unreadable
```

Then in `functions/index.js`: `secrets: ['EASYKASH_API_KEY', 'DATA_ENCRYPTION_KEY']` on `createEasyKashPayment`,
`secrets: ['EASYKASH_SECRET_KEY']` on `easyKashWebhook`, and deploy those two functions. Before that, confirm with EasyKash's merchant
documentation: the signature header, that the signature covers the raw body, and the amount and currency field names. `paymentWebhook`
is a separate address with its own secret name (`EASYKASH_HMAC_SECRET`); register only one of the two addresses with EasyKash.

## 4. Workspace key rotation (design only, not built)

`workspace_keys/{teacherId}` holds one AES-256-GCM key; student and parent phones are stored as `enc:v1:<iv>:<data>`. Assistants with the
students permission read it. After an assistant is stopped, the rules refuse them the key **and** the student records, so a key they
kept opens only data they had already copied. Rotation protects against a later leak of the database itself.

It breaks things if done alone: Android knows only `enc:v1:` with one key, shows `•••••• (مشفر)` for anything else, and keeps the key in memory.

Two ways, in order of preference:

- **A. No key in browsers.** A function decrypts and encrypts for staff who may see phones, and the rules stop giving the key out.
  Rotation is then a server job nobody notices. Needs an Android release first.
- **B. Versioned keys.** Data written as `enc:v2:<keyId>:<iv>:<data>`; `workspace_keys/{teacherId}/versions/{keyId}` plus the current id.
  1. Release readers (sites, functions, Android) that understand both forms; wait until old Android versions are gone.
  2. Start writing v2.
  3. Stopping an assistant who had the students permission makes a new version; a server job re-encrypts that teacher's students in
     batches (read + write per student) and then deletes the old version.
  Back: keep the old version until the job has verified every record.

Both need the owner's written approval.

## 5. Advert counters

No site shows these adverts to visitors, nothing is billed from the counters, and clients can no longer change them. If adverts return, count
in a function: create `ad_events/{adId}_{uid}_{day}_{kind}` and increment only when that document is new.
