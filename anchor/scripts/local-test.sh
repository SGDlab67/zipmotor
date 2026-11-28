#!/bin/bash
# Builds the program, runs the TS tests against a throwaway local validator, then stops it.
# Usage: npm run test:local [-- vitest args]
set -euo pipefail
cd "$(dirname "$0")/.."
PROGRAM_ID=EhHkkSYS98A8oY1tpFJh3B9g6cG1JbJkD3hLdod7qNxq
URL=http://127.0.0.1:8899
LEDGER=$(mktemp -d "${TMPDIR:-/tmp}/zipmotor-ledger.XXXXXX")

anchor build

# Upgradeable deploy with the CLI wallet as upgrade authority, so ProgramData exists and
# init_config runs through the same access check as on devnet.
solana-test-validator --reset --quiet --ledger "$LEDGER" \
  --upgradeable-program "$PROGRAM_ID" target/deploy/zipmotor.so "$(solana address)" > "$LEDGER/validator.out" 2>&1 &
VALIDATOR=$!
trap 'kill $VALIDATOR 2> /dev/null || true; wait $VALIDATOR 2> /dev/null || true; rm -rf "$LEDGER"' EXIT

for _ in $(seq 1 60); do
  solana -u "$URL" cluster-version > /dev/null 2>&1 && break
  kill -0 $VALIDATOR 2> /dev/null || { cat "$LEDGER/validator.out"; exit 1; }
  sleep 1
done
solana -u "$URL" airdrop 100 > /dev/null

# config.test.ts first and alone: it checks init_config before any config exists.
export ANCHOR_PROVIDER_URL=$URL
npx vitest run --testTimeout=120000 tests/config.test.ts
npx vitest run --testTimeout=120000 --exclude tests/config.test.ts "$@"
