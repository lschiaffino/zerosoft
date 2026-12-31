/** Los más usados en WhatsApp: completan "Recientes" mientras la persona todavía no usó suficientes. */
export const DEFAULT_RECENT = ['👍', '❤️', '😂', '🙏', '😊', '😍', '🔥', '🙌', '👏', '🎉', '😅', '🤣', '✅', '💪', '😘', '😁', '👌', '🤔', '😎', '🥰', '😉', '💯', '😢', '😮', '🤝', '👀', '😆', '🥲', '😬', '🫶', '✨', '🚀'];

/** "Recientes" siempre lleno, como WhatsApp: los que usó la persona primero y después los más usados. */
export function recentWithDefaults(recent: string[], max = 32): string[] {
  return [...recent, ...DEFAULT_RECENT.filter((e) => !recent.includes(e))].slice(0, max);
}

export const RECENT_KEY = 'zs-groups-emoji-recent';

/** Palabras en español y portugués para buscar los más usados (los nombres de Unicode están en inglés). */
export const ALIASES: Record<string, string> = {
  corazon: 'heart', coração: 'heart', risa: 'joy laughing', riso: 'joy laughing', llorar: 'crying', chorar: 'crying', ok: 'ok thumbs up',
  gracias: 'folded hands', obrigado: 'folded hands', fuego: 'fire', fogo: 'fire', fiesta: 'party', festa: 'party', beso: 'kiss', beijo: 'kiss',
  feliz: 'smiling grinning', triste: 'sad frowning', enojo: 'angry pouting', raiva: 'angry pouting', perro: 'dog', cachorro: 'dog', gato: 'cat',
  sol: 'sun', lluvia: 'rain', chuva: 'rain', cafe: 'coffee', café: 'coffee', pizza: 'pizza', cerveza: 'beer', cerveja: 'beer', auto: 'car', carro: 'car',
  casa: 'house', dinero: 'money', dinheiro: 'money', reloj: 'clock watch', relogio: 'clock watch', telefono: 'telephone phone', telefone: 'telephone phone',
  mano: 'hand', mão: 'hand', aplauso: 'clapping', aplausos: 'clapping', check: 'check mark', estrella: 'star', estrela: 'star', regalo: 'gift', presente: 'gift',
  bandera: 'flag', bandeira: 'flag', argentina: 'flag ar', brasil: 'flag br', mexico: 'flag mx', españa: 'flag es', espanha: 'flag es',
};

export function readRecent(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(v) ? (v as string[]).filter((x) => typeof x === 'string').slice(0, 32) : [];
  } catch {
    return [];
  }
}

export function saveRecent(list: string[]) {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 32)));
  } catch {
    // Sin storage: sin recientes.
  }
}
