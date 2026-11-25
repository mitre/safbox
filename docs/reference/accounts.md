# Accounts

A deployed SAFBox has two operating-system accounts besides root.
Neither is in the template: cloud-init makes `admin` and first boot makes
`safuser` on each clone, and the seal checks that no `safuser` account or
password hash is left in the template. How to set them at deployment is
in [Deploying a clone](../guides/deploy-a-clone.md); the Keycloak and
application accounts are in [Logins](../guides/logins.md).

| Account | Made by | For | Logs in with | Password | sudo |
| --- | --- | --- | --- | --- | --- |
| `admin` | cloud-init, as its default user; first boot settles it (task group `safbox-base-admin`) | deploying and automation: Ansible, the release gate, recovering `safuser` | the deployer's SSH key only | none, ever | passwordless |
| `safuser` | first boot (task group `safbox-base-safuser`) | using the tools day to day, at the console, over SSH and on the desktop | the deployer's SSH key, or its password at the console and on the desktop | the deployer's, or one first boot generates; it expires and can be locked out | asks for its password |

SSH never accepts passwords (`PasswordAuthentication no`); a password is
for the console and the desktop.

## admin

`admin` is the account the deployer's automation uses, and the one that
repairs `safuser`. A deployment that leaves cloud-init's user name unset
gets `admin`, not the distribution's `rocky` or `cloud-user`; one that
names its user otherwise gets that name with the same settings, and
tells the safbox profile the name ([Site inputs](#site-inputs)).

- It has no password. cloud-init creates it locked and never gives it the
  deployment's password, which is `safuser`'s. If a deployment's own users
  list gives it one anyway, first boot removes it.
- It never expires while it has no password: `sudo chage -l admin` shows
  "Password expires: never". If anyone gives it a password, the STIG's 60
  days apply from then, and after day 60 its key login over SSH without a
  terminal fails until the password is changed.
- It cannot be locked out: SSH key login and passwordless sudo run no
  password check, so a pam_faillock lock stops neither.
- It is not on the desktop's login screen, which lists only `safuser`.
- Its passwordless sudo is a deviation from the STIG, kept because
  Ansible and the gates escalate through it unattended; see
  [Known failures](hardening.md#known-failures).

## safuser

### Its password

The password a deployment gives cloud-init is `safuser`'s and only
`safuser`'s, as an `openssl passwd -6` hash
([Deploying a clone](../guides/deploy-a-clone.md#set-cloud-init-before-the-first-boot)).
It is not expired when it is set, so the first login does not force a
change.

With no password given (cloud-init's `RANDOM` counts as none), first
boot generates one that meets the box's password policy (the STIG's 15
characters and four character classes) and keeps it in
`/etc/safbox/safuser.env`, readable by root only
([With no password](../guides/deploy-a-clone.md#with-no-password)).

### It expires

`safuser`'s password must be changed within 60 days of being set, and 35
days after it expires the account is disabled. When it has expired, the
next console or desktop login, or SSH login with a terminal, asks for the
old password and a new one; an SSH login without a terminal (`scp`,
`ssh safuser@box command`) fails until then. Once the account is
disabled, every login is refused, its SSH key included, until `admin`
sets a new password.

### It can be locked out

Three wrong passwords within 15 minutes lock `safuser`, and the lock
holds until an administrator releases it; it does not time out.

### What admin does

Over SSH as `admin`:

```
sudo passwd safuser                     # set a new password (the quality policy applies)
sudo faillock --user safuser            # show failed attempts and whether it is locked
sudo faillock --user safuser --reset    # release the lock
sudo chage -l safuser                   # when the password expires
```

`safuser` changes its own password with `passwd`.

## A deployment's own users list

Off Proxmox (Terraform, a cloud), the usual practice is a full user data
`users:` list. List `default` in it, so cloud-init still makes `admin`,
and define `safuser` there if you want to set its password and keys
yourself:

```yaml
#cloud-config
users:
  - default
  - name: safuser
    lock_passwd: false
    passwd: $6$...                # openssl passwd -6
    ssh_authorized_keys: [ecdsa-sha2-nistp384 AAAA...]
ssh_authorized_keys: [ecdsa-sha2-nistp384 AAAA...]   # admin's
```

First boot then keeps the password and keys `safuser` already has. A
password counts only when it is usable: cloud-init locks a users-list
password unless the entry sets `lock_passwd: false`, and a locked one
counts as none, so `safuser` gets the top-level `password` or a
generated one. Without `set_passwords`, cloud-init ignores `chpasswd`
and `ssh_pwauth`; set passwords in the `users:` entries.

## Site inputs

A cloud-init user named something other than `admin` (including
`SAFBOX_CLONE_USER` for `scripts/clone-and-ssh.sh`) is given to the
safbox profile as its `admin_user` input in the
[site inputs file](validation.md#site-inputs). A site that switches
`safbox_base_safuser` off sets the profile's `safuser` input to `false`,
and `safbox-accounts-3` is then Not Applicable. The STIG overlay lists
the accounts SAFBox creates, `admin` and `safuser`, as its
`user_accounts` input (SV-281199, no unauthorized accounts); a site with
other accounts, or another cloud-init user name, sets that input to its
own list in the same file. Keep `safbox_base_admin` on: without it,
`admin`'s key login ends when its password ages out.
