# Trusting your CAs

The box trusts the CAs in its system trust store: the box itself, its
tools, and the Heimdall and Vulcan containers, which mount the store
read-only. Task group `safbox-site-config-ca-bundles` of the `template_os`
role puts your CA bundles there. No certificate is kept in the
repository: each bundle is downloaded by the box, or copied from your
workstation, when the role runs. The group runs early in the build, so
the package update, the tool downloads and the image pulls already use
the new store.

## DoD PKI, tried by default

The DoD root and issuing CAs (DoD Root CA 3 to 6 and their subordinates)
come from DISA's public PKI library at a pinned URL, checked against a
pinned sha256 (`safbox_trust_bundle_dod`). The default list tries them:

```
safbox_trust_bundles:
  - "{{ safbox_trust_bundle_dod }}"
```

The DoD bundle is optional (`optional: true`). If the box cannot
download it, or the file no longer matches the pin, the role skips it,
prints a warning that starts with `WARNING: trust bundle dod`, and the
run goes on. A file that does not match the pin is never trusted. The
pin stops matching when DISA publishes a new release; the
[pin update](../reference/development.md#updating-the-dod-bundle-pin)
brings it back.

To build or run without the DoD bundle, set the list to `[]` (or to
your own bundles only) in `ansible/local.yml`. The role then removes any
DoD anchor a previous run installed.

## Network at build

The box downloads the DoD bundle from `dl.dod.cyber.mil`. On a network
without that host, give the pinned file as a local path instead:
download the zip on a connected machine, check it with `sha256sum`
against the pin, and put in `ansible/local.yml`:

```
safbox_trust_bundles:
  - name: dod
    path: /absolute/path/to/unclass-certificates_pkcs7_DoD.zip
    sha256: "{{ safbox_trust_bundle_dod.sha256 }}"
    format: "{{ safbox_trust_bundle_dod.format }}"
    member: "{{ safbox_trust_bundle_dod.member }}"
```

This entry is not optional, so a missing or changed file fails the run.

## Your own bundle

Add an entry beside the DoD one (or instead of it):

```
safbox_trust_bundles:
  - "{{ safbox_trust_bundle_dod }}"
  - name: example-org           # lowercase letters, digits, hyphens
    path: /home/me/pki/example-org-ca.pem   # absolute, on the machine running Ansible
    sha256: <sha256sum of that file>
    format: pem                 # pem, der, pkcs7-der or pkcs7-pem
```

Use `url: https://...` instead of `path` for a file the box downloads,
and `member: <path inside the zip>` (relative, without `..`) when the
file is a zip archive, as DISA's is. Every entry needs its sha256: a file
that does not match fails the run, and nothing from any bundle is
trusted. Add `optional: true` to skip the bundle with a warning instead.
A malformed entry (an unknown format or key, both or neither of
`url` and `path`, a relative `path`, two bundles with one name) is
refused before anything is fetched.

## What the role does

It writes one anchor file per certificate
(`safbox-<bundle>-<id>.pem` in `/etc/pki/ca-trust/source/anchors`), runs
`update-ca-trust`, and removes the anchors of any certificate no longer
configured, so dropping a bundle from the list untrusts it. An optional
bundle that is skipped is still in the list, so anchors an earlier run
installed for it stay. When the
store changes on a running box, it restarts `heimdall.service` and
`vulcan.service`, which read the store when they start.

It records each run in `/etc/safbox/trust-bundles.json`, readable by
root: the bundles installed, and the bundles skipped with the reason.

It does not judge the certificates against the crypto policy: a root the
FIPS policy refuses (a SHA-1 signature, an RSA key shorter than 2048
bits) is installed, and TLS through it fails later. Check your own
first.

Containers may read the host's certificate files through the
container-selinux boolean `container_read_certs`, which the role turns
on. Mount nothing else under `/etc/pki` into a container: the boolean
would let it read private keys there too.

## At build or on a deployed box

The list in effect at build (the default, or `ansible/local.yml`; see
[Site overrides](proxmox/build.md#site-overrides)) is built into the
image. On a box that is already deployed, apply only this group from the
repository root on your workstation, with the same `ansible/local.yml` if
you use one (drop `-e @ansible/local.yml` for the repository defaults).
The playbook needs the pinned roles and collections, which the build
installs for itself; install them once first:

```
(cd ansible && ansible-galaxy install -r requirements.yml)
ANSIBLE_CONFIG=ansible/ansible.cfg ansible-playbook -i <box>, -u <user> --private-key <key> \
  ansible/playbooks/safbox.yml -e @ansible/local.yml --tags safbox-site-config-ca-bundles
```

A second run changes nothing.

## Validation

`safbox-trust-1` checks that the CA roots named in the input
`trusted_roots` are in the system trust store. The input groups root
labels, as `trust list` shows them, by bundle name. The default is the
four DoD roots:

```
trusted_roots:
  dod: [DoD Root CA 3, DoD Root CA 4, DoD Root CA 5, DoD Root CA 6]
```

When the record says a bundle was skipped, the control does not check
its roots and says why it skipped them. A site that changes the list
names its roots in its [site inputs file](../reference/validation.md#site-inputs),
for both gates: `trusted_roots: {}` without the DoD bundle, or its own
bundle names and root labels.
