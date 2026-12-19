/**
 * Teléfonos al formato internacional según el país del registro (como la
 * corrección de formato de teléfonos de Data quality en HubSpot). Puro: lo usan
 * la página de calidad de datos (lib/crm-data-quality.ts) y los tests.
 *
 * - El país sale del campo País del contacto (o de su empresa principal) o de
 *   la empresa: un código ISO ("AR", "ar") o el nombre en inglés, español o
 *   portugués, sin importar mayúsculas ni tildes ("Argentina", "Brasil",
 *   "Estados Unidos", "United States", "EE. UU.").
 * - "+54 11 4444 5555" ya es internacional. "0054 11 4444 5555" pasa a "+54 …".
 * - Un número nacional suma el código del país y pierde el 0 de larga
 *   distancia ("011 4444-5555" con Argentina → "+54 1144445555"), salvo en
 *   Italia, San Marino y el Vaticano, donde el 0 es parte del número.
 * - Un número que ya empieza con el código del país y tiene el largo de un
 *   internacional (ocho dígitos o más después del código) solo suma el +.
 * - Argentina: un celular escrito como en el país (área + 15 + número) pasa a
 *   +54 9 área número, solo si el 15 tiene un único lugar posible.
 * - Sin país conocido, o si el resultado no tiene entre 8 y 15 dígitos, no hay
 *   sugerencia: no se adivina.
 *
 * La sugerencia es "+código número" (el número nacional sin separadores) y
 * conserva una extensión al final ("ext. 12").
 */

/** Código ISO 3166-1 alfa-2 → código de país telefónico (sin +). */
const CALLING: Record<string, string> = Object.fromEntries(
  (
    'AD376 AE971 AF93 AG1 AI1 AL355 AM374 AO244 AR54 AS1 AT43 AU61 AW297 AX358 AZ994 BA387 BB1 BD880 BE32 BF226 BG359 BH973 BI257 BJ229 ' +
    'BL590 BM1 BN673 BO591 BQ599 BR55 BS1 BT975 BW267 BY375 BZ501 CA1 CD243 CF236 CG242 CH41 CI225 CK682 CL56 CM237 CN86 CO57 CR506 CU53 ' +
    'CV238 CW599 CY357 CZ420 DE49 DJ253 DK45 DM1 DO1 DZ213 EC593 EE372 EG20 ER291 ES34 ET251 FI358 FJ679 FK500 FM691 FO298 FR33 GA241 GB44 ' +
    'GD1 GE995 GF594 GG44 GH233 GI350 GL299 GM220 GN224 GP590 GQ240 GR30 GT502 GU1 GW245 GY592 HK852 HN504 HR385 HT509 HU36 ID62 IE353 IL972 ' +
    'IM44 IN91 IQ964 IR98 IS354 IT39 JE44 JM1 JO962 JP81 KE254 KG996 KH855 KI686 KM269 KN1 KP850 KR82 KW965 KY1 KZ7 LA856 LB961 LC1 LI423 ' +
    'LK94 LR231 LS266 LT370 LU352 LV371 LY218 MA212 MC377 MD373 ME382 MF590 MG261 MH692 MK389 ML223 MM95 MN976 MO853 MP1 MQ596 MR222 MS1 ' +
    'MT356 MU230 MV960 MW265 MX52 MY60 MZ258 NA264 NC687 NE227 NG234 NI505 NL31 NO47 NP977 NR674 NU683 NZ64 OM968 PA507 PE51 PF689 PG675 ' +
    'PH63 PK92 PL48 PM508 PR1 PS970 PT351 PW680 PY595 QA974 RE262 RO40 RS381 RU7 RW250 SA966 SB677 SC248 SD249 SE46 SG65 SI386 SK421 SL232 ' +
    'SM378 SN221 SO252 SR597 SS211 ST239 SV503 SX1 SY963 SZ268 TC1 TD235 TG228 TH66 TJ992 TL670 TM993 TN216 TO676 TR90 TT1 TV688 TW886 ' +
    'TZ255 UA380 UG256 US1 UY598 UZ998 VA39 VC1 VE58 VG1 VI1 VN84 VU678 WF681 WS685 XK383 YE967 YT262 ZA27 ZM260 ZW263'
  )
    .split(' ')
    .map((e) => [e.slice(0, 2), e.slice(2)]),
);

/** Países donde el 0 inicial es parte del número (no hay prefijo de larga distancia que sacar). */
const KEEP_ZERO = new Set(['IT', 'SM', 'VA']);

