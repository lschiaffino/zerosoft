import { expect, test, type Page } from '@playwright/test';

/**
 * El aviso antes de una reunión (MeetingReminders) no tapa lo que se usa: queda arriba a la derecha, bajo
 * la banda (abajo tapaba el botón Enviar de Inbox, Chat, Lines y Talk), debajo de los diálogos, se cierra
 * con Esc y se va solo cuando la reunión ya lleva más de 5 minutos empezada. Los eventos salen de una
 * respuesta armada en la prueba (una reunión un minuto después de empezar la prueba): no dependen de la hora ni de lo que
 * otras pruebas conectaron en Cal.
 */

const TITLE = 'Reminder placement check';

/** Una reunión con hora fija, como en un calendario de verdad: empieza `startsInMs` después de armar la respuesta. */
async function mockEvents(page: Page, startsInMs: number) {
  const starts = new Date(Date.now() + startsInMs);
  await page.route('**/api/voice/events', async (route) => {
    await route.fulfill({
      json: {
        events: [
          {
            key: 'e2e-reminder-place',
            provider: 'cal',
            title: TITLE,
            startsAt: starts.toISOString(),
            endsAt: new Date(starts.getTime() + 30 * 60_000).toISOString(),
            attendees: [],
            meetingUrl: null,
            sessionId: null,
          },
        ],
        reminders: true,
        reminderMinutes: 2,
      },
    });
  });
}

async function openWithReminder(page: Page, path: string) {
  // Lo avisado se recuerda en el navegador: cada prueba arranca sin nada avisado.
  await page.addInitScript(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith('zs-voice-reminded')) localStorage.removeItem(k);
  });
  await page.goto(path, { waitUntil: 'networkidle' });
  const reminder = page.getByTestId('voice-reminder');
  await expect(reminder).toBeVisible({ timeout: 20_000 });
  return reminder;
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}px`, () => {
    test.use({ viewport: { width, height: 844 } });

    test('el aviso queda arriba a la derecha, sin correr la página de costado, y Esc lo cierra', async ({ page }) => {
      await mockEvents(page, 60_000);
      const reminder = await openWithReminder(page, '/en/app/notes');
      const box = (await reminder.boundingBox())!;
      const viewport = page.viewportSize()!;
      // Arriba (bajo la banda) y pegado a la derecha, dentro de la pantalla.
      expect(box.y).toBeLessThan(viewport.height / 3);
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
      expect(viewport.width - (box.x + box.width)).toBeLessThan(40);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

      await reminder.getByRole('button').last().focus();
      await page.keyboard.press('Escape');
      await expect(reminder).toBeHidden();
    });
  });
}

test('el aviso queda debajo de los diálogos', async ({ page }) => {
  await mockEvents(page, 60_000);
  const reminder = await openWithReminder(page, '/en/app/notes');
  const z = await reminder.evaluate((el) => Number(getComputedStyle(el).zIndex));
  const modal = await page.evaluate(() => Number(getComputedStyle(document.documentElement).getPropertyValue('--z-modal')));
  expect(z).toBeLessThan(modal);
});

test('el aviso se va solo cuando la reunión ya lleva más de 5 minutos empezada', async ({ page }) => {
  await page.clock.install();
  await mockEvents(page, 60_000);
  const reminder = await openWithReminder(page, '/en/app/notes');
  // Ocho minutos después: empezó hace siete. El reloj del aviso avanza cada 15 segundos.
  await page.clock.fastForward('08:00');
  await expect(reminder).toBeHidden();
});
