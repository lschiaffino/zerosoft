/**
 * "Volver a la página": la pestaña se vuelve a ver o la ventana recupera el foco, después de haberse ido
 * (pestaña oculta o ventana sin foco). Para releer lo que pudo cambiar mientras tanto.
 *
 * Solo después de irse: al cargar la página el navegador puede mandar `focus` sin que nadie se haya ido, y eso
 * pedía la lista de Lines (y los mensajes del chat) dos veces al entrar. `visibilitychange` y `focus` llegan
 * juntos al volver: cuenta una sola vez.
 */
type Target = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

export function onPageReturn(cb: () => void, win: Target = window, doc: Target & { visibilityState: DocumentVisibilityState } = document): () => void {
  let away = false;
  const leave = () => {
    away = true;
  };
  const back = () => {
    if (!away || doc.visibilityState !== 'visible') return;
    away = false;
    cb();
  };
  const onVisibility = () => (doc.visibilityState === 'visible' ? back() : leave());
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('blur', leave);
  win.addEventListener('focus', back);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('blur', leave);
    win.removeEventListener('focus', back);
  };
}
