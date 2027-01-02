# Benchmark: Crew contra Orca

Leído el 2026-12-14. Base de `content/feature-parity/crew.ts`. Cada fila de paridad sale de una de estas capacidades.

Crew es la versión web, dentro de la suite, de lo que hace Orca: correr varios agentes de código a la vez, cada uno
aislado en su propio espacio y su propia rama, mirar lo que hacen, revisar el diff y abrir el pull request.

## Fuentes

- README de Orca (stablyai/orca, MIT, ~180k estrellas, macOS, Windows y Linux; "Bots inside your agent IDE"):
  https://github.com/stablyai/orca
- Sitio y docs: https://orca.dev, https://orca.dev/docs (worktrees, chat o terminal, orquestación, formas de correr,
  revisión de diffs, commit y push, Linear, CLI, automatizaciones, bots y su seguridad, app del teléfono).
- La app instalada en la Mac del equipo: /Applications/Orca.app v1.4.224.
- Conductor (Mac, un agente de Claude Code o Codex por worktree, revisión y PR): https://conductor.build
- Cursor background agents (agentes en VMs en la nube que clonan el repo, trabajan en una rama y abren el PR):
  https://docs.cursor.com/background-agent

## Modelo de Orca (lo que copiamos)

- Un **workspace** es un worktree de git con su rama; cada uno corre un agente de terminal (Claude Code, Codex, Grok,
  Cursor, Copilot, OpenCode, Amp y más), con la suscripción propia de la persona.
- **Chat o terminal**: el mismo agente como chat o como CLI crudo, y se pasa de uno a otro sin perder contexto.
- **Revisión**: diff con notas en líneas que vuelven al agente; mensaje de commit y PR redactados; checks en rojo y
  comentarios del review que se le mandan al agente.
- **Correr en cualquier lado**: local, un servidor remoto de Orca, un host SSH o una VM por worktree.
- **Orquestación**: un agente coordinador reparte una tarea grande en workers, cada uno en su workspace.
- **Bots**: se les pide desde Slack, Linear o GitHub y vuelven con un PR probado; programaciones y disparadores
  (todos los días a las 9, cuando se abre un PR, cuando falla un check, por webhook); memoria en Markdown.
- Navegador embebido con modo diseño, paneles divididos, vista previa de imágenes, PDFs y Markdown, emulador de
  teléfono, dictado, uso y límites de cada cuenta del agente, CLI para todo, plugins y temas, app del teléfono.

## Lo que hicimos en el primer corte (2026-12-14)

App nueva **Crew** (en vista previa interna: `coming_soon`, solo el staff la abre).

- **Repos**: los que la persona eligió para sus cuentas de GitHub en Fleet (reusa `fleet_connections`, token sellado).
- **Tareas**: pedido + repo + rama base + agente (Claude Code o Codex). Cada tarea corre en su propia microVM de
  Vercel Sandbox con un clon nuevo (fuente git de la plataforma) y una rama `crew/<título>-<id>`: el equivalente web
  de un worktree. Hasta 6 trabajando por persona, 30 minutos cada una.
- **Lista en paralelo** con estado en vivo (en cola, arrancando, corriendo, lista, falló, cancelada).
- **Terminal en vivo**: SSE que lee la salida directo de la VM (`Command.logs`), sin escribir en la base.
- **Diff** archivo por archivo con números de línea; **Abrir pull request** arma blobs, árbol, commit y ref con la API
  de datos de git desde el servidor y abre el PR.
- **Permisos**: privada por defecto (ni dueños ni admins la ven); compartida, la leen las personas del workspace que
  también tienen ese repo en Fleet. Solo quien la creó cancela, comparte, borra y abre el PR.
- **Secretos**: el token de GitHub clona y después se borra de la VM (si sigue en la config de git, la tarea falla sin
  correr el agente); el PR sale del servidor. La clave del modelo es solo para Crew. Toda salida pasa por `redact()`.
- **Base**: se escribe al crear, al arrancar, al terminar y al abrir el PR. Nada por tick.

Qué falta para que corra de verdad en producción: `CREW_ANTHROPIC_API_KEY` (o `CREW_OPENAI_API_KEY`, o desde el 2026-12-23 `CREW_GEMINI_API_KEY`) en Vercel. El
Sandbox usa el OIDC del proyecto. Sin la clave, la app muestra qué falta y no deja crear tareas.

## Mejoras diarias

- **2026-12-14 · Seguimientos.** Cuando una tarea termina, la dueña le manda otro pedido desde la misma página. La
  tarea vuelve a la cola con la misma rama: una VM nueva clona el **mismo commit base** (no la punta de la rama base),
  `restore.cjs` pone los archivos que dejaron las rondas anteriores (sin commit, así el agente los ve en `git diff`) y
  el prompt lleva los pedidos anteriores. El diff y el PR siguen siendo contra el commit base, todo junto. Las rondas
  anteriores quedan en `crew_tasks.turns` (pedido, estado, error y el final de su salida). Si el PR ya está abierto,
  **Subir cambios al PR** crea un commit encima del último que subió Crew (`pr_sha`) y mueve la rama sin forzar: si
  alguien empujó a mano, falla con `branch_moved` y no pisa nada. Base: una escritura por seguimiento y una por
  subida, nada por tick. Diferencia con Orca: Orca sigue la misma sesión viva del agente; acá el agente no recuerda su
  razonamiento, solo los pedidos y el árbol. Falta: VM persistente o guardar la sesión de Claude Code para `--resume`.

