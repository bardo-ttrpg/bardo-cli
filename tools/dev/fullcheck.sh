#!/bin/bash
# Runs `pnpm check` in the current directory in one of two machine-wide slots
# (at most two full runs at once).
# Exit code is pnpm check's.
d=~/.cache/bardo-session
mkdir -p "$d"
while :; do
  for s in check.lock check2.lock; do
    exec 9>"$d/$s"
    if flock -n 9; then
      pnpm check --maxWorkers=3
      exit $?
    fi
    exec 9>&-
  done
  sleep 20
done
