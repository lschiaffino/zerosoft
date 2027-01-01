/**
 * Voice: IA de dictados y reuniones, todo por lib/ai.ts (cuota, rate limit y
 * ai_usage). Server-only.
 * - Limpieza de un dictado (puntuación, muletillas, autocorrecciones, listas,
 *   tono según el contexto) con el diccionario de la persona.
 * - Nota mejorada de una reunión: combina lo que escribió la persona con la
 *   transcripción siguiendo una plantilla; cada punto dice de dónde salió.
 * - Chat sobre una reunión y sobre varias.
 *
 * En e2e (VOICE_AI_FAKE=1, nunca en un deploy de producción) corre contra el
 * modelo falso de lib/crm-ai-fake.ts con respuestas deterministas; la cookie
 * voice_ai_fake=off hace que el request se comporte como sin IA.
 */
import { generateText, Output, streamText, type LanguageModel } from 'ai';
import { z } from 'zod';
import { AiError, aiEnabled, assertAiAvailable, assertAiMonthlyQuota, assertAiQuota, assertAiRate, recordAiUsage, resolveAiModel } from './ai';
import { fakeModel, type FakeCallInfo, type FakeStep } from './crm-ai-fake';
import { ruleCleanup, applyDictionary, LIST_WORD_RE } from './voice-cleanup';
import type { VoiceChatModel, VoiceCleanupDepth, VoiceContext, VoiceDictionaryEntry, VoiceEnhanced, VoiceTone } from './voice-types';

const LANG_NAME: Record<string, string> = { en: 'English', es: 'Spanish', pt: 'Portuguese' };

async function voiceAiFakeState(): Promise<'on' | 'off' | null> {
  if (process.env.VOICE_AI_FAKE !== '1' || process.env.VERCEL_ENV === 'production') return null;
  try {
    const { cookies } = await import('next/headers');
    return (await cookies()).get('voice_ai_fake')?.value === 'off' ? 'off' : 'on';
  } catch {
    return 'on';
  }
}

/** ¿Hay IA para Voice en este request? (sin tirar: la UI lo usa para avisar). */
export async function voiceAiAvailable(): Promise<boolean> {
  const state = await voiceAiFakeState();
  if (state) return state === 'on';
  const { aiEnabled } = await import('./ai');
  return aiEnabled();
}

async function voiceModel(ws: string, fake: (info: FakeCallInfo) => FakeStep, preferredId?: string): Promise<{ model: LanguageModel; modelId: string }> {
  const state = await voiceAiFakeState();
  if (state === 'on') {
    await assertAiQuota(ws);
    return { model: fakeModel(fake), modelId: 'voice-fake' };
  }
  if (state === 'off') throw new AiError('ai_disabled');
  await assertAiAvailable(ws);
  return resolveAiModel(preferredId);
}

/**
 * Cuota del mes de la IA, pedida apenas llega el dictado (corre mientras se
 * transcribe). Nunca queda como rechazo sin atender.
 */
export function voiceCleanupQuota(ws: string): Promise<void> {
  const p = assertAiMonthlyQuota(ws);
  p.catch(() => {});
  return p;
}

/** Modelo de la limpieza con la cuota ya pedida (voiceCleanupQuota); el rate limit va junto con la llamada. */
async function dictationModel(ws: string, fake: (info: FakeCallInfo) => FakeStep, preferredId: string, quota: Promise<void>): Promise<{ model: LanguageModel; modelId: string }> {
  const state = await voiceAiFakeState();
  if (state === 'off' || (!state && !aiEnabled())) throw new AiError('ai_disabled');
  await quota;
  return state === 'on' ? { model: fakeModel(fake), modelId: 'voice-fake' } : resolveAiModel(preferredId);
}

async function record(ws: string, feature: string, modelId: string, usage: { inputTokens?: number; outputTokens?: number } | undefined) {
  await recordAiUsage({
    workspaceId: ws,
    feature,
    model: modelId,
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
  }).catch(() => {});
}

// ---------- Dictado ----------

const TONE_TEXT: Record<VoiceTone, string> = {
  formal: 'formal and polished, full sentences',
  neutral: 'clear and natural',
  casual: 'casual and relaxed, like a chat message (lowercase starts and no final period are fine only if the speaker sounds that way)',
};

const CONTEXT_TEXT: Record<VoiceContext, string> = {
  email: 'an email',
  chat: 'a chat message',
  note: 'a note or document',
  other: 'a text field',
};

