#!/usr/bin/env bash
# Promotes a reviewed release payload from the private staging repo to this repo's main through a PR, then finishes publication.
# Staging objects are read with git plumbing only (no checkout, hooks or filters); output carries state words and hashes, never staging content.
# Usage: promote.sh run | selfcheck. Exit: 0 handled (state word in $GITHUB_OUTPUT), 1 transient failure, 2 bad config or usage.
# Env: PUBLIC_REPO STAGING_PROJECT_ID OWNER_GITLAB_ID GITLAB_READ_TOKEN RELEASE_APP_ID RELEASE_APP_PRIVATE_KEY [GITHUB_TOKEN]

set -euo pipefail
umask 077
# Nothing but this script decides git's behaviour: no inherited repo, user or system config.
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES GIT_COMMON_DIR GIT_CONFIG GIT_CONFIG_PARAMETERS GIT_CONFIG_COUNT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null GIT_NO_REPLACE_OBJECTS=1 GIT_TERMINAL_PROMPT=0
# The staging remote URL comes from an API answer: only https may be used unless the caller (a test) widens it.
export GIT_ALLOW_PROTOCOL="${GIT_ALLOW_PROTOCOL:-https}"

HERE="$(cd "$(dirname "$0")" && pwd)"
MODE="${1:-}"
case "$MODE" in run | selfcheck) ;; *) echo "usage: promote.sh run | selfcheck" >&2; exit 2 ;; esac

SCR="$(mktemp -d)"
GD="$SCR/w.git"
STATE_VER="-"
WORD="idle"
EMITTED=0
[ "$MODE" = run ] || EMITTED=1

# The state is "<version|-> <word>" with a fixed vocabulary; the report job shows it as its name.
emit() { # word
  local line="$STATE_VER $1"
  [[ "$line" =~ ^(-|[0-9]+\.[0-9]+\.[0-9]+)\ [A-Za-z0-9_:.-]+$ ]] || line="- error"
  EMITTED=1
  echo "promote: state=$line"
  [ -z "${GITHUB_OUTPUT:-}" ] || echo "state=$line" >> "$GITHUB_OUTPUT"
}
cleanup() {
  local rc=$?
  [ "$EMITTED" = 1 ] || emit error
  rm -rf "$SCR"
  exit "$rc"
}
trap cleanup EXIT
transient() { echo "promote: transient failure: $1"; emit error; exit 1; }
refuse() { emit "refused:$1"; exit 0; }
must() { # check args...: a failed check ends the run with its fixed code
  "$@" && return 0
  if [ "$REFUSAL" = rebase_needed ]; then emit rebase_needed; else emit "refused:$REFUSAL"; fi
  exit 0
}

for v in PUBLIC_REPO STAGING_PROJECT_ID OWNER_GITLAB_ID GITLAB_READ_TOKEN RELEASE_APP_ID RELEASE_APP_PRIVATE_KEY; do
  [ -n "${!v:-}" ] || { echo "promote: missing config $v"; exit 2; }
done
[[ "$OWNER_GITLAB_ID" =~ ^[1-9][0-9]*$ ]] || { echo "promote: OWNER_GITLAB_ID is not a user id"; exit 2; }
GITLAB_API="${GITLAB_API:-https://gitlab.com/api/v4}"
GITHUB_API_BASE="${GITHUB_API_BASE:-${GITHUB_API_URL:-https://api.github.com}}"
PUBLIC_GIT_URL="${PUBLIC_GIT_URL:-https://github.com/$PUBLIC_REPO.git}"
NPM_URL="${NPM_URL:-https://registry.npmjs.org}"
REGISTRY_URL="${REGISTRY_URL:-https://registry.modelcontextprotocol.io/v0/servers}"

# An empty template keeps sample hooks out of the scratch repo.
git -c core.hooksPath=/dev/null init -q --bare --template= "$GD"
g() { git -c core.hooksPath=/dev/null -c core.fsmonitor=false --git-dir="$GD" "$@"; }
# Tokens reach git only through this askpass file, never argv or a URL.
printf '#!/bin/sh\ncase "$1" in Username*) echo "$ASKPASS_USER" ;; *) cat "$ASKPASS_FILE" ;; esac\n' > "$SCR/askpass.sh"
chmod 700 "$SCR/askpass.sh"
g_auth() { # user token-file git-args...
  local user="$1" file="$2"
  shift 2
  GIT_ASKPASS="$SCR/askpass.sh" ASKPASS_USER="$user" ASKPASS_FILE="$file" g "$@"
}

