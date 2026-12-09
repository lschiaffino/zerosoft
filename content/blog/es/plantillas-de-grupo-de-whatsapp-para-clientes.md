---
title: "Plantillas de grupo de WhatsApp: un grupo por cliente sin armarlo a mano"
description: "Cómo dejar de crear grupos de clientes de memoria. Una plantilla con miembros fijos, nombre con variables y mensaje de bienvenida, y un CSV para crear hasta 50 grupos juntos. Con lo que hace Lines, la bandeja open source de zerosoft, y lo que todavía falta probar."
date: "2026-12-09"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "onboarding"]
---

Cada cliente nuevo trae el mismo ritual. Creás el grupo, le ponés un nombre que no siga ningún criterio, agregás a tus tres compañeros (a uno se te olvida), escribís el saludo de siempre, y una semana después descubrís que el grupo de la cuenta anterior se llamaba distinto y nadie lo encuentra en el buscador.

Periskope, que vende una bandeja de WhatsApp, tiene [una guía sobre plantillas de creación de grupos](https://periskope.app/blog/whatsapp-group-creation-templates) que parte de la misma incomodidad. Acá va nuestro enfoque, con la plantilla de Lines, la bandeja de WhatsApp de zerosoft (AGPL, self-host por $0 o zerosoft Cloud). Todo lo que sigue sale de cómo funciona el código hoy.

## Qué conviene fijar en una plantilla

Una plantilla guarda lo que se repite en todos tus grupos y deja como variable lo que cambia. Antes de abrir ninguna pantalla, escribí en una hoja las cuatro decisiones:

1. **Quién está siempre.** Tu equipo de cuentas, la persona de guardia, un número de la empresa para los avisos. Los que no cambian por cliente.
2. **Quién es admin.** Solo quienes van a moderar o agregar gente. Cuantos menos admins, menos grupos que alguien rompe sin querer.
3. **Cómo se llama.** Un patrón fijo con una parte variable.
4. **Qué se dice al entrar.** El primer mensaje, que en la práctica es la página de bienvenida del cliente.

## Plantilla 1: onboarding de cliente

Estos son los campos en Lines, con valores de ejemplo:

- **Nombre de la plantilla:** Onboarding de clientes
- **Nombre del grupo:** `{{empresa}} · Soporte`
- **Descripción:** `Canal de soporte de {{empresa}}. Horario de atención: lunes a viernes, 9 a 18.`
- **Miembros fijos:** un teléfono por línea, con código de país (tu equipo)
- **Admins:** quien lidera la cuenta y su reemplazo
- **Bienvenida:** `Hola equipo de {{empresa}}, este es su grupo de soporte. Escriban acá cualquier pedido: lo vemos en el día.`

Las variables van entre dobles llaves. Hay tres que se completan solas: `{{date}}` (fecha, AAAA-MM-DD), `{{month}}` (AAAA-MM) y `{{year}}`. Cualquier otra variable es obligatoria: si falta, Lines no crea el grupo y te pide completarla.

Un detalle que ahorra errores: si ponés a alguien como admin y no figuraba entre los miembros, Lines lo suma como miembro. No hace falta cargarlo dos veces.

## Plantilla 2: grupo de proyecto con fecha

Para agencias o estudios que arman un grupo por proyecto, la fecha en el nombre ordena el buscador de WhatsApp sin que nadie tenga que acordarse:

- **Nombre del grupo:** `{{cliente}} · {{proyecto}} · {{month}}`
- **Descripción:** `Proyecto {{proyecto}}. Entregas y dudas, todo acá. Creado {{date}}.`
- **Bienvenida:** `Arrancamos {{proyecto}}. Acá van a ver las entregas y pueden preguntar lo que necesiten.`

El nombre del grupo tiene un tope de 100 caracteres, la descripción de 2000 y la bienvenida de 4000. Si el nombre con las variables ya completas se pasa, se corta en 100.

## Ajustes que la plantilla aplica por vos

Además de miembros y texto, la plantilla guarda tres ajustes del grupo:

- **Solo admins escriben** (modo anuncios). Útil para un grupo de novedades de producto, donde querés que los clientes lean y respondan por otro canal.
- **Solo admins editan** los datos del grupo (nombre y descripción), para que nadie cambie el nombre que tanto cuidaste.
- **Mensajes temporales:** desactivados, 24 horas, 7 días o 90 días. Para clientes con datos sensibles tiene sentido; para soporte con historial, dejalo apagado.

También podés asignar etiquetas de Lines, así el grupo nuevo ya entra clasificado (por ejemplo "onboarding" o "plan Pro") y aparece en los filtros desde el primer día.

## Crear 30 grupos con un CSV

Si venís de migrar clientes de otro sistema o abrís una cohorte, usá el modo "Varios desde un CSV". El archivo lleva una columna por cada variable de la plantilla, más una columna opcional `participants` con teléfonos extra de esa fila, separados por coma, espacio o punto y coma:

```csv
empresa,participants
Textiles Norte,+5491155550101
Panadería Lola,"+5491155550102, +5491155550103"
Estudio Vera,
```

Con la plantilla 1 eso crea tres grupos: "Textiles Norte · Soporte", "Panadería Lola · Soporte" y "Estudio Vera · Soporte", cada uno con tu equipo fijo más los participantes de su fila. Antes de crear nada hay una vista previa con el nombre, la descripción y la cantidad de miembros de cada grupo. Las filas con una variable vacía o un teléfono inválido se marcan con su número de línea. El máximo es 50 grupos por carga, así que una cohorte más grande se parte en varios archivos.

Después de crear, la bienvenida sale desde el número conectado, con las variables de cada fila.

## Lo que todavía no está probado

Conviene decirlo claro: la creación de grupos y la plantilla están probadas contra un proveedor simulado, no con WhatsApp real. La función existe y se puede usar, pero hasta que no la pasemos por un número real figura como parcial en nuestra [tabla de paridad con Periskope](/es/products/lines). Probá la plantilla primero con un grupo de dos personas tuyas antes de lanzar un CSV de 50 filas. Conviene ir de a poco: como con cualquier herramienta que usa WhatsApp por QR, depende de cómo trate WhatsApp esa conexión.

También hay un límite de plataforma: los números de la Cloud API oficial no crean grupos ni administran miembros, así que las plantillas sirven con un número conectado por QR.

## Por qué en tu propia bandeja

Con una plantilla en una herramienta cerrada, el patrón de nombres y la lista de miembros viven en la cuenta de otro. En Lines, las plantillas son filas de tu base: con self-host están en tu servidor y las exportás con el resto de los datos. Y como Lines comparte la suite, un mensaje de esos grupos se convierte en un ticket con plazo o en una tarea desde el mismo chat, sin copiar nada a otra herramienta.

## Lista para empezar

1. Elegí un tipo de grupo (cliente nuevo) y escribí las cuatro decisiones.
2. Creá la plantilla en Lines, en la sección Plantillas.
3. Probala con un solo grupo y dos miembros tuyos.
4. Revisá el nombre, la bienvenida y los ajustes desde el teléfono.
5. Recién ahí cargá el CSV.