export function cleanupInstructions(opts: { context: VoiceContext; tone: VoiceTone; words: string[]; depth?: VoiceCleanupDepth }): string {
  const depth = opts.depth ?? 'standard';
  const light = depth === 'light';
  return [
    'You clean up dictated speech so it can be pasted as written text.',
    `It will be pasted into ${CONTEXT_TEXT[opts.context]}. Tone: ${TONE_TEXT[opts.tone]}.`,
    'Rules:',
    '- Keep the speaker\'s words, meaning, names and numbers exactly. Do not add facts, greetings, sign-offs or answers. Do not translate: write in the language spoken.',
    '- Add punctuation and capitals. Remove filler words (um, uh, eh, este, tipo, né) and false starts.',
    '- Apply spoken self-corrections: "Monday, no, I mean Tuesday", "el lunes, no, mejor el martes" or "segunda, ou melhor, terça" keep only the correction. "Scratch that" deletes the previous sentence.',
    light ? '' : '- Remove asides to self about the dictation that carry no content ("let me think", "déjame pensar", "wait, I got that wrong", "me equivoqué").',
    '- Dictated punctuation becomes the symbol, never the words: "coma"/"comma"/"vírgula" → ","; "dos puntos"/"colon"/"dois pontos" → ":"; "punto y coma" → ";"; "punto"/"period"/"ponto final" → "."; "signo de interrogación"/"question mark" → "?"; "abrir/cerrar paréntesis", "open/close paren", "abre/fecha parênteses" → "(" and ")"; "abrir/cerrar comillas", "open/close quote", "abre/fecha aspas" → quotes; "arroba"/"at" and "punto"/"dot" inside an address → "@" and ".". Only when it is dictation, not content ("ganamos por dos puntos" stays).',
    '- "New line"/"nueva línea"/"nova linha" is a line break; "new paragraph"/"punto y aparte"/"novo parágrafo" starts a new paragraph.',
    depth === 'thorough'
      ? '- Remove repetitions, restarts and circling back: when the speaker says the same thing more than once, or drops a sentence and starts it again, keep only the final complete version. Drop words that only announce what is about to be said ("what I wanted to say is", "lo que te quería decir era"). Tighten wordy phrasing lightly, but keep every piece of information, name and number, and the speaker\'s own vocabulary.'
      : '',
    ...(light
      ? ['- Keep the sentences as spoken apart from that: do not reorder, shorten or reformat them.']
      : [
          'Layout (rearrange only what was said; never add or reword content to make it fit):',
          '- When the speaker enumerates three or more items (things to buy, tasks, names, options), write them as a bulleted list: one line per item starting with "- ", capitalised, without the "and"/"y"/"e" and without a final period, right after the words that introduce them (end those with a colon). When the speaker announces a list ("una lista", "a list", "uma lista") or dictates a colon before the items, two items are a list too. Otherwise two items stay inside the sentence.',
          '- Use a numbered list ("1. ") instead when the speaker numbers the items or the order matters: "punto uno… punto dos…", "number one… number two…", "first… second…", "primero… segundo…", steps.',
          '- When a long dictation changes topic, split it into short paragraphs separated by a blank line.',
          opts.context === 'email'
            ? '- It is an email: the greeting the speaker said goes on its own line ending with a comma ("Hola Juan,"), then a blank line, the body in short paragraphs separated by blank lines, then the spoken sign-off on its own line ending with a comma ("Saludos,") and the name on the line below. If the speaker did not say a greeting or a sign-off, do not write one.'
            : opts.context === 'chat'
              ? '- It is a chat message: keep it short and casual, one paragraph unless there is a list. Never add a greeting, a sign-off or headings.'
              : '- If the dictation is clearly an email (it opens with a greeting to someone and closes with a sign-off), lay it out like one: greeting line, blank line, body paragraphs, blank line, sign-off line and name.',
          opts.context === 'note' ? '- It is a note: a dictated title ("título…", "title…", "título:") becomes a first line starting with "# "; lists use "- ".' : '',
          'Examples (dictated → written):',
          '"Quiero una lista, dos puntos, huevo, carne y leche" →\nQuiero una lista:\n- Huevo\n- Carne\n- Leche',
          '"te paso la lista de compras quiero comprar huevos leche jugo de naranja y pan" →\nTe paso la lista de compras. Quiero comprar:\n- Huevos\n- Leche\n- Jugo de naranja\n- Pan',
        ]),
    opts.words.length ? `- Spell these names and terms exactly like this: ${opts.words.slice(0, 200).join(', ')}.` : '',
    'Reply with the cleaned text only.',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Modelo de la limpieza de dictados: uno chico y rápido (la tarea es puntuar y
 * sacar muletillas, y cada dictado espera esta respuesta para pegarse).
 * VOICE_CLEANUP_MODEL lo cambia.
 */
export const FAST_CLEANUP_MODEL = 'anthropic/claude-haiku-4.5';

export function cleanupModelId(): string {
  return process.env.VOICE_CLEANUP_MODEL?.trim() || FAST_CLEANUP_MODEL;
}

/** Frases de hasta este largo se limpian por reglas en el modo rápido (la app de escritorio). */
export const FAST_RULES_MAX_WORDS = 16;

/**
 * En el modo rápido, la limpieza con IA espera como mucho esto y si no, reglas.
 * Haiku tarda en contestar algo más de medio segundo y escribe del orden de 150
 * tokens por segundo; un dictado devuelve casi tantos tokens como dijo (unos 1,5
 * por palabra en español). 1,2 s fijos más 10 ms por palabra le dan margen a un
 * dictado normal y cortan el que se cuelga: antes eran 2 s más 15 ms por palabra
 * hasta 6 s, y la limpieza podía tardar varias veces lo que la transcripción.
 */
export const FAST_CLEANUP_BASE_MS = 1200;
export const FAST_CLEANUP_PER_WORD_MS = 10;
export const FAST_CLEANUP_MAX_MS = 4000;

export function fastCleanupTimeoutMs(raw: string): number {
  const words = raw.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(FAST_CLEANUP_MAX_MS, FAST_CLEANUP_BASE_MS + words * FAST_CLEANUP_PER_WORD_MS);
}

/** Cuatro o más cosas seguidas con comas y una "y" al final: una enumeración que la IA puede pasar a lista. */
const ENUMERATION_RE =
  /(?:[\p{L}\p{N}'’-]+(?:\s+[\p{L}\p{N}'’-]+){0,2},\s+){2,}[\p{L}\p{N}'’-]+(?:\s+[\p{L}\p{N}'’-]+){0,2},?\s+(?:y|e|and|or|o|ou)\s+[\p{L}\p{N}]/iu;

