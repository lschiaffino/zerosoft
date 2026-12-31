---
title: "Conditional branches in Flow: If, Switch and Filter"
description: "When to use Filter, If or Switch so a flow does different things depending on the data, with a lead-by-amount example, the 13 operators and the real limits."
date: "2026-12-19"
author: "zerosoft"
tags: ["flow", "zapier", "guide"]
---

A contact form brings three kinds of messages: people who want to buy, people who need support, and spam. If the flow treats them all the same, someone wastes time reading what isn't theirs. The fix is conditional logic: the flow looks at the data and picks a path.

Zapier solves this with two pieces, Filter and Paths, and [its blog explains them](https://zapier.com/blog/zapier-paths-conditional-workflows/) with the same idea: a filter decides whether the Zap continues or stops, and Paths splits one run between several possible outcomes. Flow has three nodes for the same job (Filter, If and Switch). Here is when to use each, how they are set up, and what limits they have today.

## The three nodes in one line

- **Filter**: continues only if the conditions are met. If not, that branch is cut and the run ends there.
- **If**: has two outputs, True and False. Use it for "this or that".
- **Switch**: compares one value against a list of cases. Each case has its own output, plus a "Default" output for anything that matches none of them.

The rule of thumb: if you don't care what happens to the items that fail, use Filter. If you want something different in each case, use If (two paths) or Switch (three or more).

## How conditions are built

Filter and If share the same editor. Each condition has three parts: a value on the left, an operator and a value on the right. Values accept templates, such as `{{trigger.body.amount}}` or `{{nodes.classify.output.category}}`.

**Add condition** adds as many as you need, and the **Match** selector decides how they work together: "All conditions" or "Any condition". There is one mode per node. If you need "A and (B or C)", chain two nodes: one with B or C set to "Any", then another with A.

The 13 operators:

| Operator | What it does |
|---|---|
| `equals`, `not_equals` | If both sides are numbers it compares them as numbers (`10` and `10.0` are equal); otherwise as text. |
| `contains`, `not_contains` | On text it ignores case. If the value is a list, it looks for an equal element. |
| `starts_with` | Text that begins with another, case-insensitive. |
| `gt`, `gte`, `lt`, `lte` | Numeric comparison. If either side isn't a number, the condition is false. |
| `exists`, `not_exists` | The value is there or it isn't (empty counts as missing). |
| `is_true`, `is_false` | `true`, `"true"`, `1` and `"1"` count as true. |

Two details that save confusion. A node with no conditions is always true, so an empty Filter lets everything through. And numeric comparisons fail quietly toward "false": if `{{trigger.body.amount}}` arrives as `"$1,200"`, the symbol and the comma make it not a number, and a `gt` against 1000 never matches. Clean the value first (with a Set or code node) or check it with a dry run.

## Example: leads by amount

A webhook receives quote requests with an `amount` field. You want three treatments: over 5,000 goes to one person, between 1,000 and 5,000 to another, and the rest lands in a table to review once a week.

1. **Webhook trigger**, with the form pointing at its URL.
2. **Filter** with one condition: `{{trigger.body.email}}` `exists`. It cuts submissions without an email before they cost anything.
3. **If** with `{{trigger.body.amount}}` `gte` `5000`.
4. On **True**: an email node to the owner of large accounts.
5. On **False**: a second **If** with `{{trigger.body.amount}}` `gte` `1000`. True emails the other owner; False adds a row to a Flow table.

Two Ifs in a chain give three paths. With numeric ranges that is the natural shape, because Switch compares for exact equality and doesn't understand "greater than".

## Example: classify with AI, route with Switch

When the decision is text rather than a number, Switch reads better. The `classifyInbound` template that ships with Flow does exactly this: an AI node in classify mode puts each message in a category (Sales, Support or Billing) and a Switch reads `{{nodes.classify.output.category}}`.

In the Switch you enter the cases as a list, one per row with **Add case**: `Sales` and `Support`. Each one creates an output (Case 1, Case 2) and everything else leaves through **Default**. In the template, Billing lands there.

The comparison is exact text, after templates are resolved. `Sales` and `sales` are different cases, so if an AI produces the category, define the categories with the same spelling as the cases. And since the Default output always exists, connect it to something: an alert to a person tells you that a value you didn't plan for showed up.

## What happens to what gets cut

When a Filter doesn't let an item through, the step is recorded as cut ("Stopped here" in the history) and the run carries on through the other branches, if there are any. A cut doesn't trigger retries or the error branch, so there is no need to hunt for a failure where the data simply didn't qualify.

Branches leaving the same node run in order, one after the other. If two branches have to end together, the **Merge / Aggregate** node waits until every node connected to it has run, and then executes once. That is why it shouldn't be connected to both outputs of an If: one of them never runs and the Merge never executes.

## Test before you turn it on

The **Dry run** button executes the flow without sending emails or changing anything in your apps. Conditions, data steps and AI steps do run, so you can see which branch each test input takes. Try one case per branch, and an extra one with an empty field.

## What isn't there yet

Flow has no nested condition groups inside one node (you chain nodes instead, as above). Switch compares for equality, with no ranges or wildcards. And each case adds an output to the canvas: with many cases the flow gets hard to read, and that is the moment to split it in two.

## Cost

Self-hosting costs $0 and runs aren't metered. On zerosoft Cloud you pay by usage (clicks, bookings, emails and storage) and seats are not charged, so adding branches doesn't add a line to the bill by itself. For how Zapier counts steps, see [how many tasks an automation uses](/blog/cuantas-tareas-gasta-una-automatizacion).

If you are coming from Zapier, the [full comparison](/compare/zerosoft-vs-zapier) shows what Flow has and what is missing. For the case where a branch fails instead of being cut, continue with [when a flow fails](/blog/cuando-un-flow-falla), and to decide what to automate first, [what to automate first](/blog/que-automatizar-primero). It all lives in [Flow](/products/flow).
