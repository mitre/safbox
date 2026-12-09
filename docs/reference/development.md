# Developing SAFBox

## Checks

SAFBox is checked with standard linters and with the real build and its
gates:

- `tests/ansible/lint.sh`: yamllint, ansible-lint, the playbook syntax
  check, shellcheck, `tests/packer/validate.sh` and `cinc-auditor check`
  on the three profiles. No target host needed.
- `tests/packer/validate.sh`: `packer fmt`, `packer init` and a full
  `packer validate` with the example variables, then one bad and one good
  value for each variable rule.
- `tests/kickstart/ks-lint.sh`: renders the kickstart template and checks
  it against the RHEL 10 kickstart grammar with pykickstart.
- `tests/ansible/idempotence.sh`: runs `playbooks/safbox.yml` twice
  against a booted build VM or clone; the second run must change nothing
  (see [The idempotence check](#the-idempotence-check)). The first run on
  a fresh clone still changes these, by design or upstream:
  - the downloads in `/var/tmp` (the CA bundles, CINC Auditor, Packer and
    the Keycloak build context with its jars): the seal empties
    `/var/tmp`, so they are fetched again;
  - RHEL-10-200532 Setup Connections and its firewalld reload: Lockdown
    binds the clone's own interface (cloud-init names it `eth0`) into the
    drop zone, which is the default zone already;
  - RHEL-10-400240 group ACL and RHEL-10-600170 `.bashrc` PATH on
    `/home/admin` and `/home/safuser`: first boot creates both accounts
    from `/etc/skel` after the template was hardened;
  - desktop only, RHEL-10-600020 on `gnome-initial-setup` and `pipewire`:
    Lockdown's user task recreates their missing homes under `/run`
    (a Lockdown defect).
- The pre-commit hooks: gitleaks, whitespace and YAML checks, shellcheck,
  `packer fmt` and the kickstart lint.
- The build and its gates: `scripts/build.sh` scans the VM before sealing
  it, and clones run the release gate (see
  [How SAFBox is validated](validation.md)). However a run ends, the build
  deletes its key and fails if the API token reached Packer's debug log.

## The idempotence check

`tests/ansible/idempotence.sh [ansible-playbook args...]` runs
`playbooks/safbox.yml` twice against one box and fails if the second run
changes anything. It proves the playbook settles: once it has run on a box
made from the template, running it again changes nothing. It needs:

- A box of its own: a fresh clone of the template, not the release clone,
  since the first run may change it. Make one without the release gate,
  and delete it afterwards:

  ```
  SAFBOX_SKIP_VALIDATE=1 scripts/clone-and-ssh.sh <template-vmid> <clone-vmid> --keep
  ```

  That stops before the wait for first boot, so wait for it before the
  first run:

  ```
  ssh -i .build/clone_key -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
    admin@<clone-ip> systemctl is-system-running --wait
  ```
- `SAFBOX_HOST` (the clone's address, printed as `clone IP:`),
  `SAFBOX_USER` (`admin`, who has passwordless sudo) and `SAFBOX_KEY`
  (`.build/clone_key`). Without all three the script skips with exit
  code 2.
- The pinned roles and collections. The build's own install, in
  `.build/run/galaxy/`, is replaced by the next build, so install a copy
  from the repository root; `--force` replaces one from an older pin:

  ```
  ansible-galaxy role install --force -r ansible/requirements.yml -p .build/cache/idem-galaxy/roles
  ansible-galaxy collection install --force -r ansible/requirements.yml -p .build/cache/idem-galaxy/collections
  export ANSIBLE_ROLES_PATH=$PWD/.build/cache/idem-galaxy/roles:$PWD/ansible/roles
  export ANSIBLE_COLLECTIONS_PATH=$PWD/.build/cache/idem-galaxy/collections
  ```

- Arguments, which go to both runs. The script runs the playbook from
  `ansible/`, so give file paths in full:
  - `-e template_services_site_src=$PWD/.build/run/site/`, the
    documentation site `scripts/build.sh` built from the same tree (the
    next build replaces it, so if one will run, copy it first to a
    git-ignored place such as `.build/cache/idem-site-<variant>/`, give
    that path, and remove the copy afterwards).
    Without it the play looks for `site/.vitepress/dist/` and stops.
  - On a desktop clone, also `-e @$PWD/ansible/local.yml`, the file that
    sets `safbox_desktop_enabled: true`.
- If the runner's SSH client config can't be read or used, add
  `-F /dev/null` to the first-boot `ssh` command above, and set
  `ANSIBLE_SSH_ARGS='-F /dev/null -o ControlMaster=auto -o ControlPersist=60s'`,
  which replaces `ssh_args` in `ansible/ansible.cfg`.

## Release checklist

A change that touches the box is done, and an image is ready to publish,
only when both variants pass these steps, built from one tree with the
shipped defaults:

1. Run `tests/ansible/lint.sh` and `pre-commit run --all-files`.
2. Build the headless template with `scripts/build.sh`, with no
   `safbox_desktop_enabled` in `ansible/local.yml` (the build loads that
   file whenever it exists), then the desktop template as the [desktop guide](../guides/proxmox/desktop.md) says
   (`safbox_desktop_enabled: true` in `ansible/local.yml`, the desktop
   inputs file named to the build gate in `packer/local.auto.pkrvars.hcl`
   or with `-var build_gate_site_inputs_file=verify/local/inputs.yml`). Build one after the other: each
   build replaces `.build/run/`, so copy the headless build's
   `.build/run/site/` aside for its idempotence check (step 6) before the
   desktop build starts. Each build's gate, the safbox profile and
   the STIG overlay against their `build` thresholds, must pass. Once
   the desktop lane is done, remove its `ansible/local.yml` and
   `verify/local/` files: left in place, they make the next headless
   build a desktop one.
3. Run the release gate on a clone of each template:
   `scripts/clone-and-ssh.sh <template-vmid> <clone-vmid> --keep`, with
   `SAFBOX_SITE_INPUTS` naming the desktop inputs file for the desktop
   clone. It runs `scripts/validate.sh --client`: both box profiles and
   the client profile, against their `release` thresholds. All must pass.
   If the gate fails with `Permission denied @ rb_sysopen -
   /etc/ssh/ssh_config`, the runner's SSH config can't be read: set
   `SAFBOX_SSH_CONFIG=/dev/null`.
4. Check that the STIG failures match [Known failures](hardening.md#known-failures).
   For each overlay results file, from both build gates and both release
   gates, list the failed controls:

   ```
   jq -r '.profiles[].controls[] | select(any(.results[]; .status == "failed")) | .id' \
     .build/validate-<label>-safbox-rhel10-stig-overlay-<time>.json | sort -u
   ```

   Every ID listed must be in the table, and every row the table says
   fails in that gate must be listed. A difference means updating the
   table and the comments in the STIG thresholds; a new choice not to
   meet a requirement is the owner's decision.
5. On each release clone, `systemctl --failed` lists no units.
6. Run [the idempotence check](#the-idempotence-check) on a separate fresh
   clone of each template. The second run must report `changed=0`.
7. Afterwards, keep the two new templates and the two release clones, on
   which sign-in is checked by hand, until the next release replaces
   them. Delete the idempotence clones with `scripts/delete-vm.sh`, and,
   once the new ones pass, the previous release's templates and clones
   that nobody is still using. A
   failed build keeps its VM for diagnosis; delete it once the cause is
   known. Scan results stay in `.build/` and are never committed.

## Working on the build

### Where a build keeps its files

`scripts/build.sh` keeps its files in `.build/run/` (mode 0700), which the
next build empties first, and prints the log's path as its first line
(`build log: .../build.log`). One build at a time per checkout: a second
build started from the same checkout empties the first one's directory.

| File | Kept after the build |
|---|---|
| `build.log`, everything the build printed | yes |
| `packer-debug.log`, Packer's full debug log, checked for the API token when the build ends, however it ends, Ctrl-C included (a build whose debug log holds the token exits 2 and says so). A SIGKILL skips that check and leaves the build key; delete it yourself | yes |
| `build_key`, `build_key.pub`, the ephemeral key pair | after a successful build, no; after a failed or interrupted one, yes |
| `galaxy/`, the build's install of `ansible/requirements.yml` | yes |
| `site/`, the documentation site the box serves | yes |
| `scans/`, the build gate's results, which the seal installs in the template | yes |

### The clone test

`scripts/clone-and-ssh.sh` clones the template into the pool, sets its
memory to 8 GiB (a deployed box uses under 3 GiB), injects a cloud-init
user (`admin`, or `SAFBOX_CLONE_USER`, which a site inputs file must then
name as `admin_user`) with its RSA build key and any extra keys, boots
it, learns its address from the guest agent, checks FIPS mode and the
host name, waits for the boot to finish, logs in as `safuser` with the
same key, then runs `scripts/validate.sh --client` against it.

SSH answers well before first boot has finished, and a scan that starts
too early fails the services' controls. So the script first waits, over
SSH, on `systemctl is-system-running --wait`:

- `running`: the scan starts.
- `degraded`: the boot finished with failed units. They are listed, then
  the scan starts and judges the services itself. A fresh clone usually
  ends here: a podman healthcheck that fails while its container is still
  starting leaves a failed transient unit.
- No answer within `SAFBOX_READY_TIMEOUT` seconds (default 600; raise it
  on a slow host): the run fails without a scan and lists the jobs still
  queued. An SSH failure while waiting is reported as such.

A switched-off service has no units, so it neither holds up the wait nor
fails it. `SAFBOX_SKIP_VALIDATE=1` stops after the SSH check, before the
wait.

The script destroys only a VM it created: each run writes a unique run ID
into the clone's description and refuses to delete any VM whose
description does not carry it, so an existing VM with the same number is
never touched.

The script gives `admin` its build key (`.build/clone_key`, or
`SAFBOX_SSH_KEY`), then every `*.pub` file in `.build/keys/`, then every
file named in `SAFBOX_EXTRA_SSH_KEYS` (colon-separated), and refuses a
key the box would not accept before it makes the clone. `.build/` is the
one in the checkout the script runs from: run from a git worktree, it
uses that worktree's `.build/` and makes a new build key there, so point
`SAFBOX_SSH_KEY` and `SAFBOX_EXTRA_SSH_KEYS` at the main checkout's
files.

### Changing a tool pin

Each tool's version is pinned in `ansible/group_vars/all/main.yml`. To
change one, update the version there (and, for a downloaded artifact,
its sha256) and the matching expected-version input in
`verify/inputs/pins.yml`. A site that overrides a pin in
`ansible/local.yml` sets the matching input in its site inputs file, for
example `packer_version: <version>`. CINC Auditor's control compares the
version only, so a different build of the same version (the el9 release
on x86-64-v2 hardware) needs no input. The SAF CLI and its dependencies
install from a committed npm lockfile, and each Ansible collection from
its git repository at the commit its release tag names. After changing a
tool, try it on a FIPS-mode build VM or clone.

### Updating the DoD bundle pin

DISA replaces the file behind the pinned URL with each release, so the
download stops matching the pin. Builds then skip the DoD bundle with a
warning until the pin is updated. The comment above
`safbox_trust_bundle_dod` in `ansible/group_vars/all/main.yml` gives the
steps: check DISA's signed manifest inside the zip, then set the version,
sha256 and member. If the roots change, update the `dod` labels of the
safbox profile's `trusted_roots` input too.

### Recording a new STIG deviation

A new choice not to meet a STIG requirement, or a new site deviation,
is recorded in three places: switch the Lockdown rule off in
`ansible/group_vars/all/main.yml` with a one-line reason, add the control
to [Known failures](hardening.md#known-failures), and name it in the
comments of the STIG thresholds.

The reasons behind the build's design (the upstream compose mapping,
secrets as environment variables, container image choices) are in
[Design notes](design-notes.md).

## Continuous integration

`.github/workflows/static.yml` runs on every push and pull request on
GitHub-hosted runners. It needs no hypervisor and no credentials.

One job, **static checks**, runs in order:

- gitleaks over the full history with `.gitleaks.toml`, which adds rules
  for Proxmox API token secrets to the defaults;
- `pre-commit run --all-files`;
- `tests/ansible/lint.sh`;
- the documentation site's build.

Every input is pinned: actions by commit SHA, gitleaks and CINC Auditor by
version and sha256, the SAF CLI from the appliance's own lockfile, the
Packer CLI by version (its plugins by `packer/build.pkr.hcl`), the Python
tools in `tests/requirements.txt`, and
the pre-commit hooks by commit SHA. To run the same suite locally, install
`tests/requirements.txt` into a virtual environment, or run the workflow
under [act](https://github.com/nektos/act).

## Workstation tools for contributors

Besides the build tools in the [Proxmox build guide](../guides/proxmox/build.md#prerequisites):

- `pipx install pykickstart` for the kickstart lint. The versions the
  static suite is verified with are pinned in `tests/requirements.txt`
- `pre-commit install` after cloning. It installs two hooks: at each commit
  the fast checks (gitleaks on the staged changes, shellcheck, packer fmt,
  kickstart lint), and at each push the rest of the static suite (gitleaks
  over the whole history, `tests/ansible/lint.sh`, and the documentation
  site's build when `docs/` or `site/` changed), so a push fails here before
  it fails in CI. The push hook needs the tools in `tests/requirements.txt`
  on the `PATH` (activate their virtual environment) and Node.js for the
  site. A finding that is not a secret goes in `.gitleaksignore` by its
  fingerprint, with a comment saying what the value is. If you also use beads, `bd init` sets `core.hooksPath`
  to `.beads/hooks` and `pre-commit install` refuses to run. Unset the
  option, install, set it back, and append a chain to the beads shim:

  ```
  git config --unset core.hooksPath && pre-commit install && git config core.hooksPath "$PWD/.beads/hooks"
  cat >> .beads/hooks/pre-commit <<'EOF'
  if [ -x "$(git rev-parse --show-toplevel)/.git/hooks/pre-commit" ]; then
    "$(git rev-parse --show-toplevel)/.git/hooks/pre-commit" "$@" || exit $?
  fi
  EOF
  cat >> .beads/hooks/pre-push <<'EOF'
  if [ -x "$(git rev-parse --show-toplevel)/.git/hooks/pre-push" ]; then
    "$(git rev-parse --show-toplevel)/.git/hooks/pre-push" "$@" || exit $?
  fi
  EOF
  ```

  Prove it with a staged file containing a fake AWS key: the commit must be
  refused.