/**
 * Frase corta sin nada que pida la IA: las reglas (muletillas, "no, quise
 * decir", puntuación dicha, listas, mail, saltos y mayúsculas) alcanzan y se
 * ahorra la vuelta al modelo. Con tono formal se usa la IA igual (reescribe,
 * no solo puntúa). `ruled` es lo que dieron las reglas: si se pidió una lista
 * o se enumeraron cosas y las reglas no la armaron, decide la IA.
 */
export function canSkipAiCleanup(raw: string, tone: VoiceTone, ruled?: string): boolean {
  if (tone === 'formal') return false;
  const words = raw.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0 || words > FAST_RULES_MAX_WORDS) return false;
  if (ruled !== undefined && !ruled.includes('\n') && (LIST_WORD_RE.test(raw) || ENUMERATION_RE.test(raw))) return false;
  return true;
}

/**
 * Limpia un dictado. Con la IA apagada o sin cuota devuelve la limpieza por
 * reglas y `ai: false` (el dictado no se pierde). Los reemplazos del
 * diccionario siempre se aplican al final.
 */
export async function cleanupDictation(opts: {
  workspaceId: string;
  raw: string;
  context: VoiceContext;
  tone: VoiceTone;
  dictionary: VoiceDictionaryEntry[];
  useAi: boolean;
  /** Cuánto limpia (por defecto 'standard'). */
  depth?: VoiceCleanupDepth;
  /** Idioma que dio la transcripción (las reglas lo usan para las muletillas). */
  language?: string;
  /**
   * Modo rápido (por defecto, ajuste cleanupSpeed): frases cortas por reglas,
   * la IA con un tope de tiempo corto y sin reintentos.
   */
  fast?: boolean;
  /**
   * Cuota del mes ya pedida (voiceCleanupQuota, en paralelo con la
   * transcripción): el rate limit corre junto con la llamada al modelo y nada
   * de eso se suma a la espera.
   */
  quota?: Promise<void>;
  /** Registrar el consumo después de contestar en vez de esperarlo. */
  later?: (job: () => Promise<unknown>) => void;
}): Promise<{ text: string; ai: boolean; aiError: string | null }> {
  const raw = opts.raw.trim();
  if (!raw) return { text: '', ai: false, aiError: null };
  const rules = () => ruleCleanup(raw, opts.dictionary, { context: opts.context, language: opts.language });
  if (!opts.useAi) return { text: rules(), ai: false, aiError: null };
  if (opts.fast && opts.depth !== 'thorough') {
    const ruled = rules();
    if (canSkipAiCleanup(raw, opts.tone, ruled)) return { text: ruled, ai: false, aiError: null };
  }
  const words = opts.dictionary.filter((d) => d.kind === 'word').map((d) => d.phrase);
  const fake = () => ({ text: ruleCleanup(raw, [], { context: opts.context, language: opts.language }) });
  const run = async (preferredId: string) => {
    const { model, modelId } = opts.quota
      ? await dictationModel(opts.workspaceId, fake, preferredId, opts.quota)
      : await voiceModel(opts.workspaceId, fake, preferredId);
    const abort = new AbortController();
    // Con la cuota ya pedida, el rate limit corre junto con el modelo; si no da, se corta la llamada.
    const rate = opts.quota
      ? assertAiRate(opts.workspaceId).catch((err: unknown) => {
          abort.abort();
          throw err;
        })
      : Promise.resolve();
    const [res] = await Promise.all([
      generateText({
        model,
        instructions: cleanupInstructions({ context: opts.context, tone: opts.tone, words, depth: opts.depth }),
        prompt: raw.slice(0, 20_000),
        temperature: 0,
        maxOutputTokens: Math.min(4000, 64 + raw.length),
        timeout: opts.fast ? fastCleanupTimeoutMs(raw) : 30_000,
        maxRetries: opts.fast ? 0 : 1,
        abortSignal: abort.signal,
      }),
      rate,
    ]);
    return { res, modelId };
  };
  try {
    let out: Awaited<ReturnType<typeof run>>;
    try {
      out = await run(cleanupModelId());
    } catch (err) {
      // El modelo rápido no está (otro gateway, un id viejo): el de siempre, sin perder la IA.
      // Un tope de tiempo vencido no reintenta (ya se esperó lo que se podía).
      if (err instanceof AiError || isTimeout(err) || cleanupModelId() === resolveAiModel().modelId) throw err;
      out = await run(resolveAiModel().modelId);
    }
    const { res, modelId } = out;
    const usage = () => record(opts.workspaceId, 'voice_cleanup', modelId, res.totalUsage);
    if (opts.later) opts.later(usage);
    else await usage();
    const text = applyDictionary(res.text.trim(), opts.dictionary) || rules();
    return { text, ai: true, aiError: null };
  } catch (err) {
    if (err instanceof AiError) return { text: rules(), ai: false, aiError: err.code };
    console.error('[voice] cleanup failed', err instanceof Error ? err.message : 'error');
    return { text: rules(), ai: false, aiError: 'ai_failed' };
  }
}

