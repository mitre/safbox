# Scanning a host

The box carries the tools, not the content they run: no STIG profiles
and no hardening roles are installed. Fetch the profile you need, scan a
host with CINC Auditor, and look at the results in Heimdall. Log in to
the box over SSH or at the console as `safuser`
([Logins](logins.md)); the tools are on its path.

The example scans a RHEL 9 host against MITRE's RHEL 9 STIG baseline.
Replace `<tag>` with the release you want, and `<user>`, `<host>` and
`<key>` with an account on the target that may use sudo, its address and
its SSH key.

## 1. Fetch the profile

Pin it to a release:

```
git clone --branch <tag> https://github.com/mitre/redhat-enterprise-linux-9-stig-baseline
```

## 2. Scan the host

```
cinc-auditor exec redhat-enterprise-linux-9-stig-baseline -t ssh://<user>@<host> -i <key> --sudo \
  --reporter cli json:rhel9-stig.json
```

`cli` prints the results in the terminal; `json:rhel9-stig.json` writes
them to a file Heimdall reads.

## 3. Look at the results

`saf view summary -i rhel9-stig.json` summarises the scan in the
terminal. For the full picture, upload the file to Heimdall: open
`https://heimdall.safbox.internal/`, sign in, and upload `rhel9-stig.json`.
Heimdall shows each requirement, what was tested and why it passed or
failed.

To upload from a script or a pipeline instead, use a Heimdall API key:
[Make a Heimdall API key](add-a-user.md#_6-make-a-heimdall-api-key).

## 4. Gate on the results (optional)

`saf validate threshold` passes or fails a scan against a threshold file
you write, for example a minimum compliance or no failed CAT I controls:

```
saf validate threshold -i rhel9-stig.json -T threshold.yml
```

## Other scanners' results

`saf convert` turns other scanners' output into the Heimdall Data Format,
which Heimdall loads. One known failure: see the JFrog Xray note in
[Tools on the box](../reference/tools.md#known-failure-jfrog-xray-reports).

## Hardening the host

To harden the host after the scan, fetch a hardening role, such as
Ansible Lockdown's RHEL 9 STIG role, pinned to a release:

```
ansible-galaxy role install -p roles git+https://github.com/ansible-lockdown/RHEL9-STIG.git,<tag>
```

The role installs into `roles/`; run it with `ansible-playbook` from a
playbook that names it, against the same host. The collections Lockdown
roles use are installed on the box. Scan again afterwards to see what
changed.
