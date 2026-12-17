#!/usr/bin/env bash
# Public Contracts Scotland's server sends its own certificate without the intermediate one that links it to a
# trusted root, so Node refuses the connection (UNABLE_TO_VERIFY_LEAF_SIGNATURE). Browsers fetch the missing
# certificate from the address written inside the server's certificate; this does the same and hands it to Node as
# an extra trusted certificate. Verification stays on.
set -euo pipefail
host=api.publiccontractsscotland.gov.uk
dir=${RUNNER_TEMP:-/tmp}
echo | openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null | openssl x509 > "$dir/pcs-leaf.pem"
url=$(openssl x509 -in "$dir/pcs-leaf.pem" -noout -text | grep -o 'CA Issuers - URI:[^ ]*' | head -1 | sed 's/^CA Issuers - URI://')
if [ -z "$url" ]; then echo "No issuer address in the certificate"; exit 0; fi
curl -fsSL "$url" -o "$dir/pcs-issuer.crt"
openssl x509 -inform DER -in "$dir/pcs-issuer.crt" -out "$dir/pcs-issuer.pem" 2>/dev/null || cp "$dir/pcs-issuer.crt" "$dir/pcs-issuer.pem"
openssl x509 -in "$dir/pcs-issuer.pem" -noout -subject
if [ -n "${GITHUB_ENV:-}" ]; then echo "NODE_EXTRA_CA_CERTS=$dir/pcs-issuer.pem" >> "$GITHUB_ENV"; fi