function isTimeout(err: unknown): boolean {
  return err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError' || /timeout|aborted/i.test(err.message));
}

// ---------- Nota mejorada ----------

const enhancedSchema = z.object({
  summary: z.string(),
  sections: z.array(
    z.object({
      heading: z.string(),
      points: z.array(z.object({ text: z.string(), source: z.enum(['mine', 'transcript']), level: z.number().int().min(0).max(1) })),
    }),
  ),
  decisions: z.array(z.string()),
  actionItems: z.array(z.object({ text: z.string(), owner: z.string(), due: z.string() })),
});

/** Respuesta del modelo falso: los renglones de la persona y frases de la transcripción. */
export function fakeEnhanced(myNotes: string, transcript: string, headings: string[]): VoiceEnhanced {
  const mine = myNotes
    .split('\n')
    .map((l) => l.replace(/^[-*•\d.\s]+/, '').trim())
    .filter(Boolean);
  const sentences = transcript
    .split('\n')
    .map((l) => l.replace(/^\[[\d:]+\]\s*/, ''))
    .flatMap((l) => {
      const idx = l.indexOf(': ');
      const who = idx > 0 ? l.slice(0, idx) : '';
      const body = idx > 0 ? l.slice(idx + 2) : l;
      return (body.match(/[^.!?]+[.!?]?/g) ?? []).map((s) => ({ who, text: s.trim() }));
    })
    .filter((s) => s.text);
  const decisions = [...new Set(sentences.filter((s) => /\b(decide|agree|acord|decid|combin)/i.test(s.text)).map((s) => s.text))];
  const actions = sentences
    .filter((s) => /\b(I will|I'll|will send|voy a|vamos a|vou)\b/i.test(s.text))
    .map((s) => ({ text: s.text.replace(/^I will\s+/i, '').replace(/^\w/, (c) => c.toUpperCase()), owner: s.who, due: /friday|viernes|sexta/i.test(s.text) ? 'Friday' : '' }))
    .filter((a, i, all) => all.findIndex((b) => b.text === a.text) === i);
  return {
    summary: sentences.slice(0, 2).map((s) => s.text).join(' ') || mine.slice(0, 2).join('. '),
    sections: [
      {
        heading: headings[0] ?? 'Notes',
        // Lo de la transcripción va como detalle de lo que escribió la persona (viñetas anidadas).
        points: [
          ...mine.map((text) => ({ text, source: 'mine' as const, level: 0 as const })),
          ...[...new Set(sentences.map((s) => s.text))].slice(0, 3).map((text) => ({ text, source: 'transcript' as const, level: (mine.length ? 1 : 0) as 0 | 1 })),
        ],
      },
    ],
    decisions,
    actionItems: actions,
  };
}

export function enhanceInstructions(opts: { templateInstructions: string; locale: string; title: string; when: string; attendees: string }): string {
  return [
    'You write meeting notes like an excellent assistant who was in the room.',
    'Inputs: the notes the user typed during the meeting (short, partial) and the transcript ("Me" is the user).',
    'Expand the user\'s notes with what was said: keep every point the user wrote (mark those points source "mine"), fill the gaps from the transcript (source "transcript"). Never invent facts, numbers or names that are not in the inputs.',
    opts.templateInstructions,
    'Points are short sentences. Use level 0 for a main point and level 1 for a detail that belongs under the point right before it; keep nesting to that one level.',
    'Also return: a two or three sentence summary, the decisions taken, and action items with owner (a name from the transcript, or "" if unclear) and due date as said (or "").',
    `Write in the language of the transcript; if unclear, ${LANG_NAME[opts.locale] ?? 'English'}.`,
    `Meeting: ${opts.title || 'untitled'}${opts.when ? `, ${opts.when}` : ''}${opts.attendees ? `, with ${opts.attendees}` : ''}.`,
  ].join('\n');
}

export async function enhanceMeeting(opts: {
  workspaceId: string;
  myNotes: string;
  transcript: string;
  templateInstructions: string;
  headings: string[];
  locale: string;
  title: string;
  when: string;
  attendees: string;
}): Promise<VoiceEnhanced> {
  const { model, modelId } = await voiceModel(opts.workspaceId, () => ({
    text: JSON.stringify(fakeEnhanced(opts.myNotes, opts.transcript, opts.headings)),
  }));
  const res = await generateText({
    model,
    instructions: enhanceInstructions(opts),
    prompt: `<my_notes>\n${opts.myNotes.slice(0, 20_000) || '(none)'}\n</my_notes>\n<transcript>\n${opts.transcript || '(empty)'}\n</transcript>`,
    output: Output.object({ schema: enhancedSchema }),
    temperature: 0.2,
    maxOutputTokens: 6000,
    timeout: 90_000,
    maxRetries: 1,
  });
  await record(opts.workspaceId, 'voice_notes', modelId, res.totalUsage);
  const out = res.output as VoiceEnhanced;
  return {
    summary: out.summary.slice(0, 4000),
    sections: out.sections.slice(0, 20).map((s) => ({
      heading: s.heading.slice(0, 200),
      // Una viñeta anidada sin una principal antes queda como principal.
      points: s.points.slice(0, 60).map((p, i) => ({ text: p.text, source: p.source, level: (p.level === 1 && i > 0 ? 1 : 0) as 0 | 1 })),
    })),
    decisions: out.decisions.slice(0, 40),
    actionItems: out.actionItems.slice(0, 40),
  };
}

// ---------- Chat ----------

const TS_LINE = /^\[(\d{1,3}:\d{2})\]\s*/;
const MEETING_HEAD = /^#\s*\[(M\d+)\]/;

/**
 * Respuesta del modelo falso: la línea de la transcripción con la palabra más
 * larga de la pregunta, citada como lo pide el prompt ([mm:ss] en una reunión,
 * [M1 mm:ss] entre varias).
 */
export function fakeAnswer(question: string, context: string): string {
  const words = question
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 3)
    .sort((a, b) => b.length - a.length);
  // Primero las líneas de la transcripción ("[mm:ss] Nombre: texto"), después el resto.
  const all = context.split('\n');
  let label = '';
  const tagged = all.map((l) => {
    const head = l.match(MEETING_HEAD);
    if (head) label = head[1];
    return { line: l, label };
  });
  const lines = [...tagged.filter((x) => TS_LINE.test(x.line)), ...tagged.filter((x) => !TS_LINE.test(x.line))];
  for (const w of words) {
    const hit = lines.find((x) => x.line.toLowerCase().includes(w));
    if (!hit) continue;
    const ts = hit.line.match(TS_LINE)?.[1];
    const text = hit.line.replace(TS_LINE, '').replace(MEETING_HEAD, '').replace(/^#\s*/, '').trim();
    const cite = hit.label ? (ts ? `[${hit.label} ${ts}]` : `[${hit.label}]`) : ts ? `[${ts}]` : '';
    return cite ? `${text} ${cite}` : text;
  }
  return 'The meeting does not mention that.';
}

export function chatInstructions(opts: { across: boolean; locale: string; context: string; live?: boolean }): string {
  return [
    opts.across
      ? 'Answer questions about the user\'s meetings using only the meetings below. Each meeting starts with a label like [M1], its title and date.'
      : 'Answer questions about this meeting using only its notes and transcript (and the attached file, when there is one). When someone said something, say who.',
    opts.live ? 'The meeting is still going on: the transcript ends where the conversation is now.' : '',
    opts.across
      ? 'Cite every fact right after it with the meeting label and, when it comes from the transcript, the timestamp of the line, like [M2 14:05] or [M1]. Never cite a label or a time that is not below.'
      : 'Cite facts from the transcript right after them with the timestamp of the line, like [14:05]. Never cite a time that is not in the transcript.',
    'If the answer is not there, say so. Be brief. Quote short phrases when useful. Plain text or short bullet lists, no headings.',
    `Answer in the language of the question; if unclear, ${LANG_NAME[opts.locale] ?? 'English'}.`,
    `<meetings>\n${opts.context}\n</meetings>`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Modelo del chat de Voice: el del asistente de la plataforma (⌘J, DeepSeek por
 * OpenRouter) si está configurado; si no, el de la suite (lib/ai.ts). En los
 * dos casos cuenta la cuota y el rate limit del workspace.
 */
async function voiceChatModel(ws: string, fake: (info: FakeCallInfo) => FakeStep, pref?: VoiceChatModel): Promise<{ model: LanguageModel; modelId: string }> {
  if (await voiceAiFakeState()) return voiceModel(ws, fake);
  const { assistantState, resolveAssistantModel } = await import('./assistant/config');
  // "A fondo": el modelo de la suite, si está; si no, el del asistente.
  if (pref === 'deep' && (await voiceAiAvailable())) return voiceModel(ws, fake);
  if (process.env.AI_ENABLED !== 'false' && assistantState() === 'ready') {
    const resolved = resolveAssistantModel(() => fakeModel(fake));
    if (resolved) {
      await assertAiQuota(ws);
      return resolved;
    }
  }
  return voiceModel(ws, fake);
}

/**
 * Modelos que se pueden elegir en el chat de la reunión: rápido (el del
 * asistente) y a fondo (el de la suite). Solo los que están configurados.
 */
export async function voiceChatModels(): Promise<Array<{ id: VoiceChatModel; name: string }>> {
  const fake = await voiceAiFakeState();
  const { assistantState, assistantModelId } = await import('./assistant/config');
  const { aiModelId } = await import('./ai');
  const out: Array<{ id: VoiceChatModel; name: string }> = [];
  if (fake === 'on') return [{ id: 'fast', name: 'voice-fake' }, { id: 'deep', name: 'voice-fake' }];
  if (process.env.AI_ENABLED !== 'false' && assistantState() === 'ready') out.push({ id: 'fast', name: assistantModelId() });
  if (await voiceAiAvailable()) out.push({ id: 'deep', name: aiModelId() });
  return out;
}

/** ¿Hay modelo para el chat (el del asistente o el de la suite)? */
export async function voiceChatAvailable(): Promise<boolean> {
  if (await voiceAiFakeState()) return voiceAiAvailable();
  const { assistantState } = await import('./assistant/config');
  return assistantState() === 'ready' || voiceAiAvailable();
}

export interface AskMeetingsOptions {
  workspaceId: string;
  question: string;
  /** Una o varias reuniones, cada una con su título y transcripción/notas. */
  context: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  locale: string;
  across: boolean;
  /** La reunión sigue grabando. */
  live?: boolean;
  abortSignal?: AbortSignal;
  /** Rápido o a fondo (voiceChatModels). */
  model?: VoiceChatModel;
}

function chatCall(opts: AskMeetingsOptions) {
  return {
    instructions: chatInstructions(opts),
    messages: [
      ...opts.history.slice(-8).map((m) => ({ role: m.role, content: m.text })),
      { role: 'user' as const, content: opts.question.slice(0, 2000) },
    ],
    temperature: 0.2,
    maxOutputTokens: 1500,
    timeout: 60_000,
    maxRetries: 1,
    abortSignal: opts.abortSignal,
  };
}

export async function askMeetings(opts: AskMeetingsOptions): Promise<string> {
  const { model, modelId } = await voiceChatModel(opts.workspaceId, () => ({ text: fakeAnswer(opts.question, opts.context) }), opts.model);
  const res = await generateText({ model, ...chatCall(opts) });
  await record(opts.workspaceId, 'voice_chat', modelId, res.totalUsage);
  return res.text.trim();
}

/**
 * Igual que askMeetings pero de a pedazos. La cuota se mira antes (un
 * AiError tira acá, antes del primer pedazo) y el consumo se registra al
 * terminar.
 */
export async function streamAskMeetings(opts: AskMeetingsOptions): Promise<AsyncIterable<string>> {
  const { model, modelId } = await voiceChatModel(opts.workspaceId, () => ({ text: fakeAnswer(opts.question, opts.context) }), opts.model);
  const res = streamText({ model, ...chatCall(opts) });
  return (async function* () {
    for await (const part of res.stream) {
      if (part.type === 'text-delta') yield part.text;
      else if (part.type === 'finish') await record(opts.workspaceId, 'voice_chat', modelId, part.totalUsage);
      else if (part.type === 'error') throw part.error instanceof Error ? part.error : new Error('ai_failed');
    }
  })();
}

// ---------- Brief antes de la reunión ----------

const briefSchema = z.object({ summary: z.string(), openItems: z.array(z.string()) });

export interface PastMeeting {
  title: string;
  date: string;
  summary: string;
  actionItems: string[];
  notes: string;
}

/** Respuesta del modelo falso: los resúmenes y los pendientes de las reuniones anteriores. */
export function fakeBrief(past: PastMeeting[]): { summary: string; openItems: string[] } {
  return {
    summary: past
      .map((p) => `${p.title || 'Meeting'} (${p.date}): ${p.summary || p.notes.split('\n')[0] || ''}`.trim())
      .join(' ')
      .slice(0, 1500),
    openItems: [...new Set(past.flatMap((p) => p.actionItems))].slice(0, 10),
  };
}

/**
 * Brief antes de una reunión (Granola Business): qué se habló antes con las
 * mismas personas y qué quedó pendiente, solo con las reuniones de la persona.
 */
export async function meetingBrief(opts: {
  workspaceId: string;
  title: string;
  attendees: string[];
  past: PastMeeting[];
  locale: string;
}): Promise<{ summary: string; openItems: string[] }> {
  const { model, modelId } = await voiceModel(opts.workspaceId, () => ({ text: JSON.stringify(fakeBrief(opts.past)) }));
  const context = opts.past
    .map((p) =>
      [`# ${p.title || 'Untitled'} (${p.date})`, p.summary, p.actionItems.length ? `Action items:\n${p.actionItems.map((a) => `- ${a}`).join('\n')}` : '', p.notes.slice(0, 4000)]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n');
  const res = await generateText({
    model,
    instructions: [
      'You prepare the user for an upcoming meeting, like a great chief of staff.',
      `Upcoming meeting: ${opts.title || 'untitled'}${opts.attendees.length ? `, with ${opts.attendees.join(', ')}` : ''}.`,
      'Using only the previous meetings below, write a short summary (three to five sentences) of what was discussed with these people and what was agreed, and list the open items that are still pending or worth following up.',
      'Never invent facts. If the previous meetings say little, say so briefly.',
      `Write in ${LANG_NAME[opts.locale] ?? 'English'}.`,
    ].join('\n'),
    prompt: `<previous_meetings>\n${context.slice(0, 60_000)}\n</previous_meetings>`,
    output: Output.object({ schema: briefSchema }),
    temperature: 0.2,
    maxOutputTokens: 2000,
    timeout: 60_000,
    maxRetries: 1,
  });
  await record(opts.workspaceId, 'voice_brief', modelId, res.totalUsage);
  const out = res.output as { summary: string; openItems: string[] };
  return { summary: out.summary.slice(0, 3000), openItems: out.openItems.slice(0, 20).map((s) => s.slice(0, 400)) };
}

// ---------- Email de seguimiento ----------

const followupSchema = z.object({ subject: z.string(), body: z.string() });

/** Respuesta del modelo falso: saludo, el resumen y los próximos pasos. */
export function fakeFollowup(title: string, notes: string, firstName: string): { subject: string; body: string } {
  const lines = notes
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    subject: `Follow-up: ${title || 'our meeting'}`,
    body: [`Hi ${firstName || 'there'},`, '', 'Thanks for your time today. A quick recap:', '', ...lines.slice(0, 12), '', 'Talk soon.'].join('\n'),
  };
}

/** Borrador del email de seguimiento (Granola Business): asunto y cuerpo en texto plano. */
export async function followupEmail(opts: {
  workspaceId: string;
  title: string;
  notes: string;
  attendees: Array<{ name: string; email: string }>;
  senderName: string;
  locale: string;
}): Promise<{ subject: string; body: string }> {
  const first = (opts.attendees[0]?.name || '').split(/\s+/)[0] ?? '';
  const { model, modelId } = await voiceModel(opts.workspaceId, () => ({ text: JSON.stringify(fakeFollowup(opts.title, opts.notes, first)) }));
  const res = await generateText({
    model,
    instructions: [
      'You draft the follow-up email the user sends after a meeting.',
      'Short and warm: thank them, recap the key points and decisions, list the next steps with owners and dates when they were said, and close.',
      'Plain text, no Markdown headings. Only facts from the notes below; never invent prices, dates or promises.',
      `From: ${opts.senderName || 'the user'}. To: ${opts.attendees.map((a) => a.name || a.email).join(', ') || 'the other attendees'}.`,
      `Write in the language of the notes; if unclear, ${LANG_NAME[opts.locale] ?? 'English'}.`,
    ].join('\n'),
    prompt: `<meeting title="${opts.title.replace(/"/g, "'")}">\n${opts.notes.slice(0, 30_000)}\n</meeting>`,
    output: Output.object({ schema: followupSchema }),
    temperature: 0.3,
    maxOutputTokens: 2000,
    timeout: 60_000,
    maxRetries: 1,
  });
  await record(opts.workspaceId, 'voice_followup', modelId, res.totalUsage);
  const out = res.output as { subject: string; body: string };
  return { subject: out.subject.slice(0, 200), body: out.body.slice(0, 10_000) };
}

// ---------- Command Mode y transforms ----------

/** Respuesta del modelo falso: reescrituras simples y deterministas según la instrucción. */
export function fakeRewrite(text: string, instruction: string): string {
  const i = instruction.toLowerCase();
  const sentences = text.match(/[^.!?\n]+[.!?]?/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
  if (/bullet|list|lista|viñeta|tópico/.test(i)) return sentences.map((s) => `- ${s.replace(/[.!?]$/, '')}`).join('\n');
  if (/short|corto|curto|resum/.test(i)) return sentences[0] ?? text;
  if (/formal/.test(i)) return sentences.map((s) => s.charAt(0).toUpperCase() + s.slice(1).replace(/[^.!?]$/, (c) => `${c}.`)).join(' ');
  if (/upper|mayúscula|maiúscula/.test(i)) return text.toUpperCase();
  if (/translat|traduc/.test(i)) return `[translated] ${text}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/**
 * Reescribe un texto con una instrucción (Command Mode de Wispr Flow: lo que
 * se dijo con el texto seleccionado; o un transform guardado). Devuelve solo
 * el texto nuevo, listo para reemplazar la selección.
 */
export async function rewriteText(opts: { workspaceId: string; text: string; instruction: string; locale: string }): Promise<string> {
  const text = opts.text.slice(0, 20_000);
  const { model, modelId } = await voiceModel(opts.workspaceId, () => ({ text: fakeRewrite(text, opts.instruction) }));
  const res = await generateText({
    model,
    instructions: [
      'You edit a piece of text following the user\'s instruction (for example "make it shorter", "make it more formal", "translate it to English", "turn it into a list").',
      'Reply with the edited text only: no quotes, no explanations, no preamble. Keep the meaning and the facts; keep the language unless the instruction asks to translate.',
      `If the instruction is not about editing the text, return the text unchanged.`,
      `Instruction: ${opts.instruction.slice(0, 2000)}`,
    ].join('\n'),
    prompt: text,
    temperature: 0.2,
    maxOutputTokens: 4000,
    timeout: 30_000,
    maxRetries: 1,
  });
  await record(opts.workspaceId, 'voice_command', modelId, res.totalUsage);
  return res.text.trim();
}
