---
title: "Cycle time per team: how to measure it and see the trend"
description: "What cycle time measures, how to chart each team's median week by week in Track, how to read the 90th percentile and the scatterplot, and its limits."
date: "2027-01-02"
author: "zerosoft"
tags: ["track", "guide", "metrics"]
---

Cycle time is how long an issue takes from the moment someone starts working on it until it is done. A single number tells you little. What helps is seeing it per team and week by week, so you know whether work flows better or worse than last month, and where it gets stuck.

This guide covers how [Track](/products/track) calculates it, how to chart the trend for each team, and how to read the chart without reading too much into it.

## What Track counts as cycle time

- **Cycle time**: from the issue's first move into a status in the *In progress* category until its last close as *Done*. It comes from the issue's activity log, so nobody has to enter dates by hand.
- **Lead time**: from the moment the issue was created until it was done. It includes the time it waited in the backlog.

Three things are left out, and they are worth knowing before you look at a chart:

1. An issue that went straight from *Todo* to *Done* without passing through *In progress* has no cycle time (it still has a lead time).
2. Canceled issues don't count, and neither do issues in triage.
3. Archived issues are left out unless you tick **Include archived**.

## Step 1: make your statuses tell the truth

The number is only as good as your statuses. If the team moves issues to *In progress* when they are nearly finished, cycle time will look great and mean nothing.

In each project's status settings, check the category of every status. An **In review** status in the *In progress* category puts review time inside cycle time, which is almost always what you want: for whoever is waiting on the change, a pull request waiting for review is not done yet. The team needs one rule: when you start something, move it to *In progress*.

## Step 2: the quick picture in Analytics

In Track, **Analytics** shows **Cycle time (median)** and **Lead time (median)** for the chosen period (30 days by default), compared with the previous period. Below, the **By team** table gives each team's median next to its created, completed and open issues.

That answers the Monday question: has any team drifted far from its usual number? To see how it moved week by week, you need Insights.

## Step 3: the weekly trend in Insights

Open **Insights** in Track and pick:

- **Measure**: *Cycle time*.
- **Slice**: *Completed (week)*. Each bar is the median, in days, of the issues completed that week (weeks start on Monday).
- **Team**: the team you want to look at.

Next to the bars there is a scatterplot with one dot per issue, placed on the date it was completed, with the median drawn as a line. Clicking a dot opens the issue. The table shows, for each week, the number of issues, **Average days** and the **90th percentile**.

To compare teams with each other in a single chart, switch the slice to *Team*: one bar per team with its median for the period.

## Step 4: a dashboard with one chart per team

Time measures can't be segmented, so there is no chart with one line per team across weeks. The way to keep it at hand is a dashboard:

1. In Insights, build the chart from step 3 and click **Add to dashboard**. Pick an existing dashboard or create a new one. With *Workspace* visibility the whole team sees it; with *Personal*, only you.
2. If you want every team on the same screen, repeat with each team's filter: one widget per team, side by side.
3. If you'd rather have one chart that switches teams, save the widget **without** a team filter and use the team picker in **Dashboard filters**. Dashboard and widget filters combine: a widget filtered to one team on a dashboard filtered to another gives an empty chart.

**Export CSV** downloads the same table (period, median, count, average and 90th percentile) for a spreadsheet.

## How to read the numbers

- **Watch the median, not the average.** One issue left open for two months inflates the whole week's average. The median tells you how long a typical issue takes.
- **The 90th percentile is the tail.** If the median holds and the p90 climbs, most work flows fine but more and more things get stuck. Find them in the scatterplot: they are the dots at the top. Open a few and read their activity. They are usually issues that were too big, blocked by another team or waiting for review.
- **Weeks with few issues mislead.** With three issues completed, a single one moves the median. If the team closes little, use *Completed (month)*.
- **Read it next to lead time.** If lead time rises and cycle time doesn't, work is slow to start: the backlog grows faster than the team picks it up. That is a prioritization problem, not an execution one.
- **Don't compare people.** Teams doing different work (infrastructure and product, say) have different cycle times by nature. The useful signal is each team's trend against itself.

## What it doesn't do yet

- Time measures aren't segmented: no stacked bars by team or priority inside cycle time.
- The **Created from** and **Created to** filters work on creation date, not completion. To narrow by completion, use the *Completed (week)* slice and read only the weeks you care about.
- Each query takes up to 5,000 issues (the most recently created) and the scatterplot shows the latest 1,000.
- There is no cumulative flow diagram. For a cycle's progress there is the burn-up, in the cycle's **Progress** tab and as the *Burn-up* slice in Insights with issue count or effort.

If you are coming from Linear, Insights is built the same way (measure, slice and segment). How to move is in [the guide to migrating from Linear to Track](/blog/migrar-de-linear-a-track), and the full comparison is in [zerosoft vs Linear](/compare/zerosoft-vs-linear).

## What it costs

Self-host: $0, with the code under AGPLv3 and every feature. zerosoft Cloud has a free plan to start and then charges by usage. Seats aren't charged, so adding one more team to the dashboards doesn't change the bill.
