---
title: "Follow-up emails that get replies: 6 templates"
description: "When to send a follow-up, how to write it in four lines, six templates to copy, and how zerosoft Inbox reminds you when nobody answers."
date: "2026-12-23"
author: "zerosoft"
tags: ["inbox", "superhuman", "email", "guide", "templates"]
---

A follow-up is an email you send because the previous one went unanswered. It rarely means the person said no. Most likely they opened it, thought "I'll answer later" and it sank in the inbox. A good follow-up puts the decision back in front of them with as little effort as possible.

Superhuman's blog has [a guide with 15 follow-up templates](https://blog.superhuman.com/follow-up-email-examples/) written around its own email client, which is paid. This post is a different take, built for a small team: a rule for when to send, six texts to paste as snippets, and the part most people skip, which is remembering to do it. That last part is handled by zerosoft Inbox, which runs on your server for $0 or on zerosoft Cloud.

## When to send it

A simple rule, adjustable by type of email:

| Situation | Wait | Max attempts |
|---|---|---|
| Request to a client (data, document, confirmation) | 2 business days | 3 |
| Proposal or quote | 3 to 4 business days | 3 |
| Cold outreach | 5 to 7 days | 2 |
| Something blocking your work | 1 day | 3, then call |

These are working guidelines, not measured results. The number of attempts matters most: after the third with no answer, switch channel or close the topic. Pushing on the same channel without adding anything new is the fastest way to land in someone's mental spam folder.

## The four lines

Every follow-up that works fits in four lines:

1. **Context:** which email you mean, in one sentence.
2. **Something new:** a fact, deadline, attachment or easier question that wasn't in the first email.
3. **Ask:** one thing to do.
4. **Exit:** an easy way to say no.

The new element is what separates a follow-up from "did you see my email?". If you have nothing new, make the question smaller: go from "what do you think of the proposal?" to "does Thursday at 11 work to go through it?".

## Six templates

Anything in braces is a field to fill in. In Inbox, a snippet with fields selects the first one when inserted, and Tab jumps to the next.

**`;fu-data`**, for an unanswered request:

> Hi {name}, following up on my email from {day}. To close this out I only need {item}. If it's easier, send me a photo of the document and I'll enter it. Thanks.

**`;fu-proposal`**, after sending a quote:

> Hi {name}, were you able to look at the proposal? If price is the issue, I can put together a smaller-scope version. If it's something else, tell me and we'll sort it out.

**`;fu-deadline`**, when there is a real deadline:

> Hi {name}, writing because we close {what} on {date}. I need your confirmation before then to include you. A yes or a no is enough.

**`;fu-meeting`**, to schedule:

> Hi {name}, here are two times: {option 1} or {option 2}. If neither works, send me three that do and I'll adapt.

**`;fu-cold`**, third touch to a new contact:

> Hi {name}, this is my last email about this. If it's not a priority today, I understand and won't push. If it is, reply with one word and I'll send the details.

**`;fu-close`**, to close a topic:

> Hi {name}, since I haven't heard back, I'm closing this on my side. If you want to pick it up later, write to this same thread.

One detail on form: always reply in the same thread, so the other person sees the whole history without searching.

## The real problem: remembering

Most follow-ups never go out because nobody remembers they were due. The fix is to let the tool hold the reminder at the moment you send the first email.

Inbox has three ways, from least to most automatic:

- **By hand, with `F`.** With the thread open, pick when you want the reminder. If the other person replies first, the reminder clears itself. If not, the thread returns to the top of the inbox at that time.
- **Automatic, per account.** In Settings > Accounts you can turn on "Remind me if they don't reply" with 1, 2, 3 or 7 days. From then on, every email you send from Inbox with that Gmail account that asks something leaves the thread with a reminder. A rule on your text decides, not AI: it counts if there is a question mark (outside links) or a common request like "let me know". A reminder you set by hand is never overwritten.
- **A scheduled reply that cancels itself.** If you write the follow-up today but want it out on Thursday, use send later and tick "Cancel if they reply". If the other person writes before the time, the message doesn't go out.

With this, the daily routine is short: open Inbox, unanswered threads appear on top with their reminder, paste the right snippet and send.

## A full example

Monday: you send a quote with "Let me know if it works". The account has the automatic reminder at 3 days, so the thread is marked for Thursday. Thursday: no answer, the thread resurfaces. You insert `;fu-proposal`, fill in the name and send. Because that second email also asks something, it gets a new 3-day reminder. If the client answers Friday, the reminder disappears. If not, the following Monday you send the third touch, which is `;fu-close`.

## What it still doesn't do

- Automatic reminders work with Gmail accounts. Not with Outlook yet.
- We tested them with a Gmail test account, not at scale with real accounts.
- The detection rule is text-based: a request phrased in an unusual way isn't caught, and there you use `F`.
- Inbox doesn't write the follow-up for you without review: AI drafting help exists, but it always shows you the text before inserting it.

To see how Inbox compares with Superhuman, there is [a comparison page](/compare/zerosoft-vs-superhuman). For the full method of emptying your inbox, read [inbox zero in a week](/blog/inbox-cero-en-una-semana-con-atajos-y-recordatorios). And if your follow-ups are sales ones going to many people, look at [CRM sequences](/blog/secuencias-de-seguimiento-que-se-cortan-solas), which stop on their own when someone replies.
