/**
 * Groups: encuestas de WhatsApp (puro: lo usan el servidor, la interfaz y los
 * tests). Una encuesta es una pregunta con 2 a 12 opciones y, si se quiere,
 * varias respuestas por persona. WAHA y Evolution las mandan; la Cloud API de
 * Meta no tiene encuestas. Los votos llegan por el webhook del número.
 *
 * Lines e Inbox guardan un voto por persona (groups_poll_votes e
 * inbox_poll_votes, lib/wa-poll-votes.ts): el último reemplaza al anterior.
 * El de la cuenta misma (la línea o el WhatsApp de la persona) va bajo
 * POLL_ME, venga del teléfono, de la app o del eco del webhook: así el eco
 * de un voto mandado desde acá no cuenta dos veces.
 */

export interface PollInput {
  question: string;
  options: string[];
  multi: boolean;
}

export interface PollResult {
  option: string;
  votes: number;
}

/** Un voto, para mostrar quién votó qué. */
export interface PollVote {
  /** Nombre (de perfil, de la libreta o del grupo); '' si no se sabe. */
  name: string;
  /** Teléfono en dígitos ('' si solo se sabe el lid); para quien no ve teléfonos llega enmascarado ("+54 ••• 00"). */
  phone: string;
  options: string[];
  /** El voto de la cuenta misma (la línea o el WhatsApp de la persona). */
  me?: boolean;
  /** Voto propio mandado desde acá que el eco de WhatsApp todavía no confirmó. */
  pending?: boolean;
  at: string;
}

export interface PollDto extends PollInput {
  results: PollResult[];
  /** Personas que votaron. */
  voters: number;
  /** Quién votó qué (solo quienes eligieron algo), el más nuevo primero. */
  votes?: PollVote[];
  /** Lo que eligió la cuenta ([] = no votó). */
  mine?: string[];
  /** Inbox: si se puede votar desde acá (lo sabe el servidor, por el proveedor de la cuenta). */
  canVote?: boolean;
}

/** Clave del voto de la cuenta misma en groups_poll_votes e inbox_poll_votes. */
export const POLL_ME = 'me';

/**
 * Cuánto se espera el eco de un voto mandado desde acá: mientras tanto se ve "esperando a WhatsApp" y el eco de un
 * voto anterior no lo pisa. Pasado ese tiempo sin eco (un motor que no avisa el voto propio), se muestra como votado.
 */
export const POLL_PENDING_MS = 2 * 60_000;

/** Un voto guardado, como sale de la base. `options`: JSON con los nombres elegidos. */
export interface PollVoteRow {
  voter: string;
  voter_name: string;
  options: string;
  pending?: number | null;
  updated_at: string;
}

export const POLL_MAX_OPTIONS = 12;

/** Valida y limpia una encuesta. Lanza el código de error si no sirve. */
export function normalizePoll(raw: unknown): PollInput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const question = String(r.question ?? '').trim().slice(0, 255);
  if (!question) throw new Error('poll_question');
  const seen = new Set<string>();
  const options: string[] = [];
  for (const o of Array.isArray(r.options) ? r.options : []) {
    const v = String(o ?? '').trim().slice(0, 100);
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    options.push(v);
  }
  if (options.length < 2) throw new Error('poll_options');
  if (options.length > POLL_MAX_OPTIONS) throw new Error('poll_too_many_options');
  return { question, options, multi: r.multi === true };
}

