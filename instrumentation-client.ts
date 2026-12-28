/**
 * Corre en el navegador antes que el código de la app.
 *
 * zod 4 compila los parsers de objetos con new Function (y antes prueba si puede con un new Function("")): la CSP de
 * la app (lib/csp.ts) no permite eval y cada intento queda como violación. jitless usa el parser sin compilar.
 */
import { config } from 'zod/v4/core';

config({ jitless: true });
