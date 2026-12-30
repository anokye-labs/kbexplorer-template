# Sign-in helper

Finishes "Sign in with GitHub" for KBX sites. The page sends the code it got from GitHub, the helper adds the GitHub App's secret, and GitHub's token goes back to the page. The helper stores and logs nothing.

It exists because GitHub needs the app's secret for this step and doesn't accept the call from a page on another site. GitHub's [plan to lift that for browser-only pages](https://github.com/github/roadmap/issues/1153) is paused. If it ships, this folder can go.

## 1. Register the GitHub App

In the organization's settings, open **Developer settings**, then **GitHub Apps**, then **New GitHub App**.

| Setting | Value |
| --- | --- |
| Callback URL | The site's full address, such as `https://anokye-labs.github.io/kbexplorer-template/`. Add one for each site. |
| Expire user authorization tokens | On. The helper refuses tokens that never expire. |
| Request user authorization during installation | Off |
| Webhook | Off |
| Repository permissions, all read-only | Contents, Issues, Pull requests, Metadata |

Then create a client secret, and install the app on every repository the site shows. A signed-in reader sees only what both they and the app can open.

## 2. Deploy the helper

`wrangler.jsonc` is for Cloudflare Workers. Set `GITHUB_CLIENT_ID` and `SITES` in it. If another Worker in the account uses rate limits, also change `namespace_id` to a number none of them use. Then run this from this folder:

```bash
npx wrangler deploy
npx wrangler secret put GITHUB_CLIENT_SECRET
```

The second command asks for the secret. Never put the secret in a file. Until it is set, the helper answers `not_configured`.

`handleSignIn` in `worker.mjs` uses only the standard `Request`, `Response` and `fetch`, so another host needs only a small entry file that calls it.

## Which pages are trusted

A browser tells the helper only the origin of the page that calls it, such as `https://anokye-labs.github.io`. So every page on a listed site's origin is trusted, including other projects on the same github.io address. `SITES` limits where GitHub sends readers back to, not which of those pages can call. A site that needs to be kept apart from its neighbors needs its own domain.

The list only holds back browsers. Any other program can claim a listed origin, though it gains nothing without a reader's unused code and `code_verifier`. To protect GitHub from repeated calls, one network address can ask 30 times a minute. Cloudflare counts this separately and approximately in each of its locations, and refused calls still count toward the account's request quota. On another host, set up its own limit.

## The endpoint

`POST /token` with JSON:

| Field | Value |
| --- | --- |
| `code` | The code GitHub added to the callback address |
| `code_verifier` | The PKCE value the page created before it sent the reader to GitHub |
| `redirect_uri` | The site's address, exactly as listed in `SITES` |

A successful answer holds `access_token` and `expires_in` (seconds). GitHub's refresh token is dropped, because it would last for months after the reader leaves.

| Status | `error` | Meaning |
| --- | --- | --- |
| 400 | `invalid_request` | A field is missing |
| 400 | `sign_in_expired` | GitHub no longer accepts the code. Start sign-in again. |
| 403 | `site_not_allowed` | The page's origin or the return address isn't in `SITES` |
| 404, 405 | `not_found`, `method_not_allowed` | Wrong address or method |
| 429 | `too_many_requests` | Too many tries from this network address. Wait a minute. |
| 500 | `not_configured` | A setting is missing or wrong, or the app's tokens don't expire |
| 503 | `unavailable` | The limit couldn't be checked. Try again. |
| 502 | `github_unavailable`, `github_refused` | GitHub didn't answer, or refused for another reason, such as a wrong secret |

The page checks the `state` value itself before it calls the helper.
