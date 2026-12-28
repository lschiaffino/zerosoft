---
title: "Encuesta CSAT con Forms: plantilla, cuenta y qué hacer con ella"
description: "Cómo armar una encuesta de satisfacción del cliente (CSAT) en Forms con la plantilla incluida, calcular el porcentaje de conformes y actuar sobre las notas bajas."
date: "2026-12-20"
author: "zerosoft"
tags: ["forms", "typeform", "guía"]
---

CSAT es la sigla de customer satisfaction score. Se le pregunta a un cliente, justo después de una compra o de una conversación con soporte, qué tan conforme quedó. La pregunta es corta a propósito: sirve para medir un momento puntual, no la relación entera con tu producto.

Typeform publica [una plantilla de encuesta de satisfacción](https://www.typeform.com/templates/customer-satisfaction) que usa la cuenta más difundida: contar las respuestas de 4 y 5 en una escala de 5, dividir por el total y multiplicar por 100. Acá va la versión para Forms, la app de formularios de zerosoft, con una diferencia práctica: Forms te muestra el promedio y la distribución, y el porcentaje de conformes lo sacás en un minuto con ese mismo resumen.

## CSAT, NPS y por qué conviene separarlos

El [NPS](/blog/encuesta-nps-con-forms) pregunta si recomendarías el producto. Mide lealtad, y se contesta bien o mal según tu humor general sobre la marca. El CSAT pregunta por una interacción concreta: la entrega de ayer, el ticket de hoy, la clase del sábado.

Usá CSAT cuando querés saber si algo puntual salió bien. Usá NPS cuando querés una foto trimestral de la relación. Si solo vas a mandar una, empezá por CSAT: llega más cerca del hecho y las respuestas hablan de cosas que podés arreglar esta semana.

## Paso 1: creá el formulario desde la plantilla

En Forms elegí **Nuevo formulario** y, en **Empezar desde**, la plantilla **Satisfacción del cliente**. Ponele nombre, elegí el idioma y tocá **Crear formulario**. Esta plantilla no usa lógica, así que el interruptor **Con lógica** no cambia nada.

Trae tres preguntas:

1. **Calificación general**, obligatoria: "¿Qué tan conforme estás en general?", en una calificación de 1 a 5.
2. **Una grilla** (tipo Matriz): "Calificá cada parte del servicio", con tres filas, Velocidad, Amabilidad y Solución, y tres columnas, Mal, Bien y Muy bien.
3. **Un texto largo** opcional: "¿Qué podríamos mejorar?".

Con tres preguntas se responde en menos de un minuto. Cada pregunta extra le quita respuestas a la siguiente.

## Paso 2: cambiá las filas por lo que de verdad evaluás

Las filas de ejemplo (velocidad, amabilidad, solución) sirven para soporte. Para otros casos, en la pestaña **Preguntas** abrí la matriz y reemplazalas:

- **Una tienda:** envío, embalaje, producto como se describía.
- **Un taller o curso:** contenido, ritmo, materiales.
- **Una agencia o estudio:** comunicación, plazos, resultado final.

Tres filas es un buen tope. Con seis la grilla se contesta en piloto automático y todas las filas terminan con la misma columna marcada.

La calificación general acepta de 3 a 10 pasos. Quedate con 5: es la escala que usa la cuenta de arriba y la que la gente entiende sin leer instrucciones.

## Paso 3: sabé a qué venta o ticket pertenece cada nota

Una nota suelta sin contexto no se puede accionar. Para atarla a algo, en **Campos ocultos** de la pestaña **Preguntas** escribí, separados por coma, los nombres que querés recibir, por ejemplo `ticket,agente`. Después mandás el link con esos valores:

`/f/satisfaccion?ticket=1482&agente=marta`

Cada respuesta guarda `ticket` y `agente` junto a lo que contestó la persona, y aparecen en el CSV y en el webhook. Si el formulario sale de un mail de cierre de ticket, armá ese link con la variable de tu herramienta de soporte. Así el 2 de estrellas llega con el número de ticket al lado.

## Paso 4: la cuenta, con un ejemplo inventado

Abrí la pestaña **Resumen**. Para la calificación general vas a ver cuántas respuestas tuvo cada valor de 1 a 5 y una línea con el **Promedio**. Se calcula sobre respuestas completas.

Ejemplo inventado para ver la mecánica, con 40 respuestas:

| Estrellas | Respuestas |
|---|---|
| 1 | 2 |
| 2 | 2 |
| 3 | 6 |
| 4 | 14 |
| 5 | 16 |

El promedio da 4,0, que suena bien. El CSAT se calcula con las respuestas de 4 y 5: 14 + 16 = 30 sobre 40, o sea 75%. Y quedan 10 personas, una de cada cuatro, que puntuaron 3 o menos. El promedio las esconde y el porcentaje no.

Acostumbrate a anotar los dos números y la cantidad de respuestas. Con 20 respuestas, una sola nota baja mueve el CSAT 5 puntos. Con tan pocas respuestas, esa diferencia es ruido y no un cambio de calidad.

La matriz se resume aparte: para cada fila ves cuántos marcaron Mal, Bien y Muy bien. Si Velocidad tiene la mayoría en Mal y Amabilidad en Muy bien, ya sabés dónde invertir.

## Paso 5: leé las notas bajas una por una

En la pestaña **Respuestas** podés filtrar por rango de fechas y usar **Filtrar por pregunta** con **La respuesta contiene** para ver un valor concreto. Una rutina que funciona en equipos chicos:

1. Una vez por semana, filtrá las respuestas de la semana.
2. Leé las que tienen 1 o 2 y el comentario de **¿Qué podríamos mejorar?**.
3. Anotá en una línea el motivo de cada una. Si el mismo motivo aparece tres veces, es tarea para el tablero.
4. Si sumaste una pregunta de email (la plantilla no la trae), respondele a quien la dejó. Una respuesta rápida muestra que alguien leyó la nota.

Para que no dependa de acordarte, en **Ajustes**, **Notificaciones** podés avisar a personas del workspace o mandar mail a hasta 10 direcciones con cada respuesta. Y como cada envío dispara `forms.response.submitted` en Flow, podés armar un flujo que cree una tarea cuando la calificación sea 2 o menos.

El botón **Exportar CSV** de las respuestas te lleva todo a una planilla si preferís cruzarlo con ventas o con tickets.

## Cuándo mandarla

- **Soporte:** al cerrar el ticket, no al abrirlo. Un mail automático con el link, una hora después.
- **Compras:** a los pocos días de la entrega, cuando el producto ya se usó.
- **Servicios y talleres:** el mismo día, con el recuerdo fresco. También podés mostrar el QR de la pestaña **Compartir** al final del evento.

No la mandes a la vez que el NPS. Dos encuestas seguidas tiran la tasa de respuesta de las dos.

## Qué todavía no hace

Forms no calcula el porcentaje de conformes por sí solo: el Resumen muestra distribución y promedio, y el CSAT lo sacás con la cuenta de arriba. Tampoco hay pruebas A/B, etiquetas sobre las respuestas ni integración nativa con Google Sheets (para eso están el CSV, el webhook y Flow). Los saltos de lógica van solo hacia adelante.

## Costo

Self-host a $0 con AGPLv3, con todas las funciones de Forms. En zerosoft Cloud hay un plan gratis para empezar y después pagás por uso; los asientos no se cobran, así que sumar a alguien de soporte para leer respuestas no cambia la factura. Más detalle en [Forms](/products/forms) y en la [alternativa a Typeform](/compare/typeform-alternative).
