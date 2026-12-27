import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { emailMarkdownToText, listEmailThreads, markdownToEmailHtml, sendCrmEmail, textToEmailHtml } from '@/lib/crm-email';
import { setEmailSignature } from '@/lib/crm-email-signature';
import { listScheduledEmails, processScheduledEmails, scheduleCrmEmail } from '@/lib/crm-email-scheduled';
import { sendCrmEmailSchema } from '@/lib/crm-workflows-schema';
import { makeUser } from './helpers';

const BASE = 'https://app.test';

describe('cuerpo de email con formato: markdown a HTML', () => {
  it('negrita, cursiva, listas, citas y links con texto salen como HTML con estilos en línea', () => {
    const html = markdownToEmailHtml('Hi **Ana**,\n\nThe *plan*:\n\n- one\n- two\n\n1. first\n\n> quoted\n\n[our site](https://example.com/pricing)', { base: BASE });
    expect(html).toContain('<p style="margin:0 0 12px">Hi <strong>Ana</strong>,</p>');
    expect(html).toContain('The <em>plan</em>:');
    expect(html).toMatch(/<ul style="[^"]+">\s*<li style="[^"]+">one<\/li>\s*<li style="[^"]+">two<\/li>\s*<\/ul>/);
    expect(html).toMatch(/<ol style="[^"]+">\s*<li style="[^"]+">first<\/li>/);
    expect(html).toMatch(/<blockquote style="[^"]+">/);
    expect(html).toContain('<a href="https://example.com/pricing">our site</a>');
    // Sin clases de la app ni pixel si no hay tracking.
    expect(html).not.toContain('class=');
    expect(html).not.toContain('<img');
  });

  it('un salto de línea simple se respeta, y los párrafos se separan', () => {
    const html = markdownToEmailHtml('line one\nline two\n\nnext', { base: BASE });
    expect(html).toMatch(/line one<br ?\/?>\s*line two/);
    expect(html).toContain('<p style="margin:0 0 12px">next</p>');
  });

  it('el HTML crudo, los scripts, las imágenes y los links peligrosos no pasan', () => {
    const html = markdownToEmailHtml(
      '<script>alert(1)</script>\n\n<img src="https://tracker.test/p.gif" onerror="x()">\n\n<a href="javascript:alert(1)" onclick="x()">click</a>\n\n![pixel](https://tracker.test/p.gif)\n\n[bad](javascript:alert(1))\n\n- [ ] task',
      { base: BASE },
    );
    // Lo crudo queda escapado, a la vista como texto: ninguna etiqueta de verdad.
    expect(html).not.toMatch(/<script|<img|<input|<a [^>]*(javascript:|onclick)/i);
    expect(html).toContain('&lt;script&gt;');
  });

  it('con tracking, los links con texto van al redirect firmado y el pixel va al final; mailto queda como está', () => {
    const html = markdownToEmailHtml('[site](https://example.com/a?b=1) and [mail](mailto:hi@example.com)', { token: 'tok', tracking: true, base: BASE });
    expect(html).toMatch(/<a href="https:\/\/app\.test\/api\/crm\/t\/c\/tok\?u=https%3A%2F%2Fexample\.com%2Fa%3Fb%3D1&amp;s=[^"]+">site<\/a>/);
    expect(html).toContain('<a href="mailto:hi@example.com">mail</a>');
    expect(html).toMatch(/<img src="https:\/\/app\.test\/api\/crm\/t\/o\/tok\.gif"[^>]*><\/div>$/);
    // El mismo envoltorio que el email en texto plano.
    expect(html.slice(0, 40)).toBe(textToEmailHtml('x', { base: BASE }).slice(0, 40));
  });

  it('la versión en texto plano no tiene marcas y conserva el destino de los links', () => {
    expect(emailMarkdownToText('Hi **Ana**,\n\n- one\n- *two*\n\nSee [our site](https://example.com/pricing) or [https://example.com](https://example.com).')).toBe(
      'Hi Ana,\n\n- one\n- two\n\nSee our site (https://example.com/pricing) or https://example.com.',
    );
    expect(emailMarkdownToText('Write to [sales](mailto:sales@example.com)')).toBe('Write to sales (sales@example.com)');
    expect(emailMarkdownToText('1\\. not a list and 2 \\* 3')).toBe('1. not a list and 2 * 3');
  });

  it('la API acepta bodyFormat md o text, y nada más', () => {
    const base = { recordType: 'contact', recordId: 'c1', to: 'a@client.test', subject: 's', body: '**b**' };
    expect(sendCrmEmailSchema.safeParse({ ...base, bodyFormat: 'md' }).success).toBe(true);
    expect(sendCrmEmailSchema.safeParse({ ...base, bodyFormat: 'text' }).success).toBe(true);
    expect(sendCrmEmailSchema.safeParse(base).success).toBe(true);
    expect(sendCrmEmailSchema.safeParse({ ...base, bodyFormat: 'html' }).success).toBe(false);
  });
});

