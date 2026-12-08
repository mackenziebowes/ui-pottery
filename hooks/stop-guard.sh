#!/usr/bin/env bash
set -euo pipefail

payload="$(cat)"

artifact_dir="$(printf '%s' "$payload" | jq -r '.artifactDirectoryPath // ""')"
term_reason="$(printf '%s' "$payload" | jq -r '.terminationReason // ""')"
fully_idle="$(printf '%s' "$payload" | jq -r 'if .fullyIdle == false then "false" else "true" end')"
cont_active="$(printf '%s' "$payload" | jq -r 'if .continuationActive == true then "true" else "false" end')"

if [ -z "$artifact_dir" ] || [ ! -f "$artifact_dir/ui-pottery-state.json" ]; then
  printf '{}\n'
  exit 0
fi

if [ "$term_reason" != "NO_TOOL_CALL" ] || [ "$cont_active" = "true" ]; then
  printf '{}\n'
  exit 0
fi

workflow="$(jq -r '.workflow // ""' "$artifact_dir/ui-pottery-state.json" 2>/dev/null || echo "")"
stage="$(jq -r '.stage // ""' "$artifact_dir/ui-pottery-state.json" 2>/dev/null || echo "")"
status="$(jq -r '.status // ""' "$artifact_dir/ui-pottery-state.json" 2>/dev/null || echo "")"

if [ -z "$stage" ] || [ "$stage" = "done" ] || [ "$status" = "done" ]; then
  printf '{}\n'
  exit 0
fi

# Allow intentional turn.stop pauses when a schedule timer or subagent is active.
if [ "$fully_idle" = "false" ]; then
  printf '{}\n'
  exit 0
fi

jq -cn --arg workflow "$workflow" --arg stage "$stage" '{
  decision: "continue",
  reason: ("UI Pottery workflow '\''" + $workflow + "'\'' is at stage '\''" + $stage + "'\'' with no active timer or subagent. Execute stage '\''" + $stage + "'\'', schedule the next turn, or mark ui-pottery-state.json as done.")
}'
