# Modelo de permisos por app

Diseño para dar permisos finos por persona y por app sin hacer admin a nadie.
Complementa `docs/permissions.md` (la tabla de lo que hace cada rol hoy).
Escrito: 2026-11-29.

## El pedido

Una persona normal (member) tiene que poder, por ejemplo, invitar gente solo a
Lines, y nada más. En general: controlar bien qué puede hacer cada persona en
cada app, delegar sin dar el workspace entero y que nadie pueda darse ni dar
más de lo que tiene.

## Cómo lo resuelven otros

| Producto | Unidad de permiso | Delegación sin ser admin | Tope |
|---|---|---|---|
| Google Workspace | Roles de admin hechos de privilegios sueltos (usuarios, grupos, servicios); roles propios | Un rol se asigna a una persona o a un grupo y se limita a una unidad organizativa | Un admin delegado no asigna privilegios que no tiene; el super admin es aparte |
| Slack (Enterprise) | Roles de sistema por área (usuarios, canales, conversaciones, analítica) más permisos de invitar | "Quién puede invitar" es un ajuste propio; las invitaciones de members pueden pasar por aprobación | Un rol de área no da acceso a otras áreas |
| HubSpot | Permission sets: por herramienta (contactos, deals, marketing) ver/editar/borrar con alcance "todo / su equipo / lo suyo" | Super admin aparte; "Add & edit users" se puede dar suelto y con tope en lo que el que edita tiene | Nadie da un permiso que no tiene |
| Linear | Roles por workspace (admin, member, guest) y por team (owner del team) | El owner de un team gestiona su team (miembros, ajustes) sin ser admin del workspace | Lo del team no cruza a otros teams |
| Notion | Roles de workspace; teamspaces con owners propios; permisos por página | El owner de un teamspace invita y gestiona su teamspace | Un guest nunca invita al workspace |
| Odoo | Grupos de acceso por app (Usuario, Administrador por módulo) más reglas de registro | "Administrador de Ventas" sin ser admin de Odoo | Los grupos se heredan; los de ajustes son aparte |

Lo que se repite: (1) la unidad es la app (o el módulo) y dentro de ella unos
pocos niveles; (2) se agrupan en conjuntos con nombre que se asignan a personas
y a equipos; (3) la delegación tiene alcance (una app, un team) y tope (nadie da
más de lo que tiene); (4) los ajustes de cuenta y la facturación quedan del
super admin; (5) todo cambio queda en un registro.

## El modelo

Cuatro capas, todas evaluadas en el servidor en `lib/roles.ts` /
`lib/capabilities.ts` (sin dependencias) con la entrada `lib/permissions.ts`:

1. **Rol del workspace** (sin cambios): owner > admin > member > guest. Owner y
   admin tienen todas las capacidades por rol. Un guest no tiene ninguna.
2. **Acceso a la app** (sin cambios): plataforma (Próximamente) ∧ Ajustes ›
   Workspace › Apps (todos / admins / algunas personas o equipos / excepciones)
   ∧ las apps de la persona en Miembros. `userCanUseApp` y `blockedAppsFor`.
3. **Capacidades por app**: cosas concretas que hoy son de admin, por app.
   Familias genéricas, la misma clave para cada app del workspace:
   - `<app>.invite`: invitar personas al workspace como member con acceso
     solo a esa app (o a varias si tiene la capacidad en varias).
   - `<app>.people`: "gestiona quién usa la app": invitar (incluye
     `<app>.invite`) y dar o quitar esa app a members que ya están.
   - Capacidades propias de una app, como `lines.numbers.manage`.
   La clave usa el nombre público de la app (`lines.invite` para Lines, cuya
   clave interna es `groups`).
4. **Conjuntos de permisos**: un nombre y una lista de capacidades, que un admin
   asigna a personas y a equipos (subequipos de Miembros). Las capacidades de
   una persona son las suyas más las de sus conjuntos y los de sus equipos.

