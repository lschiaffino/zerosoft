# Permisos por rol

Qué puede hacer cada rol del workspace (owner, admin, member, guest) en la
plataforma y en cada app. Sale del código (rutas y helpers citados); si cambiás
una regla, actualizá esta tabla. Revisado: 2026-11-08.

## Cómo funciona

- **Una sola regla:** `can(actor, acción, contexto)` en `lib/roles.ts` (sin
  dependencias, la usa también la pantalla) y `lib/permissions.ts` para el
  servidor (suma `canUse` y `canGiveApps`). Las rutas de `/api/teams/*`,
  `isWorkspaceAdmin` y la matriz de Ajustes › Miembros y permisos salen de ahí;
  `tests/unit/permissions.test.ts` prueba cada rol contra las rutas.
- **Roles:** guest < member < admin < owner (`roleAtLeast`).
  `isWorkspaceAdmin` es admin u owner (`lib/session.ts`).
- **Apps por persona:** `team_members.apps` ('*' o una lista). `canUseApp`
  (`lib/workspace.ts`): el owner entra a todas, admin y member a las de su
  lista, el guest a ninguna.
- **Capacidades por app** (`lib/capabilities.ts`, diseño en
  `docs/permissions-model.md`): un admin le da a un member `<app>.invite`
  (invitar gente como member solo a esa app) o `<app>.people` (además, dar o
  quitar esa app a members desde Miembros, `PATCH /api/teams/members/<id>` con
  `toggleApp`). Valen solo mientras la persona usa la app (Miembros y Apps del
  workspace); quitarle la app borra sus capacidades de esa app. Un admin solo
  da capacidades de apps que tiene. Una invitación delegada se revalida al
  aceptarla.
- **Conjuntos de permisos** (`lib/permission-sets.ts`, `/api/teams/permission-sets`):
  un nombre y capacidades que owner y admins asignan a members (a equipos
  todavía no: a un equipo lo cambia cualquier admin, y un admin con menos apps
  daría por ahí permisos de apps que no tiene). Suman a las capacidades de la
  persona en `getMembership`. Un admin solo toca conjuntos con apps que tiene.
  Sacar a alguien le saca sus asignaciones. Dar una app por gestión delegada
  no prende capacidades de un conjunto (eso lo hace un admin).
- **Invitaciones al aceptarlas:** valen mientras quien las hizo pueda hacerlas hoy
  (`acceptInvite`, lib/teams.ts): sigue en el workspace, con dos pasos si se piden,
  con el rol y las apps. Las del owner valen siempre.
- **Corte central** (`lib/session.ts` `loadCurrentUser`): la API de una app que
  la persona no tiene responde como sin sesión (401); la página cae a su
  workspace propio con `blockedApp` y el layout la manda a `/app?blocked=<app>`,
  que explica el bloqueo y ofrece **Pedir acceso** (aviso al owner y a los
  admins, `app/api/teams/access-request`).
- **Guest:** nunca tiene sesión dentro del workspace ajeno: `resolveWorkspace`
  lo deja en su workspace propio. Ve solo lo que le comparten por recurso
  (páginas de Docs, link de invitado de Board, canales de Talk con invitados,
  lista de invitados de Track). El onboarding corto se lo dice al entrar.
- **Registro por recurso:** varias apps tienen además permisos por registro
  (páginas de Docs, proyectos privados de Track, inboxes restringidos de Chat,
  notas privadas, diseños privados). Eso manda por encima del rol, también
  para admins donde se indica.

## Workspace

| Acción | Owner | Admin | Member | Guest |
|---|---|---|---|---|
| Ver la ficha y el directorio de miembros | Sí | Sí | Sí | No |
| Editar nombre, logo, identificador, modo, dominios | Sí | Sí | No (solo lectura) | No |
| Invitar members y guests (también en lote, hasta 50) | Sí | Sí | Con `<app>.invite`: solo members, solo a esas apps, sin equipos | No |
| Dar o quitar una app a un member | Sí | Sí, apps que tiene | Con `<app>.people`: solo esa app, solo a members | No |
| Invitar admins / nombrar admins | Sí | No | No | No |
| Revocar o reenviar invitaciones | Sí | Sí | Las delegadas que hizo (reenviar, solo si todavía puede invitar a esas apps) | No |
| Cambiar rol, apps y subequipos de alguien | Sí (a cualquiera menos a sí) | Solo a members y guests | No | No |
| Sacar a alguien (con traspaso de sus issues de Track y registros del CRM) | Sí | Solo members y guests | No | No |
| Sumar de nuevo a alguien que se sacó (mismo rol, apps y equipos) | Sí | Solo members y guests, con apps que tiene | No | No |
| Ver "qué puede ver" una persona y el registro de cambios | Sí | Sí | No | No |
| Crear un link de invitación (sin email, un solo uso) | Sí (nunca de admin) | Sí (members y guests) | No | No |
| Salir del workspace | No (el owner no sale) | Sí, en Miembros | Sí, en Miembros | Sí, en Ajustes › Miembros de su cuenta (`/api/teams/guest-of`) |
| Subequipos (crear, editar, borrar) | Sí | Sí | Solo ver | No |
| Aprobar pedidos de ingreso por dominio | Sí | Sí | No | No |
| Recibir y responder "pide acceso" | Sí | Solo de members y guests, por apps que tiene | Con `<app>.people`: de otros members, solo por esa app | No |
| Recibir "pide sumarse" | Sí | Sí | No | No |
| Dar apps (invitar, editar acceso, aprobar, apps por dominio) | Todas | Solo las que tiene; puede quitar | No | No |
| Reenviar una invitación o ver su link | Todas | Solo las que podría haber hecho (nunca de admins ni con apps que no tiene); al reenviarla pasa a ser suya | No | No |
| Abrir una invitación a otro email | Todas | Solo las que hizo | No | No |
| API keys | Ve y revoca todas | Ve y revoca todas | Crea las suyas (scopes de sus apps), ve y revoca solo las suyas | No |
| Webhooks | Sí | Si tiene todas las apps | No | No |
| Importar | Sí | Sí | Solo archivos de Docs | No |
| Transferir la propiedad del workspace | Todavía no existe (Ajustes › Workspace lo dice) | No | No | No |
| Cerrar el workspace | Todavía no está en el producto: se pide por email y se responde a mano (Ajustes › Workspace) | No | No | No |

