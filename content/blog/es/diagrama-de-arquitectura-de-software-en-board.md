---
title: "Diagrama de arquitectura de software: plantilla y Mermaid en Board"
description: "Cómo dibujar la arquitectura de tu sistema en tres capas, con una plantilla de Mermaid que se vuelve formas editables en Board, y cómo mantenerla al día sin que se pudra."
date: "2026-12-31"
author: "zerosoft"
tags: ["board", "excalidraw", "guía"]
---

Excalidraw+ tiene una [página de casos de uso sobre diagramas de arquitectura de software](https://plus.excalidraw.com/use-cases/software-architecture-diagram) que explica qué es una arquitectura y qué errores evitar, por ejemplo diseñar algo más complejo de lo necesario. Es una buena introducción. Lo que suele faltar en un equipo chico es lo siguiente: un diagrama que alguien dibujó una vez, nadie actualizó y hoy miente.

Esta guía es para dibujar la arquitectura de tu sistema en Board, la pizarra de zerosoft, y para que el diagrama siga siendo cierto seis meses después. Todo lo que sigue lo podés hacer con los datos de tu propio sistema, en un solo archivo de pizarra que es tuyo.

## Tres diagramas en lugar de uno

El error más común es meter todo en un lienzo: servicios, bases de datos, colas, usuarios y los detalles de cada endpoint. Queda ilegible y nadie lo toca. Separalo en tres capas, cada una en su propio frame de la misma pizarra:

1. **Contexto.** Tu sistema como una sola caja, con las personas que lo usan y los sistemas externos con los que habla (el proveedor de pagos, el servicio de email, el login). Diez elementos como máximo.
2. **Componentes.** Qué hay adentro de esa caja: la web, la API, el worker de tareas, la base de datos, la cola. Cada uno con una línea que dice qué tecnología es.
3. **Un flujo crítico.** El recorrido de una sola operación que importa, por ejemplo "un cliente paga y recibe su factura", paso a paso.

Quien llega nuevo mira el primero. Quien debuga un incidente mira el tercero. El del medio se discute en las revisiones de diseño.

## Armar la capa de componentes con Mermaid

Dibujar cajas con el mouse es lento. Escribirlas es rápido. Board convierte Mermaid en formas editables: en el menú de herramientas abrí **Mermaid a diagrama**, pegá el texto, mirá la **Vista previa** y tocá **Insertar**. Los flowcharts, los diagramas de secuencia y los de clases pasan a formas que podés mover y editar. Los otros tipos de Mermaid entran como imagen, así que para arquitectura conviene quedarse con flowcharts.

Una plantilla para una app web típica:

```
flowchart LR
  user[Cliente] --> web[Web Next.js]
  web --> api[API]
  api --> db[(Base de datos)]
  api --> queue[Cola de tareas]
  queue --> worker[Worker]
  worker --> mail[Proveedor de email]
  api --> pay[Proveedor de pagos]
```

Reglas para que el resultado sea legible:

- **Una flecha, un verbo.** Poné el texto en la flecha: `api -->|lee y escribe| db`. Una flecha sin etiqueta obliga a adivinar.
- **Sentido de lectura fijo.** `LR` (izquierda a derecha) para flujos de datos, `TD` (arriba a abajo) para capas.
- **Nombres cortos y reales.** Los mismos que usás en el código y en el canal del equipo. Si en el repo se llama `billing-worker`, en el diagrama también.
- **Máximo doce cajas por diagrama.** Si pasás de ahí, partilo en dos.

Después de insertar, el diagrama es un conjunto de formas comunes. Las flechas se pegan a las formas y siguen a la caja cuando la movés, así que reacomodar es arrastrar.

## Si preferís describirlo, que lo dibuje la IA

Board también tiene **Texto a diagrama**: describís el sistema en lenguaje normal y la IA escribe el Mermaid y lo convierte en formas editables. Funciona mejor con flowcharts, secuencias y diagramas de clases. Necesita un proveedor de IA configurado (en zerosoft Cloud la IA se cobra por tokens, al costo del proveedor por 1,2; en self-host usás tu propia clave).

Un pedido de ejemplo: "Cliente entra por la web, la web llama a una API, la API guarda en Postgres y manda un trabajo a una cola, un worker envía el email de confirmación". Tratá la salida como un borrador: revisá nombres y direcciones de las flechas, porque la IA no conoce tu sistema, solo lo que le escribiste.

## El flujo crítico como diagrama de secuencia

Para la tercera capa, un diagrama de secuencia cuenta mejor el orden en el tiempo:

```
sequenceDiagram
  participant C as Cliente
  participant W as Web
  participant A as API
  participant P as Pagos
  C->>W: confirma el pedido
  W->>A: POST /orders
  A->>P: crea el cobro
  P-->>A: cobro aprobado
  A-->>W: pedido creado
  W-->>C: muestra la factura
```

Pegalo con la misma herramienta. Sumá al lado, en un sticky, lo que pasa cuando el cobro falla: ahí vive el valor del diagrama.

## Dejarlo ordenado

Un diagrama se entiende más rápido con un poco de estructura:

- **Un frame por capa**, con título ("1. Contexto", "2. Componentes", "3. Flujo de pago"). Los frames se leen en orden y se pueden presentar en pantalla completa.
- **Colores con significado.** Uno para lo que escribimos nosotros, otro para lo externo, otro para los datos. Escribí la leyenda en un rincón.
- **Una nota de fecha y dueño.** Un texto chico: "Revisado el 2026-12-31, responsable: Lucía". Es lo primero que se mira para saber si confiar.
- **Bloquear lo que no se mueve.** Con Cmd+Shift+L o clic derecho bloqueás los títulos y los marcos para no arrastrarlos por error.

## Mantenerlo vivo

Un diagrama de arquitectura se pudre cuando actualizarlo es una tarea aparte. Tres hábitos baratos:

1. **Que la revisión del diagrama sea parte de la revisión del cambio.** Si un pull request agrega un servicio, la descripción dice "actualizado el diagrama" con el link a la pizarra.
2. **Ponerlo donde se lee.** En una página de Docs el bloque `/board` muestra la miniatura de la pizarra con un link para abrirla, y la miniatura se refresca sola mientras la página está abierta. El README interno y el diagrama quedan en el mismo lugar.
3. **Mirar el historial.** Board guarda un snapshot por hora (hasta 200 por pizarra) y se restaura como copia, así que si alguien rompe el diagrama, volvés a una versión anterior sin perder la actual.

Para compartirlo con alguien de afuera, por ejemplo un auditor o un proveedor, activá el link de solo lectura y mandalo. Quien lo abre ve la pizarra completa sin poder editar, y lo apagás cuando termina. Si necesitás un archivo, exportá PNG o SVG de toda la pizarra o solo de un frame, o los frames a PDF.

## Para equipos que usan agentes

Si trabajás con un agente de código, Board tiene una API REST y un servidor MCP. Con la herramienta `add_diagram`, un agente puede sumar formas y flechas entre ellas a una pizarra existente, y los cambios aparecen en vivo. Podés pedirle que, al terminar una tarea que agrega un servicio, lo sume al diagrama de componentes. Revisá el resultado: el agente dibuja lo que cree que hizo, no necesariamente lo que quedó desplegado.

## Qué no hace todavía

- Board no genera el diagrama a partir de tu código ni de tu infraestructura. Alguien lo escribe o lo describe.
- Las herramientas más nuevas del editor de Excalidraw+ de 2026 todavía no están en la versión que usamos.
- Mermaid que no sea flowchart, secuencia o clases entra como imagen y no se edita.

## Cuánto cuesta

En tu servidor, Board cuesta $0 y las pizarras quedan en tu base de datos. En zerosoft Cloud no se cobran asientos: pagás por uso. La IA de Texto a diagrama se cobra por tokens. Si venís de Excalidraw, tus archivos se importan: mirá [cómo migrar de Excalidraw a Board](/blog/migrar-de-excalidraw-a-board) y la [comparación con Excalidraw+](/compare/zerosoft-vs-excalidraw-plus).

Si además querés bajar el diagrama a tareas, la pizarra se conecta con Track: cada sticky se convierte en issue, como contamos en la [matriz de impacto y esfuerzo](/blog/matriz-impacto-esfuerzo-en-board).

## Lista corta

- Tres diagramas: contexto, componentes y un flujo crítico, uno por frame.
- Mermaid para escribirlos rápido, Insertar y editar como formas.
- Máximo doce cajas, flechas con verbo, nombres iguales a los del código.
- Fecha y responsable en cada diagrama.
- Insertado en Docs, con historial por hora para volver atrás.
