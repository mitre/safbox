# Tools on the box

The `template_tools` role installs each tool at a pinned version;
`safbox status` on the box prints them:

| Tool | What it is for |
|---|---|
| CINC Auditor (InSpec) | scans a system against a profile |
| SAF CLI | converts other scanners' output to the Heimdall Data Format, summarises scans, gates on thresholds |
| Ansible | `ansible-core` with the collections the Ansible Lockdown roles use, to run a hardening role against a host |
| Packer | builds machine images, the way SAFBox was built |

The box ships no profiles or hardening roles: [Scanning a host](../guides/scan-a-host.md)
shows how to fetch one and use it. To change a pin, see
[Developing SAFBox](development.md#changing-a-tool-pin).

## FIPS

Every tool must work under FIPS enforcement, since FIPS cannot be turned
off. Known gaps: CINC Auditor carries its own OpenSSL, and Packer uses
Go's crypto, so neither goes through the system FIPS provider.

## Known failure: JFrog Xray reports

Under FIPS enforcement, `saf convert jfrog_xray2hdf` fails on a JFrog
Xray report in which any finding's `id` is empty. The converter
(`@mitre/hdf-converters` 2.14.0, in SAF CLI 1.7.0) makes such a
finding's control ID from an MD5 hash, and Node.js refuses MD5 in FIPS
mode (`ERR_OSSL_EVP_UNSUPPORTED`). The SAF CLI prints the error, writes
no output file, and still exits 0, so check that the output file exists.

Reports in which every finding has an `id` convert normally. The box
offers no workaround, since re-enabling MD5 would take Node.js out of
FIPS mode: convert such a report on a host without FIPS enforcement
until the converter is fixed upstream. Heimdall's own upload is not
affected: it converts the report in the browser.
