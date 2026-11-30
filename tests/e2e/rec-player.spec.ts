import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Reproductor de Rec como el de Loom: precarga, lo que ya bajó en la línea de
 * tiempo, velocidades (1.2x, 1.7x) que se recuerdan, teclado sin foco en
 * ningún control, menú de velocidad que se cierra con Esc y con un clic
 * afuera, y seguir donde quedó. Después, el reproductor en los cinco
 * aspectos, claro y oscuro, a 1280 y 390, sin scroll de costado.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/** WebM de `ms` con colores que cambian (el navegador lo graba de un canvas). */
async function makeWebm(page: Page, ms: number): Promise<Buffer> {
  const b64 = await page.evaluate(async (ms) => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const g = c.getContext('2d')!;
    const rec = new MediaRecorder(c.captureStream(15), { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    let f = 0;
    const id = setInterval(() => {
      g.fillStyle = `hsl(${(f++ * 25) % 360} 70% 50%)`;
      g.fillRect(0, 0, 320, 180);
    }, 66);
    rec.start(200);
    await new Promise((r) => setTimeout(r, ms));
    await new Promise((r) => {
      rec.onstop = r;
      rec.stop();
    });
    clearInterval(id);
    const buf = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = '';
    for (const x of buf) s += String.fromCharCode(x);
    return btoa(s);
  }, ms);
  return Buffer.from(b64, 'base64');
}

async function uploadVideo(request: APIRequestContext, body: Buffer, title: string, durationSec: number): Promise<{ id: string; shareId: string }> {
  const { video } = await ok<{ video: { id: string; shareId: string } }>(request.post('/api/rec/videos', { data: { title, mode: 'camera', contentType: 'video/webm' } }));
  const put = await request.put(`/api/rec/videos/${video.id}/parts?kind=video&n=1`, { data: body, headers: { 'content-type': 'application/octet-stream' } });
  expect(put.status()).toBe(204);
  await ok(request.post(`/api/rec/videos/${video.id}/complete`, { data: { kind: 'video', contentType: 'video/webm', parts: 1 } }));
  await ok(request.post(`/api/rec/videos/${video.id}/finalize`, { data: { durationSec } }));
  await ok(request.patch(`/api/rec/videos/${video.id}`, { data: { title, privacy: 'link' } }));
  return video;
}

const currentTime = (page: Page) => page.getByTestId('rec-video').evaluate((v: HTMLVideoElement) => v.currentTime);
const rate = (page: Page) => page.getByTestId('rec-video').evaluate((v: HTMLVideoElement) => v.playbackRate);

/** Pausa en un segundo (lo que guarda "seguir donde quedó"). */
const pauseAt = (page: Page, t: number) =>
  page.getByTestId('rec-video').evaluate((el: HTMLVideoElement, t: number) => {
    el.currentTime = t;
    el.dispatchEvent(new Event('pause'));
  }, t);

test('reproductor: precarga, lo bajado, velocidades, teclado, menú y seguir donde quedó', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('/en/app/rec', { waitUntil: 'networkidle' });
  const v = await uploadVideo(page.request, await makeWebm(page, 12_000), `Player ${uid()}`, 12);
  await page.goto(`/en/v/${v.shareId}`, { waitUntil: 'networkidle' });
  const video = page.getByTestId('rec-video');

  // Precarga: el navegador baja el principio sin que nadie toque play, y la línea de tiempo lo muestra.
  await expect(video).toHaveAttribute('preload', 'auto');
  await expect(page.getByTestId('rec-buffered').first()).toBeVisible({ timeout: 15_000 });
  expect(await page.getByTestId('rec-buffered').first().evaluate((el) => parseFloat((el as HTMLElement).style.width))).toBeGreaterThan(0);
  // Sin esperar datos, el aviso de carga no está a la vista.
  await expect(page.getByTestId('rec-loading')).not.toHaveClass(/\bon\b/);

  // Velocidad: 1.2x y 1.7x en el menú; Esc lo cierra y devuelve el foco, un clic afuera también.
  await page.getByTestId('rec-speed').click();
  const menu = page.getByRole('menu', { name: 'Playback speed' });
  await expect(menu.getByRole('menuitemradio', { name: '1.2x' })).toBeVisible();
  await expect(menu.getByRole('menuitemradio', { name: '1.7x' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(page.getByTestId('rec-speed')).toBeFocused();
  await page.getByTestId('rec-speed').click();
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(menu).toHaveCount(0);
  await page.getByTestId('rec-speed').click();
  await menu.getByRole('menuitemradio', { name: '1.7x' }).click();
  await expect.poll(() => rate(page)).toBe(1.7);

  // Teclado sin foco en ningún control (como al abrir la página): flechas 5 s, L 10 s, J vuelve, > sube la velocidad.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => currentTime(page)).toBeGreaterThan(4.5);
  await page.keyboard.press('l');
  await expect.poll(() => currentTime(page)).toBeGreaterThan(10);
  await page.keyboard.press('j');
  await expect.poll(() => currentTime(page)).toBeLessThan(6);
  await page.keyboard.press('Shift+Period');
  await expect.poll(() => rate(page)).toBe(2);
  // Espacio reproduce y K pausa.
  await page.keyboard.press('Space');
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => !el.paused)).toBe(true);
  await page.keyboard.press('k');
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.paused)).toBe(true);

  // Seguir donde quedó: en el segundo 6, al volver arranca ahí, con "Desde el principio".
  await pauseAt(page, 6);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('rec-resume')).toContainText('0:06');
  await expect.poll(() => currentTime(page)).toBeGreaterThan(5.5);
  // La velocidad elegida sigue.
  await expect.poll(() => rate(page)).toBe(2);
  await page.getByTestId('rec-resume-restart').click();
  await expect(page.getByTestId('rec-resume')).toHaveCount(0);
  await expect.poll(() => currentTime(page)).toBeLessThan(0.5);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('rec-resume')).toHaveCount(0);

  // Un link con ?t= manda sobre lo guardado.
  await pauseAt(page, 8);
  await page.goto(`/en/v/${v.shareId}?t=2`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('rec-resume')).toHaveCount(0);
  await expect.poll(() => currentTime(page)).toBeLessThan(3);
});

test('reproductor en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(300_000);
  const page0 = await browser.newPage({ baseURL });
  await page0.goto('/en/app/rec', { waitUntil: 'networkidle' });
  const v = await uploadVideo(request, await makeWebm(page0, 3000), `Looks ${uid()}`, 3);
  await page0.close();
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
    ...LOOKS.slice(1).map((look, i) => ({ look, theme: i % 2 ? ('light' as const) : ('dark' as const), phone: false })),
  ];
  try {
    for (const { look, theme, phone } of combos) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      await page.goto(`/en/app/rec/${v.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(page.getByTestId('rec-player')).toBeVisible();
      // El menú de velocidad abierto también entra en la pantalla.
      await page.getByTestId('rec-speed').click();
      await expect(page.getByRole('menu', { name: 'Playback speed' })).toBeVisible();
      await check(page, `rec player ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      if (process.env.REC_SHOTS) await page.screenshot({ path: `${process.env.REC_SHOTS}/player-${look}-${theme}-${phone ? 390 : 1280}.png` });
      await page.keyboard.press('Escape');
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
