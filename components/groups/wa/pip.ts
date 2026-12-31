/**
 * Imagen en imagen para los videos del visor (Lines e Inbox), como en WhatsApp de escritorio: el video sigue en una
 * ventanita flotante mientras se cierra el visor, se lee el chat o se cambia de chat. El <video> del visor se muda a un
 * contenedor fijo del body antes de que React desmonte el visor; al cerrar la ventanita se pausa y se va.
 */

const HOST_ID = 'wa-pip-host';

/** El navegador deja poner un video en imagen en imagen (Chrome, Edge, Safari; Firefox no tiene la API). */
export function pipSupported(): boolean {
  return typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled === true;
}

/** Si el video está en imagen en imagen, lo saca del visor para que siga sonando cuando el visor se cierre. */
export function keepPipPlaying(video: HTMLVideoElement | null): boolean {
  if (!video || typeof document === 'undefined' || document.pictureInPictureElement !== video) return false;
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    // Estilo en línea: el video sigue aunque se pase a otra app, donde no está la hoja de Lines e Inbox.
    host.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    host.setAttribute('aria-hidden', 'true');
    host.dataset.testid = 'wa-pip-host';
    document.body.append(host);
  }
  // moveBefore conserva el estado del video (Chrome 133+); appendChild también lo deja sonar y en la ventanita.
  const move = (host as HTMLElement & { moveBefore?: (n: Node, ref: Node | null) => void }).moveBefore;
  try {
    if (move) move.call(host, video, null);
    else host.append(video);
  } catch {
    host.append(video);
  }
  video.addEventListener(
    'leavepictureinpicture',
    () => {
      video.pause();
      video.remove();
    },
    { once: true },
  );
  return true;
}
