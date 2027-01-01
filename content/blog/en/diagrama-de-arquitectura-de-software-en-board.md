---
title: "Software architecture diagram: Mermaid template in Board"
description: "How to draw your system's architecture in three layers, with a Mermaid template that becomes editable shapes in Board, and how to keep it current so it does not rot."
date: "2026-12-31"
author: "zerosoft"
tags: ["board", "excalidraw", "guide"]
---

Excalidraw+ has a [use-case page on software architecture diagrams](https://plus.excalidraw.com/use-cases/software-architecture-diagram) that explains what an architecture is and which mistakes to avoid, such as designing something more complex than needed. It is a good introduction. What a small team usually lacks is something else: a diagram somebody drew once, nobody updated, and which is wrong today.

This guide is about drawing your system's architecture in Board, the zerosoft whiteboard, and keeping the diagram true six months later. You can do all of it with your own system's data, in a single board file that belongs to you.

## Three diagrams instead of one

The most common mistake is putting everything on one canvas: services, databases, queues, users and the details of every endpoint. It becomes unreadable and nobody touches it. Split it into three layers, each in its own frame on the same board:

1. **Context.** Your system as a single box, with the people who use it and the external systems it talks to (the payment provider, the email service, the login). Ten elements at most.
2. **Components.** What is inside that box: the web app, the API, the job worker, the database, the queue. Each with one line saying which technology it is.
3. **One critical flow.** The path of a single operation that matters, for example "a customer pays and gets an invoice", step by step.

A new hire looks at the first. Whoever debugs an incident looks at the third. The middle one is what gets discussed in design reviews.

## Build the component layer with Mermaid

Drawing boxes with the mouse is slow. Typing them is fast. Board turns Mermaid into editable shapes: in the tools menu open **Mermaid to diagram**, paste the text, check the **Preview** and click **Insert**. Flowcharts, sequence diagrams and class diagrams become shapes you can move and edit. Other Mermaid types come in as an image, so for architecture it pays to stick with flowcharts.

A template for a typical web app:

```
flowchart LR
  user[Customer] --> web[Next.js web]
  web --> api[API]
  api --> db[(Database)]
  api --> queue[Job queue]
  queue --> worker[Worker]
  worker --> mail[Email provider]
  api --> pay[Payment provider]
```

Rules for a readable result:

- **One arrow, one verb.** Put text on the arrow: `api -->|reads and writes| db`. An unlabeled arrow makes people guess.
- **Fixed reading direction.** `LR` (left to right) for data flows, `TD` (top down) for layers.
- **Short, real names.** The same ones you use in code and in the team channel. If the repo calls it `billing-worker`, so does the diagram.
- **Twelve boxes per diagram at most.** Past that, split it in two.

After inserting, the diagram is a set of ordinary shapes. Arrows stay attached and follow a box when you move it, so rearranging is just dragging.

## If you prefer to describe it, let AI draw it

Board also has **Text to diagram**: you describe the system in plain language and the AI writes the Mermaid and converts it into editable shapes. It works best with flowcharts, sequences and class diagrams. It needs an AI provider configured (on zerosoft Cloud, AI is billed per token at the provider's cost times 1.2; self-hosted, you use your own key).

An example request: "Customer arrives on the web app, the web app calls an API, the API saves to Postgres and sends a job to a queue, a worker sends the confirmation email". Treat the output as a draft: check names and arrow directions, because the AI does not know your system, only what you wrote.

## The critical flow as a sequence diagram

For the third layer, a sequence diagram tells the order in time better:

```
sequenceDiagram
  participant C as Customer
  participant W as Web
  participant A as API
  participant P as Payments
  C->>W: confirms the order
  W->>A: POST /orders
  A->>P: creates the charge
  P-->>A: charge approved
  A-->>W: order created
  W-->>C: shows the invoice
```

Paste it with the same tool. Add a sticky next to it with what happens when the charge fails: that is where the diagram earns its keep.

## Keep it tidy

A diagram reads faster with a little structure:

- **One frame per layer**, with a title ("1. Context", "2. Components", "3. Payment flow"). Frames read in order and can be presented full screen.
- **Colors that mean something.** One for what we wrote, one for external services, one for data. Write the legend in a corner.
- **A date and owner note.** A small text: "Reviewed 2026-12-31, owner: Lucía". It is the first thing people check to decide whether to trust it.
- **Lock what does not move.** With Cmd+Shift+L or right click you lock titles and frames so you do not drag them by mistake.

## Keep it alive

An architecture diagram rots when updating it is a separate chore. Three cheap habits:

1. **Make the diagram review part of the change review.** If a pull request adds a service, its description says "diagram updated" with a link to the board.
2. **Put it where it is read.** In a Docs page, the `/board` block shows the board's thumbnail with a link to open it, and the thumbnail refreshes by itself while the page is open. Your internal README and the diagram end up in the same place.
3. **Use the history.** Board keeps one snapshot per hour (up to 200 per board) and restores it as a copy, so if someone breaks the diagram you go back to an earlier version without losing the current one.

To share it with an outsider, such as an auditor or a vendor, turn on the read-only link and send it. Whoever opens it sees the whole board and cannot edit, and you turn it off when they are done. If you need a file, export PNG or SVG of the whole board or of a single frame, or the frames to PDF.

## For teams that use agents

If you work with a coding agent, Board has a REST API and an MCP server. With the `add_diagram` tool an agent can add shapes and arrows between them to an existing board, and the changes show up live. You can ask it to add any service it introduces to the component diagram when it finishes a task. Review the result: the agent draws what it believes it did, not necessarily what got deployed.

## What it does not do yet

- Board does not generate the diagram from your code or infrastructure. Somebody writes or describes it.
- The newer 2026 tools of the Excalidraw+ editor are not in the editor version we run yet.
- Mermaid that is not a flowchart, sequence or class diagram comes in as an image and cannot be edited.

## What it costs

On your own server, Board costs $0 and the boards stay in your database. On zerosoft Cloud seats are not charged: you pay for usage. Text to diagram AI is billed per token. If you come from Excalidraw, your files import: see [how to migrate from Excalidraw to Board](/blog/migrar-de-excalidraw-a-board) and the [comparison with Excalidraw+](/compare/zerosoft-vs-excalidraw-plus).

If you also want to turn the diagram into tasks, the board connects to Track: each sticky becomes an issue, as we describe in the [impact and effort matrix](/blog/matriz-impacto-esfuerzo-en-board).

## Short list

- Three diagrams: context, components and one critical flow, one per frame.
- Mermaid to write them fast, Insert and edit as shapes.
- Twelve boxes at most, arrows with a verb, names equal to the ones in code.
- Date and owner on every diagram.
- Embedded in Docs, with hourly history to go back.
