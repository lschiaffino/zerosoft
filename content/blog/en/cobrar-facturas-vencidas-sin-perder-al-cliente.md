---
title: "Collecting overdue invoices without losing the customer"
description: "A four-step collections sequence for small teams, with texts you can copy, and how to run it in Books with reminders by days overdue, customer statements and aged receivables."
date: "2026-11-29"
author: "zerosoft"
tags: ["books", "collections", "invoicing"]
---

An overdue invoice is rarely a customer who refuses to pay. It is usually an invoice that reached the wrong inbox, a payment waiting on an approval, or an email buried under forty others. Collecting well mostly means making payment easy and getting the nudge out on time, without anyone on your team having to remember.

This post proposes a four-step sequence with texts you can copy, and shows how to leave it running in Books, the invoicing and accounting app from zerosoft. One note before we go on: Books still shows as "Coming soon" on the site. The code is in the AGPL repository and what we describe here is what it does today, but you can't open a zerosoft Cloud account to use it yet.

## The sequence: four touches, each firmer than the last

Xero's collections guides, such as [this one](https://www.xero.com/ie/guides/chasing-outstanding-invoices/), agree on escalating in stages: a friendly notice first, then something more formal, a phone call, and outside collection only at the end. Timelines vary by country, and that's fine. What matters is that the ladder exists and each rung comes sooner than you'd be tempted to wait. This is the version we'd use for a services business with 15 or 30 day terms.

| Touch | When | Channel | Tone |
|---|---|---|---|
| 1 | 3 days after the due date | Email | Notice, assumes an oversight |
| 2 | 10 days after | Email | Firm, asks for a payment date |
| 3 | 20 days after | Call or WhatsApp | Human, asks what happened |
| 4 | 30 days after | Email | Formal, with consequences |

Touches 1, 2 and 4 can be automated. Touch 3 can't: it's the only one that needs a person, which is why it collects the most.

## Texts for each touch

**Touch 1: notice (day 3)**

> Hi Marta, I'm writing about invoice 0001-00123 for $4,800, which was due on the 12th. Here's the link to view and pay it. If you've already paid, let me know and I'll mark it.

**Touch 2: firm (day 10)**

> Marta, invoice 0001-00123 is still open and 10 days late. Can you confirm the date you'll pay it? If something is blocking payment (a purchase order, a tax detail), tell me and I'll sort it out today.

**Touch 3: call (day 20)**

Three questions, in this order: did the invoice reach you, is anything on it wrong, and when can you pay it? Write down the promised date and, if it moves, write down the new one.

**Touch 4: formal (day 30)**

> Marta, invoice 0001-00123 is now 30 days late. If we don't receive payment by Friday, we'll pause the services still to be delivered. Here's the statement with everything that's open.

Two rules hold for all four: one request per message, and a direct link to something that can be paid. An email that says "please regularize your situation" with no link gets another email back.

## What Books automates

In Settings, on the **Payment reminders** tab, you set the days after the due date on which each notice goes out, up to five, separated by commas. If you change nothing, the values are 3, 10 and 30 days and reminders are on.

For the sequence above you enter `3, 10, 30`. Touch 3 stays out on purpose: it's the call.

How it behaves, according to the code:

- Once an hour, a job marks issued invoices whose due date has passed as **overdue**.
- For each overdue invoice, it sends reminder n when the days late reach value n in your list. It never sends two on the same day, even if the job runs several times.
- It only goes out if the contact has an email and the invoice has a valid public link. If you revoked the link, there's no reminder.
- Each send is recorded in the audit log ("Reminder sent") and the invoice keeps a count of how many reminders went out.
- If sending fails, the counter rolls back and it retries on the next run.

What doesn't exist yet, so you don't expect more: the reminder text is fixed (it states the invoice number, total, due date and outstanding balance) and can't be edited from the app. There are no WhatsApp reminders and no automatic late interest either. If you want a different message for touch 4, you send it yourself from your email with the statement link.

## See it all together with aged receivables

Before deciding who to call, open the **Aged receivables** report. It groups what each customer owes you into five buckets: current, 1 to 30 days, 31 to 60, 61 to 90 and over 90.

A ten-minute routine, once a week:

1. Sort by the oldest bucket. Customers with a balance in "61 to 90" or older go first, even if the amount is small.
2. Look for anyone with three invoices in "1 to 30". A customer with several barely overdue invoices usually has a process problem, not a money problem.
3. For each customer you'll call, open their **statement**: it lists invoices, payments and credit notes with a running balance, and can be emailed or downloaded as CSV.

The statement also has a **customer portal**: a private link where the person sees what they owe and opens their open invoices to pay them, without creating a user. You can revoke it whenever you want. Online payment from the invoice works with Stripe and Mercado Pago, but it's marked partial in our parity table against Xero and depends on you connecting your account in Settings.

## Connecting collections to the rest of the suite

When an invoice goes overdue, Books emits the `books.invoice.overdue` event with the days late, and Flow offers it as a trigger ("Books: invoice overdue"). The useful part is making touch 3 independent of anyone's memory: you get a concrete alert ("call Marta about 0001-00123, 20 days late") instead of a report nobody opens. Which actions you chain after it depends on what your flow supports.

## Before collecting: reduce what goes overdue

Most collections work is avoided with three decisions at issue time:

- **Short, explicit terms.** Put the due date on the invoice and on the accepted quote. Books stores payment terms per document.
- **An invoice with a payment link.** An invoice paid in two clicks gets paid sooner than one that asks for a transfer and a receipt.
- **Recurring invoices** for what repeats every month: the customer always receives it on the same date and gets used to it.

## Your data, on your server

A concrete advantage of Books being open source: the collections logic is code you can read. The days, the exact moment of the notice and what counts as overdue are in the repository, not in a black box. If you run it on your own server, the list of who owes you and who you owe lives in your database, and you can export it whenever you want.

## Takeaways

1. Define four touches with dates and leave the ones that don't need a voice to the machine.
2. Enter `3, 10, 30` in reminders and keep the call for day 20.
3. Review aged receivables once a week.
4. Always send a link that can be paid.
5. Write down the promised date from each call and check it.
