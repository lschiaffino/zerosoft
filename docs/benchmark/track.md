# Benchmark: Track vs Linear (y Jira / GitHub Projects)

Fecha: 2026-10-22. Revisado el 2026-10-25 (tanda de pulido) y el 2026-11-23 (paridad contra Linear de fines de 2026, ver abajo).

## Revisión 2026-12-24: My issues en orden de foco

- Linear agrupa Assigned en un orden de foco: urgente, con SLA, bloqueantes, cycle, resto de lo activo, triage, backlog y terminado; dentro de cada grupo por prioridad, con lo empezado primero, y solo salen los grupos que corresponden ([My issues](https://linear.app/docs/my-issues)).
- Hecho: Assigned abre agrupado por Focus (lib/track-focus.ts). La misma regla ordena las páginas en la base y agrupa lo cargado, así los primeros grupos se llenan primero y los encabezados dicen el total real. "Bloquea" cuenta solo issues abiertos y que se pueden nombrar (su team, o uno que no es privado). Sin grupo Triage: en Track lo que está en triage no sale en las listas. Quien ya había elegido un agrupado lo conserva. Fila nueva de paridad `my-issues-focus`.
- Hecho: en el teléfono la fila muestra prioridad e ID además de estado y título (la prioridad se ve y no se toca: se cambia en el issue).
- Hecho: en pantallas de 1400 px o más el cycle muestra cifras, burn-up y carga por persona en un panel al lado de la lista (se cierra con el botón de arriba y se recuerda en el navegador); más angosto queda la pestaña Progress.
- Hecho: la búsqueda (Track › Search y la de cada lista) pide cada palabra por separado, en cualquier orden y en cualquier parte del issue; comillas para la frase tal cual; los que tienen las palabras en el título van primero. Hasta 6 palabras (lib/track-search-text.ts `searchTerms`); las mismas lecturas que antes.
- Hecho: Ajustes › Preferencias › Home view, por persona: Track abre en el resumen (por defecto), My issues, Inbox o todos los issues (lib/track-home.ts). El resumen pasó a tener dirección propia (/app/track/overview) y sigue en el sidebar. Fila nueva de paridad `home-view` (parcial: Linear también abre en el cycle en curso o en una vista favorita).
- Hecho: la vista de inicio también ofrece el cycle en curso de un team y una vista favorita (de team con estrella o personal); `track_user_prefs.home_target` guarda el team o la clave del favorito y lib/track-home-resolve.ts lo resuelve al entrar con lo que la persona ve ahora (si no, el resumen). Paridad `home-view`: completa.
- Hecho: tolerancia a errores de tipeo en Track › Search: si nada coincide tal cual, se busca de nuevo aceptando un error por palabra de 5 letras o más (cambiada, falta, sobra o dos al revés; `typoGlobs` en lib/track-search-text.ts), la página lo avisa y el extracto marca la palabra como está escrita. Los IDs, números y frases entre comillas siguen exactos, y la búsqueda de las listas también. El texto se guarda en NFC (título, descripción, comentarios, import); lo guardado antes no se reescribe: se compone al leer, y la búsqueda lo encuentra por el camino de los parecidos (una palabra de 5 letras o más con un solo acento suelto) sin marcarlo como aproximado. Componer las filas viejas en la base queda pendiente del OK del dueño.
- Hecho: filas en el tablero (swimlanes, el sub-agrupado del board de Linear). Display › Rows cruza las columnas con una fila por asignado, prioridad, cycle, project, team o estado (components/track/BoardLanes.tsx); encabezados de columna una vez, filas plegables, soltar en la celda de otra fila cambia columna y fila con un solo deshacer (TrackIssueDnd lee `data-track-lane`). Sale de los issues cargados, sin lecturas nuevas; con más páginas por cargar, cada fila muestra el total real (el mismo conteo por sub-grupo de la lista: una lectura más por pedido, solo con filas activas) y el pie de la lista trae el resto.
- Copiar un issue ("Make a copy…" de Linear): menú "…" del issue y ⌘K abren el composer con título, descripción, team, prioridad, asignado, labels, project y estimación; sin fecha, cycle, comentarios ni sub-issues. Con sub-issues, una casilla del composer los copia también (los directos, hasta 50; los crea el servidor debajo de la copia, lib/track-issue-copy.ts).
- Hecho: historial de la descripción ("Issue content history" de Linear). Antes de pisar una descripción se guarda el texto que había (lib/track-description-history.ts, tabla track_issue_description_versions): una versión por sesión de edición (misma persona, 10 minutos, comprobado en la misma sentencia que inserta), las últimas 30 por issue, borradas con el issue. Menú "…" del issue › Description history: versiones, texto y Restore this version (guarda siempre el texto actual antes). Desde el 2026-12-25 "Show changes" marca qué cambió entre la versión elegida y la descripción de hoy (el diff de palabras de Docs, lib/docs-diff; el GET trae también el texto actual, sin escrituras): paridad `description-history` completa.
- Hecho: vistos hace poco. Track › Search sin búsqueda lista los últimos 12 issues que la persona abrió en ese navegador (IDs en localStorage, components/track/recentIssues.ts; abrir un issue no escribe en la base), resueltos con el acceso del momento en una lectura (lib/track-recent.ts). Linear además los muestra en ⌘K y entre dispositivos: paridad `recent-issues` parcial.
- Pendiente, por impacto: (1) la búsqueda no encuentra por significado (palabras parecidas o sinónimos), que Linear sí.
- Hecho: la búsqueda (Track › Search y la de cada lista) no distingue acentos ni mayúsculas en título, descripción y comentarios: un patrón GLOB con una clase por letra (lib/track-search-text.ts `searchGlob`), en una pasada como LIKE.

## Revisión 2026-12-20: mirar las páginas, no la lista de funciones

La tabla de paridad se arma fila por fila contra la lista de funciones de Linear, y por eso se le escapan los casos en que la función existe pero la página no sirve para trabajar. Esta pasada abrió las páginas una por una (código y navegador) preguntando qué hace ahí alguien que usa Track todos los días.

Qué hace Linear (docs públicas):

- La página de un cycle es la lista de sus issues; el gráfico y los números van en un panel al costado (⌘I) ([Cycles](https://linear.app/docs/use-cycles)).
- Los issues entran a un cycle a mano, o con la automatización del team para los que ya están empezados; las docs no dicen que un issue nuevo entre solo al cycle en curso.
- La búsqueda (/) encuentra issues por ID, título, descripción y comentarios ([Search](https://linear.app/docs/search)).
- My issues agrupa Assigned por foco: urgente, con SLA, bloqueantes, del cycle, el resto ([My issues](https://linear.app/docs/my-issues)).

Qué se encontró en Track:

- **El cycle era un reporte, no una vista de trabajo.** Abrir un cycle mostraba siete cifras, el burn-up y un botón "Ver issues" que llevaba a la lista del team con un filtro. Quien trabaja por cycles entra ahí varias veces por día. La fila `cycles` de la tabla decía "tiene" (cadencia y rollover andan), pero no había fila para la vista.
- Hecho en esta tanda: el cycle abre con sus issues y la lista compartida (filtros, Display, tablero, teclado, selección múltiple), lo creado ahí queda en el cycle, arriba van fechas, días que quedan y avance, las cifras y el burn-up pasan a la pestaña Progress junto con la carga por persona, flechas al cycle anterior y siguiente, el cycle en curso del encabezado del team es un link y G C desde un team abre su cycle en curso. Fila nueva de paridad `cycle-view`.

- **Buscar por el texto de un issue solo se podía desde la búsqueda de una lista.** ⌘K busca por título e ID. Hecho: Track › Search (/ en una página sin lista, o desde ⌘K) busca por ID, título, descripción y comentarios en los teams que la persona ve, y muestra el extracto que coincide. Se busca al confirmar, no por tecla (una búsqueda son tres lecturas). La fila `search-issue-text` pasa a tiene; sin palabras parecidas ni orden por relevancia.
- **El composer metía todo issue nuevo en el cycle en curso** (el comentario decía "como en Linear"; Linear no lo hace). Corregido junto con la vista del cycle.
- Lo que se miró y está bien: lista y tablero del team, composer, vista rápida, página del issue, My issues, todo a 1440 y a 390 px.
- Pendiente de esta pasada, por impacto: (1) en el teléfono las filas de la lista no muestran prioridad ni ID; (2) My issues agrupa Assigned por estado, no por foco como Linear (urgente, con SLA, bloqueantes, del cycle); (3) el panel del cycle va en una pestaña y no al lado de la lista; (4) el tiempo en estado dice "In In progress for 1m" cuando el estado se llama In progress; (5) el resumen de Track (/app/track) es una tabla de teams, no una vista de trabajo.

## Revisión 2026-11-29: crear y editar sin abrir el issue

Pedido del dueño después de usar Track: los sub-issues se creaban con un + arriba a la derecha (las listas tienen la fila al pie), el issue nuevo aparecía arriba aunque se escribiera abajo, y la vista rápida no dejaba cambiar título, descripción ni sub-issues.

Qué hace Linear (docs y changelog públicos):

- Sub-issues: "+ Add sub-issues" debajo de la descripción y ⌘⇧O; el editor vuelve a abrirse después de cada uno hasta Esc; heredan team, prioridad y project ([Parent and sub-issues](https://linear.app/docs/parent-and-sub-issues), [Faster sub-issue creation](https://linear.app/changelog/2022-10-13-faster-sub-issue-creation)).
- Dónde queda un issue nuevo: las docs no lo dicen. El orden Manual es el de los tableros por defecto y es compartido; los demás órdenes son por propiedad ([Display options](https://linear.app/docs/display-options)).
- Vista rápida (Espacio): muestra descripción, estado, prioridad, asignado, labels y fechas; las docs no hablan de editar título ni descripción ahí ([Peek](https://linear.app/docs/peek)). Título y descripción se editan en línea en la página del issue ([Inline editing](https://linear.app/changelog/2022-06-09-inline-editing)).
- Renombrar desde la lista: R (listas de atajos de terceros; la oficial está en la app con `?`).

Qué cambió en Track:

- **Fila "+ Agregar sub-issue"** al final de los sub-issues (PR #897): composer en el lugar, Enter para el siguiente, Esc vuelve a la fila.
- **Issue nuevo** (PR #898): en orden Manual los issues sin orden manual van por fecha de alta, así que el nuevo queda abajo de su grupo; las listas de un team abren en Manual como el resto; el issue creado se trae a la vista y se marca (si se está escribiendo en la fila de alta y el orden lo saca de la pantalla, avisa sin mover la lista).
- **Vista rápida que edita todo** (PR #901): título (clic o R), descripción con el mismo editor y guardado, sub-issues (agregar seguidos y marcar hechos), comentarios con el mismo hilo. Más que Linear.
- **Renombrar en la fila con R o ⌘K** (PR #907), también en tarjetas del tablero, y en esta tanda en la página del issue (R va al título) y en las filas de sub-issues: R hace lo mismo en todos lados.
- Fila nueva de paridad `peek-edit` (tiene).

## Revisión 2026-11-23

Se volvió a mirar Linear en línea (docs y changelog de 2025 y 2026) contra `main`. La tabla de paridad (`content/feature-parity/track.ts`) estaba generosa y le faltaban funciones nuevas de Linear. Cambios:

- **Hecho en esta tanda:** Priority inbox (pestañas Priority y Other con sin leer, avatar con la acción, línea gris con el por qué, J/K, U, H, Backspace y Enter), time in status (registro de cada cambio de estado, en el issue con el total por estado, como propiedad, orden, filtro "más de N días" y medida de Insights) y las propiedades de Display que faltaban (Updated, Estimate, Links, Milestone).
- **Bajaron a parcial:** Inbox (sin vista previa al costado ni desuscribirse desde la fila), Slack (sin Asks; los DMs personales llegaron el 2026-11-29) e Insights (tiempos en barras de mediana, sin scatter ni triage time).
- **Filas nuevas que faltan:** comentarios sobre el texto de la descripción, hilos de comentarios en projects e iniciativas, estado Duplicado que pasa el contexto al original, reordenar grupos arrastrando, Releases, formularios de pedidos a triage, Pulse, y revisión de código (Diffs, fuera de alcance). Mermaid y callouts queda parcial: hay callouts, no Mermaid. (T7, 2026-11-29: Mermaid hecho, ver abajo.)
- **Regla de Priority** (también en `lib/notification-inbox-filter.ts`): te asignaron algo o te mencionaron; algo espera tu acción (triage del que sos responsable, SLA en riesgo o vencido, aprobación, recordatorio tuyo); o cambió el estado o la prioridad de un issue que seguís. El resto va a Other.
- **T4 y T5 (2026-11-23, más tarde):** estado Duplicado que pasa suscriptos, pedidos y un resumen al original (tiene), reordenar grupos y columnas arrastrando o con el teclado (tiene) y Releases por team con avance, notas generadas, propiedad, filtro y agrupado (parcial: sin pipelines de release ni avisos de deploy desde el CI).
- Paridad calculada: **86 %** después de T4 y T5 (84 % al empezar la revisión, antes 95 %), con 75 filas contadas.

### Tanda T3 (2026-11-23)

- **Inbox vuelve a tener:** abrir un aviso muestra el issue al lado de la lista (la lista queda, J/K mueven el panel, Esc y la cruz lo cierran) y a página completa en el teléfono; dejar de seguir el issue desde la fila (ícono o menú "…") o desde el issue abierto, sincronizados. Falta: los avisos de projects e iniciativas abren su página, no el panel.

Paridad calculada con la tanda T3 completa (Inbox, comentarios en línea e hilos en projects e iniciativas): **87 %**, con 75 filas contadas.

### Hilos en projects e iniciativas (tanda T3, 2026-11-23)

- **Hilos de comentarios en projects e iniciativas pasa a tiene:** sección Comentarios en el resumen del project y de la iniciativa, con el mismo componente que los issues (@menciones solo a quien puede verlo, respuestas, resolver, reacciones, editar y borrar lo propio). Avisa a lead, miembros y seguidores del project o al lead de la iniciativa. Los invitados de Track no lo ven.

### Comentarios en línea (tanda T3, 2026-11-23)

- **Comentarios sobre el texto de la descripción pasa a tiene:** elegir texto y "Comentar" en la barra de la selección abre un composer con la cita; el texto queda resaltado (API de resaltados de CSS, sin tocar el Markdown) hasta resolver el hilo, y un clic en el resaltado lleva al hilo. Si el texto citado se borra, el hilo queda con la cita y sin resaltado (Linear hace lo mismo).

> **Vocabulario (2026-10-25):** Track usa los nombres de Linear. Lo que las filas viejas de este documento llaman *proyecto* (clave como WEB, estados, cycles) ahora es un **team** (`/app/track/team/WEB`, lista en `/app/track/teams`), y los *planes* son **projects** (`/app/track/projects`). Las rutas viejas redirigen y la API v1 acepta `teamId` y `/api/v1/track/teams` sin dejar de responder a `projectId` y `/projects`.

Cómo se hizo:

- **Linear hoy:** pricing, docs y changelog públicos (fuentes al final). Jira y GitHub Projects solo donde suman algo que Linear no tiene (automatización con reglas, campos propios).
- **Track hoy:** lectura del código (`app/api/track/*`, `components/track/*`, `lib/track*.ts`, migraciones) y una pasada en el navegador con Playwright contra el servidor de producción compartido (`next start`, DEMO_MODE, build de `main`), en 1440×900 claro y oscuro y en 390×844. Datos creados con prefijo "Track bench" en el proyecto `TRACKBENCH`.
- **Velocidad:** la máquina tenía más de 15 builds en paralelo, así que no se reportan tiempos. Solo se anota si la interfaz responde de forma optimista o espera al servidor.

## Resumen

| Área | Nota (0-10) |
|---|---|
| Modelo de datos y edición de issues | 7 |
| Vistas, filtros y navegación | 7 |
| Colaboración y notificaciones | 6 |
| Planificación (cycles, milestones, roadmap, triage) | 5 |
| Automatización | 6 |
| Integraciones y API | 2 |
| Admin y permisos | 3 |
| Analítica y reportes | 2 |
| Mobile y offline | 3 |
| IA | 1 |
| Importar y exportar | 0 |
| Rendimiento y confiabilidad | 5 |
| Pulido de UX y teclado | 6 |

**Paridad general: 44 %** (promedio ponderado; pesan doble núcleo de issues, vistas, colaboración, planificación, integraciones, import y teclado, que es lo que un equipo chico usa todos los días).

Para el trabajo diario de un equipo de 3 a 10 personas (crear, priorizar, mover y cerrar issues dentro de un cycle) Track está cerca: el loop principal se hace con la misma cantidad de clics que en Linear y el `C` + `!high @tomorrow` es igual de rápido. Lo que falta está alrededor del loop: entrar (no hay importador), ver cambios de otros sin recargar, conectar Slack y la API, y mirar números de cycles y proyectos.

## Capacidades por área

Leyenda: **tiene** / **parcial** / **falta** / **mejor** (mejor que el incumbente).

### Modelo de datos y edición

| Capacidad (Linear) | Track | Nota |
|---|---|---|
| Issues con estado, prioridad, asignado, labels, estimación, fechas | tiene | Prioridad sin "No priority" (urgent/high/medium/low). Fecha de inicio solo se edita arrastrando en Gantt, no está en el panel de propiedades |
| Sub-issues, relaciones blocks / related / duplicate | tiene | |
| Descripción y comentarios en Markdown | tiene | (2026-10-25) Editor visual como el de Linear: atajos de markdown al tipear, `/` para bloques, `@` personas e issues, `#` issues con su estado, tareas que se tildan con clic o ⌘↵, imágenes pegadas y barra de formato al seleccionar. La descripción se guarda sola. Se guarda markdown. Sin callouts ni bloques colapsables (`>>>`). (T7, 2026-11-29) Bloques ```mermaid dibujados como diagrama en descripciones (debajo del código al editar), comentarios y updates: Mermaid con securityLevel strict, SVG saneado y mostrado como imagen (no corre scripts ni pide recursos) |
| Adjuntos | tiene | Hasta 10 MB |
| Templates de issue | tiene | Por proyecto |
| Issues recurrentes | tiene | Diario, semanal, mensual, anual |
| Workflow de estados editable | tiene | Por proyecto, con categorías |
| Projects de Linear (entidad con lead, fecha objetivo, estado, health, updates) | tiene | **Projects** (Track › Projects): lead, miembros, varios teams, seis estados, fechas, descripción, milestones propios y progreso por issues o estimación. Propiedad Project en el issue y en la vista rápida con ⇧P (2026-10-25) |
| Mover un issue de team | tiene | (2026-10-25) ⌘⇧M o ⌘K › Move to team: estado equivalente, identificador nuevo y sub-issues incluidos; el ID viejo sigue resolviendo |
| Archivar y restaurar | tiene | (2026-10-25) ⌘K › Archive, aviso de archivado con Restaurar y auto-archivo por defecto a 6 meses en los teams nuevos |
| Initiatives / sub-initiatives | tiene | Responsable, estado, fecha, projects y sub-iniciativas con progreso sumado; la salud sale de sus projects (sin updates propios) (2026-10-25) |
| Campos propios (GitHub Projects: texto, número, select, iteración; Jira) | falta | |
| Borrar, duplicar o copiar link de un issue desde su página | falta | El menú "…" solo trae "Copy branch name". Borrar existe solo desde la barra de selección masiva de la lista |
| Customer requests (issue ↔ cliente con revenue) | tiene | (T3, 2026-10-25) Desde el issue, la ficha del CRM o `POST /api/v1/track/requests`; cita, importante, Track › Clientes y orden por clientes o ingresos de deals ganados. Chat y Groups sin botón propio (API o Flow) |

### Vistas, filtros y navegación

| Capacidad | Track | Nota |
|---|---|---|
| Lista, board, calendario, timeline | tiene | List, Board (drag entre columnas), Calendar, Gantt (drag de barras). Linear no tiene calendario: **mejor** en eso |
| Agrupar y ordenar | tiene | Agrupa por status, assignee, priority, cycle, label, project |
| Filtros | parcial | Status, prioridad, asignado, cycle, labels, vencimiento y búsqueda. Sin OR / negación, sin filtro por creador o fecha de creación |
| Vistas guardadas | parcial | Personales, una por defecto. Linear: vistas de equipo y de workspace, con dueño, favoritos y alertas a Slack |
| Vista de issues de todos los proyectos | tiene | Track › Issues y My tasks |
| Cmd+K encuentra issues | tiene | Busca por título e identificador (`TRACKBENCH-3`) desde cualquier app |
| Roadmap de proyectos / initiatives | tiene | Track › Roadmap: timeline por semanas, meses o trimestres, barras arrastrables, milestones, hoy, agrupar por iniciativa (2026-10-25) |
| Display properties (Updated, Estimate, Links, Milestone, Time in status) | tiene | (2026-11-23) Ícono y texto chico a la derecha de la fila y en la tarjeta, sin cápsulas |
| Time in status | tiene | (2026-11-23) En el issue (actual y total por estado), propiedad, orden, filtro "más de N días" e Insights. Lo registran triggers de SQLite (app, API, MCP, bulk, importadores); los issues anteriores se reconstruyen con su actividad |
| Reordenar grupos y columnas arrastrando | tiene | (T4, 2026-11-23) Asa en el encabezado del grupo y de la columna (mouse o dedo, eventos de puntero), flechas con el asa enfocada, y Mover arriba/abajo/al principio/al final y Restablecer orden en el menú del grupo. Se recuerda por vista y persona, viaja con las vistas guardadas (las compartidas lo comparten) y ⌘Z lo deshace. Los sub-grupos no se reordenan |

### Colaboración y notificaciones

| Capacidad | Track | Nota |
|---|---|---|
| Comentarios con @menciones, editar y borrar | tiene | |
| Suscribirse a un issue | tiene | |
| Inbox con Priority, filtros, snooze y recordatorios | tiene | (2026-11-23) Priority y Other con sin leer, avatar con la acción, línea con el por qué y teclado (J/K, Enter, U, H, Backspace). Abrir un aviso muestra el issue al lado de la lista (J/K mueven el panel, Esc lo cierra) y a página completa en el teléfono; dejar de seguir el issue desde la fila o desde el issue abierto. (2026-11-28) Los avisos de projects e iniciativas también se abren en el panel, con link a su página; entre 1024 y 1599 px el issue del panel muestra las propiedades debajo del título |
| Mails inmediatos o digest diario | tiene | |
| Actualización en tiempo real | falta | Probado: con la lista abierta, otro usuario renombra un issue y a los 15 s (y tras un evento de foco) la lista sigue mostrando el título viejo |
| Reacciones, hilos en comentarios | falta | |
| Project updates con health y recordatorios | tiene | Salud, texto, comentarios, historial, recordatorio al lead por cron y aviso a seguidores en el Inbox. Sin Slack (2026-10-25) |
| Notificaciones a Slack / Teams | parcial | Slack: avisos por proyecto a canales (creado, cambio de estado, completado, comentario) y, desde 2026-11-29, los avisos personales por DM de la app (cuenta encontrada por email en el Slack del workspace, casillas por tipo: asignados, menciones, comentarios, cambios de estado, recordatorios y SLA; cada aviso sale solo por el Slack del workspace al que pertenece). Teams solo con Flow |
| Comentarios sobre el texto de la descripción | falta | (2026-11-23) |
| Hilos de comentarios en projects e iniciativas | falta | (2026-11-23) Solo en sus updates |
| Pulse (feed y resumen diario de updates) | parcial | (2026-11-23) Track › Updates: feed de updates de proyectos e iniciativas, Para mí (lead, miembro o seguidor; iniciativas que lidera o con sus proyectos) y Todos, paginado. Los updates avisan a seguidores en el Inbox, pero el resumen diario por email solo lleva avisos de issues (source_type track_issue). (T7, 2026-11-29) Resumen de updates por email (lib/track-updates-email.ts): diario o los lunes, entre las 8 y las 11 de la zona de la persona, con los updates nuevos de lo que sigue (lo de Para mí, sin los propios); se prende en Ajustes › Avisos, baja de un clic firmada (List-Unsubscribe) y acceso mirado al mandarlo (workspace activo, dos pasos, app, invitados). Falta el audio |

### Planificación

| Capacidad | Track | Nota |
|---|---|---|
| Cycles con cadencia automática y rollover | tiene | |
| Milestones con fecha y progreso | tiene | |
| Velocidad, burn-up, scope creep del cycle | tiene | Track › Cycles: burn-up, agregado y sacado, rollover, velocidad de 3 cycles y capacidad; los cycles vencidos se cierran solos (2026-10-25) |
| Triage (aceptar, rechazar, duplicado) | tiene | Entra lo creado por API, Chat, Flow, GitHub y Agents. (T3) Atajos 1/2/3/H como Linear, snooze y comentario al resolver |
| Reglas de triage, responsable de triage rotativo | tiene | (T3) Reglas en orden con condiciones (texto, origen, prioridad, label, cliente) y acciones (prioridad, asignado, labels, cycle, aceptar); rotación diaria o semanal que avisa o asigna. Sin mover de equipo ni PagerDuty |
| SLAs por prioridad | tiene | (T3) Por proyecto, urgente 24 h y alta 1 semana por defecto, contador en issue, listas y triage, avisos de en riesgo y vencido (cron con claim). Horas corridas |
| Estado Duplicado que pasa el contexto al original | tiene | (T4, 2026-11-23) Desde ⌘K, el menú del issue, M M o triage: estado Duplicate del team (tipo cancelado, se crea la primera vez), relación, suscriptos que ven el original y pedidos de clientes pasan a él, y el original recibe un resumen (título, extracto, comentarios, archivos y vínculos). (T6, 2026-11-28) Como Linear desde mayo de 2026, también pasan los vínculos de afuera: hilos de Slack sincronizados, tickets de Zendesk e Intercom, issues de Sentry, Figma y otros links (las respuestas de Slack entran como comentarios del original; al completarlo, los hilos y tickets reciben la nota y Sentry se resuelve). Si el original también es un duplicado, van al final de la cadena. Los que sincronizan (Slack, Zendesk, Intercom, Sentry) solo pasan entre teams que ve la misma gente. Aviso en el duplicado con link y Quitar; ⌘Z deshace todo, también los vínculos. Comentarios, archivos subidos, pull requests (se vinculan por el identificador) y el issue de GitHub sincronizado quedan en el duplicado; el texto de un team privado (o que un invitado no ve) no se copia. M B, M X y M R suman relaciones |
| Formularios de pedidos a triage | parcial | (2026-11-23) Una plantilla de issue con campos (texto corto, largo, opciones, casilla; obligatorio, ayuda) es un formulario: página propia con link, índice en Track › Formularios de pedidos y desde el alta rápida. Crea el issue en triage con origen "form" (las reglas lo filtran), las respuestas en la descripción y las propiedades de la plantilla. (2026-11-29) Entrada por email (lib/track-email-intake.ts): direcciones `track+<token>@` por team en los ajustes › Triage, para cualquiera sin cuenta; asunto como título, mensaje sin citas como descripción con el remitente, adjuntos al issue; a triage o al estado por defecto; plantilla opcional por dirección (las propiedades viejas quedan sin poner); respuestas (In-Reply-To/References), reintentos, respuestas automáticas, rebotes y DMARC fallido no crean issues; topes por día; nunca se le contesta al remitente; prender, apagar y rotar. Falta: Asks de Slack, direcciones propias y contestarle al remitente desde Track |
| Releases (pipelines, versiones, notas) | parcial | (T5, 2026-11-23) Releases por team: nombre, versión, fecha objetivo y estado (planeado, en curso, publicado); issues desde la página del release, la propiedad Release del issue, ⌘K, la barra de selección (botón Release) y arrastrando a un grupo o columna agrupada por Release (T6, 2026-11-28; solo los del team del release, ⌘Z deshace; T7, 2026-11-29: los releases sin publicar son columnas aunque estén vacíos), y solos al mergear un PR vinculado (al release en curso del team); la lista de releases y el selector se actualizan en vivo (T6); avance, issues por estado y notas generadas con los títulos (novedades, mejoras, arreglos por label), editables. Release como propiedad, filtro y agrupado en listas y tableros; ⌘K los encuentra. Falta: pipelines de release y avisos de deploy desde el CI (Linear los usa para releases continuos) |

### Automatización

| Capacidad | Track | Nota |
|---|---|---|
| Disparadores sobre issues | tiene | Flow recibe `issue.created`, `issue.updated`, `issue.status_changed` y puede crear o actualizar issues. Comparable a Jira Automation y más abierto que Linear |
| Automatización por PR (GitHub) | tiene | Por defecto PR abierto → in progress, merge → done; por proyecto, status elegido para draft, abierto, review y merge |
| Auto-close y auto-archive de issues viejos | tiene | Ajustes › Automatizaciones, por proyecto, con archivo para restaurar (2026-10-25) |
| Agentes que trabajan issues (Linear Agent, Loops, coding sessions) | tiene | (T3) Delegar a un agente de Agents o externo; sesión con thought/action/elicitation/response en el issue; webhook firmado y `/api/v1/track/agent-sessions` |

### Integraciones y API

| Capacidad | Track | Nota |
|---|---|---|
| API pública y webhooks de issues | tiene | REST `/api/v1/track` (issues, comentarios, proyectos, cycles, status, labels, personas) con scopes `track:read`/`track:write`; webhooks `issue.*`, `comment.created`, `project.*` firmados, con reintentos (claim en el cron de cada minuto) y log de entregas. Linear usa GraphQL |
| GitHub | tiene | GitHub App (o webhook manual), palabras clave que cierran, que solo vinculan (ref, part of) y skip, checks y reviews en el issue, sync de GitHub Issues de GitHub a Track. Sin GitLab ni sync de Track a GitHub |
| Slack (crear issue desde un mensaje, hilos sincronizados, notificaciones por canal y DMs personales) | parcial | OAuth, `/track`, atajo de mensaje con modal, hilo sincronizado en los dos sentidos, avisos por canal, unfurl (nunca de privados) y DMs personales (2026-11-29, Ajustes de Track › Avisos). Sin Asks |
| Intercom, Zendesk, Sentry, Figma, MCP | parcial | Sentry (issue desde el webhook y se resuelve al completar), Figma (vista previa embebida), Zendesk e Intercom (vínculo, nota interna al cerrar, alta por API), MCP. Sin app dentro del sidebar de Zendesk o Intercom |

### Admin y permisos

| Capacidad | Track | Nota |
|---|---|---|
| Miembros del workspace | tiene | |
| Proyectos privados, invitados, roles por proyecto | parcial | Privados para sus miembros e invitados limitados a ciertos proyectos (también en API, ⌘K, avisos y unfurls). Sin rol de dueño por proyecto |
| SSO / SAML / SCIM, audit log, IP restrictions | parcial | Audit log de Track (actor, antes y después, origen, IP, filtros, CSV). Login solo con Google: sin SAML, SCIM ni restricción por IP |

### Analítica

| Capacidad | Track | Nota |
|---|---|---|
| Overview por proyecto | tiene | Cycle actual, vencidos, triage, abiertos |
| Insights (cycle time, lead time, time in status, burn-up, cortes y segmentos, CSV) | parcial | Track › Insights. Tiempos como barras de mediana (sin scatter) y sin triage time (2026-10-25). Time in status desde 2026-11-23 |
| Dashboards | tiene | Widgets de insights (gráfico, tabla, número), filtros del dashboard, personal o del workspace (2026-10-25) |

### Mobile y offline

| Capacidad | Track | Nota |
|---|---|---|
| Web a 390 px | tiene | Lista, issue y board sin scroll horizontal de página; el board scrollea por columnas |
| Apps nativas iOS / Android, push | falta | |
| Offline | falta | |

### IA

| Capacidad | Track | Nota |
|---|---|---|
| Sugerencias de triage (labels, asignado, duplicados) | tiene | (T3) Asignado, labels, prioridad y duplicados con su porqué; aceptar o descartar; modo sugerir, aplicar solo o apagado por proyecto |
| Resumen de hilos, issue desde texto libre | tiene | (T3) Resumen del issue y su discusión, borrador de update del proyecto, issue desde texto pegado |
| MCP para agentes externos | tiene | `/api/mcp/track` por Streamable HTTP con API key; URL de solo lectura |

### Importar y exportar

| Capacidad | Track | Nota |
|---|---|---|
| Importadores Jira, GitHub Issues, Asana, Shortcut, Linear | tiene | (2026-11-07) Linear por API trae el workspace entero: teams con su workflow, projects con milestones y updates, cycles, issues con sus IDs originales, hilos, links y PRs, relaciones, sub-issues, triage, archivados y archivos subidos (se copian). Personas por email con invitación a las que faltan. Reimportar actualiza lo que cambió (gana el último que editó) y no duplica. Falta: documentos, initiatives, vistas guardadas y SLAs de Linear. También Linear CSV, Jira (API o CSV), GitHub Issues, Asana, Shortcut |
| CSV de entrada o salida | falta | |

### Pulido de UX y teclado

| Capacidad | Track | Nota |
|---|---|---|
| `C` nuevo issue con contexto, "Create more", `!high @tomorrow` en el título | tiene | |
| `J`/`K`, `X`, `Enter`, `Esc`, `/` para buscar | tiene | |
| Atajos de propiedad (`S`, `P`, `A`, `L`), `G` + tecla para navegar, acciones en Cmd+K | falta | Probado: `P` con una fila activa no abre nada |
| Undo y redo | tiene | (2026-10-25) ⌘Z con aviso Deshacer para propiedades, lote, reordenar, mover de team y borrar; ⌘⇧Z rehace |
| Estados vacíos, carga y error | tiene | |
| Claro y oscuro | tiene | |

## Paridad de UX en los flujos principales

| Flujo | Linear | Track | Comentario |
|---|---|---|---|
| Crear un issue | `C`, título, `Cmd+Enter` | `C`, título, `Cmd+Enter` | Igual. El modal precarga proyecto y estado. Aparece en la lista sin recargar, pero al final aunque el orden sea "Newest" (ver bugs) |
| Cambiar estado o prioridad de un issue | Hover + `S` / `P` | Clic en la celda inline o en el panel | Un clic más y sin teclado |
| Mover varios issues | `X` + `Shift` + atajo | `X` + barra inferior con selects | Parecido |
| Encontrar un issue | Cmd+K | Cmd+K, por título o ID | Igual |
| Planear un cycle | Arrastrar al cycle, ver capacidad | Elegir cycle en el panel o en masa | Sin capacidad ni velocidad para decidir cuánto entra |
| Ver qué cambió hoy | Inbox, en vivo | Inbox, al recargar | |
| Arrancar con datos de otra herramienta | Importador guiado | A mano | Es el primer muro para cambiarse |

## Top 10 gaps por impacto (equipo chico que viene de Linear)

| # | Gap | Por qué se vuelven a Linear | Esfuerzo | En backlog |
|---|---|---|---|---|
| 1 | Importador de Linear, Jira, GitHub Issues y CSV, más export CSV | Sin traer el histórico nadie se muda | M | nuevo |
| 2 | Tiempo real en listas, board e issue | Dos personas en el mismo board ven estados distintos y se pisan | M | nuevo |
| 3 | API pública y webhooks de issues | CI, scripts y otras herramientas no pueden escribir en Track | M | ya existe |
| 4 | Atajos de propiedad y acciones en Cmd+K | Quien usa Linear trabaja con teclado; acá cada cambio es un clic | M | ya existe |
| 5 | Slack: crear issue desde un mensaje, notificar a un canal, unfurl | La mitad de los issues nacen en Slack | M | nuevo |
| 6 | Projects con lead, fecha objetivo, health y updates, y roadmap entre proyectos | Los leads reportan estado de proyectos desde ahí | L | nuevo |
| 7 | Insights de cycles: velocidad, burn-up, cycle y lead time | Sin números no se planifica el próximo cycle | M | nuevo |
| 8 | Vistas compartidas con el equipo y alertas de vista | Cada uno arma sus filtros de cero | S | ya existe |
| 9 | Proyectos privados e invitados | Equipos con contratistas o clientes no pueden usarlo | M | nuevo |
| 10 | IA en triage: labels, asignado y duplicados sugeridos | Linear lo da en Business y reduce el triage a un clic | M | nuevo |

Otros gaps nuevos con menos impacto (también en `research/benchmark-ideas-track.json`): customer requests enlazadas al CRM, SLAs por prioridad, auto-close y auto-archive.

## Bugs encontrados

1. **El issue recién creado aparece al final con orden "Newest".**
   Repro: abrir un proyecto con issues en vista List, orden "Newest". Apretar `C`, escribir un título, `Cmd+Enter`. El issue nuevo aparece como última fila. Al recargar pasa al primer lugar.
2. **El botón de la vista activa queda en blanco al pasar el mouse.**
   Repro: en un proyecto, clic en "Board" (o "Gantt") y dejar el mouse encima. El botón activo tiene texto blanco (`rgb(255,255,255)`) y con hover el fondo pasa a `rgb(245,245,245)`, así que la etiqueta desaparece (visto en modo claro).
3. **No se puede borrar un issue desde su página.**
   Repro: abrir cualquier issue, menú "…": solo ofrece "Copy branch name". Para borrar hay que volver a la lista, seleccionarlo con `X` y usar "Delete" en la barra masiva. Tampoco hay "Copy link". Rompe la lista común de CLAUDE.md (se abre, se renombra y se borra).
4. **La fecha de inicio no se puede editar en el panel del issue.**
   Repro: crear un issue con `startDate` (API o drag en Gantt). En la página del issue, el panel de propiedades muestra Due pero no Start; solo se cambia arrastrando la barra en Gantt.
5. **Estado por defecto distinto según por dónde se crea.**
   Repro: crear un issue con `C` (queda en Todo) y otro con `POST /api/track/projects/:id/issues` sin `statusId` (queda en Backlog). Menor, pero confunde cuando entran issues por Flow o API sin triage.

## Fuentes

- Linear, pricing y lista de funciones por plan: https://linear.app/pricing
- Linear, changelog 2026: https://linear.app/changelog
- Linear, docs (índice): https://linear.app/docs
- Linear, custom views: https://linear.app/docs/custom-views
- Linear, project e initiative updates: https://linear.app/docs/initiative-and-project-updates
- Linear, importadores: https://linear.app/docs/import-issues
- Linear, Insights: https://linear.app/docs/insights
- Linear, Slack: https://linear.app/docs/slack
- Linear, Inbox (Priority y Other): https://linear.app/docs/inbox
- Linear, Display options: https://linear.app/docs/display-options
- Linear, Releases: https://linear.app/docs/releases
- Linear, Pulse: https://linear.app/docs/pulse
- Linear, duplicados que pasan pedidos, hilos de Slack y adjuntos (2026-05-21): https://linear.app/changelog/2026-05-21-project-slack-channels
- Linear, customer requests: https://linear.app/docs/customer-requests
- GitHub Projects: https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects
- Jira Automation, triggers: https://support.atlassian.com/cloud-automation/docs/jira-automation-triggers/