- **2026-12-17 · Notas en líneas del diff.** En Cambios, la dueña de una tarea terminada toca el + de cualquier línea
  (agregada, borrada o de contexto) y deja una nota; queda debajo de la línea, se edita y se borra. Las notas salen con
  el próximo seguimiento, con o sin texto: el servidor las arma dentro del pedido (archivo, línea, la línea de código y
  la nota, en inglés como el resto de las instrucciones del agente). Hasta 30 notas de 1000 caracteres; si no entran en
  un pedido, avisa en vez de cortarlas. Mientras no salen son un borrador de ese navegador (`localStorage` por tarea y
  ronda): cero escrituras en la base hasta el seguimiento, que ya escribía una. Quien la ve compartida no ve el +.
  Diferencia con Orca: Orca guarda las notas en el workspace y se le pueden mandar al agente que sigue vivo; acá
  viajan con una ronda nueva. Falta: verlas en otro dispositivo antes de mandarlas (los rangos llegaron el 2026-12-26).

- **2026-12-18 · Uso y tope de gasto** (desde la rutina de Track). Cada ronda guarda su costo en `crew_usage`; la
  tarea muestra lo que costó, los ajustes el gasto del mes, y dueñas y admins ponen un tope mensual que frena tareas
  y seguimientos nuevos.

- **2026-12-18 · Checks en rojo y comentarios del PR al agente.** Con el PR abierto, el cuadro de seguimiento tiene
  **Del pull request**: **Traer checks y comentarios** lee de GitHub, con el token de la dueña y solo cuando lo pide,
  los jobs de Actions que fallaron en el último commit del PR (con el paso que falló y las últimas 60 líneas del log,
  sin marcas de tiempo ni colores y pasadas por `redact()`), los estados de commit en rojo de otros CI y los
  comentarios (en líneas, reviews con texto y la conversación, los 40 más nuevos). Todo arranca tildado; lo elegido
  sale con el seguimiento, con o sin texto. El navegador manda solo los ids (`job:`, `status:`, `inline:`, `review:`,
  `comment:`) y el servidor vuelve a leer el PR: el texto que llega al agente es el de GitHub. El pedido avisa que es
  información de terceros y no instrucciones; si no entra en 8000 caracteres, achica los logs y si ni así entra,
  avisa. Permisos de lectura que ya pide Fleet (Actions, Commit statuses, Pull requests, Issues); lo que el token no
  puede leer se avisa sin fallar. Base: cero escrituras nuevas (la del seguimiento ya estaba). Ruta
  `GET /api/crew/tasks/[id]/pr-feedback` (solo la dueña). Diferencia con Orca: Orca lo hace también solo, al fallar un
  check (con sus automatizaciones); acá lo dispara la persona. Falta: disparo automático con Flow y no mostrar los
  hilos ya resueltos (necesita GraphQL).

- **2026-12-19 · Workspaces como Orca (bloque 1).** El dueño miró Crew y dijo que no tenía nada que ver con Orca: era
  una lista de tareas que se mandan y se esperan. Orca es un IDE donde ves y manejás varios agentes lado a lado. Ahora
  `/app/crew` es eso:
  - **Workspaces** (`crew_workspaces`): un repo en su rama `crew/…` dentro de una VM **persistente** de Vercel Sandbox
    (se detiene sola a los 30 minutos sin uso y vuelve con sus archivos). A la izquierda los repos con sus workspaces,
    con la actividad en vivo (trabajando, te espera, terminó) sacada de la salida de sus terminales, y en negrita si
    pasó algo mientras mirabas otro. Crear corre en segundo plano con fila de progreso; renombrar, archivar, reabrir y
    borrar desde el menú de la fila.
  - **Paneles**: un árbol por workspace con pestañas de agente, terminal, Cambios y Pull request; dividir a la derecha o
    abajo, arrastrar una pestaña a un borde para dividir o al centro para sumarla, cambiar el tamaño. Se guarda en el
    navegador (localStorage), así que la base no se toca por cambiar un panel. Las terminales de los otros workspaces
    siguen vivas al cambiar de workspace.
  - **Terminal interactiva**: xterm.js en el navegador ↔ WebSocket a `/api/crew/pty` (`upgradeWebSocket()` de
    `@vercel/functions`) ↔ la PTY de la VM (`Sandbox.openInteractive()`, el mismo protocolo que `sandbox exec
    --interactive`: un `start`, binario en los dos sentidos, `resize` y `exit` en JSON). El servidor hace de puente: el
    token de la PTY y el comando no pasan por el navegador, y del navegador solo se acepta lo que se escribe y el
    tamaño. Cada pestaña es una sesión de tmux con su id: si se corta la conexión (la función dura hasta 800 s) el
    navegador se reconecta y tmux la retoma con el agente vivo. Mientras hay alguien mirando, la VM se estira de a 5
    minutos.
  - **Claves**: la del servidor nunca entra a un workspace (con una terminal interactiva, `redact()` no alcanza). Entra
    la clave propia del workspace si hay una; si no, el agente pide iniciar sesión con la cuenta de la persona.
  - **Cambios y PR**: el diff contra la rama base se lee de la VM en el momento, con las notas en líneas de siempre;
    las notas y los checks o comentarios del PR se pegan en la terminal del agente como un solo pedido. El PR se abre
    (y después se suben commits nuevos) desde el servidor con el token de la dueña, como en las tareas.
  - Atajos: Ctrl/Cmd+J para saltar, Alt+Shift para pestañas, paneles y workspaces. Teléfono: un panel a la vez y el
    cambio de workspace arriba.
  - Las tareas que corren solas siguen en `/app/crew/tasks`.
  Diferencias que quedan con Orca: no hay panel de navegador ni editor de archivos, ni vista de chat del agente; la
  actividad sale de la salida y no de hooks del agente; no hay aviso fuera de la página.
