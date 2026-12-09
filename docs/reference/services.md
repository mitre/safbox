# Services on the box

The `template_services` role runs Heimdall, Vulcan and Keycloak, each
with its own PostgreSQL, as podman pods of Quadlet units, and one nginx
container that terminates TLS for all of them. Images are pinned by
digest in `ansible/group_vars/all/main.yml` and pulled at build, and
Keycloak's image is built then, so a clone starts offline. How each
unit maps to the applications' upstream compose files is in
[Design notes](design-notes.md#upstream-compose-files).

| Service | Pod publishes (loopback only) | Browser URL |
|---|---|---|
| Heimdall | `127.0.0.1:3000` | `https://heimdall.safbox.internal/` |
| Vulcan | `127.0.0.1:3001` | `https://vulcan.safbox.internal/` |
| Keycloak | `127.0.0.1:3002` | `https://keycloak.safbox.internal/realms/safbox/account/` |
| Start page | (served by nginx) | `https://safbox.internal/` |

The proxy serves each application on port 443 by name. Any other name,
and the box's bare address, get the start page: this documentation,
built with the template. Its welcome page shows each service up or down,
rewritten after a service starts and every minute
(`safbox-site-status.service` and its timer), so a service that stops
shows as down within a minute. A service counts as up once its
container's healthcheck passes. Port 80, and plain `http://` sent to
port 443, redirect to `https://` with the same name and path. The
firewall opens `http` and `https` and no other port. Each pod has its
own podman network, so no database is reachable from another pod or from
the network.

## Names

The box's domain is chosen when it is deployed, and is `safbox.internal`
when none is given (`.internal` is reserved for private networks and never
resolves on the internet): see
[Putting the box on your own domain](../guides/deploy-a-clone.md#putting-the-box-on-your-own-domain).
`sudo cat /etc/safbox/domain` shows it. First boot writes every file that
names it (the `clone_domain` role). On the box, `/etc/hosts` maps the domain and each application's
name to 127.0.0.1, so the box's own browser opens them. Cloud-init
rewrites `/etc/hosts` at boot where its `manage_etc_hosts` is on (Proxmox
turns it on), so the same entries go in its template,
`/etc/cloud/templates/hosts.redhat.tmpl`. The certificate names them too,
and each application's own URL setting is set to its name. An
application switched off loses its server, its name and its link.

From another machine, see
[Reaching the box from another machine](../guides/reach-the-box.md).

## Firefox

On a desktop build, `/etc/firefox/policies/policies.json` makes the start
page Firefox's home page and turns Mozilla telemetry off, as the Firefox
STIG asks (FFOX-00-000014).

## What first boot makes

The units are installed and enabled at build but start only once their
secrets exist. [First boot](appliance.md#first-boot) is the only place
they are made:

- The `clone_domain` role (tag `domain`) writes every file that names
  the box's domain, for the domain chosen at deployment: the served names
  (`/etc/safbox/proxy-names`), the hosts entries, nginx's configuration,
  the start page's links, each application's addresses
  (`/etc/safbox/env/<application>.env`, which its container reads), the
  pods' name for Keycloak, the realm Keycloak imports, and Firefox's
  bookmarks on a desktop build. It records the domain in
  `/etc/safbox/domain` and the administrators' sign-in name in
  `/etc/safbox/admin-email`. The build runs it too, with the default, so
  the build VM is a working box to check.
- The `clone_secrets` role (tag `secrets`) makes each service's secrets
  as podman secrets: Heimdall's `heimdall-database-password`,
  `heimdall-jwt-secret`, `heimdall-api-key-secret`,
  `heimdall-admin-password` and `heimdall-admin-bootstrap-password`;
  Vulcan's `vulcan-database-password`, `vulcan-secret-key-base`,
  `vulcan-cipher-password`, `vulcan-cipher-salt` and
  `vulcan-admin-password`; Keycloak's `keycloak-database-password`,
  `keycloak-bootstrap-admin-password` and `keycloak-safuser-password`;
  and, with Keycloak on, `heimdall-oidc-client-secret` and
  `vulcan-oidc-client-secret`. Each value comes from `openssl rand -hex`
  and reaches podman on standard input, never in a
  command line. Containers receive them as environment variables
  ([why](design-notes.md#secrets-as-environment-variables)).
- The `clone_proxy_tls` role (tag `proxy_tls`) makes a local CA
  (`/etc/safbox/ca/ca.crt` and its key, valid ten years, limited to names
  under the box's domain, in a root-only directory the proxy does not
  mount), signs a certificate for exactly the served names (listed in
  `/etc/safbox/proxy-names`) as `/etc/safbox/tls/safbox.crt`, with its
  RSA 3072 key `safbox.key`, and adds the CA to the system trust store as
  `/etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt`.

All of them are root's alone. First boot never replaces a secret, key or
certificate that exists. The seal removes them all and checks that the
template holds none, which is why every box must be
[cloned from the sealed template](../guides/deploy-a-clone.md#clone-the-sealed-template).

### Reading a secret

As root, `podman secret ls` lists the secrets and when each was made,
and each one's description label says what it is. `podman secret inspect
--showsecret` prints a value, which nothing else on the box keeps:

```
sudo podman secret inspect --format '{{.Spec.Labels.description}}' keycloak-safuser-password
sudo podman secret inspect --showsecret --format '{{.SecretData}}' heimdall-admin-password
```

The passwords people sign in with are listed in [Logins](../guides/logins.md).

### Replacing a secret

Remove it (`sudo podman secret rm NAME`), run the `clone_secrets` role
again (`--tags secrets`; [Running it again](appliance.md#running-it-again)),
and restart the pod that reads it. A new database password takes effect
at the database's next start. A client secret is also stored in
Keycloak's realm at its first start, so change it there too (the
client's **Credentials** tab in the administration console). The
administrators' passwords and `safuser`'s initial Keycloak password are
read on each application's first start only, so replacing those secrets
later changes nothing. Replacing `heimdall-api-key-secret` makes every
Heimdall API key stop working, the upload account's
(`heimdall-upload-api-key`) among them: Heimdall signs each key with it.
For a new upload key, remove that secret too and start
`safbox-heimdall-upload.service`
([Push data to Heimdall](../guides/push-to-heimdall.md#_1-read-the-key)).

## Renewal

The certificate is valid for a year, the CA for ten. Daily, at a random
time within an hour of midnight (or at the next boot after a day the box
was off), `safbox-proxy-renew.timer` checks the certificate. When the
local CA signed it and fewer than 30 days are left, it signs a new one
from the same CA for the names in `/etc/safbox/proxy-names` and restarts
the proxy. The CA does not change, so every machine that imported it
keeps trusting the box. A renewal also picks up names added since the
last one. It never replaces a certificate the local CA did not sign,
such as your site's own.

Its log is `journalctl -u safbox-proxy-renew`, and
`systemctl list-timers safbox-proxy-renew.timer` shows its next run. The
validation control `safbox-proxy-3` fails once 14 days or fewer are left.

### Renew now

As root, either let the service decide, or renew whatever the
certificate's remaining validity:

```
systemctl start safbox-proxy-renew.service
export ANSIBLE_CONFIG=/usr/local/lib/safbox/firstboot/ansible.cfg
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml --tags renew -e clone_proxy_tls_renew_force=true
```

### Your own certificate, or a new local CA

To serve your site's certificate, or to replace the local CA itself,
follow [Your own certificates](../guides/own-certificates.md).

## Accounts

Each application has one local account, its administrator,
`admin@safbox.internal` (`admin@` the domain the box first booted with),
made on its first start with the password first boot made, as the way in while Keycloak is down
or switched off. Everyone else signs in through Keycloak and gets a
regular account in each application at their first sign-in. Where each
password is: [Logins](../guides/logins.md).

Registration is off in both, but only Heimdall refuses it. Vulcan 2.4.1
still accepts self-registration from anyone who can reach it, despite
`VULCAN_ENABLE_USER_REGISTRATION=false`: the setting only hides the
sign-up link, and a sign-up posted to `/users` makes a regular local
account (not an administrator) and signs it in. This is an upstream
defect, accepted and not worked around; local login stays on for the
administrator.

LDAP and SMTP are site settings (`template_services_vulcan_settings` in
the role's defaults).

### Heimdall's administrator

Heimdall logs the password it makes its administrator with, so it is
given a throwaway one. Once Heimdall answers,
`safbox-heimdall-admin.service` changes it to the
`heimdall-admin-password` secret and spoils the throwaway one
([how](design-notes.md#heimdall-s-administrator-password)). It runs at
every boot; a change Heimdall refuses fails the unit
(`systemctl --failed`). Heimdall still asks for a new password at the
administrator's first sign-in. After Heimdall's database is made anew
(its `heimdall-db` volume removed), run
`sudo systemctl start safbox-heimdall-admin.service` to change the
password at once instead of at the next boot.

### Heimdall's upload account

Heimdall also has a local account for pipelines,
`ci-upload@safbox.internal` (`ci-upload@` the domain), a plain user in
the group `pipelines`, with an API key kept as the podman secret
`heimdall-upload-api-key`. `safbox-heimdall-upload.service` makes them
once Heimdall answers, signed in as the administrator with its first
password, and does not run again once the secret exists. Nobody signs in
as the account; its password is kept nowhere. Using the key:
[Push data to Heimdall](../guides/push-to-heimdall.md). The group is
`template_services_heimdall_upload_group` in the role's defaults, empty
for none.

## The build's scan results in Heimdall

A fresh box's Heimdall already holds the results the build gate took from
the build VM just before the seal: the `safbox` profile's and the STIG
overlay's. Both are public evaluations, which every user who signs in
sees. Heimdall's administrator owns them and can delete them.

- Each is named `safbox-build-<run>-<profile>.json`, where `<run>` is the
  build's run ID (the UTC time the build started), and tagged
  `safbox-build-scan`, `run <run>` and `scanned <date>`. The STIG
  overlay's is also tagged `STIG`.
- The files are in `/usr/local/share/safbox/scans/`, root's alone, with
  `manifest.json` naming the run, the commit and each scan. A template
  built without `scripts/build.sh` holds none.
- `safbox-heimdall-scans.service` imports them once per box, after
  Heimdall answers its healthcheck, and writes
  `/var/lib/safbox/heimdall-scans.done`. An evaluation the administrator
  deletes stays deleted. If Heimdall is not running, nothing is imported
  and the next boot tries again.

To import again, as root, remove the marker and restart the unit (it
stays active after its run, so `start` alone does nothing):

```
rm /var/lib/safbox/heimdall-scans.done && systemctl restart safbox-heimdall-scans.service
```

It uploads only what Heimdall does not hold, by name: to replace an
evaluation, delete it in Heimdall first. It signs in with the
administrator's first password, so once that has been changed, Heimdall
refuses it (HTTP 401): upload the files from
`/usr/local/share/safbox/scans/` in Heimdall's page instead.

## Single sign-on (Keycloak)

Keycloak 26.8.1 signs users in to both
applications at `https://keycloak.safbox.internal/` (task group
`safbox-services-keycloak`, switch `safbox_services_keycloak`). Why
Keycloak, and how it sits behind the proxy, is in
[Design notes](design-notes.md#keycloak).

Its realm, `safbox`, is imported on Keycloak's first start from
`/etc/safbox-keycloak/safbox-realm.json`: a client for each application
switched on, and one user, `safuser`, whose Keycloak password is its own,
not the OS account's ([Logins](../guides/logins.md)). The realm refuses
registration, locks an account briefly after quick wrong passwords, and
asks for 15 characters, not the user name.

Keycloak's administration console and its master realm answer to the box
itself only. Adding a user, from the console to a Heimdall group and API
key, is a guide of its own: [Adding a user](../guides/add-a-user.md).
Changing the realm file later does not change a running box's realm: use
the console. With Keycloak switched off, both applications keep local
sign-in for their administrators (and Vulcan its self-registration).

### Is Keycloak ready?

`safbox status`, as any user, lists Keycloak's unit state with
Heimdall's and Vulcan's, and below it Keycloak's readiness, asked live:

```
Keycloak:                  active
Keycloak readiness:        ready (realm safbox answers on 127.0.0.1:3002)
```

The unit stays active even if Keycloak stops serving later, so the
readiness row asks again each time. `not ready` means Keycloak runs but
does not serve the realm; `not checked` means the unit is not active
(before first boot, or while it starts).

## Memory

On an idle box the containers use about 750 MB. Their memory limits
(Heimdall and Vulcan 1g each, Keycloak 768m, the three databases and
nginx 512m each) sum to about 4.8 GiB. The limits are role
variables such as `template_services_heimdall_memory`. Measurements:
[Design notes](design-notes.md#footprint).

## Switching a service off

A service's switch (`safbox_services_<name>`) decides what a template is
built with; it does not remove a service from a box that has it. See
[Choosing what the appliance layer does](appliance.md#choosing-what-the-appliance-layer-does).
