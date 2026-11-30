import { expect, test, type Page } from '@playwright/test';

/**
 * Rec en WebKit, el motor de Safari y de la app de Mac (WKWebView), con el
 * puente de la app de escritorio simulado como lo arma Tauri. WebKit de
 * Playwright guarda los datos fuera del disco, como una ventana privada de
 * Safari: ahí IndexedDB no acepta Blobs y antes cada grabación terminaba en
 * "No se grabó nada". Comprueba que se graba, se sube y se abre el video;
 * que sin el permiso de macOS para el audio de la compu se graba igual y lo
 * avisa con los pasos y el botón de los ajustes de la app; y que sin cámara ni
 * micrófono el error dice qué hacer en macOS.
 */

test.use({ browserName: 'webkit' });
// El WebKit de Playwright en Linux (el del CI) no trae MediaRecorder ni getUserMedia: el grabador
// muestra "este navegador no puede grabar". Corre en una Mac, que tiene el WebKit de la app.
test.skip(process.platform !== 'darwin', 'WebKit de Linux sin MediaRecorder ni getUserMedia');

type Sys = 'ok' | 'denied';

async function fakeDesktop(page: Page, sys: Sys) {
  await page.addInitScript((sys) => {
    const w = window as unknown as Record<string, unknown>;
    w.__zsCalls = [] as string[];
    const calls = w.__zsCalls as string[];
    w.zerosoftDesktop = {
      version: '0.3.13',
      platform: 'macos',
      systemAudio: true,
      dictation: false,
      startLogin() {},
      openSettings() {
        calls.push('openSettings');
      },
      recOverlay: async (s: { active?: boolean }) => {
        calls.push(`overlay:${s.active ? 'on' : 'off'}`);
      },
      recLevel: async () => {},
      systemAudioStart: async () => sys,
      systemAudioRead: async () => '',
      systemAudioStop: async () => {},
    };
    // Pantalla con imagen (un canvas que cambia) y sin audio, como getDisplayMedia en WKWebView. El
    // selector de pantalla de WebKit no se prueba acá (en Linux no hay de dónde capturar): se prueba
    // lo que la página hace con lo que recibe.
    if (navigator.mediaDevices) {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const c = document.createElement('canvas');
        c.width = 640;
        c.height = 360;
        const g = c.getContext('2d')!;
        let k = 0;
        setInterval(() => {
          g.fillStyle = k++ % 2 ? '#3a7' : '#47b';
          g.fillRect(0, 0, c.width, c.height);
        }, 50);
        return c.captureStream(30);
      };
    }
  }, sys);
}

async function startRecording(page: Page, mode: 'screen' | 'screen_camera') {
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/rec/new', { waitUntil: 'networkidle' });
  const radio = page.locator(`input[name="rec-mode"][value="${mode}"]`);
  await page.locator('label').filter({ has: radio }).click();
  await expect(radio).toBeChecked();
  await page.getByTestId('rec-start').click();
  await expect(page.getByTestId('rec-time')).toBeVisible({ timeout: 30_000 });
}

test.describe('Rec en WebKit con la app de escritorio', () => {
  test.use({ permissions: ['camera', 'microphone'] });

  test('pantalla y cámara: graba, sube y abre el video', async ({ page }) => {
    test.setTimeout(150_000);
    await fakeDesktop(page, 'ok');
    await startRecording(page, 'screen_camera');
    // La barra flotante de la app se prende al grabar.
    await expect.poll(() => page.evaluate(() => (window as unknown as { __zsCalls: string[] }).__zsCalls.includes('overlay:on'))).toBe(true);
    await expect(page.getByTestId('rec-time')).toHaveText(/0:0[3-9]/, { timeout: 15_000 });
    await page.getByTestId('rec-stop').click();
    await expect(page).toHaveURL(/\/en\/app\/rec\/[0-9a-f-]{36}/, { timeout: 60_000 });
    const id = /rec\/([0-9a-f-]{36})/.exec(page.url())![1];
    const { video } = (await (await page.request.get(`/api/rec/videos/${id}`)).json()) as { video: { mode: string; durationSec: number } };
    expect(video.mode).toBe('screen_camera');
    expect(video.durationSec).toBeGreaterThan(2);
    await expect(page.getByTestId('rec-player')).toBeVisible();
    await expect.poll(() => page.getByTestId('rec-video').evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThan(0);
  });

  test('sin el permiso del audio de la compu: graba igual y dice cómo darlo', async ({ page }) => {
    test.setTimeout(120_000);
    await fakeDesktop(page, 'denied');
    await startRecording(page, 'screen');
    const notice = page.getByTestId('rec-system-audio-notice');
    await expect(notice).toHaveAttribute('data-reason', 'denied');
    await expect(notice).toContainText('Screen & System Audio Recording');
    await page.getByTestId('rec-system-audio-settings').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __zsCalls: string[] }).__zsCalls.includes('openSettings'))).toBe(true);
    await page.getByTestId('rec-stop').click();
    await expect(page).toHaveURL(/\/en\/app\/rec\/[0-9a-f-]{36}/, { timeout: 60_000 });
  });
});

test('sin cámara ni micrófono en la app de Mac: el error dice qué prender y abre los permisos', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  // Sin permisos de cámara y micrófono en el contexto: WebKit los niega.
  const ctx = await browser.newContext({ baseURL });
  try {
    const page = await ctx.newPage();
    await fakeDesktop(page, 'ok');
    await page.goto('/en/app/rec/new', { waitUntil: 'networkidle' });
    const err = page.getByTestId('rec-error');
    await expect(err).toBeVisible({ timeout: 20_000 });
    await expect(err).toContainText('System Settings');
    await err.getByTestId('rec-permission-settings').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __zsCalls: string[] }).__zsCalls.includes('openSettings'))).toBe(true);
  } finally {
    await ctx.close();
  }
});
