/**
 * Eventos de ventana de Track, sin dependencias (los importan componentes que
 * no tienen los mensajes del sidebar, como el importador en Ajustes).
 */

/** Vistas favoritas, renombradas o borradas: el sidebar se recarga. */
export const TRACK_VIEWS_CHANGED = 'zs:track-views-changed';

/** Issues movidos desde otro lado (arrastrar, menú contextual, import): listas y sidebar se ponen al día. */
export const TRACK_ISSUES_CHANGED = 'zs:track-issues-changed';

/** El servidor cambió un issue por un efecto (copiar la rama con las preferencias); detail: { id }. Su página se recarga. */
export const TRACK_ISSUE_SERVER_CHANGED = 'zs:track-issue-server-changed';

/** Releases creados, renombrados o borrados: selectores y listas de releases se recargan. */
export const TRACK_RELEASES_CHANGED = 'zs:track-releases-changed';

/** Renombrar un issue en el lugar (R, ⌘K › Rename): la fila o la tarjeta que lo tiene muestra el campo. */
export const TRACK_RENAME_ISSUE = 'zs:track-rename-issue';

/** Un borrador de issue del servidor se guardó o se borró (lib/track-drafts): la lista de borradores se recarga. */
export const TRACK_DRAFTS_CHANGED = 'zs:track-drafts-changed';

/** Abrir un borrador del servidor en el composer (lo escucha TrackShortcuts); detail: { id, data }. */
export const TRACK_OPEN_DRAFT_EVENT = 'zs:track-open-draft';

/** Documentos de un project o iniciativa sumados desde otro lado (`[[` en la descripción): su lista se recarga. */
export const TRACK_DOCUMENTS_CHANGED = 'zs:track-documents-changed';
