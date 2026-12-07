# Push data to Heimdall over the API

This guide sets up a pipeline, or any script, to upload scan results to
Heimdall on a running SAFBox. The box already has an account for this:
first boot makes it, with an API key, once Heimdall is up. The steps are:

1. Read the key.
2. Upload evaluations with it.

The examples use the default domain, `safbox.internal`; use your box's
domain instead (`sudo cat /etc/safbox/domain`).

## The upload account

`ci-upload@safbox.internal` is a local Heimdall account, a plain user (not
an administrator), made for pipelines. Its uploads are its own
evaluations, apart from any person's. It is a member of the Heimdall
group `pipelines`, so a pipeline can share what it uploads with the
people in that group. Nobody signs in as it: its password was used once
to make it and kept nowhere.

`safbox-heimdall-upload.service` makes the account, the group and the
key, signed in as Heimdall's administrator with the password first boot
made. It does this once, soon after the first boot. If someone changed
the administrator's password before it ran, it fails
(`journalctl -u safbox-heimdall-upload`), and you make an account and
key by hand ([Another account](#another-account)).

## 1. Read the key

On the box, as `admin`:

```
sudo podman secret inspect --showsecret --format '{{.SecretData}}' heimdall-upload-api-key; echo
```

Store it where your site keeps secrets; the examples below read it from
`HEIMDALL_API_KEY`. Heimdall keeps only a hash of it, so the secret is
the one copy on the box.

The key can upload evaluations, list them and read them. It cannot edit
or delete an evaluation, or use the group and user pages; those need a
browser sign-in.

For a new key (one that leaked, say), as root:

```
podman secret rm heimdall-upload-api-key
systemctl start safbox-heimdall-upload.service
```

The service makes a new key for the same account. The old key keeps
working until Heimdall's administrator deletes it: **Admin Panel**, the
account's **Edit** icon, **Show API Keys**.

## 2. Upload an evaluation

Heimdall reads the key from the `Authorization` header, after
`Api-Key `. `public` is required; `groups` is optional, a
comma-separated list of the ids of groups the key's user belongs to:

```
curl -sS -H "Authorization: Api-Key $HEIMDALL_API_KEY" \
  -F "data=@results.json" -F "filename=results.json" -F "public=false" -F "groups=1" \
  https://heimdall.safbox.internal/evaluations
```

Heimdall answers `201` with the new evaluation's id. A group the user is
not in is left out without an error.

An upload names its groups by their numeric id, which Heimdall's pages
do not show. To find the `pipelines` group's, open **Groups** in the
browser with the developer tools' network tab open, and read `id` in the
response to `groups` (as the administrator) or `groups/my`. On a new box
it is usually `1`. To share evaluations with people, add them to the
group as in [Add the Heimdall account to a group](add-a-user.md#_5-add-the-heimdall-account-to-a-group).

## List evaluations

Listing needs paging parameters; without them Heimdall answers `500`.
`--globoff` stops curl reading the brackets as a range:

```
curl -sS --globoff -H "Authorization: Api-Key $HEIMDALL_API_KEY" \
  'https://heimdall.safbox.internal/evaluations?offset=0&limit=10&order[]=createdAt&order[]=DESC'
```

## Another account

For a second pipeline with its own account, or when the service could
not make the first one:

1. Sign in to Heimdall as its administrator (`admin@<domain>`,
   [Logins](logins.md)).
2. **Admin Panel**, **Add User**: a local user with an email such as
   `ci-other@safbox.internal` (it need not be real) and a password of 15
   characters or more with upper and lower case letters, digits and a
   symbol.
3. The new user's **Edit** icon, **Show API Keys**, **Add API Key**.
   Heimdall asks for the administrator's own password, and shows the key
   once: copy it.
4. Put the account in a group as in
   [Add the Heimdall account to a group](add-a-user.md#_5-add-the-heimdall-account-to-a-group).

| Whose key | Who makes it | How | Where its uploads go |
|---|---|---|---|
| the user's own | the user, signed in | menu under the initials, **My Profile**, **Show API Keys**, **Add API Key** | the user's evaluations, and the groups named at upload |
| any user's | Heimdall's administrator, who is asked for their own password | **Admin Panel**, the user's **Edit** icon, **Show API Keys**, **Add API Key** | as the user's own |
| a group's | the group's owner | the group's **Edit** dialog, **Manage API Keys**, **Add API Key** | always that group; it can upload but not list what it uploaded |

Every key stops working when the box's `heimdall-api-key-secret` is
replaced ([Replacing a secret](../reference/services.md#replacing-a-secret)).
