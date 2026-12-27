---
title: "Método Cornell en Notes: una plantilla de tres zonas para clases y reuniones"
description: "Cómo armar notas Cornell (pistas, apuntes y resumen) en Notes, guardarlas como plantilla, repasarlas con recordatorios y encontrarlas con operadores de búsqueda."
date: "2026-12-25"
author: "zerosoft"
tags: ["notes", "evernote", "guía"]
---

El método Cornell divide cada página en tres zonas: una columna angosta de pistas, una columna ancha de apuntes y un resumen al pie. Evernote lo explica en su [guía para tomar notas](https://evernote.com/guides/take-notes) y ofrece una plantilla para copiar. La idea sirve para algo más que estudiar: también funciona en reuniones largas, llamadas con clientes y lecturas técnicas.

Este post muestra cómo armarlo en Notes, la app de notas de zerosoft, con una plantilla propia, un repaso programado y una búsqueda que sirve para estudiar. Al final está la lista de lo que Notes todavía no hace.

## Por qué funciona

El método no trata de anotar más. Trata de obligarte a volver a tus notas dos veces: una al escribir las pistas y otra al resumir. Eso cambia tres cosas:

1. **Anotás sin ordenar.** Durante la clase o la reunión solo usás la columna ancha.
2. **Las pistas son preguntas.** Al terminar, escribís al costado una pregunta por cada bloque de apuntes. Escribirla te obliga a releer.
3. **El resumen se escribe sin mirar.** Tres frases propias al pie. Si no podés escribirlas, sabés qué no entendiste.

## La plantilla, paso a paso

Hace falta una sola nota con una estructura fija. En Notes:

1. Creá una nota nueva y poné como título `Cornell: tema, fecha`.
2. Insertá una tabla de dos columnas y una fila. En la columna izquierda escribí `Pistas` y en la derecha `Apuntes`.
3. Debajo de la tabla, agregá un título `Resumen` y una línea vacía.
4. Debajo del resumen, agregá un título `Para repasar` con una lista de tareas con una casilla: `Releer y responder las pistas sin mirar los apuntes`.
5. Guardala como plantilla con "Guardar como plantilla", en el menú de más acciones de la nota. Notes trae nueve plantillas de fábrica y deja guardar hasta 100 propias. La tuya aparece en la galería y se abre también desde Cmd+K.

La próxima vez, abrís la galería, elegís `Cornell` y empezás a escribir en la columna derecha. Cuatro elementos, ninguna decisión de formato.

Una variante para reuniones: cambiá `Pistas` por `Preguntas` y el resumen por `Decisiones`. Para el seguimiento posterior, leé [notas de reunión que terminan en tareas](/blog/notas-de-reunion-que-terminan-en-tareas).

## Un ejemplo completo

Una clase de estadística, nota `Cornell: regresión lineal, 2026-12-14`:

| Pistas | Apuntes |
|---|---|
| ¿Qué minimiza la recta? | Mínimos cuadrados: la suma de los cuadrados de los residuos. Residuo = dato real menos dato predicho. |
| ¿Qué dice R²? | Qué proporción de la variación explica el modelo. Va de 0 a 1. No prueba causalidad. |
| ¿Cuándo desconfiar? | Si los residuos muestran un patrón (curva, abanico) o hay datos muy lejanos que arrastran la recta. |

**Resumen.** La regresión lineal ajusta una recta que reduce el error cuadrático total. R² mide cuánto explica, pero no dice si la relación es causal. Los residuos con forma indican que el modelo es el equivocado.

Fijate en el tamaño: tres pistas para una hora de clase es poco, y está bien. Si una clase te da quince pistas, tus bloques son demasiado chicos.

## El repaso: dónde se gana el método

Anotar con Cornell sin repasar es solo una plantilla linda. Lo que le da valor es el intervalo. Un calendario simple:

- **Mismo día:** completá pistas y resumen.
- **A los dos días:** tapá la columna de apuntes y respondé las pistas en voz alta.
- **A la semana:** releé solo el resumen.

En Notes, cada nota admite un recordatorio con fecha y hora, que llega en la app y por mail, con atajos de horario. Es uno por nota, así que programá el próximo repaso y, cuando lo hagas, ponelo de nuevo para la fecha siguiente. Es un paso manual. Notes no calcula intervalos de repetición espaciada.

## Encontrar lo que estudiaste

Las notas Cornell se acumulan rápido. Tres hábitos para que se puedan encontrar:

- **Título con el tema y la fecha**, como el del ejemplo. La búsqueda pesa más el título que el cuerpo.
- **Una etiqueta por materia o cliente**, en minúsculas: `estadistica`, `acme`. Notes unifica mayúsculas y reemplaza espacios por guiones.
- **Una búsqueda guardada.** Los operadores de búsqueda incluyen `tag:`, `notebook:`, `intitle:`, `created:` y `updated:`. Escribí `intitle:cornell tag:estadistica` y guardala: queda en la barra lateral y también aparece en Cmd+K. Con `updated:week-2` podés ver qué tocaste en las últimas dos semanas, útil la noche antes de un examen.

Para conectar temas, usá enlaces entre notas: escribí `[[` y elegí la otra nota. La nota enlazada muestra desde dónde la enlazaron, así que un concepto como "mínimos cuadrados" reúne todas las clases donde apareció.

## Si estudiás con otras personas

Las notas de Notes son personales. Podés compartir una con otra persona del workspace o con un link público de solo lectura que cortás cuando quieras. Si cada integrante hace su propia nota Cornell de la misma clase y las comparten, la comparación de pistas es un buen ejercicio de grupo.

## Pasar de Evernote

Si ya tenés notas en Evernote, Notes importa archivos ENEX, así que podés llevar tus libretas y probar la plantilla con material que ya conocés. Si querés el recorrido completo, está en [migrar de Evernote a Notes](/blog/migrar-de-evernote-a-notes). Y si tu instalación es propia, las notas viven en tu base de datos, no en el servidor de otra empresa.

## Lo que Notes todavía no hace

- **No hay una plantilla Cornell de fábrica.** La armás una vez, como arriba.
- **No hay columnas libres.** La estructura de dos zonas se arma con una tabla.
- **Los repasos son manuales.** Un recordatorio por nota, sin algoritmo de repetición espaciada.
- **No hay edición simultánea.** Compartir es para leer o para turnarse.

## Resumen para llevar

- Tres zonas: pistas, apuntes y resumen.
- Anotá en la columna ancha, escribí las pistas al terminar, resumí sin mirar.
- Guardá la estructura como plantilla y abrila desde Cmd+K.
- Repasá a los dos días y a la semana, con un recordatorio cada vez.
- Título con tema y fecha, una etiqueta por materia, una búsqueda guardada.
