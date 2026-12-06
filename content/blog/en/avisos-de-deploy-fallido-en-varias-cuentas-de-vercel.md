---
title: "Failed Vercel deploy alerts across several accounts"
description: "What alerts Vercel sends when a deploy fails, where they fall short if you juggle several accounts or teams, and how to build one board with Fleet."
date: "2026-12-06"
author: "zerosoft"
tags: ["fleet", "vercel", "guide"]
---

Vercel explains in its [guide to failed-deploy notifications](https://vercel.com/kb/guide/how-do-i-get-notified-when-my-vercel-deployment-fails) how to find out when a build breaks. For one project on one account, that is enough. The trouble starts when you work across your personal account, a client's team and your company's: alerts arrive from three places, each configured separately, and nobody has one view of "what is broken right now".

This post covers what Vercel gives you out of the box, the gap that opens with several accounts, and how we cover it with Fleet, the zerosoft app for watching deploys, pull requests and coding agents in one place. It also lists what Fleet does not do yet, which matters for this topic.

## What Vercel already handles

According to [Vercel's notifications documentation](https://vercel.com/docs/notifications), whoever created the deployment gets an alert when it fails, with web and email turned on by default. You change the channels in the team's notification settings, under deployment failures. To send events to a Slack channel, Vercel offers a [Slack app](https://examples.vercel.com/marketplace/slack) configured with the `/vercel subscribe` command.

That covers the typical case well: one team, one channel, someone who knows what to do when it pings. Before adding anything else, check this in every Vercel team you use:

1. Your email is active for deployment failures.
2. The subscribed Slack channel is the one people actually read.
3. Previews do not flood the channel. If everyone mutes a noisy channel, the production alert gets lost with the rest.

## Where it falls short with several accounts

Vercel's alerts work per account or team. If you manage three, you have three configurations to maintain and no screen that combines their state. Three concrete situations:

- Your deploy failed, but the alert went to the author of another commit, because a teammate did the push.
- You switched teams in the Vercel selector and forgot to check the other one.
- A production push went red at 6 pm on a Friday, and the email sat among thirty others.

An alert tells you something happened. What is missing is a place to look when you ask "is everything green?".

## One board for all accounts

Fleet connects one or more Vercel accounts or teams with a token, and one or more GitHub accounts. From those it builds three screens:

- **Now**: a summary of agents working, open pull requests, failing checks and deploys in progress, across all accounts.
- **Deploys**: the deploys of all your teams, with state (building, queued, ready, failed, canceled), branch, commit and pull request. Each project marks which deploy serves production. You can filter by project and by state.
- **Pull requests**: the open ones in your repositories, with the combined check status, auto-merge and conflicts.

For your Friday 6 pm question, filter Deploys by the **Failed** state and see every team at once. If the deploy serving production is an older green one, users are not looking at the broken build and you have time to investigate calmly.

## How to connect it, step by step

1. In Vercel, go to Account settings, then Tokens, and create a token scoped to the team you want to watch. One token per team.
2. In Fleet, open Settings and paste the token under Vercel. Use **Check token** and pick whether it is the personal account or a team.
3. Choose the projects to watch. If you pick none, Fleet watches all of them.
4. Repeat with **Connect another** for each team. The limit is 20 accounts per person.
5. Optional: connect GitHub with a read-only fine-grained token (Pull requests, Actions, Contents, Commit statuses and Metadata) and pick up to 15 repositories per account.

Fleet only reads. With the Vercel token it reads projects and deploys and never changes anything. Each person sees only their own connected accounts: the rest of the workspace does not. When you disconnect an account, Fleet deletes the token and whatever it synced.

## Limits worth knowing

We are explicit here, because on this topic the difference between "alerts" and "shows" matters:

- **Fleet does not alert you about a failed deploy.** It shows it in red in Deploys and counts it in Now, but today it sends no email, push or message for that event. The WhatsApp notice Fleet has is for coding agents: it writes to your own chat when an agent finishes or is waiting for you. For deploys, keep using Vercel's alerts and treat Fleet as the place to look.
- **It is not live.** Fleet syncs every 5 minutes or when you press **Refresh**. It does not use Vercel or GitHub webhooks yet.
- **No build logs.** You get the state and a link to the deploy in Vercel; to read why it failed you go there.
- **No redeploy or rollback.** Promoting or rolling back is still done in Vercel.
- **It keeps the 15 most recent deploys per project.** It is a view of recent activity, not a history.

## A routine that works

A short routine using both tools together:

1. Vercel alerts stay on for production, sent to a channel that more than one person reads.
2. Twice a day (at the start and before you sign off) open Now in Fleet and check the counters for failing checks and deploys in progress.
3. If something is red, go to Deploys, filter by **Failed**, open the deploy in Vercel and read the log.
4. If the red comes from a pull request, the pull requests screen shows which checks fail before you open GitHub.

That is five minutes a day, and the advantage is that it does not depend on an email arriving.

## What it costs

Fleet is part of zerosoft's AGPLv3 core. On your own server it costs $0, and the guide to run it is [self-hosting with Docker, step by step](/blog/self-hosting-con-docker-paso-a-paso). On zerosoft Cloud you pay by usage and seats are not charged. Your tokens are stored encrypted in your database, which on self-host is yours.

If what you need is an instant alert when production fails, Vercel's own alerts serve you better today. If what you need is a single view of several accounts, Fleet already has it.
