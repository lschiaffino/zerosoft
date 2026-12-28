# Apps nuevas

Estado de las apps nuevas que lanza el agente diario de "gauntlet loop" (foco: software nuevo, de a una app).
Orden decidido por el dueño: **Send** (DocSend) → **Time** (Harvest) → **Mail** (email marketing tipo Mailchimp) →
**Sites** (constructor de sitios).

No son apps nuevas sino funciones de apps que ya existen: tickets y SLA en Chat; suscripciones en Books; turnos en
People; stock y compras en Shop + Books.

Cada app tiene su tabla de paridad en `content/feature-parity/<app>.ts` y su benchmark en `docs/benchmark/<app>.md`.

## Send (DocSend): lanzada

- Estado: disponible para todos (sin `coming_soon` en `lib/products.ts`).
- Paridad: `content/feature-parity/send.ts` (revisada el 2026-11-15). Las filas que faltan las avanza el agente de
  paridad, no este.

## Time (Harvest): en vista previa interna

- Estado: `status: 'coming_soon'` en `lib/products.ts`. Solo el staff (ADMIN_EMAILS) la abre; el resto ve la lista
  de espera.
- Primer corte (2026-11-15): cronómetro y carga a mano (1:30, 1,5, 90m), vista del día con la semana arriba,
  proyectos con cliente, código, tarifa por hora y presupuesto en horas, tareas del workspace (cinco por defecto),
  archivar y borrar, reportes por proyecto, cliente, tarea o persona con monto facturable y CSV, ajustes de tareas,
  clientes y moneda, Cmd+K de proyectos y operaciones en el MCP.
- Segundo corte (2026-11-16): hoja semanal en grilla (vista Semana, `?view=week`): una fila por proyecto y tarea,
  celdas por día que se guardan con Enter o al salir, totales por fila, día y semana, agregar y quitar filas, copiar
  las filas de la última semana con horas (`GET /api/time/entries?rowsBefore=`). Una celda con varias entradas o un
  cronómetro abre el día. Las filas sin horas no se guardan: desaparecen al recargar.
- Tercer corte (2026-11-19): equipo y tareas por proyecto (tarjetas Equipo y Tareas en la página del proyecto, solo
  admins). Equipo: todas las personas con Time (por defecto, como antes) o solo las elegidas; un miembro ve y carga
  solo en sus proyectos, un admin ve todos pero carga solo donde está en el equipo (como Harvest). Tareas: todas las
  del workspace o solo las elegidas, cada una facturable o no en ese proyecto. La hoja, la grilla semanal y "copiar
  filas" ofrecen solo lo permitido; la API rechaza el resto (`not_assigned`, `task_not_in_project`). Quien sale del
  equipo puede seguir editando sus horas viejas sin moverlas. Migración `20261119_1950_time_assignments`.
- Cuarto corte (2026-11-20): aprobación de horas por semana. La persona envía la semana desde la hoja (barra
  arriba de la grilla y del día; hace falta tener horas y ningún cronómetro corriendo) y sus entradas quedan
  trabadas (`locked` en la API para crear, editar, mover o borrar); mientras está pendiente la puede retirar.
  Página Aprobaciones (`/app/time/approvals`): dueños y admins ven pendientes, aprobadas y devueltas, miran las
  entradas, aprueban (una o todas), devuelven con nota o reabren una aprobada; un miembro ve sus semanas con su
  estado. Avisos en la bandeja (`time_approval`). API `GET/POST /api/time/approvals`. Migración
  `20261120_1935_time_timesheets`.
- Permisos: cada persona carga, edita y borra solo sus entradas, y solo en proyectos donde está en el equipo. Dueños
  y admins manejan clientes, proyectos, equipos, tareas y moneda, y ven las horas de todos en los reportes. Un miembro
  ve solo las suyas y solo sus proyectos. Guests no entran.
- Código: `lib/time/`, `app/api/time/`, `lib/routes/time/`, `components/time/`, `app/[locale]/app/time/`,
  `styles/time.css`, `messages/<locale>/time.json`. Migración `20261115_1940_time`.
- Tests: `tests/unit/time.test.ts`, `tests/unit/time-approvals.test.ts`, `tests/e2e/time.spec.ts`,
  `tests/e2e/time-week.spec.ts`, `tests/e2e/time-assign.spec.ts`, `tests/e2e/time-approvals.spec.ts`, caso "Time projects" en `tests/e2e/app-smoke.spec.ts`.

