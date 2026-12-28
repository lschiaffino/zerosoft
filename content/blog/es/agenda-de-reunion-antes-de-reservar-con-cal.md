---
title: "Pedí la agenda al reservar: preguntas previas en Cal"
description: "Cómo conseguir que cada reunión llegue con tema, contexto y objetivo: preguntas en la página de reserva, un recordatorio con workflows y dónde leer las respuestas."
date: "2026-11-30"
author: "zerosoft"
tags: ["cal", "reuniones", "agenda"]
---

La mayoría de las reuniones de equipo empiezan con cinco minutos de "bueno, ¿de qué veníamos a hablar?". Quien agenda sabe el tema, quien recibe el pedido no. La agenda suele quedar en un mensaje suelto que nadie encuentra a la hora de la reunión.

Las guías de reuniones, como la de [Calendly sobre cómo llevar una reunión de equipo](https://calendly.com/blog/how-to-run-a-team-meeting), coinciden en que la agenda tiene que existir antes de la reunión. Acá va la versión que podés armar con Cal: la agenda se pide en el mismo momento en que alguien reserva, y las respuestas quedan guardadas junto a la reserva.

## Por qué pedirla al reservar

Cuando alguien elige un horario ya está decidido a hablar con vos. Es el momento en que más disposición tiene a contestar dos o tres preguntas. Si esperás al email de seguimiento, la respuesta llega tarde o no llega.

Pedirla al reservar tiene tres efectos concretos:

- Sabés si la reunión hace falta. Algunas consultas se resuelven con un link.
- Llegás con el contexto leído, y la reunión de 30 minutos rinde como una de 45.
- Podés rutear: un tema de facturación no va al mismo anfitrión que uno técnico.

## Paso 1: tres preguntas, no diez

En **Cal → Event types**, abrí el tipo de evento y buscá **Preguntas personalizadas**. Cada pregunta tiene etiqueta, tipo y si es obligatoria. Los tipos disponibles son: texto, texto largo, número, teléfono, sí/no, desplegable, opción única y casillas múltiples. Las de opciones aceptan hasta 50 opciones.

Un conjunto que funciona para una reunión de trabajo:

1. **¿Qué querés resolver en esta reunión?** Texto largo, obligatoria.
2. **¿Qué tipo de reunión es?** Desplegable: "Decidir algo", "Revisar avance", "Pedir ayuda", "Conocernos". Obligatoria.
3. **¿Hay algún documento que debamos leer antes?** Texto, opcional. Pedí un link.

La segunda pregunta es la que más sirve para ordenar. Con cuatro opciones fijas podés buscar y filtrar después. Con texto libre solo podés leer.

Una regla práctica: cada pregunta obligatoria le resta algo de conversión a la reserva. Dejá obligatoria solo la que no podrías reemplazar con una charla de dos minutos al empezar.

## Paso 2: poné el contexto en la descripción

El tipo de evento tiene un campo de descripción. Usalo para decirle al invitado qué va a pasar y qué tiene que traer. Un ejemplo para una revisión semanal:

> Revisión de 30 minutos. Los primeros cinco repasamos lo que quedó de la semana pasada, después vamos por tus temas en el orden en que los anotaste. Si necesitás una decisión, escribilo en la primera pregunta.

Dos frases alcanzan. Lo importante es que el invitado lea qué se espera de él antes de llegar a las preguntas.

## Paso 3: precargar las respuestas

Las preguntas aceptan valores desde la URL de la página de reserva. Si compartís un link como `/book/tu-handle/revision?tipo=Pedir%20ayuda`, el desplegable aparece ya elegido, siempre que el valor coincida con una de las opciones. Sirve para botones distintos de tu web que apuntan al mismo tipo de evento, o para links dentro de un email.

Los [formularios de ruteo](/blog/formularios-de-ruteo-en-cal) usan el mismo mecanismo: preguntan primero y mandan a la persona al evento correcto con las respuestas ya cargadas, así no contesta dos veces.

## Paso 4: un recordatorio que repita la agenda

Un workflow de Cal manda un email al invitado antes de la reunión. Los pasos pueden ir al invitado o al anfitrión, X minutos antes o después del inicio, cada uno con su asunto y cuerpo. Hay hasta 10 pasos por tipo de evento. Las variables disponibles son `{{guest.name}}`, `{{host.name}}`, `{{event.title}}`, `{{start}}`, `{{end}}`, `{{link}}`, `{{manage}}` y `{{reconfirm}}`, entre otras.

Un paso para el invitado, 24 horas antes (1440 minutos):

> **Asunto:** Mañana: {{event.title}}
>
> Hola {{guest.name}}, nos vemos {{start}}. Si querés que veamos algo puntual, respondé este email con el tema antes de la reunión. Si ya no podés, cambiá o cancelá acá: {{manage}}

Y uno para vos, 60 minutos antes:

> **Asunto:** En una hora: {{event.title}}
>
> Abrí la reserva en Cal → Bookings y leé las respuestas antes de entrar.

Un detalle que conviene saber: las respuestas a las preguntas todavía no están entre las variables de los workflows. Por eso el recordatorio al anfitrión manda a leer la reserva en lugar de copiar el texto. Además, los workflows salen del cron horario, así que un email puede llegar hasta una hora después de lo programado. Para un recordatorio de 24 horas no importa, para uno de 10 minutos sí.

Si activás pasos, reemplazan el recordatorio por defecto de 24 horas. Tenelo presente para no quedarte sin ninguno. Más sobre cómo armar secuencias en [menos ausencias en reuniones con Cal](/blog/menos-ausencias-en-reuniones-con-cal).

## Paso 5: leer las respuestas

Las respuestas se guardan con la reserva. Las encontrás en tres lugares:

- **Cal → Bookings**: al abrir el detalle de una reserva aparece la sección Respuestas. Podés buscar y filtrar por estado y fecha.
- **Webhooks y API**: el payload de `booking.created` incluye `answers`, y `GET /api/v1/calendar/bookings` las devuelve, así que podés mandarlas a una nota o a un ticket.
- **Export CSV**: las respuestas van en una columna.

Eso último importa si hacés una revisión mensual. Exportá, filtrá por la pregunta del tipo de reunión y mirá cuántas fueron "Pedir ayuda". Si son la mitad, quizá necesitás un documento de preguntas frecuentes, no más reuniones.

## Una agenda compartida para la reunión en sí

Las respuestas son el punto de partida. Para la reunión creá una nota en Docs o Notes con tres títulos: decisiones, tareas y temas para la próxima. Pegá las respuestas del invitado arriba. Al terminar, cada tarea sale con responsable y fecha. Las acciones grandes pueden pasar a Track. Lo contamos en [notas de reunión que terminan en tareas](/blog/notas-de-reunion-que-terminan-en-tareas).

## Lo que Cal todavía no hace

- Las respuestas no se pueden insertar en los emails de workflow.
- No hay un campo de "agenda" separado: es una pregunta como cualquier otra.
- El resumen de la reunión lo hace Calls, no Cal, y por ahora solo entra a reuniones de Google Meet.

## Resumen

1. Tres preguntas, una de ellas con opciones fijas.
2. Una descripción de dos frases en el tipo de evento.
3. Un workflow 24 horas antes que pida el tema por email.
4. Leer las respuestas en Bookings antes de entrar.
5. Exportar el CSV una vez al mes y ajustar las preguntas.

El código de Cal es abierto, así que podés revisar cómo se guardan las respuestas, y con self-host quedan en tu base. Si venís de otra herramienta, [migrar de Calendly a Cal](/blog/migrar-de-calendly-a-cal) lleva unos minutos.
