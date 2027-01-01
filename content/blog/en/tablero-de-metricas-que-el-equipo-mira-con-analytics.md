---
title: "A metrics dashboard your team actually opens, built in Analytics"
description: "How to build a small, useful BI dashboard in Analytics: one question per card, wired filters, CRM, Track and Books data, and how to share it."
date: "2027-01-01"
author: "zerosoft"
tags: ["analytics", "metabase", "guide"]
---

Most dashboards start with enthusiasm and die within two months. They have 25 charts, nobody knows which decision each one supports, and the one that matters is buried at the bottom. Metabase has a [guide to dashboard best practices](https://www.metabase.com/learn/metabase-basics/querying-and-dashboards/dashboards/bi-dashboard-best-practices) that pushes the same ideas: few questions, clear filters, and split the dashboard when it fills up. Here we build one from start to finish in Analytics, using the data your workspace already has.

## Start from the decision, not the data

Before opening anything, write one line about the decision the dashboard supports. Three examples for a small team:

- **Monday sales check:** where are open deals stuck, and how much money sits in each stage?
- **Collections:** who owes us the most, and for how long?
- **Product pace:** how many issues are in each status, and how many were created this week?

If you can't write the line, the dashboard has no owner yet. One dashboard per decision, with four to eight cards, reads in a minute. If you need more, build a second dashboard.

## What data you can use without connecting anything

Analytics reads your own workspace tables: CRM contacts, companies and deals, Track projects and issues, Books invoices, and Lines chats and messages. They are read-only, and each person sees what they could already see in each app. You can also connect a PostgreSQL database and, not yet tested against a real server, a MySQL one. Metabase needs a connected database before you can ask anything.

The rest of this post uses only workspace tables: `deals`, `invoices` and `issues`.

## Step 1: one question per card

Open Analytics and pick **New question**. The builder covers the simple cases: table, filters, metrics, grouping by date buckets, sort, limit and joins. When you need more control, **New SQL query** opens an editor with table and column autocomplete, and runs with Cmd+Enter.

Three questions to start:

**Open deals by stage** (for the Monday sales check):

```sql
SELECT stage, COUNT(*) AS deals, SUM(amount) AS amount
FROM deals
WHERE status = 'open'
GROUP BY stage
ORDER BY amount DESC
```

**What we are owed, by customer** (with an optional date variable):

```sql
SELECT customer, SUM(balance) AS outstanding
FROM invoices
WHERE type = 'invoice' AND balance > 0
  [[AND issue_date >= {{since}}]]
GROUP BY customer
ORDER BY outstanding DESC
LIMIT 10
```

**Issues by status:**

```sql
SELECT status, COUNT(*) AS issues
FROM issues
GROUP BY status
```

Double brackets mark an optional clause: if the `since` variable is empty, that line disappears. When you create the variable, choose its type (text, number or date) and, if you like, a default value. One limit to know about: variables are simple, and field filters tied to a column, as in Metabase, don't exist yet.

Under **Visualization**, leave Auto and change it only when needed. Available: table, number, line, bar, area, pie, funnel and progress (a number against a goal). Deals by stage look good as a funnel or bars; the total we're owed works as a number.

Name each question after its answer, not its table: "Open deals by stage", not "Query 3".

## Step 2: build the dashboard

Choose **New dashboard**, name it and enter **Edit**. From there:

1. **Add question** for each saved card.
2. **Add text** for a Markdown card at the very top: the decision the dashboard supports, who it's for and how often it's reviewed. It's the first thing an outsider reads.
3. Reorder with **Move earlier** and **Move later**, and resize with **Wider**, **Narrower**, **Taller** and **Shorter**. Big numbers on top, detail below.

Ordering works with buttons rather than dragging, and dashboards don't have tabs yet. If the dashboard grows, the way out is the same Metabase recommends: split it in two.

## Step 3: filters that actually filter

**Add filter** lets you pick a type (text, number or date range). Then you connect it to each card: to a variable in its SQL or to a builder column. A card that isn't connected shows **Not connected**, so it's easy to see what got left out.

For the collections dashboard, one date filter wired to the `since` variable on the debt card is enough. For sales, a text filter on the builder's `source` column shows which channel brings bigger deals.

One tip: keep few filters, and only ones someone would use in a meeting. Every extra filter is a question the dashboard stops answering at a glance.

## Step 4: watch how long it takes

A slow dashboard doesn't get opened. Some real numbers from Analytics:

- Results are cached for 5 minutes per person and query. On a question you'll see **From cache** when that happens.
- Each query returns up to 2,000 rows on screen. To go further, **Download** gives CSV, Excel or JSON up to 20,000 rows.
- Queries against external databases run in a read-only transaction with a time limit. If it runs over, the error asks you to add filters or a limit.

With **Auto-refresh** the dashboard recalculates every few minutes or every hour, and **Full screen** makes it ready for an office display.

## Step 5: share it

Three routes, from most closed to most open:

- **Inside the workspace:** anyone with Analytics access sees the dashboard, and each card respects the permissions of the source apps.
- **By email:** a daily or weekly subscription at a local hour, to people in the workspace. This part is tested with a simulated email sender and has no attachments, so try it with your own address before trusting Monday morning to it.
- **Public link:** under **Share**, an admin creates a link. The result is computed with the permissions of the admin who created it, and whoever opens it never sees the query. The full link is shown once, and each dashboard allows up to 5 active links. **Turn off** disables one. There is also embed code for an iframe.

What doesn't exist yet: alerts when a metric crosses a goal, drill-through when clicking a chart, cross-filtering between cards and signed JWT embedding. If those are central for you, Metabase has them today. What Analytics does solve is putting the dashboard on your own CRM, Track and Books data without building a warehouse first. More on [the Analytics page](/products/analytics) and in [zerosoft vs Metabase](/compare/zerosoft-vs-metabase).

## When to review it

Give the dashboard a review date; once a month is enough. At each review, delete cards nobody looked at and ask whether the decision from the top line is still the same. A small, good dashboard beats a complete one nobody opens. For a weekly routine to go with it, see the [weekly CRM review](/blog/revision-semanal-del-crm).

## Pricing

Self-host: $0, and the AGPLv3 core has all its features. zerosoft Cloud has a free plan and then you pay for usage, with no per-seat charges. Plain-language questions use AI, billed by tokens at provider cost times 1.2.
