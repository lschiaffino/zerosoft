import { describe, expect, it } from 'vitest';
import { chatExportText, exportDisposition, exportLang, exportTimeZone } from '@/lib/chat-export-text';

describe('chatExportText', () => {
  it('writes one WhatsApp line per message, in the time zone', () => {
    const txt = chatExportText(
      'Team',
      [
        { at: '2026-12-19T17:05:33Z', author: 'Ana', text: 'hola\nque tal' },
        { at: '2026-12-19T17:06:00Z', author: 'Vos', text: 'bien', mediaType: 'image', mediaName: 'foto.jpg' },
        { at: '2026-12-19T17:07:00Z', author: 'Ana', text: '', mediaType: 'ptt' },
        { at: '2026-12-19T17:08:00Z', author: 'Ana', text: 'secreto', revoked: true },
        { at: '2026-12-19T17:09:00Z', author: '', text: 'Ana se unió', system: true },
        { at: '2026-12-19T17:10:00Z', author: 'Ana', text: '   ' },
      ],
      { lang: 'es', timeZone: 'America/Argentina/Buenos_Aires' },
    );
    expect(txt.split('\n')).toEqual([
      'Chat con Team',
      '',
      '[19/12/26, 14:05:33] Ana: hola',
      'que tal',
      '[19/12/26, 14:06:00] Vos: <adjunto: foto.jpg> bien',
      '[19/12/26, 14:07:00] Ana: <Multimedia omitido>',
      '[19/12/26, 14:08:00] Ana: Se eliminó este mensaje',
      '[19/12/26, 14:09:00] Ana se unió',
      '',
    ]);
  });

  it('keeps names on one line', () => {
    const txt = chatExportText('A\nB', [{ at: '2026-01-02T03:04:05Z', author: 'X\nY', text: 'hi' }]);
    expect(txt).toBe('Chat with A B\n\n[02/01/26, 03:04:05] X Y: hi\n');
  });
});

describe('export params', () => {
  it('falls back to English and UTC', () => {
    expect(exportLang('pt-BR')).toBe('pt');
    expect(exportLang('fr')).toBe('en');
    expect(exportLang(null)).toBe('en');
    expect(exportTimeZone('Not/AZone')).toBe('UTC');
    expect(exportTimeZone('America/Chicago')).toBe('America/Chicago');
  });

  it('builds a safe attachment header', () => {
    const h = exportDisposition('Ventas "Norte" / Ñandú');
    expect(h).toContain('filename="WhatsApp Chat - Ventas Norte  _and_.txt"');
    expect(h).toContain("filename*=UTF-8''WhatsApp%20Chat%20-%20Ventas%20Norte%20%20%C3%91and%C3%BA.txt");
  });
});
