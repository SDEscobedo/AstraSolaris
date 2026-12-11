#!/usr/bin/env bash
# Estimate the Netlify credits left for agent runs in the current usage period.
#
# Netlify has no API for the team's credit balance, so this adds up the credits that agent-runner
# sessions report (usage.total_credits_cost) since the period started, and scales them by
# OVERHEAD for usage that sessions do not report (compute, builds, bandwidth). Calibrated on
# 2026-11-12..12-11: sessions reported 9,060 credits while the dashboard showed 9,960 used (1.10).
# RESERVE credits stay for hosting: agent work stops when the estimate falls below it.
#
# Needs NETLIFY_AUTH_TOKEN, ACCOUNT_ID and SITE_ID. Prints one JSON object:
#   {period_start, next_period_start, plan, agent_spent, estimated_used, estimated_remaining,
#    reserve, available, runs}
set -euo pipefail
: "${RESERVE:=1000}" "${OVERHEAD:=1.10}"
api=https://api.netlify.com/api/v1
auth="Authorization: Bearer $NETLIFY_AUTH_TOKEN"

acct=$(curl -fsS -H "$auth" "$api/accounts" | jq --arg id "$ACCOUNT_ID" '.[] | select(.id == $id)')
start=$(jq -r .current_usage_period_start <<<"$acct")
next=$(jq -r .next_usage_period_start <<<"$acct")
plan=$(jq -r '.plan_credits // .capabilities.credits.included // 0' <<<"$acct")
start_s=$(date -d "$start" +%s)

# Runs updated in this period; a run may span periods, so sessions are filtered by their own date.
ids=""
for page in 1 2 3 4 5 6 7 8 9 10; do
  batch=$(curl -fsS -H "$auth" "$api/agent_runners?account_id=$ACCOUNT_ID&site_id=$SITE_ID&per_page=100&page=$page")
  ids="$ids $(jq -r --argjson s "$start_s" '.[] | select((.updated_at | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) >= $s) | .id' <<<"$batch")"
  [ "$(jq length <<<"$batch")" -lt 100 ] && break
done

spent=0; runs=0
for id in $ids; do
  c=$(curl -fsS -H "$auth" "$api/agent_runners/$id/sessions" |
      jq --argjson s "$start_s" '[.[] | select((.created_at | sub("\\.[0-9]+Z$"; "Z") | fromdateiso8601) >= $s) | .usage.total_credits_cost // 0] | add // 0')
  spent=$(jq -n "$spent + $c"); runs=$((runs + 1))
done

jq -n --arg start "$start" --arg next "$next" --argjson plan "$plan" --argjson spent "$spent" \
      --argjson overhead "$OVERHEAD" --argjson reserve "$RESERVE" --argjson runs "$runs" '
  ($spent * $overhead) as $used | ($plan - $used) as $left |
  {period_start: $start, next_period_start: $next, plan: $plan, agent_spent: ($spent | round),
   estimated_used: ($used | round), estimated_remaining: ($left | round), reserve: $reserve,
   available: ([($left - $reserve), 0] | max | round), runs: $runs}'
