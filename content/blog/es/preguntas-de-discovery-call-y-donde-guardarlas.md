---
title: "Preguntas de discovery call y dónde guardar las respuestas"
description: "Nueve preguntas para una primera llamada de ventas, una nota plantilla y cómo convertir las respuestas en campos, tareas y etapas dentro de zerosoft CRM."
date: "2026-12-03"
author: "zerosoft"
tags: ["crm", "ventas", "playbook"]
---

Una discovery call es la primera conversación seria con alguien que podría comprarte. Dura 20 o 30 minutos y tiene una sola misión: decidir si vale la pena seguir. Si sale bien, vos entendés su problema y él entiende que lo entendiste. Si sale mal, quedan tres frases sueltas en una libreta y un "te escribo la semana que viene" que nadie va a cumplir.

HubSpot publica una [guía de preguntas para discovery calls](https://blog.hubspot.com/sales/discovery-call-questions) con una lista larga y una plantilla. Nuestro enfoque es otro: pocas preguntas, y un lugar concreto del CRM para cada respuesta. Una pregunta cuya respuesta no queda guardada en un campo, una nota o una tarea se pierde antes del viernes.

## Antes de la llamada: cinco minutos de preparación

- Abrí la ficha del contacto y leé el timeline de arriba abajo. Si vino por un formulario, mirá qué respondió. Si reservó por Cal, mirá qué escribió en las preguntas de la reserva.
- Anotá en una línea qué hipótesis tenés ("equipo de 8 personas, hoy en planillas"). La llamada sirve para confirmarla o tirarla.
- Creá la nota de la llamada antes de empezar, con la plantilla de más abajo pegada. Durante la llamada solo completás.

## Las nueve preguntas

Las agrupamos en cuatro bloques. Alcanzan para 25 minutos si dejás hablar al otro.

**Situación actual**

1. ¿Cómo lo resuelven hoy? Pedí que te cuenten el último caso real, no el proceso ideal.
2. ¿Quién participa en eso, y quién se entera de cómo salió?

**Problema**

3. ¿Qué pasó la última vez que eso salió mal? Fecha, consecuencia, a quién le tocó arreglarlo.
4. ¿Cuánto tiempo o plata les cuesta por mes? Si no tienen número, pedí una estimación a ojo y anotala como estimación.

**Decisión**

5. ¿Qué cambió para que hablemos ahora y no hace seis meses?
6. ¿Quién más tiene que decir que sí? ¿Y qué le importa a esa persona?
7. ¿Qué probaron antes y por qué no quedó?

**Próximo paso**

8. ¿Qué tendría que pasar en un piloto de dos semanas para que sigan?
9. ¿Cuándo querrían estar funcionando, y qué pasa si no llegan?

La pregunta 3 es la más valiosa y la que más se saltea. Un problema con fecha y consecuencia es real. Un problema descrito en abstracto casi nunca termina en compra.

## La nota plantilla

Pegá esto en una nota del timeline antes de cada llamada y completalo en vivo:

```
Hipótesis previa:
Situación hoy:
Último caso que salió mal (fecha y consecuencia):
Costo estimado por mes (estimación o dato):
Por qué ahora:
Otros que deciden (nombre y qué les importa):
Qué probaron antes:
Criterio de éxito del piloto:
Fecha objetivo y qué pasa si no llegan:
Próximo paso acordado (quién, qué, cuándo):
```

En zerosoft CRM el timeline de cada contacto, empresa y deal tiene una pestaña de notas, y podés fijar una arriba. Fijá la nota de la discovery para que sea lo primero que lea quien retome la cuenta.

## Dónde va cada respuesta

Esta es la parte que la mayoría de las guías deja afuera. Una nota larga se lee una vez. Un campo se puede filtrar, ordenar y mirar en un reporte.

| Respuesta | Dónde se guarda en zerosoft CRM |
|---|---|
| Costo estimado por mes | Campo personalizado numérico en el deal |
| Fecha objetivo | Fecha de cierre del deal |
| Por qué ahora | Campo personalizado de tipo select en el deal (cambio de equipo, auditoría, herramienta que vence, otro) |
| Otros que deciden | Contactos asociados al deal, con la etiqueta de la relación (por ejemplo "decision maker" o "champion") |
| Qué probaron antes | Nota en el timeline |
| Criterio de éxito del piloto | Nota fijada en el deal |
| Próximo paso acordado | Tarea con fecha y responsable |

Los campos personalizados se crean en Ajustes, por objeto: texto, número, fecha, select, selección múltiple, sí/no y otros. Crealos solo si una decisión depende de ellos. Para una discovery alcanzan dos: "Costo mensual estimado" y "Por qué ahora".

## Después de la llamada: diez minutos que valen más que la llamada

1. **Completá los campos** del deal con lo que dijo el comprador. Si no lo dijo, dejá el campo vacío. Vacío es información.
2. **Asociá a las otras personas que deciden.** Si mencionaron a la directora de finanzas y no está en el CRM, creala como contacto y asociala al deal con su etiqueta.
3. **Creá la tarea del próximo paso** con fecha. Es la regla de [higiene del pipeline](/blog/higiene-del-pipeline) que más trabajo hace: un deal abierto sin próxima tarea es una esperanza con monto.
4. **Mové la etapa solo si pasó algo verificable.** "Calificado" significa que hay problema con costo, alguien que decide y una fecha. Si falta una de las tres, el deal sigue donde estaba.
5. **Mandá el resumen por email** dentro de las dos horas, desde el timeline, con una plantilla. Tres líneas: lo que entendiste, lo que acordaron, la fecha del próximo paso. Si el comprador corrige algo, mejor que lo haga ahora.

Para el seguimiento, una [secuencia](/blog/secuencias-de-seguimiento-que-se-cortan-solas) puede recordar al comprador sin que tengas que acordarte. La secuencia se corta sola si responde o reserva una reunión. Enviar como vos depende de tener Gmail conectado.

## Cuándo descalificar

Una buena discovery también termina con un "esto no es para ustedes". Descalificá cuando:

- no hay un problema con fecha ni consecuencia (pregunta 3),
- nadie con poder de decisión va a entrar a la conversación (pregunta 6),
- el costo del problema es menor que el de tu producto.

Cerrá el deal como perdido y elegí el motivo ("Sin presupuesto", "Momento" u otro). Esos motivos alimentan el gráfico de pérdidas de los reportes. Si en tres meses la mitad dice "Momento", el problema está en cómo calificás antes de la llamada.

## Qué no hace todavía

- No hay campos obligatorios: no podés impedir que se cree un deal sin "Costo mensual estimado". Se resuelve con una vista filtrada por campo vacío que revisás en la reunión semanal.
- No hay una plantilla de nota que se cargue sola. La del bloque de arriba se pega a mano, o la guardás en un documento de Docs y la copiás.

## Para llevarte

Nueve preguntas, una nota, dos campos y una tarea con fecha. Si después de cada discovery eso queda cargado, a las tres semanas tenés datos para saber qué tipo de comprador cierra, y qué tipo solo conversa. Eso no lo da ninguna lista de preguntas por sí sola.