# shellcheck source=checks.sh
. "$HERE/checks.sh"

# ---------- staging (GitLab) ----------
printf '%s' "$GITLAB_READ_TOKEN" > "$SCR/gl.token"
printf 'PRIVATE-TOKEN: %s\n' "$GITLAB_READ_TOKEN" > "$SCR/gl.hdr"
GL_BODY="" GL_LIST=""
gl() { # path below the project -> GL_BODY (JSON)
  local out code
  out="$(curl -sS -m 30 -w '\n%{http_code}' -H "@$SCR/gl.hdr" "$GITLAB_API/projects/$STAGING_PROJECT_ID$1" 2>/dev/null)" || transient gitlab_unreachable
  code="${out##*$'\n'}"
  GL_BODY="${out%$'\n'*}"
  [ "$code" = 200 ] || transient "gitlab_http_$code"
  jq -e . > /dev/null 2>&1 <<<"$GL_BODY" || transient gitlab_json
}
gl_list() { # path-with-query -> GL_LIST: every page as one array; an empty page ends it
  local page=1 acc='[]' sep='?'
  case "$1" in *\?*) sep='&' ;; esac
  while [ "$page" -le 30 ]; do
    gl "$1${sep}page=$page"
    jq -e 'type == "array"' > /dev/null <<<"$GL_BODY" || transient gitlab_shape
    [ "$(jq 'length' <<<"$GL_BODY")" -gt 0 ] || break
    acc="$(jq -c --argjson a "$acc" '$a + .' <<<"$GL_BODY")"
    page=$((page + 1))
  done
  [ "$page" -le 30 ] || transient gitlab_pages
  GL_LIST="$acc"
}
STG_URL=""
staging_url() { # -> STG_URL
  gl ""
  jq -e --arg id "$STAGING_PROJECT_ID" '(.id | tostring) == $id' > /dev/null <<<"$GL_BODY" || transient gitlab_project
  STG_URL="$(jq -r '.http_url_to_repo // empty' <<<"$GL_BODY")"
  [ -n "$STG_URL" ] && [ "${STG_URL#-}" = "$STG_URL" ] || transient gitlab_project
}
fetch_staging() {
  staging_url
  g_auth oauth2 "$SCR/gl.token" fetch -q --no-tags "$STG_URL" '+refs/heads/main:refs/stg/main' > /dev/null 2>&1 || transient staging_fetch
}

# ---------- public repo (GitHub) ----------
GH_CODE="" GH_BODY=""
use_gh_token() { printf 'Authorization: Bearer %s\n' "$1" > "$SCR/gh.hdr"; }
printf 'X-Promote: read\n' > "$SCR/gh.hdr"
[ -z "${GITHUB_TOKEN:-}" ] || use_gh_token "$GITHUB_TOKEN"
gh_api() { # METHOD path [json-body] -> GH_CODE, GH_BODY; only a transport failure aborts
  local out args=()
  [ -z "${3:-}" ] || args=(-d "$3")
  out="$(curl -sS -m 30 -w '\n%{http_code}' -X "$1" -H "@$SCR/gh.hdr" -H 'Accept: application/vnd.github+json' \
    ${args[@]+"${args[@]}"} "$GITHUB_API_BASE$2" 2>/dev/null)" || transient github_unreachable
  GH_CODE="${out##*$'\n'}"
  GH_BODY="${out%$'\n'*}"
}
# Writes need the App token; it is minted only when a run is about to write.
mint_token() {
  local tok
  [ ! -s "$SCR/gh.token" ] || return 0
  tok="$(APP_ID="$RELEASE_APP_ID" APP_PRIVATE_KEY="$RELEASE_APP_PRIVATE_KEY" REPO="$PUBLIC_REPO" API="$GITHUB_API_BASE" \
    bash "$HERE/app-token.sh" 2> /dev/null)" || transient app_token
  [ -n "$tok" ] || transient app_token
  echo "::add-mask::$tok"
  printf '%s' "$tok" > "$SCR/gh.token"
  use_gh_token "$tok"
}
fetch_public() {
  g fetch -q --no-tags "$PUBLIC_GIT_URL" '+refs/heads/main:refs/pub/main' > /dev/null 2>&1 || transient public_fetch
  PUB_MAIN="$(g rev-parse --verify -q 'refs/pub/main^{commit}')" || transient public_fetch
}

