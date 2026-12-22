#!/usr/bin/env bash
# Generates random, single-use secrets for a CI job and exports them via $GITHUB_ENV.
# They are masked in logs and never stored anywhere: CI uses NO repository secrets.
set -euo pipefail
rand() { openssl rand -base64 48 | tr -d '\n'; }
for key in SESSION_SECRET SCORE_SIGNING_SECRET ANON_ID_SALT CRON_SECRET; do
  value="$(rand)"
  echo "::add-mask::${value}"
  echo "${key}=${value}" >> "$GITHUB_ENV"
done
kid_key="$(openssl rand -base64 32 | tr -d '\n')"
echo "::add-mask::${kid_key}"
echo "DATA_ENCRYPTION_KEYS=ci:${kid_key}" >> "$GITHUB_ENV"
