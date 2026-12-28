---
title: "An interview scorecard you can fill in within five minutes"
description: "How to build a short interview scorecard with criteria, a fixed scale and calibration rules, and how to run it in Hiring with blind scoring and reminders."
date: "2026-12-10"
author: "zerosoft"
tags: ["hiring", "interviews", "templates"]
---

After three interviews for the same role, the team gets together and this happens: one person says "I liked them", another says "it lacked depth", and the third can't remember what they talked about. The decision goes to whoever spoke loudest, and nothing is written down.

A scorecard makes everyone record the same things, on the same scale, before they hear anyone else. This post gives you a short format that fits in five minutes, example criteria by type of role, and the way to run it in Hiring.

## What a scorecard needs

Four pieces are enough:

1. **Criteria.** Three to six things you want to measure in that stage.
2. **A fixed scale.** With the same meaning for everyone who interviews.
3. **Evidence.** One line about what the person said or did that justifies the score.
4. **A recommendation.** An explicit decision, separate from the average.

Everything else (weights, formulas, per-question scores) adds work without improving the decision on a team of five.

## Pick criteria per stage, not one list for the whole process

A common mistake is to build a giant scorecard and ask every interviewer to fill it all in. Nobody can assess everything in a 30-minute conversation. Spread the criteria across stages:

- **First call** (20 to 30 minutes): communication, motivation for the role, salary expectations within range.
- **Technical or craft interview**: role skills, problem solving.
- **Team interview**: collaboration, how they take feedback, how they explain what they don't know.

If a stage doesn't need scoring (the offer stage, say), don't give it a scorecard.

### Examples by type of role

| Role | Criteria for the interview stage |
|---|---|
| Engineering | Role skills, solution design, technical communication |
| Support | Empathy, clarity in writing, handling hard cases |
| Sales | Discovery, objection handling, follow-up |
| Design | Visual judgment, process, working with feedback |

Write each criterion as something you can observe. "Culture" can't be scored; "explains a decision that changed after feedback" can.

## The scale: four levels, no midpoint

A 1 to 5 scale invites a default 3. With four levels, you have to lean one way. In Hiring the scale is 1 to 4, shown as Poor, Fair, Good and Excellent. Before the first interview, write down what each level means for your role:

- **1, Poor:** didn't show the skill, or answered with vague statements.
- **2, Fair:** showed it at a basic level, with gaps that matter for the role.
- **3, Good:** meets what the role asks, with concrete examples.
- **4, Excellent:** brings something the team lacks today.

With those four lines, one person's 3 and another person's 3 mean the same thing.

## Evidence and recommendation

Two more fields close the scorecard. The first is **notes**: one or two sentences about what the person said or did. "Described migrating a database with no downtime and what they'd do differently" is worth more than "strong level".

The second is the **overall recommendation**. In Hiring there are four options: strong no, no, yes and strong yes. Keeping it apart from the ratings matters because a candidate can score 3 on everything and still not be who the team needs, or the other way around. With the recommendation in view, the discussion afterward starts from the real disagreement.

## Score blind

The cheapest bias to avoid is anchoring: if you read what a more senior person wrote first, your score drifts toward theirs. The rule is simple: nobody sees the others' scores until they submit their own.

Here is how it works in Hiring for an interviewer: they score only the stage they were assigned, once, and only after submitting do they see everyone else's scorecards. People who manage the job (recruiters and hiring managers) see all of them from the start and can update their own. Since a submitted scorecard is locked, nobody adjusts a score after learning what the rest thought.

## Set it up in Hiring, step by step

1. Open the job and go to the stage editor.
2. On the right stage (say, **Interview**), fill in **Scorecard criteria** separated by commas: `Role skills, Problem solving, Collaboration`. You can add up to 10 per stage; four or five is plenty.
3. In **Interview guide**, write one question per line. Interviewers see them above the scorecard, so questions and criteria sit on the same screen.
4. Assign who evaluates on each application. Those people get a notification and see what they still owe on the Hiring home.
5. If more than 24 hours pass and someone hasn't submitted, Hiring sends one reminder (unless a scheduled interview hasn't ended yet).

A new job already comes with stages and sample criteria: Phone screen with communication and motivation, and Interview with role skills, problem solving and collaboration. Edit them for your case and you're done. To reuse them, duplicate the job from the editor: the copy carries stages, scorecards and guides.

## A template to copy

Paste this into a team doc as the agreement before interviews start:

```
Role:
Stage:
Criteria (3 to 5):
  1.
  2.
  3.
What each score means:
  1 Poor:
  2 Fair:
  3 Good:
  4 Excellent:
Guide questions (at least one per criterion):
Who interviews:
Deadline to submit scorecards: 24 hours later
```

It takes ten minutes per role, and you do it once.

## How to review the results

With the scorecards in, the decision meeting follows a short order:

1. Look at the overall recommendations first. If they match, the meeting is short.
2. If they don't, find the criterion where the scores diverge most and read the evidence notes for it.
3. Decide, and write the reason on the candidate. It stays in their timeline next to the scorecards.

If a criterion never separates anyone (everyone gets a 3), it probably doesn't discriminate: swap it for another.

## Why this belongs on your own instance

A scorecard holds opinions about people, which is some of the most sensitive data a team handles. In Hiring, candidate data is visible only to the job's team, and Hiring is part of the AGPL core: you run it on your server for $0 or on zerosoft Cloud, with your data in your own database.

What doesn't exist yet: skills tests or assessments inside the app, and one-way video interviews. If you need those today, run them elsewhere and paste the result in the notes. We keep the list of what's missing in the [public parity table](/blog/por-que-publicamos-lo-que-falta).
