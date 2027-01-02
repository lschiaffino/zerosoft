---
title: "Cycle time por equipo: cómo medirlo y ver su tendencia en Track"
description: "Qué mide el cycle time, cómo ver la mediana de cada equipo semana a semana en Track, cómo leer el percentil 90 y el scatter, y qué límites tiene hoy."
date: "2027-01-02"
author: "zerosoft"
tags: ["track", "guía", "métricas"]
---

El cycle time es cuánto tarda un issue desde que alguien empieza a trabajarlo hasta que queda terminado. Un número suelto dice poco. Lo útil es verlo por equipo y semana a semana, para saber si el trabajo fluye mejor o peor que el mes pasado y dónde se traba.

Esta guía explica cómo lo calcula [Track](/products/track), cómo armar la tendencia de cada equipo y cómo leerla sin sacar conclusiones de más.

## Qué cuenta Track como cycle time

- **Cycle time**: desde el primer paso del issue a un estado de la categoría *En curso* hasta el último cierre como *Hecho*. Sale del log de actividad del issue, así que no depende de que alguien cargue fechas a mano.
- **Lead time**: desde que se creó el issue hasta que se terminó. Incluye el tiempo que esperó en el backlog.

Tres cosas quedan afuera y conviene saberlas antes de mirar un gráfico:

1. Un issue que pasó directo de *Por hacer* a *Hecho*, sin pasar por *En curso*, no tiene cycle time (sí tiene lead time).
2. Los cancelados no cuentan, y los issues en triage tampoco.
3. Los archivados quedan afuera, salvo que marques **Incluir archivados**.

## Paso 1: que los estados cuenten la verdad

El número vale lo que valen tus estados. Si el equipo mueve los issues a *En curso* recién cuando ya están casi listos, el cycle time va a dar hermoso y falso.

En los ajustes de estados de cada proyecto, revisá la categoría de cada estado. Un estado **En revisión** con categoría *En curso* hace que la revisión cuente dentro del cycle time, que es lo que casi siempre querés: para quien espera el cambio, un PR esperando review todavía no está hecho. La regla para el equipo es una sola: cuando empezás algo, lo pasás a *En curso*.

## Paso 2: la foto rápida en Analítica

En Track, **Analítica** muestra **Tiempo de ciclo (mediana)** y **Tiempo total (mediana)** del período elegido (30 días por defecto), comparados con el período anterior. Abajo, la tabla **Por equipo** da la mediana de cada equipo con sus issues creados, terminados y abiertos.

Sirve para la pregunta de todos los lunes: ¿algún equipo se fue mucho de su número habitual? Para ver cómo se movió semana a semana hace falta Insights.

## Paso 3: la tendencia semanal en Insights

Abrí **Insights** en Track y elegí:

- **Medida**: *Cycle time*.
- **Eje**: *Terminado (semana)*. Cada barra es la mediana en días de los issues que se terminaron esa semana (la semana arranca el lunes).
- **Equipo**: el equipo que querés mirar.

Junto a las barras aparece un scatter con un punto por issue, ubicado en la fecha en que se terminó, con la mediana como línea. Tocar un punto abre el issue. La tabla muestra, para cada semana, la cantidad de issues, el **Promedio en días** y el **Percentil 90**.

Para comparar equipos entre sí en un solo gráfico, cambiá el eje a *Equipo*: una barra por equipo con su mediana del período.

## Paso 4: un dashboard con un gráfico por equipo

Las medidas de tiempo no se segmentan, así que no hay un gráfico con una línea por equipo a lo largo de las semanas. La forma de tenerlo a mano es un dashboard:

1. En Insights, armá el gráfico del paso 3 y tocá **Agregar a dashboard**. Elegí un dashboard existente o creá uno nuevo. Con visibilidad *Workspace* lo ve todo el equipo; con *Personal*, solo vos.
2. Si querés todos los equipos en la misma pantalla, repetí con el filtro de cada equipo: un widget por equipo, uno al lado del otro.
3. Si preferís un solo gráfico que cambie de equipo, guardá el widget **sin** filtro de equipo y usá el selector de equipo de **Filtros del dashboard**. Los filtros del dashboard y los del widget se combinan: un widget filtrado por un equipo y un dashboard filtrado por otro dan un gráfico vacío.

**Exportar CSV** baja la misma tabla (período, mediana, cantidad, promedio y percentil 90) para llevarla a una planilla.

## Cómo leer los números

- **Mirá la mediana, no el promedio.** Un issue que quedó abierto dos meses infla el promedio de toda la semana. La mediana dice cuánto tarda un issue típico.
- **El percentil 90 es la cola.** Si la mediana está quieta y el p90 sube, la mayoría fluye bien pero cada vez más cosas se traban. Buscalas en el scatter: son los puntos de arriba. Abrí un par y mirá su actividad: suelen ser issues demasiado grandes, bloqueados por otro equipo o esperando review.
- **Semanas con pocos issues engañan.** Con tres issues terminados, uno solo mueve la mediana. Si el equipo cierra poco, usá *Terminado (mes)*.
- **Cruzalo con el lead time.** Si el lead time sube y el cycle time no, el trabajo tarda en empezar: el backlog crece más rápido de lo que el equipo lo toma. Ahí el problema es de prioridades, no de ejecución.
- **No compares personas.** Equipos con trabajo distinto (infraestructura y producto, por ejemplo) tienen cycle times distintos por naturaleza. La señal útil es la tendencia de cada equipo contra sí mismo.

## Lo que todavía no hace

- Las medidas de tiempo no se segmentan: nada de barras apiladas por equipo o por prioridad dentro del cycle time.
- Los filtros **Creado desde** y **Creado hasta** van por fecha de creación, no de cierre. Para acotar por cierre, usá el eje *Terminado (semana)* y mirá solo las semanas que te interesan.
- Cada consulta toma hasta 5.000 issues (los creados más recientes) y el scatter muestra los últimos 1.000.
- No hay diagrama de flujo acumulado. Para el avance de un ciclo está el burn-up, en la pestaña **Avance** del ciclo y como eje *Burn-up* de Insights con cantidad o esfuerzo.

Si venís de Linear, Insights se arma igual que allá (medida, eje y segmento). Cómo se hace la mudanza está en [la guía para migrar de Linear a Track](/blog/migrar-de-linear-a-track), y la comparación completa, en [zerosoft vs Linear](/compare/zerosoft-vs-linear).

## Cuánto cuesta

Self-host: $0, con el código bajo AGPLv3 y todas las funciones. zerosoft Cloud tiene un plan gratis para empezar y después cobra por uso. Los asientos no se cobran, así que sumar un equipo más a los dashboards no cambia la factura.
