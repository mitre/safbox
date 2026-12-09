# Reaching the box from another machine

The box serves each application over HTTPS, on port 443, by name. Port
80 redirects to HTTPS, and the firewall opens no other port. The box's
own browser opens the names already. Another machine needs two things:
the names must point at the box, and it must trust the box's
certificate.

The examples use the default domain, `safbox.internal`. A box deployed
on its own domain uses its names instead (`sudo cat /etc/safbox/domain`;
[Putting the box on your own domain](deploy-a-clone.md#putting-the-box-on-your-own-domain)).

## Point the names at the box

The names are `safbox.internal` (the start page) and
`heimdall.safbox.internal`, `vulcan.safbox.internal` and
`keycloak.safbox.internal`. Point them at the box's address in your DNS
(for example an `A` record for `safbox.internal` and one for
`*.safbox.internal`) or, for a single workstation, in its hosts file
(`/etc/hosts`, or `C:\Windows\System32\drivers\etc\hosts`):

```
192.0.2.10  safbox.internal heimdall.safbox.internal vulcan.safbox.internal keycloak.safbox.internal
```

Then browse to `https://heimdall.safbox.internal/`.

The bare address (`https://192.0.2.10/`) serves the start page too, but
the browser warns there: the certificate names only the box's names, not
its address.

## Trust its certificate

First boot signs the box's certificate with a local CA of the box's own.
Another machine's browser warns until it trusts that CA. Either:

- Serve a certificate from a CA your machines already trust:
  [Your own certificates](own-certificates.md). This is the better fix.
- Or import the box's CA on each machine. Any user on the box can read
  it at `/etc/pki/ca-trust/source/anchors/local-ca-safbox-proxy.crt`.

The box's CA can sign only TLS server certificates, and only for names
under the box's domain, never an IP address. So a machine that imports it
trusts it for nothing but the box's web names. Anyone with root on the
box, or a copy of its CA key, can still issue certificates for those
names.
