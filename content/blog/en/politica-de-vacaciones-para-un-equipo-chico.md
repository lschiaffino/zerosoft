---
title: "A time off policy for a small team: four models and how to set them up in People"
description: "Four vacation and leave policy models for teams of 5 to 30 people, with the exact fields to set them up in People: accrual, carryover, cap, tenure levels and approval."
date: "2026-12-15"
author: "zerosoft"
tags: ["people", "time-off", "hr"]
---

Most small teams start with the vacation policy in the founder's head. It works until someone asks how many days they have left, two people ask for the same week in January, or the first hire from another country arrives with different public holidays. At that point you need something written down, and a place where balances calculate themselves.

This post covers four policy models that fit most teams of 5 to 30 people, and for each one, how to set it up in [People](/products/people). The numbers are examples to copy and adjust. Legal minimums depend on your country: check them before fixing the days.

## Before picking a model: five decisions

Every policy answers the same questions. Write them down before opening any tool.

1. **How many days per year?** One number per policy, not a range.
2. **When do they accrue?** All on January 1, a little each month, or with each pay period.
3. **What happens to what's left?** It expires, all of it carries over, or it carries over up to a maximum.
4. **Is there a balance ceiling?** It stops someone from stacking 60 days and leaving for two months.
5. **Who approves, and with how much notice?** The direct manager is simplest. Minimum notice you agree in writing, because People does not enforce it.

That last point is real. People checks that a request doesn't overlap another one, that the balance covers it and that the range has working days. It does not block requests for short notice or for how many people on the same team are out. That stays between the person asking and the person approving.

## Model 1: a fixed annual bucket

The most common one. Everyone gets 15 working days a year, credited on January 1, and leftovers carry over up to a limit.

In **Time off**, in the settings, create a new policy:

- Name: `Vacation`
- Kind: Vacation
- Accrual: Annual, on January 1
- Days per year: 15
- Carryover up to: 5
- Balance cap: empty
- Allow half days: yes

Two details worth knowing. The first year is prorated from the start date: someone who joins on July 1 gets roughly half. And carryover applies when the year closes: if someone ends December with 9 days, 5 move to the next year. The profile warns how many days expire at year end, so nobody finds out late.

## Model 2: more days with tenure

To keep people who have been around for years, without building a policy per person. A base of 14 days, rising to 18 from year 3 and 21 from year 5.

Same policy, two changes:

- Accrual: Monthly (so the increase shows up month by month, not in one jump)
- Days per year: 14
- More days with tenure: `3=18, 5=21`

The field reads as "from year 3, 18 days a year". People counts years from the start date on the profile, so nobody has to remember anniversaries: the accrual goes up on that day. Check that start dates are right, because everything comes from them.

## Model 3: sick leave as its own policy

Mixing sick days with vacation punishes whoever gets ill and distorts balances. Use a second policy:

- Name: `Sick leave`
- Kind: Sick
- Accrual: Annual, on January 1
- Days per year: 10
- Carryover up to: 0
- Allow half days: yes

With carryover at zero, the balance returns to 10 each January. Each request picks its policy, so being ill never touches vacation days. Approval goes to the same person, and approved leave shows as "Out until" in the directory without showing the type: teammates see someone is away, not why.

## Model 4: no balance, just a record

Some teams prefer trust over counters: "take what you need, tell us, coordinate." You can run it that way in People, with one limit we state plainly: there is no "unlimited" policy with its own rules today, such as a mandatory minimum of days or a cap per stretch. What exists is a policy with accrual **No balance (record only)**.

Requests still go through approval and get recorded, but People compares them against no balance. It gives you a complete team calendar and shows how many days each person took. It won't warn you that someone has gone ten months without a break: you watch that yourself.

A related case is the manual bucket: accrual **Manual, by HR**. It starts at zero, and HR adds or removes days on the profile with a date and a note, for example "+1 day for the Dec 24 on-call shift". There's a history of who made each adjustment, and the person sees it. Useful for compensatory days.

## Holidays and countries

Requests count working days only: Saturdays, Sundays and the person's country holidays don't count. People ships national holidays for Argentina, Brazil, Mexico, the United States, Spain and Colombia, and you can add your own (company anniversary, a bridge day). For any other country you add holidays by hand.

If your team is spread out, limit each policy by department, location, country or employment type. A policy with no limits applies to everyone. One limited to `Argentina` only appears for people with that country on their profile, so you can have 15 days for the Buenos Aires team and 20 for Madrid.

## What happens when someone asks for days

1. The person picks a policy and dates. With half days enabled, they can request the morning or afternoon of a single day.
2. People rejects the request if it overlaps another, has no working days or exceeds the balance.
3. The direct manager gets a notice. If there is none, HR does.
4. On approval, the person's calendar in [Cal](/products/cal) is blocked for those days so nobody books a meeting while they're out, and a `people.timeoff.approved` event fires for use in [Flow](/products/flow).
5. If plans change, the request is edited or cancelled before it ends. An approved request that is edited goes back to approval and frees the calendar until approved again.

You can also look up a future balance: pick a date up to two years ahead and see what each person will have that day, with accruals, carryover and what is already approved. It answers "if I take September, will I make it?".

## A template for your wiki

Copy this into a doc in [Docs](/products/docs) and fill in the brackets:

```
Vacation: [15] working days per year, credited on January 1.
Tenure: [18] days from year [3], [21] from year [5].
Carryover: up to [5] days into next year. Anything above expires.
Requests: through People, with [15] days' notice for stretches over 5 days.
Approval: your direct manager. If two requests clash, the first one wins.
Sick leave: [10] days per year, no carryover, notify the same day.
Holidays: your country's national ones plus [the company's own].
```

People can also create a policy handbook in Docs and ask each person to read it, with read confirmation, so the written policy and the configured one don't drift apart.

## What is still missing

People does not run payroll, has no regional special leave types with their own legal rules, and does not sync absences with a payroll system. The status of every row is in the parity table on the [People](/products/people) page.

What it does cover is enough to get the policy out of one person's memory: written rules, balances that calculate themselves and a calendar of who is out. You can try People on zerosoft Cloud or run it on your own server.
