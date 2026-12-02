# PetPal link host

The static site behind `https://<REACT_APP_AUTH_LINK_HOST>`. It serves two things:

- `/.well-known/assetlinks.json`: lets Android verify the PetPal App Link, so
  `https://<host>/reset` opens the app directly. Replace the
  `REPLACE_WITH_...` fingerprints before deploying (see
  `docs/auth-app-links.md`).
- `/reset`: a fallback page for when the link is opened outside the app (a
  computer, another phone, or before the App Link is verified). It never reads
  or forwards the `code` in the URL.

`_headers` is the Cloudflare Pages header file (JSON type for assetlinks,
no caching and no referrer for `/reset`).

## Deploy (Cloudflare Pages, free)

Dashboard: Workers & Pages > Create > Pages > Upload assets, upload this
folder's contents, then add the custom domain under Custom domains.

Or with Wrangler:

```
npx wrangler pages deploy link-host --project-name petpal-link
```

Check after deploying:

```
curl -sI https://<host>/.well-known/assetlinks.json   # 200, application/json, no redirect
curl -sI "https://<host>/reset?code=test"              # 200
```
