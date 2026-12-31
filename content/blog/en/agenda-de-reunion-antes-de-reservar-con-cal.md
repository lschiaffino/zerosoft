---
title: "Ask for the agenda at booking: pre-meeting questions in Cal"
description: "How to make every meeting arrive with a topic, context and goal: questions on the booking page, a reminder built with workflows, and where to read the answers."
date: "2026-11-30"
author: "zerosoft"
tags: ["cal", "meetings", "agenda"]
---

Most team meetings open with five minutes of "so, what were we here to talk about?". The person who booked knows the topic. The person who received the request does not. The agenda ends up in a loose message nobody can find when the meeting starts.

Meeting guides, such as [Calendly's piece on how to run a team meeting](https://calendly.com/blog/how-to-run-a-team-meeting), agree that the agenda has to exist before the meeting. Here is a version you can build with Cal: the agenda is requested at the moment someone books, and the answers are stored with the booking.

## Why ask at booking time

Someone who just picked a slot has already decided to talk to you. They are most willing to answer two or three questions right then. If you wait for a follow-up email, the answer arrives late or never.

Asking at booking has three concrete effects:

- You learn whether the meeting is needed. Some requests are solved with a link.
- You arrive with the context read, so a 30-minute meeting does the work of a 45-minute one.
- You can route: a billing topic should not land with the same host as a technical one.

## Step 1: three questions, not ten

In **Cal → Event types**, open the event type and find **Custom questions**. Each question has a label, a type and a required flag. The available types are: text, long text, number, phone, yes/no, dropdown, single choice and multiple checkboxes. Option-based questions accept up to 50 options.

A set that works for a working meeting:

1. **What do you want to settle in this meeting?** Long text, required.
2. **What kind of meeting is it?** Dropdown: "Decide something", "Review progress", "Ask for help", "Get to know each other". Required.
3. **Is there a document we should read first?** Text, optional. Ask for a link.

The second question does the most to keep things organized. With four fixed options you can search and filter later. With free text you can only read.

A practical rule: every required question costs some booking conversion. Make required only the one you could not replace with a two-minute chat at the start.

## Step 2: put the context in the description

The event type has a description field. Use it to tell the guest what will happen and what to bring. An example for a weekly review:

> A 30-minute review. For the first five minutes we go over what was left from last week, then we take your topics in the order you listed them. If you need a decision, write it in the first question.

Two sentences are enough. What matters is that the guest reads what is expected of them before reaching the questions.

## Step 3: prefill the answers

Questions accept values from the booking page URL. If you share a link like `/book/your-handle/review?type=Ask%20for%20help`, the dropdown appears already selected, as long as the value matches one of the options. This helps when different buttons on your site point to the same event type, or for links inside an email.

[Routing forms](/blog/formularios-de-ruteo-en-cal) use the same mechanism: they ask first and send the person to the right event with the answers already filled in, so nobody answers twice.

## Step 4: a reminder that repeats the agenda

A Cal workflow sends an email before the meeting. Steps can go to the guest or the host, X minutes before or after the start, each with its own subject and body. There are up to 10 steps per event type. Available variables include `{{guest.name}}`, `{{host.name}}`, `{{event.title}}`, `{{start}}`, `{{end}}`, `{{link}}`, `{{manage}}` and `{{reconfirm}}`.

A step for the guest, 24 hours before (1440 minutes):

> **Subject:** Tomorrow: {{event.title}}
>
> Hi {{guest.name}}, see you {{start}}. If you want us to cover something specific, reply to this email with the topic before the meeting. If you can no longer make it, change or cancel here: {{manage}}

And one for you, 60 minutes before:

> **Subject:** In one hour: {{event.title}}
>
> Open the booking in Cal → Bookings and read the answers before joining.

One thing to know: the answers to the questions are not yet among the workflow variables. That is why the host reminder points to the booking instead of copying the text. Also, workflows go out from the hourly cron, so an email can arrive up to an hour after its scheduled time. That does not matter for a 24-hour reminder. It does for a 10-minute one.

If you turn on steps, they replace the default 24-hour reminder. Keep that in mind so you do not end up with none. More on building sequences in [fewer no-shows in meetings with Cal](/blog/menos-ausencias-en-reuniones-con-cal).

## Step 5: read the answers

Answers are stored with the booking. You will find them in three places:

- **Cal → Bookings**: open a booking's details and an Answers section shows up. You can search and filter by status and date.
- **Webhooks and API**: the `booking.created` payload includes `answers`, and `GET /api/v1/calendar/bookings` returns them, so you can send them to a note or a ticket.
- **CSV export**: answers go in one column.

The last one matters if you do a monthly review. Export, filter by the meeting-type question and count how many were "Ask for help". If it is half of them, you may need an FAQ document, not more meetings.

## A shared agenda for the meeting itself

The answers are the starting point. For the meeting, create a note in Docs or Notes with three headings: decisions, tasks and topics for next time. Paste the guest's answers at the top. When you finish, each task has an owner and a date. Larger actions can move to Track. We cover it in [meeting notes that end up as tasks](/blog/notas-de-reunion-que-terminan-en-tareas).

## What Cal does not do yet

- Answers cannot be inserted into workflow emails.
- There is no separate "agenda" field: it is a question like any other.
- The meeting summary is done by Calls, not Cal, and for now it only joins Google Meet meetings.

## Summary

1. Three questions, one of them with fixed options.
2. A two-sentence description on the event type.
3. A workflow 24 hours before that asks for the topic by email.
4. Read the answers in Bookings before joining.
5. Export the CSV once a month and adjust the questions.

Cal's code is open, so you can check how answers are stored, and with self-hosting they live in your own database. If you are coming from another tool, [migrating from Calendly to Cal](/blog/migrar-de-calendly-a-cal) takes a few minutes.
