---
title: "WhatsApp group templates: one group per customer without building it by hand"
description: "How to stop creating customer groups from memory. A template with fixed members, a name with variables and a welcome message, plus a CSV to create up to 50 groups at once. What Lines, the open source inbox from zerosoft, does today and what is still untested."
date: "2026-12-09"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "onboarding"]
---

Every new customer brings the same ritual. You create the group, give it a name that follows no rule, add your three teammates (you forget one), type the usual greeting, and a week later you find that the previous account's group was named differently and nobody can find it in search.

Periskope, which sells a WhatsApp inbox, has [a guide on group creation templates](https://periskope.app/blog/whatsapp-group-creation-templates) that starts from the same annoyance. Here is our approach, using the template in Lines, the WhatsApp inbox from zerosoft (AGPL, self-host for $0 or zerosoft Cloud). Everything below comes from how the code works today.

## What to fix in a template

A template stores what repeats across your groups and leaves what changes as a variable. Before opening any screen, write down four decisions:

1. **Who is always there.** Your account team, the person on call, a company number for notices. People who do not change per customer.
2. **Who is admin.** Only those who will moderate or add people. Fewer admins means fewer groups someone breaks by accident.
3. **What it is called.** A fixed pattern with one variable part.
4. **What is said on arrival.** The first message, which in practice is the customer's welcome page.

## Template 1: customer onboarding

These are the fields in Lines, with sample values:

- **Template name:** Customer onboarding
- **Group name:** `{{company}} · Support`
- **Description:** `Support channel for {{company}}. Hours: Monday to Friday, 9 to 18.`
- **Fixed members:** one phone per line, with country code (your team)
- **Admins:** the account lead and their backup
- **Welcome:** `Hi {{company}} team, this is your support group. Post any request here: we look at it the same day.`

Variables go in double braces. Three fill themselves in: `{{date}}` (YYYY-MM-DD), `{{month}}` (YYYY-MM) and `{{year}}`. Any other variable is required: if one is missing, Lines does not create the group and asks you to fill it in.

One detail that saves mistakes: if you mark someone as admin and they were not among the members, Lines adds them as a member. You do not enter them twice.

## Template 2: project group with a date

For agencies and studios that open a group per project, the date in the name keeps WhatsApp search tidy without anyone having to remember:

- **Group name:** `{{client}} · {{project}} · {{month}}`
- **Description:** `Project {{project}}. Deliveries and questions, all here. Created {{date}}.`
- **Welcome:** `We are starting {{project}}. You will see deliveries here and can ask whatever you need.`

The group name is capped at 100 characters, the description at 2000 and the welcome at 4000. If the name with its variables filled in runs over, it is cut at 100.

## Settings the template applies for you

Besides members and text, a template stores three group settings:

- **Only admins can write** (announcement mode). Useful for a product news group where customers read and reply through another channel.
- **Only admins can edit** the group info (name and description), so nobody changes the name you worked on.
- **Disappearing messages:** off, 24 hours, 7 days or 90 days. Reasonable for customers with sensitive data; for support with history, leave it off.

You can also attach Lines labels, so the new group arrives already classified (for example "onboarding" or "Pro plan") and shows up in filters from day one.

## Create 30 groups from a CSV

If you are migrating customers from another system or opening a cohort, use the "Several from a CSV" mode. The file has one column per template variable, plus an optional `participants` column with extra phones for that row, separated by comma, space or semicolon:

```csv
company,participants
Northern Textiles,+5491155550101
Lola Bakery,"+5491155550102, +5491155550103"
Vera Studio,
```

With template 1 that creates three groups: "Northern Textiles · Support", "Lola Bakery · Support" and "Vera Studio · Support", each with your fixed team plus the participants on its row. Before anything is created you get a preview with each group's name, description and member count. Rows with an empty variable or an invalid phone are flagged with their line number. The limit is 50 groups per upload, so a bigger cohort goes in several files.

After creation, the welcome message goes out from the connected number, with each row's variables.

## What is still untested

It is worth saying plainly: group creation and templates are tested against a simulated provider, not against real WhatsApp. The feature exists and you can use it, but until we run it through a real number it is listed as partial in our [parity table against Periskope](/en/products/lines). Try the template first with a group of two of your own people before launching a 50-row CSV. Go slowly: like any tool that uses WhatsApp through a QR code, it depends on how WhatsApp treats that connection.

There is also a platform limit: numbers on the official Cloud API cannot create groups or manage members, so templates work with a number connected by QR.

## Why in your own inbox

With a template in a closed tool, your naming pattern and member list live in someone else's account. In Lines, templates are rows in your database: with self-host they sit on your server and you export them with the rest of your data. And because Lines shares the suite, a message in those groups turns into a ticket with a deadline or into a task from the same chat, without copying anything to another tool.

## Checklist to start

1. Pick one type of group (new customer) and write the four decisions.
2. Create the template in Lines, in the Templates section.
3. Try it with a single group and two of your people.
4. Check the name, the welcome and the settings from your phone.
5. Only then load the CSV.
