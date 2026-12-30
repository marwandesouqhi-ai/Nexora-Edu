# Jitsi rooms: the teacher runs the room, students just join

One room per lesson, opened inside the platform instead of a link to meet.jit.si. The teacher gets a
moderator bar (mute everyone, lock the room, set a password, remove a participant); a student gets one
button and lands in Jitsi's own pre-join.

- Code: `functions/jitsiRoom.js`, `getTeacherLessonRoom` in `functions/index.js`, and the `jitsiRoom`
  field that `getLessonAccess` now returns for a JITSI lesson.
- Teacher: `web-teacher/src/components/JitsiRoomModal.tsx`, opened by «ابدأ البث» on a Jitsi lesson.
- Student: `web-student/src/portal/JitsiRoom.tsx`, rendered by `LessonRoom`.
- Room name: `NexoraEdu-` plus a hash of the lesson id, so it is stable per lesson and cannot be walked.

## Who can be moderator, and what that costs

The moderator flag is decided on the server, never by the browser:

| Deployment | Configured by | Teacher control | Time limit | Cost |
|---|---|---|---|---|
| meet.jit.si (default) | nothing | The person who **starts** the room becomes moderator, and since Aug 2023 starting a room there requires signing in to Jitsi once (Google, GitHub or Facebook). So the teacher must open the room first. | **95 minutes** per meeting (Jitsi's own announcement, 9 Oct 2026) | free, no account to buy |
| Your own Jitsi, or JaaS | `JITSI_DOMAIN` and the three JWT values below | Guaranteed by a token the platform signs: `moderator: true` for the teacher, `false` for a student. A student who opens the link first is still not a moderator. | none | the server's cost only (a small VPS); JaaS has its own free tier with a user cap |

So: **free with no server at all** means meet.jit.si, with a 95-minute cap and the teacher signing in to Jitsi
once. **No cap and teacher-only control that cannot be taken over** needs the platform's own Jitsi, which is
free software but needs a machine to run it. There is no third option: without a token, Jitsi decides the
moderator by who arrives first.

## Switching on the platform's own Jitsi

Set these on the functions (env or Secret Manager), then deploy:

```
JITSI_DOMAIN=meet.nexoraedu.app
JITSI_APP_ID=vpaas-magic-cookie-...        # JaaS app id, or the app id of your own Jitsi
JITSI_KID=nexora-key                       # key id
JITSI_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n..."   # \n is accepted
```

Without all three, `describeRoom` returns no token and the room behaves like a plain meet.jit.si room. The
signature is RS256 and the payload carries `room`, `aud: jitsi`, `iss: chat`, `sub: <app id>` and
`context.user.moderator`, which is what the Jitsi JWT auth module reads.

## What is not covered

- The room is Jitsi's iframe: the platform's colours, the Arabic UI, the trimmed toolbar and the title are
  set through `configOverwrite` / `interfaceConfigOverwrite`. A fully custom layout would need Jitsi's own
  theming on a self-hosted deployment.
- Attendance is unchanged: it still comes from `lessonHeartbeat` while the class page is open, not from Jitsi.
- Students reach the room only through `getLessonAccess`, which already checks the teacher, the group and a
  paid month before it returns anything.

## Tests

```
cd functions && node --test test/jitsiRoom.test.js
```

## Assistants

An assistant of that teacher whose permissions include managing lessons (`canManageLessons`, or the older
`canManageStudents` / `canSendGroupMessages` fallback that `online_lessons` in `firestore.rules` already uses)
may open the room and gets the same moderator token as the teacher. The teacher always may. A stopped
assistant, an assistant of another teacher, a student and a guardian never do. The decision is made in
`resolveRoomRole` from `staff_access` and the lesson document on the server; the teacher screen only hides or
shows the button, and `getTeacherLessonRoom` checks again on every call.
