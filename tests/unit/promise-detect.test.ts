import { describe, expect, it } from 'vitest';
import { detectPromise, theirDue } from '@/lib/promise-detect';

// Miércoles 23/12/2026, 15:00 hora local (las fechas se cuentan en la hora del navegador).
const SENT = new Date(2026, 11, 23, 15, 0, 0);
const day = (d: Date | undefined) => (d ? [d.getMonth() + 1, d.getDate(), d.getHours()] : null);

describe('Promesas con fecha (lib/promise-detect.ts)', () => {
  it('español: mañana, viernes, la semana que viene, en N días, hoy', () => {
    expect(day(detectPromise('Dale, mañana te lo mando.', SENT)?.due)).toEqual([12, 24, 9]);
    expect(day(detectPromise('Te paso los planos el viernes', SENT)?.due)).toEqual([12, 25, 9]);
    expect(day(detectPromise('La semana que viene te confirmo', SENT)?.due)).toEqual([12, 28, 9]);
    expect(day(detectPromise('Lo reviso y en 3 días te aviso', SENT)?.due)).toEqual([12, 26, 9]);
    expect(day(detectPromise('Hoy te lo envío sin falta', SENT)?.due)).toEqual([12, 23, 17]);
    expect(day(detectPromise('Pasado mañana te llamo', SENT)?.due)).toEqual([12, 25, 9]);
    expect(day(detectPromise('Enviaré el presupuesto el lunes', SENT)?.due)).toEqual([12, 28, 9]);
  });

  it('inglés y portugués', () => {
    expect(day(detectPromise("Thanks! I'll send the contract tomorrow.", SENT)?.due)).toEqual([12, 24, 9]);
    expect(day(detectPromise('I will get back to you on Monday', SENT)?.due)).toEqual([12, 28, 9]);
    expect(day(detectPromise('Vou enviar amanhã cedo', SENT)?.due)).toEqual([12, 24, 9]);
    expect(day(detectPromise('Te mando na sexta-feira', SENT)?.due)).toEqual([12, 25, 9]);
    expect(day(detectPromise('I’ll have it ready by end of day', SENT)?.due)).toEqual([12, 23, 17]);
  });

  it('el mismo día de la semana es la semana que viene', () => {
    expect(day(detectPromise('Te lo mando el miércoles', SENT)?.due)).toEqual([12, 30, 9]);
  });

  it('para hoy y mandado tarde: dos horas después', () => {
    const late = new Date(2026, 11, 23, 18, 0, 0);
    expect(day(detectPromise('Hoy te lo paso', late)?.due)).toEqual([12, 23, 20]);
  });

  it('devuelve la oración de la promesa, no todo el mensaje', () => {
    const p = detectPromise('Hola Lucía, gracias por esperar. El viernes te paso los planos. Saludos', SENT);
    expect(p?.quote).toBe('El viernes te paso los planos.');
  });

  it('no cuenta preguntas, negaciones, mañanas que no son mañana ni promesas sin fecha', () => {
    expect(detectPromise('¿Te lo mando mañana?', SENT)).toBeNull();
    expect(detectPromise('Can I send it tomorrow?', SENT)).toBeNull();
    expect(detectPromise('Mañana no te lo voy a poder mandar', SENT)).toBeNull();
    expect(detectPromise("I won't be able to send it tomorrow", SENT)).toBeNull();
    expect(detectPromise('Esta mañana te mandé el contrato', SENT)).toBeNull();
    expect(detectPromise('Te lo mando apenas pueda', SENT)).toBeNull();
    expect(detectPromise('Nos vemos el viernes', SENT)).toBeNull();
    expect(detectPromise('', SENT)).toBeNull();
  });

  it('en un correo, lo citado no cuenta', () => {
    const body = 'Perfecto, gracias.\n\nEl lun, 21 dic 2026 escribió:\n> Te mando el contrato mañana';
    expect(detectPromise(body, SENT)).toBeNull();
    expect(detectPromise('Ok\n> I will send it tomorrow', SENT)).toBeNull();
  });

  it('lo que te prometieron: la misma frase, con el recordatorio al final del día prometido', () => {
    const theirs = detectPromise('Dale, mañana te paso los planos', SENT);
    expect(theirs?.quote).toBe('Dale, mañana te paso los planos');
    expect(day(theirs ? theirDue(theirs) : undefined)).toEqual([12, 24, 17]);
    // Para hoy ya viene a las 17 (o en dos horas): queda igual.
    const today = detectPromise("I'll send it today", SENT);
    expect(today && theirDue(today).getTime()).toBe(today?.due.getTime());
  });
});
