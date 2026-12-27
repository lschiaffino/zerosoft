---
title: "LinkedIn and Instagram carousel, step by step in Design"
description: "How to build a multi-page carousel in Design, with sizes, margins and a workspace template, and how to export it as a PDF for LinkedIn or as images."
date: "2026-12-27"
author: "zerosoft"
tags: ["design", "canva", "guide"]
---

A carousel is a multi-page design you swipe through. On LinkedIn it goes up as a document (a PDF), and on Instagram as a batch of images. Canva has no button that says "carousel": according to [this third-party guide](https://carouselpost.io/blog/canva-carousel-post), you create a design at the size you pick, duplicate the first page and download everything together. In Design the process is similar. Here it is in full, with sizes, page structure and what it does not do yet.

One note: Design is still listed as "coming soon" on the site. Everything below exists in the app's code, and I flag what is missing.

## Pick the size before you design

From "New design" you get ready-made sizes: Instagram post (1080×1080), Instagram story (1080×1920), LinkedIn post (1200×627), A4 document, 16:9 presentation and Logo. There is also "Custom size", with width and height in pixels between 16 and 8000.

For a carousel there are two sensible paths:

- **Square, 1080×1080.** It is the Instagram post preset and works well on both channels. Fastest way to start.
- **Portrait, 1080×1350.** It is not a preset, so you type it into "Custom size". It takes more screen on a phone, and several third-party guides recommend it for carousels. If your audience reads on their phone, try it.

Pick one and stay with it. "Resize" in the "More" menu rescales and centers the content but does not relayout: a square design turned portrait ends up with empty space above and below, and you reorder it by hand.

## A seven-page structure

Most carousels that work follow a simple skeleton. A version you can copy:

1. **Cover.** A concrete promise in a sentence of eight words or fewer. Example: "How we close the month in two hours".
2. **The problem.** One page showing the before, with a real number from your team if you have one.
3. **Step 1.**
4. **Step 2.**
5. **Step 3.**
6. **Result.** What changed, stated with what you measured. If you measured nothing, drop this page.
7. **Close.** A single action: "Save this post", "Write to us" or a short link.

One headline per page, 6 to 12 words of body text, one idea per page. If you need more text, it is an article, not a carousel.

## Build the first page right, once

Everything you repeat on the other pages gets decided here, because you will duplicate it.

**Margins.** Design has no rulers yet, so use the X, Y, Width and Height fields in the "Size and position" panel. On a 1080 px canvas, an 80 px margin on each side puts the text in a box that starts at X 80 and is 920 wide. The snapping guides stick to the page edges and center, which helps with the rest.

**Colors and fonts.** If you already loaded the [brand kit](/blog/guia-de-marca-de-una-pagina-con-kit-de-marca), your colors and logos are at hand. There are 12 built-in fonts and you cannot upload your own, so choose one for headlines and one for body text from those.

**Page number.** A small text in the corner ("2/7") helps people keep swiping. You type it on each page, because Design does not number pages automatically yet.

**An arrow or indicator.** The built-in shapes and lines (there is an arrow, and lines with an arrowhead) are enough for a "keep going" cue on the right edge of the first pages.

## Duplicate, do not copy

In the pages panel, the "Page options" menu has "Duplicate page", "Move left", "Move right" and "Delete page". Duplicate the first page as many times as you need pages and change the content. A design takes up to 50 pages, far more than the ten you should use.

If an element must stay fixed on every page (a logo, a color bar), lock it on the first page before duplicating. That way you do not move it by accident while editing text.

One limit: if you fix the logo later, you fix it on every page. There are no master pages. With seven pages it takes a minute, with thirty it does not.

## Save it as a workspace template

Once a carousel works, choose "Save as workspace template" in "More". It becomes available to the whole team under Templates. Next time, whoever builds one starts from the seven finished pages and only changes the text. It is the shortest way for five people to publish with the same look without asking each other.

## Export for each channel

Open "Download". The formats are PNG, JPG and PDF, and you can choose the current page or all pages.

**LinkedIn.** Choose PDF and "All pages". You get a single file with each page in order. On LinkedIn you upload it with the document option, not the image one. One detail of Design's PDF: each page goes in as an image, so the text is not selectable. For a carousel that rarely matters, but if you want people to copy a figure, put it in the post text too.

**Instagram.** Choose PNG (or JPG, which is lighter) and "All pages". Each page downloads as its own numbered file: `my-carousel-1.png`, `my-carousel-2.png`, and so on. There is no ZIP, so the browser may ask permission to download several files. Upload the images in that order from your phone.

**Export size.** You can download at 1x, 2x or 3x. At 1080 px wide, 1x is enough. 2x helps if you will later show it on a large screen.

Export runs in your browser.

## Review it with the team

Before publishing, use "Share" to send the read-only link, or leave comments on each page. You can also use "Present" and walk through it with the arrow keys, which is the closest thing to swiping. Ask for the text review before the design review: fixing a word is cheaper than moving six elements.

## What it does not do yet

- There is no two-adjacent-pages view for continuous carousels, the kind that look like one long image.
- There are no master pages and no automatic numbering.
- There is no stock photo library, on purpose, and no charts or tables either. If you need a chart, make it in another tool and upload it as an image.
- The PDF has no selectable text and no crop marks.

## Cost

Design is part of the suite. Self-hosting costs $0 with every feature, because the core is AGPLv3. On zerosoft Cloud seats are not charged, so adding the person who reviews carousels does not change the bill. For the product overview see [Design](/products/design), and for the full side-by-side see the [comparison with Canva](/compare/zerosoft-vs-canva).
