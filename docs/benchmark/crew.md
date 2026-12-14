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

## Lo que falta, por prioridad (backlog de la mejora diaria)

1. **Seguir hablándole al agente** (pedidos de seguimiento sobre la misma tarea y la misma rama). Necesita VM
   persistente o snapshot por tarea y reanudar la sesión de Claude Code (`--resume`).
2. **Notas en líneas del diff que vuelven al agente** (el corazón de la revisión de Orca), con un pedido de
   seguimiento armado con las notas.
3. **Checks en rojo y comentarios del review al agente**: leer el PR (Fleet ya trae checks) y arrancar un seguimiento.
4. **Arrancar una tarea desde un issue** de GitHub o de Track (el Linear de la suite), con el issue en el pedido.
5. **Aviso cuando termina o te necesita**: notificación de la suite y, como Fleet, WhatsApp a vos mismo.
6. **Más agentes** (OpenCode, Gemini CLI, Cursor CLI, Amp) y elegir modelo por tarea.
7. **Mensaje de commit y descripción del PR redactados desde el diff** con el modelo.
8. **Terminal interactiva** (escribirle al agente o correr comandos en la VM mientras vive).
9. **Vista previa**: levantar el dev server en la VM y mostrar el puerto expuesto (el navegador embebido de Orca).
10. **Programaciones y disparadores** (con Flow: todos los días, al abrir un PR, al fallar un check).
11. **Coordinador**: una tarea que reparte el trabajo en varias y junta los resultados.
12. **Uso y costo por tarea** (tokens y minutos de VM) y límites por workspace.
13. **Bots desde Talk, Slack o GitHub** (pedir una tarea mencionando a Crew).
14. Editar archivos a mano en la VM, paneles divididos, vista previa de imágenes y Markdown, CLI y app del teléfono.
