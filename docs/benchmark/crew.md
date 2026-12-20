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

Qué falta para que corra de verdad en producción: `CREW_ANTHROPIC_API_KEY` (o `CREW_OPENAI_API_KEY`) en Vercel. El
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
  viajan con una ronda nueva. Falta: notas sobre un rango de líneas y verlas en otro dispositivo antes de mandarlas.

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

## Lo que falta, por prioridad (backlog de la mejora diaria)

1. ~~Pedidos de seguimiento sobre la misma tarea y la misma rama~~ (hecho el 2026-12-14). Pendiente: reanudar la
   sesión de Claude Code (`--resume`) para que recuerde su razonamiento.
2. ~~Notas en líneas del diff que vuelven al agente~~ (hecho el 2026-12-17). Pendiente: rangos de líneas.
3. ~~Checks en rojo y comentarios del review al agente~~ (hecho el 2026-12-18). Pendiente: dispararlo solo al
   fallar un check y esconder los hilos resueltos.
4. **Arrancar una tarea desde un issue** de GitHub (desde Track ya se puede: Empezar en Crew y delegar al agente).
5. **Aviso cuando termina o te necesita**: notificación de la suite y, como Fleet, WhatsApp a vos mismo.
6. **Más agentes** (OpenCode, Gemini CLI, Cursor CLI, Amp) y elegir modelo por tarea.
7. **Mensaje de commit y descripción del PR redactados desde el diff** con el modelo.
8. ~~Terminal interactiva~~ (hecho el 2026-12-19, con workspaces). Pendiente: vista de chat de la sesión del agente.
9. **Vista previa**: levantar el dev server en la VM y mostrar el puerto expuesto (el navegador embebido de Orca).
10. **Programaciones y disparadores** (con Flow: todos los días, al abrir un PR, al fallar un check).
11. **Coordinador**: una tarea que reparte el trabajo en varias y junta los resultados.
12. ~~Uso y costo por tarea y límites por workspace~~ (hecho el 2026-12-18). Pendiente: minutos de VM.
13. **Bots desde Talk, Slack o GitHub** (pedir una tarea mencionando a Crew).
14. Editar archivos a mano en una pestaña de editor, vista previa de imágenes y Markdown, CLI y app del teléfono (los paneles divididos se hicieron el 2026-12-19).
