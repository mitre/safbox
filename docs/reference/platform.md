# Base image, disk and build host

## Base image and firmware

| | |
|---|---|
| Base | Rocky Linux 10 or AlmaLinux 10, the two RHEL 10 family distributions SAFBox is built and tested on. The packaged image uses Rocky Linux 10; AlmaLinux 10 builds from the same kickstart, STIG content and appliance layer, and only the ISO changes. The build record and `safbox status` show which distribution an image came from |
| CPU | x86-64-v3 (AVX2) for Rocky Linux 10 and AlmaLinux 10; AlmaLinux's `x86_64_v2` ISO also builds on older CPUs |
| Firmware | UEFI (OVMF, q35) with Secure Boot keys pre-enrolled. RHEL 10 deprecates legacy BIOS installation |
| FIPS | enabled at installation (`fips=1`, carried onto the installed bootloader). It cannot be turned on later on RHEL 10, and it is never turned off. Use RSA (2048 bits or more) or ECDSA SSH keys; sshd refuses Ed25519 |
| Desktop | headless by default. The `environment_group` variable selects the kickstart environment: `minimal-environment` installs from the minimal ISO; a desktop (`graphical-server-environment`) needs the DVD ISO or a reachable package mirror ([A desktop build](appliance.md#a-desktop-build)) |

## One image for each supported hypervisor

The template is built and gated on Proxmox. It carries what it needs to
boot and be customised on vSphere as well, so one sealed image can be
exported for both. Exporting it (an OVA) and moving its disk to vSphere's
PVSCSI controller are later steps; until a vSphere host proves them, the
vSphere side is untested. What is in the image for vSphere already:

- Every hypervisor's disk drivers in the initramfs. The dracut drop-in
  `/etc/dracut.conf.d/90-safbox-storage-drivers.conf` adds `ahci`,
  `nvme`, `virtio_blk`, `virtio_scsi` and `vmw_pvscsi` to every installed
  kernel's initramfs, later kernels included, so a clone on PVSCSI or
  NVMe finds its root disk. Why not a generic initramfs:
  [Design notes](design-notes.md#the-initramfs).
- Both guest agents: `qemu-guest-agent` (Proxmox) and `open-vm-tools`
  (vSphere; cloud-init's VMware datasource needs it). Each starts only
  on its own hypervisor. open-vm-tools has guest operations and
  customization scripts turned off
  ([Design notes](design-notes.md#open-vm-tools)).
- cloud-init datasources `NoCloud`, `ConfigDrive`, `VMware` and `None`
  (Packer variable `datasource_list`). Only those whose source is found
  are enabled: Proxmox's cloud-init drive or a NoCloud seed ISO, a config
  drive, or vSphere guestinfo. First boot runs the same whichever one
  supplied the configuration.
- The build record (`SAFBOX_UNPINNED_PACKAGES`) names the exact build of
  `cloud-init` and both agents, which the kickstart installs without a
  version pin.

## Partition layout

The kickstart creates separate filesystems for `/home`, `/tmp`, `/var`,
`/var/tmp`, `/var/log`, and `/var/log/audit`, as the RHEL STIG requires, plus
`/boot`, `/boot/efi`, and swap. All but the two boot partitions are logical
volumes in the volume group `vg_safbox`, which fills the rest of the disk.

| Fixed size | |
|---|---|
| `/boot/efi` | 600 MiB |
| `/boot` | 1 GiB |
| `/` | 12 GiB |
| `/tmp`, `/var/tmp`, swap | 2 GiB each |

That is about 20 GiB. The rest of the volume group is shared, and first
boot hands a larger disk out by the same shares:

| Share | Holds | On the minimum 60G disk | On a 100G disk |
|---|---|---|---|
| `/home` 40% | automation content, rootless container storage | about 16 GiB | about 32 GiB |
| `/var` 40% | container images | about 16 GiB | about 32 GiB |
| `/var/log` 10% | | about 4 GiB | about 8 GiB |
| `/var/log/audit` 10% | | about 4 GiB | about 8 GiB |

Give the disk at least 60G. To give a clone more, see
[Give it more disk](../guides/deploy-a-clone.md#give-it-more-disk).

## Build host

A Proxmox node with an x86-64-v3 CPU (AVX2, roughly 2013 or newer), room for
a 4 vCPU, 8 GiB, 60 GiB VM, and the DVD or minimal ISO on its ISO storage.
Timeouts and waits are variables; raise them on a slow host before
suspecting the pipeline.

Older x86-64-v2 hardware can build from the AlmaLinux `x86_64_v2` ISO with a
few site overrides (CPU model, and third-party packages built for v3); see
[Site overrides](../guides/proxmox/build.md#site-overrides).
