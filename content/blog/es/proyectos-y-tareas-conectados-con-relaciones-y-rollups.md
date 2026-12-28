---
title: "Proyectos y tareas conectados con relaciones y rollups en Docs"
description: "Cómo armar dos bases en Docs, Proyectos y Tareas, unirlas con una relación y calcular el avance de cada proyecto con un rollup. Paso a paso, con la fórmula y las diferencias con Notion."
date: "2026-12-05"
author: "zerosoft"
tags: ["docs", "bases de datos", "proyectos", "playbook"]
---

Una lista de tareas sirve hasta que tenés más de tres proyectos. Después aparecen las preguntas de siempre: cuánto avanzó cada uno, qué tareas están atrasadas, quién tiene demasiado. La respuesta es la misma en casi todas las herramientas: dos bases de datos conectadas, una de proyectos y una de tareas.

La [guía de Notion sobre relaciones y rollups](https://www.notion.com/help/guides/using-relation-and-rollup-properties) explica ese armado con una relación entre Tareas y Proyectos y un rollup que calcula el avance. Docs tiene las mismas piezas. Esta es la versión para Docs, con los pasos exactos, una fórmula para el avance y una lista honesta de lo que cambia.

## Qué vas a tener al final

- Una base **Proyectos** con estado, responsable, fechas y una columna de avance que se calcula sola.
- Una base **Tareas** donde cada tarea apunta a su proyecto.
- Una vista de tablero por estado, una de timeline para los proyectos y una vista de "mis tareas" filtrada.

Todo dentro de páginas de Docs, en el mismo workspace, sin plugins.

## Paso 1: la base de Proyectos

Creá una página y escribí `/database`. Docs arranca con tres propiedades: nombre, estado y fecha. Ajustá así:

- **Nombre** (título): el nombre del proyecto.
- **Estado** (tipo status): Por hacer, En curso, Hecho. Las opciones se agrupan en esos tres grupos, y el grupo es lo que Docs usa para saber qué cuenta como terminado.
- **Responsable** (persona).
- **Inicio** y **Entrega** (fecha). Con dos propiedades de fecha, la vista timeline dibuja cada proyecto como una barra.

Mantené la lista corta. Una base de proyectos con quince columnas no la completa nadie.

## Paso 2: la base de Tareas

En otra página (o en la misma, debajo), creá una segunda base:

- **Tarea** (título).
- **Estado** (status), con las mismas tres opciones.
- **Responsable** (persona).
- **Fecha límite** (fecha).
- **ID** (ID único con prefijo `T`), para poder decir "mirá la T-42" en un chat.

El ID único numera las filas solo. Es útil porque los títulos de tareas se repiten ("Revisar copy") y los números no.

## Paso 3: la relación

En Tareas agregá una propiedad de tipo **relación** y elegí la base de Proyectos. Tenés tres opciones que importan:

- **Mostrar en Proyectos**: crea la relación de dos vías. Cada proyecto lista sus tareas sin que cargues nada dos veces. Activala.
- **Límite**: poné 1 fila. Una tarea pertenece a un proyecto.
- El selector de filas busca por nombre y también te deja crear un proyecto nuevo ahí mismo, si te diste cuenta de que faltaba.

Ahora, al abrir un proyecto, ves la lista de sus tareas. Si cambiás la relación desde un lado, se actualiza en el otro.

## Paso 4: el avance, con un rollup

Acá hay una diferencia con Notion que conviene saber antes de arrancar. Notion ofrece "calcular porcentaje por grupo" sobre una propiedad de estado. Los rollups de Docs no tienen ese cálculo, pero sí tienen promedio, suma, conteos y porcentaje de casillas marcadas. Con una fórmula de una línea llegás al mismo resultado.

En **Tareas**, agregá una propiedad de tipo **fórmula** llamada `Hecha`:

```
if(prop("Estado") == "Hecho", 1, 0)
```

Vale 1 cuando la tarea está hecha y 0 en cualquier otro caso. Si tus opciones de estado tienen otros nombres, usá el nombre exacto de la opción que significa "terminado".

En **Proyectos**, agregá una propiedad de tipo **rollup**:

1. Relación: Tareas.
2. Propiedad: Hecha.
3. Cálculo: promedio.

El promedio de unos y ceros es la fracción de tareas terminadas. Un proyecto con 10 tareas y 4 hechas muestra 0,4. Un proyecto sin tareas queda vacío en lugar de mostrar un 0% engañoso, que es lo que querés.

Para saber cuántas faltan, un segundo rollup sobre la misma relación con el cálculo "contar todo" te da el total, y uno sobre `Hecha` con "suma" te da las hechas. Las pendientes son la resta de los dos.

Los números de los rollups se muestran como número simple. Todavía no hay formato de porcentaje ni barra de progreso en las propiedades numéricas.

## Paso 5: las vistas

Cada vista de una base guarda su propio filtro, orden y agrupación. Armá estas:

**En Proyectos**
- *Tablero* agrupado por Estado: lo que se mueve esta semana.
- *Timeline* con Inicio y Entrega: lo que se pisa. Arrastrás las barras para cambiar fechas.

**En Tareas**
- *Mis tareas*: tabla con filtro Responsable igual a vos y Estado distinto de Hecho, ordenada por fecha límite.
- *Tablero*: las tareas en columnas por estado.
- *Calendario* por fecha límite, para ver los días cargados.

Una vista vinculada de Tareas dentro de la página de cada proyecto, filtrada a ese proyecto, le da a cada uno su tablero propio.

## Paso 6: que se mantenga sola

Dos automatizaciones de base evitan el trabajo manual:

- Cuando una tarea cambia a Hecho, avisar al responsable del proyecto.
- Cuando se agrega una tarea, mandar un webhook a tu chat o a un [Flow](/es/blog/webhooks-entrantes-en-flow).

Las automatizaciones de base se disparan al agregar una fila o cambiar una propiedad. Todavía no hay disparadores recurrentes ni acciones de email o Slack directas. Para eso usás Flow, que sí recibe los eventos de la base.

## Cuándo esto no alcanza

Si lo que necesitás es ciclos, estimaciones, asignación por equipo y notificaciones por issue, ya estás en terreno de un tracker de issues, y para eso existe Track. Una base de Docs funciona bien cuando las tareas viven junto a los documentos del proyecto: el brief, las notas de reunión, las decisiones. Si ya hacés [notas de reunión que terminan en tareas](/es/blog/notas-de-reunion-que-terminan-en-tareas), la base de Tareas es el lugar natural donde caen.

## Lo que cambia respecto de Notion

- **Datos en tu infraestructura.** Con self-host, las dos bases viven en tu SQLite o tu Turso. Podés exportarlas a CSV por vista o completas.
- **Sin cobro por asiento.** El plan de Cloud cobra por uso, no por persona, así que sumar a un colaborador externo a la base no cambia la factura.
- **Menos cálculos de rollup.** Falta el porcentaje por grupo, y los números no tienen formato de porcentaje.
- **Importación.** Si ya tenés estas bases en Notion, el importador de Docs conserva las relaciones entre bases exportadas en Markdown y CSV.

El tope por base es de 2000 filas y 40 propiedades. Para un equipo chico, alcanza para años de tareas.

## Plantilla resumida

| Base | Propiedad | Tipo |
|---|---|---|
| Proyectos | Nombre, Estado, Responsable, Inicio, Entrega | título, status, persona, fecha |
| Proyectos | Avance | rollup (Tareas, Hecha, promedio) |
| Tareas | Tarea, Estado, Responsable, Fecha límite, ID | título, status, persona, fecha, ID único |
| Tareas | Proyecto | relación, dos vías, límite 1 |
| Tareas | Hecha | fórmula `if(prop("Estado") == "Hecho", 1, 0)` |

Armala una vez con un proyecto real, no con datos de ejemplo. Si después de dos semanas el equipo la actualiza sin que nadie se lo pida, el modelo funciona. Si no, lo más probable es que haya demasiadas propiedades.
