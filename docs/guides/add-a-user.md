# Adding a user to a running SAFBox

This guide is for a SAFBox clone that is already up, with Keycloak,
Heimdall and Vulcan running, when someone other than `safuser` needs to
sign in: a person, or a service account that uploads scan results to
Heimdall from a pipeline. The steps are:

1. Read the Keycloak administrator's password on the box.
2. Open Keycloak's administration console.
3. Add the user to the `safbox` realm.
4. Sign in once to Heimdall and Vulcan as that user, which makes the
   account in each application.
5. Add the Heimdall account to a group.
6. Make a Heimdall API key, if the user uploads from a script.

Every account and its password is in [Logins](logins.md). The examples
use the default domain, `safbox.internal`; use your `safbox_domain`
instead.

## Who is who

Keycloak has two realms on the box, and they hold different users:

- **`master`** is Keycloak's own realm, for administering Keycloak. It
  holds one user, `temp-admin`, which Keycloak made on its first start.
  Its sign-in page is titled **Sign in to Keycloak**.
- **`safbox`** is the realm Heimdall and Vulcan sign their users in
  through. It holds `safuser` and every user you add. Its sign-in page is
  titled **Sign in to SAFBox**.

`temp-admin` signs in on the master realm's page only, and the users you
add on the safbox realm's page only. Each application also has its own
local administrator, `admin@safbox.internal`, which does not exist in
Keycloak at all.

## 1. Read temp-admin's password

On the box, as an account that may use sudo (`admin`, or `safuser` with
its password):

```
sudo podman secret inspect --showsecret --format '{{.SecretData}}' keycloak-bootstrap-admin-password; echo
```

The value is 48 lower-case hexadecimal characters. It is stored with no
newline, so without the trailing `echo` the shell's prompt follows it on
the same line; copy the 48 characters only.

## 2. Open the administration console

The console and the master realm answer to the box itself only: the
proxy refuses `/admin/` and `/realms/master/` from any other address
(HTTP 403). Do not start from `https://keycloak.safbox.internal/`: that
address leads to the safbox realm's account page, where `temp-admin` does
not exist.

### On a desktop build

Open Firefox at the box's own desktop and go to:

```
https://keycloak.safbox.internal/admin/master/console/
```

The page is titled **Sign in to Keycloak**. Sign in as `temp-admin` with
the password from step 1. The console shows a banner that `temp-admin` is
a temporary administrator; see "Keeping temp-admin" below.

### On a headless build

There is no browser on the box. Use an SSH tunnel from a workstation:
`sshd` on the box connects to the proxy from `127.0.0.1`, so the proxy
treats the connection as the box's own. Connections straight to the box's
network address still get 403.

Keycloak builds its links from its fixed name, `https://keycloak.safbox.internal/`,
on port 443, and accepts the console's sign-in only back to that address.
So the tunnel must listen on the workstation's port 443, and the
workstation must resolve that name to itself while the tunnel is up:

1. On the workstation, add a hosts entry (`/etc/hosts`, or
   `C:\Windows\System32\drivers\etc\hosts`), and remove any other entry
   for `keycloak.safbox.internal`:

   ```
   127.0.0.1  keycloak.safbox.internal
   ```

2. Open the tunnel as `admin`, the box's SSH account, with a key the box
   accepts: in FIPS mode it takes ECDSA or RSA keys only, not Ed25519. On
   Linux, listening on port 443 needs root, so run it with `sudo` and name
   your key:

   ```
   sudo ssh -i ~/.ssh/id_ecdsa -N -L 127.0.0.1:443:127.0.0.1:443 admin@192.0.2.10
   ```

