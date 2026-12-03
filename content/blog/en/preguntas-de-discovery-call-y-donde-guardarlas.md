---
title: "Discovery call questions and where to store the answers"
description: "Nine questions for a first sales call, a note template, and how to turn the answers into fields, tasks and stages inside zerosoft CRM."
date: "2026-12-03"
author: "zerosoft"
tags: ["crm", "sales", "playbook"]
---

A discovery call is the first serious conversation with someone who might buy from you. It lasts 20 or 30 minutes and has one job: decide whether to keep going. When it goes well, you understand their problem and they see that you do. When it goes badly, you are left with three loose sentences in a notebook and a "I'll write next week" nobody keeps.

HubSpot publishes a [guide to discovery call questions](https://blog.hubspot.com/sales/discovery-call-questions) with a long list and a template. Our angle is different: fewer questions, and a specific place in the CRM for each answer. A question whose answer doesn't end up in a field, a note or a task is gone by Friday.

## Before the call: five minutes of prep

- Open the contact record and read the timeline top to bottom. If they came through a form, check what they answered. If they booked through Cal, check what they wrote in the booking questions.
- Write one line with your hypothesis ("team of 8, currently on spreadsheets"). The call exists to confirm it or throw it out.
- Create the call note before you start, with the template below pasted in. During the call you only fill it in.

## The nine questions

They fall into four blocks. They fit in 25 minutes if you let the other person talk.

**Current situation**

1. How do you handle this today? Ask them to walk you through the last real case, not the ideal process.
2. Who is involved, and who hears how it went?

**Problem**

3. What happened the last time it went wrong? Date, consequence, who had to fix it.
4. How much time or money does it cost per month? If they have no number, ask for a rough estimate and record it as an estimate.

**Decision**

5. What changed so that we are talking now and not six months ago?
6. Who else has to say yes? What does that person care about?
7. What did you try before, and why didn't it stick?

**Next step**

8. What would a two-week pilot have to show for you to continue?
9. When do you want this working, and what happens if you miss that date?

Question 3 is the most valuable and the one most often skipped. A problem with a date and a consequence is real. A problem described in the abstract rarely ends in a purchase.

## The note template

Paste this into a timeline note before every call and fill it in live:

```
Prior hypothesis:
Situation today:
Last case that went wrong (date and consequence):
Estimated monthly cost (estimate or data):
Why now:
Other decision makers (name and what they care about):
What they tried before:
Pilot success criterion:
Target date and what happens if missed:
Agreed next step (who, what, when):
```

In zerosoft CRM the timeline on every contact, company and deal has a notes tab, and you can pin a note to the top. Pin the discovery note so it is the first thing the next person reads when they pick up the account.

## Where each answer goes

Most guides skip this part. A long note gets read once. A field can be filtered, sorted and used in a report.

| Answer | Where it lives in zerosoft CRM |
|---|---|
| Estimated monthly cost | A numeric custom field on the deal |
| Target date | The deal's close date |
| Why now | A select custom field on the deal (team change, audit, expiring tool, other) |
| Other decision makers | Contacts associated with the deal, with a relationship label (for example "decision maker" or "champion") |
| What they tried before | A timeline note |
| Pilot success criterion | A pinned note on the deal |
| Agreed next step | A task with a date and an owner |

Custom fields are created in Settings, per object: text, number, date, select, multi-select, yes/no and more. Create one only if a decision depends on it. For a discovery call two are enough: "Estimated monthly cost" and "Why now".

## After the call: ten minutes worth more than the call

1. **Fill in the deal fields** with what the buyer said. If they didn't say it, leave the field empty. Empty is information.
2. **Associate the other decision makers.** If they mentioned the finance director and she isn't in the CRM, create her as a contact and associate her to the deal with her label.
3. **Create the next-step task** with a date. It is the [pipeline hygiene](/blog/higiene-del-pipeline) rule that does the most work: an open deal with no next task is a hope with an amount attached.
4. **Move the stage only if something verifiable happened.** "Qualified" means there is a problem with a cost, someone who decides and a date. If one of the three is missing, the deal stays where it was.
5. **Send the recap email** within two hours, from the timeline, using a template. Three lines: what you understood, what you agreed, the date of the next step. If the buyer corrects something, better now than later.

For follow-up, a [sequence](/blog/secuencias-de-seguimiento-que-se-cortan-solas) can nudge the buyer without you having to remember. It stops by itself if they reply or book a meeting. Sending as you requires a connected Gmail account.

## When to disqualify

A good discovery call can also end with "this isn't for you". Disqualify when:

- there is no problem with a date or a consequence (question 3),
- nobody with decision power will join the conversation (question 6),
- the cost of the problem is lower than the cost of your product.

Close the deal as lost and pick the reason ("No budget", "Timing" or another). Those reasons feed the loss-reasons chart in the reports. If half of them say "Timing" after three months, the issue is how you qualify before the call.

## What it doesn't do yet

- There are no required fields: you can't stop a deal from being created without "Estimated monthly cost". The workaround is a view filtered on the empty field that you review in the weekly meeting.
- There is no note template that loads by itself. The one above is pasted by hand, or kept in a Docs page you copy from.

## Take away

Nine questions, one note, two fields and a task with a date. If that gets filled in after every discovery call, within three weeks you have the data to tell which kind of buyer closes and which kind just chats. No list of questions gives you that on its own.
