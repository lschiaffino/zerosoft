---
title: "How to measure whether your support agent really resolves"
description: "What counts as a resolution when an AI answers, which numbers to watch besides the resolution rate, and how they read in the Analytics tab of Agents, with a 20-minute weekly routine."
date: "2026-12-29"
author: "zerosoft"
tags: ["agents", "support", "metrics"]
---

"Our agent resolves 70% of questions." You hear it everywhere, and it almost never comes with a definition of "resolves". If the visitor got tired and closed the window, was that a resolution? If the agent gave a wrong answer with total confidence and nobody complained, was it?

Intercom, which sells its own AI agent, published a [guide to support KPIs](https://www.intercom.com/learning-center/customer-service-kpis) that separates confirmed resolution from assumed resolution and tells AI involvement apart from resolution. It is a good starting point. Here we take it to a small team with an agent on their site that wants to know, with data they already have, whether it is doing its job. We also cover what Agents measures on its own and what it does not.

## Three definitions before looking at any number

**Involvement.** Of all conversations that came in, how many the agent touched. If 90% go through the agent but it resolves nothing, that 90% only tells you the widget is well placed.

**Assumed resolution.** The agent replied and nobody stepped in. It is the easiest to measure and the most generous: it includes the visitor who left without saying a word.

**Confirmed resolution.** Someone said it helped: a thumbs up, a "thanks, done", a CSAT of 4 or 5. It is lower and more honest.

With the first one alone you fool yourself. The value is in watching all three together and noticing how far apart they drift.

## What Agents measures

In each agent's Analytics tab, over 7, 30 or 90 days, you will see:

- **Conversations and resolved.** A conversation counts as resolved when the agent replied at least once and it was not handed off to a person. That is an assumed resolution, and you should read it that way. Playground tests are left out.
- **Handoffs, with the reason.** Each handoff is classified: by a keyword you configured, by a model failure, or by the agent's own decision (with the text it gave).
- **Thumbs.** Each agent reply can be marked thumbs up or down. It is the most direct signal, but it arrives in small numbers: look at how many there are, not only the percentage.
- **Errors per tool and runs that hit the step limit.** If the agent calls a tool that fails often, the answers that depend on it come out weak even when the text sounds fine.
- **Breakdown by channel.** Conversations, resolved and handed off per channel, with Flow kept apart from the API.
- **Topics.** Grouped by keywords or, with AI scoring on, by the topic the model assigned to each conversation.

What Analytics does not have is a resolution strictly confirmed by the customer. The closest thing is combining thumbs with the quality score, which comes next.

## Quality score: estimated CSAT and your own scorecard

In Instructions, under Quality scorecard, you can turn on AI scoring. It ships off, because it uses the workspace's AI quota. When on, each conversation is scored half an hour after it goes quiet, up to 300 a day per agent, and gets:

- an estimated satisfaction from 1 to 5,
- the sentiment (positive, neutral or negative),
- a topic,
- whether it ended resolved,
- and a pass or fail for each criterion of your scorecard.

It is an estimate made by a model, not the customer's opinion. It helps you decide what to review. It is not a number to show an investor.

The scorecard takes up to 10 criteria, one per line. Write them as things you can check by reading the conversation:

```
Greets the visitor by name when it has one
Offers a meeting when they ask about pricing
Does not promise delivery dates
Quotes the refund policy when a refund comes up
```

A criterion like "is friendly" is useless: the model always says yes. "Does not promise delivery dates" works, because the answer can be checked in the text.

## The "Needs review" queue

Agents collects into a queue the scored conversations with a CSAT of 2 or less, or with a failing scorecard criterion, that nobody has marked as reviewed. You open each one, read it, and mark it "Reviewed" with a note if needed. Whether the queue reaches zero matters less than making every failure end in an action: a new help article, a clearer instruction in the brief, or one more word in the handoff list.

## Alerts when something breaks

Between one review and the next, a change in your product can break the agent on a Tuesday afternoon. Agents checks every hour for thumbs down, tool errors and step limits, and compares them with the hourly average of the previous seven days. If the last hour reaches a minimum (3 thumbs down, 5 tool errors or 3 step limits) and is at least three times that average, the workspace owner gets an email. There is a cap of one alert every 6 hours per agent, and it can be turned off agent by agent.

## A 20-minute weekly routine

1. **Open Analytics on 7 days.** Write down conversations, resolved, handoffs and thumbs down. Three numbers in a spreadsheet are enough to see the trend.
2. **Compare with the previous week.** A jump in assumed resolution with no change in thumbs or CSAT smells like visitors giving up. A drop with steady thumbs is usually a new topic the agent does not cover.
3. **Look at handoff reasons.** If one keyword concentrates many of them, it is either too broad or a topic that deserves its own help article.
4. **Empty the Needs review queue.** Ten minutes, one action per failure.
5. **Change one thing.** An article, an instruction or a criterion. If you change five, you do not know which one moved the number.
6. **Test the change before publishing it.** Agents can send a share of new conversations to a saved version and compare resolution, handoffs, thumbs and CSAT against the current one. For the step by step, see our guide to [testing an agent before publishing it](/blog/probar-un-agente-de-ia-antes-de-publicarlo).

## What you cannot measure here

Two notes so we do not promise too much. Agents does not show cost per resolution as a ready-made figure: AI usage is billed by tokens, and you see that in the workspace's consumption. And resolution is still assumed: no tool knows what the customer thought when they closed the chat. That is why the combination of thumbs, estimated CSAT and human review of a sample is worth more than any single percentage.

All of this runs in the same product as your conversations, your CRM and your help base, and if you self-host, each conversation's data stays in your own database. With a new agent, spend the first week reading the numbers without touching anything. By the second you know where it hurts.
