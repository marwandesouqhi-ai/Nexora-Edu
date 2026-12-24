#!/usr/bin/env bash
# Looks for secrets in what git is about to keep (the index): used by the pre-commit hook and by GitHub Actions.
# Prints file and line only, never the value.
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

CODE=(web-teacher web-student web-admin functions tools firestore.rules storage.rules firebase.json .github ':!*package-lock.json' ':!tools/scan-secrets.sh')
failed=0

report() { # title, matches as file:line:text
  [ -z "$2" ] && return
  echo "::error::$1"
  echo "$2" | cut -d: -f1,2 | sort -u
  failed=1
}

report 'Private key or service account' "$(git grep --cached -nIE 'BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----[^.]|"type"[[:space:]]*:[[:space:]]*"service_account"|SERVICE_ROLE_KEY|"private_key_id"' -- "${CODE[@]}")"
report 'Access token (GitHub, Meta, Telegram, Slack, Stripe, OpenAI)' "$(git grep --cached -nIE 'gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40}|EAA[A-Za-z0-9]{80}|(^|[^0-9])[0-9]{8,10}:AA[A-Za-z0-9_-]{33}|xox[abpr]-[A-Za-z0-9-]{20}|sk_live_[A-Za-z0-9]{16}|sk-[A-Za-z0-9_-]{40}' -- "${CODE[@]}")"
report 'Google API key in server code (use Secret Manager)' "$(git grep --cached -nIE 'AIza[0-9A-Za-z_-]{35}' -- functions tools ':!functions/package-lock.json')"
report 'Secret value written in server code (use defineSecret)' "$(git grep --cached -nIE '(API_KEY|ACCESS_TOKEN|APP_SECRET|HMAC_SECRET|SECRET_KEY|PASSWORD|BOT_TOKEN)[A-Z_]*[[:space:]]*[:=][[:space:]]*["'"'"'][A-Za-z0-9+/_-]{20,}["'"'"']' -- functions ':!functions/test' ':!functions/package-lock.json')"
report 'OWNER_EMAIL identifier' "$(git grep --cached -niIE 'OWNER_EMAIL' -- web-teacher/src web-student/src web-admin/src firestore.rules)"
report 'Personal Gmail address' "$(git grep --cached -niIE '[a-z0-9._%+-]+@gmail\.com' -- web-teacher/src web-student/src web-admin/src functions firestore.rules ':!functions/test' ':!functions/package-lock.json' | grep -vi 'nexoraedu\.support@gmail\.com')"
report 'File that must never be committed' "$(git ls-files --cached | grep -E '(^|/)(\.env(\.[^/]*)?|\.secret\.local|service-?account[^/]*\.json|[^/]*-firebase-adminsdk-[^/]*\.json|[^/]*\.(pem|jks|keystore))$' | grep -vE '\.env(\.[^/]*)?\.example$|\.env\.emulators$')"

[ "$failed" = 0 ] && echo 'Secret scan passed.'
exit "$failed"
