---
title: "How many tasks an automation uses and how to use fewer"
description: "How Zapier counts tasks, what a form that logs to a sheet and pings Slack costs, and five Flow settings that get the same job done in fewer steps."
date: "2026-12-07"
author: "zerosoft"
tags: ["flow", "automation", "costs"]
---

Nobody checks the usage counter in the first month of an automation tool. In the second, an email arrives saying you've used 90% of your quota, and you can't tell which workflow ate it. Knowing how each step is counted avoids that surprise, and it also tells you which design is better even when your tool doesn't bill per step.

## How Zapier counts

According to its [help center](https://help.zapier.com/hc/en-us/articles/8496196837261-Tasks-in-Zapier), a task is an action Zapier runs successfully. Triggers don't count, nor do Filter and Paths steps, nor steps that fail or never run because an earlier filter stopped the Zap. Prices change, so check the [pricing page](https://zapier.com/pricing): at the time of writing, the free plan includes 100 tasks per month and Professional starts at $19.99 per month.

Under that rule, every action step is a task. Here's a case.

## The example: form, sheet and alert

A contact form. When someone submits it you want two things: a new row in a spreadsheet and a Slack message. That's two actions, so two tasks per submission.

- 40 submissions a month: 80 tasks. Fits the free plan.
- 300 submissions a month: 600 tasks. You need a paid plan.
- Add a third action (a confirmation email): 900 tasks.

None of this is expensive on its own. The trouble is that cost grows from two sides at once: more submissions and more steps per submission. And every new idea ("let's also notify the account owner") is paid for every month.

## How it looks in Flow

In Flow the same case takes three nodes:

1. **Form trigger.** Flow hosts the form with the fields you define (name, email) and fires on submit. If you already have your own form, use an **incoming webhook** and read the data with `{{trigger.body.email}}`.
2. **Google Sheets: append row.** The `append` operation, one column per field.
3. **Slack: send message.** Channel and templated text: `New contact: {{trigger.body.email}}`.

On your own server there's no task counter: self-hosting costs $0 and runs aren't metered. On zerosoft Cloud you pay per workspace and by usage (clicks, bookings, emails and storage), and seats aren't charged. Even so, a flow with fewer steps is easier to read, fails less and finishes sooner. These are the adjustments we use.

## 1. Cut early with a Filter

If 30% of submissions are spam or internal tests, don't let them reach the expensive steps. Put a **Filter** node right after the trigger, with conditions like "email is not empty" and "email doesn't end in @yourcompany.com". Whatever fails the filter stops there. It's the same logic as in Zapier, except in Flow it also saves email quota and calls to third-party APIs.

## 2. Batch into a summary instead of alerting on every event

One Slack alert per submission turns into noise. With a schedule trigger (say, every day at 9) you can read what piled up (for example, rows each submission left in a Flow table) and send a single message. The **Merge / Aggregate** node in Aggregate mode supports operations such as `count`, `sum`, `collect` and `join`: `join` builds a comma-separated list of emails, `count` gives the total. One message a day replaces dozens.

## 3. Avoid duplicates before writing

If the same person submits twice, do you want two rows? Flow tables have an `upsert` operation: look up by a column (the email) and update if it exists. It's an extra step, but it saves cleaning the sheet by hand and avoids alerting twice about the same person.

## 4. Use a capped Loop, not one call per row

If you receive a list (an order with several products), a **Loop** walks the items in a single flow. By default it processes up to 50, with a maximum of 100 items per Loop. Each Loop reserves the steps it needs before starting, so a run isn't left half done: if it doesn't fit under the 1,000-step ceiling per run, it fails before executing anything.

## 5. Limit what you keep

History stores the input and output of each step. Retention is set per workspace between 7 and 365 days (30 by default). If your flow handles personal data, a short window is the safer choice.

## What Flow limits today

So they don't surprise you:

- A run allows up to 200 steps (up to 1,000 with Loops).
- The Email node sends up to 300 emails per day per workspace, adjustable with the `FLOW_EMAILS_PER_DAY` variable if you host it.
- The Code node runs up to 300 times per hour and 2,000 per day per workspace.
- Triggers for third-party apps use polling (RSS, JSON URLs, Google Sheets) or webhooks. There are no native instant triggers.
- Credentials are pasted by hand: there's no one-click OAuth connection yet.

## A quick calculation for your case

Before choosing a tool, run this in a spreadsheet:

1. List each workflow and its actions (not counting the trigger).
2. Estimate events per month for each.
3. Multiply actions by events and add them up.
4. Add 30% for retries, tests and new workflows.

If the result exceeds your current plan, you have two paths: cut steps with the adjustments above, or move the highest-volume workflows to a tool that doesn't bill per step. The low-volume ones can stay where they are.

To try the full example, start with [incoming webhooks in Flow](/blog/webhooks-entrantes-en-flow) and continue with [what to automate first](/blog/que-automatizar-primero).