### Próximos pasos (en este orden)

1. Hecho el 2026-11-19 (equipo y tareas por proyecto). Queda: asignar en lote desde la ficha de una persona y el
   rol de manager de proyecto (ve y aprueba las horas de sus proyectos), que conviene hacer junto con el paso 2.
2. Hecho el 2026-11-20 (aprobación por semana). Queda: que un admin vea y edite la hoja de otra persona (selector
   de persona en la hoja, con las mismas trabas), y el rol de manager de proyecto que aprueba solo sus proyectos.
3. Tarifas por persona y por tarea, presupuesto en dinero y aviso al pasar un porcentaje del presupuesto.
4. Recordatorios para cargar horas y aviso de cronómetro olvidado.
5. Facturar horas con Books (horas sin facturar → factura) y gastos.
6. Importar desde Harvest (CSV de entradas y de proyectos) y API pública (`/api/v1/time`).
7. Grilla semanal: guardar las filas sin horas y copiarlas solas a la semana nueva, como Harvest.
8. Con 3 hecho y el resto de 2 (editar horas de otra persona), sacar `coming_soon` y anunciarla.

## Crew (Orca): en vista previa interna

Primer corte el 2026-12-14: tareas de agentes de código (Claude Code o Codex) en paralelo, cada una en su VM de Vercel
Sandbox y su rama `crew/…`, con terminal en vivo, diff y "Abrir pull request". Repos de las cuentas de GitHub de Fleet.
Privadas por defecto; compartidas en solo lectura con quien tiene el repo. Benchmark y backlog priorizado:
`docs/benchmark/crew.md`; paridad: `content/feature-parity/crew.ts`.

Para correr agentes de verdad en producción falta `CREW_ANTHROPIC_API_KEY` (o `CREW_OPENAI_API_KEY`) en Vercel, y que el
token de GitHub en Fleet tenga escritura en Contents y Pull requests. Próximo: seguir hablándole al agente en la misma
tarea, notas en el diff y avisos al terminar.

## Relay (Twilio): en vista previa interna

- Estado: `status: 'coming_soon'` en `lib/products.ts`. Solo el staff (ADMIN_EMAILS) la abre; el resto ve la lista
  de espera. Pedida por el dueño el 2026-12-25: una alternativa a Twilio que empieza por WhatsApp.
- Qué es: la capa para desarrolladores sobre lo que ya tiene Lines (números en `groups_numbers`, API v1 en
  `/api/v1/groups/**`, webhooks de `lib/webhooks.ts`). No tiene tablas propias ni un segundo motor de mensajes.
- Primer corte (2026-12-25): inicio con los números y el ejemplo en curl, Node.js o Python; API keys (el panel de
  Ajustes › API adentro de Relay); playground que manda por el mismo camino que la API y muestra el pedido, la
  respuesta y el curl; webhooks con registro de entregas, evento de prueba y reintento; registro de mensajes de los
  últimos 7 días; `POST /api/v1/groups/messages` para mandar a un teléfono con un pedido; Cmd+K de keys y webhooks.
- Permisos: guests no entran; keys y webhooks, dueños y admins; un member ve y usa solo los números que ve en Lines.
- Base: ninguna escritura por pedido ni por tick. No hay registro de pedidos a la API (haría falta una tabla que
  escribe en cada llamada): el registro es de mensajes, leído de `groups_messages`.
- Benchmark y backlog priorizado: `docs/benchmark/relay.md`; paridad: `content/feature-parity/relay.ts`.

### Próximos pasos

1. Estado de entrega en el webhook (entregado, leído, falló): hoy solo se ve en el registro.
2. Archivos en el pedido por teléfono y un pedido para consultar un mensaje por id.
3. Webhook por número y plantillas aprobadas para números de la Cloud API de Meta.
4. Registro de pedidos a la API: se cortó de este corte porque necesita guardar cada llamada. Decidir dónde (logs de
   la plataforma o un almacenamiento que no sea Turso) antes de construirlo.
5. Registro de mensajes con búsqueda, más de 7 días y exportación.
6. SDKs (Node y Python), remitente de prueba y reportes de uso por key.
7. Releer la documentación de Twilio página por página y corregir la tabla de paridad (hoy una parte sale del índice).
8. Con 1 y 2 hechos y una pasada de uso real del equipo, sacar `coming_soon` y anunciarla.

## Mail (email marketing): sin empezar

## Sites (constructor de sitios): sin empezar
