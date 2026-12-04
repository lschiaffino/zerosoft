import { createHmac } from "crypto";
import { e2eDb } from "./helpers/db";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { PHONE, settle } from "./responsive-audit";

/**
 * Track: pedidos desde Slack (como Linear Asks), con el Slack falso. El admin
 * (demo) conecta Slack; en los ajustes del team, Integraciones, elige un canal
 * con un emoji y una plantilla. Una reacción con ese emoji, firmada como la
 * manda Slack a Events, crea el pedido en el triage del team a nombre de la
 * integración, con quien pidió (sin cuenta en zerosoft) en la descripción y el
 * hilo vinculado, y el acuse sale al hilo de ese canal. Una segunda reacción
 * no crea otro. Quitar el canal deja el estado vacío. A 1280 y a 390 sin
 * scroll lateral, áreas de 40 px en el teléfono y capturas en los cinco
 * aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS =
  process.env.E2E_SHOTS_DIR ?? (process.env.CI ? "e2e-results/shots" : "");
const LOOKS = ["current", "lines", "classic", "liquid", "retro"] as const;
const EVENTS = "/api/track/slack/events";

async function shot(page: Page, name: string) {
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function sql(
  statement: string,
  args: Array<string | number | null> = [],
) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args }))
      .rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function ok<T>(
  res: Promise<import("@playwright/test").APIResponse>,
): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function noHorizontalScroll(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
}

async function tallEnough(target: Locator) {
  const box = await target.boundingBox();
  expect(box, "visible").not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(40);
}

async function openTeamIntegrations(page: Page, teamId: string) {
  await page.goto(`/en/app/track/team/${teamId}`, { waitUntil: "networkidle" });
  const drawer = page.getByTestId("track-project-drawer");
  // Un clic antes de que la página hidrate se pierde: se repite hasta que el drawer abre.
  await expect(async () => {
    if (!(await drawer.isVisible()))
      await page.getByTestId("track-project-settings").click();
    await expect(drawer).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 90_000 });
  await drawer.getByTestId("track-settings-tab-integrations").click();
  return drawer;
}

/** Una reacción firmada como la manda Slack a Events. */
async function slackReaction(
  request: APIRequestContext,
  input: { channel: string; ts: string; reaction: string; teamId: string },
) {
  const body = JSON.stringify({
    type: "event_callback",
    team_id: input.teamId,
    event: {
      type: "reaction_added",
      user: "UEXT_REACTOR",
      reaction: input.reaction,
      item: { type: "message", channel: input.channel, ts: input.ts },
    },
  });
  const ts = Math.floor(Date.now() / 1000);
  const sig = `v0=${createHmac("sha256", "fake-signing-secret").update(`v0:${ts}:${body}`).digest("hex")}`;
  return request.post(EVENTS, {
    headers: {
      "content-type": "application/json",
      "x-slack-request-timestamp": String(ts),
      "x-slack-signature": sig,
    },
    data: body,
  });
}

/** Capturas del bloque de pedidos en los cinco aspectos, claro y oscuro, sin scroll lateral. */
async function looks(
  page: Page,
  section: Locator,
  name: string,
  buttons: Locator[],
) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate(
        (l) => document.documentElement.setAttribute("data-look", l),
        look,
      );
      await settle(page);
      await noHorizontalScroll(page);
      for (const b of buttons) await tallEnough(b);
      await section.scrollIntoViewIfNeeded();
      await shot(page, `track-slack-asks-${name}-${look}-${scheme}`);
    }
  }
  await page.evaluate(() =>
    document.documentElement.removeAttribute("data-look"),
  );
  await page.emulateMedia({ colorScheme: "light" });
}

