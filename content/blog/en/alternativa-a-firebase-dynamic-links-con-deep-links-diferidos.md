---
title: "Replacing Firebase Dynamic Links with deferred deep links in Link"
description: "How to make a short link open your app on the right screen, even when the person hasn't installed it yet: Link setup, the call your app makes on first launch, and the real limits."
date: "2026-12-24"
author: "zerosoft"
tags: ["link", "deep links", "mobile apps"]
---

If your mobile app relied on Firebase Dynamic Links, you know how this ends: Google [announced the shutdown](https://firebase.google.com/support/dynamic-links-faq) and the links you handed out stop resolving. What people miss most is not the short link, which any shortener can do. It's the deferred behavior: someone taps the link without the app, goes to the store, installs it, and on first launch lands on the product they tapped instead of the home screen.

This post builds that flow in Link, zerosoft's link shortener, and says what it covers and what it doesn't.

## The three cases a link has to handle

An app link runs into three different situations:

1. **The app is installed.** The link has to open it on the right screen.
2. **The app is not installed.** The link has to send the person to the store (or the web).
3. **The app gets installed after the tap.** On first launch, the app has to find out which link brought it.

The first two are configured on the link. The third needs a call from your app, and it's what the Firebase SDK used to do for you.

## Step 1: put the app on the link

Open the link, go to **Routing**, and fill in the **Deep links** section:

- **iOS app URL**, for example `myapp://product/42`, or an `https` universal link.
- **Android app URL**, same idea.
- **Fallback** for each platform: your app's store page, or a web page.

How it behaves depends on what you enter:

- **With a custom scheme (`myapp://`)**, Link answers with a minimal page that tries to open the app. If nothing happens within a short time (the page never gets hidden because the app didn't open), it sends the visitor to the fallback. With no fallback set, it uses the link's web destination.
- **With an `https` universal link or app link**, Link redirects to that URL and lets the operating system decide between the app and the browser. There is no Link-side fallback in that case: your site handles it.

The deep link wins over web rules on its platform. An iPhone with an iOS deep link set never reaches the country rules. The full order, with rules and A/B tests, is in [one link, several destinations](/blog/un-link-varios-destinos-pais-dispositivo-ab).

A scope note: Link doesn't generate or serve the `apple-app-site-association` and `assetlinks.json` files. If you use universal links or app links, those files live on the domain that declares them, and you set them up yourself.

## Step 2: the publishable key

For the deferred case, the app needs to identify your workspace. In Link's **Conversions** settings there is a **publishable key** (it starts with `zs_pk_`). It goes inside the app, it is not an API key, and it only works for this one lookup. If it leaks or you want a new one, **Rotate key** replaces it and the old one stops working immediately, so you have to ship an app update with the new key.

## Step 3: ask on first launch

On first launch your app makes a POST:

```
POST https://zerosoft.ai/api/v1/links/track/open
Authorization: Bearer zs_pk_...
Content-Type: application/json

{ "platform": "ios", "domain": "go.yourcompany.com" }
```

`platform` is `ios` or `android`. `domain` is optional and limits the search to links on that domain. On a self-hosted instance, the base URL is your instance's.

The response when there is a match:

```json
{
  "matched": "deferred",
  "clickId": "Qh3k...",
  "link": {
    "id": "lnk_9f3ka2",
    "shortLink": "https://go.yourcompany.com/promo",
    "url": "https://yourcompany.com/product/42",
    "deepLink": "myapp://product/42",
    "protected": false
  }
}
```

Use `deepLink` to open the screen. With no match you get a 404 with `matched: null`, and you show the normal home screen.

If the app was opened by a universal link, send that link in the `deepLink` field of the body and Link resolves it directly (`matched: "deep_link"`), with no guessing.

## How matching works, and where it fails

It's worth being straight about this, because any deferred solution without an attribution SDK has the same limit. When someone taps the link on their phone, Link stores a hash of their IP and platform. When the app asks, Link looks for the most recent visit with the same hash and returns it once.

What that means:

- **We don't store the IP in the clear.** It's a hash with a server-side salt, and it's deleted after an hour. The matching window is 60 minutes.
- **It's probabilistic.** If the person taps on wifi and opens the app on mobile data, the IP changes and nothing matches. If two people share a network and tap the link around the same time, the app can receive the wrong visit. Design the landing screen so a miss is cheap: opening the wrong product is better than an error, and the home screen is always a safe exit.
- **It's consumed.** Each match is delivered once.
- **It has usage limits.** The lookup is rate limited per key and per IP, and invalid keys get blocked quickly.

Archived, expired, blocked or out-of-clicks links return nothing. A password-protected link returns only the short link, with no destination and no deep link.

## Attribution: the click id

If the link has conversion tracking on, the redirect adds `zs_id=<click id>` to the app URL. The `track/open` response also returns that `clickId`. That lets you store which click the install came from and, when the person signs up or buys, [attribute the lead or the sale to the link](/blog/que-link-trae-clientes-leads-y-ventas-por-click).

## What we don't do

- **There is no SDK.** Link doesn't ship iOS or Android SDKs. The integration is the HTTP call above, which any HTTP client can make.
- **No install attribution from the store.** We don't use the Google Play referrer or advertising identifiers. It's only the matching described above.
- **Old Firebase links don't migrate themselves.** Links you already handed out on a Firebase domain depend on Google. What you can do is create the new ones in Link on your own domain and [verify it with DNS](/blog/dominios-propios-dns-paso-a-paso), so the next move doesn't depend on anyone.

## Test checklist

1. Create a link with the iOS or Android deep link and a store fallback.
2. Uninstall the app on the test phone and tap the link from a chat or the browser.
3. Install the app (in testing, from TestFlight or an APK) and open it on the same network.
4. Check that `track/open` returns `matched: "deferred"` and that the screen opens the product.
5. Repeat with the app already installed for case 1, and on mobile data to see the no-match case.

All of this runs in the AGPL core, with your data in your own database. If your links live in a service that could shut down, read [what happens to your links when a shortener closes](/blog/que-pasa-con-tus-links-si-el-acortador-cierra).