Lo que ya resuelve cada app por registro (visibilidad del CRM "todo / su equipo /
lo suyo", proyectos privados de Track, inboxes restringidos, permisos de página
de Docs) se queda en cada app: no se mueve a este modelo.

### Cuándo vale una capacidad

- Solo para members (owner y admin ya las tienen; un guest nunca).
- Solo si la persona puede usar la app de verdad: sus apps de Miembros **y**
  Ajustes › Workspace › Apps. Si un admin le restringe la app, la capacidad deja
  de valer en el pedido siguiente, sin tocarla.
- Solo dentro del workspace activo y con la sesión resuelta como siempre: quien
  no tiene dos pasos en un workspace que los exige, o a quien sacaron, no tiene
  sesión ahí y no tiene ninguna capacidad.

### Sin escalada

- Dar o quitar capacidades y editar o asignar conjuntos: solo owner y admins
  (`members.manage`), y un admin solo capacidades de apps que él puede usar.
- Quien tiene una capacidad delegada nunca da capacidades, nunca cambia roles ni
  equipos, nunca toca a owner, admins ni guests y nunca a sí mismo.
- Invitación delegada: siempre member, apps ⊆ las apps a las que puede invitar,
  sin equipos ni capacidades, sin links de admin. Se vuelve a mirar al aceptarla:
  si quien invitó ya no puede (perdió la capacidad, la app o salió), la
  invitación no sirve.
- `<app>.people` sobre alguien que ya está: solo agrega o quita esa app; el resto
  de sus apps queda igual.

### Registro

Cada cambio queda en el registro de Miembros (`workspace_audit` vía `audit`):
`member.caps`, `member.apps` (también los de un delegado, con `via`),
`invite.create`, `permset.create|update|delete` y `permset.assign`.

### Pantalla

Miembros › una persona › "Qué puede hacer": una fila por app que usa, con
columnas Usar / Invitar / Gestionar personas y las capacidades propias, cada una
con su origen (rol, directo, conjunto, equipo). Los conjuntos se crean y asignan
en Miembros › Conjuntos de permisos. Quien tiene `<app>.people` gestiona esa app
desde Miembros sin ver nada más que el directorio que ya ve un member.

## Compatibilidad

Sin conjuntos ni capacidades nuevas, todo funciona como antes. `lines.invite` y
`lines.numbers.manage` siguen con la misma clave y el mismo efecto.

## Pasos

1. Este documento.
2. Familias `<app>.invite` y `<app>.people` para cada app, acceso efectivo
   (Apps del workspace) al evaluar, revalidar la invitación delegada al
   aceptarla, gestión delegada de una app y la grilla por app en Miembros.
3. Conjuntos de permisos (tabla, rutas, asignación a personas y equipos,
   pantalla, registro). Por ahora solo a personas: asignarlos a equipos pide
   antes que sumar a alguien a un equipo (Miembros, invitaciones, reactivar y
   los equipos que sincronizan CRM, Chat y Lines) mire el tope de apps de quien
   lo hace.

## Decisiones abiertas (del owner)

- ¿Un admin pierde las invitaciones que hizo al dejar de ser admin? Hoy no, y no
  se cambia; solo se revalidan las delegadas.
- `<app>.admin` (ajustes de una app sin ser admin del workspace): primero
  `lines.admin`. El patrón: una capacidad propia de la app, una bandera en la
  sesión de la app (`linesAdmin` en `lib/groups-http.ts`) que las rutas piden
  una por una, y el registro con `via: 'capability'`. Solo abre lo que no sale
  de la app (nada de visibilidad, equipos del workspace, integraciones con otras
  apps ni webhooks). Cada app se suma revisando sus rutas; no hay un `<app>.admin`
  genérico porque cada app tiene sus propios chequeos.
- ¿Pedir dos pasos a quien tiene capacidades de gestionar personas aunque el
  workspace no los exija? Por ahora no.
