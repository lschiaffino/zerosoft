---
title: "An offboarding checklist for a small team, with a template"
description: "An 18-task offboarding checklist with owners and deadlines, and how to build it in People so cutting access and getting equipment back does not depend on memory."
date: "2026-12-26"
author: "zerosoft"
tags: ["people", "bamboohr", "guide"]
---

When someone leaves a ten-person team, nobody has a process. Someone remembers the email, forgets the account in the design tool, and three months later you find the person still has access to the repository. An offboarding checklist fixes that: a short list, one owner per task, one date.

BambooHR publishes [a ten-tip offboarding guide](https://www.bamboohr.com/blog/exit-formalities-for-offboarding) and a downloadable template. It is a solid starting point built for companies with an HR department. This is the version for teams where the founder, the manager and whoever handles IT are three people, or the same one.

## What it has to cover

Every offboarding moves four things:

1. **Knowledge.** What the person knows that is not written down.
2. **Access.** Accounts, keys and permissions.
3. **Things.** Laptops, cards, keys.
4. **People.** The team, the clients and the person leaving.

If a task fits none of the four, it probably does not belong.

## The template: 18 tasks

Deadlines are days relative to the last day of work. Negative means before. Owners are the four roles People uses: the person, their manager, IT and HR.

**Before they leave**

- Agree on the last day and what is shared with the team and when (HR, -14)
- Tell the direct team (manager, -10)
- List the person's open clients and projects (the person, -10)
- Choose who inherits each one (manager, -8)
- Write a handover doc per project: where everything is, what is pending, who decides what (the person, -7)
- Move recurring meetings to whoever inherits them (manager, -5)
- Handover meeting with the successor (the person, -3)
- Schedule the exit interview (HR, -3)

**The last day**

- Return laptop, phone and keys (the person, 0)
- Check the returned equipment works and wipe it (IT, 0)
- Remove the account from outside services: email, domain, paid tools (IT, 0)
- Rotate the shared keys the person knew (IT, 0)
- Hold the exit interview (HR, 0)
- Close workspace access (HR, 0)

**Afterwards**

- Forward the email and set an auto-reply for 30 days (IT, 1)
- Tell clients who their new contact is (manager, 1)
- Confirm the final pay and unused vacation days with accounting (HR, 3)
- At 30 days, check that no account is left in their name (IT, 30)

That is 18 in total. A five-person team can delete half. What matters is that each task you keep has a name and a date.

## How to build it in People

In [People](/products/people), the onboarding tab handles both checklists. For offboarding:

1. Under **Templates**, click **New template** and choose the type **Offboarding**.
2. With **Add task**, enter each one with its title, a detail, **Who does it** (The person, Their manager, IT or HR) and the **Days from the last day**. The field accepts -365 to 365, and a template holds up to 100 tasks.
3. When someone leaves, open their profile and use **Offboarding**. It asks for the **Last day**, the **Offboarding checklist** to start and a checkbox, **Remove from the workspace**.
4. On confirm, deadlines are computed from the last day and each owner sees their tasks.

A few things happen on their own:

- The profile goes to the "Leaving" state. If the last day has already passed, the profile says the exit date is past and asks you to confirm, and you close it with **Finish exit**. If plans change, there is **Cancel exit**.
- The Cal blocks that the person's approved time off left in their calendar are cancelled from the last day on.
- The status change is recorded in the profile history.
- Whoever has an open task gets a reminder in the app and by email the day before, on the due date and the day after, at 9:00 in their time zone.
- The person leaving sees only their own tasks. What IT or HR do, like removing access or the interview, is hidden from them.

## Cutting access for real

The **Remove from the workspace** checkbox does what removing someone in **Settings › Members** does: it cuts their API keys and their access to Cal, Chat, Talk, Track and Docs, along with what they had shared. You need to be the workspace owner or an admin, and an admin cannot remove another admin. If it cannot be done, nothing changes on the profile.

Two limits. The checkbox cuts access to zerosoft and nothing else: email, domain and third-party tools stay on IT's task list. And it cuts now, not at 6 pm on the last day, so tick it when the workday ends or keep that step as an HR task with deadline 0.

## The exit interview

People has its own form: main reason (new job, pay, growth, manager, relocation, personal, layoff, performance or other), how likely they would recommend us from 0 to 10, whether they can be rehired, what they liked, what could improve, and HR notes. Only HR sees it, it is encrypted, and every view is logged in the audit.

For it to be useful, ask the same five questions every time:

1. What made you start looking for another job?
2. Which part of your work did you like most?
3. What would have made you stay?
4. What would you tell your replacement about how things work here?
5. Would you work with us again?

After five or six departures you will see patterns. After one, do not draw conclusions.

## Automate it with Flow

Offboarding fires the `people.offboarded` event, which you can use as a trigger in [Flow](/products/flow). A simple flow can notify IT in a [Chat](/products/chat) channel with the name and date, or create tasks in [Track](/products/track). It only works with flows built by HR. Changes to profile fields fire nothing.

## What is missing

People does not yet have a packet of exit documents to sign or a payroll integration, so final pay stays a manual task for HR. It also does not remove access in services outside zerosoft. The row-by-row detail is in the parity table on [People](/products/people), and the full comparison is at [zerosoft vs BambooHR](/compare/zerosoft-vs-bamboohr).

## Cost

People ships with the core: $0 on your own server, and zerosoft Cloud does not charge for seats. BambooHR prices by company size, with numbers on [its pricing page](https://www.bamboohr.com/pricing). For a small team, the cost of a checklist is the time to write it once. Paste the template above, delete what does not apply and have it ready before someone needs it.
