---
title: "zerosoft CRM vs HubSpot: what each does today"
description: "HubSpot vs zerosoft CRM, reviewed December 2026: where HubSpot wins, what zerosoft does today (e-signature, payments, calling, AI) and who should pick which."
date: "2026-10-05"
updated: "2026-12-29"
author: "zerosoft"
tags: ["crm", "hubspot", "comparison"]
---

HubSpot is a marketing, sales, service and content platform with a CRM in the middle, built over almost two decades by a large company. zerosoft CRM is a sales CRM: contacts, companies, deals, leads and tickets, with email, calls, quotes and reports around them. This post says where HubSpot wins, what zerosoft CRM does today, and who should pick which.

The first version is from October. We reviewed it on December 29, 2026 against the code and the [CRM parity table](/products/crm), because several things we listed as missing have shipped since: e-signature and payment on quotes, browser calling, AI summaries and an assistant, an audit log, field-level permissions and a HubSpot sync.

## The short version

- **Stay on HubSpot** if marketing runs through your CRM (bulk campaigns, landing pages, nurture flows based on site behavior), if you depend on its integrations marketplace, if your reps sell from the phone app, or if you model your business with custom objects that need pipelines and workflows.
- **Look at zerosoft CRM** if you use the pipeline, records, sales email and calls, quotes and reports, you pay for seats you don't use, and you'd rather own the database, the API and the code.

## Where HubSpot is still ahead

**Marketing.** Bulk email campaigns, landing pages, nurture flows and segmentation by web behavior. zerosoft CRM has no marketing module: it has capture forms, lead scoring and one-to-one sales sequences.

**Integrations.** HubSpot has a large marketplace of third-party apps. We have Slack, Zoom, Stripe, Zapier and Make built in, a REST API, webhooks, and Flow, which connects to the rest of the suite and to any HTTP API. There's no directory of third-party apps.

**Mobile apps.** HubSpot has native apps on the App Store and Google Play. zerosoft CRM installs as a web app (PWA) on iOS and Android, views you already opened work offline, and lists and the deal board turn into cards on a phone, but there's no app in the stores.

**Email.** HubSpot has connected Gmail and Outlook for years. Connecting Gmail to zerosoft needs Google to verify the app for the read and send scopes; until then only test users can connect. The Outlook and Microsoft 365 connection is new and we haven't run it against real accounts yet.

**Custom objects and automation.** zerosoft lets you create up to 20 custom objects, with record pages, tables, associations, import and API, but not yet pipelines, lists, workflows or reports on them. Workflows are built as a list of steps, with no visual canvas.

**Recorded meetings.** Calls and meetings on the timeline get an AI summary and next steps, but our bot that joins to record only works in Google Meet; Zoom and Teams aren't supported yet.

**Maturity.** Years of use by thousands of companies, a partner network and compliance paperwork. Features don't replace that.

## What zerosoft CRM does today

**Records and associations.** Contacts, companies, deals, leads and tickets, each with a timeline and tasks. A contact can belong to several companies, with labels (decision maker, billing, champion) and a primary one. Company hierarchies, duplicate detection and merge, a recycle bin, custom fields, tags and per-property history.

**Pipelines.** Multiple pipelines with your own stages and probabilities, required fields per stage, rules against skipping stages, a table and a kanban board, won or lost with a reason, and a flag for stalled deals. More in [keeping the board honest](/blog/higiene-del-pipeline).

**Email and calls.** Send from your Gmail in the timeline, inbox sync that files threads on the right contact, templates and snippets with variables, open and click tracking, and sequences that stop on reply, booking or unsubscribe. Browser calling through Twilio (you bring the account and the minutes), with optional recording with a notice, transcription and a summary on the timeline.

**Products and quotes.** A catalog with SKU, tax and recurrence; line items on each deal; multiple currencies. Quotes have a public page where the customer signs (typed name and drawn signature, with a downloadable audit certificate) and pays through Stripe Checkout; once paid, the quote is marked paid and the deal won.

**Capture and qualification.** Multi-step forms with conditional fields, UTMs, CAPTCHA and an owner by answer or round-robin. Up to 10 lead scores with property, activity and email rules.

**AI.** With AI enabled: email drafts, summaries of contacts, companies and deals, an assistant that searches and proposes changes that only apply when you confirm, and agents that fill in company and contact data or write the first prospecting email. Every change and every email goes through your review.

**Teams and permissions.** Nested teams, view, edit and delete permissions per object (all, own, or team), custom properties that are read-only or hidden per team, quotas, and an audit log of exports, imports, deletes and settings changes. SSO through SAML and SCIM are in the Enterprise edition (the `/ee` folder, under a license separate from the AGPL).

**Workflows and reports.** Workflows for contacts, companies, deals and tickets with 22 triggers, branches and waits. Funnel, forecast, source, owner and activity reports, cross-object reports, and dashboards built from widgets. Recipes in [CRM workflows that create follow-up tasks](/blog/workflows-crm-tareas-de-seguimiento) and [the weekly review](/blog/revision-semanal-del-crm).

**Import, export and API.** Direct migration from HubSpot through its API (records, activities, associations, properties and lists), CSV import with presets for HubSpot and other CRMs, and export to Excel, CSV or JSON. A REST API at `/api/v1/crm/*` with scoped keys, documented at [/docs](/docs).

**The rest of the suite.** Every Cal booking creates the contact and logs the meeting, and WhatsApp chats in Inbox and Lines create contacts and show on their record.

## Pricing

HubSpot sells hubs by tier and by seat, with some products priced by marketing contacts. The numbers change often, so check their pricing page. If you're choosing between HubSpot and Zoho, we compared [their plans, limits and data export](/blog/zoho-crm-vs-hubspot).

zerosoft CRM costs $0 to self-host under AGPLv3, with every core feature. On zerosoft Cloud there's a free tier, then usage pricing (emails, storage). Seats and contacts aren't billed.

## Who should stay on HubSpot

- Teams where **marketing and sales share the CRM** and run campaigns and landing pages from it.
- Companies whose stack depends on **marketplace integrations**.
- Reps who work from **the native phone app**.
- Teams that **depend on Outlook** and don't want to be first on a new connection.
- Anyone who models their business with **custom objects that need pipelines, workflows and reports**.

## Who zerosoft CRM fits

- Small teams that use HubSpot for **contacts, pipeline, email and quotes** and pay for much more.
- Founders and agencies who want **sequences, quotes with signature and payment, and reports** without a sales call.
- **Developers** who want a documented API, full export and the option to self-host on SQLite or Turso.
- Teams that care about **where customer data lives**. More in [your contacts are yours](/blog/tus-contactos-son-tuyos-no-de-hubspot).
- Anyone already using **Cal, Link, Inbox or Lines**.

## Test it with your own data

There are two ways. The quick one: connect your HubSpot account in CRM settings, check the preview, and bring in contacts, companies, deals and activities; importing again updates instead of duplicating. If you want to run both for a while, the two-way sync keeps zerosoft up to date with HubSpot every minute, and writing back to HubSpot is a separate switch, off by default. The manual one: export a CSV and follow [the CSV migration guide](/blog/migrar-contactos-de-hubspot-por-csv).

Then build one pipeline and run your next weekly review from it. An afternoon is enough to know.
