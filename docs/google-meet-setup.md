# Google Meet for online lessons (setup and limits)

The platform creates the meeting itself with **one** Google account, so a teacher never signs in to Google
and their own name never appears in the class. Jitsi stays as a fallback, and nothing here removes it.

- Code: `functions/googleMeet.js`, the `meet*` exports in `functions/index.js`.
- Teacher screen: «مصدر لينك الحصة» in `web-teacher/src/components/OnlineLessonsSection.tsx`.
- Owner screen: «جوجل ميت للحصص» in `web-admin/src/admin/MeetPage.tsx`.
- Firestore: `platform_settings/google_meet` holds **metadata only** (which account, when, last error). The
  refresh token is a Secret Manager secret; it is never written to the database or to a browser.

## What the platform promises, and what it does not

| | |
|---|---|
| The link is hidden from students | `online_lessons` is unreadable by students, and `getLessonAccess` returns the URL only to a verified student of that teacher, in that lesson's group, with a paid month. |
| Meet itself restricts the room | **No.** Anyone holding a Meet link can join it. The gate above is what stops it leaking, exactly as with a Jitsi room today. |

## Steps (once, by the platform owner)

1. **Account.** Use a dedicated Google account for the platform (for example `meetings@…`), never the owner's
   personal account. A Google Workspace account is strongly preferred, see the limits below.
2. **Cloud project.** In the Google Cloud project of the platform (`gen-lang-client-0125290990`), enable
   **Google Meet API** and **Google Calendar API**.
3. **OAuth consent screen.** User type External (or Internal when the account is on Workspace), add the two
   scopes `https://www.googleapis.com/auth/meetings.space.created` and
   `https://www.googleapis.com/auth/calendar.events`, and add the platform account as a test user while the
   app is unpublished.
4. **OAuth client.** Create an OAuth client of type **Web application** with exactly this redirect URI:

   ```
   https://europe-west2-gen-lang-client-0125290990.cloudfunctions.net/meetOAuthCallback
   ```

   (Region `europe-west2` and the project id come from `REGION` and `GCLOUD_PROJECT` in `functions/index.js`.)
5. **Secrets.** Create the two client secrets, then deploy the functions:

   ```
   firebase functions:secrets:set GOOGLE_MEET_CLIENT_ID
   firebase functions:secrets:set GOOGLE_MEET_CLIENT_SECRET
   firebase deploy --only functions:meetStatus,functions:createMeetLesson,functions:attachMeetLink,functions:meetOAuthStart,functions:meetOAuthCallback,functions:meetTestConnection,functions:meetDisconnect
   ```

   `GOOGLE_MEET_REFRESH_TOKEN` is created by the connect step below. Do not create it by hand.
6. **IAM.** The functions service account needs `roles/secretmanager.secretAccessor` (read the client pair and
   the token) and `roles/secretmanager.secretVersionAdder` (write the token during the connect) on the
   project. Without these the connect page reports a clear error and nothing is written.
7. **Deploy the admin site**, open لوحة الإدارة ← «جوجل ميت للحصص», press «اربط حساب جوجل», choose the platform
   account, and approve both scopes.
8. **Press «اختبر الاتصال».** This creates a real room and shows its link. A green row without this test does
   not prove anything: the button is the proof.

## Which path made the room

`createSpace` tries two things, in order, and records which one worked in `platform_settings/google_meet.linkSource`
and on each lesson as `meetLinkSource`:

1. **Meet API** `POST /v2/spaces` with `config.accessType = OPEN`, so a student with the link joins without
   knocking. This is the path the owner asked for.
2. **Calendar API**: one event on the platform calendar with `conferenceData.createRequest`, and its
   `hangoutLink` is used. The event is kept, not deleted, so the room never depends on an event that no longer
   exists. This path exists because the Meet API is reported to refuse free Gmail accounts (see below).

If both refuse, no lesson document is written: the teacher sees the reason and can pick Jitsi.

## Limits the owner has to know

- **Free Gmail account.** Third-party reports say `spaces.create` returns a permission error for consumer
  accounts with no hint that the account type is the cause. That is why the calendar path exists. It is not
  verified here, because no platform account exists yet; the «اختبر الاتصال» button answers it in one click.
- **60 minutes.** Free Gmail accounts cap a Meet call with 3 or more participants at 60 minutes. A Workspace
  account does not. Most lessons run longer than that.
- **Knocking.** A room created by the calendar path takes the account's default access type, which for a
  consumer account is `RESTRICTED`: guests must knock and be admitted. The Meet API path asks for `OPEN`
  explicitly, so prefer it, and check «طريقة إنشاء اللينك» on the admin page.
- **The refresh token can expire.** With an External consent screen still in **Testing**, Google issues a
  refresh token that dies after 7 days, so the platform account has to be reconnected weekly. Publishing the
  app (verification, because `meetings.space.created` is a sensitive scope) or using an **Internal** client on
  a Workspace account removes that. Until then, a weekly reconnect is the price.
- **A rejected token is visible.** If Google answers `invalid_grant`, the next lesson create fails with a
  clear message and `lastError` shows on the admin page. Reconnect there.

## Rollback

Press «افصل الحساب» on the admin page: it deletes `GOOGLE_MEET_REFRESH_TOKEN` and marks the account
disconnected. Existing lessons keep their links. To stop the feature entirely, delete the `meet*` functions;
the teacher screen then shows «جوجل ميت مش متفعّل» and keeps Jitsi.

## Tests

```
cd functions && node --test test/googleMeet.test.js
```

Covers: the OPEN space request, the calendar fallback on a refusal, refusing to call Google when the account is
not connected, token reuse, signed and expiring connect state, lesson input limits, a lesson written only after
the room exists, the assistant permission boundary, `attachMeetLink` keeping an existing room, the refresh token
landing in Secret Manager (and never in Firestore), and the escaping of the page Google lands on.
