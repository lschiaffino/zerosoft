---
title: "Which link brings customers: leads and sales per click in Link"
description: "How to tell which short link ends in a signup and in revenue: click id, a cookie on your domain, two API calls and the Stripe connection, using Link's real code."
date: "2026-12-12"
author: "zerosoft"
tags: ["link", "conversions", "analytics"]
---

A link got 800 clicks this month. How many signed up? How many paid? Clicks answer "did they see it?". To decide where the next ad dollar or the next hour of work goes, you need to know which link brought which person. That is attribution, and in Link it takes three small pieces you can read in full.

Dub, the competitor we compare ourselves with, [recommends in its UTM guide](https://dub.co/blog/utm-guide) measuring conversions with first-party cookies and server-side events, because UTMs can overwrite the original source when used on internal links. We agree with the diagnosis. This post covers how we solve it, with steps you can copy.

## The journey in four hops

1. **Click.** Someone opens `go.yourcompany.com/promo`. Link generates a random click id and appends it to the destination as `?zs_id=<id>`.
2. **Landing.** Your site receives the visit with that parameter. A one-line script stores it for 90 days in a cookie on your own domain.
3. **Lead.** When that person signs up, your server reads the cookie and sends it to Link together with the customer id from your system.
4. **Sale.** When they pay, you report the amount with the same customer id. Link attributes it to the original click, and so to the link.

None of this sends anything from your visitors' browsers to zerosoft. The script only reads `zs_id` and stores it on your domain. It does not send anything to zerosoft and sets no third-party cookies.

## Step 1: turn on measurement for the link

The link form has the option **Track leads and sales**. With it on, every visit carries its click id to the destination. Links without it behave as always: no extra parameter.

Two warnings Link shows, worth knowing up front:

- If the link uses **cloaking** (keeping the short URL in the address bar), the destination runs inside an iframe and browsers block its cookies. Leads and sales for that link are not attributed. To measure conversions, use the normal redirect.
- If your destination rewrites or drops URL parameters before the script runs, the click id is lost. Test it once: open the link and look at the address bar.

## Step 2: paste the script on your site

In **Link settings, Conversions tab**, you will find the line ready to copy:

```html
<script src="https://zerosoft.ai/link-tracking.js" defer></script>
```

If you self-host zerosoft, use your own instance's URL. The script checks whether the visit carries `zs_id`, validates that it is 16 to 32 alphanumeric characters and saves it in a `zs_id` cookie with a 90-day `Max-Age`, `SameSite=Lax` and `Secure` when the page is served over HTTPS. In the browser, `window.zsLink.clickId()` returns the value.

One privacy note that falls on you: that cookie lives on your site, so your country's consent rules apply to your cookie notice. Check what they require in your case.

## Step 3: report the lead from your server

Create an API key with the `links:write` permission under **Settings, API keys**. Then, at signup time, send the click id and the user id:

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/lead \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"clickId":"<zs_id cookie>","eventName":"Sign up","customerExternalId":"user_123"}'
```

In a real handler the cookie travels with the signup request, so you read it server-side:

```js
app.post('/signup', async (req, res) => {
  const user = await createUser(req.body);
  const clickId = req.cookies.zs_id;
  if (clickId) {
    await fetch('https://zerosoft.ai/api/v1/links/track/lead', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.ZS_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clickId,
        eventName: 'Sign up',
        customerExternalId: user.id,
        customerEmail: user.email, // optional
      }),
    });
  }
  res.redirect('/welcome');
});
```

What Link's code guarantees, read from the implementation:

- **`customerExternalId` is required.** It is the person's id in your system, and it is what later ties sales to the lead.
- **Repeating does not duplicate.** The same customer with the same `eventName` returns the existing lead (HTTP 200) instead of creating another (201). You can retry safely.
- **The first click keeps the credit.** If the same customer returns through another link, attribution stays with the first one.
- **The event name is free** (up to 100 characters): "Sign up", "Demo request", "Trial started". If you omit it, it defaults to "Sign up".
- **If the click id does not exist in your workspace**, the response is 404 `click_not_found`. Nothing is counted and nothing leaks from another workspace.

## Step 4: report the sale

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/sale \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"customerExternalId":"user_123","amount":4900,"currency":"USD","invoiceId":"inv_1"}'
```

Three rules to avoid mistakes:

1. **The amount is in minor units**: `4900` means 49.00. It is an integer, no decimals.
2. **`invoiceId` prevents double counting.** The same invoice sent again does not add another sale. Use your real invoice or payment id.
3. **You can send `clickId` instead of `customerExternalId`** for a direct purchase with no earlier lead.

## With Stripe, skip the second call

If you charge through Stripe, the workspace connection counts paid Checkouts and paid invoices as sales, and later invoices from the same customer count too, so recurring revenue is attributed to the original link. For Link to know who each payment belongs to, pass the click id when you create the Checkout session, or set `metadata.zs_customer_id` to the same id you used on the lead. Shopify works through an order payment webhook: each store pastes its signing secret.

## What to look at afterwards

The link view and the general analytics show the lead rate, the funnel from clicks to leads to sales, revenue and the list of conversions, which you can export to CSV. A simple routine for a small team:

- **Every Monday**, look at the week's revenue per link before clicks.
- **Compare lead rate per link.** A link with few clicks and a high rate deserves more promotion. One with many clicks and zero leads usually has a destination problem, not an audience problem.
- **Combine it with destination A/B.** If a link sends traffic to two pages at 50/50, lead rate per variant tells you which converts.
- **Check country and device** of each conversion before changing a whole campaign.

A `link.lead` event is also emitted to your webhooks, handy for a Flow that posts in the sales channel every time a lead comes in from a specific link.

## What is not there yet

So this post is useful and not only promotional: Link has no partner or affiliate program with payouts, which is what Dub sells on top of conversions. Attribution is first click, with no split across several touches. If you need that today, Link does not cover it yet. It is listed as missing in Link's public parity table.

## Summary

- Turn on **Track leads and sales** only on links you care about attributing.
- Paste the script, keep the click id on your domain and send it from your server at signup.
- Send sales with an `invoiceId` and amounts in cents, or connect Stripe.
- Decide with revenue per link, not clicks.

If you need a different destination per country or an A/B test before measuring, [this post explains how to set it up](/blog/un-link-varios-destinos-pais-dispositivo-ab). For a UTM convention that does not fall apart, see [UTMs without the spreadsheet](/blog/utms-sin-planilla).
