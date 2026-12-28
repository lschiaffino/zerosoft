import { afterAll, describe, expect, it } from "vitest";
import { nanoid } from "nanoid";
import { getDb, upsertUser } from "@/lib/db";
import { handleCapture } from "@/lib/analytics/ingest-http";
import { createProject, type ProjectRow } from "@/lib/analytics/projects";
import { runWeb } from "@/lib/analytics/query";
import { createAction, deleteAction } from "@/lib/analytics/records-more";
import { conversionRate } from "@/lib/analytics/web-core";
import { ACTION_PREFIX, webQuerySchema } from "@/lib/analytics/types";

/** Objetivo de conversión del tablero web: conversiones, únicas y tasa, con filtros, acciones y el período anterior. */
const created: string[] = [];
afterAll(async () => {
  for (const id of created) {
    await getDb()
      .prepare("DELETE FROM analytics_events WHERE project_id = ?")
      .run(id);
    await getDb()
      .prepare("DELETE FROM analytics_sessions WHERE project_id = ?")
      .run(id);
    await getDb()
      .prepare("DELETE FROM analytics_actions WHERE project_id = ?")
      .run(id);
    await getDb()
      .prepare("DELETE FROM analytics_projects WHERE id = ?")
      .run(id);
  }
});

async function setup(): Promise<{ project: ProjectRow; userId: string }> {
  const user = await upsertUser({ email: `an-goal-${nanoid(8)}@test.dev` });
  const project = await createProject(user.id, user.id, "Goal");
  created.push(project.id);
  return { project, userId: user.id };
}

const capture = (
  key: string,
  who: string,
  event: string,
  properties: Record<string, unknown>,
  timestamp?: string,
) =>
  handleCapture(
    new Request("http://x/api/ingest/e", {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0 Chrome/130.0 Safari/537.36",
        origin: "http://shop.test",
        "x-forwarded-for": "203.0.113.1",
      },
      body: JSON.stringify({
        api_key: key,
        event,
        distinct_id: who,
        properties,
        ...(timestamp ? { timestamp } : {}),
      }),
    }),
  );

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("conversionRate", () => {
  it("is the share of visitors, between 0 and 1", () => {
    expect(conversionRate(1, 4)).toBe(0.25);
    expect(conversionRate(0, 4)).toBe(0);
    expect(conversionRate(3, 0)).toBe(0);
    expect(conversionRate(5, 2)).toBe(1);
  });
});

describe("web query schema", () => {
  it("takes an optional goal and rejects an empty one", () => {
    expect(webQuerySchema.parse({ kind: "web" }).goal).toBeUndefined();
    expect(webQuerySchema.parse({ kind: "web", goal: " signup " }).goal).toBe(
      "signup",
    );
    expect(webQuerySchema.safeParse({ kind: "web", goal: "" }).success).toBe(
      false,
    );
    expect(
      webQuerySchema.safeParse({ kind: "web", goal: "x".repeat(201) }).success,
    ).toBe(false);
  });
});

describe("web conversion goal", () => {
  it("counts conversions, unique conversions and the rate over visitors", async () => {
    const { project } = await setup();
    const k = project.public_key;
    // a: visita y convierte dos veces. b: visita y no convierte. c: visita desde un anuncio y convierte.
    await capture(k, "a", "$pageview", {
      $session_id: "sa",
      $pathname: "/pricing",
    });
    await tick();
    await capture(k, "a", "signup", { $session_id: "sa" });
    await capture(k, "a", "signup", { $session_id: "sa" });
    await capture(k, "b", "$pageview", { $session_id: "sb", $pathname: "/" });
    await capture(k, "c", "$pageview", {
      $session_id: "sc",
      $pathname: "/pricing",
      utm_source: "google",
      utm_medium: "cpc",
    });
    await tick();
    await capture(k, "c", "signup", { $session_id: "sc" });
    // d: el evento llega de un servidor sin visita: cuenta como conversión, no para la tasa.
    await capture(k, "d", "signup", {});

    const web = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-1d" },
      compare: false,
      goal: "signup",
    });
    expect(web.stats.visitors.value).toBe(3);
    expect(web.goal).toMatchObject({ goal: "signup", label: "signup" });
    expect(web.goal?.conversions).toEqual({ value: 4, previous: null });
    expect(web.goal?.uniqueConversions.value).toBe(3);
    expect(web.goal?.conversionRate.value).toBeCloseTo(2 / 3);

    // Sin objetivo no hay bloque.
    const plain = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-1d" },
      compare: false,
    });
    expect(plain.goal).toBeUndefined();

    // Con un filtro solo cuentan las visitas que lo cumplen (la fuente es la de la visita).
    const paid = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-1d" },
      compare: false,
      goal: "signup",
      filters: [{ key: "channel", value: "paid_search" }],
    });
    expect(paid.stats.visitors.value).toBe(1);
    expect(paid.goal?.conversions.value).toBe(1);
    expect(paid.goal?.conversionRate.value).toBe(1);
    const home = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-1d" },
      compare: false,
      goal: "signup",
      filters: [{ key: "path", value: "/" }],
    });
    expect(home.goal?.conversions.value).toBe(0);
    expect(home.goal?.conversionRate.value).toBe(0);
  });

  it("uses a saved action, compares with the previous period and survives a deleted action", async () => {
    const { project, userId } = await setup();
    const k = project.public_key;
    const action = await createAction(project.id, userId, {
      name: "Checkout",
      description: "",
      steps: [{ event: "purchase", filters: [] }],
    });
    const goal = `${ACTION_PREFIX}${action.id}`;
    const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
    // Período anterior (hace 10 días con rango de 7): dos visitantes, uno compra.
    await capture(
      k,
      "p1",
      "$pageview",
      { $session_id: "p1", $pathname: "/" },
      old,
    );
    await capture(
      k,
      "p2",
      "$pageview",
      { $session_id: "p2", $pathname: "/" },
      old,
    );
    await capture(k, "p1", "purchase", { $session_id: "p1" }, old);
    // Este período: un visitante que compra y otro evento que no es de la acción.
    await capture(k, "n1", "$pageview", { $session_id: "n1", $pathname: "/" });
    await tick();
    await capture(k, "n1", "purchase", { $session_id: "n1" });
    await capture(k, "n1", "refund", { $session_id: "n1" });

    const web = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-7d" },
      compare: true,
      goal,
    });
    expect(web.goal?.label).toBe("Checkout");
    expect(web.goal?.conversions).toEqual({ value: 1, previous: 1 });
    expect(web.goal?.conversionRate).toEqual({ value: 1, previous: 0.5 });

    await deleteAction(project.id, action.id);
    const gone = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-7d" },
      compare: false,
      goal,
    });
    expect(gone.goal?.label).toBeNull();
    expect(gone.goal?.conversions.value).toBe(0);
  });

  it("does not count another project with the same event", async () => {
    const { project } = await setup();
    const { project: other } = await setup();
    await capture(project.public_key, "a", "$pageview", {
      $session_id: "sa",
      $pathname: "/",
    });
    await capture(other.public_key, "a", "signup", { $session_id: "sa" });
    const web = await runWeb(project, {
      kind: "web",
      dateRange: { from: "-1d" },
      compare: false,
      goal: "signup",
    });
    expect(web.goal?.conversions.value).toBe(0);
  });
});
