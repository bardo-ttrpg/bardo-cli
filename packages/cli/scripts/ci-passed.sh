#!/bin/bash
# Passes when ci-ok, the check a merge needs, passed on the tagged commit; waits up to 45 minutes
# for CI on main to finish, fails on any other result. Publish, Standalone and Publish MCP run it
# before they publish or attach anything. Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA.
set -u
for i in $(seq 1 45); do
  r="$(gh api "repos/$GITHUB_REPOSITORY/commits/$GITHUB_SHA/check-runs?check_name=ci-ok&filter=latest" --jq '.check_runs[0] | "\(.status) \(.conclusion)"')"
  case "$r" in
    "completed success") exit 0 ;;
    "completed "*) echo "ci-ok on $GITHUB_SHA: $r" >&2; exit 1 ;;
  esac
  sleep 60
done
echo "ci-ok on $GITHUB_SHA did not finish in 45 minutes" >&2
exit 1