/** Nombres que Intl no da tal cual y se escriben seguido en un CRM. */
const ALIASES: Record<string, string> = {
  usa: 'US',
  'u s a': 'US',
  'u s': 'US',
  'ee uu': 'US',
  eeuu: 'US',
  'estados unidos de america': 'US',
  'united states of america': 'US',
  america: 'US',
  uk: 'GB',
  'u k': 'GB',
  england: 'GB',
  inglaterra: 'GB',
  scotland: 'GB',
  escocia: 'GB',
  wales: 'GB',
  'great britain': 'GB',
  'gran bretana': 'GB',
  'reino unido de gran bretana': 'GB',
  holanda: 'NL',
  holland: 'NL',
  'the netherlands': 'NL',
  'republica dominicana': 'DO',
  'korea': 'KR',
  'south korea': 'KR',
  'corea del sur': 'KR',
  'russia': 'RU',
  'rusia': 'RU',
  uae: 'AE',
  emiratos: 'AE',
};

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();

let byName: Map<string, string> | null = null;

function nameIndex(): Map<string, string> {
  if (byName) return byName;
  const map = new Map<string, string>(Object.entries(ALIASES));
  for (const locale of ['en', 'es', 'pt']) {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([locale], { type: 'region' });
    } catch {
      names = null;
    }
    if (!names) continue;
    for (const iso of Object.keys(CALLING)) {
      const n = names.of(iso);
      if (n && n !== iso) {
        const k = norm(n);
        if (k && !map.has(k)) map.set(k, iso);
      }
    }
  }
  byName = map;
  return map;
}

/** El código ISO de un país escrito como código o como nombre (en, es, pt), o null. */
export function countryIso(raw: string | null | undefined): string | null {
  const v = String(raw ?? '').trim();
  if (!v) return null;
  if (/^[A-Za-z]{2}$/.test(v)) {
    const iso = v.toUpperCase();
    if (CALLING[iso]) return iso;
  }
  const key = norm(v);
  if (!key) return null;
  return nameIndex().get(key) ?? null;
}

const EXT_RE = /\s*((?:ext\.?|x|#)\s*\d{1,6})$/i;

/** Argentina: área (2 a 4 dígitos) + 15 + número, 12 dígitos en total → 9 + área + número; null si es ambiguo. */
function argentinaMobile(national: string): string | null {
  if (national.length !== 12) return null;
  const at = [2, 3, 4].filter((p) => national.slice(p, p + 2) === '15');
  if (at.length !== 1) return null;
  const p = at[0];
  return `9${national.slice(0, p)}${national.slice(p + 2)}`;
}

/**
 * El teléfono en formato internacional ("+54 1144445555"), o null si ya lo está,
 * si no se sabe el país o si no hay una corrección segura.
 */
export function internationalPhone(raw: string, country: string | null | undefined): string | null {
  const value = raw.trim();
  if (!value || value.startsWith('+')) return null;
  const ext = value.match(EXT_RE);
  const main = ext ? value.slice(0, ext.index).trim() : value;
  const tail = ext ? ` ${ext[1].trim()}` : '';
  let digits = main.replace(/\D/g, '');
  if (!digits) return null;
  const ok = (cc: string, national: string) => {
    const total = cc.length + national.length;
    return total >= 8 && total <= 15 ? `+${cc} ${national}${tail}` : null;
  };
  // Prefijo internacional escrito con 00: el código va detrás.
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    for (const len of [3, 2, 1]) {
      const cc = digits.slice(0, len);
      if (Object.values(CALLING).includes(cc) && digits.length - len >= 6) return ok(cc, digits.slice(len));
    }
    return null;
  }
  const iso = countryIso(country);
  if (!iso) return null;
  const cc = CALLING[iso];
  // Ya trae el código del país, sin el +.
  if (digits.startsWith(cc) && digits.length - cc.length >= 8 && !digits.startsWith('0')) return ok(cc, digits.slice(cc.length));
  let national = digits;
  if (national.startsWith('0') && !KEEP_ZERO.has(iso)) national = national.slice(1);
  if (iso === 'AR') {
    const mobile = argentinaMobile(national);
    if (mobile) national = mobile;
    else if (national.length !== 10) return null;
  }
  // Brasil: área + 8 o 9 dígitos; con el código de operadora delante no se adivina.
  if (iso === 'BR' && national.length !== 10 && national.length !== 11) return null;
  if (national.length < 6) return null;
  return ok(cc, national);
}
