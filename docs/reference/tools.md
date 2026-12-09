# Tools on the box

The `template_tools` role installs each tool at a pinned version;
`safbox status` on the box prints them:

| Tool | What it is for |
|---|---|
| CINC Auditor (InSpec) | scans a system against a profile |
| SAF CLI | converts other scanners' output to the Heimdall Data Format, summarizes scans, gates on thresholds |
| Ansible | `ansible-core` with the collections the Ansible Lockdown roles use, to run a hardening role against a host |
| Packer | builds machine images, the way SAFBox was built |

The box ships no profiles or hardening roles: [Scanning a host](../guides/scan-a-host.md)
shows how to fetch one and use it. To change a pin, see
[Developing SAFBox](development.md#changing-a-tool-pin).

## Known failure: JFrog Xray reports

`saf convert jfrog_xray2hdf` fails on a JFrog Xray report in which any
finding's `id` is empty. The converter (`@mitre/hdf-converters` 2.14.0,
in SAF CLI 1.7.0) makes such a finding's control ID from an MD5 hash,
which FIPS mode refuses (`ERR_OSSL_EVP_UNSUPPORTED`). The SAF CLI prints
the error, writes no output file, and still exits 0, so check that the
output file exists.

Reports in which every finding has an `id` convert normally. Convert
other reports on a host not in FIPS mode, or upload them to Heimdall,
which converts them in the browser.
