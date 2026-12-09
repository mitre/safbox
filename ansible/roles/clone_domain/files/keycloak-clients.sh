#!/usr/bin/env bash
# Runs inside the keycloak container, fed on standard input to bash by the
# clone_domain role (tasks/change.yml): Keycloak's own admin CLI, kcadm.sh,
# signed in as temp-admin, the temporary administrator Keycloak made on its
# first start. Its name and password are read from the container's own
# environment (KC_BOOTSTRAP_ADMIN_USERNAME and _PASSWORD), so the password
# is in no file and no podman argument, and in no output. kcadm.sh takes it
# as an argument of its own Java process for the second it signs in: it
# has no other way to read it without a terminal.
#
#   check                      sign in and out: temp-admin still works
#   update <domain> <client>...
#                              point each client of the safbox realm at
#                              <name>.<domain>; a client is
#                              name|callback path|path after sign-out
#
# Only the clients' addresses change. Users keep their emails: Heimdall
# knows a user by email, and a new one would make a second account.
set -euo pipefail

kcadm=/opt/keycloak/bin/kcadm.sh
# kcadm.sh keeps its session token here; /tmp is the container's tmpfs.
config=/tmp/kcadm-safbox-domain.config
trap 'rm -f "$config"' EXIT

sign_in() {
  if ! "$kcadm" config credentials --config "$config" --server http://localhost:8080 --realm master \
    --user "$KC_BOOTSTRAP_ADMIN_USERNAME" --password "$KC_BOOTSTRAP_ADMIN_PASSWORD" >/dev/null 2>&1; then
    echo "temp-admin cannot sign in to Keycloak's master realm" >&2
    exit 3
  fi
}

case "${1:-}" in
  check)
    sign_in
    echo "temp-admin signs in"
    ;;
  update)
    domain=$2
    shift 2
    sign_in
    for client in "$@"; do
      IFS='|' read -r name callback signed_out <<<"$client"
      host="$name.$domain"
      id=$("$kcadm" get clients --config "$config" -r safbox -q "clientId=$name" --fields id --format csv --noquotes)
      if [[ -z "$id" ]]; then
        echo "the safbox realm has no client $name" >&2
        exit 4
      fi
      "$kcadm" update "clients/$id" --config "$config" -r safbox \
        -s "rootUrl=https://$host" \
        -s "redirectUris=[\"https://$host$callback\"]" \
        -s "webOrigins=[\"https://$host\"]" \
        -s "attributes.\"post.logout.redirect.uris\"=https://$host$signed_out"
      echo "client $name now at https://$host"
    done
    ;;
  *)
    echo "usage: keycloak-clients.sh check | update <domain> <name|callback|signed-out>..." >&2
    exit 2
    ;;
esac
