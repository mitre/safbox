# Putting your own certificates on a running SAFBox

This guide is for a SAFBox clone that is already up, with every service
running, when you want the proxy to serve your site's certificate instead
of the one the box made on first boot. Step 6 covers the other case:
keeping the box's own certificate but replacing its local CA.

Do the steps in this order. Heimdall and Vulcan reach Keycloak through
the proxy, at `https://keycloak.<domain>/`, so they must trust your site's
CA before the proxy serves a certificate it signed. Otherwise sign-in
through Keycloak stops working. Keep the box's local CA until your
certificate works: while it is there, going back is quick (step 5).

Every command on the box runs as root. The examples use the default
domain, `safbox.internal`; use your box's domain instead
(`sudo cat /etc/safbox/domain`).

## What you need

- Your site's CA certificate, and any intermediate CAs, in PEM. The
  examples call the root `site-ca.pem`.
- A server certificate and its key, in PEM, the key not encrypted. The
  examples call them `site.crt` (the server certificate first, then any
  intermediates) and `site.key`. Its subject alternative names must cover
  every name the proxy serves, listed one per line in
  `/etc/safbox/proxy-names`:

  ```
  cat /etc/safbox/proxy-names
  ```

  A certificate for `safbox.internal` and `*.safbox.internal` covers them
  all.
- Key and signature types that the box's `FIPS` crypto policy allows. Use
  an RSA key of 2048 bits or more (the box's own
  certificate uses 3072) or an ECDSA key on P-256, P-384 or P-521, with
  SHA-256 or stronger signatures throughout the chain. Ed25519 and Ed448
  keys and SHA-1 signatures are refused.

Copy the three files to the box, for example to `admin`'s home, and run
the commands below in the directory that holds them.

## 1. Trust your site's CA on the box

The box trusts what is in its system trust store. Heimdall and Vulcan
mount that store read-only and read it when they start. Trusting your CA
lets them reach Keycloak once the proxy serves your certificate, and any
other TLS service your site runs, such as LDAP over TLS.

### The recommended way: a site CA bundle