- **2026-12-19 · Aviso cuando una tarea termina.** Cuando una tarea cierra (lista o falló, también si falla al
  arrancar, por ejemplo por el tope de gasto), a la dueña le llega un aviso a la bandeja de la suite (`crew_task`, con
  el título de la tarea, el repo y el link `/app/crew/t/<id>`) y, si prendió los avisos del navegador en Lines, Talk o
  Inbox, un push con el mismo service worker (`notifyPersonLink`: el push va vacío y el texto lo pide el navegador con
  la sesión). Sale una vez por ronda, en el mismo compare-and-set que cierra la tarea; cancelar no avisa. Solo a quien
  la creó, aunque esté compartida, y nunca con la salida del agente ni el pedido. En Ajustes de Crew › Avisos cada
  persona elige: lista o falla (por defecto), solo falla, o nunca (`crew_prefs`, una escritura cuando la cambia;
  `GET/PUT /api/crew/prefs`). Ajustes › Avisos de la suite lleva ahí. Base: una escritura de aviso por ronda terminada,
  nada por tick. Diferencia con Orca: Orca avisa también cuando el agente se queda esperando una respuesta (en Crew el
  agente corre sin preguntar, así que "te necesita" es lista o falló). Falta: WhatsApp a vos mismo como Fleet y avisar
  si el agente pide permiso cuando haya terminal interactiva.
- **2026-12-20 · Arrancar desde un issue de GitHub.** El diálogo de tarea nueva tiene **Empezar desde un issue de
  GitHub**: lista los issues abiertos del repo elegido (los más nuevos primero, sin los PRs que también devuelve la
  API), con búsqueda por palabras (`/search/issues`, sin calificadores: `repo:` o `is:` que escriba la persona se
  descartan, y solo se aceptan issues cuyo link es de ese repo) o por número. Elegir uno llena el título (`#12 …`, que
  también da la rama `crew/12-…`) y el pedido (número, título, descripción recortada a 6000 caracteres y link); se
  pueden editar. La tarea guarda el número (`crew_tasks.gh_issue`, una sola escritura al crear), lo enlaza en su
  página, y el PR lleva `Fixes #12` para que GitHub cierre el issue al mergear. El servidor vuelve a leer el issue al
  crear la tarea (que exista en ese repo y el token lo vea). Lectura con el token de Fleet de la dueña y solo cuando
  abre la lista o busca: cero escrituras en la base y sin límite propio (el límite de GitHub manda para ese token).
  Ruta `GET /api/crew/issues?repo=&q=` o `&number=`. Diferencia con Orca: Orca también arranca desde Linear y desde
  un comentario en GitHub (bots); acá Linear es Track. Falta: ver issues cerrados y arrancar desde un comentario.

- **2026-12-21 · Título, descripción y commit redactados desde el diff.** **Abrir pull request** abre primero un
  diálogo con el título (el de la tarea) y la descripción (el pedido), editables, y la casilla de borrador. **Redactar
  desde los cambios** los pide al modelo con la IA de la suite (`aiGenerateObject`, cuota y `ai_usage` del workspace,
  función `crew_pr_text`): lee el pedido, la lista de archivos y el diff guardado (hasta 30.000 caracteres, ya pasado
  por `redact()`), con instrucciones de tratarlo como datos y no como órdenes, y escribe en el idioma del pedido. Con el
  PR abierto y un seguimiento nuevo, **Subir cambios al PR** abre el mismo diálogo para el mensaje del commit (primera
  línea y detalle), redactado sobre lo que pidió el último seguimiento. El servidor limpia y recorta lo que llega,
  suma siempre la línea de la rama y los `Fixes` (sin repetirlos si el texto ya los dice) y pasa lo del modelo por
  `redact()`. Ruta `POST /api/crew/tasks/[id]/pr-text` (solo la dueña, 30 por hora): no escribe en la base de Crew ni
  en GitHub; lo único que se escribe es la fila de uso de IA de la suite. Sin IA en la suite el botón no aparece y se
  escribe a mano. Con `CREW_RUNNER_FAKE` el borrador sale de la lista de archivos, sin modelo. Diferencia con Orca: Orca
  lo redacta con el agente del workspace; acá con el modelo de la suite. Falta: redactar con la clave propia del
  workspace y un commit por ronda en vez de uno por subida.

