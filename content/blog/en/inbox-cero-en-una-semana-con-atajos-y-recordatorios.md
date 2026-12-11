---
title: "Inbox zero in a week: a method to empty your inbox with shortcuts and reminders"
description: "A seven-day plan to reach inbox zero and stay there, with decision rules, texts to save as snippets, and how to do it in zerosoft Inbox."
date: "2026-12-11"
author: "zerosoft"
tags: ["inbox", "email", "productivity", "templates"]
---

Inbox zero means every message has a decision on it: answered, archived, or set to come back on a date. You don't have to read everything. The empty inbox is what's left after you decided.

Superhuman's blog has several guides on the topic, including [a complete guide to the inbox zero method](https://blog.superhuman.com/inbox-zero-method) and one on [getting there in seven steps](https://blog.superhuman.com/inbox-zero-in-7-steps/). They are written around their own email client, which is paid. This post lays out a seven-day plan that works with any inbox and shows how to do it in zerosoft Inbox, which runs on your server for $0 or on zerosoft Cloud.

## The four decisions

Every email you open ends in one of these four outcomes. If you hesitate for more than ten seconds, it is the third.

1. **Done.** It needs nothing more from you. Archive it.
2. **Reply now.** It takes less than two minutes. Reply and archive.
3. **Snooze.** It needs work or information you don't have today. You pick when you want to see it again.
4. **Waiting for a reply.** You already wrote and the other side owes you an answer. You ask for a reminder if they don't respond.

In Inbox each outcome has a key: `E` marks done (in Gmail it takes the thread out of the inbox), `H` snoozes with options like "tomorrow morning" or "this weekend", or with a day and time picked from a calendar, and `F` reminds you if there is no reply. If the other person answers first, the reminder clears by itself. A new message on a snoozed thread brings it back before the date.

## Day 1: don't delete anything, cut the inbox

The classic mistake is starting with two thousand old emails. Don't. Pick a cutoff date, say 30 days ago. Archive everything older in one go: if something mattered, someone will ask again. Inbox brings in threads from the last 60 days of your Google account anyway, so you won't see more than that.

To archive in bulk, select emails with `X` or Shift+click and apply the action to all of them. If you slip, `Z` or the toast button undoes the last action.

## Day 2: remove what isn't for you

Before processing, reduce the volume. Three moves:

- **Newsletters and automatic notices:** move them to a folder. Inbox folders accept rules by channel, kind and name, and a folder with a plain-language description sorts new email by itself, with the option to skip the inbox and mark as read. Note that this AI sorting is email only, and so far we have tested it with the test Gmail account and test AI, not at real scale.
- **Coworkers:** workspace admins mark teammates and company numbers, and emails from company domains count as internal too. Those threads stay in the inbox but leave "To reply" and "Waiting on others", the two views that matter most for reaching zero.
- **People you can't miss:** mark them as VIP from the chat menu. The VIP tab collects their emails and their WhatsApp chats from any account.

## Day 3: the processing pass

Now do one full pass through "To reply". Rules to avoid wasting time:

- Open each thread once. When you open it, decide.
- `J` and `K` move between threads. Don't reach for the mouse.
- If the answer is one line, write it now. If it needs thought, `H` and move on.
- Never leave an email "for later" without a date. A snoozed email with no date is a lost email.

A pass over 60 threads often ends in three piles: around 25 archived, around 20 answered, and the rest snoozed with a date. Those numbers are an example split, not a measured average.

## Day 4: save the replies you repeat

Look at this week's sent mail and find phrases you wrote more than twice. Save them as snippets: text with a shortcut that you insert by typing `;` and the shortcut, or `/` and the shortcut, with the chat name available as a variable. Snippets are personal: they are not shared with a team yet.

Four to start with:

**`;thanks`**

> Thanks. I'll review it and write back before Friday.

**`;not-now`**

> Thanks for thinking of me. Now isn't the right time. If that changes, I'll reach out.

**`;details`**

> To move forward I need three things: the legal name, the tax ID and the email where the invoice should go.

**`;times`**

> I can do Tuesday afternoon or Thursday morning. Which works? If neither, send me two options of yours.

One rule for all of them: one ask per email. With two, half goes unanswered.

## Day 5: send later and undo send

Writing at 11 pm doesn't mean the email has to arrive at 11 pm. From the reply field you can schedule the send: you can edit it, send it now or cancel it, and the server sends it even if you close the tab. For messages you write tired, also turn on undo send in Settings › Display (it is off by default): pick 5, 10, 20 or 30 seconds, with a bar that counts down.

## Day 6: the morning brief

The daily brief card sits above the inbox with what you have to reply to (internal contacts excluded), due reminders and mentions of you in WhatsApp groups. It only shows your own Inbox. You can hide it until tomorrow or get it by email every morning from Settings › Notifications.

With that, the daily routine gets short:

1. Open the brief and look at the due reminders.
2. One pass through "To reply" with `J`, `K`, `E`, `H` and `F`.
3. When it reaches zero, close email. Don't reopen it until the next window.

## Day 7: pick your windows and measure

Inbox zero breaks when email becomes a tab that is always open. Pick two or three 20-minute windows a day, and outside them don't open the inbox. After a week, look at Inbox analytics: messages received and sent per day and channel, your first response time, how many chats are waiting, and when messages arrive. Only you see it. If most arrive in the afternoon, move a morning window to that hour.

## What it doesn't do yet

- Mobile apps are only partly covered, not at the level of Superhuman's.
- Snippets are not shared with a team.
- AI sorting of folders is email only and we haven't tried it at scale with real accounts.
- With Outlook, bringing in all old mail is not there, and support was tested against a mocked Microsoft Graph, not a real Microsoft 365 account.

Your Inbox belongs to your user, not the workspace: there is no admin view, and tokens are stored encrypted.
