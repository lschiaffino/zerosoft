---
title: "AI meeting note templates: six to set up in Voice"
description: "Which sections to ask the AI for by meeting type, how to create your own templates in Voice, and how to regenerate a note with a different template."
date: "2026-12-28"
author: "zerosoft"
tags: ["voice", "granola", "guide"]
---

Granola publishes a [guide to meeting note templates by meeting type](https://www.granola.ai/blog/meeting-note-templates-by-type) covering sales, research and operations. The core idea holds up: a sales call and a stand-up should not end with the same structure. This post takes that problem and solves it with [Voice](/products/voice), zerosoft's dictation and meeting notes app: what ships by default, how to build your own templates, and which sections to ask for in each case.

## How Voice uses a template

During the meeting you type short notes of your own while Voice transcribes. When it ends, pick a template in the meeting's **Template** menu and click **Generate notes**. The AI combines what you wrote, the transcript and the template's sections, and builds the note in headings and nested bullets.

Two details matter:

- Your lines stay in ink and the lines the AI adds appear in gray. You can see at a glance what you said and what the model filled in.
- Each point shows whether it came from your notes or from the transcript, so you can check a number or a date before sending it.

The note is edited in place like a document: Enter adds a bullet and Tab nests it. It saves itself.

## The six built-in templates

Voice includes six. These are the sections each one asks the AI for, taken from the code:

| Template | Sections |
|---|---|
| General | Overview, Discussion, Open questions |
| Sales call | Context and pain, Requirements, Budget and pricing, Decision process and timeline, Objections, Next steps |
| 1:1 | Wins, Blockers, Feedback, Growth and goals, Follow-ups |
| Stand-up | Done since last time, Working on next, Blockers |
| Interview | Candidate background, Strengths, Concerns, Answers to key questions, Recommendation |
| Customer call | How they use the product, Problems raised, Feature requests, Sentiment, Follow-ups |

The AI writes the headings in the language of the meeting. If nothing in the meeting fits a section, it skips it instead of making something up.

## When to use each one

**General** is the starting point for meetings that fit nowhere else. If you delete sections every time, move to a more specific template.

**Sales call** suits discovery. The sections follow the order a sales conversation usually takes.

**1:1** covers what gets lost when meetings are weekly: blockers that repeat and growth goals nobody revisits. Before each 1:1, Voice's pre-meeting brief sums up what you discussed with the same person and what is still open, using only your own meetings.

**Stand-up** is the shortest on purpose. Three sections are enough for a ten-minute meeting.

**Interview** organizes the evaluation per candidate and ends in a recommendation.

**Customer call** gathers problems and feature requests in one place that is easy to copy into Track or the CRM.

## Create your own template

For a meeting type you repeat that is not on the list (a retro, a vendor review, a committee), create a custom template:

1. Open Voice settings, **Templates** tab.
2. Click **New template**.
3. Enter a name (up to 100 characters).
4. In **Sections or instructions**, write one heading per line, or instructions in your own words (up to 4,000 characters).
5. **Save template**.

From then on it shows up in the Template menu of every meeting. You can have up to 50. Templates are personal: they apply to your user, not to the whole workspace. Shared team templates do not exist yet.

### Example: project retro

```
What went well
What went wrong
Decisions made
Actions with owner and date
```

For more control, write instructions in prose: "List the actions, each with a person and a date. If no date was said, write 'no date'". That line prevents actions without an owner, the most common failure of meeting notes (more in [meeting notes that end in tasks](/blog/notas-de-reunion-que-terminan-en-tareas)).

## Regenerate with another template

If the meeting was half sales and half product, you do not need to record again. In the meeting, the **Regenerate with** option and the template name rebuilds the note with a different structure from the same transcript. Try two templates and keep the one that works.

## What it does not do yet

- Custom templates are not shared with the team.
- There is no gallery with dozens of templates: six built in, plus yours.
- If the transcript is poor, the note will be too. A template organizes what was said, it does not fix what was not heard.

## Price and data

On your own server, Voice costs $0 plus whatever your transcription and AI providers charge. Meetings and notes live in your database. For a team of ten, the list prices of Wispr Flow Pro ($12 per user per month billed annually) and Granola Business ($14) add up to $3,120 a year (prices checked on October 25, 2026). If you would rather not run anything, zerosoft Cloud bills by usage, not by seat.

To start: pick the template closest to your next meeting, write three lines of your own while people talk, and compare them with the generated note. That comparison shows you which section is extra and which one is missing.