3. In the workstation's browser, which must trust the box's CA
   ([Trust its certificate](reach-the-box.md#trust-its-certificate)),
   open `https://keycloak.safbox.internal/admin/master/console/` and sign
   in as `temp-admin`.

When you are done, stop the tunnel and remove the hosts entry (or put
back the one that points at the box).

## 3. Add the user to the safbox realm

The console opens on the master realm. Go to the safbox realm's users,
either from the realm list at the top of the left-hand menu or at:

```
https://keycloak.safbox.internal/admin/master/console/#/safbox/users
```

Check that the page names the `safbox` realm before you add anyone: a
user added to the master realm cannot sign in to the applications, and
can administer Keycloak if it is given a role there.

Choose **Add user** and fill in:

- **Username**: the name the user signs in with, for example `jdoe` or
  `ci-upload`.
- **Email**: required. Heimdall and Vulcan find a user's account by its
  email address; Vulcan refuses a sign-in that carries none. Use an
  address of your site's, or `ci-upload@safbox.internal` for a service
  account.
- **Email verified**: on. The box does not send mail, so Keycloak cannot
  verify it, and Heimdall refuses a sign-in whose email is not verified
  ("Please verify your name and email with your identity provider before
  logging into Heimdall.").
- **First name** and **Last name**: fill both in. Heimdall shows them, and
  Keycloak asks the user for any that are empty at the first sign-in.

Choose **Create**. Then open the user's **Credentials** tab, choose
**Set password**, and type the password twice. The safbox realm asks for
15 characters or more, not the user name.

- **For a person**, leave **Temporary** on and give them the password by
  a channel your site trusts. At their first sign-in Keycloak asks for a
  new one, which only they know.
- **For a service account**, turn **Temporary** off, and keep the
  password where your site keeps secrets. It is needed once, in step 4.

Choose **Save**, and confirm. Signing in counts wrong passwords: several
in quick succession lock the account for a while (the realm's brute-force
protection), and the user's **Details** tab in the console shows the lock
and lets you lift it.

## 4. Make the accounts in Heimdall and Vulcan

Neither application has an account for the user until the user signs in
to it through Keycloak once. Heimdall cannot add the user to a group, or
make it an API key, before then.

In a browser that reaches the box ([Reaching the box from another
machine](reach-the-box.md)), as the new user:

1. Open `https://heimdall.safbox.internal/`, choose **Login with
   SAFBox**, and sign in on the **Sign in to SAFBox** page. A person
   with a temporary password sets a new one here. Heimdall makes a
   regular (not administrator) account, with the user's email, first and
   last name from Keycloak.
2. If the user works in Vulcan, open `https://vulcan.safbox.internal/`
   and sign in from its **SAFBox** tab in the same way. Vulcan makes a
   regular account, in no project yet; a project's administrator adds it to a project in
   Vulcan.
3. Sign out of both applications. For a service account, that ends its
   use of the browser.

Heimdall and Vulcan keep their accounts when the Keycloak user changes
or goes: disabling the user in Keycloak stops it signing in, but the
application accounts, and any Heimdall API key (step 6), remain until
you delete them in the application.

## 5. Add the Heimdall account to a group

A Heimdall group shares evaluations between its users. Anyone may make
a group and is its owner. Each user in a group is an **owner** or a
**member**:

| | member | owner |
|---|---|---|
| Read the group's evaluations | yes | yes |
| Add an evaluation to the group | yes | yes |
| Take an evaluation out of the group | yes | yes |
| Edit or delete an evaluation in the group | only its own | any |
| Add and remove users, change their roles | no | yes |
| Rename, delete the group, make its API keys | no | yes |

Heimdall's administrator, `admin@safbox.internal`, may do everything an
owner may in every group. A user outside the group cannot read its
evaluations, unless an evaluation is itself public.

To add the user, sign in to Heimdall as a group owner or the
administrator:

1. Open the menu under your initials (top right) and choose **Groups**.
2. To make a group, choose **Create New Group**, give it a **Group
   Name**, leave **Make Publicly Visible?** off unless every user should
   see the group, and **Save**.
3. Choose the group's **Edit** (pencil) icon. In **Add Users**, pick the
   user (by name; they appear once they have signed in, step 4). They are
   added as `member`; change the **Role** to `owner` if they should
   manage the group. A group must keep at least one owner.
4. Choose **Save**.

Make the groups here, in Heimdall. Heimdall can instead take its groups
from Keycloak at each sign-in, but the box does not turn that on: if it
is ever turned on, Heimdall removes every user from the groups made in
Heimdall at their next sign-in.

## 6. Make a Heimdall API key

An API key lets a script act in Heimdall as the user it belongs to:
upload evaluations, list them and read them. It cannot edit or delete an
evaluation, or use the group and user pages; those need a browser
sign-in. Heimdall shows a key once, when it makes it, and keeps only a
hash of it. Store it where your site keeps secrets.

| Whose key | Who makes it | How | Where its uploads go |
|---|---|---|---|
| the user's own | the user, signed in (for a service account, in the browser session of step 4, before signing out) | menu under your initials, **My Profile**, **Show API Keys**, **Add API Key**; give it a name and copy it | the user's evaluations, and the groups named at upload |
| any user's | Heimdall's administrator, who is asked for their own password | **Admin Panel**, the user's **Edit** icon, **Show API Keys**, **Add API Key** | as the user's own |
| a group's | the group's owner | the group's **Edit** dialog, **Manage API Keys**, **Add API Key** | always that group; suits a pipeline with no person behind it, which needs no Keycloak user at all |

A user who signs in through Keycloak is not asked for a password on
**My Profile**.

### Uploading with a key

Heimdall reads the key from the
`Authorization` header, after `Api-Key `. `public` is required; `groups`
is optional, a comma-separated list of the numeric ids of groups the
key's user belongs to:

```
curl -sS -H "Authorization: Api-Key $HEIMDALL_API_KEY" \
  -F "data=@results.json" -F "filename=results.json" -F "public=false" -F "groups=3" \
  https://heimdall.safbox.internal/evaluations
```

Heimdall answers `201` with the new evaluation's id. A group the user is
not in is left out without an error. Heimdall's pages do not show a
group's numeric id: in the browser, open **Groups** with the developer
tools' network tab open and read `id` in the response to `groups/my`.

## Keeping temp-admin

Keycloak keeps `temp-admin` until someone deletes it; it does not expire
or remove it on its own. The console's banner suggests making a
permanent administrator in the master realm and deleting the temporary
one. If you do, the `keycloak-bootstrap-admin-password` secret opens
nothing afterwards, and Keycloak does not make `temp-admin` again on a
restart, since it makes it only while the master realm has no users. Keep
the new administrator's password where your site keeps secrets: the box
has no other way back into the console.

## If temp-admin's sign-in is refused

See [temp-admin's sign-in is refused](../reference/troubleshooting.md#temp-admin-s-sign-in-is-refused)
in Troubleshooting.
