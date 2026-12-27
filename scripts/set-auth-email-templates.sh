#!/usr/bin/env bash
# Puts the Nexora Edu Arabic text on the emails that Firebase Authentication sends (confirm the address, new password, address changed).
# Uses the Identity Toolkit Admin API, projects.updateConfig: https://cloud.google.com/identity-platform/docs/reference/rest/v2/projects/updateConfig
#
#   bash scripts/set-auth-email-templates.sh            shows what would be sent, changes nothing
#   bash scripts/set-auth-email-templates.sh --apply    sends it, after saving the current templates next to this file
#
# Needs: gcloud (signed in with an owner account), curl, node. Read README-auth-email-templates.md first.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gen-lang-client-0125290990}"
SUPPORT_EMAIL="${SUPPORT_EMAIL:-SUPPORT_EMAIL}"          # reply-to: SUPPORT_EMAIL=someone@example.com bash scripts/...
SENDER_NAME="Nexora Edu"
CALLBACK_URI="https://nexoraedu.app/auth/action"
API="https://identitytoolkit.googleapis.com/v2/projects/${PROJECT_ID}/config"

here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# $1 = file to write, $2 = "all" or "sender" (only the name and the reply-to address)
build() {
  SENDER_NAME="$SENDER_NAME" SUPPORT_EMAIL="$SUPPORT_EMAIL" CALLBACK_URI="$CALLBACK_URI" PART="$2" node - > "$1" <<'JS'
const { SENDER_NAME, SUPPORT_EMAIL, CALLBACK_URI, PART } = process.env;
const IGNORE = 'لو ما طلبتش ده تجاهل الرسالة.';
const html = (title, text, button) => `<div dir="rtl" lang="ar" style="font-family:Tahoma,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#0f172a;text-align:right;line-height:1.8">
<h2 style="margin:0 0 12px;font-size:20px">${title}</h2>
<p style="margin:0 0 20px">${text}</p>
<p style="margin:0 0 20px;text-align:center"><a href="%LINK%" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 28px;border-radius:12px">${button}</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#475569">الزرار مش شغال؟ انسخ اللينك ده وافتحه في المتصفح:<br><span dir="ltr" style="word-break:break-all">%LINK%</span></p>
<p style="margin:16px 0 0;font-size:13px;color:#475569">${IGNORE}</p>
<p style="margin:8px 0 0;font-size:13px;color:#475569">فريق Nexora Edu</p>
</div>`;
const sender = { senderDisplayName: SENDER_NAME, replyTo: SUPPORT_EMAIL };
const template = (subject, body) => (PART === 'sender' ? sender : { ...sender, subject, body, bodyFormat: 'HTML' });
process.stdout.write(JSON.stringify({
  notification: {
    ...(PART === 'sender' ? {} : { defaultLocale: 'ar' }),
    sendEmail: {
      ...(PART === 'sender' ? {} : { callbackUri: CALLBACK_URI }),
      verifyEmailTemplate: template('فعّل إيميلك على Nexora Edu', html('خطوة واحدة وحسابك يبقى جاهز', 'أهلًا %DISPLAY_NAME%، دوس على الزرار عشان نتأكد إن %EMAIL% إيميلك.', 'فعّل الإيميل')),
      resetPasswordTemplate: template('تغيير كلمة المرور على Nexora Edu', html('اختار كلمة مرور جديدة', 'وصلنا طلب تغيير كلمة المرور لحساب %EMAIL%. دوس على الزرار واختار كلمة مرور جديدة.', 'غيّر كلمة المرور')),
      changeEmailTemplate: template('إيميل حسابك على Nexora Edu اتغيّر', html('إيميل حسابك اتغيّر', 'إيميل الدخول اتغيّر من %EMAIL% إلى %NEW_EMAIL%. لو مش إنت اللي غيّرته، دوس على الزرار ورجّع إيميلك القديم.', 'رجّع إيميلي القديم')),
    },
  },
}, null, 2));
JS
}

mask() { # the fields named in the file, so nothing else of the project can change
  node -e '
    const n = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).notification;
    const out = n.defaultLocale ? ["notification.defaultLocale"] : [];
    for (const [k, v] of Object.entries(n.sendEmail)) out.push(...(typeof v === "object" ? Object.keys(v).map((f) => `notification.sendEmail.${k}.${f}`) : [`notification.sendEmail.${k}`]));
    process.stdout.write(out.join(","));
  ' "$1"
}

send() { # prints the HTTP status, keeps the answer in $work/answer.json. The token goes through a file, not the command line.
  curl -sS -o "$work/answer.json" -w '%{http_code}' -X PATCH "${API}?updateMask=$(mask "$1")" \
    -H "@$work/headers" -H 'Content-Type: application/json' --data-binary "@$1"
}

build "$work/all.json" all
if [ "${1:-}" != "--apply" ]; then
  echo "Project: $PROJECT_ID"
  echo "Fields:  $(mask "$work/all.json" | tr ',' '\n' | sed 's/^/  /')"
  cat "$work/all.json"
  echo
  echo "Nothing was changed. Add --apply to send it."
  exit 0
fi
if [ "$SUPPORT_EMAIL" = "SUPPORT_EMAIL" ]; then
  echo "Write the reply-to address first: SUPPORT_EMAIL=you@example.com bash scripts/set-auth-email-templates.sh --apply" >&2
  exit 1
fi

umask 077
printf 'Authorization: Bearer %s\nX-Goog-User-Project: %s\n' "$(gcloud auth print-access-token)" "$PROJECT_ID" > "$work/headers"

# Only the templates are saved: the whole configuration holds secrets.
curl -sS --fail-with-body -o "$work/now.json" "$API" -H "@$work/headers"
backup="$here/auth-email-templates-backup-$(date +%Y%m%d-%H%M%S).json"
node -e '
  const n = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).notification || {};
  const { smtp, ...sendEmail } = n.sendEmail || {};
  process.stdout.write(JSON.stringify({ notification: { defaultLocale: n.defaultLocale, sendEmail } }, null, 2));
' "$work/now.json" > "$backup"
echo "Current templates saved in $backup"

status="$(send "$work/all.json")"
if [ "$status" = "200" ]; then
  echo "Done: name, reply-to, link page, subject and text."
  exit 0
fi
if grep -q 'EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED' "$work/answer.json"; then
  echo "Google does not let this project change the text, the subject or the link page of the emails."
  build "$work/sender.json" sender
  status="$(send "$work/sender.json")"
  if [ "$status" = "200" ]; then
    echo "The sender name and the reply-to address were changed. The emails keep Firebase's own Arabic text and page."
    echo "See 'If Google refuses' in README-auth-email-templates.md."
    exit 2
  fi
fi
echo "Refused (HTTP $status):" >&2
cat "$work/answer.json" >&2
exit 1
