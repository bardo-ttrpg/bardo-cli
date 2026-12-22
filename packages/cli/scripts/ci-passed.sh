#!/bin/bash
# Passes when CI's push run on main of the tagged commit succeeded, so ci-ok passed with what a push
# runs: a pull request's run of the same commit leaves out the Windows properties. Waits up to 45
# minutes for the run, fails on any other result. Publish, Standalone and Publish MCP run it before
# they publish or attach anything. Needs GH_TOKEN, GITHUB_REPOSITORY and GITHUB_SHA; a run by hand
# for a tag sets TAG_SHA, the tag's commit, which then takes GITHUB_SHA's place.
set -u
sha="${TAG_SHA:-$GITHUB_SHA}"
for i in $(seq 1 45); do
  r="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=main" --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')"
  case "$r" in
    "completed success") exit 0 ;;
    "completed "*) echo "CI's push run on main of $sha: $r" >&2; exit 1 ;;
  esac
  sleep 60
done
echo "no CI push run on main of $sha finished in 45 minutes" >&2
exit 1
