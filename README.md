# SAFBox

[![static](https://github.com/mitre/safbox/actions/workflows/static.yml/badge.svg)](https://github.com/mitre/safbox/actions/workflows/static.yml)

SAF in a box: a pre-built virtual machine image carrying the MITRE Security
Automation Framework toolchain, ready to deploy into a network as an
assessment and hardening appliance, or to explore the SAF tools without
setting anything up.

What's inside:

- Heimdall and Vulcan, hosted as podman Quadlet services
- CINC Auditor, the SAF CLI, Packer, and Ansible (ansible-core with the
  collections the Ansible Lockdown roles use)
- No validation profiles or hardening roles: fetch the MITRE baseline or
  Lockdown role you need on the box
  ([Scanning a host](docs/guides/scan-a-host.md))
- A RHEL 10 family base (the packaged image uses Rocky Linux 10; AlmaLinux 10
  builds the same way) in FIPS mode, with the DISA RHEL 10 STIG applied to
  show how STIG hardening works with SAF

SAFBox is not fully hardened off-the-shelf, and cannot be, because hardening needs to be
tailored to each environment it is deployed in. Before using it on a real
network, look at
the box's own scan results in its Heimdall to see which STIG settings are
in place and which are not
([STIG hardening](docs/reference/hardening.md#using-safbox-on-a-real-network)).
The VM has no disk encryption of its own, because a template that boots
unattended would share its key with every copy: keep it on encrypted
storage.

The design is recorded in [docs/adrs/0001-safbox-appliance-pipeline.md](docs/adrs/0001-safbox-appliance-pipeline.md).

## Two ways to use it

- **Deploy the image.** See
  [Deploying a clone](docs/guides/deploy-a-clone.md).
- **Build the image.** Follow the
  [Proxmox build guide](docs/guides/proxmox/build.md); the
  [reference pages](docs/reference/platform.md) describe the result. The build is
  Packer for the OS install and Ansible for everything that makes it a SAFBox,
  so the Ansible layer also works on a machine you already have.

## Status

The install layer builds a RHEL 10 family template on Proxmox,
and the appliance foundation (platform, first-boot framework, seal,
outside-in validation) turns it into a sealed SAFBox base.
Every push runs the static suite and secret scan in CI (see
[Developing SAFBox](docs/reference/development.md)).

## Licenses

SAFBox is licensed as described in [LICENSE.md](LICENSE.md). The software it
bundles keeps its own licenses:

| Component | License |
|---|---|
| Heimdall, Vulcan, SAF CLI (MITRE) | Apache License 2.0 |
| Keycloak | Apache License 2.0 |
| Bouncy Castle FIPS jars (used by Keycloak) | Bouncy Castle License (MIT) |
| MITRE RHEL 10 STIG baseline profile | Apache License 2.0 |
| CINC Auditor | Apache License 2.0 |
| podman | Apache License 2.0 |
| ansible-core, ansible.posix, community.general, community.crypto | GNU GPL v3 or later |
| Ansible Lockdown RHEL10-STIG role | MIT |
| Node.js | MIT |
| VitePress (the documentation site's runtime) | MIT |
| nginx | BSD 2-Clause |
| PostgreSQL | PostgreSQL Licence |
| Rocky Linux / AlmaLinux | their distributions' licenses |
| Container base images of Heimdall, Vulcan, Keycloak and the TLS proxy | Red Hat Universal Base Image (UBI) 9 End User License Agreement, which allows redistribution |
| Container image of the three databases (sclorg PostgreSQL 18 on CentOS Stream 9) | the free-software licenses of its CentOS Stream packages (PostgreSQL Licence, OpenSSL's Apache License 2.0, GPL and others), which allow redistribution |

**HashiCorp Packer is the one source-available component**, under the
Business Source License 1.1 (licensor IBM). Its Additional Use Grant
permits production use except offering Packer to third parties as a hosted or embedded product that
competes with the licensor's paid versions. SAFBox is free, is not a
Packer service, and ships the unmodified binary with its license at
`/usr/local/share/licenses/packer/LICENSE.txt`. A distributor who does not
want to ship BSL software sets `safbox_tools_packer: false`; the image then
contains no Packer. Re-check the license on every Packer version bump.

Some components carry more than one license: community.crypto has files
under Apache-2.0, BSD-2-Clause, BSD-3-Clause and PSF-2.0 beside its GPL;
the SAF CLI's npm dependencies keep their own licenses, each in its
package under `/usr/local/lib/saf-cli/node_modules`; each Ansible collection
carries its license files in its install directory.
