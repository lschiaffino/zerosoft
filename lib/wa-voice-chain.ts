/**
 * Notas de voz seguidas, como en WhatsApp: cuando una termina de sonar, si el mensaje que viene justo después en la
 * conversación también es una nota de voz, arranca sola; un mensaje de otro tipo en el medio corta la tanda. Lo usan
 * Lines e Inbox a través del reproductor compartido (components/groups/wa/MediaParts.tsx, VoicePlayer). Sin
 * navegador: recibe los ids en el orden de la conversación.
 */

/** La nota de voz que sigue a `current` sin nada en el medio, o null (no hay, o lo que sigue no es una nota de voz). */
export function nextVoiceInRun(ids: readonly string[], current: string, isVoice: (id: string) => boolean): string | null {
  const at = ids.indexOf(current);
  if (at < 0 || at + 1 >= ids.length) return null;
  const next = ids[at + 1];
  return next !== current && isVoice(next) ? next : null;
}
