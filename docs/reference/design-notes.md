# Design notes

Why parts of SAFBox are built the way they are. This page is for
maintainers reviewing a change or a new upstream release; the user pages
say only what a reader does.

## Upstream compose files

Heimdall's and Vulcan's pods and the TLS proxy follow the services of the
applications' upstream compose files
([mitre/heimdall2](https://github.com/mitre/heimdall2/blob/master/docker-compose.yml),
[mitre/vulcan](https://github.com/mitre/vulcan/blob/master/docker-compose.yml)).
This table says, once, how each upstream setting maps to the Quadlet units
in `ansible/roles/template_services/templates/`, so a review against a new
upstream release starts here. Keycloak has no upstream compose file; its
units follow Keycloak's server guides and say so in their comments.

| Upstream service and key | SAFBox (Quadlet unit) | Why |
|---|---|---|
| Heimdall `server`: `image mitre/heimdall2:release-latest` | the same image pinned by digest (`safbox_image_heimdall`), `heimdall.container` | a retagged image cannot change what ships |
| Heimdall `server`: `restart: unless-stopped` | `Restart=always` | systemd's nearest: it restarts the container whenever it exits, and a unit stopped with `systemctl stop` stays stopped, as `unless-stopped` does |
| Heimdall `server`: `NODE_ENV=production` | the same | same behaviour |
| Heimdall `server`: `DATABASE_HOST=database` | `DATABASE_HOST=127.0.0.1` | the pod shares one network namespace with its database |
| Heimdall `server`: `DATABASE_USERNAME` unset (postgres) | `DATABASE_USERNAME`, Heimdall's own role | it signs in as a role that owns its database, not as the superuser |
| Heimdall `server`: `DATABASE_PASSWORD`, `env_file .env` | podman secrets first boot makes (`DATABASE_PASSWORD`, `JWT_SECRET`, `API_KEY_SECRET`, `ADMIN_PASSWORD`), each an environment variable (`Secret=`); `JWT_EXPIRE_TIME`, which upstream's setup script asks for, and `EXTERNAL_URL`, the proxy's name for Heimdall, set in the unit | no secret in the template; `podman inspect` masks them |
| Heimdall `server`: `ports "3000"` | published by the `heimdall` pod on `127.0.0.1:3000` only | reachable only through the proxy |
| Heimdall `server`: `depends_on database (healthy)` | `Requires=` and `After=heimdall-db.service` | the database unit is ready only once healthy (`Notify=healthy`), so `After=` waits for a healthy database, as `condition: service_healthy` does |
| Heimdall `server`: no healthcheck | a healthcheck that fetches its page, and `Notify=healthy` | the end of boot waits for a Heimdall that serves |
| Heimdall `server`: `cert_bundles` volume at `/etc/pki/ca-trust/extracted` (ro), filled by a certs sidecar | the host's extracted trust store, read-only at the same path (`template_os_container_trust_volume`) | the `template_os` role puts the site's CA bundles there, DoD's included, instead of the sidecar |
| Heimdall `database`: `image postgres:17` | the sclorg PostgreSQL 18 image on CentOS Stream 9, pinned by digest (`safbox_image_postgresql`), `heimdall-db.container`; its variables are `POSTGRESQL_*`, its data `/var/lib/pgsql/data`, its user 26 | the Debian-based image's OpenSSL has no FIPS provider |
| Heimdall `database`: `restart: unless-stopped` | `Restart=always` | as for the server |
| Heimdall `database`: `healthcheck pg_isready -U postgres`, every 30s, timeout 60s, 5 retries, start period 80s | `pg_isready` over the pod's loopback as Heimdall's role, the same timings, and `Notify=healthy` | the image's first start runs a socket-only server, so only TCP means ready |
| Heimdall `database`: `volumes ./data` | the `heimdall-db` named volume | kept under podman's storage, created on the first start after first boot |
| Heimdall `database`: `POSTGRES_DB`, `PGDATA` | `POSTGRESQL_DATABASE`, the same name; the image sets its own data path | the sclorg image names its variables and data path itself; same database name |
| Heimdall `database`: `POSTGRES_PASSWORD=${DATABASE_PASSWORD}` | `POSTGRESQL_PASSWORD` from the database password secret, which Heimdall reads too, with `POSTGRESQL_USER` | Heimdall's own role, not postgres |
| Heimdall `database`: `expose "5432"` | reachable inside the pod only | same behaviour: only the application reaches its database |
| Heimdall: the project's default network | the `heimdall` network, the pod alone on it | no other container reaches its database |
| Heimdall `nginx` | the TLS proxy, `safbox-proxy.container` (below) | one TLS proxy for every application |
| Vulcan `web`: image built from the Dockerfile | the published release image, pinned by digest (`safbox_image_vulcan`), `vulcan.container` | pulled and pinned like every other image, instead of building Vulcan from source at image build |
| Vulcan `web`: `restart: unless-stopped` | `Restart=always` | as for Heimdall |
| Vulcan `web`: `DATABASE_URL` with the password | `DATABASE_HOST=127.0.0.1`, `POSTGRES_USER` and `POSTGRES_PASSWORD`, which `config/database.yml` reads; the user is Vulcan's own role | the pod shares one network namespace; not the superuser |
| Vulcan `web`: `NODE_ENV=production` | the same | same behaviour |
| Vulcan `web`: `RAILS_FORCE_SSL` | `true` | the proxy terminates HTTPS and sends `X-Forwarded-Proto`, as upstream's proxy profiles do |
| Vulcan `web`: `env_file .env` | secrets: podman secrets first boot makes (`setup-docker-secrets.sh`'s four and the administrator's password), each an environment variable; settings: `template_services_vulcan_settings` | no secret in the template; `podman inspect` masks them; Vulcan reads its secrets from its environment, with no `.env` file in production |
| Vulcan `web`: `ports 3000` (expose behind a proxy) | published by the `vulcan` pod on `127.0.0.1:3001` only | the port upstream suggests beside another service on 3000 (`VULCAN_PORT=3001`) |
| Vulcan `web`: `depends_on db (healthy)` | `Requires=` and `After=vulcan-db.service` | as for Heimdall: `After=` waits for a healthy database |
| Vulcan `web`: `certs/` copied into the image's store at build | the host's extracted trust store, read-only where the image reads its own (`template_os_container_trust_volume`) | the site's CA bundles reach it without a rebuild |
| Vulcan `web`: healthcheck `curl /up`, every 30s, timeout 10s, 3 retries, start period 60s | the same, and `Notify=healthy` | with `RAILS_FORCE_SSL`, `/up` answers plain HTTP with a redirect, which `curl -f` accepts |
| Vulcan `web`: no stop signal, so Docker's SIGTERM | `StopSignal=SIGINT` | Puma, PID 1, re-raises SIGTERM after its graceful stop and so exits 1; SIGINT is the same graceful stop and exits 0 |
| Vulcan `db`: `image postgres:18-alpine` | the sclorg PostgreSQL 18 image, as Heimdall's (`vulcan-db.container`), with glibc's collations rather than musl's | Alpine's OpenSSL has no FIPS provider |
| Vulcan `db`: `restart: unless-stopped` | `Restart=always` | as for Heimdall |
| Vulcan `db`: `volumes vulcan_dbdata:/var/lib/postgresql` | the `vulcan-db` named volume | same behaviour: a named volume under podman's storage, created on the first start after first boot |
| Vulcan `db`: `POSTGRES_USER`, `POSTGRES_DB` (postgres, vulcan_production) | `POSTGRESQL_USER` and `POSTGRESQL_DATABASE` | Vulcan signs in as a role that owns `vulcan_production`, not as postgres |
| Vulcan `db`: `POSTGRES_PASSWORD` | `POSTGRESQL_PASSWORD` from the database password secret, which Vulcan reads too | the sclorg image's variable; one secret that Vulcan and its database both read |
| Vulcan `db`: `expose "5432"` | reachable inside the pod only | same behaviour: only the application reaches its database |
| Vulcan `db`: healthcheck `pg_isready`, every 30s, timeout 10s, 5 retries | `pg_isready` over the pod's loopback as Vulcan's role, the same timings, `Notify=healthy` | as for Heimdall's database |
| Vulcan: the project's default network | the `vulcan` network, the pod alone on it | no other container reaches its database |
| Vulcan `caddy` and `nginx` profiles | the TLS proxy (below) | one TLS proxy for every application |
| Heimdall `nginx` and Vulcan's `nginx` profile: `image nginx:alpine` | Red Hat UBI 9 nginx, pinned by digest (`safbox_image_proxy`), `safbox-proxy.container`, one container for every application | Alpine's OpenSSL has no FIPS provider; TLS terminates in one place |
| Heimdall `nginx` and Vulcan's `nginx` profile: `X-Forwarded-For $proxy_add_x_forwarded_for` | `X-Forwarded-For $remote_addr` | the proxy is the box's edge, so the client's own `X-Forwarded-For` is dropped: otherwise a client could name any address to the applications' sign-in rate limits |
| proxy: `ports 80, 443` | the same, on the host network; 443 serves each application by name, 80 redirects (`nginx.conf`) | the host network reaches the pods' loopback-only ports |
| proxy: templates and certs volumes | `nginx.conf` and the start page (`template_services` role) and the certificate first boot makes, all read-only | the configuration comes from the build and the certificate from first boot, so neither is baked into the image; read-only, since the proxy only reads them |

## Secrets as environment variables

Every container receives the secrets it reads as environment variables
(Quadlet `Secret=` with `type=env`). `podman inspect` does not show their
values. One secret reaches both containers that read its value: a
database password the application and its PostgreSQL, a client secret the
application and Keycloak. A `type=mount` secret, a file inside the
container, would serve only where the image reads that value from a file:

- The sclorg PostgreSQL image has no `*_FILE` variables. It reads
  `POSTGRESQL_PASSWORD` from the environment and sets its role's password
  from it on every start, so the three database passwords stay
  environment variables.
- Heimdall reads a `.env` file from its backend's working directory as
  well as the environment (`apps/backend/config/app_config.ts`, and the
  `create-administrator` seeder's `dotenv.parse`); the environment wins.
  A `.env` holding only Heimdall's own values (`JWT_SECRET`,
  `API_KEY_SECRET`, `ADMIN_PASSWORD`), mounted as one secret, would copy
  nothing another container reads. `DATABASE_PASSWORD` and
  `OIDC_CLIENT_SECRET` would stay environment variables.
- Keycloak reads its options from a file as well (`keycloak.conf`, or the
  config keystore). Only the bootstrap administrator's password, which no
  other container reads, would gain from that. The realm import's
  `${...}` placeholders (the client secrets, `safuser`'s initial password)
  resolve from environment variables only.
- Vulcan 2.4.1 reads its database password (`config/database.yml`), its
  administrator's password (`lib/tasks/admin_bootstrap.rake`) and its
  client secret (`config/vulcan.default.yml`) from the environment, and
  Rails reads `SECRET_KEY_BASE` there. The image loads no `.env` file:
  `dotenv-rails` is a development and test gem only.

Mounting Heimdall's own values as a `.env` file and passing Keycloak's
bootstrap password through a configuration file are possible later; the
other secrets stay environment variables either way. While a container
runs, podman keeps the values it was given in that container's own files
under `/var/lib/containers` (root only), as it does any container's
environment.

## Heimdall's administrator password

Heimdall prints the password it makes its administrator with in its log,
so in the journal, even when it is given one. So Heimdall is given a
throwaway one, `heimdall-admin-bootstrap-password`. Once Heimdall
answers, `safbox-heimdall-admin.service` (the first-boot play's
`clone_heimdall_admin` role, `--tags heimdall-admin`) signs in with it
and changes the password to `heimdall-admin-password` through Heimdall's
API, as Heimdall's change-password form does, keeping the request for a
new password at the first sign-in. Only then does it replace the
bootstrap secret's value with one nobody reads, so the value in the
journal opens nothing.

It runs at every boot and does nothing once the bootstrap password no
longer signs in. A change Heimdall refuses fails the unit, and the
bootstrap password then still signs in. If the unit is stopped between
the change and the replacement, the bootstrap secret keeps the value in
the journal, which opens nothing but fails the release gate's secret
checks; replace it by hand (`sudo podman secret rm` and `--tags secrets`).

## The build's scans in Heimdall

`safbox-heimdall-scans.service` runs the first-boot play's
`clone_heimdall_scans` role once Heimdall answers its healthcheck. The
role signs in as Heimdall's administrator with the password first boot
made, read from the podman secret and sent in the request's body, never
in a command line; the tasks that hold it or the session token are
`no_log`. It checks each file against `manifest.json`'s sha256 and
uploads each scan Heimdall does not list yet. It makes no API key.

## Heimdall's upload account

`safbox-heimdall-upload.service` runs the `clone_heimdall_upload` role
once Heimdall answers. It is a role and unit of its own, not part of the
scans' import: that import runs only on a template that holds scan
results, once per box by a marker, while every box gets the upload
account, and the key's podman secret is its own marker.

It is a local Heimdall user, not a Keycloak user. A Keycloak user has no
Heimdall account until it signs in through a browser, so nothing could
give it a key or a group at first boot, and its password would also open
Vulcan. The local account's password is made, sent once and kept
nowhere: Heimdall lets its administrator make a key for another user
with the administrator's own password. The account is looked up before
it is made, since Heimdall answers a second account for the same email
with a server error rather than a conflict. It is a user key, not a
group key: a group key can upload but cannot list what it uploaded.

Each file is sent as the upload's content, the HDF JSON itself. Sent by
path, Ansible's `uri` module base64-encodes the file part, which Heimdall
does not decode: it would keep the encoded text under
`originalResultsData`, and the evaluation would not load.

The evaluations are public rather than `safuser`'s. Heimdall makes the
account of a user who signs in through Keycloak at that user's first
sign-in, matched by email. Before then, an evaluation could be owned only
through a second local Heimdall account for `safuser@<domain>`: one more
way to sign in, and Heimdall would then ask `safuser` for a password it
never had before it edits its profile or makes its own API keys. The
other way is Heimdall's group sync from Keycloak, which removes every
user from any group made in Heimdall at their next sign-in.

## The box's domain

The domain is chosen at deployment, not at build, so one published
template serves any site. First boot writes every file that names it
before Keycloak, Heimdall and Vulcan first start: Keycloak then imports a
realm for the chosen names, and each application makes its administrator
for them, so no admin API is needed. The applications read their
addresses from environment files (`EnvironmentFile=`) and the pods get
Keycloak's name from a Quadlet drop-in, so the build's unit files name
no domain. The input is a file cloud-init writes (`write_files`), not a
key of cloud-init's own: cloud-init's schema warns about keys it does not
know.

`safbox domain` moves a box that has already started its services. The
realm is imported on Keycloak's first start only, so the two clients'
addresses change through Keycloak's admin API, as `temp-admin`. Users'
emails never change: Heimdall knows a user by email, and a new one makes
a second account, apart from the user's evaluations and groups. The
administrators keep `admin@` the first domain for the same reason; first
boot records it (`/etc/safbox/admin-email`) for the units that sign in
as them.

## Keycloak

Keycloak is the one single sign-on server considered that both gives
Heimdall and Vulcan real sign-on (OIDC) and documents a FIPS mode.
Authelia and Kanidm are lighter but document none; 389 Directory Server
is LDAP only, so each application would still show its own login form.

It runs from an image the build makes from Keycloak's image, pinned by
digest, and the four Bouncy Castle FIPS jars its guide asks for,
pinned by sha256; the Containerfile and the jars' sums stay on the box in
`/etc/safbox-keycloak`. Inside the Heimdall and Vulcan pods, Keycloak's
name points at the host (`AddHost`), so they reach it at the issuer URL
the browser uses.

Keycloak runs as one node (`KC_CACHE=local`): no cluster stack listens in
its pod. The proxy connects to the pod's loopback port, but Keycloak sees
those connections come from its pod network's gateway, not from
127.0.0.1. Its network therefore has a fixed subnet
(`template_services_keycloak_subnet`, gateway
`template_services_keycloak_gateway`) and Keycloak believes forwarded
headers from that gateway alone (`KC_PROXY_TRUSTED_ADDRESSES`). Trusting
127.0.0.0/8 instead makes Keycloak ignore the proxy's headers: sign-in
still works, but it logs "Non-secure context detected" and its session
cookies lose `Secure`.

`safbox status` asks for Keycloak's readiness live because the unit turns
active once `/health/ready` first answers but stays active if Keycloak
stops serving later. `/health/ready` is on Keycloak's management port,
which only its pod reaches, so the row fetches the `safbox` realm's
OpenID configuration from the loopback port instead: the first request of
every sign-in.

## Container images

The proxy uses `ubi9/nginx-126` rather than upstream Heimdall's
`nginx:alpine` because Alpine's OpenSSL has no FIPS provider. UBI 9, not
UBI 10: UBI 10 images need an x86-64-v3 CPU, and AlmaLinux's `x86_64_v2`
build runs on x86-64-v2.

The databases run the sclorg PostgreSQL 18 image on CentOS Stream 9, in
place of the upstream compose files' `postgres:17` and
`postgres:18-alpine`, whose OpenSSL has no FIPS provider. Red Hat's own
PostgreSQL images need a Red Hat account to pull and may not be
redistributed in a template. Each
application signs in to its database as a role of its own that owns
that database, with SCRAM-SHA-256 only, over the pod's loopback; the
image's own access list, which trusts every connection over the socket
and the loopback, is replaced (`templates/pg_hba.conf.j2`).

## Containers and the trust store

SELinux labels the host's certificate files `cert_t`, which a container
(`container_t`) may not read, so the `template_os` role turns on the
container-selinux boolean `container_read_certs`. The boolean is
host-wide: it lets every container read every `cert_t` file mounted into
it, and `cert_t` covers private keys too (`/etc/pki/tls/private`, for
example). SAFBox accepts this because a container reaches only what its
unit mounts, the units are the appliance's own, the only `cert_t` path
any of them mounts is the public extracted store, and the proxy's private
key lives in `/etc/safbox/tls`, labelled for its container alone.
Relabelling the store for containers instead would change the label the
host's own programs rely on.

## Footprint

Measured on a 2 vCPU, 4 GiB development clone with both applications
idle after the service tests: about 750 MB in the containers (Heimdall
290 MB, Vulcan 280 MB, the databases 75 and 80 MB, nginx 25 MB), 2.5 GiB
of the host's memory still available (before Keycloak). Keycloak sizes
its Java heap from its container limit (`kc.sh` gives the heap 70% of the
container's memory), so the limit sets its use: at 768m Keycloak peaked
under 0.6 GiB through 20 rounds of sign-ins to both applications, its
database at about 35 MB; a 1536m limit only made the heap larger. Its
images take about 0.5 GB of disk.

## The initramfs

The initramfs stays host-only, the distribution's default, with the
storage drivers of every supported hypervisor added by a dracut drop-in.
A generic initramfs (`dracut-config-generic`, `hostonly="no"`) would
also carry them, but with firmware for every driver it includes: the
desktop image's was about 245 MB per kernel, mostly GPU firmware, and
`/boot` (960 MiB) had no room for the third kernel dnf keeps
(`installonly_limit=3`). The host-only one with the added drivers is
about 37 MiB per kernel on the headless image and 53 MiB on the desktop
one. Network drivers (`vmxnet3`) load from the root filesystem, so they
are not needed there.

## open-vm-tools

`/etc/vmware-tools/tools.conf` sets `[guestoperations] disabled = true`,
so a vCenter user with guest credentials cannot run programs or move
files in the guest (the exposure `qemu-guest-agent`'s `guest-exec` and
`guest-file-*` would open, which its distribution allow list leaves out),
and `[deployPkg] enable-custom-scripts = false`, so a customization
spec's script never runs as root. The file is not the package's, so
`rpm -V open-vm-tools` still checks the package as shipped.

## The desktop's console size

The qxl display adapter prefers 1024x768 until a console client sends its
window size, and GNOME cannot follow the client's window on it: the
adapter never marks its outputs as resized by the host (the
`hotplug_mode_update` connector property stays 0), so GNOME handles each
resize as a monitor being plugged in again and restores an earlier layout
about as often as it takes the new size. So the console gets a fixed
resolution, 1920x1080, set at build.
