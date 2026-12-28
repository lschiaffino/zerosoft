---
title: "A recommendation quiz that captures leads, step by step in Forms"
description: "Build a quiz that recommends a plan from the answers and drops the contact into your CRM: points per option, endings by score, UTM tracking and which numbers to watch."
date: "2026-12-08"
author: "zerosoft"
tags: ["forms", "typeform", "guide"]
---

A recommendation quiz asks something useful for the person answering ("which plan fits me?") and something useful for you ("who am I talking to, and about what?"). At the end they see a recommendation and you keep an email plus the answers behind it. Typeform has [lead generation quiz templates](https://www.typeform.com/templates/c/quizzes/lead-generation-quizzes/) and [published case studies](https://typeform.com/help/a/how-beardbrand-generated-150-k-leads-with-a-stylish-personality-quiz-360054175992) that show the idea. This is the version for Forms, zerosoft's forms app, with what each piece does and where its limits are.

## The example we will build

An invented design studio (the numbers are made up) sells three website maintenance packages. The quiz has four questions, an email field and three endings:

- **Self-service:** a guide and a 15-minute call.
- **Base:** monthly changes and email support.
- **Full:** unlimited changes and a meeting every two weeks.

Each answer adds points, and the total decides which ending people see.

## Step 1: start from the Quiz template

In Forms click **New form**, pick the **Quiz** template and turn on **With logic**. It comes with three sample questions, a score variable called `score` and two endings ("You scored {{score}} out of 3"). It is good for seeing the mechanics work. You will replace all of it, but keep it open next to what you build.

The `score` variable always exists, and in any question or ending text you can insert `{{score}}` to show the total.

## Step 2: questions with points per option

In the **Questions** tab add multiple choice questions. Each option has a points field (the editor calls it "Points for option n"): when someone picks it, that number is added to `score`. Negative values work too, from -1000 to 1000.

For the example studio:

| Question | Options and points |
|---|---|
| How many times a month does your site change? | Almost never (0), Once or twice (1), More than three (2) |
| Who edits it today? | I do (0), Someone on the team now and then (1), Nobody knows how (2) |
| What happens if the site is down for a day? | Nothing serious (0), We lose inquiries (1), We lose sales (2) |
| How much time do you want to spend on it? | I enjoy it (0), Just enough (1), None (2) |

The maximum is 8 points and the minimum is 0. A design tip: do not always put the highest-scoring option last. If people notice, they answer for the result they want instead of the one that fits.

## Step 3: three endings and the rules that pick them

Under **Endings** use **Add ending** until you have three: `end_self`, `end_base` and `end_full`. Write the recommendation in each. You can insert the name and the score: "Thanks, {{name}}. You scored {{score}} out of 8: the Base package fits you". Each ending can also redirect to an https address (the package page or a booking calendar, for example), carrying the answers and the score as URL parameters.

Now the logic. Open the **Logic** tab, pick the last question (the email, from step 4) and create three rules, in this order:

1. If **Variable** `score` **is at least** 6, **jump to** Ending `end_full`.
2. If `score` **is at least** 3, **jump to** Ending `end_base`.
3. **Always**, **jump to** Ending `end_self`.

Order matters. The editor says it plainly: rules run in order when someone leaves the question, and the first matching jump wins. A score of 7 meets the first two conditions and stays with the first. The third, with no conditions, catches everyone else.

## Step 4: the email before the result

Make the email question **required** and put it last, right before the ending shows. This is the most debatable design decision in the quiz:

- **Email before the result:** nearly every contact you collect is someone who wanted to see their recommendation. But some people drop out at that question.
- **Result before the email:** more people finish, but the ending closes the response and there is no place left to ask for contact details.

The **Summary** tab shows **Drop-off** per question: the share of visits that reached each one. That is the number to decide with. If 60% reach the email question and only 30% answer it, try wording that explains what the email is for, or add the consent checkbox under **Hidden fields, variables and consent**.

Partial responses (people who left halfway) are saved only if the person agrees to send them, so do not count on them as a contact list.

## Step 5: know where each response came from

In that same advanced block, under **Hidden fields**, type `utm_source, utm_campaign`. When you share the quiz with a link like `/f/your-form?utm_source=newsletter&utm_campaign=december`, each response stores those values without the person seeing them. If you embed the quiz with the **Embed inline** option, the frame passes along the page's UTM parameters.

## Step 6: get the contact into the CRM

In **Settings**, under **Integrations**, turn on **Create a CRM contact from each response** and choose which question is the email and which the name. It needs the [CRM](/products/crm) app in the workspace.

Two rules worth knowing:

- A new email creates a contact. If that email already belongs to a contact, the response is saved as a separate note marked unverified and the contact is left alone. Anyone can type someone else's email into a public form.
- The contact gets the fields you mapped. The score and the other answers are not copied onto the contact: they live in the Forms response, in the CSV export and in the webhook.

If you want the score to trigger something (tag the contact, alert sales when the ending is `end_full`), use the **Forms: response submitted** trigger in [Flow](/products/flow). The event carries the answers, the hidden fields, the variables (that is where `score` is) and the ending.

## Step 7: publish and measure

Click **Publish** and under **Share** choose how to show it: public link, embed, iframe, popup button or QR code. For a campaign with a deadline you can close the form by date or by number of responses.

What to look at in the first week:

1. **Completion rate** (visits that end in a response). If it is low, shorten the quiz.
2. **Drop-off per question.** A sharp fall at one question points at that question, not at the quiz.
3. **Ending split.** If 90% land on `end_self`, the score cutoffs are wrong for your audience. Change the 6 and 3 in the rules, not the questions.

## Forms limits today

- There is no formula editor: variables support set, add, subtract, multiply and divide. That is enough for a points quiz.
- Jumps only go forward or to an ending, the same as in Typeform.
- There is no A/B testing of two quiz versions yet, no payments inside the form and no custom domain for forms. There are no native integrations such as Google Sheets or a Zapier app either: the routes are CSV, the signed webhook, the API and Flow.
- A form allows up to 20 endings, 150 questions and 20 rules per question.

## Price

Self-hosting costs $0 with the full AGPLv3 core. On zerosoft Cloud seats are not charged: you pay for usage. With the quiz on your own server, the responses and captured emails stay in your database, not a form vendor's. For the full comparison see the [Typeform alternative](/compare/typeform-alternative), and if your question is a different one, the [NPS survey in Forms](/blog/encuesta-nps-con-forms) uses the same logic rules for another goal.
