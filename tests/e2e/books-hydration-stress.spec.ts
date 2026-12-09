import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';
import { recordHydration, withHydrationReport } from './helpers/hydration';

/**
 * TEMPORAL (se saca antes de mergear): repite las páginas donde aparece el #418 suelto en CI
 * (estado de cuenta público, perfil de candidato, lotes de pago) para ver con helpers/hydration.ts
 * dónde deja de coincidir el árbol.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext) {
  const { contact } = await ok<{ contact: { id: string } }>(request.post('/api/books/contacts', { data: { name: `Stress customer ${uid()}`, email: 'customer@example.com', syncCrm: false } }));
  for (const price of [125000, 43050]) {
    const { doc } = await ok<{ doc: { id: string } }>(request.post('/api/books/documents', { data: { docType: 'invoice', contactId: contact.id, lines: [{ description: 'Consulting', unitPrice: price }] } }));
    await ok(request.post(`/api/books/documents/${doc.id}/approve`));
  }
  const portal = await ok<{ token: string }>(request.post(`/api/books/contacts/${contact.id}/portal`, { data: { action: 'enable' } }));
  const { job } = await ok<{ job: { id: string } }>(request.post('/api/hiring/jobs', { data: { title: `Stress job ${uid()}`, template: 'customer-support' } }));
  const manual = await ok<{ candidateId: string; applicationId: string }>(request.post('/api/hiring/applications', { data: { jobId: job.id, name: `Stress Candidate ${uid()}`, email: `stress-${uid()}@example.com` } }));
  return { contact: contact.id, portal: portal.token, candidate: manual.candidateId, app: manual.applicationId };
}

test('#418: las páginas del flake, muchas veces', async ({ browser, request, baseURL }) => {
  test.setTimeout(1_200_000);
  const s = await seed(request);
  const cand = `/en/app/hiring/candidates/${s.candidate}?app=${s.app}`;
  const pages: Array<{ url: string; tab?: string }> = [
    { url: '/en/app/books/batch-payments/new?type=invoice' },
    { url: `/en/app/books/contacts/${s.contact}` },
    { url: cand, tab: 'timeline' },
    { url: cand, tab: 'resume' },
    { url: cand },
    { url: `/en/statement/${s.portal}` },
    { url: `/en/statement/${s.portal}` },
  ];
  const errors: string[] = [];
  try {
    for (let round = 0; round < 3; round++) {
      for (const [i, look] of LOOKS.entries()) {
        const phone = i % 2 === 1;
        await ok(request.put('/api/profile/look', { data: { look } }));
        const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
        await setTheme(ctx, baseURL!, i % 2 ? 'dark' : 'light');
        const page = await ctx.newPage();
        await recordHydration(page);
        page.on('pageerror', (e) => errors.push(withHydrationReport(page, errors, `${look} ${phone ? 390 : 1280} ${page.url()} pageerror ${e.message}`)));
        for (const { url, tab } of pages) {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await settle(page);
          if (tab) {
            await page.locator(`[data-profile-tab="${tab}"]`).click();
            await settle(page);
          }
        }
        await ctx.close();
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
