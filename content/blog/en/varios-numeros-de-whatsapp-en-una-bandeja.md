---
title: "Several WhatsApp numbers in one shared inbox: how to organize them"
description: "How a small team runs sales, support and collections from one shared WhatsApp inbox: an owner per line, colors, who sees what and replying without duplicate chats."
date: "2026-12-21"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "guide"]
---

A small team ends up with three or four WhatsApp numbers without ever planning it. One for sales, one for support, the founder's own, and the one bought for collections. Each lives on a different phone, nobody knows which one has unread messages, and the customer who wrote to the wrong number waits for an answer nobody sees.

Periskope, which sells a WhatsApp inbox for teams, [published a guide on managing multiple numbers from one inbox](https://periskope.app/blog/how-to-manage-multiple-whatsapp-numbers-from-one-inbox). It starts from the same pain. Here is our version, built on Lines, the WhatsApp inbox in zerosoft (AGPL, self-host for $0 or zerosoft Cloud), and on what you can decide before connecting the first number.

## Before you connect anything: three decisions

An inbox with many numbers gets messy when nobody decided these things. Write them on a sheet:

1. **What each number is for.** One number, one purpose: sales, support, collections. If a number does two jobs, chats mix and reports stop being useful.
2. **Who is responsible for each one.** A person with a name, not "the team". They are the one who hears about it when the number drops.
3. **Who needs to see what.** Collections probably should not be visible to everyone.

Once that is settled, setup takes a few minutes and the rest is habit.

## Connecting the numbers

In Lines every number is a line. You connect them from Settings › Numbers, in one of two ways, chosen per line:

- **By QR code**, scanning from the phone, through our Evolution API server or your own WAHA or Evolution API gateway. This is what allows group management. It uses an unofficial WhatsApp Web session, and WhatsApp can restrict a number used that way, especially if you add many strangers at once or send messages nobody asked for.
- **With Meta's official API (Cloud API)**, for 1:1 chats, media and templates. According to [its documentation](https://docs.periskope.app/get-started/connect-whatsapp.md), Periskope does not link WhatsApp API numbers; Lines does, although we have only tested that part against a simulated API, not real WhatsApp.

A workspace takes up to 50 numbers. For a small team that ceiling never shows up.

To be straight about it: QR connection is also tested against a simulated gateway and not yet with a real number. The screens and the flow exist and work, but in our [parity table against Periskope](/products/lines) those rows are marked partial until we run them through real WhatsApp. Start with a test number.

## An owner, a name and a color per line

Settings › Numbers lists every line in a table: name, number, owner, status, the time of its last message (no content) and how many chats it has open. You can search and sort by any column, and the header stays in place while the table scrolls.

Three things are worth doing on day one:

- **Rename the line** in its own row: "Sales AR", "Support", "Collections". A bare number tells nobody anything.
- **Pick the owner.** The owner is the person in charge of the line. They always see its chats, even if the line is restricted, and if an admin lets them connect numbers they can also reconnect, rename, share and delete it. Only an admin changes the owner, and there is a button that assigns an owner to every line that has none in one step. Chats get assigned to other people: the owner answers for the line.
- **Pick a color** from the short palette. The chat list shows a dot in that color on each conversation, and the same color appears in the line selector and in "Reply from". With five numbers, seeing at a glance which one a message came in on saves mistakes.

If a line disconnects, Lines warns you and lets you scan the QR again. The line owner is the person who should get that warning.

## Who sees what

This is the most underrated part. Each line can be open to the whole workspace or restricted. What each person sees:

- An **admin** sees every line.
- A **member** sees the lines open to the whole workspace, their own and the ones shared with them.
- In your **personal space** you see the lines you added there, not the ones of a workspace.

When several lines share the same kind of access, line groups (Sales, Operations) let you give a person or a team all the lines of a group at once, including lines you add later. If you delete a group, its lines stay, without a group, and anyone who saw them only through that group stops seeing them.

A practical rule: restrict everything and open what is needed. It is easier to grant access than to explain why someone read a collections chat.

## Working with all the lines at once

The inbox has a selector: pick one line or see all of them together. The choice is remembered per person. When you see all lines, each chat shows its line badge.

The case few guides cover is a contact or a group that talks to two of your numbers. In Lines it is **one single row** with the unread of every line. Opening it shows the messages of all lines in order, without the copies a group sends to each number, and each message says which line it came in on. Reading, archiving, snoozing or closing the row applies to every line. Only the lines that person can see count.

To answer, the message field shows **Reply from**, on the line of the last message by default. Everything you send goes out on the line you pick. Disconnected lines and lines that left the group can't be picked, and a 1:1 chat can only be answered from lines that already have that chat. That last limit stops you from writing to a customer for the first time from the wrong number.

## A weekly routine

With the decisions made, upkeep is small:

- **Every morning:** open the inbox on "all lines" and go through the unread.
- **Once a week:** look at the table in Settings › Numbers. A line with a down status, or whose last message is days old, is the one to check.
- **Whenever someone joins or leaves the team:** review owners and access.

## What is still missing

- Many rows that depend on WhatsApp are tested against a simulated provider and stay partial until we try them with real numbers.
- Official Cloud API numbers do not create groups or manage members. That goes through a line connected by QR.
- There are no native apps on the App Store or Google Play. There is an installable app with push notifications.

## Price

Self-host at $0 under AGPLv3, with every feature. You run the WhatsApp gateway or pay Meta for the official API. zerosoft Cloud has a free plan to start and then you pay for usage; seats are not charged, so adding someone to the team does not change the bill. Periskope charges per seat (its Starter plan is near $25 per seat per month on [its price list](https://periskope.app/pricing)); the full comparison is in [Lines vs Periskope](/compare/periskope-alternative).

If you do not yet have a pattern for setting up your customers' groups, the next step is [a WhatsApp group template for every new customer](/blog/plantillas-de-grupo-de-whatsapp-para-clientes).
