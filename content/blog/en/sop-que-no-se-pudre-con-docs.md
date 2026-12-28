---
title: "SOPs that stay true: procedures in Docs"
description: "How to write an SOP in Docs and keep it current: verified pages that expire, owner alerts, your own template, suggested edits and page locking."
date: "2026-12-17"
author: "zerosoft"
tags: ["docs", "notion", "guide"]
---

Notion's guide to [SOP templates for startups](https://www.notion.com/blog/sop-template-for-startups) suggests starting from a template with purpose, context, definitions, tools, roles and the procedure itself, then adding appendices such as FAQs, further reading, screenshots and videos. It is a solid skeleton.

What no template solves is the day the procedure stops being true. Someone switches billing providers, the SOP called "How to issue an invoice" still describes the old one, and a new hire follows it to the letter. This post builds an SOP in Docs for that day: it has an owner, an expiry date, and a way to be corrected without anyone overwriting anyone.

## What an SOP is and when it pays off

An SOP is the written version of something you do more than once and want done the same way no matter who does it. You do not need one for everything. Write one when any of these happens:

- Only one person does a task and nobody can cover for them on vacation.
- The same question reaches the chat for the third time.
- A repeated mistake costs money or customers (a wrong invoice, an unannounced deploy).

For something you do once a year, a three-line note is enough.

## The template: one page, seven blocks

Docs ships a gallery of 16 templates, and none of them is an SOP. Build yours once. Create an empty page and paste this Markdown (Docs turns headings, lists and tasks into blocks on paste):

```
## What it is for
One sentence: the result this procedure produces.

## When to use it
The trigger. Example: "When a customer asks to change plans".

## Who does it and who reviews it
- Owner:
- Backup:

## Before you start
- [ ] Access to:
- [ ] Data you need on hand:

## Steps
1. A step that starts with a verb.
2. One step, one action.

## If something goes wrong
What to check first and who to tell.

## How you know it is done
The result someone can see or check.
```

Then, in the page menu, choose **Save as template**. Docs copies the page as it is at that moment and puts it in your workspace templates on the Docs home. Every new SOP starts from there. The cap is 100 templates per workspace, plenty for this.

## How to write the steps

The rules that matter most, in order:

1. **One verb per step.** "Open the billing panel" is a step. "Check the panel and make sure the customer looks right" is two.
2. **The exact value, not a reference.** "Choose the Team plan" works. "Choose the plan that applies" forces a question.
3. **Optional steps go in a toggle.** The **Toggle list** block (type **/** and search for it) hides the rare cases so the main page stays short. Toggles nest with Tab up to six levels.
4. **Danger goes in a callout.** A **Callout** before the irreversible step ("This emails the customer") stops the person who skims.
5. **Links go where the step happens.** Type `[[` and a page title to link a neighbouring SOP, or `@` to name a person. Cmd+P searches titles and content, so a concrete title ("Issue an invoice") finds itself.

## The part almost nobody does: the expiry

This is the reason for the title. Docs lets you **verify** a page: in the page menu, **Verify page**, you pick how long it holds (7, 30, 90, 180 or 365 days, or no expiry) and who the owner is. The page shows a "Verified" check, and the same check appears in search results.

When the date arrives, the owner gets an in-app notice and an email with a link to review the page. There is one notice per page per expiry. If the SOP is still right, choose **Verify again**. If not, fix it and verify. Meanwhile the page shows "Verification expired", so whoever opens it knows it is not guaranteed.

A reasonable way to choose the period:

| Type of SOP | Period |
|---|---|
| Touches money, contracts or customer data | 90 days |
| Depends on a tool that changes often | 90 days |
| Stable internal routine (onboarding, rituals) | 180 or 365 days |
| Policy that only changes by explicit decision | No expiry |

The Docs home lists the wiki with the verification state of each page, so once a month whoever runs operations sees what expired and hands out reviews. Nobody has to remember anything.

One caveat: verification tells you a review is due, it does not review anything. If the owner clicks "Verify again" without reading, the check lies. That is a team habit, not a tool problem.

## Changes without collisions: suggest instead of edit

An SOP edited by ten people loses its coherence. Two mechanisms help:

- **Suggest edits** (page menu): what you type or delete becomes a suggestion, with insertions underlined and deletions struck through. Someone with edit access accepts or rejects them one by one or all at once, and the page owner gets a notice. People who can only comment can suggest too. It works on text blocks.
- **Lock page**: for a critical SOP, lock it and nobody edits it until someone with edit access unlocks it. Comments stay open. Every lock lands in the audit log. There is also "Unlock for me" to fix something without opening it to everyone else.

If something goes wrong, **Version history** keeps the last 50 versions of each page, shows what changed block by block, and lets you restore.

## Run it without dirtying the original

For an SOP you run with checkboxes (a month-end close, a customer setup), duplicate the page, rename it with the date ("Month-end close 2026-12") and tick boxes there. The original stays clean and the copies are the record that it happened.

## From zero to five SOPs in a week

1. **Monday:** save the template above.
2. **Tuesday:** list the five tasks that generate the most questions in chat.
3. **Wednesday and Thursday:** write two a day. Ask the person who does the task to dictate the steps while you type them.
4. **Friday:** have someone who has never done the task run it using only the page. Every doubt is a missing step.
5. **After that:** verify each page with its period and owner.

## What Docs does not have yet

- There is no built-in SOP template: you build it once and save it.
- PDF export uses the standard PDF fonts, so pages in alphabets such as Cyrillic or Greek do not export to PDF (the page offers Print from the browser instead).

## What it costs

Docs is part of the zerosoft suite and is AGPLv3. On your own server it costs $0. On zerosoft Cloud there is a free plan to start and then you pay for usage (storage, among other things); seats are not charged, so adding the whole team to the wiki does not change the bill. If your SOPs live in Notion today, [the migration guide](/blog/migrar-de-notion-a-docs) covers bringing them over, and [the full comparison](/blog/zerosoft-docs-vs-notion) has the detail. To build the wiki around them, see [An internal wiki with Docs, step by step](/blog/wiki-interna-con-docs) or the [Docs](/products/docs) page.