describe('mandar un email con formato', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sale como HTML, queda el texto plano para leer y el markdown para mostrarlo con formato en el hilo', async () => {
    const u = await makeUser('rich-send');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await setEmailSignature(u.id, u.id, 'Ana Seller\nSales * Acme');
    const res = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: c.id,
      to: 'a@client.test',
      subject: 'Plan',
      body: 'Hi **Ana**, see [the plan](https://example.com/plan).\n\n<script>alert(1)</script>',
      bodyFormat: 'md',
      signature: true,
      tracking: false,
    });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    // Las etiquetas crudas se van al guardar; lo que tenían adentro queda como texto.
    expect(row.body_text).toBe('Hi Ana, see the plan (https://example.com/plan).\n\nalert(1)\n\nAna Seller\nSales * Acme');
    expect(row.snippet.startsWith('Hi Ana, see the plan')).toBe(true);
    // El markdown guardado no lleva HTML crudo, y la firma entra como texto (su asterisco no arma una lista ni cursiva).
    expect(row.body_md).toBe('Hi **Ana**, see [the plan](https://example.com/plan).\n\nalert(1)\n\nAna Seller\nSales \\* Acme');
    expect(row.body_html).toContain('<strong>Ana</strong>');
    expect(row.body_html).toContain('href="https://example.com/plan"');
    expect(row.body_html).toMatch(/Ana Seller<br ?\/?>\s*Sales \* Acme/);
    expect(row.body_html).not.toMatch(/<script/i);
    const msg = (await listEmailThreads(u.id, { contactId: c.id })).threads[0].messages[0];
    expect(msg.bodyMd).toBe(row.body_md);
    expect(msg.body).toBe(row.body_text);
  });

  it('en texto plano (secuencias, workflows, la API sin bodyFormat) todo sigue igual: los asteriscos no son formato', async () => {
    const u = await makeUser('rich-plain');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 's', body: 'Price: **10** * 2', tracking: false });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_text).toBe('Price: **10** * 2');
    expect(row.body_md ?? '').toBe('');
    expect(row.body_html).toContain('Price: **10** * 2');
    expect((await listEmailThreads(u.id, { contactId: c.id })).threads[0].messages[0].bodyMd).toBeUndefined();
  });

  it('programado: guarda el formato, muestra el cuerpo sin marcas y sale con formato a su hora', async () => {
    const u = await makeUser('rich-sched');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const now = new Date();
    const res = await scheduleCrmEmail(
      u.id,
      { senderId: u.id, fromEmail: u.email, recordType: 'contact', recordId: c.id, to: 'a@client.test', subject: '', body: 'Hi **Ana**', bodyFormat: 'md', tracking: false, sendAt: new Date(now.getTime() + 2 * 60_000) },
      now,
    );
    if (!res.ok) throw new Error(res.error);
    expect(res.scheduled.body).toBe('Hi Ana');
    expect((await listScheduledEmails(u.id, u.id, 'contact', c.id))[0].body).toBe('Hi Ana');
    await processScheduledEmails({ now: new Date(now.getTime() + 3 * 60_000) });
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE user_id = ?').get(u.id)) as CrmEmailRow;
    expect(row.body_md).toBe('Hi **Ana**');
    expect(row.body_text).toBe('Hi Ana');
    expect(row.body_html).toContain('<strong>Ana</strong>');
  });
});
