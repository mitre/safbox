# The appliance layer

## Roles

The build's playbook, `ansible/playbooks/safbox.yml`, runs the `template_`
roles in this order; the first-boot play runs the `clone_` roles on each
clone (below).

| Role | Runs | What it does |
|---|---|---|
| `template_os` | build | the OS contract (base packages and services, firewall, podman and its registry policy, the persistent journal), the desktop, the site's CA bundles, the package update, the first-boot play and its unit, the `safbox` command, the login greeting, `safuser`'s packages |
| `template_tools` | build | CINC Auditor, the SAF CLI, ansible-core with the Lockdown collections, Packer |
| `template_services` | build | Heimdall, Vulcan and Keycloak pods, the TLS proxy, the start page's status, Firefox's policy |
| `template_hardening` | build, last | the RHEL 10 STIG through Ansible Lockdown, and the STIG settings SAFBox applies itself |
| `template_seal` | build, its own play | build record, scan results, scrub, delete the build user |
| `clone_grow_disk` | first boot | hands a clone's larger disk to the growing volumes |
| `clone_accounts` | first boot | settles `admin` and makes `safuser` |
| `clone_domain` | build, first boot, and `safbox domain` | every file that names the box's domain |
| `clone_secrets` | first boot | the services' secrets as podman secrets |
| `clone_proxy_tls` | first boot, and daily with `--tags renew` | the local CA, the proxy's certificate, trust, renewal |
| `clone_heimdall_admin` | its own unit, at every boot after Heimdall is up | changes Heimdall's administrator password from its throwaway value |
| `clone_heimdall_scans` | its own unit, after Heimdall is up | imports the build-gate scans into Heimdall |
| `clone_heimdall_upload` | its own unit, after Heimdall is up | Heimdall's upload account and its API key |

## Choosing what the appliance layer does

Every task group in the `template_os`, `template_tools` and
`template_services` roles is a block tagged `safbox-<area>-<name>`, in
the style of Ansible Lockdown. The `template_os` role keeps the tags of
the areas it is made of (`platform`, `site-config`, `base`). A group a
site may turn off has a switch `safbox_<area>_<name>` (default on, a
hyphen in the tag for each underscore in the switch: tag
`safbox-site-config-ca-bundles`, switch `safbox_site_config_ca_bundles`);
the switches and a one-line description of each are listed in
`ansible/group_vars/all/main.yml`. The groups the box cannot work without
have a tag and no switch: they always run. A `safbox_<area>_*` variable
that file does not define, such as a misspelled switch in
`ansible/local.yml`, fails the build before any task runs.

| Tag | Switch | What it does |
|---|---|---|
| `safbox-platform-packages` | none | base packages and services |
| `safbox-platform-firewall` | none | the firewall allows the base services |
| `safbox-platform-containers` | none | podman, Quadlet, the registry policy, containers read the host's trust store |
| `safbox-platform-journal` | `safbox_platform_journal` | the journal kept on disk |
| `safbox-platform-desktop` | `safbox_platform_desktop` | the desktop (also needs `safbox_desktop_enabled`) |
| `safbox-site-config-ca-bundles` | `safbox_site_config_ca_bundles` | the site's CA bundles in the trust store |
| `safbox-base-update` | `safbox_base_update` | update every installed package |
| `safbox-base-firstboot` | none | the first-boot play and its unit |
| `safbox-base-command` | none | the `safbox` command |
| `safbox-base-greeting` | `safbox_base_greeting` | the SAF login greeting |
| `safbox-base-safuser` | `safbox_base_safuser` | `safuser`, made at first boot |
| `safbox-base-admin` | `safbox_base_admin` | `admin` settled at first boot |
| `safbox-tools-cinc-auditor` | `safbox_tools_cinc_auditor` | CINC Auditor |
| `safbox-tools-saf-cli` | `safbox_tools_saf_cli` | the SAF CLI |
| `safbox-tools-ansible` | none | Ansible and the Lockdown collections; first boot runs on it |
| `safbox-tools-packer` | `safbox_tools_packer` | Packer |
| `safbox-services-heimdall` | `safbox_services_heimdall` | Heimdall |
| `safbox-services-vulcan` | `safbox_services_vulcan` | Vulcan |
| `safbox-services-proxy` | `safbox_services_proxy` | the TLS proxy |
| `safbox-services-firefox` | `safbox_services_firefox` | Firefox's policy (desktop builds) |
| `safbox-services-keycloak` | `safbox_services_keycloak` | Keycloak |
| `safbox-hardening-stig` | `safbox_hardening_stig` | the RHEL 10 STIG |

