# Trusting your CAs

The box trusts the CAs in its system trust store: the box itself, its
tools, and the Heimdall and Vulcan containers, which mount the store
read-only. Task group `safbox-site-config-ca-bundles` of the `template_os`
role puts your CA bundles there. No certificate is kept in the
repository: each bundle is downloaded by the box, or copied from your
workstation, when the role runs. The group runs early in the build, so
the package update, the tool downloads and the image pulls already use
the new store.

## DoD PKI, on by default

The DoD root and issuing CAs (DoD Root CA 3 to 6 and their subordinates)
come from DISA's public PKI library at a pinned URL, checked against a
pinned sha256 (`safbox_trust_bundle_dod`). The default list trusts them:

```
safbox_trust_bundles:
  - "{{ safbox_trust_bundle_dod }}"
```

To build or run without them, set the list to `[]` (or to your own
bundles only) in `ansible/local.yml`. The role then removes any DoD
anchor a previous run installed.

## Network at build

Every build, and every run of this group, downloads the DoD bundle from
`dl.dod.cyber.mil`, so the build VM (or the box) needs outbound HTTPS to
that host. On a network without it, give the same file as a local path:
download the zip once on a connected machine, check it with `sha256sum`
against the pin, carry it to the machine that runs Ansible, and put in
`ansible/local.yml`:

```
safbox_trust_bundles:
  - name: dod
    path: /absolute/path/to/unclass-certificates_pkcs7_DoD.zip
    sha256: "{{ safbox_trust_bundle_dod.sha256 }}"
    format: "{{ safbox_trust_bundle_dod.format }}"
    member: "{{ safbox_trust_bundle_dod.member }}"
```

The role copies it to the box and checks the same sha256, so the result
is the same as the download.

When DISA publishes a new release, the file behind the pinned URL changes
and no longer matches the pin: every build and every run of this group
fails until the pin is updated
([Developing SAFBox](../reference/development.md#updating-the-dod-bundle-pin)).
Until then, build from a local copy of the pinned release as above, or
leave the DoD bundle out.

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
trusted. A malformed entry (an unknown format or key, both or neither of
`url` and `path`, a relative `path`, two bundles with one name) is
refused before anything is fetched.

## What the role does

It writes one anchor file per certificate
(`safbox-<bundle>-<id>.pem` in `/etc/pki/ca-trust/source/anchors`), runs
`update-ca-trust`, and removes the anchors of any certificate no longer
configured, so dropping a bundle from the list untrusts it. When the
store changes on a running box, it restarts `heimdall.service` and
`vulcan.service`, which read the store when they start.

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
`trusted_roots` (by default the four DoD roots, by label, as `trust list`
shows them) are in the system trust store. A site that changes the list
names its roots in its [site inputs file](../reference/validation.md#site-inputs),
for both gates: `trusted_roots: []` without the DoD bundle, or the labels
of its own roots.
