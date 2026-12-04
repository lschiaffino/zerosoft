---
title: "One-page brand guide and brand kit in Design"
description: "How to write a one-page brand guide for a small team and load it as a brand kit in Design: colors, fonts, logos and workspace templates."
date: "2026-12-04"
author: "zerosoft"
tags: ["design", "canva", "guide"]
---

A team of five does not need a forty-page brand manual. It needs Monday's Instagram post and Thursday's slide deck to look like they come from the same company, whoever had time to make them. A one-page guide and a single place for colors, fonts and logos get you there.

Canva explains the concept well in [its guide to building a brand kit](https://www.canva.com/learn/how-to-build-a-brand-kit/) and in [its help center](https://www.canva.com/en_gb/help/brand-kit-best-practices/), where it states that brand kits are available on its paid and organization plans. This post takes the same problem and solves it with what Design's brand kit does today: what to decide, how to write it down, and how to load it so the rest of the team uses it without asking you.

One honest note: Design is still listed as "coming soon" on the site. What follows is what exists in the app's code today, not a promise.

## What goes on a one-page guide

One page is enough if every line answers a question someone would really ask at six in the evening with a half-finished design.

**Colors.** Pick four to six. A main color, a supporting one, a light background, a dark text color and, if needed, an alert color. Write each hex value (for example `#00a5c8`) and what it is for. If two colors do the same job, one of them is extra.

**Fonts.** One for headings, one for subheadings and one for body text. Many small brands use the same font for all three and vary only the weight. That is a valid choice and it simplifies everything.

**Logos.** The main version, a version for dark backgrounds and a square icon. Write the minimum clear space around it (for example, the height of the first letter) and a minimum size in pixels.

**Proportions and margins.** One fixed margin for every format (8% of the shorter side works well) and one alignment rule: everything left-aligned or everything centered, never mixed.

**Tone of the copy.** Two or three example sentences and a short list of words you avoid. This part does not live in Design: the kit stores colors, fonts and logos, and it has no field for tone yet. Keep it on a [Docs](/products/docs) page and link it from the guide.

## A complete example

Picture a three-person agency called Almacén Norte. Its whole guide fits in this:

```
Colors
  Main       #00a5c8  buttons, highlighted headings
  Support    #0b3c4a  dark backgrounds
  Background #f5f7f8  light pages
  Text       #1a1a1a  paragraphs
  Alert      #e5484d  errors and warnings only

Fonts
  Heading    Montserrat, heavy weight
  Subheading Montserrat, medium weight
  Body       Inter

Logos
  Main (light background), white version (dark background), square icon
  Minimum clear space: the height of the "A"
  Minimum size: 120 px wide

Margins
  8% of the shorter side, everything left-aligned
```

Check contrast before you lock the palette: text on the background color has to be readable on a phone in sunlight. A commonly used reference is a contrast ratio of at least 4.5 to 1 for normal text, according to the WCAG guidelines. Any search engine will turn up a contrast checker.

## Loading it into Design's brand kit

With the guide written, loading it is short. The kit is one per workspace. Owners and admins edit it, and everyone else applies it from the editor.

1. Open Design and go to **Brand kit**.
2. Under **Colors**, pick each value and click **Add color**. Up to 24 fit, though your guide should use far fewer.
3. Under **Fonts**, choose a font for Heading, one for Subheading and one for Body. There are 12 available (Inter, Montserrat, Playfair Display, Lora, Oswald, Caveat, Bebas Neue, DM Serif Display, Space Grotesk, IBM Plex Mono, Georgia and Arial). You cannot upload your own fonts yet: if your brand uses a paid typeface, you have to pick the closest one from that list today.
4. Under **Logos**, upload your files. PNG, JPG, GIF and WebP up to 4 MB are accepted, and up to 12 fit.
5. Click **Save**.

To make the dark-background logo look right, upload it as a PNG with a transparent background.

## How the rest of the team uses it

A kit works when using it is faster than ignoring it. In the editor, the **Brand** tab shows the three blocks:

- One click on a color applies it to whatever you have selected.
- One click on a font adds a text with that font. Text you add from the Text panel also uses the kit's fonts.
- One click on a logo inserts it on the page.

Nobody has to dig a hex value out of a chat from two months ago. And if you change the kit, new designs start with the new values; existing designs are not rewritten on their own, so you have to review the old ones by hand.

## Workspace templates: the other half of the guide

A kit prevents color and typography mistakes. Composition (where the logo goes, how big the heading is) is fixed with templates. Design ships 20 built-in templates made of shapes, text and icons with no stock photos, and any design can be saved with **Save as workspace template**.

A good start for a small team is four templates:

1. Instagram post (1080×1080).
2. Instagram story (1080×1920).
3. LinkedIn post (1200×627).
4. 16:9 presentation (1920×1080).

Build each one with the logo, the margins and a sample heading, and save it as a workspace template. Whoever needs a post starts from there. If you later move a design to another size, Design scales and centers the content but does not rearrange it intelligently, so keep one template per format instead of relying on resizing.

## What it does not do yet

So as not to overpromise, here is what is missing in the kit and in Design today:

- There is no tone-of-voice field and no suggested brand copy.
- The kit is not built by reading your website or a PDF. You enter it by hand.
- You cannot upload your own fonts.
- There is no SVG export. You get PNG, JPG and transparent PNG at 1x, 2x or 3x, and PDF where each page is an image, with no selectable text and no crop marks for print.
- There is no stock photo library, on purpose: your team uploads its own images.

If your brand depends on those, Canva is still more complete on those points. If your brand fits in a palette, three fonts and a few logos, Design's kit is enough.

## What it costs and where your files live

Design is part of the zerosoft suite, which is AGPLv3: you can [host it yourself](/blog/self-hosting-con-docker-paso-a-paso) for $0 and your logos and designs stay on your infrastructure. On zerosoft Cloud seats are not charged, so adding one more person to the design team does not change the bill. If you are coming from Canva, see the [comparison](/compare/zerosoft-vs-canva) with the parity rows one by one.

## A closing checklist

- Four to six colors with their role and hex value.
- Three fonts chosen from the 12 available.
- Main logo, dark-background version and icon.
- One margin rule and one alignment rule.
- Four templates saved in the workspace.
- A Docs page with the tone, linked from the guide.

With that, the next design can be made by anyone on the team, and it will look like the previous ones.
