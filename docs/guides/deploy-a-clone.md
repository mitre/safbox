# Deploying a clone

This page is for when you have a sealed SAFBox template on Proxmox VE and
want a box: clone it, set its cloud-init fields, and start it. To make
the template, see [Building SAFBox on Proxmox VE](proxmox/build.md).

## Clone the sealed template

Make every box from the sealed template, never by cloning a box that has
already booted. First boot runs once on each box, so a clone of a booted
box runs none of it and keeps that box's secrets, its local CA and keys,
`safuser`'s generated password and its databases.

A full clone is unaffected when its template is deleted later; a linked
clone blocks the deletion.

## Set cloud-init before the first boot

A clone has two accounts besides root: `admin`, the key-only account for
deploying and automation, and `safuser`, the account people use day to
day ([Accounts](../reference/accounts.md)). On the clone's **Cloud-Init**
tab, or through the API, set:

- **User** (`ciuser`): leave it blank, and cloud-init makes `admin`. A
  name of your own gets the same settings; tell the validation profile
  the name ([Site inputs](../reference/accounts.md#site-inputs)).
- **SSH public key** (`sshkeys`): your key, for `admin`. First boot gives
  `safuser` the same keys. It must be a key type the box accepts (below).
- **Password** (`cipassword`, optional): `safuser`'s password, and only
  `safuser`'s; `admin` never gets one. Paste a SHA-512 crypt hash, not
  the plain password:

  ```
  openssl passwd -6        # prompts for the password, prints $6$...
  ```

  Proxmox stores a plain password as a SHA-256 hash, which the STIG
  flags, but keeps a `$6$` hash as given.

Turn off the package upgrade on first boot with `ciupgrade=0`
(qemu-server 8.1 and later); see [First boot takes a while](#first-boot-takes-a-while).

With Terraform or a cloud, set the same things in cloud-init: the
provider's SSH keys and password, or `ssh_authorized_keys` and
`password` in the user data. A full `users:` list works too; see
[A deployment's own users list](../reference/accounts.md#a-deployment-s-own-users-list).

### With no password

First boot generates `safuser`'s password and keeps it in
`/etc/safbox/safuser.env`, readable by root only. Read it as `admin`:

```
sudo cat /etc/safbox/safuser.env      # SAFUSER_PASSWORD=...
```

The file is not updated when the password changes: delete it once the
password is changed or noted.

Without an SSH key, `safuser` gets none and can log in at the console
only; first boot logs a warning.

### Key types

The box's sshd accepts only ECDSA (nistp256,
nistp384, nistp521) and RSA keys of at least 2048 bits. It refuses
Ed25519 keys ("Ed25519 keys are not allowed in FIPS mode"). Make an
accepted key:

```
ssh-keygen -t ecdsa -b 384        # or: ssh-keygen -t rsa -b 4096
```

### Changing them after the first boot

First boot runs once, so a password or key changed in cloud-init
afterwards does not reach `safuser`. Changing a cloud-init field gives
the clone a new instance ID: at the next boot cloud-init applies the keys
to `admin` again and makes new host keys, so SSH clients see a new host
key. Set `safuser`'s password as `admin` with `sudo passwd safuser`.

## Putting the box on your own domain

The box serves its applications under one domain: the start page at the
domain itself, and `heimdall.<domain>`, `vulcan.<domain>` and
`keycloak.<domain>`. It is `safbox.internal` unless you choose another
when you deploy the box. Choose it before the first boot. First boot then
sets up the names, the certificate and its local CA, single sign-on and
the administrators' sign-in names (`admin@<domain>`) for it.

### With cloud-init user data

With Terraform, a cloud, or anything else that takes cloud-init user
data, add:

```yaml
write_files:
  - path: /etc/safbox/deploy.yml
    content: |
      domain: lab.example.org
```

The name must be a DNS name of two or more labels, such as
`lab.example.org`, not an IP address. First boot stops with a message in
`journalctl -u safbox-firstboot` if it is not, or if the file holds any
other setting. Correct the file and reboot.

### On Proxmox VE

The Cloud-Init tab has no field for user data. Either:

- Put the same lines in a snippet and attach it as vendor data. The
  storage needs the Snippets content type, and the file goes on the node,
  for example as `/var/lib/vz/snippets/safbox-domain.yml`:

  ```yaml
  #cloud-config
  write_files:
    - path: /etc/safbox/deploy.yml
      content: |
        domain: lab.example.org
  ```

  ```
  qm set <vmid> --cicustom vendor=local:snippets/safbox-domain.yml
  ```

  Vendor data keeps the Cloud-Init tab's user, key and password.
- Or deploy with the default, and once first boot is done, before anyone
  uses the box, run as `admin`:

  ```
  safbox domain lab.example.org
  ```

  It writes the new names, makes a new local CA and certificate for
  them, points single sign-on at them and restarts the services. The
  administrators keep signing in as `admin@safbox.internal`.
  `safbox domain --help` says when it refuses: for example when the proxy
  serves a certificate of your own
  ([Putting your own certificates on a running SAFBox](own-certificates.md)).

### Then

- Point your DNS at the box for the domain and its three names (a
  wildcard record `*.lab.example.org` covers the three), or add them to
  each client's hosts file ([Reaching the box](reach-the-box.md)).
- Import the box's local CA on the clients
  ([Trust its certificate](reach-the-box.md#trust-its-certificate)). It
  signs only names under your domain.
- The validation profile needs no setting: it reads the box's domain.

To see the box's domain:

```
sudo cat /etc/safbox/domain
```

## Give it more disk

A clone's disk starts at the template's size. To give it more, resize
the disk after cloning and before the first start: the disk's **Resize**
action in the GUI, or through the API:

```
curl -sS ${PROXMOX_CA_FILE:+--cacert "$PROXMOX_CA_FILE"} -K <(printf 'header = "Authorization: PVEAPIToken=%s=%s"\n' "$PROXMOX_USERNAME" "$PROXMOX_TOKEN") \
  -X PUT --data-urlencode disk=scsi0 --data-urlencode size=+20G \
  "$PROXMOX_URL/nodes/<node>/qemu/<clone-vmid>/resize"
```

First boot grows the partition and shares the new space between `/home`,
`/var`, `/var/log` and `/var/log/audit`, 40/40/10/10
([Partition layout](../reference/platform.md#partition-layout)). It logs
each step (`journalctl -u safbox-firstboot`).

To grow a box that has already booted, enlarge its disk, then run the
same step again as root:

```
sudo env ANSIBLE_CONFIG=/usr/local/lib/safbox/firstboot/ansible.cfg \
  ansible-playbook -c local -i localhost, /usr/local/lib/safbox/firstboot/firstboot.yml --tags grow_disk
```

It adds only the space not yet in use, so running it twice is harmless.
Nothing shrinks: XFS cannot. For a smaller disk, build a template with a
smaller `vm_disk_size`.

## First boot takes a while

SSH answers before first boot has finished: the secrets, the
certificate, the Heimdall and Vulcan pods and the TLS proxy come later.
`safbox status` shows the services and whether Keycloak is ready.

Proxmox's cloud-init user data sets `package_upgrade: true` by default,
so a clone's first boot can run a full `dnf upgrade` first. On a small
host that is five minutes or more before `admin` can log in, and on a
disconnected network it hangs. Pass `ciupgrade=0`, and patch the box
deliberately instead.

## Then sign in

[Logins](logins.md) lists every account, where it signs in and where its
first password is. From another machine, see
[Reaching the box from another machine](reach-the-box.md).