# A commit on public main whose Release-Payload trailer is this payload means the PR already merged.
PROMOTED_SHA=""
find_promoted() { # payload-tree
  local sha vals n
  PROMOTED_SHA=""
  while IFS= read -r sha; do
    [ -n "$sha" ] || continue
    vals="$(g show -s --format=%B "$sha" | grep -oE 'Release-Payload:[[:space:]]*[0-9a-f]{40}' | sed -E 's/^Release-Payload:[[:space:]]*//' | sort -u || true)"
    n="$(printf '%s\n' "$vals" | grep -c . || true)"
    [ "$n" = 1 ] || refuse trailer_conflict
    [ "$(g rev-parse "$sha^{tree}")" = "$1" ] || refuse public_tree_differs
    PROMOTED_SHA="$sha"
    break
  done < <(g log refs/pub/main -F --grep="Release-Payload: $1" --format=%H)
}

HTTP_CODE=""
http_status() { # url -> HTTP_CODE; a transport failure is not a "missing"
  HTTP_CODE="$(curl -sS -m 30 -o /dev/null -w '%{http_code}' "$1" 2> /dev/null)" || transient npm_unreachable
}

# After the public PR merged: dispatch the publish workflow for whatever is still missing (tag, release, npm, registry).
finalize() { # version payload-tree
  local name mcp tag rel npm reg_versions rv reg=missing busy st
  name="$(g show "$2:package.json" | jq -r '.name // empty')"
  mcp="$(g show "$2:package.json" | jq -r '.mcpName // empty')"
  [[ "$name" =~ ^(@[a-z0-9._-]+/)?[a-z0-9._-]+$ ]] && [[ "$mcp" =~ ^[A-Za-z0-9._/-]+$ ]] || refuse bad_package
  gh_api GET "/repos/$PUBLIC_REPO/git/ref/tags/v$1"
  case "$GH_CODE" in 200) tag=ok ;; 404) tag=missing ;; *) transient github_tag ;; esac
  gh_api GET "/repos/$PUBLIC_REPO/releases/tags/v$1"
  case "$GH_CODE" in 200) rel=ok ;; 404) rel=missing ;; *) transient github_release ;; esac
  http_status "$NPM_URL/${name//\//%2F}/$1"
  case "$HTTP_CODE" in 200) npm=ok ;; 404) npm=missing ;; *) transient npm_status ;; esac
  rv="$(curl -sS -m 30 "$REGISTRY_URL?search=$(jq -rn --arg s "$mcp" '$s | @uri')&limit=100" 2> /dev/null)" || transient registry_unreachable
  reg_versions="$(jq -r --arg n "$mcp" '[.servers[]? | (.server // .) | select(.name == $n) | .version] | .[]' <<<"$rv" 2> /dev/null)" || transient registry_json
  while IFS= read -r v; do
    [[ "$v" =~ $VERSION_RE ]] || continue
    if [ "$v" = "$1" ] || version_gt "$v" "$1"; then reg=ok; fi
  done <<<"$reg_versions"
  echo "promote: published parts: tag=$tag release=$rel npm=$npm registry=$reg"
  if [ "$tag$rel$npm$reg" = okokokok ]; then WORD=published; return 0; fi
  WORD=promoted
  mint_token
  busy=0
  for st in queued in_progress; do
    gh_api GET "/repos/$PUBLIC_REPO/actions/workflows/publish.yml/runs?status=$st&per_page=1"
    [ "$GH_CODE" = 200 ] || transient github_runs
    [ "$(jq -r '.total_count // 0' <<<"$GH_BODY")" = 0 ] || busy=1
  done
  if [ "$busy" = 1 ]; then echo "promote: publish run in progress, not dispatching"; return 0; fi
  gh_api POST "/repos/$PUBLIC_REPO/actions/workflows/publish.yml/dispatches" "$(jq -nc --arg v "$1" '{ref: "main", inputs: {version: $v}}')"
  [ "$GH_CODE" = 204 ] || transient github_dispatch
  echo "promote: dispatched publish for $1"
}

# ---------- promotion of a new release ----------
build_commit() { # version payload-tree
  GIT_AUTHOR_NAME="github-actions[bot]" GIT_AUTHOR_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    GIT_COMMITTER_NAME="github-actions[bot]" GIT_COMMITTER_EMAIL="41898282+github-actions[bot]@users.noreply.github.com" \
    g commit-tree "$2" -p "$PUB_MAIN" -m "Release $1" -m "Release-Payload: $2"
}

