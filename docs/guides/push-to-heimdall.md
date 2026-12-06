# Push data to Heimdall over the API

This guide sets up a pipeline, or any script, to upload scan results to
Heimdall on a running SAFBox. The steps are:

1. Add a service account to Keycloak's `safbox` realm.
2. Sign in to Heimdall once as that account and make its API key.
3. Put the account in the Heimdall group its uploads go to.
4. Upload evaluations with the key.

The examples use the default domain, `safbox.internal`; use your
`safbox_domain` instead.

## Why a separate account

An API key acts in Heimdall as the user it belongs to: its uploads are
that user's evaluations, and it reads what that user may read. A key a
person makes uploads as that person, with all of their access. A service
account, used by the pipeline only, keeps the pipeline's uploads and
access apart from any one person's, in the groups you give it.

If no person needs to sign in as the pipeline at all, a group's API key
is another way: see [Other keys](#other-keys).

## Add the service account in Keycloak

Open Keycloak's administration console and the safbox realm's users as
in [Adding a user](add-a-user.md), steps 1 to 3. Choose **Add user** and
fill in:

- **Username**: for example `ci-upload`.
- **Email**: required, for example `ci-upload@safbox.internal`; it need
  not be real. Heimdall finds the account by its email address.
- **Email verified**: on, with no **Verify Email** under **Required user
  actions**. The box sends no mail, and Heimdall refuses a sign-in whose
  email is not verified.
- **First name** and **Last name**: fill both in, for example `CI` and
  `Upload`, so Keycloak does not ask for them at the sign-in.

Choose **Create**. On the **Credentials** tab choose **Set password**,
type a password of 15 characters or more, turn **Temporary** off, and
**Save**. Keep the password where your site keeps secrets; it is needed
once, in the next step.

## Sign in once and make the API key

Heimdall has no account for the user until it signs in through Keycloak
once, and cannot give it a key or a group before then. In a browser that
reaches the box ([Reaching the box from another
machine](reach-the-box.md)):

1. Open `https://heimdall.safbox.internal/`, choose **Login with
   SAFBox**, and sign in as the service account on the **Sign in to
   SAFBox** page. Heimdall makes a regular (not administrator) account.
2. Open the menu under the initials (top right), **My Profile**, **Show
   API Keys**, **Add API Key**. Give the key a name and copy it. A user
   who signs in through Keycloak is not asked for a password here.
3. Sign out. That ends the service account's use of the browser.

Heimdall shows a key once, when it makes it, and keeps only a hash of
it. Store it where your site keeps secrets; the examples below read it
from `HEIMDALL_API_KEY`.

The key can upload evaluations, list them and read them. It cannot edit
or delete an evaluation, or use the group and user pages; those need a
browser sign-in.

## Put the account in a group

A Heimdall group shares evaluations between its users. Add the service
account to the group its uploads are for, as a `member`, as in [Add the
Heimdall account to a group](add-a-user.md#_5-add-the-heimdall-account-to-a-group).

An upload names its groups by their numeric id, which Heimdall's pages
do not show. To find it, open **Groups** in the browser with the
developer tools' network tab open, and read `id` in the response to
`groups/my`.

## Upload an evaluation

Heimdall reads the key from the `Authorization` header, after
`Api-Key `. `public` is required; `groups` is optional, a
comma-separated list of the ids of groups the key's user belongs to:

```
curl -sS -H "Authorization: Api-Key $HEIMDALL_API_KEY" \
  -F "data=@results.json" -F "filename=results.json" -F "public=false" -F "groups=3" \
  https://heimdall.safbox.internal/evaluations
```

Heimdall answers `201` with the new evaluation's id. A group the user is
not in is left out without an error.

## List evaluations

Listing needs paging parameters; without them Heimdall answers `500`.
`--globoff` stops curl reading the brackets as a range:

```
curl -sS --globoff -H "Authorization: Api-Key $HEIMDALL_API_KEY" \
  'https://heimdall.safbox.internal/evaluations?offset=0&limit=10&order[]=createdAt&order[]=DESC'
```

## Other keys

| Whose key | Who makes it | How | Where its uploads go |
|---|---|---|---|
| the user's own | the user, signed in | menu under the initials, **My Profile**, **Show API Keys**, **Add API Key** | the user's evaluations, and the groups named at upload |
| any user's | Heimdall's administrator, who is asked for their own password | **Admin Panel**, the user's **Edit** icon, **Show API Keys**, **Add API Key** | as the user's own |
| a group's | the group's owner | the group's **Edit** dialog, **Manage API Keys**, **Add API Key** | always that group; suits a pipeline with no person behind it, which needs no Keycloak user at all |

Disabling the service account in Keycloak stops it signing in, but its
Heimdall account and API keys remain until you delete them in Heimdall.
