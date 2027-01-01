/**
 * Teclas que la terminal de Crew (xterm) deja pasar a la app en vez de mandarlas al shell.
 *
 * Cmd+K / Ctrl+K abre la búsqueda (CommandSearch escucha en window). En Mac xterm no toma Cmd, pero en Linux y
 * Windows Ctrl+K es una tecla de control (\x0b, borrar hasta el final en bash) y xterm la cancela con
 * preventDefault: la búsqueda no abría con el foco en la terminal, que es lo que pasa al entrar a Crew. Como el
 * Cmd+J del IDE, el atajo de la app gana.
 */
export interface TermKey {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export function passesToApp(e: TermKey): boolean {
  return (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
}
