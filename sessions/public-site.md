# Banglacraft public site and News & Events

## Local implementation, 25 December 2026

The unified Next.js site is ready for review. The live domains still serve their existing sites. The public homepage links to the member workflows, the association, craft resources and news. The single Shop link opens rish.bd. The public directory PDFs come from the WordPress site, independently of the private member register. The former SRO page contained a membership form and was omitted.

The merged site omits WooCommerce and its shopping policies. Legacy shop, product, category, cart, checkout and account URLs redirect to the Rish homepage without query parameters. The old policies and their association routes return HTTP 410. Historical news stays in the archive. The [portal privacy draft](portal-privacy-draft.md) is awaiting Banglacraft approval. After approval, publish the reviewed copy at /portal-privacy and link to it from the footer.

Back Office Admins manage publications at /portal/news. A Super Admin can assign the Admin role through Staff accounts. Confirm that the intended editor has this role before launch. Saving a draft removes the story and its media from public access. Imported posts use their publication dates. Set an event date and venue when the source confirms them.

The isolated preview imported 79 posts and 104 resources. Browser checks covered draft creation, publishing an edited event, public access, unpublishing and deletion. A synthetic PNG remained byte identical. Caddy validated the unified configuration.

After removing the shop, TypeScript passed. Desktop and mobile browsers showed one Rish link in English and Bangla. All 16 legacy shop and policy URL checks passed. A checkout POST redirected with HTTP 303 to the Rish homepage. A synthetic member verified their sign-in code and reached the required password change. Synthetic SSLCommerz success, failure and cancellation callbacks returned HTTP 303 to the portal payment status page. The IPN returned HTTP 200. These probes used an invalid transaction ID and created no payments.

## Import

The local archive is .migration/banglacraft.zip. Keep it outside the repository and Docker build context. It contains public posts, directories, news attachments and photographs. Review the content and check for new WordPress posts before launch. The source page copy lives in content/association.json and the legacy URL map in content/legacy.json.

Extract the archive in a private directory and run the importer against the target database after the app health endpoint has initialized the tables. The import uses a single transaction and preserves existing posts, edits and deletion records. For the production stack, copy the extracted directory to private/public-import under /opt/banglacraft-members. Use the deployed image from current-image.

```sh
export APP_IMAGE="$(cat current-image)"
docker compose exec -T app node scripts/import-public.mjs /run/banglacraft/public-import
```

## Domain cutover

1. Back up WordPress, including the WooCommerce order records and uploads, the portal database and the current Caddy and Compose settings. Review the association copy, directory dates, portal privacy notice and staff access with the client.
2. Deploy the tested image, import the archive and confirm the public pages and editor on the portal host. Preserve the working payment routes until cutover.
3. Install deploy/Caddyfile.unified as the VPS Caddyfile and set PUBLIC_DOMAIN=banglacraft.org. Remove the WordPress network and site mount from the active Compose override. Preserve the mail overlay. Recreate app, websocket and edge so the origin, gateway browser returns, certificate links and WebSocket checks agree. Ensure the root and www web DNS point to the VPS. Preserve mail records.
4. Check HTTPS, sign-in on the root domain, an old certificate URL, a legacy Bangla article URL, WebSocket updates and SSLCommerz callbacks on both hosts. Check that a legacy checkout URL with a synthetic order key opens the Rish homepage without the key and that retired policies return HTTP 410. Confirm the new domain with the payment provider. Existing sessions on the members host require a fresh sign-in.
5. Stop the WordPress stack after successful checks. Keep the backup and previous domain settings for rollback. Restore the previous Caddy, Compose and origin settings together if needed.