enable_auto_merge() { # node-id pr-number commit title body
  local q msg
  mint_token
  q='mutation($id: ID!, $h: String!, $b: String!, $o: GitObjectID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: SQUASH, commitHeadline: $h, commitBody: $b, expectedHeadOid: $o}) { clientMutationId } }'
  gh_api POST /graphql "$(jq -nc --arg q "$q" --arg id "$1" --arg h "$4" --arg b "$5" --arg o "$3" '{query: $q, variables: {id: $id, h: $h, b: $b, o: $o}}')"
  [ "$GH_CODE" = 200 ] || transient graphql
  msg="$(jq -r '[.errors[]?.message] | join(" ")' <<<"$GH_BODY")"
  if [ -z "$msg" ] || grep -qi 'already' <<<"$msg"; then return 0; fi
  # Nothing left to wait for (no required checks pending): merge right away, with the same squash message.
  grep -qi 'clean status' <<<"$msg" || transient auto_merge
  gh_api PUT "/repos/$PUBLIC_REPO/pulls/$2/merge" "$(jq -nc --arg o "$3" --arg h "$4" --arg b "$5" '{merge_method: "squash", sha: $o, commit_title: $h, commit_message: $b}')"
  [ "$GH_CODE" = 200 ] || transient merge_now
}

publish_pr() { # version payload-tree
  local branch="release/$1" remote commit names prs bad merged open title body number node
  remote="$(g ls-remote "$PUBLIC_GIT_URL" "refs/heads/$branch" 2> /dev/null)" || transient public_ls
  if [ -n "$remote" ]; then
    # A branch from an interrupted run is reused only when it is exactly what would be pushed now.
    g fetch -q --no-tags "$PUBLIC_GIT_URL" "+refs/heads/$branch:refs/pub/release" > /dev/null 2>&1 || transient public_fetch
    commit="$(g rev-parse refs/pub/release)"
    [ "$(g rev-parse "$commit^{tree}")" = "$2" ] || refuse branch_differs
    [ "$(g rev-list --parents -n 1 "$commit" | cut -s -d' ' -f2-)" = "$PUB_MAIN" ] || refuse branch_differs
    echo "promote: branch $branch exists with the same tree, not pushing again"
  else
    commit="$(build_commit "$1" "$2")" || transient commit_build
    names="$(g ls-tree --name-only "$commit")"
    { [ "$(g rev-list --parents -n 1 "$commit")" = "$commit $PUB_MAIN" ] && [ "$(g rev-parse "$commit^{tree}")" = "$2" ] \
      && ! grep -qx '.release' <<<"$names"; } || transient commit_check
    mint_token
    g_auth x-access-token "$SCR/gh.token" push -q "$PUBLIC_GIT_URL" "$commit:refs/heads/$branch" > /dev/null 2>&1 || transient push_failed
    echo "promote: pushed $branch"
  fi

  title="Release $1 | Release-Payload: $2"
  body="Promotes the reviewed release payload.

Release-Payload: $2"
  gh_api GET "/repos/$PUBLIC_REPO/pulls?state=all&head=${PUBLIC_REPO%%/*}:$branch&per_page=100"
  [ "$GH_CODE" = 200 ] || transient pulls_list
  prs="$GH_BODY"
  bad="$(jq --arg c "$commit" '[.[] | select(.head.sha != $c)] | length' <<<"$prs")"
  [ "$bad" = 0 ] || refuse pr_differs
  merged="$(jq '[.[] | select(.merged_at != null)] | length' <<<"$prs")"
  [ "$merged" = 0 ] || refuse pr_merged
  open="$(jq -c '[.[] | select(.state == "open")] | first // empty' <<<"$prs")"
  if [ -z "$open" ]; then
    mint_token
    gh_api POST "/repos/$PUBLIC_REPO/pulls" "$(jq -nc --arg t "$title" --arg h "$branch" --arg b "$body" '{title: $t, head: $h, base: "main", body: $b}')"
    [ "$GH_CODE" = 201 ] || transient pr_create
    open="$GH_BODY"
    echo "promote: opened the PR for $branch"
  else
    # A reused PR must target main, or auto-merge would land the payload elsewhere.
    [ "$(jq -r '.base.ref // empty' <<<"$open")" = main ] || refuse pr_base
  fi
  number="$(jq -r '.number' <<<"$open")"
  node="$(jq -r '.node_id' <<<"$open")"
  if [ "$(jq -r '.auto_merge // empty' <<<"$open")" = "" ]; then enable_auto_merge "$node" "$number" "$commit" "$title" "$body"; fi
  # An open PR is not a promotion: only a Release-Payload commit on public main is (find_promoted).
  WORD=waiting_merge
}