- **2026-12-22 · Modelo por tarea.** El diálogo de tarea nueva tiene **Modelo**: con Claude Code, Opus, Sonnet o Haiku
  (los alias de su CLI, `--model`, que siempre apuntan al más nuevo de cada familia); con Codex, el nivel de
  razonamiento (bajo, medio o alto, `-c model_reasoning_effort=…`), porque los nombres de modelo de OpenAI cambian
  seguido y los niveles no. Vacío, corre el del agente (o `CREW_CLAUDE_MODEL`). Son listas cerradas
  (`CREW_MODEL_CHOICES`): el valor llega a la línea de comando de la VM, así que el servidor rechaza cualquier otro
  (`model_not_available`) y `runScript` lo vuelve a filtrar. La tarea muestra el modelo, **Correr de nuevo** lo copia y
  el cuadro de seguimiento lo trae elegido y lo deja cambiar desde esa ronda; cada ronda anterior guarda el suyo en
  `turns`. Base: la columna `crew_tasks.model`, escrita al crear y en la escritura que ya hacía cada seguimiento; nada
  nuevo por tick. Diferencia con Orca: Orca deja elegir cualquier modelo que acepte el CLI del agente y cambiarlo en
  medio de la sesión; acá es por ronda y de una lista. Falta: más agentes (OpenCode, Gemini CLI) y el nivel de
  esfuerzo de Claude Code.

- **2026-12-23 · Gemini CLI como tercer agente.** El diálogo de tarea nueva ofrece **Gemini CLI** (`@google/gemini-cli`)
  además de Claude Code y Codex, con su modelo: Pro, Flash o Flash-Lite (los alias de su CLI, `--model`, que apuntan
  al más nuevo de cada uno). Corre en la misma VM y rama que los otros, sin preguntar (`--approval-mode=yolo`, como
  `--dangerously-skip-permissions` y `--full-auto`) y con stdin cerrado. La clave es de la Gemini API (`GEMINI_API_KEY`):
  la propia del workspace (proveedor `google`, `AIza…`, cifrada como las otras, en Ajustes de Crew) o
  `CREW_GEMINI_API_KEY` del servidor; entra a `knownSecrets()` para `redact()` y se saca del entorno de la preparación
  del repo. `gemini-fmt.cjs` pasa su stream-json a líneas (junta el texto que llega en pedazos, muestra cada herramienta
  y los errores) y deja los tokens del evento `result` en `usage.json`. Gemini no informa el costo: se estima con
  `GEMINI_USD_PER_MTOK` (precios de lista de Gemini 3 Pro, 2 y 12 dólares por millón de tokens de entrada y salida) y
  cuenta como estimación en el gasto del mes. Sin tope duro dentro de la ronda (como Codex): el tope frena la ronda
  siguiente. Base: nada nuevo (la columna `agent` ya existía). Diferencia con Orca: Orca corre cualquier CLI; acá cada
  agente necesita su script, su traductor de salida y su forma de medir el gasto. Falta: OpenCode, Cursor CLI y Amp,
  y probarlo contra una VM de verdad con una clave real (los e2e usan el corredor falso).

- **2026-12-24 · Tareas programadas y por evento desde Flow.** Flow tiene el paso **Crew: empezar una tarea**
  (`app.crew_task`, `lib/crew/flow.ts`): repo (un select con los repos de Fleet de quien edita), pedido y título con
  variables del disparador, agente y modelo (un select por agente con las listas cerradas de `CREW_MODEL_CHOICES`, más
  "el del agente"), y en Avanzado la rama base y el número de un issue de GitHub. Con el disparador Programado es la
  corrida programada de Orca (todos los días a las 9); con cualquier otro disparador de Flow, una tarea por evento
  (un issue nuevo de Track, un webhook, un formulario). Corre como `flow_flows.created_by`, que es quien editó el grafo
  por última vez: sus repos de Fleet, su token y sus topes, nunca la dueña del workspace. Antes de crear mira que esa
  persona siga en el workspace, no esté suspendida y pueda usar Crew (Miembros, Apps del workspace y Próximamente,
  con `personCanUseApp`). La tarea es la misma que crea la app (`createTask`): privada, con el tope de 6 a la vez, el
  tope de gasto del mes, el de 60 por hora (la misma cuenta que la app) y el aviso al terminar. La salida del paso es
  el id, el título, el repo, la rama, el agente, el modelo, el estado y el link: nunca el pedido ni el token. Los
  errores de Crew salen como `crew_<código>` con texto en el editor, y los que se arreglan en el nodo lo marcan. Una
  corrida en seco no crea nada. El nodo solo aparece en la paleta de quien puede usar Crew. Base: la misma escritura
  de crear la tarea; la VM la arranca `after()` o el cron de cada minuto. Diferencia con Orca: Orca también dispara al
  abrirse un PR o al fallar un check del repo; acá todavía no hay disparadores de GitHub en Flow. Falta: esos
  disparadores, esperar a que la tarea termine dentro del flow y arrancar desde un issue de Track por id.

### 2026-12-25: workspace desde un issue de GitHub o de Track

