# Troubleshooting

## Building the template

### The console never leaves the firmware splash

The console shows "Start boot option", the VM reads about 5 MiB and then
one vCPU spins, and keystrokes do nothing. The ISO was built for a newer
microarchitecture than the host offers. The standard `x86_64` ISOs of
the RHEL 10 family require x86-64-v3 (AVX2); GRUB itself faults silently
on an older CPU. Use the `x86_64_v2` AlmaLinux ISO on such hosts and
check with `/lib64/ld-linux-x86-64.so.2 --help` on the node. It is not a
Secure Boot or CD-ROM bus problem; both were ruled out.

### The installer stops at the text-mode summary menu

The kickstart was fetched, but `/tmp/packaging.log` says "Found no
CD-ROM". The kickstart named `cdrom` as the source and the ISO's
`.discinfo` architecture line does not match what the installer reports:
AlmaLinux `x86_64_v2` ISOs say `x86_64_v2` there. The shipped kickstart
names no source, so Anaconda uses the boot media's install tree; keep it
that way.

### The guest agent appears late and sshd never listens

The install finishes, but the guest agent appears only after many
minutes. The VM is starved of entropy: a named CPU model such as
`x86-64-v2-AES` exposes no hardware random number generator, and a FIPS
system blocks host-key generation and the random seed until the kernel
generator is seeded. The Packer source attaches a virtio-rng device fed
from the host's `/dev/urandom` for this reason; keep one in any custom
source or deployment tooling.

### Stuck at the GRUB menu

The `boot_command` assumes the ISO's "Install" entry sits one line above
the default. Watch the console once, and adjust `boot_command` in your
local vars if the menu differs.

### The install never fetches the kickstart

The VM cannot reach the workstation. Set `http_interface`, and check that
nothing on the workstation firewalls the kickstart's port (8600 by
default); see
[When the VM cannot reach your workstation](../guides/proxmox/build.md#when-the-vm-cannot-reach-your-workstation).

### SSH times out after the install

The guest agent is not running, so Packer never learned the address.
Check `/root/ks-post.log` on the VM's console.

## A clone's first boot

### First boot takes a while

A clone's first boot can run a full `dnf upgrade` before `admin` can log
in, and hang on a disconnected network. Turn it off with `ciupgrade=0`;
see [First boot takes a while](../guides/deploy-a-clone.md#first-boot-takes-a-while).

### First boot failed

A failure stops first boot. `safbox status` shows `First boot: failed;
see journalctl -u safbox-firstboot.service`, and the unit is failed.
Ansible names the failed role and task in the last lines of that log (a
task that handles a password or key keeps its details hidden). The done
marker, `/var/lib/safbox/firstboot.done`, is written last, so a failed
first boot leaves none and runs again at the next boot. Every role keeps
what an earlier run made: an account, a password, a secret, a
certificate. To run it again by hand, see
[Running it again](appliance.md#running-it-again).

## Signing in

### The sign-in page does not load

Keycloak may be running without serving its realm. Run `safbox status`
and read its Keycloak readiness row; see
[Is Keycloak ready?](services.md#is-keycloak-ready).

### temp-admin's sign-in is refused

Keycloak logs every refused sign-in in its journal, with the realm, the
user name and a reason, which tells the causes below apart:

```
sudo journalctl -u keycloak.service | grep LOGIN_ERROR | tail -n 5
```

Read `realmName` (or `realmId`), `username` and `error` on each line.
The causes, most likely first:

1. The safbox realm's page. `https://keycloak.safbox.internal/` and the
   account page both lead to **Sign in to SAFBox**, where `temp-admin`
   does not exist. The log line names the `safbox` realm, with
   `error="user_not_found"`. Open
   `https://keycloak.safbox.internal/admin/master/console/` instead and
   check the page says **Sign in to Keycloak**.
2. The password was copied wrong. The log names `master` and
   `error="invalid_user_credentials"`. The value is 48 hexadecimal
   characters with no newline, so the shell prompt or a missing character
   at either end is easy to pick up. Count it:

   ```
   sudo podman secret inspect --showsecret --format '{{.SecretData}}' keycloak-bootstrap-admin-password | wc -c
   ```

   It prints `48`.
3. The secret was made again after Keycloak's first start. Keycloak
   takes the bootstrap password once, when it first makes the master
   realm, so a secret removed and made again since then holds a password
   Keycloak has never seen. The log shows `invalid_user_credentials` for
   `master`. Compare when the secret was made, or last replaced, with
   when Keycloak's database volume was made:

   ```
   sudo podman secret inspect --format '{{.CreatedAt}} {{.UpdatedAt}}' keycloak-bootstrap-admin-password
   sudo podman volume inspect --format '{{.CreatedAt}}' keycloak-db
   ```

   A secret newer than the volume does not match. Remaking the secret
   again does not help; see [Getting back in](#getting-back-in-to-the-console).
4. temp-admin was deleted or disabled. Someone made a permanent
   administrator and removed `temp-admin`, as the console's banner
   suggests. The log shows `master` with `error="user_not_found"` (or
   `user_disabled`). Sign in as that administrator instead.
5. Keycloak did not make temp-admin. It makes the user only on a start
   when the master realm has no users. Its log from the first start says
   whether it did:

   ```
   sudo journalctl -u keycloak.service | grep -i -E 'temporary admin|temp-admin' | head -n 5
   ```

   The first start logs that it created the temporary admin user
   `temp-admin`. No such line, or an error instead, means it did not, and
   the sign-in log shows `user_not_found` for `master`. The journal may
   no longer reach back to the first start; the volume's date (cause 3)
   says when that was.
6. Locked by wrong passwords. Keycloak does not lock accounts in the
   master realm unless someone turns its brute-force protection on (the
   safbox realm has it on). A locked account logs
   `error="user_temporarily_disabled"`; wait, or lift the lock as another
   master administrator.

A refusal from another machine is not a sign-in at all: the proxy
answers the console's address with `403 Forbidden` before Keycloak sees
it ([Adding a user](../guides/add-a-user.md#_2-open-the-administration-console)).

### Getting back in to the console

When the password Keycloak holds is lost (causes 3 to 5, with no other
master administrator), Keycloak's documented way is a recovery
administrator, made with `kc.sh bootstrap-admin user` while the server
is stopped, against the same database. The box has no tool for that, and
it has not been tried on a SAFBox. Making Keycloak's database anew
(removing the `keycloak-db` volume) also gives back a `temp-admin` with
the secret's current password, but it removes every user you added,
`safuser`'s changed password and any change made in the console, and
imports the safbox realm again from the file.
