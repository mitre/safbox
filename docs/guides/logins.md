# Logins

Every account a person uses on a running SAFBox, where it signs in, and
where its first password comes from. The URLs use the default domain,
`safbox.internal`; use your box's domain instead
(`sudo cat /etc/safbox/domain`). The administrators sign in as `admin@`
the domain the box first booted with, which stays so after a later
`safbox domain`.

## Apps

| Account | For | Sign in at | First password | Read it with |
|---|---|---|---|---|
| `safuser` | Heimdall and Vulcan, through single sign-on | **Login with SAFBox** in Heimdall, the **SAFBox** tab in Vulcan; its account page is `https://keycloak.safbox.internal/realms/safbox/account/` | first boot: podman secret `keycloak-safuser-password` | (2) |
| `temp-admin` | administering Keycloak: adding users | `https://keycloak.safbox.internal/admin/master/console/`, from the box's own browser only | first boot: podman secret `keycloak-bootstrap-admin-password` | (3) |
| `admin@safbox.internal` (Heimdall local login only) | Heimdall's administrator, and the way in while Keycloak is down | Heimdall's own sign-in form at `https://heimdall.safbox.internal/` | first boot: podman secret `heimdall-admin-password` | (4) |
| `admin@safbox.internal` | Vulcan's administrator, and the way in while Keycloak is down | Vulcan's own sign-in form at `https://vulcan.safbox.internal/` (not the **SAFBox** tab) | first boot: podman secret `vulcan-admin-password` | (5) |
| `ci-upload@safbox.internal` (API key only) | pipelines uploading to Heimdall ([Push data to Heimdall](push-to-heimdall.md)) | no sign-in: its API key, in the `Authorization` header | after first boot: podman secret `heimdall-upload-api-key` (the key, not a password) | (6) |
| a user you add | a person or a pipeline using Heimdall and Vulcan | as `safuser` above | the one you set in the console | |

## Operating system

| Account | For | Sign in at | First password | Read it with |
|---|---|---|---|---|
| `safuser` | using the tools day to day | the console or desktop login screen; SSH as `safuser@<box>` with your key | the one set at deployment ([Deploying a clone](deploy-a-clone.md#set-cloud-init-before-the-first-boot)), or one first boot generates | (1) |
| `admin` | deploying, automation, reading the secrets below | SSH as `admin@<box>` with the deployment's key | none: key only | |

## Reading the first passwords

Run these on the box as `admin`, or as `safuser` with its password:

```
sudo cat /etc/safbox/safuser.env                                                                       # (1) only when first boot generated it
sudo podman secret inspect --showsecret --format '{{.SecretData}}' keycloak-safuser-password; echo           # (2)
sudo podman secret inspect --showsecret --format '{{.SecretData}}' keycloak-bootstrap-admin-password; echo   # (3)
sudo podman secret inspect --showsecret --format '{{.SecretData}}' heimdall-admin-password; echo             # (4)
sudo podman secret inspect --showsecret --format '{{.SecretData}}' vulcan-admin-password; echo               # (5)
sudo podman secret inspect --showsecret --format '{{.SecretData}}' heimdall-upload-api-key; echo             # (6)
```

The secrets are stored with no newline, so the `echo` keeps the shell's
prompt off the value. Each secret keeps the first password only: it does
not change when the password does.

## Where people trip

- **Two `safuser` passwords.** The operating-system password (desktop,
  console, `sudo`) and the Keycloak password (Heimdall, Vulcan) are
  different.
- **temp-admin is in the master realm.** Open
  `https://keycloak.safbox.internal/admin/master/console/`. The root URL,
  `https://keycloak.safbox.internal/`, leads to the `safbox` realm, where
  `temp-admin` does not exist. From any other machine the console answers
  `403 Forbidden`; [Adding a user](add-a-user.md#_2-open-the-administration-console)
  shows a way in on a headless box.
- **The first sign-in asks for a new password.** Keycloak does this for
  `safuser` (15 characters or more, not the user name), and Heimdall for
  its administrator.
- **Heimdall needs a verified email.** For a user you add, fill in
  **Email** (any address; it need not be real) and turn **Email verified**
  on, with no **Verify Email** under **Required user actions**: the box
  sends no mail, and Heimdall refuses a sign-in whose email is not
  verified.
- **Three wrong OS passwords lock `safuser`** until `admin` runs
  `sudo faillock --user safuser --reset`.
- **SSH takes keys only**, and only ECDSA or RSA keys: the box is in FIPS
  mode and refuses Ed25519.
- **From another machine**, point the box's names at its address and
  trust its CA: [Reaching the box from another machine](reach-the-box.md).

## Changing a password

- Keycloak (`safuser`, or a user you added): open the account page,
  `https://keycloak.safbox.internal/realms/safbox/account/`, sign in, and
  choose **Account security**, then **Signing in**, then **Update**
  beside **Password**.
- Operating system: `passwd` as `safuser`, or `sudo passwd safuser` as
  `admin`.

## More

- [Adding a user](add-a-user.md): a Keycloak user for a person, and
  their Heimdall group.
- [Push data to Heimdall over the API](push-to-heimdall.md): the upload
  account and its API key for a pipeline.
- [Deploying a clone](deploy-a-clone.md): setting the accounts at
  deployment.
- [Accounts](../reference/accounts.md): `admin` and `safuser` in detail,
  and password expiry.
