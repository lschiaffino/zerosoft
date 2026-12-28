/**
 * People: la hora local de una persona según la zona horaria de su ficha.
 * Puro (sirve en el cliente y en tests): "14:32" y el desfase corto ("GMT-3").
 */

/** Hora local en `tz` en el instante `at`, o null si la zona no es válida o está vacía. */
export function localTime(tz: string, at: Date, locale = 'en'): { time: string; zone: string } | null {
  if (!tz) return null;
  try {
    const parts = new Intl.DateTimeFormat(locale, { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'shortOffset' }).formatToParts(at);
    const zone = parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
    const time = parts
      .filter((p) => p.type !== 'timeZoneName')
      .map((p) => p.value)
      .join('')
      .trim();
    return { time, zone };
  } catch {
    return null;
  }
}

/** Zonas IANA que conoce el navegador (o el runtime), para elegir una. */
export function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(k: string): string[] }).supportedValuesOf('timeZone');
  } catch {
    return [];
  }
}
