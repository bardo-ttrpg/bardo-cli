#!/bin/bash
# For each PR in turn: wait for its CI run, re-run jobs GitHub cancelled for lack of macOS runners (max 3 tries).
cd "$(dirname "$0")/../.." || exit 1
for pr in "$@"; do
  for try in 1 2 3 4; do
    sha=$(gh pr view $pr --json headRefOid,state -q 'select(.state=="OPEN")|.headRefOid')
    [ -z "$sha" ] && { echo "PR $pr: no longer open"; break; }
    run=""
    for w in $(seq 30); do
      run=$(gh run list --commit $sha --workflow CI --json databaseId -q '.[0].databaseId')
      [ -n "$run" ] && break
      sleep 10
    done
    [ -z "$run" ] && { echo "PR $pr: no CI run found for $sha"; break; }
    gh run watch $run >/dev/null 2>&1
    c=$(gh run view $run --json conclusion -q .conclusion)
    [ "$c" = success ] && { echo "PR $pr: CI success (run $run)"; break; }
    bad=$(gh run view $run --json jobs -q '[.jobs[]|select(.conclusion!="success" and .conclusion!="skipped" and .conclusion!="cancelled" and .name!="ci-ok")]|length')
    if [ "$bad" != 0 ]; then echo "PR $pr: real failure in run $run:"; gh run view $run --json jobs -q '.jobs[]|select(.conclusion=="failure")|"  \(.name)"'; break; fi
    [ $try = 4 ] && { echo "PR $pr: still cancelled after 3 re-runs (run $run)"; break; }
    echo "PR $pr: run $run had only cancelled jobs, re-running (try $try)"
    gh run rerun $run --failed >/dev/null 2>&1
    sleep 20
  done
done
