import { expect, test, type Page } from "@playwright/test";

/**
 * Tablero web de Pulse: objetivo de conversión (evento propio o acción) con conversiones,
 * conversiones únicas y tasa. Vive en la URL y respeta los filtros de la página.
 * ANALYTICS_SHOTS_DIR guarda capturas en claro, oscuro, 1280 y 390 para mirarlas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.ANALYTICS_SHOTS_DIR;

async function shots(page: Page, name: string) {
  const url = page.url();
  const ctx = page.context();
  const host = new URL(url).origin;
  for (const theme of ["light", "dark"] as const) {
    await ctx.addCookies([{ name: "zs_theme", value: theme, url: host }]);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(url, { waitUntil: "networkidle" });
      await expect(page.getByTestId("an-web-goal")).toBeVisible();
      if (SHOTS)
        await page.screenshot({
          path: `${SHOTS}/${name}-${theme}-${width}.png`,
          fullPage: true,
        });
      const { scroll, inner } = await page.evaluate(() => ({
        scroll: document.scrollingElement!.scrollWidth,
        inner: window.innerWidth,
      }));
      expect(
        scroll,
        `${name} ${theme} ${width}: scrollWidth ${scroll} > ${inner}`,
      ).toBeLessThanOrEqual(inner + 1);
    }
  }
  await ctx.addCookies([{ name: "zs_theme", value: "light", url: host }]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(url, { waitUntil: "networkidle" });
}

const value = (page: Page, id: string) =>
  page.getByTestId(id).locator(".an-stat-value");

test("web: conversion goal with conversions, unique conversions and rate", async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("response", (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });

  const res = await request.post("/api/analytics/projects", {
    data: { name: `Goal ${uid()}` },
  });
  expect(res.status()).toBe(201);
  const { project } = (await res.json()) as {
    project: { id: string; publicKey: string };
  };
  await page
    .context()
    .addCookies([
      { name: "zs_analytics_project", value: project.id, url: baseURL! },
    ]);

  const ev = (
    event: string,
    who: string,
    props: Record<string, unknown> = {},
  ) => ({
    event,
    distinct_id: who,
    properties: { $session_id: `s-${who}`, $host: "shop.test", ...props },
  });
  const ingest = await request.post("/api/ingest/e", {
    headers: { "content-type": "text/plain", origin: "http://shop.test" },
    data: JSON.stringify({
      api_key: project.publicKey,
      batch: [
        ev("$pageview", "u1", {
          $pathname: "/pricing",
          utm_source: "google",
          utm_medium: "cpc",
        }),
        ev("$pageview", "u2", { $pathname: "/" }),
        ev("$pageview", "u3", {
          $pathname: "/",
          $referrer: "$direct",
          $referring_domain: "$direct",
        }),
        ev("$pageview", "u4", { $pathname: "/blog" }),
        ev("signup", "u1"),
        ev("signup", "u1"),
        ev("signup", "u2"),
      ],
    }),
  });
  expect(ingest.status()).toBe(200);

  await page.goto("/en/app/pulse", { waitUntil: "networkidle" });
  await expect(page.getByTestId("an-web-goal")).toHaveCount(0);
  const select = page.getByTestId("an-web-goal-select");
  await expect(select.locator('option[value="signup"]')).toHaveCount(1);
  await select.selectOption("signup");
  await expect(page).toHaveURL(/[?&]goal=signup/);
  await expect(page.getByTestId("an-web-goal")).toBeVisible();
  await expect(value(page, "an-goal-conversions")).toHaveAttribute(
    "data-value",
    "3",
  );
  await expect(value(page, "an-goal-unique")).toHaveAttribute(
    "data-value",
    "2",
  );
  await expect(value(page, "an-goal-rate")).toHaveAttribute(
    "data-value",
    "0.5",
  );
  await shots(page, "web-goal");

  // Un filtro de la página también acota el objetivo: solo la visita del anuncio.
  await page
    .getByTestId("an-top-pages")
    .getByRole("button", { name: "/pricing", exact: true })
    .click();
  await expect(page).toHaveURL(/[?&]path=%2Fpricing/);
  await expect(value(page, "an-goal-conversions")).toHaveAttribute(
    "data-value",
    "2",
  );
  await expect(value(page, "an-goal-rate")).toHaveAttribute("data-value", "1");

  // Se recarga y sigue; sacar el objetivo saca el bloque y deja el filtro.
  await page.reload({ waitUntil: "networkidle" });
  await expect(select).toHaveValue("signup");
  await expect(value(page, "an-goal-unique")).toHaveAttribute(
    "data-value",
    "1",
  );
  await select.selectOption("");
  await expect(page).not.toHaveURL(/goal=/);
  await expect(page.getByTestId("an-web-goal")).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]path=/);
  expect(errors, errors.join("\n")).toEqual([]);
});