export function parsePoll(raw: string | null | undefined): PollInput | null {
  if (!raw) return null;
  try {
    return normalizePoll(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Votos por persona → resultado por opción. Las opciones que no son de la
 * encuesta se ignoran; sin multi, cuenta solo la primera de cada persona.
 */
export function tallyPoll(poll: PollInput, votes: string[][]): PollDto {
  const counts = new Map(poll.options.map((o) => [o, 0]));
  let voters = 0;
  for (const v of votes) {
    const picked = [...new Set(v.filter((o) => counts.has(o)))];
    const used = poll.multi ? picked : picked.slice(0, 1);
    if (used.length === 0) continue;
    voters++;
    for (const o of used) counts.set(o, (counts.get(o) ?? 0) + 1);
  }
  return { ...poll, results: poll.options.map((o) => ({ option: o, votes: counts.get(o) ?? 0 })), voters };
}

/** Opciones elegidas de un voto, por nombre o por índice (algunos gateways mandan el índice). */
export function voteOptions(poll: PollInput, raw: unknown[]): string[] {
  const out: string[] = [];
  for (const x of raw) {
    let name = '';
    if (typeof x === 'number' && poll.options[x] !== undefined) name = poll.options[x];
    else if (typeof x === 'string') name = x;
    else if (x && typeof x === 'object') name = String((x as Record<string, unknown>).name ?? (x as Record<string, unknown>).optionName ?? '');
    const hit = poll.options.find((o) => o === name.trim()) ?? poll.options.find((o) => o.toLowerCase() === name.trim().toLowerCase());
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return poll.multi ? out : out.slice(0, 1);
}

/** Texto para la vista previa y para proveedores sin encuestas: "📊 Pregunta". */
export function pollPreview(poll: PollInput): string {
  return `📊 ${poll.question}`;
}

function parseOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string');
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Dígitos de un voter guardado: el teléfono (o '' si es POLL_ME o "<lid>@lid"). */
export function voterPhone(voter: string): string {
  return /^\d{5,20}$/.test(voter) ? voter : '';
}

/**
 * Resultado con quién votó: un voto por persona (el último), contado como en tallyPoll. `names`: nombres de la
 * libreta para quien votó sin nombre de perfil (por teléfono).
 */
export function pollWithVotes(poll: PollInput, rows: PollVoteRow[], names: Map<string, string> = new Map(), now = Date.now()): PollDto {
  const votes: PollVote[] = [];
  for (const r of rows) {
    const picked = [...new Set(parseOptions(r.options).filter((o) => poll.options.includes(o)))];
    const used = poll.multi ? picked : picked.slice(0, 1);
    if (!used.length) continue;
    const me = r.voter === POLL_ME;
    const phone = me ? '' : voterPhone(r.voter);
    votes.push({
      name: me ? '' : r.voter_name || names.get(phone) || '',
      phone,
      options: poll.options.filter((o) => used.includes(o)),
      ...(me ? { me: true } : {}),
      ...(me && r.pending && now - Date.parse(r.updated_at) < POLL_PENDING_MS ? { pending: true } : {}),
      at: r.updated_at,
    });
  }
  votes.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return withTally(poll, votes);
}

function withTally(poll: PollInput, votes: PollVote[]): PollDto {
  const counts = new Map(poll.options.map((o) => [o, 0]));
  for (const v of votes) for (const o of v.options) counts.set(o, (counts.get(o) ?? 0) + 1);
  return {
    question: poll.question,
    options: poll.options,
    multi: poll.multi,
    results: poll.options.map((o) => ({ option: o, votes: counts.get(o) ?? 0 })),
    voters: votes.length,
    votes,
    mine: votes.find((v) => v.me)?.options ?? [],
  };
}

/**
 * La encuesta con el voto propio cambiado (la pantalla lo muestra antes de que responda el servidor). Si la
 * encuesta no trae la lista de votos, solo cambia lo propio sobre los conteos que ya hay.
 */
export function withMyVote(poll: PollDto, options: string[], at = new Date().toISOString()): PollDto {
  const picked = poll.options.filter((o) => options.includes(o));
  const used = poll.multi ? picked : picked.slice(0, 1);
  if (!poll.votes) {
    const before = poll.mine ?? [];
    const results = poll.results.map((r) => ({ option: r.option, votes: Math.max(0, r.votes - (before.includes(r.option) ? 1 : 0) + (used.includes(r.option) ? 1 : 0)) }));
    const voters = Math.max(0, poll.voters - (before.length ? 1 : 0) + (used.length ? 1 : 0));
    return { ...poll, results, voters, mine: used };
  }
  const others = poll.votes.filter((v) => !v.me);
  const votes = used.length ? [{ name: '', phone: '', options: used, me: true, pending: true, at }, ...others] : others;
  return { ...withTally(poll, votes), ...(poll.canVote !== undefined ? { canVote: poll.canVote } : {}) };
}

/** Lo que queda elegido al tocar una opción: con una sola respuesta, la cambia (o la saca si ya era esa); con varias, la suma o la saca. */
export function toggleVote(poll: Pick<PollInput, 'options' | 'multi'>, mine: string[], option: string): string[] {
  if (!poll.options.includes(option)) return mine;
  if (!poll.multi) return mine.includes(option) ? [] : [option];
  const next = mine.includes(option) ? mine.filter((o) => o !== option) : [...mine, option];
  return poll.options.filter((o) => next.includes(o));
}

/**
 * Clave con que se guarda un voto que llega: POLL_ME si es de la cuenta (fromMe, o el teléfono de la cuenta), el
 * teléfono, o "<lid>@lid" si WhatsApp solo dio el lid. '' = no se sabe de quién es (se ignora).
 */
export function pollVoterKey(ev: { fromMe?: boolean; voterPhone?: string; voterLid?: string }, ownPhone = '', lidPhone = ''): string {
  if (ev.fromMe) return POLL_ME;
  const phone = String(ev.voterPhone ?? '').replace(/\D/g, '') || String(lidPhone ?? '').replace(/\D/g, '');
  if (phone && ownPhone && phone === ownPhone.replace(/\D/g, '')) return POLL_ME;
  if (phone) return phone;
  const lid = String(ev.voterLid ?? '').replace(/\D/g, '');
  return lid ? `${lid}@lid` : '';
}
