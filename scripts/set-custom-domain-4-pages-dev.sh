#!/bin/sh
#
# Usage:
#   export CF_ACCOUNT_ID="your-account-id"
#   export CF_ACCOUNT_EMAIL="your-email"
#   export CF_API_KEY="your-global-api-key"
#   ./scripts/set-custom-domain-4-pages-dev.sh
#
# Reads credentials from environment variables instead of CLI arguments
# to avoid exposing secrets in process listings (ps).

set -eu

: "${CF_ACCOUNT_ID:?Error: CF_ACCOUNT_ID environment variable is not set}"
: "${CF_ACCOUNT_EMAIL:?Error: CF_ACCOUNT_EMAIL environment variable is not set}"
: "${CF_API_KEY:?Error: CF_API_KEY environment variable is not set}"

curl -X POST \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/pages/projects/wechaty-js-org/domains" \
  -H "X-Auth-Email: $CF_ACCOUNT_EMAIL" \
  -H "X-Auth-Key: $CF_API_KEY" \
  -H "Content-Type: application/json" \
  --data '{"name":"wechaty.js.org"}'

curl -X GET \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/pages/projects/wechaty-js-org/domains" \
  -H "X-Auth-Email: $CF_ACCOUNT_EMAIL" \
  -H "X-Auth-Key: $CF_API_KEY"
