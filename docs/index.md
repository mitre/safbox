---
layout: home

hero:
  name: SAFBox
  text: The MITRE Security Automation Framework in a box
  tagline: Heimdall, Vulcan and the SAF command-line tools on one appliance, ready to use.
  image:
    src: /saf-logo.svg
    alt: The MITRE SAF shield
  actions:
    - theme: brand
      text: How to sign in
      link: /guides/logins
    - theme: alt
      text: Service status
      link: "#service-status"
    - theme: alt
      text: Build your own
      link: /guides/proxmox/build

features:
  - title: Heimdall
    details: View, compare and share security scan results from InSpec, CINC Auditor and the many formats the SAF CLI converts.
  - title: Vulcan
    details: Write and manage security guidance, from a STIG or SRG to the InSpec profile that tests it.
  - title: The command-line tools
    details: CINC Auditor, the SAF CLI, Ansible and Packer, installed and pinned. Fetch the profiles and hardening roles you need.
    link: /reference/tools
---

## Welcome to SAFBox

SAFBox is a virtual machine that carries the
[MITRE Security Automation Framework](https://saf.mitre.org): the tools to
harden systems, test them against security guidance, and look at the
results. The box has the RHEL 10 STIG applied to show how STIG hardening
works with SAF. Heimdall, Vulcan and the tools work without reaching the
internet; the profiles and hardening roles you run with them are fetched
when you need them (below).

## Service status

Open Heimdall and Vulcan from here: each name links to its application.

<ServiceStatus />

## What is on the box

### Heimdall

Heimdall is where results go. Upload
the JSON a scan produces (or anything the SAF CLI converts into the
Heimdall Data Format) to see each requirement, what was tested and why it
passed or failed, filter and compare scans, and export reports. This
Heimdall keeps its data on the box.

### Vulcan

Vulcan is where guidance gets written.
Start from a DISA SRG or STIG, work through each requirement with your
team, and export the result as a STIG-ready document or the skeleton of an
InSpec profile that tests it.

### The tools on the command line

Log in over SSH (or at the console) and the SAF tools are on your path:

- CINC Auditor (InSpec) scans a system against a profile.
- The SAF CLI converts other scanners' output to the Heimdall Data
  Format, summarizes scans and gates on them.
- Ansible runs a hardening role, such as an Ansible Lockdown STIG role,
  against a host.
- Packer builds machine images, the way this SAFBox was built.

The box carries the tools, not the content they run:
[Scanning a host](/guides/scan-a-host) shows how to fetch a profile, scan
a host and put the results in Heimdall.

### The `safbox` command

`safbox help` lists what the appliance itself can tell you, and
`safbox status` shows the box's tools and their versions, its services
(Heimdall, Vulcan, Keycloak and the TLS proxy), whether Keycloak is
ready for sign-ins, and whether FIPS mode is on.

## How to sign in

Heimdall and Vulcan sign in through Keycloak: choose **SAFBox** on their
sign-in page and sign in as `safuser`. Its first Keycloak password, and
every other account's, is on the [Logins](/guides/logins) page. The
desktop and the console use `safuser`'s operating-system password, a
different one; SSH takes keys only.

## More

- [Building SAFBox on Proxmox VE](/guides/proxmox/build): the build, step by step.
- [Reaching the box from another machine](/guides/reach-the-box): the names and the certificate.
- [STIG hardening](/reference/hardening): how the STIG is applied. Before
  using SAFBox on a real network, read
  [its note for auditors](/reference/hardening#using-safbox-on-a-real-network).
- [saf.mitre.org](https://saf.mitre.org): the SAF project, its tools and training.