test("Slack Asks: el dueño elige el canal, una reacción crea el pedido en triage y el hilo recibe el acuse (1280 y 390)", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(600_000);
  const install = await request.get("/api/track/slack/install", {
    maxRedirects: 0,
  });
  expect(install.status(), await install.text()).toBeGreaterThanOrEqual(300);
  const ws = String(
    (
      await sql(
        "SELECT workspace_id FROM track_slack WHERE installed_by = (SELECT id FROM users WHERE email = 'demo@zerosoft.ai') LIMIT 1",
      )
    )[0]?.workspace_id,
  );
  expect(ws).toBeTruthy();
  // El canal del Slack falso puede haber quedado prendido para otro team de una corrida anterior.
  await sql(
    "DELETE FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = 'C_ENG'",
    [ws],
  );

  const team = await ok<{ id: string }>(
    request.post("/api/track/projects", { data: { name: `Asks ${uid()}` } }),
  );
  await ok(
    request.patch(`/api/track/projects/${team.id}`, {
      data: { triageEnabled: true },
    }),
  );
  const tplName = `Access ${uid()}`;
  await ok(
    request.post(`/api/track/projects/${team.id}/templates`, {
      data: {
        name: tplName,
        fields: [
          {
            id: "why",
            label: "Why do you need it",
            type: "text",
            required: true,
          },
        ],
      },
    }),
  );

  // 1280: sumar canales con pedidos está en pausa: el dueño (el admin demo) lo intenta y ve el aviso, sin que se agregue.
  await page.setViewportSize({ width: 1280, height: 800 });
  const drawer = await openTeamIntegrations(page, team.id);
  const section = drawer.getByTestId("track-team-asks");
  await expect(section).toBeVisible({ timeout: 90_000 });
  await expect(section.getByTestId("track-team-asks-empty")).toBeVisible();
  await section.getByTestId("track-team-asks-channel").selectOption("C_ENG");
  await section.getByTestId("track-team-asks-emoji").fill(":ticket:");
  await section
    .getByTestId("track-team-asks-template")
    .selectOption({ label: tplName });
  const refused = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/track/integrations/slack/asks" &&
      r.request().method() === "POST",
  );
  await section.getByTestId("track-team-asks-add").click();
  expect((await refused).status()).toBe(409);
  await expect(section.getByTestId("track-team-asks-error")).toContainText(
    "paused",
  );
  await expect(section.getByTestId("track-team-ask")).toHaveCount(0);

  // Un canal que ya estaba (de antes de la pausa) sigue andando si este es el único workspace con ese Slack: se le da
  // un Slack propio para la prueba (otras pruebas conectan el mismo Slack falso a sus workspaces).
  const slackTeam = `T_ASKS_${uid().toUpperCase()}`;
  await sql("UPDATE track_slack SET slack_team_id = ? WHERE workspace_id = ?", [
    slackTeam,
    ws,
  ]);
  const tpl = (
    await sql(
      "SELECT id FROM track_issue_templates WHERE project_id = ? AND name = ?",
      [team.id, tplName],
    )
  )[0];
  await sql(
    "INSERT INTO track_slack_ask_channels (id, workspace_id, project_id, channel_id, channel_name, emoji, template_id, created_by) VALUES (?, ?, ?, 'C_ENG', 'eng', 'ticket', ?, (SELECT id FROM users WHERE email = 'demo@zerosoft.ai'))",
    [`ask_${uid()}`, ws, team.id, tpl ? String(tpl.id) : null],
  );
  try {
    await page.reload({ waitUntil: "networkidle" });
    const again = await openTeamIntegrations(page, team.id);
    const row = again
      .getByTestId("track-team-asks")
      .getByTestId("track-team-ask");
    await expect(row).toHaveCount(1, { timeout: 90_000 });
    await expect(row).toHaveAttribute("data-channel-id", "C_ENG");
    await expect(row).toContainText("#eng");
    await expect(row).toContainText(":ticket:");
    // Con mouse rigen los tamaños de escritorio; los 40 px se miran en el teléfono (tacto).
    await looks(page, again.getByTestId("track-team-asks"), "1280", []);

    // La reacción en Slack crea el pedido (de alguien sin cuenta), en triage, y la segunda no crea otro.
    const msgTs = `${Math.floor(Date.now() / 1000)}.${String(Math.floor(Math.random() * 900000) + 100000)}`;
    expect(
      (
        await slackReaction(request, {
          channel: "C_ENG",
          ts: msgTs,
          reaction: "eyes",
          teamId: slackTeam,
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await slackReaction(request, {
          channel: "C_ENG",
          ts: msgTs,
          reaction: "ticket",
          teamId: slackTeam,
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await slackReaction(request, {
          channel: "C_ENG",
          ts: msgTs,
          reaction: "ticket",
          teamId: slackTeam,
        })
      ).status(),
    ).toBe(200);
    const asks = await sql(
      "SELECT issue_id, via, requester_user_id FROM track_slack_asks WHERE workspace_id = ? AND channel_id = ? AND message_ts = ?",
      [ws, "C_ENG", msgTs],
    );
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ via: "emoji", requester_user_id: null });
    const issueId = String(asks[0].issue_id);
    const issue = (
      await sql(
        "SELECT project_id, triage, source, title FROM track_issues WHERE id = ?",
        [issueId],
      )
    )[0];
    expect(issue).toMatchObject({
      project_id: team.id,
      triage: 1,
      source: "slack",
      title: `Fake request ${msgTs}`,
    });
    // El acuse sale al hilo del mensaje, en ese canal (después de responderle a Slack).
    await expect
      .poll(
        async () =>
          (
            await sql(
              "SELECT status FROM track_integration_outbox WHERE workspace_id = ? AND provider = 'slack' AND json_extract(payload, '$.channel') = 'C_ENG' AND json_extract(payload, '$.thread_ts') = ?",
              [ws, msgTs],
            )
          ).map((r) => r.status),
        { timeout: 30_000 },
      )
      .toContain("sent");

    // El issue muestra quién pidió y el hilo de Slack.
    await page.goto(`/en/app/track/issues/${issueId}`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByText("Requested in Slack by Outside Requester"),
    ).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("track-issue-links")).toContainText(
      "Request from Outside Requester",
    );
    await shot(page, "track-slack-asks-issue-1280");
    await page.emulateMedia({ colorScheme: "dark" });
    await shot(page, "track-slack-asks-issue-1280-dark");
    await page.emulateMedia({ colorScheme: "light" });

    // 390 en un teléfono: el bloque de pedidos sin scroll lateral, áreas de 40 px y los cinco aspectos.
    const phoneCtx = await browser.newContext({
      baseURL,
      viewport: PHONE,
      hasTouch: true,
      isMobile: true,
    });
    try {
      const p2 = await phoneCtx.newPage();
      const phoneDrawer = await openTeamIntegrations(p2, team.id);
      const phoneSection = phoneDrawer.getByTestId("track-team-asks");
      await expect(phoneSection.getByTestId("track-team-ask")).toHaveCount(1, {
        timeout: 90_000,
      });
      await looks(p2, phoneSection, "390", [
        phoneSection.getByTestId("track-team-asks-add"),
        phoneSection.getByTestId("track-team-ask-remove"),
        phoneSection.getByTestId("track-team-asks-emoji"),
      ]);
      await p2.goto(`/en/app/track/issues/${issueId}`, {
        waitUntil: "networkidle",
      });
      await expect(
        p2.getByText("Requested in Slack by Outside Requester"),
      ).toBeVisible({ timeout: 90_000 });
      await noHorizontalScroll(p2);
      await shot(p2, "track-slack-asks-issue-390");
    } finally {
      await phoneCtx.close();
    }

    // Quitar el canal: vuelve el estado vacío y una reacción nueva ya no crea nada.
    const back = await openTeamIntegrations(page, team.id);
    const sec = back.getByTestId("track-team-asks");
    const removed = page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === "/api/track/integrations/slack/asks" &&
        r.request().method() === "DELETE",
    );
    await sec.getByTestId("track-team-ask-remove").click();
    expect((await removed).status()).toBe(200);
    await expect(sec.getByTestId("track-team-asks-empty")).toBeVisible();
    const otherTs = `${Math.floor(Date.now() / 1000)}.${String(Math.floor(Math.random() * 900000) + 100000)}`;
    expect(
      (
        await slackReaction(request, {
          channel: "C_ENG",
          ts: otherTs,
          reaction: "ticket",
          teamId: slackTeam,
        })
      ).status(),
    ).toBe(200);
    expect(
      await sql(
        "SELECT 1 FROM track_slack_asks WHERE workspace_id = ? AND message_ts = ?",
        [ws, otherTs],
      ),
    ).toHaveLength(0);

    // Otro workspace conectado al mismo Slack: los pedidos no van a ninguno.
    await sql(
      "INSERT INTO track_slack_ask_channels (id, workspace_id, project_id, channel_id, channel_name, emoji, template_id, created_by) VALUES (?, ?, ?, 'C_ENG', 'eng', 'ticket', NULL, NULL)",
      [`ask_${uid()}`, ws, team.id],
    );
    await sql(
      "INSERT INTO track_slack (workspace_id, slack_team_id, slack_team_name, bot_token, bot_user_id, installed_by) VALUES (?, ?, 'Fake Slack', 'x', 'U_BOT', 'demo')",
      [`ws_asks_${uid()}`, slackTeam],
    );
    const twoTs = `${Math.floor(Date.now() / 1000)}.${String(Math.floor(Math.random() * 900000) + 100000)}`;
    expect(
      (
        await slackReaction(request, {
          channel: "C_ENG",
          ts: twoTs,
          reaction: "ticket",
          teamId: slackTeam,
        })
      ).status(),
    ).toBe(200);
    expect(
      await sql("SELECT 1 FROM track_slack_asks WHERE message_ts = ?", [twoTs]),
    ).toHaveLength(0);
  } finally {
    await sql(
      "DELETE FROM track_slack WHERE slack_team_id = ? AND workspace_id != ?",
      [slackTeam, ws],
    );
    await sql(
      "DELETE FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = 'C_ENG'",
      [ws],
    );
    await sql(
      "UPDATE track_slack SET slack_team_id = 'T_FAKE' WHERE workspace_id = ?",
      [ws],
    );
  }
});
