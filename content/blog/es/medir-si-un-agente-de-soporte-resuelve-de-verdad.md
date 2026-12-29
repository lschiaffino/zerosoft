---
title: "Cómo medir si tu agente de soporte resuelve de verdad"
description: "Qué cuenta como resolución cuando contesta una IA, qué números mirar además de la tasa de resolución y cómo se leen en la pestaña Analítica de Agents, con una rutina semanal de 20 minutos."
date: "2026-12-29"
author: "zerosoft"
tags: ["agents", "soporte", "metricas"]
---

"Nuestro agente resuelve el 70% de las consultas." La frase se escucha en todos lados y casi nunca viene con la definición de "resuelve". Si el visitante se cansó y cerró la ventana, ¿resolvió? Si el agente contestó algo equivocado con mucha seguridad y nadie se quejó, ¿resolvió?

Intercom, que vende su propio agente de IA, publicó una [guía de indicadores de soporte](https://www.intercom.com/learning-center/customer-service-kpis) que separa la resolución confirmada de la supuesta y distingue la participación de la IA de la resolución. Es una buena base. Acá la llevamos a un equipo chico que tiene un agente en su sitio y quiere saber, con los datos que ya tiene, si está haciendo bien su trabajo. Y te contamos qué mide Agents por su cuenta y qué no.

## Tres definiciones antes de mirar un número

**Participación.** De todas las conversaciones que entraron, cuántas tocó el agente. Si el 90% pasa por el agente pero el agente no resuelve nada, ese 90% solo te dice que el widget está bien ubicado.

**Resolución supuesta.** El agente contestó y nadie intervino. Es la más fácil de medir y la más generosa: incluye al visitante que se fue sin decir nada.

**Resolución confirmada.** Alguien dijo que le sirvió: un pulgar arriba, un "gracias, listo", un CSAT de 4 o 5. Es más baja y más honesta.

Con la primera sola te autoengañás. La gracia está en mirar las tres juntas y en notar cuánto se separan.

## Qué mide Agents

En la pestaña Analítica de cada agente, con rango de 7, 30 o 90 días, vas a ver:

- **Conversaciones y resueltas.** Una conversación cuenta como resuelta cuando el agente respondió al menos una vez y no se derivó a una persona. Es una resolución supuesta, y conviene leerla así. Las pruebas del playground no entran en la cuenta.
- **Derivaciones, con el motivo.** Cada derivación queda clasificada: por una palabra clave que configuraste, por una falla del modelo o por decisión del agente (con el texto que dio).
- **Pulgares.** Cada respuesta del agente se puede marcar con pulgar arriba o abajo. Es la señal más directa, pero llega en poca cantidad: mirá cuántos son además del porcentaje.
- **Errores por herramienta y corridas que llegaron al tope de pasos.** Si el agente llama a una herramienta que falla seguido, las respuestas que dependen de ella salen flojas aunque el texto suene bien.
- **Desglose por canal.** Conversaciones, resueltas y derivadas por canal, con Flow separado de la API.
- **Temas.** Agrupados por palabras clave o, con el puntaje con IA prendido, con el tema que le asignó el modelo a cada conversación.

Lo que Analítica no tiene es una resolución confirmada por el cliente en sentido estricto. Lo más cercano es combinar los pulgares con el puntaje de calidad, que viene a continuación.

## Puntaje de calidad: CSAT estimado y tu propio scorecard

En Instrucciones, sección Scorecard de calidad, podés prender el puntaje con IA. Viene apagado por defecto, porque gasta cuota de IA del workspace. Prendido, cada conversación se puntúa media hora después de que queda quieta, hasta 300 por día por agente, y recibe:

- una satisfacción estimada de 1 a 5,
- el sentimiento (positivo, neutro o negativo),
- un tema,
- si quedó resuelta,
- y un veredicto de cumple o no cumple por cada criterio de tu scorecard.

Es una estimación hecha por un modelo, no la opinión del cliente. Sirve para ordenar qué revisar, no para presentarle un número a un inversor.

El scorecard admite hasta 10 criterios, uno por línea. Escribilos como cosas que se pueden verificar leyendo la conversación:

```
Saluda al visitante por su nombre cuando lo tiene
Ofrece una reunión cuando preguntan por precios
No promete plazos de entrega
Cita la política de devoluciones si se menciona un reembolso
```

Un criterio como "es amable" no sirve: el modelo siempre dice que sí. Uno como "no promete plazos de entrega" sí, porque la respuesta se puede comprobar en el texto.

## La cola "Para revisar"

Agents junta en una cola las conversaciones puntuadas con CSAT de 2 o menos, o con algún criterio del scorecard en falla, que nadie marcó como revisadas. Abrís cada una, leés, y marcás "Revisada" con una nota si hace falta. La cola baja a cero o no, pero lo importante es que cada falla termine en una acción: un artículo de ayuda nuevo, una instrucción más clara en el brief o una palabra más en la lista de derivación.

## Alertas cuando algo se rompe

Entre una revisión y la siguiente, un cambio en tu producto puede romper el agente un martes a la tarde. Agents chequea cada hora los pulgares abajo, los errores de herramientas y los topes de pasos, y los compara con el promedio por hora de los siete días anteriores. Si la última hora llega a un mínimo (3 pulgares abajo, 5 errores de herramientas o 3 topes de pasos) y es al menos tres veces ese promedio, el dueño del workspace recibe un email. Hay un tope de un aviso cada 6 horas por agente, y se apaga agente por agente.

## Una rutina semanal de 20 minutos

1. **Abrí Analítica en 7 días.** Anotá conversaciones, resueltas, derivaciones y pulgares abajo. Tres números en una planilla alcanzan para ver la tendencia.
2. **Compará con la semana anterior.** Un salto en la resolución supuesta sin cambio en pulgares ni CSAT huele a visitantes que abandonan. Una caída con pulgares estables suele ser un tema nuevo que el agente no cubre.
3. **Mirá los motivos de derivación.** Si una palabra clave concentra muchas, o es demasiado general o es un tema que merece su artículo de ayuda.
4. **Vaciá la cola Para revisar.** Diez minutos, con una acción por cada falla.
5. **Cambiá una sola cosa.** Un artículo, una instrucción o un criterio. Si cambiás cinco, no sabés cuál movió el número.
6. **Probá el cambio antes de publicarlo.** Agents permite repartir un porcentaje de las conversaciones nuevas a una versión guardada y comparar resolución, derivaciones, pulgares y CSAT contra la actual. Para el paso a paso, mirá nuestra guía para [probar un agente antes de publicarlo](/blog/probar-un-agente-de-ia-antes-de-publicarlo).

## Qué no vas a poder medir acá

Dos aclaraciones para no prometer de más. Agents no mide costo por resolución como una cifra lista: el uso de IA se factura por tokens, y esa cuenta la ves en el consumo del workspace. Y la resolución sigue siendo supuesta: ninguna herramienta sabe qué pensó el cliente cuando cerró el chat. Por eso la combinación de pulgares, CSAT estimado y revisión humana de una muestra vale más que cualquier porcentaje solo.

Todo esto corre en el mismo producto que tus conversaciones, tu CRM y tu base de ayuda, y si hacés self-host los datos de cada conversación quedan en tu propia base. Con un agente nuevo, la primera semana mirá los números sin tocar nada. La segunda ya sabés dónde duele.
