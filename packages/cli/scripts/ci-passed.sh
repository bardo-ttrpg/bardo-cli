#!/bin/bash
# Passes when ci-ok, the check a merge needs, passed on the tagged commit; waits up to 45 minutes
# for CI on main to finish, fails on any other result. Publish, Standalone and Publish MCP run it
# before they publish or attach anything. Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA; a run
# by hand for a tag sets TAG_SHA, the tag's commit, which then takes GITHUB_SHA's place.
set -u
sha="${TAG_SHA:-$GITHUB_SHA}"
for i in $(seq 1 45); do
  r="$(gh api "repos/$GITHUB_REPOSITORY/commits/$sha/check-runs?check_name=ci-ok&filter=latest" --jq '.check_runs[0] | "\(.status) \(.conclusion)"')"
  case "$r" in
    "completed success") exit 0 ;;
    "completed "*) echo "ci-ok on $sha: $r" >&2; exit 1 ;;
  esac
  sleep 60
done
echo "ci-ok on $sha did not finish in 45 minutes" >&2
exit 1