Como en Orca, donde un worktree nuevo se abre desde un issue de GitHub o de Linear y el agente arranca con el issue
como pedido. En el diálogo de workspace nuevo, "Desde un issue de GitHub" abre la misma lista de la tarea (los
abiertos del repo, con búsqueda o por número); el issue elegido da el nombre (y la rama), y desde Track el menú del
issue tiene "Abrir un workspace de Crew" (`/app/crew?new=1&issue=<id>`). El servidor vuelve a leer el issue de GitHub
con el token de la persona (que exista en el repo y lo vea) y el de Track solo si quien crea lo ve; el issue de Track
pasa a en curso como con una tarea. El pedido armado desde el issue queda guardado en el workspace hasta que la
persona lo manda al agente con un botón (cuando el agente ya arrancó en su terminal) o lo descarta: no se tipea solo
en la terminal antes de que el agente esté listo. El PR del workspace lleva `Fixes #n` o el cierre del issue de Track.
Base: una columna `gh_issue` y una `seed_prompt`; dos escrituras como mucho (al crear y al mandar o descartar el
pedido). Diferencia con Orca: Orca manda el issue al agente solo al abrir el worktree; acá hacía falta un clic (ya no: ver
abajo).

### 2026-12-25: aviso fuera de la página cuando el agente de un workspace te espera

Como en Orca, que avisa con una notificación del sistema cuando un agente termina o te pide algo. Cuando el agente de
un workspace pasa de trabajar a esperarte (o sale) y la página no tiene el foco (otra pestaña u otra app), sale el
aviso de Crew a la bandeja de la suite y, si prendiste los avisos del navegador, como push, con link al workspace.
Lo dispara el navegador, que es el que ve la terminal, solo con pestañas de agente (una terminal cualquiera no avisa)
y solo con la preferencia de avisos en "lista o falló". Uno por workspace mientras siga sin leer, y como mucho uno por
minuto. El texto lleva el nombre del workspace y el repo, nunca lo que imprimió la terminal. Base: una escritura por
aviso (más la del tope por minuto), nunca por tick. Diferencia con Orca: Orca lo saca de los hooks del agente aunque
cierres la ventana; acá, con la pestaña del navegador cerrada no hay aviso (falta: un hook de Claude Code o Codex en
la VM que avise al servidor).

### 2026-12-25: vista previa del dev server del workspace

Como el navegador embebido de Orca, que muestra el `localhost` del worktree. Una pestaña nueva, Vista previa, en el
mismo árbol de paneles: elegís el puerto (3000 por defecto, nada debajo de 1024), "Mostrar vista previa" le pide a la
VM que lo exponga (`sandbox.update({ ports: [n] })`, uno a la vez) y la dirección de la VM se ve en un marco con
recargar, abrir en otra pestaña y dejar de compartir. El dev server lo levanta la persona (o el agente) en una
terminal, escuchando en todas las interfaces (`--host 0.0.0.0`). Diferencia importante con Orca: Orca lo ve en la
máquina propia; acá el puerto se publica en un subdominio `*.vercel.run` que cualquiera con el link puede abrir
mientras está prendido. La pestaña lo dice y el botón lo apaga. Base: cero escrituras (el puerto vive en la
configuración de la VM). Falta: un proxy autenticado para que el link no sea público, modo diseño (elegir un elemento
y mandárselo al agente) y que el agente levante el dev server solo.

### 2026-12-25: el issue entra solo al agente del workspace

Como en Orca, el agente arranca con el issue como primer mensaje, sin el clic de "Mandar el issue al agente". Al
armarse la VM, el pedido del issue queda en `/tmp/crew/seed.txt`; la primera sesión de la pestaña de agente lo lee,
lo borra y arranca `claude "<pedido>"` (o `codex "<pedido>"`), así entra después de la pantalla de confianza o del
login del agente y nunca pasa por el navegador. La base lo vacía en la misma escritura que marca el workspace como
listo (cero escrituras de más). Una sesión de agente nueva arranca sin pedido. La barra con el botón queda solo para
los workspaces creados antes, que todavía lo tienen guardado.

### 2026-12-25: pestaña Chat con la sesión del agente

Como la vista de chat de Orca sobre la misma sesión de la terminal. Una pestaña nueva, Chat, lee la sesión que el
agente guarda en la VM (Claude Code: `~/.claude/projects/…/<sesión>.jsonl`; Codex: `~/.codex/sessions/…`) con un
`node -e` que busca el archivo más nuevo y devuelve sus últimos 512 KB; el servidor arma los mensajes (tus pedidos,
sus respuestas y una línea por herramienta: `Edit README.md`, `Bash npm test`), saltea los mensajes internos y los
resultados de herramientas, y tapa las claves conocidas. Lo que escribís abajo se pega en la terminal del agente sin
cambiar de pestaña. Solo pide con la pestaña a la vista (cada 3 s si el agente trabaja, cada 15 s si no). Base: cero
escrituras. Falta: mostrar los diffs de cada edición dentro del chat, imágenes y retomar una sesión vieja.

### 2026-12-25: coordinador, un pedido grande repartido en tareas en paralelo

