#!/bin/sh
set -e

if [ -z "$1" ] || [ -z "$2" ] || [ -z "$3" ]; then
  echo "Usage: $0 <CF_ACCOUNT_ID> <CF_ACCOUNT_EMAIL> <GLOBAL_API_KEY>" >&2
  exit 1
fi

CF_ACCOUNT_ID=$1
CF_ACCOUNT_EMAIL=$2
GLOBAL_API_KEY=$3

echo "Setting custom domain for wechaty-js-org..."
response=$(curl -s -w "\n%{http_code}" -X POST \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/pages/projects/wechaty-js-org/domains" \
  -H "X-Auth-Email: $CF_ACCOUNT_EMAIL" \
  -H "X-Auth-Key: $GLOBAL_API_KEY" \
  -H "Content-Type: application/json" \
  --data '{"name":"wechaty.js.org"}')

http_code=$(echo "$response" | tail -1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" -lt 200 ] || [ "$http_code" -ge 300 ]; then
  echo "Error: POST custom domain failed with HTTP $http_code" >&2
  echo "$body" >&2
  exit 1
fi
echo "POST succeeded (HTTP $http_code)"
echo "$body"

echo ""
echo "Listing domains for wechaty-js-org..."
response=$(curl -s -w "\n%{http_code}" -X GET \
  "https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/pages/projects/wechaty-js-org/domains" \
  -H "X-Auth-Email: $CF_ACCOUNT_EMAIL" \
  -H "X-Auth-Key: $GLOBAL_API_KEY")

http_code=$(echo "$response" | tail -1)
body=$(echo "$response" | sed '$d')

if [ "$http_code" -lt 200 ] || [ "$http_code" -ge 300 ]; then
  echo "Error: GET domains failed with HTTP $http_code" >&2
  echo "$body" >&2
  exit 1
fi
echo "GET succeeded (HTTP $http_code)"
echo "$body"