Add your CA to
`safbox_trust_bundles` in `ansible/local.yml` and apply only that task
group to the box from your workstation, with
`--tags safbox-site-config-ca-bundles`, as
[Trusting your CAs](trust-your-cas.md) describes ("Your own bundle", "At
build or on a deployed box"). The role installs one anchor
per certificate, rebuilds the store, restarts `heimdall.service` and
`vulcan.service` if they are running, and keeps your CA in the
configuration your next template is built from. It does not judge the
certificates against the crypto policy, so check them first (What you
need). Add the CA's label, under your bundle's name, to the
`trusted_roots` input of your site inputs file so validation checks it
too.

### By hand on the box

Copy the CA into the trust anchors, rebuild the
store and restart the two applications. Do not name the file `safbox-*`:
the site CA bundles task group removes every `safbox-*` anchor it was
not configured with. The box's umask is 077, and the rebuilt store must
be readable by every user and container, so rebuild it under umask 022:

```
cp site-ca.pem /etc/pki/ca-trust/source/anchors/site-ca.pem
chown root:root /etc/pki/ca-trust/source/anchors/site-ca.pem
chmod 0644 /etc/pki/ca-trust/source/anchors/site-ca.pem
(umask 022; update-ca-trust extract)
systemctl restart heimdall.service vulcan.service
```

Keycloak does not mount the box's trust store, so it does not trust your
CA. Heimdall and Vulcan do not need it to: they reach Keycloak, not the
other way round. A connection Keycloak itself makes to a TLS service of
your site (an LDAP user federation, for example) does not verify against
your CA; SAFBox has no setting for that yet.

### Check it

Your CA is an anchor, the store is readable, both applications see your
CA in the store they mount, and they still reach Keycloak's name:

```
trust list --filter=ca-anchors | grep -A2 'label: <your CA name>'
stat -c '%a %U %n' /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem
podman exec heimdall grep -cF "$(sed -n 2p site-ca.pem)" /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem
podman exec vulcan grep -cF "$(sed -n 2p site-ca.pem)" /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem
podman exec heimdall curl -sS -o /dev/null -w '%{http_code}\n' https://keycloak.safbox.internal/realms/safbox/.well-known/openid-configuration
podman exec vulcan curl -sS -o /dev/null -w '%{http_code}\n' https://keycloak.safbox.internal/realms/safbox/.well-known/openid-configuration
```

Expect `trust: anchor` under your CA's label, `444 root` for the bundle
(if it is not readable by all, rebuild under umask 022 as above), `1`
from each `grep`, and `200` from each `curl`.

## 2. Replace the proxy's certificate and key

The proxy reads `/etc/safbox/tls/safbox.crt` and `safbox.key` when it
starts. Check the new pair before you put it in place, so a bad pair
never stops the proxy.

### Check the files

Each name is covered, the key is RSA or ECDSA, the key matches the
certificate and is not encrypted, and the box's trust store verifies the
chain at the crypto policy's security level:

```
while read -r name; do openssl x509 -in site.crt -noout -checkhost "$name"; done < /etc/safbox/proxy-names
openssl x509 -in site.crt -noout -text | grep 'Public Key Algorithm'
openssl x509 -in site.crt -noout -pubkey | sha256sum
openssl pkey -in site.key -pubout | sha256sum
openssl pkey -in site.key -noout -passin pass:
openssl verify -auth_level 2 -purpose sslserver -CAfile /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem -untrusted site.crt site.crt
```

Expect `does match certificate` for every name, `rsaEncryption` or
`id-ecPublicKey`, two equal sums, no error from the second `openssl pkey`,
and `site.crt: OK`. `verify` accepts an Ed25519 certificate, but the
proxy then fails every TLS handshake, so check the key type.

### Put them in place

Copy over the existing files, which keeps their
owner, mode and SELinux label, and set the owner and modes again in case
a file was missing. `/etc/safbox/tls` stays root-only (0700). The proxy
container mounts it with a label for that container alone, which podman
applies again each time the proxy starts. Then check nginx accepts the
pair before restarting it:

```
cp site.key /etc/safbox/tls/safbox.key
cp site.crt /etc/safbox/tls/safbox.crt
chown root:root /etc/safbox/tls/safbox.key /etc/safbox/tls/safbox.crt
chmod 0600 /etc/safbox/tls/safbox.key
chmod 0644 /etc/safbox/tls/safbox.crt
podman exec safbox-proxy nginx -t -e stderr -c /etc/nginx/safbox/nginx.conf
systemctl restart safbox-proxy.service
```

### Check it on the box

The proxy serves the certificate on disk, and
the files have the modes and label it needs:

```
openssl s_client -connect 127.0.0.1:443 -servername safbox.internal </dev/null 2>/dev/null | openssl x509 -noout -issuer -enddate -fingerprint -sha256
openssl x509 -in /etc/safbox/tls/safbox.crt -noout -fingerprint -sha256
ls -lZ /etc/safbox/tls
```

Expect two equal fingerprints, your CA as the issuer, and `root root`,
`container_file_t` on both files, the key `-rw-------`.

### Check it from another machine

Use a machine that resolves the box's names
([Reaching the box from another machine](reach-the-box.md)) and
has your CA:

```
for name in safbox.internal heimdall.safbox.internal vulcan.safbox.internal keycloak.safbox.internal; do
  curl -sS -o /dev/null -w "$name %{http_code}\n" --cacert site-ca.pem "https://$name/"
done
openssl s_client -connect heimdall.safbox.internal:443 -servername heimdall.safbox.internal \
  -verify_hostname heimdall.safbox.internal -CAfile site-ca.pem -verify_return_error </dev/null 2>/dev/null | grep 'Verify return code'
```

Expect `200` or a redirect (`3xx`) for each name (`000` means curl
refused the certificate) and `Verify return code: 0 (ok)`. Leave out
`--cacert` and `-CAfile` on a machine whose own trust store has your CA.
Then sign in to Heimdall and to Vulcan through Keycloak in a browser:
that proves the applications trust the new certificate too.

If something fails, go back to the box's own certificate (step 5) while
the local CA is still there, and look again at the files.

## 3. Retire the local CA

Once your certificate works, nothing on the box needs the local CA. Remove
it and its trust anchor, rebuild the store, and restart the two
applications so they stop trusting it:

```
rm -f /etc/safbox/ca/ca.key /etc/safbox/ca/ca.crt /etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt
(umask 022; update-ca-trust extract)
systemctl restart heimdall.service vulcan.service
```

Running first boot's certificate role again does not bring the CA back:
it trusts the local CA only while the proxy's certificate is one that CA
signed. On every other machine that imported the box's CA, remove it.

### Check it

No local CA is trusted, the directory is empty, the
applications still reach Keycloak, and the renewal leaves your
certificate alone:

```
trust list --filter=ca-anchors | grep 'SAFBox local CA'
ls -A /etc/safbox/ca
podman exec heimdall curl -sS -o /dev/null -w '%{http_code}\n' https://keycloak.safbox.internal/realms/safbox/.well-known/openid-configuration
systemctl start safbox-proxy-renew.service
journalctl -u safbox-proxy-renew --since -10min | grep 'left as it is'
```

Expect nothing from the first two, `200` from `curl`, and the renewal's
log saying the certificate `is not signed by a local CA on this box: a
site's own certificate` and is `left as it is, for the site to renew`.

## 4. Renewal

The box renews only its own certificate. Its daily
`safbox-proxy-renew.timer` still runs and leaves yours alone, as its log
says. Your site renews your certificate: before it expires, check the new
pair and put it in place as in step 2, and restart the proxy. If your
site's CA changes, trust the new one first (step 1).

### Check it

On the box, see when the certificate expires, and whether
it does within 30 days:

```
openssl x509 -in /etc/safbox/tls/safbox.crt -noout -enddate
openssl x509 -in /etc/safbox/tls/safbox.crt -noout -checkend 2592000
```

The second prints `Certificate will not expire` while more than 30 days
are left. Validation fails once 14 days or fewer are left. It reads the
file on disk, not what the proxy serves, so after you put a new pair in
place, restart the proxy and compare the two fingerprints as in step 2.

## 5. Going back to the box's own certificate

Delete your pair and run first boot's certificate role again. It makes a
new local CA if you retired the old one, signs a certificate for the
names in `/etc/safbox/proxy-names`, and puts the CA in the trust store.
Restart the proxy to serve it, and the two applications to trust a new
CA:

```
rm -f /etc/safbox/tls/safbox.crt /etc/safbox/tls/safbox.key
export ANSIBLE_CONFIG=/usr/local/lib/safbox/firstboot/ansible.cfg
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml --tags proxy_tls
systemctl restart safbox-proxy.service heimdall.service vulcan.service
```

A new local CA is a new certificate for other machines to trust: hand
out `/etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt` again,
as in [Trust its certificate](reach-the-box.md#trust-its-certificate).
Your site's CA stays trusted until you remove its anchor (or its bundle)
and rebuild the store; keep it while the applications reach other TLS
services of your site.

### Check it

The proxy serves a certificate the local CA signed, and the
store every client reads verifies it:

```
openssl s_client -connect 127.0.0.1:443 -servername safbox.internal </dev/null 2>/dev/null | openssl x509 -noout -issuer -enddate
openssl verify -purpose sslserver -CAfile /etc/pki/ca-trust/extracted/pem/tls-ca-bundle.pem /etc/safbox/tls/safbox.crt
trust list --filter=ca-anchors | grep -A2 'SAFBox local CA'
```

Expect `SAFBox local CA (safbox.internal)` as the issuer, `OK` from
`verify`, and the CA listed as an anchor.

## 6. Replacing the local CA

This is for a box that keeps its own certificate. The renewal renews the
certificate from the same CA every year, so replace the CA itself only
when it must go: its key may have been copied, it nears the end of its
ten years (the renewal's log warns once it would expire before a new
certificate). `safbox domain <name>` does these steps itself when it
moves a box to another domain, since the CA may sign only names under the
domain it was made for.

It is disruptive: every machine that imported the old CA must import the
new one, and Heimdall and Vulcan must be restarted to trust it. Keycloak
does not read the box's trust store, so it needs no restart. Remove the
CA, the certificate and the trust anchor, make new ones, and restart:

```
rm -f /etc/safbox/ca/ca.key /etc/safbox/ca/ca.crt /etc/safbox/tls/safbox.key /etc/safbox/tls/safbox.crt
rm -f /etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt
export ANSIBLE_CONFIG=/usr/local/lib/safbox/firstboot/ansible.cfg
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml --tags proxy_tls
systemctl restart safbox-proxy.service heimdall.service vulcan.service
```

The role puts the new CA in the trust store in place of the old one.
Hand out the new
`/etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt` to the
machines that imported the old one, and remove the old one from them.
Check it as in step 5.

## Afterwards: the file integrity check

The box's daily AIDE check reports changed files under `/etc`, so its
next report lists the files these steps changed in `/etc/safbox` and
`/etc/pki/ca-trust`, among anything else that changed since the last
update. Once you have read the report and can account for every change
in it, make the database describe the box as it is now:

```
aide --update
mv -f /var/lib/aide/aide.db.new.gz /var/lib/aide/aide.db.gz
```

`aide --update` exits non-zero when it finds changes; that is expected
here.