- Turn a group off for every build by setting its switch to `false` in
  `ansible/local.yml` ([Site overrides](../guides/proxmox/build.md#site-overrides)).
- The switches take effect when a template is built. Switching a group
  off and applying the roles again to a box that already has it does not
  undo it: no task removes a service's units, image or secrets, and
  nothing reconfigures the services left on to match (the proxy
  certificate keeps the names first boot gave it). To drop a service,
  build a new template without it.
- When you switch a tool or service off, drop it from the profile's
  `expected_tools` or `expected_services` input in a
  [site inputs file](validation.md#site-inputs); its controls are then
  Not Applicable.
- Run or skip groups for one invocation with `--tags` / `--skip-tags`,
  for example against an existing host, from the repository root:
  `ANSIBLE_CONFIG=ansible/ansible.cfg ansible-playbook -i <host>, -u <user> ansible/playbooks/safbox.yml -e @ansible/local.yml --tags safbox-site-config-ca-bundles`
- The `template_seal` role's groups are tagged (`safbox-seal-<n>`) but
  have no switch: a partially sealed image carries build identity, so the
  seal runs whole. The one exception is the development seal
  (`seal = false`), which stops before the final group and marks the
  template `unsealed`.

Three switches have a caveat:

- `safbox_hardening_stig` is a troubleshooting lever, not a deployment
  choice: switching it off tells whether a fault comes from the STIG, and
  a box built without it fails validation.
- `safbox_tools_packer: false` suits a distributor who does not want to
  ship Packer's Business Source License; see the license note in the
  [README](https://github.com/mitre/safbox#licenses). Ansible has no
  switch: first boot is an Ansible play run by the box's own ansible-core
  and collections.
- `safbox_services_vulcan: false` runs Heimdall alone on a host short of
  memory; the proxy then serves Heimdall only and closes Vulcan's port.

## First boot

Everything that must differ between two boxes made from one template (the
`safuser` account and its password, each service's secrets, the proxy's
certificate) is made on each clone's first boot, never at build.
`safbox-firstboot.service` runs once, after cloud-init has applied the
instance's users and keys, and before the services start. It runs the
first-boot play locally with the box's own ansible-core, offline:

```
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml
```

The play is `ansible/playbooks/firstboot.yml` in this repository, and
its roles are the `clone_` roles; the `template_os` role installs them in
`/usr/local/lib/safbox/firstboot/`, with `vars.yml`, which holds what the
build decided (the shared paths and the switches that pick the roles).
The image carries none of the build's `template_` roles. The roles run
in this order, each with its tag:

| Role | Tag | Runs when |
|---|---|---|
| `clone_grow_disk` | `grow_disk` | always: it hands a clone's larger disk to the growing volumes ([Give it more disk](../guides/deploy-a-clone.md#give-it-more-disk)) |
| `clone_accounts` | `accounts` (`admin`, `safuser` for one account) | `admin` with `safbox_base_admin`, `safuser` with `safbox_base_safuser` ([Accounts](accounts.md)) |
| `clone_domain` | `domain` | always: every file that names the box's domain, for the domain chosen at deployment ([Putting the box on your own domain](../guides/deploy-a-clone.md#putting-the-box-on-your-own-domain)) |
| `clone_secrets` | `secrets` | any of `safbox_services_heimdall`, `safbox_services_vulcan` and `safbox_services_keycloak`: the services' secrets as podman secrets ([What first boot makes](services.md#what-first-boot-makes)) |
| `clone_proxy_tls` | `proxy_tls` | `safbox_services_proxy`: the proxy's certificate |

### Its log

`journalctl -u safbox-firstboot` shows each role and task with its time.
Tasks that handle a password or a key are `no_log`, so their values
never reach the journal. The play writes the done marker,
`/var/lib/safbox/firstboot.done`, as its last task; a failed first boot
leaves none and runs again at the next boot
([First boot failed](troubleshooting.md#first-boot-failed)).

### Running it again

On a box whose first boot is done, as root (neither run writes the
marker):

```
export ANSIBLE_CONFIG=/usr/local/lib/safbox/firstboot/ansible.cfg
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml -e firstboot_rerun=true
ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml --tags proxy_tls
```

The first runs every role, the second only the tagged ones; any run with
`--tags` ignores the marker and writes none. After a full run, start the
services (`systemctl start heimdall.service vulcan.service
safbox-proxy.service`) or reboot. Every role keeps what an earlier run
made.

Five more tags run parts that are not first boot:

- `domain-change`: moving the box to another domain, which
  `safbox domain <name>` runs
  ([Putting the box on your own domain](../guides/deploy-a-clone.md#putting-the-box-on-your-own-domain)).

- `renew`: the renewal of the proxy's certificate
  ([Renewal](services.md#renewal)).
- `heimdall-admin`: the change of Heimdall's administrator password from
  its throwaway value, which `safbox-heimdall-admin.service` runs at every
  boot ([Heimdall's administrator](services.md#heimdall-s-administrator)).
- `heimdall-upload`: Heimdall's upload account and its API key, which
  `safbox-heimdall-upload.service` makes once
  ([Heimdall's upload account](services.md#heimdall-s-upload-account)).
- `heimdall-scans`: the import of the build's scan results into Heimdall,
  which `safbox-heimdall-scans.service` runs once
  ([The build's scan results](services.md#the-build-s-scan-results-in-heimdall)).

### After first boot

`safbox-aide-init.service` makes the AIDE database once first boot is
done, so it describes the box with everything first boot made
([Hardening](hardening.md#settings-safbox-applies-itself)). The dotfiles
new accounts start with get their STIG modes at build, in `/etc/skel`.
A preset file, `/etc/systemd/system-preset/50-safbox.preset`, keeps every
SAFBox unit enabled through the clone's systemd *First Boot*, which
would otherwise reset units to the distribution's presets.

## Package updates

The kickstart installs from the ISO's own repository. Task group
`safbox-base-update` (switch `safbox_base_update`, on by default) then
updates every installed package from the configured repositories, on
every playbook run: the build and any later run against a deployed box.

- It runs `dnf` for every package (`name: '*'`, `state: latest`), which
  can install new kernels, dependencies and replacements. Packages the
  STIG removes stay out through the `excludepkgs` line in
  `/etc/dnf/dnf.conf`.
- It runs in the `template_os` role after the site's CA bundles (so they
  are trusted when the repositories are fetched), and before the tools,
  services and hardening, which therefore install and harden on the
  updated system.
- It reboots only when the update needs it (`dnf needs-restarting -r`:
  the kernel or a core library such as glibc, systemd or OpenSSL was
  updated), and the play continues once SSH is back. A run with nothing
  to update neither changes nor reboots.
- An air-gapped site whose box cannot reach any repository switches it
  off: `safbox_base_update: false` in `ansible/local.yml`, or
  `--skip-tags safbox-base-update` for one run.

## A desktop build

The image is headless by default. The RHEL 10 STIG allows a graphical
interface only where one is a documented requirement, so a desktop is a
site decision. How to build one, and reach its console, is in
[Reaching the console](../guides/proxmox/desktop.md#build-it-with-the-desktop).
What `safbox_desktop_enabled: true` changes:

- Task group `safbox-platform-desktop` installs GNOME (the "Server with
  GUI" environment group), enables the display manager, and makes the
  box boot to the graphical login.
- The same switch approves the GUI to the Lockdown role
  (`rhel10stig_gui`, `rhel10stig_gui_approved`) and stops it removing gdm
  (`RHEL-10-200080`). Lockdown then applies the STIG's GUI rules itself:
  dconf locks and no automatic login. Its graphical banner task fails and
  is switched off (`rhel10stig_700020: false`).
- `excludepkgs=tuned` goes in `/etc/dnf/dnf.conf`: the GNOME group pulls
  in tuned, which the STIG removes (RHEL-10-200040), and without the
  exclusion every run would reinstall it and the hardening remove it
  again.
- The desktop carries the SAF wallpapers, the SAF logo on the login
  screen and as the default profile picture, the "SAF Navy" terminal
  palette, and Firefox in the dash. All are defaults a user can change;
  none is a lock or a change to GNOME's own theme files. The terminal
  palette reaches accounts made after the build, through `/etc/skel`.
- The console is fixed at 1920x1080 (`template_os_desktop_console_mode`),
  in `/etc/xdg/monitors.xml`, which the SPICE client scales to its window
  ([why](design-notes.md#the-desktop-s-console-size)). A user who picks
  another size in **Settings → Displays** keeps it in
  `~/.config/monitors.xml`.
- Optionally, `environment_group = "graphical-server-environment"` in the
  Packer variables installs GNOME from the DVD ISO during the install
  instead of from the mirrors afterwards. Without the Ansible switch the
  hardening would remove it again.

With the desktop inputs in the site inputs file, SV-280950 requires gdm
instead of forbidding it, and SV-281297 is Not Applicable. Neither is a
deviation. The tracked thresholds apply unchanged.
