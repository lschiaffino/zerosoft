---
title: "Un tablero de métricas que tu equipo mira de verdad, en Analytics"
description: "Cómo armar un tablero de BI chico y útil en Analytics: una pregunta por tarjeta, filtros conectados, datos de CRM, Track y Books, y cómo compartirlo."
date: "2027-01-01"
author: "zerosoft"
tags: ["analytics", "metabase", "guía"]
---

La mayoría de los tableros nacen con entusiasmo y mueren a los dos meses. Tienen 25 gráficos, nadie sabe qué decisión apoya cada uno y el que importa queda escondido abajo. Metabase tiene una [guía de buenas prácticas para tableros](https://www.metabase.com/learn/metabase-basics/querying-and-dashboards/dashboards/bi-dashboard-best-practices) que insiste en lo mismo: pocas preguntas, filtros claros, y dividir cuando se llena. Acá vamos a armar uno de punta a punta en Analytics, con los datos que ya tiene tu workspace.

## Empezá por la decisión, no por los datos

Antes de abrir nada, escribí en una línea qué decisión apoya el tablero. Tres ejemplos para un equipo chico:

- **Lunes de ventas:** ¿dónde se traban los deals abiertos y cuánta plata hay en cada etapa?
- **Cobranzas:** ¿quién nos debe más y hace cuánto?
- **Ritmo de producto:** ¿cuántos issues hay por estado y cuántos se crearon esta semana?

Si no podés escribir la línea, el tablero todavía no tiene dueño. Un tablero por decisión, con entre cuatro y ocho tarjetas, se lee en un minuto. Si necesitás más, armá otro tablero.

## Qué datos podés usar sin conectar nada

Analytics lee las tablas de tu propio workspace: contactos, empresas y deals del CRM, proyectos e issues de Track, facturas de Books, y chats y mensajes de Lines. Son de solo lectura y cada persona ve lo que ya podía ver en cada app. También podés conectar una base PostgreSQL y, todavía sin probar contra un servidor real, una MySQL. Metabase necesita una base conectada antes de que puedas preguntar algo.

Para el resto de este post usamos solo las tablas del workspace: `deals`, `invoices` e `issues`.

## Paso 1: una pregunta por tarjeta

Entrá a Analytics y elegí **Pregunta nueva**. El constructor sirve para lo simple: tabla, filtros, métricas, agrupar por períodos de fecha, orden, límite y uniones. Si necesitás más control, **Consulta SQL nueva** abre un editor con autocompletado de tablas y columnas, y corre con Cmd+Enter.

Tres preguntas para empezar:

**Deals abiertos por etapa** (para el lunes de ventas):

```sql
SELECT stage, COUNT(*) AS deals, SUM(amount) AS monto
FROM deals
WHERE status = 'open'
GROUP BY stage
ORDER BY monto DESC
```

**Lo que nos deben, por cliente** (con una variable de fecha opcional):

```sql
SELECT customer, SUM(balance) AS pendiente
FROM invoices
WHERE type = 'invoice' AND balance > 0
  [[AND issue_date >= {{desde}}]]
GROUP BY customer
ORDER BY pendiente DESC
LIMIT 10
```

**Issues por estado:**

```sql
SELECT status, COUNT(*) AS issues
FROM issues
GROUP BY status
```

Los corchetes dobles marcan una cláusula opcional: si la variable `desde` está vacía, esa línea desaparece. Al crear la variable elegí su tipo (texto, número o fecha) y, si querés, un valor por defecto. Una limitación a tener en cuenta: las variables son simples, todavía no existen filtros de campo atados a una columna como en Metabase.

En **Visualización** dejá Automático y cambiá solo si hace falta. Hay tabla, número, línea, barras, área, torta, embudo y progreso (un número contra una meta). Los deals por etapa quedan bien como embudo o barras; el total que nos deben, como número.

Guardá cada pregunta con un nombre que diga la respuesta, no la tabla: "Deals abiertos por etapa" y no "Consulta 3".

## Paso 2: armá el tablero

Elegí **Tablero nuevo**, ponele nombre y entrá en **Editar**. Desde ahí:

1. **Sumar pregunta** para cada tarjeta guardada.
2. **Sumar texto** para una tarjeta con Markdown arriba de todo: la decisión que apoya el tablero, a quién le sirve y cada cuánto se revisa. Es lo primero que lee alguien que llega de afuera.
3. Ordená con **Mover antes** y **Mover después**, y cambiá el tamaño con **Más ancha**, **Más angosta**, **Más alta** y **Más baja**. Poné arriba los números grandes y abajo el detalle.

El orden se cambia con botones, no arrastrando, y todavía no hay pestañas dentro de un tablero. Si el tablero crece, la salida es la misma que recomienda Metabase: dividirlo en dos.

## Paso 3: filtros que de verdad filtran

Con **Sumar filtro** elegís un tipo (texto, número o rango de fechas). Después tenés que conectarlo a cada tarjeta: a una variable de su SQL o a una columna del constructor. Una tarjeta sin conectar aparece marcada como **Sin conectar**, así que es fácil ver qué quedó afuera.

Para el tablero de cobranzas, un filtro de fecha conectado a la variable `desde` de la tarjeta de deudas alcanza. Para el de ventas, un filtro de texto sobre la columna `source` del constructor deja ver qué canal trae deals más grandes.

Un consejo: pocos filtros, y solo los que alguien usaría en una reunión. Cada filtro extra es una pregunta que el tablero deja de contestar en un vistazo.

## Paso 4: cuidá cuánto tarda

Un tablero lento no se mira. Algunas cifras reales de Analytics:

- Los resultados se guardan en caché 5 minutos por persona y consulta. En la pregunta verás **De la caché** cuando pasó.
- Cada consulta devuelve hasta 2.000 filas en pantalla. Para bajar más, **Descargar** da CSV, Excel o JSON hasta 20.000 filas.
- Las consultas a bases externas corren en una transacción de solo lectura con tope de tiempo. Si se pasa, el error te pide sumar filtros o un límite.

Con **Actualización automática** el tablero se recalcula cada tantos minutos o cada hora, y **Pantalla completa** lo deja listo para una pantalla de oficina.

## Paso 5: compartilo

Tres caminos, de más a menos cerrado:

- **Adentro del workspace:** el tablero lo ve quien tenga acceso a Analytics, y cada tarjeta respeta los permisos de las apps de origen.
- **Por email:** una suscripción diaria o semanal a una hora local, a personas del workspace. Esta parte está probada con un envío de email simulado y sin adjuntos, así que probala con tu propio correo antes de confiarle el lunes a la mañana.
- **Link público:** en **Compartir**, un admin crea un link. El resultado se calcula con los permisos del admin que lo creó y quien lo abre nunca ve la consulta. El link completo se muestra una sola vez, y cada tablero admite hasta 5 links activos. Se apagan con **Apagar**. También hay código para incrustarlo en un iframe.

Lo que todavía no existe: alertas cuando una métrica pasa una meta, drill-through al hacer clic en un gráfico, filtros cruzados entre tarjetas e incrustación firmada con JWT. Si eso es central para vos, Metabase lo tiene hoy. Lo que sí resuelve Analytics es tener el tablero sobre tus propios datos de CRM, Track y Books sin armar antes un warehouse. Más en [la página de Analytics](/products/analytics) y en [zerosoft contra Metabase](/compare/zerosoft-vs-metabase).

## Cuándo revisarlo

Ponele fecha de revisión al tablero, una vez al mes alcanza. En cada revisión, borrá las tarjetas que nadie miró y preguntate si la decisión del principio sigue siendo la misma. Un buen tablero chico vale más que uno completo que nadie abre. Si querés complementar con una rutina semanal, mirá la [revisión semanal del CRM](/blog/revision-semanal-del-crm).

## Precio

Self-host: $0, el core es AGPLv3 con todas sus funciones. En zerosoft Cloud hay plan gratis y después pagás por uso, sin cobrar asientos. Las preguntas en lenguaje natural usan IA, que se cobra por tokens al costo del proveedor por 1,2.
