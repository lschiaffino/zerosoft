---
title: "Projects and tasks connected with relations and rollups in Docs"
description: "How to build two databases in Docs, Projects and Tasks, join them with a relation and calculate each project's progress with a rollup. Step by step, with the formula and the differences from Notion."
date: "2026-12-05"
author: "zerosoft"
tags: ["docs", "databases", "projects", "playbook"]
---

A task list works until you have more than three projects. Then the usual questions show up: how far along is each one, which tasks are late, who has too much on their plate. The answer is the same in almost every tool: two connected databases, one for projects and one for tasks.

[Notion's guide to relations and rollups](https://www.notion.com/help/guides/using-relation-and-rollup-properties) explains that setup with a relation between Tasks and Projects and a rollup that calculates progress. Docs has the same pieces. This is the Docs version, with the exact steps, a formula for progress and an honest list of what differs.

## What you will end up with

- A **Projects** database with status, owner, dates and a progress column that calculates itself.
- A **Tasks** database where each task points to its project.
- A board view by status, a timeline for projects and a filtered "my tasks" view.

All inside Docs pages, in the same workspace, with no plugins.

## Step 1: the Projects database

Create a page and type `/database`. Docs starts you with three properties: name, status and date. Adjust them like this:

- **Name** (title): the project name.
- **Status** (status type): Not started, In progress, Done. The options belong to those three groups, and the group is what Docs uses to know what counts as finished.
- **Owner** (person).
- **Start** and **Due** (date). With two date properties, the timeline view draws each project as a bar.

Keep the list short. Nobody fills in a projects database with fifteen columns.

## Step 2: the Tasks database

On another page (or the same one, below), create a second database:

- **Task** (title).
- **Status** (status), with the same three options.
- **Owner** (person).
- **Deadline** (date).
- **ID** (unique ID with the prefix `T`), so you can say "look at T-42" in a chat.

The unique ID numbers rows on its own. It helps because task titles repeat ("Review copy") and numbers do not.

## Step 3: the relation

In Tasks, add a **relation** property and pick the Projects database. Three options matter:

- **Show in Projects**: creates the two-way relation. Each project lists its tasks without you entering anything twice. Turn it on.
- **Limit**: set 1 row. A task belongs to one project.
- The row picker searches by name and also lets you create a new project on the spot, if you realize one was missing.

Now, when you open a project, you see the list of its tasks. If you change the relation from one side, the other side updates.

## Step 4: progress, with a rollup

Here is a difference from Notion worth knowing before you start. Notion offers "calculate percent per group" on a status property. Docs rollups do not have that calculation, but they do have average, sum, counts and the percentage of checked boxes. A one-line formula gets you the same result.

In **Tasks**, add a **formula** property called `Done`:

```
if(prop("Status") == "Done", 1, 0)
```

It is 1 when the task is done and 0 otherwise. If your status options have other names, use the exact name of the option that means "finished".

In **Projects**, add a **rollup** property:

1. Relation: Tasks.
2. Property: Done.
3. Calculation: average.

The average of ones and zeros is the fraction of finished tasks. A project with 10 tasks and 4 done shows 0.4. A project with no tasks stays empty instead of showing a misleading 0%, which is what you want.

To know how many are left, a second rollup on the same relation with "count all" gives you the total, and one on `Done` with "sum" gives you the finished ones. The pending ones are the difference.

Rollup numbers show as plain numbers. There is no percent format or progress bar on numeric properties yet.

## Step 5: the views

Each view of a database keeps its own filter, sort and grouping. Build these:

**In Projects**
- *Board* grouped by Status: what moves this week.
- *Timeline* with Start and Due: what overlaps. Drag the bars to change dates.

**In Tasks**
- *My tasks*: a table filtered to Owner equals you and Status is not Done, sorted by deadline.
- *Board*: tasks in columns by status.
- *Calendar* by deadline, to see the loaded days.

A linked view of Tasks inside each project page, filtered to that project, gives every project its own board.

## Step 6: keep it running on its own

Two database automations save manual work:

- When a task changes to Done, notify the project owner.
- When a task is added, send a webhook to your chat or to a [Flow](/en/blog/webhooks-entrantes-en-flow).

Database automations fire when a row is added or a property changes. There are no recurring triggers yet, and no direct email or Slack actions. For those you use Flow, which does receive the database events.

## When this is not enough

If you need cycles, estimates, assignment by team and per-issue notifications, you are in issue tracker territory, and Track exists for that. A Docs database works well when tasks live next to the project's documents: the brief, the meeting notes, the decisions. If you already write [meeting notes that end in tasks](/en/blog/notas-de-reunion-que-terminan-en-tareas), the Tasks database is the natural place for them to land.

## What changes compared with Notion

- **Data on your infrastructure.** With self-host, both databases live in your SQLite or your Turso. You can export them to CSV by view or in full.
- **No per-seat billing.** The Cloud plan charges by usage, not per person, so adding an outside collaborator to the database does not change the invoice.
- **Fewer rollup calculations.** Percent per group is missing, and numbers have no percent format.
- **Import.** If you already have these databases in Notion, the Docs importer keeps the relations between databases exported as Markdown and CSV.

The limit per database is 2000 rows and 40 properties. For a small team, that covers years of tasks.

## Summary template

| Database | Property | Type |
|---|---|---|
| Projects | Name, Status, Owner, Start, Due | title, status, person, date |
| Projects | Progress | rollup (Tasks, Done, average) |
| Tasks | Task, Status, Owner, Deadline, ID | title, status, person, date, unique ID |
| Tasks | Project | relation, two-way, limit 1 |
| Tasks | Done | formula `if(prop("Status") == "Done", 1, 0)` |

Build it once with a real project, not with sample data. If after two weeks the team updates it without anyone asking, the model works. If not, the most likely cause is too many properties.
