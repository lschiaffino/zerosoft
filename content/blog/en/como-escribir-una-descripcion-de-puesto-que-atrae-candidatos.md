---
title: "How to write a job description that attracts the right people"
description: "A six-block structure for describing a role, weak and strong sentence examples, and how to publish it in Hiring with a visible salary and screening questions."
date: "2026-12-22"
author: "zerosoft"
tags: ["hiring", "recruiting", "templates"]
---

A job description gets read in under a minute. In that time the person decides whether to apply, save the post for later or close it. Descriptions that open with "we are a dynamic, fast-growing company" spend that minute on nothing.

This post proposes a six-block structure for small teams, with example sentences, a template to copy and the way to publish it in Hiring. Workable, among others, offers a [library of job description templates](https://resources.workable.com/blog/style-guide-effective-job-descriptions) to edit. Here you get the same problem from another side: what to include, in what order and what to leave out when you hire one or two people a year.

## Write for one person, not a "profile"

Before you open the editor, answer three questions in writing:

1. What has to be solved six months from now for you to say the hire worked?
2. What would this person do in a normal week?
3. What will they find hardest about the job?

With those answers the description nearly writes itself. Without them it fills up with adjectives ("proactive", "passionate") that help nobody decide.

## The six blocks

### 1. A clear title

Use the name people search for, not the internal one. "Software Engineer" gets found; "Code Ninja" does not. If the role has a level, add it: "Product Designer (mid-senior)". Job search engines and Google read the title before anything else.

### 2. About the role, in three sentences

What the team does, which part of the work this is and who the person works with. Example:

> We are six people selling to small logistics companies. You will handle customer questions by chat and email, and decide with product which problems get fixed first. You report to whoever leads support.

No company history and no mission statement. If you want to tell it, it goes on the careers page, once, not in every post.

### 3. What you will do

Three to five bullets that start with a verb and describe real work:

- Weak: "Manage customer relationships."
- Strong: "Answer the day's questions and escalate to engineering whatever isn't solved within 24 hours."

If you can add a number or a frequency, add it.

### 4. What we look for

Most mistakes happen here. Separate what is essential from what is nice to have, and don't ask for more than five essentials. A list of twelve requirements scares off people who meet eight and would apply anyway if they knew that was enough.

- Essential: what, if missing, means the person can't do the job in the first month.
- Bonus: what is learned on the job or improves the result without being a condition.

Avoid "years of experience" as the only criterion. "You built an API other people use" says more than "5 years".

### 5. Conditions, with salary

Workplace (on-site, hybrid or remote), location, contract type, hours and salary range. The range brings in the most good applications and saves the most time: someone who can't reach that number doesn't apply, and you don't find out in the third interview. Some jurisdictions already require publishing it (for example Colorado, New York City and, under the EU pay transparency directive, EU countries as they write it into law). Check the rule where you hire.

### 6. What the process looks like

List the stages and the timing: "A 20-minute first call, a short paid exercise, a team interview, an answer within ten working days at most." When people know what comes next, more of them apply and fewer drop out halfway.

## A template to copy

```
Title:
Department / workplace / location / type:
Salary range (currency and period):

## About the role
(3 sentences: team, work, who they collaborate with)

## What you will do
- (verb + result, 3 to 5 bullets)

## What we look for
- (at most 5 essentials)

## Bonus
- (2 or 3 nice-to-haves)

## What the process looks like
(stages and response time)
```

## Phrases worth replacing

| Instead of | Write |
|---|---|
| "Teamwork and proactivity" | "You work with two engineers and a designer, and propose what gets done first" |
| "Competitive salary" | "USD 2,500 to 3,200 per month" |
| "Excellent communication" | "You write weekly updates that someone without context understands" |
| "Young, dynamic environment" | "Three meetings a week, the rest of the time is for work" |

## Publishing it in Hiring

Hiring understands Markdown, so the `##` headings in the template above show up as sections on the public page. The steps:

1. Create a new job. You can start from one of the four built-in templates (engineering, sales, design and support, in three languages), from a template of your own that you saved, or from a description imported from a Docs page, useful if your team already drafts its postings there.
2. Fill in department, location, workplace (on-site, hybrid or remote), type and the salary range with currency and period.
3. Decide whether the range is shown on the careers page. There is a checkbox for it: leave it unchecked and the range stays internal and isn't published.
4. Paste or adjust the description using the six blocks.
5. Add the application form questions. They can be short or long text, yes or no, one option or a number, required or optional.
6. Publish. The job appears at `/careers/<your-handle>`, with `JobPosting` structured data and a sitemap so Google for Jobs can read it.

### Screening questions with judgment

Any yes or no, option or number question can be marked as a knock-out: you set the expected answer (for example, "yes" to "Are you authorized to work in the country?" or a minimum number of years). Anyone who doesn't meet it is flagged for review, or rejected automatically if you turn that option on. The reason is recorded in the candidate's timeline, the candidate isn't told and the application can be reactivated.

A practical warning: use automatic rejection only for objective, legal requirements such as work authorization. For everything else, flagging for review lets you read before you discard. A minimum number of years rules out people who could do the job.

## After you publish

Look at where applications come from and how many pass the first stage. If you get many that don't meet the essentials, the post is ambiguous in block 4. If you get few, check whether the salary range is visible and whether the title is the one people search for. Change one thing at a time so you know what worked.

## What Hiring doesn't do yet

So you know before choosing: the careers page lives at `/careers/<handle>` and doesn't support a custom domain or a page builder yet. It also doesn't post to LinkedIn or Indeed with one click. It generates an XML feed in the format some aggregators read, but the feed isn't registered or tested with any board, so you have to sign it up yourself where it's accepted. The full list is in the [public parity table](/blog/por-que-publicamos-lo-que-falta).

Hiring is part of the AGPL core: you run it on your server for $0 or on zerosoft Cloud, and the descriptions, candidates and their answers stay in your database.
