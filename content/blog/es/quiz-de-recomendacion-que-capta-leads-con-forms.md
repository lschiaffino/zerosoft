---
title: "Quiz de recomendación que capta leads, paso a paso en Forms"
description: "Cómo armar un quiz que recomienda un plan según las respuestas y deja el contacto en tu CRM: puntos por opción, finales por puntaje, UTM y qué mirar en las métricas."
date: "2026-12-08"
author: "zerosoft"
tags: ["forms", "typeform", "guía"]
---

Un quiz de recomendación hace una pregunta útil para quien responde ("¿qué plan me conviene?") y una útil para vos ("¿a quién le hablo y de qué?"). Al final la persona ve una recomendación y vos te quedás con un email y con las respuestas que la justifican. Typeform tiene [plantillas de quizzes para captar leads](https://www.typeform.com/templates/c/quizzes/lead-generation-quizzes/) y [casos publicados](https://typeform.com/help/a/how-beardbrand-generated-150-k-leads-with-a-stylish-personality-quiz-360054175992) que muestran la idea. Esta es la versión para Forms, la app de formularios de zerosoft, con lo que hace cada pieza y dónde están sus límites.

## El ejemplo que vamos a armar

Un estudio de diseño inventado (los números son de ejemplo) ofrece tres paquetes de mantenimiento para sitios web. El quiz tiene cuatro preguntas, un email y tres finales:

- **Autoservicio:** una guía y una llamada de 15 minutos.
- **Base:** cambios mensuales y soporte por email.
- **Completo:** cambios ilimitados y reunión quincenal.

La idea es que cada respuesta sume puntos, y que el total decida qué final se muestra.

## Paso 1: empezá desde la plantilla Quiz

En Forms tocá **Nuevo formulario** y elegí la plantilla **Quiz**, con **Con lógica** activado. Trae tres preguntas de ejemplo, una variable de puntaje llamada `score` y dos finales ("Sacaste {{score}} de 3"). Sirve para ver la mecánica funcionando. Después la vas a cambiar entera, pero conviene tenerla abierta al lado de lo que armás.

La variable `score` existe siempre, y en cualquier texto de pregunta o de final podés insertar `{{score}}` para mostrar el total.

## Paso 2: preguntas con puntos por opción

En la pestaña **Preguntas** agregá opciones múltiples. Cada opción tiene un campo de puntos (el editor lo llama "Puntos de la opción n"): cuando alguien la elige, ese número se suma a `score`. Admite valores negativos, de -1000 a 1000.

Para el estudio de ejemplo:

| Pregunta | Opciones y puntos |
|---|---|
| ¿Cuántas veces cambia tu sitio por mes? | Casi nunca (0), Una o dos veces (1), Más de tres (2) |
| ¿Quién lo edita hoy? | Yo mismo (0), Alguien del equipo a ratos (1), Nadie sabe cómo (2) |
| ¿Qué pasa si el sitio se cae un día? | Nada grave (0), Perdemos consultas (1), Perdemos ventas (2) |
| ¿Cuánto tiempo querés dedicarle? | Me encanta hacerlo (0), Lo justo (1), Cero (2) |

El máximo es 8 puntos y el mínimo 0. Un truco de diseño: no pongas siempre la opción de más puntos al final. Si la gente lo nota, contesta para el resultado que quiere y no el que le corresponde.

## Paso 3: tres finales y las reglas que los eligen

En **Finales** usá **Agregar final** hasta tener tres: `end_self`, `end_base` y `end_full`. En cada uno escribí la recomendación. Podés insertar el nombre y el puntaje: "Gracias, {{name}}. Sacaste {{score}} de 8: te conviene el paquete Base". Cada final puede además redirigir a una dirección https (por ejemplo la página del paquete o un calendario de reservas), con las respuestas y el puntaje como parámetros de la URL.

Ahora la lógica. Abrí la pestaña **Lógica**, elegí la última pregunta (el email, que viene en el paso 4) y creá tres reglas, en este orden:

1. Si **Variable** `score` **es al menos** 6, **saltar a** Final `end_full`.
2. Si `score` **es al menos** 3, **saltar a** Final `end_base`.
3. **Siempre**, **saltar a** Final `end_self`.

El orden importa. El editor lo dice: las reglas se ejecutan en orden cuando alguien sale de la pregunta, y gana el primer salto que coincide. Un puntaje de 7 cumple las dos primeras condiciones y se queda con la primera. La tercera, sin condiciones, es la red de seguridad para el resto.

## Paso 4: el email antes del resultado

Poné la pregunta de email como **obligatoria** y como última, justo antes de que se vea el final. Es la decisión de diseño más discutible del quiz y vale pensarla:

- **Email antes del resultado:** casi todos los contactos que consigas son personas que querían ver su recomendación. Pero parte de la gente abandona en esa pregunta.
- **Resultado antes del email:** más gente termina, pero el final cierra la respuesta y ya no hay dónde pedir el contacto.

En la pestaña **Resumen** de Forms vas a ver el **Abandono** por pregunta: el porcentaje de visitas que llegó a cada una. Es el dato para decidir. Si el 60% llega a la pregunta del email y solo el 30% la contesta, probá con un texto que explique para qué se usa, o agregá la casilla de consentimiento en **Campos ocultos, variables y consentimiento**.

Las respuestas parciales (quien dejó el quiz a la mitad) se guardan solo si la persona acepta que se envíen, así que no cuentes con ellas como lista de contactos.

## Paso 5: saber de dónde viene cada respuesta

En ese mismo bloque de opciones avanzadas, en **Campos ocultos**, escribí `utm_source, utm_campaign`. Cuando compartas el quiz con un link como `/f/tu-formulario?utm_source=newsletter&utm_campaign=diciembre`, cada respuesta guarda esos valores sin que la persona los vea. Si embebés el quiz con el modo **Embeber en línea**, el marco le pasa los parámetros UTM de la página.

## Paso 6: que el contacto llegue al CRM

En **Ajustes**, sección **Integraciones**, activá **Crear un contacto en CRM con cada respuesta** y elegí qué pregunta es el email y cuál el nombre. Requiere tener la app [CRM](/products/crm) en el workspace.

Dos reglas que conviene conocer:

- Un email nuevo crea un contacto. Si ese email ya pertenece a un contacto, la respuesta queda como una nota aparte marcada como no verificada y el contacto no se toca. Cualquiera puede escribir el email de otra persona en un formulario público.
- El contacto recibe los campos que mapeaste. El puntaje y las demás respuestas no se copian al contacto: están en la respuesta de Forms, en el CSV exportado y en el webhook.

Si querés que el puntaje dispare algo (etiquetar, avisar a ventas cuando el final es `end_full`), usá el disparador **Forms: respuesta enviada** en [Flow](/products/flow). El evento trae las respuestas, los campos ocultos, las variables (ahí va `score`) y el final.

## Paso 7: publicar y medir

Tocá **Publicar** y en **Compartir** elegí cómo mostrarlo: link público, embed, iframe, botón con popup o código QR. Para una campaña con fecha, podés cerrarlo por fecha o por cantidad de respuestas.

Qué mirar en la primera semana:

1. **Tasa de finalización** (visitas que terminan en respuesta). Si es baja, acortá.
2. **Abandono por pregunta.** Una caída fuerte en una sola pregunta apunta a esa pregunta, no al quiz.
3. **Reparto de finales.** Si el 90% cae en `end_self`, los cortes de puntaje están mal puestos para tu público. Cambiá los 6 y 3 de las reglas, no las preguntas.

## Límites de Forms hoy

- No hay editor de fórmulas: las variables admiten asignar, sumar, restar, multiplicar y dividir. Para un quiz de puntos alcanza.
- Los saltos solo van hacia adelante o a un final, igual que en Typeform.
- Todavía no hay pruebas A/B de dos versiones del quiz, ni pagos dentro del formulario, ni dominio propio para formularios. Tampoco hay integraciones nativas como Google Sheets ni app de Zapier: el camino es CSV, webhook firmado, la API y Flow.
- Un formulario admite hasta 20 finales, 150 preguntas y 20 reglas por pregunta.

## Precio

Self-host cuesta $0 con el core AGPLv3 completo. En zerosoft Cloud los asientos no se cobran: pagás por uso. Con el quiz en tu propio servidor, las respuestas y los emails capturados quedan en tu base de datos, no en la de un proveedor de formularios. Para el panorama completo de la comparación mirá [Forms contra Typeform](/compare/typeform-alternative), y si tu pregunta es otra, la [encuesta NPS con Forms](/blog/encuesta-nps-con-forms) usa las mismas reglas de lógica con otro objetivo.
