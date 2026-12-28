import { describe, expect, it } from 'vitest';
import { fillReplyVariables } from '@/lib/chat-reply-variables';

describe('Chat: variables en respuestas guardadas, espacios', () => {
  it('no toca la sangría ni los espacios de una respuesta sin variables', () => {
    const body = 'Pasos:\n1. Abrí Ajustes\n    a. Tocá Cuenta\nPrecio :  10\nCódigo:\n```\nif (x) {\n    return 1;\n}\n```';
    expect(fillReplyVariables(body, {}).text).toBe(body);
  });

  it('fuera del hueco vacío, el resto del texto queda igual', () => {
    const out = fillReplyVariables('Hola {{first_name}}, mirá:\n    - uno\n    - dos', {});
    expect(out.text).toBe('Hola, mirá:\n    - uno\n    - dos');
    expect(out.missing).toEqual(['first_name']);
  });

  it('un hueco vacío en medio de la frase deja un solo espacio', () => {
    expect(fillReplyVariables('Gracias {{first_name}} por escribir', {}).text).toBe('Gracias por escribir');
    expect(fillReplyVariables('Hola {{first_name}} {{email}}!', {}).text).toBe('Hola!');
    expect(fillReplyVariables('Hola {{first_name|  }}, ¿cómo va?', {}).text).toBe('Hola, ¿cómo va?');
    expect(fillReplyVariables('Datos:\n    {{email}} (correo)\nplan{{plan}} activo', { attributes: { plan: '' } }).text).toBe('Datos:\n    (correo)\nplan activo');
  });

  it('con valores, no cambia nada alrededor', () => {
    expect(fillReplyVariables('Hola  {{first_name}} :)', { visitorName: 'Ana Pérez' }).text).toBe('Hola  Ana :)');
  });
});