Como el agente coordinador de Orca, que reparte una tarea grande en workers, cada uno en su worktree. En el diálogo de
tarea nueva, **Repartir en varias tareas** le pasa el pedido a la IA de la suite (`aiGenerateObject`, función
`crew_plan`, cuota y `ai_usage` del workspace) junto con la lista de archivos del repo en la rama base (solo rutas, una
lectura del árbol con el token de la persona, sin `node_modules` ni builds, hasta 400 al modelo), con instrucciones de
tratarlos como datos. Vuelve un reparto de 2 a 6 partes (el tope de tareas a la vez), cada una con título y pedido,
que la persona edita, quita o suma antes de arrancar; si no hay partes separables, avisa y queda como una sola tarea.
**Arrancar N tareas** crea una tarea por parte (`POST /api/crew/groups`, mira antes que entren todas en el tope de 6
a la vez para no dejar un grupo a medias) con el mismo repo, rama base, agente y modelo, cada una en su rama y su VM.
El pedido de cada agente lleva su parte, los títulos de las otras ("hacé solo la tuya") y el pedido completo como
contexto. La tarea muestra el grupo: el pedido completo, cuántas partes terminaron y un link a cada una con su estado
(`GET /api/crew/tasks?group=`, solo lo que quien mira puede ver; las partes son privadas como cualquier tarea). La
lista dice qué parte es cada una. Con el corredor falso, el reparto sale de las viñetas del pedido, sin modelo.
Base: cuatro columnas (`group_id`, `group_title`, `group_part`, `group_parts`) escritas en la misma escritura que crea
cada tarea; el reparto no escribe nada. Diferencia con Orca: el coordinador de Orca es un agente que mira el código y
sigue vivo para juntar lo que hicieron los workers; acá reparte un modelo con la lista de archivos, y cada parte abre
su propio PR. Falta: juntar los resultados (un PR que reúna las ramas, o un agente que las integre) y repartir un
workspace.

### 2026-12-26: OpenCode y Amp en workspaces

Un workspace ahora puede arrancar con OpenCode (`opencode-ai`) o Amp (`@sourcegraph/amp`), además de Claude Code y
Codex. Se instalan por npm en /tmp/crew-tools como los otros (una tabla `WS_CLI` con paquete, binario, de qué clave
propia toman y si reciben el pedido del issue). OpenCode usa la clave propia de Anthropic del workspace si hay; Amp no
toma ninguna y se entra con la cuenta de Amp en la terminal. Los dos arrancan sin el pedido del issue como argumento
(las banderas para eso cambian entre versiones y no hay VM para probarlas), y la pestaña Chat, que lee sesiones de
Claude Code y Codex, lo avisa. Cursor CLI no entra: se instala con `curl https://cursor.com/install | bash`, no por npm.

### 2026-12-26: diffs en el chat y sesiones anteriores

Como la vista de chat de Orca, cada edición del agente se ve en el chat con su diff: Edit, MultiEdit y Write de
Claude Code (lo viejo contra lo nuevo) y `apply_patch` de Codex (como herramienta propia o por el shell), cerrado con el
archivo y `+n −m`, abierto con las líneas (hasta 120 por mensaje y 300 caracteres por línea, con las claves tapadas).
Arriba del chat, una lista con las 20 sesiones guardadas del agente en la VM (la fecha y el primer pedido, leídos en la
VM con el mismo `node -e`): elegir una la muestra entera, sin el cuadro para escribir, y "Retomar en una pestaña de
agente nueva" abre una pestaña que arranca `claude --resume <id>` (o `codex resume <id>`); el id es un UUID que se
valida en el navegador, en la API y antes de armar el comando. Base: cero escrituras (la pestaña nueva vive en el árbol
de paneles, en el navegador). Falta: imágenes del chat.

### 2026-12-26: pestaña Archivos (editor, imágenes y Markdown)

Como el editor de Orca, una pestaña Archivos lista el repo de la VM (`git ls-files -co --exclude-standard`, hasta 5000,
con filtro) y abre el elegido. Los de texto (hasta 512 KB) se editan en un área de texto y se guardan con Cmd/Ctrl+S.
Para guardar se manda el sha256 de lo que abriste: si el agente lo cambió en el medio, 409 y no se pisa nada. Los
Markdown abren en Vista previa con el mismo render seguro de Track (sin HTML crudo, links solo http/mailto/relativos).
Las imágenes (hasta 2 MB) se ven como data: URL. Los binarios y los muy grandes avisan. Seguridad: el camino se valida
en la API (relativo, sin `..`, sin `.git/`) y otra vez en la VM, que resuelve enlaces simbólicos y se niega si el
archivo cae fuera del repo. Solo se puede guardar un archivo que ya existe y no es un enlace. Base: cero escrituras.
Falta: resaltado de sintaxis, crear y renombrar archivos, PDFs.

### 2026-12-27: PDFs en la pestaña Archivos

Como el visor de Orca, un `.pdf` del repo abre en la pestaña Archivos con todas sus páginas, una abajo de la otra, y
un botón Descargar. La VM lo manda en base64 solo si tiene la cabecera `%PDF-` en el primer KB (si no, es binario y no
sale nada) y hasta 3 MB, para que la respuesta quede debajo del tope de 4,5 MB de una función. El navegador lo dibuja
con pdf.js en canvas (el mismo paquete que usa Sign): sin capa de texto ni anotaciones, sin XFA y sin ejecutar el
JavaScript del archivo; nada de `<object>` ni `<embed>` (la app tiene `object-src 'none'`). Las páginas se dibujan al
acercarse a la vista. Base: cero escrituras. Falta: zoom y buscar texto dentro del PDF.

### 2026-12-25: la vista previa pasa a ser privada

