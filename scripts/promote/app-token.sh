#!/usr/bin/env bash
# Prints a GitHub App installation token limited to one repository. Needs openssl, curl and jq only.
# Env: APP_ID, APP_PRIVATE_KEY (PEM), REPO (owner/name), API (default https://api.github.com).
# The token goes to stdout and nowhere else; the key lives in a private temp file for the signature only.

set -euo pipefail
umask 077

: "${APP_ID:?}" "${APP_PRIVATE_KEY:?}" "${REPO:?}"
API="${API:-https://api.github.com}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }

now="$(date +%s)"
header="$(printf '{"alg":"RS256","typ":"JWT"}' | b64url)"
claims="$(printf '{"iat":%d,"exp":%d,"iss":"%s"}' $((now - 60)) $((now + 480)) "$APP_ID" | b64url)"
printf '%s\n' "$APP_PRIVATE_KEY" > "$TMP/key.pem"
sig="$(printf '%s.%s' "$header" "$claims" | openssl dgst -sha256 -sign "$TMP/key.pem" | b64url)"
printf 'Authorization: Bearer %s.%s.%s\n' "$header" "$claims" "$sig" > "$TMP/jwt.hdr"

call() { # METHOD path [body] -> JSON on stdout, fails on any non-2xx
  local out code body=()
  [ -z "${3:-}" ] || body=(-d "$3")
  out="$(curl -sS -m 30 -w '\n%{http_code}' -X "$1" -H "@$TMP/jwt.hdr" -H 'Accept: application/vnd.github+json' \
    ${body[@]+"${body[@]}"} "$API$2" 2>/dev/null)" || return 1
  code="${out##*$'\n'}"
  case "$code" in 2??) printf '%s' "${out%$'\n'*}" ;; *) return 1 ;; esac
}

installation="$(call GET "/repos/$REPO/installation" | jq -er '.id')"
call POST "/app/installations/$installation/access_tokens" "$(jq -nc --arg r "${REPO#*/}" '{repositories: [$r]}')" | jq -er '.token'
