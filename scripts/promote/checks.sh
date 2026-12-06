# Checks of promote.sh on git objects and API JSON; sourced, never run. Needs the `g` wrapper and $SCR from promote.sh.
# A failed check returns 1 and leaves a fixed code in REFUSAL: no text from the staging repo ever reaches a message.

# shellcheck disable=SC2034 # REFUSAL and PREV_MAIN are read by promote.sh
REFUSAL=""
SHA_RE='^[0-9a-f]{40}$'
VERSION_RE='^[0-9]+\.[0-9]+\.[0-9]+$'

deny() { REFUSAL="$1"; return 1; }

# Root tree of a commit without the staging control directory, built from objects only.
payload_tree() { # rev
  local entry tmp="$SCR/ls.tmp"
  g ls-tree -z "$1^{tree}" > "$tmp" || return 1
  while IFS= read -r -d '' entry; do
    [ "${entry#*$'\t'}" = ".release" ] || printf '%s\0' "$entry"
  done < "$tmp" | g mktree -z
}

# version_of TREE -> package.json version ("" when unreadable or not X.Y.Z)
version_of() {
  local v
  v="$(g show "$1:package.json" 2>/dev/null | jq -r '.version // empty' 2>/dev/null)" || v=""
  [[ "$v" =~ $VERSION_RE ]] && printf '%s' "$v"
  return 0
}

version_gt() { # A B: A is a strictly newer X.Y.Z than B
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1)" = "$1" ]
}

# Merged by the owner into main, with both commit ids present.
check_identity() { # mr-json
  local f state target user sha merge
  f="$(jq -r '[.state, .target_branch, .merge_user.id, .sha, .merge_commit_sha] | map(. // "" | tostring) | join("|")' <<<"$1" 2>/dev/null)" \
    || deny mr_fields || return 1
  IFS='|' read -r state target user sha merge <<<"$f"
  [ "$state" = merged ] || deny not_merged || return 1
  [ "$target" = main ] || deny target_branch || return 1
  [[ "$sha" =~ $SHA_RE ]] && [[ "$merge" =~ $SHA_RE ]] && [ -n "$user" ] || deny mr_fields || return 1
  [ "$user" = "$OWNER_GITLAB_ID" ] || deny merge_user || return 1
}

# The merge commit has exactly the parents (previous main, MR head); PREV_MAIN is set on success.
PREV_MAIN=""
check_merge_shape() { # merge-commit head-commit
  local parents
  PREV_MAIN=""
  read -r -a parents <<<"$(g rev-list --parents -n 1 "$1" | cut -s -d' ' -f2-)"
  [ "${#parents[@]}" = 2 ] || deny merge_parents || return 1
  [ "${parents[1]}" = "$2" ] || deny merge_head || return 1
  PREV_MAIN="${parents[0]}"
}

# Exactly one diff version whose head is the MR head and whose base is the previous main.
check_versions() { # versions-json mr-head previous-main
  local n head base
  n="$(jq 'length' <<<"$1")"
  [ "$n" = 1 ] || deny diff_versions || return 1
  head="$(jq -r '.[0].head_commit_sha // empty' <<<"$1")"
  base="$(jq -r '.[0].base_commit_sha // empty' <<<"$1")"
  [[ "$head" =~ $SHA_RE ]] && [[ "$base" =~ $SHA_RE ]] || deny diff_fields || return 1
  [ "$head" = "$2" ] || deny diff_head || return 1
  [ "$base" = "$3" ] || deny diff_base || return 1
}

check_trees() { # merge-commit head-commit
  local a b
  a="$(payload_tree "$1")" && b="$(payload_tree "$2")" && [ -n "$a" ] || deny tree_read || return 1
  [ "$a" = "$b" ] || deny tree_mismatch
}

# The reviewed diff was made against the public main as it is now.
check_base() { # previous-main public-main
  local a
  a="$(payload_tree "$1")" && [ -n "$a" ] || deny tree_read || return 1
  [ "$a" = "$(g rev-parse "$2^{tree}")" ] || deny rebase_needed
}

check_version_bump() { # payload-tree public-main branch-version
  local v pub
  v="$(version_of "$1")"
  [ -n "$v" ] || deny bad_version || return 1
  [ "$v" = "$3" ] || deny branch_version || return 1
  pub="$(version_of "$2")"
  { [ -z "$pub" ] || version_gt "$v" "$pub"; } || deny version_not_newer
}