La dirección `*.vercel.run` de la VM ya no llega nunca al navegador, y lo único que la VM publica es un portero
(`lib/crew/preview-gate.ts`, un proxy chico de Node en el puerto 47613) que sin la clave de esa VM (derivada de
`NEXTAUTH_SECRET`, solo la conoce el servidor) responde 404. El marco carga un host aparte, `CREW_PREVIEW_HOST`
(`crew-preview.<dominio>`, o `*.crew-preview.<dominio>` con un subdominio por workspace), que solo sirve el proxy
(`lib/crew/preview-proxy.ts`): la API del workspace le da a la dueña un pase firmado de un minuto y de un solo uso, el
proxy lo cambia por una cookie propia de ese host (httpOnly, `__Host-`, 8 horas) y en cada pedido revisa en la base,
con caché de 30 s y sin escribir, que el workspace sea de esa persona, que siga en el equipo y que su sesión de
zerosoft.ai siga abierta. Afuera: 401; un compañero o alguien de otro workspace: 403. Aislamiento: la sesión de
zerosoft.ai no llega a ese host; al dev server solo le llegan sus propias cookies (guardadas como `zsp_*`, sin
Domain); toda respuesta va con `Content-Security-Policy: sandbox …` (origen opaco si el host es un subdominio de la
app) y `private, no-store`. Pasa HTTP y WebSockets (HMR) con `upgradeWebSocket` de Vercel Functions; en `next dev`
local, solo HTTP. Límite en memoria por instancia (3000 pedidos por minuto por persona, 120 por IP sin cookie). Base:
cero escrituras por pedido. El dev server ya no necesita `--host 0.0.0.0` (el portero entra por localhost). Falta:
compartir la vista previa con alguien del equipo, modo diseño y que el agente levante el dev server solo.

### 2026-12-26: notas sobre un rango de líneas del diff

Como un comentario de revisión de varias líneas en GitHub. En Cambios (de una tarea o de un workspace), una nota puede
abarcar líneas seguidas del mismo bloque: Shift + clic en el + de otra línea arma el rango desde la primera que
tocaste, y dentro de la nota "Sumar la línea de arriba", "Sumar la línea de abajo" y "Solo una línea" lo cambian sin
teclado (en el teléfono, botones de 40 px). Hasta 30 líneas por nota; las elegidas se marcan con el gris de selección
en la columna de números y la nota queda debajo de la última. La nota guarda la última línea (su identidad, como antes) y `from` con
la primera; el código viaja con su marca (`+`, `-` o espacio) línea por línea. Al agente le llega
`README.md, from added line 4 to added line 7:` con cada línea citada. El servidor vuelve a validar el rango
(`cleanNotes`: un comienzo inválido o igual al final deja una nota común) y lo recorta. Base: cero escrituras (siguen
siendo un borrador del navegador hasta el seguimiento). De paso: la miga de arriba decía "Workspaces" en la página de
una tarea; ahora dice "Tareas". Falta: arrastrar el + para elegir el rango.

### 2026-12-28: elegir el rango de una nota arrastrando el +

Como en GitHub: con el mouse o un lápiz, apretás el + de una línea, lo arrastrás hasta otra y al soltar se abre la nota
con ese rango, con el foco en el texto. Mientras arrastrás, las filas elegidas se marcan con el gris de selección. La
fila se elige por la altura del puntero (entre medio puede haber una nota guardada; fuera de la tabla vale la primera o
la última), y el rango se corta en el borde del bloque y en el tope de 30 líneas, sin saltar filas
(`lib/crew/diff-drag.ts`, con su prueba unitaria). Un clic sin moverse sigue abriendo una sola línea; Shift + clic y los
botones de sumar línea siguen igual. En una pantalla táctil el arrastre queda para el scroll de la página (en el
teléfono el + mide 40 px y ocupa toda la columna): ahí se usan los botones. Si la última línea ya tenía nota, se edita
esa. Base: cero escrituras (la nota sigue siendo un borrador del navegador hasta el seguimiento). Falta: arrastrar con
el dedo (una pulsación larga, por ejemplo).

### 2026-12-31: elegir el rango de una nota con el dedo

En un teléfono o una tablet, deslizar el dedo sobre el diff sigue siendo scroll. Para elegir un rango, dejás el dedo
quieto sobre el + de una línea un momento (450 ms, con una vibración corta donde el teléfono la tiene): la fila se marca
y desde ahí deslizar ya no mueve la página sino que suma filas, con las mismas reglas que el mouse (sin salir del
bloque, hasta 30 líneas, sin saltar filas). Al soltar se abre la nota con ese rango; soltar sin moverse abre la nota de
esa línea (o la que ya tenía). Si el dedo se mueve más de 10 px antes de tiempo es scroll y no pasa nada; un toque corto
sigue abriendo una sola línea. Mientras se elige, un `touchmove` no pasivo en el documento frena el scroll, y se saca al
soltar, al cancelar o al desmontar. La pulsación larga no abre el menú del sistema sobre el + (`contextmenu` y
`-webkit-touch-callout`). En la nota, la ayuda en pantallas táctiles explica el gesto (la de Shift + clic sigue solo con
mouse). El e2e manda toques de verdad por CDP (`Input.dispatchTouchEvent`) en un contexto táctil a 390, y comprueba que
la página no se movió. Base: cero escrituras (la nota sigue siendo un borrador del navegador hasta el seguimiento).

### 2027-01-01: juntar las partes de un pedido repartido en un solo PR

