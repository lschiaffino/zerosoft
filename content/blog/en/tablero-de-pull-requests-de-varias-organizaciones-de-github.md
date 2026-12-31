---
title: "One pull request board for several GitHub organizations"
description: "See the open pull requests of several GitHub accounts and organizations on one screen, with checks and conflicts, and what Fleet covers and what it does not."
date: "2026-12-18"
author: "zerosoft"
tags: ["fleet", "github", "guide"]
---

GitHub rebuilt its pull requests page and made it generally available, as its [changelog announcement](https://blog.github.com/changelog/2026-07-09-new-pull-requests-dashboard-is-now-generally-available/) explains: an inbox with review requests, pull requests that need fixes and ones ready to merge, default filters, and searches that combine conditions with AND and OR so one query can span several organizations. If your day happens inside GitHub, that inbox is the first thing to try.

This post starts from a different question. What do you do when you do not want to know "what is waiting on my review" but "what is stuck, red or conflicting across everything I maintain"? We will build that view with Fleet, the zerosoft app for watching pull requests, deploys and coding agents, and we will say plainly what it lacks next to GitHub.

## Two different questions

GitHub's inbox is organized around you: what you were asked, what you wrote, where you were mentioned. It is the right tool for review work.

A board grouped by repository answers something else: where work is getting stuck. It helps when:

- You maintain repositories in your personal account, your company's organization and a client's.
- You are the person who checks overall status before a meeting or at the end of the week.
- Coding agents are opening pull requests and you want to see fast which ones pass their checks.

In those cases, opening three organizations one by one costs more than the review itself.

## What Fleet shows

Fleet's **Pull requests** screen gathers the open pull requests of every GitHub account you connected, grouped by repository. For each one it shows:

- title, number, author and branch;
- lines added and deleted, with the number of changed files on hover;
- the combined status of the last commit's checks (green, red or running);
- whether it is a draft, has auto-merge on, has conflicts, or is behind the base branch;
- how long ago it was updated.

At the top there is a search by title, number, author, branch or repository, a filter by check status and, when you have more than one repository, a filter by repository. Below the list you get the latest workflow runs and recent releases.

## Step by step

1. In GitHub, go to Settings, Developer settings, Fine-grained tokens, and create a read-only token with access to the repositories you want to watch. Fleet asks for Pull requests, Actions, Contents, Commit statuses and Metadata. A fine-grained token belongs to a single owner (your account or one organization), so you will create one per owner.
2. In Fleet, open Settings, paste the token under GitHub and use **Check token**.
3. Pick the repositories. The cap is 15 per account, so choose the ones that matter: the ones that actually receive pull requests.
4. Repeat with **Connect another** for each organization. You can have up to 20 connections across GitHub and Vercel.
5. Open **Pull requests**. Fleet syncs every 5 minutes or when you press **Refresh**.

## Four filters to triage in five minutes

Once connected, these reads tell you more than scanning the whole list:

**Red checks.** Filter by "Checks failing". These are pull requests nobody can merge without extra work. If one repository shows several, something on the base branch is probably failing, not each change.

**Conflicts.** Look for the "Conflicts" mark. A conflicting pull request does not move on its own, and the longer it waits, the harder it is to resolve. "Behind the base branch" is the mild version of the same problem.

**Auto-merge.** Pull requests with auto-merge on are only waiting for checks to pass. You do not need to look at them.

**The old ones.** Check the updated time at the end of each row. A pull request untouched for two weeks is a pending decision: merge it, close it or ask.

With twenty open pull requests, this pass leaves two or three that need a person today.

## What Fleet does not do

Here the board falls behind GitHub, and you should know before relying on it:

- **It does not show review requests or review state.** It does not know whether you were asked to review or whether a pull request is already approved. Use GitHub's inbox for that.
- **It is read-only.** You cannot review, comment, merge or close from the app. Each row links to GitHub.
- **It loads the 30 most recently updated open pull requests per repository.** In a repository with more, the oldest do not appear.
- **It does not show each check or its logs.** Only the combined status of the last commit.
- **It is not instant.** It does not use GitHub webhooks yet: it syncs every 5 minutes or on **Refresh**.
- **It does not alert you.** A pull request turning red shows on the board, but Fleet sends no message for that event. Fleet's WhatsApp messages are for coding agents.

## Using it with GitHub

A short routine that uses each tool for what it does best:

1. At the start of the day, open GitHub's inbox and clear what you were asked to review.
2. Before closing the week, open **Pull requests** in Fleet, filter by red and by conflicts, and decide what gets unblocked on Monday.
3. If you work with coding agents, Fleet's **Now** screen sums up agents working, open pull requests and red checks in one summary.

## Privacy and cost

Your GitHub token is stored in your database, and each person sees only their own connections, not the rest of the workspace. When you disconnect an account, Fleet deletes the token and what it synced. Because the token is read-only, the worst Fleet can do with it is read.

Fleet is part of zerosoft's AGPLv3 core. Self-hosting costs $0 (there is a guide in [self-hosting with Docker step by step](/blog/self-hosting-con-docker-paso-a-paso)). On zerosoft Cloud you pay for usage and seats are not charged. If your problem is Vercel rather than GitHub, read [failed deploy alerts across several Vercel accounts](/blog/avisos-de-deploy-fallido-en-varias-cuentas-de-vercel).
