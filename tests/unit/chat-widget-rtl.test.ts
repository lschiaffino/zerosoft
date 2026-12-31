import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/chat/widget.js/route';
import { createChatWidget, getChatWidget, updateChatWidget } from '@/lib/chat-data';
import { widgetUpdateSchema } from '@/lib/chat-schema';
import { pickWidgetLocale, WIDGET_LOCALES, WIDGET_STRINGS, widgetDir } from '@/lib/chat-widget-i18n';
import { makeUser } from './helpers';

describe('Chat widget: árabe y hebreo, de derecha a izquierda', () => {
  it('elige árabe y hebreo desde la página o el navegador', () => {
    expect(pickWidgetLocale(null, 'auto', 'ar-EG', ['en'])).toBe('ar');
    expect(pickWidgetLocale(null, 'auto', '', ['he-IL', 'en-US'])).toBe('he');
    expect(pickWidgetLocale(null, 'he', 'en', ['en'])).toBe('he');
  });

  it('solo árabe y hebreo van de derecha a izquierda', () => {
    expect(widgetDir('ar')).toBe('rtl');
    expect(widgetDir('he')).toBe('rtl');
    for (const l of WIDGET_LOCALES.filter((x) => x !== 'ar' && x !== 'he')) expect(widgetDir(l)).toBe('ltr');
    expect(widgetDir(undefined)).toBe('ltr');
  });

  it('tienen todos los textos traducidos, con las mismas variables', () => {
    const en = WIDGET_STRINGS.en;
    for (const loc of ['ar', 'he'] as const) {
      const s = WIDGET_STRINGS[loc];
      expect(Object.keys(s).sort()).toEqual(Object.keys(en).sort());
      for (const [k, v] of Object.entries(s)) {
        expect(v, `${loc}.${k}`).not.toBe(en[k as keyof typeof en]);
        expect(v.match(/\{\w+\}/g) ?? [], `${loc}.${k}`).toEqual(en[k as keyof typeof en].match(/\{\w+\}/g) ?? []);
        expect(v).not.toContain('—');
      }
    }
  });

  it('el widget acepta ar y he como idioma fijo y el script los lleva con la dirección', async () => {
    expect(widgetUpdateSchema.safeParse({ locale: 'ar' }).success).toBe(true);
    expect(widgetUpdateSchema.safeParse({ locale: 'fa' }).success).toBe(false);
    const owner = await makeUser('widgetrtl');
    const widget = await createChatWidget(owner.id, null, { name: 'RTL' });
    await updateChatWidget(widget.id, { locale: 'he' });
    expect((await getChatWidget(widget.id))?.locale).toBe('he');
    const js = await (await GET(new Request(`http://localhost/api/chat/widget.js?id=${widget.id}`))).text();
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain(JSON.stringify(WIDGET_STRINGS.he.placeholder));
    expect(js).toContain(JSON.stringify(WIDGET_STRINGS.ar.send));
    expect(js).toContain('var DIR = widgetDir(LOCALE)');
    expect(js).toContain('dir: DIR');
    // Sin lados fijos dentro de la ventana: se dan vuelta con dir.
    expect(js).not.toContain('text-align:left');
    expect(js).not.toContain('border-left:3px');
  });
});