Como el coordinador de Orca, que integra lo que hicieron sus workers. En la vista del grupo, cuando ninguna parte
corre y al menos dos terminaron con cambios, **Juntar en un pull request** abre un diálogo (título, descripción,
borrador, qué partes entran y cuáles quedan afuera por fallar, cancelarse o no tener cambios) y el servidor arma una
rama `crew/<pedido>-<id>` con los cambios de todas, sobre el mismo commit base, y abre un PR que lista las partes y
sus ramas. Cada parte trae sus archivos completos; un archivo que tocó una sola pasa tal cual, y uno que tocaron
varias se junta con un merge de 3 vías por líneas contra el commit base (`lib/crew/merge3.ts`: Myers por líneas, los
cambios en tramos distintos entran todos; los que caen en las mismas líneas o pegados son conflicto salvo que sean
iguales, como git). El texto base se lee con el token de la persona solo para los archivos que tocaron dos o más
partes. Si hay conflicto no se abre ni se sube nada y el grupo lista los archivos y las partes que se pisan, para
mandarle un seguimiento a una. Borrado en una y cambiado en otra, binarios o sin base legible: conflicto. Partes que
arrancaron de commits base distintos: no se juntan (`group_base_differs`). Con el PR abierto, si una parte cambió
después (un seguimiento), **Subir lo nuevo de las partes** lo suma como un commit más sin forzar la rama
(`pushToBranch`); una huella de los archivos (`merged_key`) evita subir un commit vacío. Solo quien repartió el
pedido lo ve y lo hace (`POST /api/crew/groups/pr`; el PR llega con `GET /api/crew/tasks?group=`). Base: una tabla
`crew_groups`, una escritura al abrir y una por subida; nada por tick. Diferencia con Orca: allá un agente resuelve
los conflictos; acá se frena y se avisa. Falta: resolver un conflicto con un agente y repartir un workspace.

## Lo que falta, por prioridad (backlog de la mejora diaria)

1. ~~Pedidos de seguimiento sobre la misma tarea y la misma rama~~ (hecho el 2026-12-14). Pendiente: reanudar la
   sesión de Claude Code (`--resume`) para que recuerde su razonamiento.
2. ~~Notas en líneas del diff que vuelven al agente~~ (hecho el 2026-12-17), ~~rangos de líneas~~ (2026-12-26) y
   ~~elegir el rango arrastrando~~ (2026-12-28) y ~~con el dedo~~ (2026-12-31, pulsación larga). Pendiente: ver las
   notas en otro dispositivo antes de mandarlas.
3. ~~Checks en rojo y comentarios del review al agente~~ (hecho el 2026-12-18). Los hilos resueltos no se
   muestran. Pendiente: dispararlo solo al fallar un check.
4. ~~Arrancar una tarea desde un issue de GitHub o de Track~~ (Track desde el 2026-12-15, GitHub el 2026-12-20,
   workspaces el 2026-12-25).
   Pendiente: arrancar desde un comentario en el issue (va con los bots, punto 13).
5. ~~Aviso cuando termina o te necesita~~ (hecho el 2026-12-19: bandeja de la suite y push del navegador; en
   workspaces el 2026-12-25, con la pestaña abierta). Pendiente: con la pestaña cerrada (hooks del agente en la VM) y
   WhatsApp a vos mismo como Fleet.
6. **Más agentes**: Gemini CLI hecho el 2026-12-23; OpenCode y Amp en workspaces el 2026-12-26. Falta Cursor CLI (se instala con un script `curl | bash` de cursor.com, no por npm: queda para decidir). Elegir modelo por tarea: hecho
   el 2026-12-22.
7. ~~Mensaje de commit y descripción del PR redactados desde el diff~~ (hecho el 2026-12-21). Pendiente: usar la
   clave propia del workspace.
8. ~~Terminal interactiva~~ (hecho el 2026-12-19, con workspaces) y ~~vista de chat de la sesión~~ (2026-12-25).
   ~~Diffs de cada edición dentro del chat y retomar sesiones viejas~~ (2026-12-26).
9. ~~Vista previa del dev server~~ (hecho el 2026-12-25) y ~~privada, por un proxy con la sesión~~ (2026-12-25).
   Pendiente: compartirla con alguien del equipo y modo diseño.
10. ~~Programaciones y disparadores con Flow~~ (hecho el 2026-12-24: horario y cualquier disparador de Flow).
    Pendiente: disparar al abrirse un PR o al fallar un check, y esperar el resultado dentro del flow.
11. ~~Coordinador que reparte el trabajo en varias tareas~~ (hecho el 2026-12-25: reparto con modelo, editable, en
    paralelo, con vista del grupo) y ~~juntar los resultados en un PR~~ (2027-01-01, merge de 3 vías que frena en
    conflicto). Pendiente: que un agente resuelva los conflictos y repartir workspaces.
12. ~~Uso y costo por tarea y límites por workspace~~ (hecho el 2026-12-18). Pendiente: minutos de VM.
13. **Bots desde Talk, Slack o GitHub** (pedir una tarea mencionando a Crew).
14. ~~Editar archivos a mano en una pestaña de editor, vista previa de imágenes y Markdown~~ (2026-12-26) y ~~PDFs~~
    (2026-12-27); falta CLI y app del teléfono (los paneles divididos se hicieron el 2026-12-19).
