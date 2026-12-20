---
title: "CSAT survey in Forms: template, math and what to do with it"
description: "How to build a customer satisfaction (CSAT) survey in Forms with the built-in template, work out the share of satisfied customers and act on the low scores."
date: "2026-12-20"
author: "zerosoft"
tags: ["forms", "typeform", "guide"]
---

CSAT stands for customer satisfaction score. Right after a purchase or a support conversation, you ask the customer how satisfied they are. The question is short on purpose: it measures one moment, not the whole relationship with your product.

Typeform publishes [a customer satisfaction template](https://www.typeform.com/templates/customer-satisfaction) built on the most common formula: count the 4 and 5 answers on a 5-point scale, divide by the total and multiply by 100. This is the Forms version, zerosoft's forms app, with one practical difference: Forms shows you the average and the distribution, and you get the satisfied percentage from that same summary in a minute.

## CSAT, NPS and why to keep them apart

[NPS](/blog/encuesta-nps-con-forms) asks whether you would recommend the product. It measures loyalty, and the answer follows your general mood about the brand. CSAT asks about one interaction: yesterday's delivery, today's ticket, Saturday's class.

Use CSAT when you want to know whether something specific went well. Use NPS for a quarterly snapshot of the relationship. If you only send one, start with CSAT: it arrives closer to the event and the answers are about things you can fix this week.

## Step 1: create the form from the template

In Forms choose **New form** and, under **Start from**, the **Customer satisfaction** template. Name it, pick the language and click **Create form**. This template has no logic, so the **With logic** switch changes nothing.

It comes with three questions:

1. **Overall rating**, required: "How satisfied are you overall?", a rating from 1 to 5.
2. **A grid** (Matrix type): "Rate each part of the service", with three rows, Speed, Friendliness and Solution, and three columns, Bad, OK and Great.
3. **A long text**, optional: "What could we do better?".

Three questions take under a minute to answer. Every extra question costs you responses on the next one.

## Step 2: swap the rows for what you actually evaluate

The sample rows (speed, friendliness, solution) fit support. For other cases, open the matrix in the **Questions** tab and replace them:

- **A shop:** shipping, packaging, product as described.
- **A workshop or course:** content, pace, materials.
- **An agency or studio:** communication, deadlines, final result.

Three rows is a good ceiling. With six, people answer on autopilot and every row ends up with the same column ticked.

The overall rating accepts 3 to 10 steps. Stay with 5: it is the scale the formula above uses and the one people understand without reading instructions.

## Step 3: know which sale or ticket each score belongs to

A loose score without context is hard to act on. To tie it to something, in **Hidden fields** in the **Questions** tab write the names you want to receive, separated by commas, for example `ticket,agent`. Then send the link with those values:

`/f/satisfaction?ticket=1482&agent=marta`

Each response stores `ticket` and `agent` next to what the person answered, and they show up in the CSV and in the webhook. If the form goes out in a ticket-closed email, build that link with the variable from your support tool. The 2-star answer then arrives with the ticket number beside it.

## Step 4: the math, with an invented example

Open the **Summary** tab. For the overall rating you see how many responses each value from 1 to 5 got, plus an **Average** line. It is calculated over completed responses.

An invented example to see the mechanics, with 40 responses:

| Stars | Responses |
|---|---|
| 1 | 2 |
| 2 | 2 |
| 3 | 6 |
| 4 | 14 |
| 5 | 16 |

The average is 4.0, which sounds good. CSAT uses the 4 and 5 answers: 14 + 16 = 30 out of 40, so 75%. That leaves 10 people, one in four, who scored 3 or lower. The average hides them and the percentage does not.

Get into the habit of writing down both numbers and the response count. With 20 responses, a single low score moves CSAT by 5 points. With so few responses, that difference is noise and not a change in quality.

The matrix is summarized separately: for each row you see how many picked Bad, OK and Great. If Speed has most answers on Bad and Friendliness on Great, you know where to put effort.

## Step 5: read the low scores one by one

In the **Responses** tab you can filter by date range and use **Filter by question** with **Answer contains** to see one specific value. A routine that works in small teams:

1. Once a week, filter that week's responses.
2. Read the ones with 1 or 2 and the comment under **What could we do better?**.
3. Write the reason for each in one line. If the same reason shows up three times, it is a task for the board.
4. If you added an email question (the template does not include one), write back to whoever left it. A quick reply shows someone read the score.

So it does not depend on you remembering, **Settings**, **Notifications** lets you alert people in the workspace or email up to 10 addresses with each response. And since every submission fires `forms.response.submitted` in Flow, you can build a flow that creates a task when the rating is 2 or lower.

The **Export CSV** button on the responses takes everything to a spreadsheet if you prefer to cross it with sales or tickets.

## When to send it

- **Support:** when the ticket closes, not when it opens. An automatic email with the link, an hour later.
- **Purchases:** a few days after delivery, once the product has been used.
- **Services and workshops:** the same day, while it is fresh. You can also show the QR from the **Share** tab at the end of the event.

Do not send it at the same time as the NPS. Two surveys in a row drag down the response rate of both.

## What it does not do yet

Forms does not calculate the satisfied percentage on its own: the Summary shows the distribution and the average, and you get CSAT with the math above. There are also no A/B tests, no tags on responses and no native Google Sheets integration (the CSV, the webhook and Flow cover that). Logic jumps only go forward.

## Cost

Self-host at $0 under AGPLv3, with every Forms feature. On zerosoft Cloud there is a free plan to start and then you pay for usage; seats are not charged, so adding a support person to read responses does not change the bill. More in [Forms](/products/forms) and in the [Typeform alternative](/compare/typeform-alternative).