promote_new() { # version payload-tree mr-iid merge-commit head-commit
  must check_merge_shape "$4" "$5"
  gl_list "/merge_requests/$3/versions?per_page=100"
  [ "$(jq 'length' <<<"$GL_LIST")" -gt 0 ] || transient diff_not_ready
  must check_versions "$GL_LIST" "$5" "$PREV_MAIN"
  must check_trees "$4" "$5"
  must check_base "$PREV_MAIN" "$PUB_MAIN"
  must check_version_bump "$2" "$PUB_MAIN" "$1"
  publish_pr "$1" "$2"
}

# The newest merged release/* or restore/* MR decides; a restore MR only has to leave staging equal to public main.
handle_merged() { # mr-list-item
  local iid src mr merge head ver payload
  iid="$(jq -r '.iid // empty' <<<"$1")"
  src="$(jq -r '.source_branch // empty' <<<"$1")"
  [[ "$iid" =~ ^[0-9]+$ ]] || transient mr_iid
  case "$src" in
    release/*)
      ver="${src#release/}"
      [[ "$ver" =~ $VERSION_RE ]] || refuse bad_branch
      STATE_VER="$ver"
      ;;
  esac
  gl "/merge_requests/$iid"
  mr="$GL_BODY"
  echo "promote: newest merged MR is !$iid (${src%%/*})"
  must check_identity "$mr"
  merge="$(jq -r '.merge_commit_sha' <<<"$mr")"
  head="$(jq -r '.sha' <<<"$mr")"
  fetch_staging
  g merge-base --is-ancestor "$merge" refs/stg/main > /dev/null 2>&1 || refuse merge_not_in_main
  g cat-file -e "$head^{commit}" > /dev/null 2>&1 || refuse head_missing
  payload="$(payload_tree "$merge")" || transient payload_tree
  if [ "${src%%/*}" = restore ]; then
    [ "$payload" = "$(g rev-parse "$PUB_MAIN^{tree}")" ] || refuse restore_mismatch
    return 0
  fi
  [ "$(version_of "$payload")" = "$ver" ] || refuse branch_version
  find_promoted "$payload"
  if [ -n "$PROMOTED_SHA" ]; then
    echo "promote: payload is already on public main"
    finalize "$ver" "$payload"
    return 0
  fi
  promote_new "$ver" "$payload" "$iid" "$merge" "$head"
}

cmd_run() {
  local merged open latest branch
  fetch_public
  gl_list "/merge_requests?state=merged&target_branch=main&per_page=100"
  merged="$GL_LIST"
  gl_list "/merge_requests?state=opened&target_branch=main&per_page=100"
  open="$GL_LIST"
  latest="$(jq -c '[.[] | select((.source_branch // "") | test("^(release|restore)/"))] | sort_by(.merged_at // "") | last // empty' <<<"$merged")"
  [ -z "$latest" ] || handle_merged "$latest"
  case "$WORD" in
    idle | published)
      branch="$(jq -r '[.[] | (.source_branch // "") | select(test("^release/[0-9]+\\.[0-9]+\\.[0-9]+$"))] | sort | last // empty' <<<"$open")"
      if [ -n "$branch" ]; then STATE_VER="${branch#release/}"; WORD=waiting_merge; fi
      ;;
  esac
  emit "$WORD"
}

# First-dispatch check: the secrets and permissions work, nothing is read from a release and nothing is written.
cmd_selfcheck() {
  staging_url
  g_auth oauth2 "$SCR/gl.token" ls-remote "$STG_URL" refs/heads/main > /dev/null 2>&1 || transient selfcheck_staging_git
  mint_token
  gh_api GET "/repos/$PUBLIC_REPO"
  [ "$GH_CODE" = 200 ] || transient selfcheck_public_repo
  echo "promote: selfcheck ok (staging api and git, app token)"
}

case "$MODE" in
  run) cmd_run ;;
  selfcheck) cmd_selfcheck ;;
esac
