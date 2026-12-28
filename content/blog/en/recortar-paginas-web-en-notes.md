---
title: "Saving web pages as notes: which clip to use and how to build a research folder"
description: "Article, full page, selection, bookmark or screenshot: when each clip in Notes fits, what it really saves, the limits, and a routine so what you save gets found again."
date: "2026-12-13"
author: "zerosoft"
tags: ["notes", "evernote", "guide"]
---

Saving a page to read later is the most common note-taking habit and the one that ends worst. A hundred links pile up in a list, half no longer open, and nobody remembers why the other half was saved. Evernote built much of its reputation on web clipping: its [Web Clipper quick start](https://help.evernote.com/hc/articles/209125877) describes clip types such as article, simplified article, screenshot, selection and bookmark.

The tool matters less than the decision you make each time: which part of the page is worth keeping. This post offers a rule for deciding and shows how it works in Notes, the zerosoft notes app.

## First, why are you saving it

Before you press the button, answer one question: do I need the content, or only the way back to it?

- **I need the content.** A figure, a pricing table, a recipe, an argument I will quote. If the page changes or disappears, it is gone. Save the text.
- **I need the way back.** A tool I might try, a documentation page I check often. The link is enough.
- **I need one paragraph.** The rest of the page is noise. Save only that.
- **I need to see how it looked.** A design, a price on a screen, an error. Save an image.

Each answer maps to a clip mode in Notes.

## The five modes and when to use them

Notes offers five, and in the clip form each one has a line explaining what it saves.

1. **Article.** Keeps the main text and the images, and leaves out menus, sidebars and footers. It is the default when you have not selected anything. Use it for long reads, posts and documentation.
2. **Full page.** Turns everything on the page into text and images. It suits product pages and pricing tables, where the important part sits in the margins the article mode trims.
3. **Selection.** Saves only the text you highlighted. If you selected something before opening the clip, this mode starts chosen. The cap is 8,000 characters.
4. **Bookmark.** Only the link, with the page title. It replaces your "read later" list.
5. **Screenshot.** Your browser lets you pick a tab or window, and Notes saves what it shows as an image. It depends on your browser allowing screen sharing; if it cannot, the option does not appear.

A practical rule: if you highlighted nothing on first read, save a bookmark. If you highlighted something, save the selection. Keep article and full page for what you will use as a source.

## How to install it

Notes clips with a bookmarklet, a browser bookmark that runs on the page you are looking at. There is no extension to install.

1. In Notes, open **Clip pages**. It shows in the empty state and in settings.
2. Drag the **Save to Notes** button to your bookmarks bar. If you cannot see the bar, show it with Cmd+Shift+B (Ctrl+Shift+B on Windows).
3. If dragging does not work, create a new bookmark and paste the code the screen shows as its address.
4. On any page, click the bookmark. A small window opens with the title, the link and the modes. You review and save with Cmd+Enter.

Because the bookmarklet sends the page as you see it in your browser, it also works for pages that require you to be signed in. That is a real difference from a clip that downloads the page from a server: the server does not have your session. When the page HTML does not arrive, Notes tries to download it on its own, and if that fails it tells you and suggests opening the page and using the bookmarklet, or saving it as a bookmark.

On a phone, if you installed zerosoft as an app, the Share option in other apps sends a link to Notes and opens the same form.

## What ends up saved

Each clip creates a note with the page title, the source link at the top and the `clip` tag. A few limits worth knowing:

- Images are copied into the note, up to **12 per clip** and up to 5 MB each. Any that cannot be downloaded stay as links.
- The HTML a clip processes is capped at 2 MB, and the resulting note at 800 blocks.
- Complex tables, embedded video and content built by scripts after the page loads can come out incomplete. If something important is missing, try full page mode or a screenshot.
- The clip does not keep the page design. It keeps the content as editable blocks.
- There is not yet a browser extension, or a "simplified article" mode apart from article.

Nothing is saved just by opening the clip screen: the note is created when you confirm.

## A routine so saved pages get found

Saving is half of it. These habits are the other half:

1. **Name what you will search for.** The title the page brings rarely says why it matters to you. Before saving, add a word of your own: "Calendly pricing 2026" instead of "Pricing".
2. **One line of why.** At the top of the clip, write a sentence: "To decide the office plan." In six months it is the only thing you will read.
3. **Weekly review.** Filter by the `clip` tag. Each note ends up in one of three places: moved to its notebook with your system's tags, turned into a task, or deleted. A note nobody moved in two weeks probably did not matter.
4. **Search before you clip.** Notes search looks through all the text, so an article-mode clip can be found by any phrase on the page, not just the title. That is what makes saving the content more useful than saving only the link. The [notebooks and tags](/blog/organizar-notas-libretas-y-etiquetas) system we described earlier works as the destination for what survives the review.

## Your clips are yours

A clip archive grows over years, and that is where it matters where it lives. In Notes you can export everything to ENEX, the Evernote format that Apple Notes, Bear, Joplin and Obsidian also read, or to HTML. If you switch tools someday, the clips go with you, with their images inside as long as they fit the file cap.

Notes runs on zerosoft Cloud, where seats are not charged, or on your own server with the AGPLv3 core at $0. If you are coming from Evernote, [migrating from Evernote to Notes](/blog/migrar-de-evernote-a-notes) covers how to bring over the notes you already have, old clips included.

## Try it today

Open [Notes](/products/notes), install the bookmarklet and save three pages you have open in tabs: one as a bookmark, one as a selection and one as an article. Tomorrow, search for a phrase from the article. That tells you whether the habit works for you.
