---
title: "The Cornell method in Notes: a three-zone template for classes and meetings"
description: "How to set up Cornell notes (cues, notes and summary) in Notes, save them as a template, review them with reminders and find them with search operators."
date: "2026-12-25"
author: "zerosoft"
tags: ["notes", "evernote", "guide"]
---

The Cornell method splits every page into three zones: a narrow column of cues, a wide column of notes and a summary at the bottom. Evernote explains it in its [guide to taking notes](https://evernote.com/guides/take-notes) and offers a template to copy. The idea is useful beyond studying: it also works for long meetings, client calls and technical reading.

This post shows how to set it up in Notes, the zerosoft notes app, with your own template, a scheduled review and a search that helps you study. At the end there is a list of what Notes still does not do.

## Why it works

The method is about going back to your notes twice, not about writing more. Once when you write the cues, and once when you summarize. That changes three things:

1. **You write without organizing.** During the class or the meeting you only use the wide column.
2. **Cues are questions.** Afterward, you write one question beside each block of notes. Writing it forces you to reread.
3. **The summary is written without looking.** Three sentences in your own words at the bottom. If you can't write them, you know what you didn't understand.

## The template, step by step

You need one note with a fixed structure. In Notes:

1. Create a new note and title it `Cornell: topic, date`.
2. Insert a table with two columns and one row. Write `Cues` in the left cell and `Notes` in the right one.
3. Below the table, add a heading `Summary` and an empty line.
4. Below the summary, add a heading `To review` with a checklist holding one box: `Reread and answer the cues without looking at the notes`.
5. Save it as a template with "Save as template" in the note's more-actions menu. Notes ships with nine built-in templates and lets you save up to 100 of your own. Yours shows up in the gallery and also opens from Cmd+K.

Next time, open the gallery, pick `Cornell` and start typing in the right column. Four elements, no formatting decisions.

A variant for meetings: change `Cues` to `Questions` and the summary to `Decisions`. For what comes after, read [meeting notes that end up as tasks](/blog/notas-de-reunion-que-terminan-en-tareas).

## A full example

A statistics class, note `Cornell: linear regression, 2026-12-14`:

| Cues | Notes |
|---|---|
| What does the line minimize? | Least squares: the sum of the squared residuals. Residual = actual value minus predicted value. |
| What does R² say? | What share of the variation the model explains. It runs from 0 to 1. It does not prove causation. |
| When to be suspicious? | When the residuals show a pattern (a curve, a fan shape) or a few distant points pull the line. |

**Summary.** Linear regression fits a line that reduces the total squared error. R² measures how much it explains, but it does not say whether the relationship is causal. Residuals with a shape mean the model is the wrong one.

Notice the size: three cues for an hour of class is few, and that is fine. If a class gives you fifteen cues, your blocks are too small.

## The review: where the method pays off

Cornell notes without review are just a nice template. The spacing is what gives them value. A simple schedule:

- **Same day:** finish the cues and the summary.
- **After two days:** cover the notes column and answer the cues out loud.
- **After a week:** reread only the summary.

In Notes, every note can have one reminder with a date and time, delivered in the app and by email, with time shortcuts. Since it is one per note, set the next review and, when you do it, set it again for the following date. It is a manual step. Notes does not calculate spaced-repetition intervals.

## Finding what you studied

Cornell notes pile up fast. Three habits to keep them findable:

- **A title with topic and date**, like the example. Search weighs the title more than the body.
- **One tag per subject or client**, in lowercase: `statistics`, `acme`. Notes unifies case and turns spaces into hyphens.
- **A saved search.** The search operators include `tag:`, `notebook:`, `intitle:`, `created:` and `updated:`. Type `intitle:cornell tag:statistics` and save it: it stays in the sidebar and also appears in Cmd+K. With `updated:week-2` you can see what you touched in the last two weeks, handy the night before an exam.

To connect topics, link notes: type `[[` and pick the other note. The linked note shows where it was linked from, so a concept like "least squares" gathers every class where it came up.

## If you study with other people

Notes are personal. You can share one with another person in the workspace, or with a public read-only link that you can cut off whenever you want. If each member writes their own Cornell note for the same class and shares it, comparing cues makes a good group exercise.

## Coming from Evernote

If you already have notes in Evernote, Notes imports ENEX files, so you can bring your notebooks over and try the template on material you already know. The full walk-through is in [migrating from Evernote to Notes](/blog/migrar-de-evernote-a-notes). And if you self-host, your notes live in your own database, not on another company's server.

## What Notes still doesn't do

- **No built-in Cornell template.** You build it once, as above.
- **No free-form columns.** The two-zone layout is built with a table.
- **Reviews are manual.** One reminder per note, with no spaced-repetition algorithm.
- **No live co-editing.** Sharing is for reading or taking turns.

## Summary to take away

- Three zones: cues, notes and summary.
- Take notes in the wide column, write the cues at the end, summarize without looking.
- Save the structure as a template and open it from Cmd+K.
- Review after two days and after a week, with a reminder each time.
- Title with topic and date, one tag per subject, one saved search.
