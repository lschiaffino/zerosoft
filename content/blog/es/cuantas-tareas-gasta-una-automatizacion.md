---
title: "Cuántas tareas gasta una automatización y cómo gastar menos"
description: "Cómo cuenta Zapier las tareas, cuánto te cuesta un formulario que avisa a Slack y guarda en una hoja, y cinco ajustes en Flow para que una automatización haga lo mismo con menos pasos."
date: "2026-12-07"
author: "zerosoft"
tags: ["flow", "automatización", "costos"]
---

El primer mes con una herramienta de automatización casi nadie mira el contador. El segundo, llega un email que dice que usaste el 90% de tu cuota y no sabés cuál de tus flujos se la comió. Entender cómo se cuenta cada paso evita esa sorpresa, y también te dice qué diseño conviene aunque tu herramienta no cobre por paso.

## Cómo cuenta Zapier

Según su [centro de ayuda](https://help.zapier.com/hc/en-us/articles/8496196837261-Tasks-in-Zapier), una tarea es una acción que Zapier ejecuta con éxito. Los triggers no cuentan, los pasos de Filter y Paths tampoco, ni los que fallan o los que nunca corren porque un filtro anterior frenó el Zap. Los precios cambian, así que mirá la [página de planes](https://zapier.com/pricing): al escribir esto, el plan gratis trae 100 tareas por mes y el Professional arranca en $19,99 por mes.

Con esa regla, cualquier paso de acción es una tarea. Veamos un caso.

## El ejemplo: formulario, hoja y aviso

Un formulario de contacto. Cuando alguien lo envía querés dos cosas: una fila nueva en una hoja de cálculo y un mensaje en Slack. Son dos acciones, o sea dos tareas por envío.

- 40 envíos por mes: 80 tareas. Entra en el plan gratis.
- 300 envíos por mes: 600 tareas. Ya necesitás un plan pago.
- Sumás una tercera acción (un email de confirmación): 900 tareas.

Nada de esto es caro por sí solo. El problema es que el costo crece por dos lados a la vez: más envíos y más pasos por envío. Y cada idea nueva ("avisemos también al dueño de la cuenta") se paga todos los meses.

## Cómo se arma en Flow

En Flow el mismo caso lleva tres nodos:

1. **Trigger de formulario.** Flow hospeda el formulario con los campos que definas (nombre, email) y lo dispara al enviarlo. Si ya tenés un formulario propio, usá un **Webhook entrante** y leé los datos con `{{trigger.body.email}}`.
2. **Google Sheets: agregar fila.** Operación `append`, con una columna por dato.
3. **Slack: enviar mensaje.** Canal y texto con plantilla: `Nuevo contacto: {{trigger.body.email}}`.

En tu servidor no hay contador de tareas: self-host cuesta $0 y las corridas no se miden. En zerosoft Cloud se paga por workspace y por uso (clics, reservas, emails y almacenamiento), los asientos no se cobran. Aun así, un flow con menos pasos es más fácil de leer, falla menos y llega antes. Estos son los ajustes que usamos.

## 1. Cortá temprano con un Filtro

Si el 30% de los envíos son spam o pruebas internas, no dejes que lleguen a los pasos caros. Poné un nodo **Filtro** justo después del trigger, con condiciones como "el email no está vacío" y "el email no termina en @tuempresa.com". Lo que no pasa el filtro termina ahí. Es la misma lógica que en Zapier, solo que en Flow además te ahorra cuota de emails y llamadas a APIs de terceros.

## 2. Juntá en un resumen en lugar de avisar por cada evento

Un aviso por cada envío en un canal de Slack termina siendo ruido. Con un trigger de horario (por ejemplo, todos los días a las 9) podés leer lo acumulado (por ejemplo, filas que cada envío dejó en una tabla de Flow) y mandar un solo mensaje. El nodo **Merge / Aggregate** en modo Aggregate acepta operaciones como `count`, `sum`, `collect` y `join`: con `join` armás una lista de emails separados por coma, con `count` el total. Un mensaje por día reemplaza a decenas.

## 3. Evitá duplicados antes de escribir

Si la misma persona envía dos veces, ¿querés dos filas? Las **tablas de Flow** tienen operación `upsert`: buscás por una columna (el email) y actualizás si ya existe. Es un paso extra, pero te ahorra limpiar la hoja a mano y evita avisar dos veces por la misma persona.

## 4. Usá un Loop con tope, no una fila por llamada

Si recibís una lista (un pedido con varios productos), un **Loop** recorre los ítems en un solo flow. Por defecto procesa hasta 50 y tiene un máximo de 100 ítems por Loop. Cada Loop reserva los pasos que va a necesitar antes de empezar, de modo que una corrida no queda a medio hacer: si no entra en el techo de 1.000 pasos por corrida, falla antes de ejecutar nada.

## 5. Limitá lo que guardás

El historial guarda entrada y salida de cada paso. La retención se configura por workspace entre 7 y 365 días (30 por defecto). Si tu flow maneja datos personales, un plazo corto es más prudente que uno largo.

## Qué límites tiene Flow hoy

Para que no te encuentres con ellos de sorpresa:

- Una corrida admite hasta 200 pasos (hasta 1.000 con Loops).
- El nodo Email manda hasta 300 emails por día por workspace, ajustable con la variable `FLOW_EMAILS_PER_DAY` si lo hosteás vos.
- El nodo Código corre hasta 300 veces por hora y 2.000 por día por workspace.
- Los triggers de apps de terceros son por polling (RSS, URLs JSON, Google Sheets) o webhook. No hay triggers instantáneos nativos.
- Las credenciales se pegan a mano: todavía no hay conexión OAuth en un clic.

## Una cuenta rápida para tu caso

Antes de elegir herramienta, hacé esta cuenta con una planilla:

1. Listá cada flujo y sus acciones (sin contar el trigger).
2. Estimá los eventos por mes de cada uno.
3. Multiplicá acciones por eventos y sumá.
4. Sumá un 30% por reintentos, pruebas y flujos nuevos.

Si el resultado supera tu plan actual, tenés dos caminos: bajar pasos con los ajustes de arriba, o mover los flujos de mayor volumen a una herramienta que no cobre por paso. Los que mueven poco pueden quedarse donde están.

Si querés probar el ejemplo completo, empezá con [webhooks entrantes en Flow](/blog/webhooks-entrantes-en-flow) y seguí con [qué automatizar primero](/blog/que-automatizar-primero).