Rutas: `app/api/teams/*`, `lib/routes/teams/*`, `canManage` en
`lib/teams-http.ts`, `app/api/keys`, `app/api/webhooks`, `lib/import-http.ts`.

Al **sacar a alguien** (`lib/workspace-lifecycle.ts`): pierde el acceso en el
pedido siguiente; sus API keys se revocan; deja de ser host en Cal y sus
reservas futuras pasan a otro host; sus conversaciones de Chat y Lines vuelven
a la cola; sale de subequipos, canales de Talk, accesos de Track, teamspaces de
Docs y de lo compartido persona a persona. Lo que creó queda en el workspace. Sus links de Send pasan al owner: siguen sobre lo compartido y se frenan sobre lo privado.
Las notas privadas siguen siendo suyas: un admin las puede transferir desde la
consola de Notes solo si la persona ya no está.

## Apps

En todas las apps el guest no entra (ver arriba): la columna Guest solo lista
excepciones. "Admin" incluye al owner.

| App | Member | Solo admin | Por registro / notas |
|---|---|---|---|
| CRM | Crea, edita y borra contactos, empresas y deals dentro de su visibilidad; crea pipelines y campos | Ajustes, equipos de venta, reglas, cuotas, workflows, importar/exportar, acciones en lote, papelera, borrar pipelines, etapas y campos, permisos de campos | Visibilidad del member: todo, solo lo suyo o lo de su equipo (ajuste del workspace). Campos ocultos o de solo lectura por rol |
| Chat | Responde conversaciones, crea inboxes y cambia su configuración | Borrar y renombrar inboxes, equipos, ruteo, campañas, importar, exportar, auditoría, salientes | Inboxes restringidos: solo admins y la lista del inbox |
| Track | Crea y edita issues; crea proyectos y labels | Borrar issues y proyectos, ajustes del proyecto, estados, editar y borrar labels, hitos, ciclos, integraciones, auditoría, accesos | Proyectos privados: solo su lista (los admins los ven listados). Invitados de Track por email ven solo sus proyectos |
| Docs | Según el rol de miembro de la página (por defecto acceso total); manda a la papelera | Borrado definitivo, ajustes (exportar, publicar, invitados), auditoría, sitio y dominio | Teamspaces cerrados o privados: ni los admins entran sin sumarse. Guests: solo páginas compartidas |
| Cal | Ve sus reservas (host o co-host); crea y edita tipos de evento | Ve todas las reservas, borrar tipos de evento, routing, workflows, marca, pagos, SMS, Zoom, actividad, agendar por otros | Encuestas: quien la creó o un admin |
| Link | Crea y edita links | Borrar links, dominios, carpetas, bio, integraciones, exportar | Plantillas y comentarios: quien los creó o un admin |
| Agents | Ve los agentes (o nada, según el agente); edita si está en su lista | Crear agentes, borrar, secretos, aprobaciones, widgets, canales | Acceso por agente |
| Flow | Solo lectura | Crear, editar, borrar y correr flows; credenciales, variables, tablas | Re-correr una ejecución: solo quien la originó |
| Robots | Construye y corre robots si "members pueden construir" está prendido, sin logins guardados | Todo, incluido ese ajuste | |
| Board | Ve y edita los boards abiertos | Gestionar acceso de cualquier board | Boards restringidos: creador, admins e invitados. Link de invitado para editar sin cuenta |
| Notes | Sus notas | Consola: cortar links públicos, transferir notas de quien se fue | Las notas son privadas de quien las escribe, también para el owner |
| Talk | Canales públicos, sus privados y DMs; exporta sus canales | Ajustes, exportar canales públicos, invitados, comandos, campos de perfil | Nadie lee DMs ajenos. Invitados de Talk: solo sus canales |
| Lines | Chats según etiquetas si el acceso por etiqueta está prendido. Con `lines.admin` (admin de Lines): las líneas que ve (en las ajenas, sin QR, credenciales, webhook ni volver a vincular), campos, tickets y SLA (sin los emails extra ni el agente); queda en el registro | Accesos y visibilidad, compartir líneas ajenas, equipos, reglas, integraciones (mandan chats de todas las líneas afuera), webhooks, contactos internos, exportar, importar, quitar chats de Lines | Teléfonos enmascarados por rol (nunca para el owner) |
| People | Edita sus campos de autoservicio; managers aprueban licencias de su línea | Fichas, licencias, documentos, evaluaciones y reportes, sin sueldos | Sueldos y exportación de nómina: owner, HR admins marcados (los nombra solo el owner) y la persona. Un admin sin marca no los lee, no cambia el email de trabajo de una ficha sin cuenta o con sueldo, no cambia el período de pago ni borra una ficha con sueldo. La cuenta enlazada decide quién ve el sueldo: si no coincide con el email de la ficha, el owner o un HR admin la confirman antes de cargarlo. Desempeño: también su línea |
| Books | Lector por defecto; un admin lo hace ventas o contador | Roles, pagos, factura electrónica | Admins son siempre contador |
| Design | Sus diseños y los compartidos | Plantillas del workspace, kit de marca | Diseños privados: ni los admins los ven |
| Rec | Ve sus videos, los del workspace que no están en un espacio y los de sus espacios | Gestionar videos del workspace y todos los espacios | `visibleSql` en `lib/rec.ts` |
| Sign | Sus sobres y los que firma | Ver y gestionar todos | |
| Send | Sus documentos y espacios y los compartidos con el workspace; en un compartido puede armar links propios | Ver y editar todos, exportar CSV, marca del visor | Un documento o espacio nuevo es privado de quien lo sube. Quien abre un link no tiene cuenta: cada imagen, video y descarga vuelve a mirar el link y la sesión. Un link no sirve lo que quien lo armó ya no ve, ni si se fue, perdió la app o pasó a guest; al irse, sus links pasan al owner y siguen solo sobre lo compartido. La URL de un link solo la copia quien lo armó, el dueño o un admin. Crear un link, cambiar sus reglas o lo que muestra no se puede por MCP (`WEB_ONLY_RULES`) |
| Forms | Los compartidos con el workspace (`sharing='workspace'`, el valor por defecto), los suyos y donde está sumado | Ver todos, ajustes | |
| Hiring | Ve los puestos publicados no confidenciales (título y aviso, sin salario oculto, equipo ni etapas) y los de su equipo, sin candidatos salvo que gestione el puesto (`canSeeJob`, `listJobs`, `getJob`); crea puestos solo si un admin lo habilita (`members_create_jobs`, `canCreateJobs`) | Ajustes, ver todo | Candidatos: equipo del puesto y admins. Aprobar ofertas: hiring manager o admin |
| Social | Publica directo o como borrador (aprobación), en las cuentas que le dieron | Conectar cuentas, dar acceso, aprobar | |
| Shop | Gestiona la tienda | Handle, publicar, moneda, reembolsos, credenciales de pago (`savePayments`, `lib/shop-payments.ts`) | |
| Analytics | Usa los proyectos | Proyectos, claves, ajustes, borrar personas | |
| Voice | Sus sesiones; comparte sus reuniones por link (workspace, personas o cualquiera con el link); manda a Slack | Ajustes del workspace, uso, diccionario compartido, mandar a Notion (la credencial escribe con el acceso de quien la cargó) | Sesiones privadas de quien graba, salvo lo que comparte por link |

## Verificado

- **Workspace, en navegador y con pruebas:** `tests/e2e/workspace-roles.spec.ts`
  (por rol), `workspace-teams.spec.ts`, `invite-signup.spec.ts` y
  `tests/unit/workspace-*.test.ts`.
- **Corte por app, en navegador:** `workspace-teams.spec.ts` prueba a una persona
  con CRM y Docs sin Track ni Link (HTML, RSC, búsqueda, inicio, v1 y MCP).
- **Tabla de apps, sin pasada en navegador:** sale de leer rutas y helpers, no de
  probar cada acción con cada rol. Social, Shop, Rec, Sign, Forms, Send, Hiring, Voice
  y Analytics salen sobre todo de comentarios de cabecera y algunas rutas:
  revisarlos antes de publicarlos como garantía.

## Por decidir

- Track y CRM: un member crea proyectos, labels, pipelines y campos que después
  solo un admin puede borrar.
- Cal: un member edita tipos de evento de otra persona (no hay chequeo de host).
- Chat: un member crea inboxes y cambia su configuración salvo el nombre.
- Muchas apps responden 403 a acciones de admin sin explicar por qué en la UI.
