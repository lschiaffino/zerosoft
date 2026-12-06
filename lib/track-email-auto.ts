/**
 * Track — respuestas automáticas de la entrada por email: cuándo salen y el largo del texto propio. Sin dependencias
 * de servidor: lo usan los ajustes (cliente) y lib/track-email-intake.ts y lib/track-email-reply.ts.
 */

/** Cuándo sale una respuesta automática: al crear el issue, al completarlo y al cancelarlo (como Linear Asks). */
export const AUTO_REPLY_KINDS = ['created', 'done', 'canceled'] as const;
export type AutoReplyKind = (typeof AUTO_REPLY_KINDS)[number];
/** Largo máximo del texto propio de una respuesta automática. */
export const AUTO_TEXT_MAX = 2_000;
