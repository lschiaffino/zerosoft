---
title: "How to review the diff a coding agent leaves before the PR"
description: "A ten-minute method for reviewing a coding agent's work: what to check in the diff, how to send fixes back, and what Crew does today. Crew is still in preview."
date: "2026-12-14"
author: "zerosoft"
tags: ["crew", "orca", "guide"]
---

When a coding agent finishes, the hard part starts: someone has to decide whether what it left is mergeable. Orca, the open source IDE for running several agents in parallel, gives that step its own section of docs. According to its [README](https://github.com/stablyai/orca), you can leave notes on specific changed lines and send them back to the agent to fix. We couldn't open that docs page from where we write, so we won't describe how it works inside. We can share the method we use ourselves, and which part of it Crew covers today.

Crew is the zerosoft app that runs coding agents in parallel, each in its own VM and its own branch. It is in internal preview: not everyone can open it yet. The method below works with any agent and any diff tool. Where we talk about Crew, it's marked.

## Why an agent's diff needs a different review

Code written by a person comes with context: you know who wrote it, what they were touching, what they doubted. An agent's code comes with a friendly summary and a pile of lines. Three things repeat:

- **It does what you asked, plus something else.** It renames a function "while it was there" or adds a helper nobody requested.
- **It passes the tests it wrote itself.** If the task was fixing a bug, a new test that checks the fix doesn't prove the fix is right.
- **It touches files it shouldn't.** Lockfiles, config, generated files.

So the review starts with scope, not with lines.

## The method: five passes, ten minutes

### 1. Read the request before the diff

Reread what you asked for. Write down, in one line, the change you expected. Without that line, any tidy diff looks reasonable.

In Crew the request is stored on the task, above the diff, so you can read it without leaving the screen.

### 2. Look at the file list, not the contents

Before opening a single file, count how many changed and which ones. A request to "fix the login redirect loop" that touches twelve files deserves a question. Rule out what has no reason to be there: bulk formatting, `package-lock.json` changes, CI files.

Crew shows the diff file by file, with each file's state (new, changed, deleted, renamed) and its added and removed lines. Each file collapses, and long lines scroll inside their file instead of breaking the page.

### 3. Read the tests first

Open the new tests before the code. Ask yourself whether they would fail without the fix. If the agent wrote a test that only restates the implementation, you'll see it quickly: the assertion compares the result to the same computation the code does.

### 4. Look for what's missing

A diff only shows what changed. Think about what should have changed and didn't: the migration, the translated text, the changelog entry, the error case. A short list per project helps. Ours, for any interface change:

- Is it in all three languages?
- Does it look right in dark mode and at 390 pixels wide?
- Can you use it with a keyboard?

### 5. Run the change

Reading isn't enough. Check out the branch and try the flow that changed. If it takes you more than ten minutes to be able to try it, the problem isn't the agent: it's your dev setup.

## How to send corrections back

If something is wrong, you have two paths.

**Fix it yourself.** For a one-line detail it's fastest. Check out the branch, fix, push.

**Ask the agent for another round.** For anything bigger, write a new request that includes what you saw: file, line and what you expected. "In `login.ts`, the redirect ignores the `next` parameter; make it respect it and add a test that covers it" gets solved on the first try. "This is wrong, fix it" doesn't.

Orca makes this more comfortable, because notes are written on the diff lines and travel to the agent on their own. Crew doesn't have that yet: no line notes and no follow-up on the same task. What exists is **Run again**, which starts a new task with the same request, and the option of writing a new task with your corrections. Each one works on its own branch, so they don't overwrite the previous one.

## What Crew does today in review

So you don't have to guess, this is what exists, verified in the code:

- **One VM and one branch per task.** Each task runs in a Vercel Sandbox microVM with a fresh clone of the repository, on a `crew/<title>-<id>` branch. You can have up to 6 tasks working at once per person, and each is cut off at 30 minutes.
- **Live output, read-only.** You see what the agent prints while it works. You can't type into it.
- **A diff with old and new line numbers**, stored up to 400,000 characters. If the diff is longer, Crew tells you that what you see is the beginning.
- **Open pull request** from the task. The server builds the commit and the PR with your GitHub account. The commit message is the task title and the PR uses the request: they aren't drafted from the diff yet.
- **It fails before delivering an incomplete PR.** If the agent leaves files over 1 MB, or more files than fit in the PR, the task ends as "Failed" with the `changes_too_large` error. You can still read the diff. We prefer that to a PR missing files without you knowing.
- **Your token never reaches the agent.** The GitHub token is used to clone and is removed from the VM before the agent runs. If it still shows up in the git configuration, the task fails without running anything.
- **Private by default.** Only the person who created a task sees it. With **Share with the workspace**, people in the workspace who also have that repository can read it, read-only. Only the creator opens the PR, cancels it or deletes it. Asking a colleague for a second look at the diff doesn't require handing over credentials.

## What's missing

So you don't walk away with the wrong idea: Crew doesn't yet have line notes on the diff, can't send the agent failing checks or review comments, doesn't notify you when a task finishes, runs only Claude Code and Codex and doesn't let you edit files by hand. The full list is in the app's parity table, and in our [public roadmap](/feedback-board/roadmap) we order it by what slows us down most.

There is also a basic difference with Orca: Orca runs on your machine with your own agent subscription. Crew runs in a cloud VM with a model key configured on the server, so whoever administers that server pays for the model. And because it's open source under AGPL, that server can be yours.

## A template to paste in the PR

Whatever the tool, copy this into the description of any PR that comes from an agent:

```
Original request: <one line>
Files touched: <n>, out of scope: <none / which>
Tests: <new ones and what they verify>
Tried by hand: <flow and result>
Missing: <migration, translations, changelog, or nothing>
```

Filling it in takes two minutes and forces the five passes. If you can't complete a line, the PR isn't ready.
