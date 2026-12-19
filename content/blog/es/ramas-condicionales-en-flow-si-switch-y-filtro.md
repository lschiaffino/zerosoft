---
title: "Ramas condicionales en Flow: Si, Switch y Filtro"
description: "Cuándo usar Filtro, Si o Switch para que un flow haga cosas distintas según los datos, con un ejemplo de leads por monto, los 13 operadores y los límites reales."
date: "2026-12-19"
author: "zerosoft"
tags: ["flow", "zapier", "guía"]
---

Un formulario de contacto trae tres tipos de mensajes: gente que quiere comprar, gente que necesita soporte y spam. Si el flow los trata igual, alguien pierde tiempo leyendo lo que no le corresponde. La solución es lógica condicional: que el flow mire los datos y elija un camino.

Zapier resuelve esto con dos piezas, Filter y Paths, y [su blog las explica](https://zapier.com/blog/zapier-paths-conditional-workflows/) con la misma idea: el filtro decide si el Zap sigue o se detiene, y Paths reparte una misma corrida entre varios resultados posibles. Flow tiene tres nodos para lo mismo (Filtro, Si y Switch). Acá va cuándo usar cada uno, cómo se configuran y qué límites tienen hoy.

## Los tres nodos en una línea

- **Filtro**: sigue solo si se cumplen las condiciones. Si no, esa rama se corta y la corrida termina ahí.
- **Si**: tiene dos salidas, Verdadero y Falso. Sirve para un "esto o lo otro".
- **Switch**: compara un valor con una lista de casos. Cada caso tiene su salida, más una salida "Por defecto" para lo que no coincide con ninguno.

La regla práctica: si no te importa qué pasa con lo que no cumple, usá Filtro. Si querés hacer algo distinto en cada caso, usá Si (dos caminos) o Switch (tres o más).

## Cómo se arman las condiciones

Filtro y Si usan el mismo editor. Cada condición tiene tres partes: un valor a la izquierda, un operador y un valor a la derecha. Los valores aceptan plantillas, por ejemplo `{{trigger.body.amount}}` o `{{nodes.classify.output.category}}`.

Con **Agregar condición** sumás las que necesites y el selector **Cumplir** decide cómo se combinan: "Todas las condiciones" o "Alguna condición". Hay un solo modo por nodo. Si necesitás "A y (B o C)", encadená dos nodos: uno con B o C en modo "Alguna" y después otro con A.

Los 13 operadores:

| Operador | Qué hace |
|---|---|
| `equals`, `not_equals` | Si los dos lados son números los compara como números (`10` y `10.0` son iguales); si no, como texto. |
| `contains`, `not_contains` | En texto ignora mayúsculas. Si el valor es una lista, busca un elemento igual. |
| `starts_with` | Texto que empieza con otro, sin distinguir mayúsculas. |
| `gt`, `gte`, `lt`, `lte` | Comparación numérica. Si alguno de los lados no es un número, la condición da falso. |
| `exists`, `not_exists` | El valor está o no está (vacío cuenta como que no está). |
| `is_true`, `is_false` | `true`, `"true"`, `1` y `"1"` cuentan como verdaderos. |

Dos detalles que ahorran confusión. Un nodo sin condiciones da verdadero siempre, así que un Filtro vacío deja pasar todo. Y las comparaciones numéricas fallan en silencio hacia "falso": si `{{trigger.body.amount}}` llega como `"$1.200"`, el signo y el punto hacen que no sea un número, y un `gt` contra 1000 nunca se cumple. Limpiá el dato antes (con un nodo Set o de código) o probalo con una corrida en seco.

## Ejemplo: leads según el monto

Un webhook recibe pedidos de presupuesto con un campo `amount`. Querés tres tratamientos: los de más de 5.000 van a una persona, los de entre 1.000 y 5.000 a otra, y el resto queda en una tabla para revisar una vez por semana.

1. **Trigger de webhook** con el formulario apuntando a su URL.
2. **Filtro** con una condición: `{{trigger.body.email}}` `exists`. Corta los envíos sin email antes de que gasten nada.
3. **Si** con `{{trigger.body.amount}}` `gte` `5000`.
4. Por **Verdadero**: nodo de email al responsable de cuentas grandes.
5. Por **Falso**: un segundo **Si** con `{{trigger.body.amount}}` `gte` `1000`. Verdadero manda email al otro responsable; Falso agrega una fila a una tabla de Flow.

Dos Si en cadena dan tres caminos. Con rangos numéricos esa es la forma natural, porque Switch compara igualdad exacta y no entiende "mayor que".

## Ejemplo: clasificar con IA y repartir con Switch

Cuando la decisión no es numérica sino de texto, Switch es más legible. La plantilla `classifyInbound` que trae Flow hace justo esto: un nodo de IA en modo clasificar pone cada mensaje en una categoría (Ventas, Soporte o Facturación) y un Switch lee `{{nodes.classify.output.category}}`.

En el Switch cargás los casos como lista, uno por fila con **Agregar caso**: `Sales` y `Support`. Cada uno genera una salida (Caso 1, Caso 2) y todo lo demás sale por **Por defecto**. En la plantilla, Facturación cae ahí.

La comparación es de texto exacto, después de resolver las plantillas. `Sales` y `sales` son casos distintos, así que si la categoría la produce una IA, definí las categorías con la misma ortografía que los casos. Y como siempre existe la salida Por defecto, conectala a algo: un aviso a una persona sirve para enterarte de que apareció un valor que no previste.

## Qué pasa con lo que se corta

Cuando un Filtro no deja pasar, el paso queda registrado como cortado ("Se detuvo acá" en el historial) y la corrida sigue su curso por las otras ramas, si las hay. Un corte no dispara reintentos ni la rama de error, así que no hace falta buscar una falla donde solo hubo datos que no cumplieron.

Las ramas que salen de un mismo nodo se recorren en orden, una después de otra. Si dos ramas tienen que terminar juntas, el nodo **Merge / Aggregate** espera a que corran todos los nodos conectados a él y se ejecuta una sola vez. Por eso no conviene conectarlo a las dos salidas de un Si: una de ellas nunca corre y el Merge se queda sin ejecutar.

## Probalo antes de activarlo

El botón **Correr en seco** ejecuta el flow sin mandar emails ni cambiar nada en tus apps. Las condiciones, los pasos de datos y los de IA sí corren, así que ves por qué rama sale cada dato de prueba. Probá un caso por rama, y uno extra con un campo vacío.

## Lo que todavía no hay

Flow no tiene grupos de condiciones anidados dentro de un mismo nodo (se resuelve encadenando, como arriba). Switch compara por igualdad, sin rangos ni comodines. Y cada caso suma una salida al canvas: con muchos casos el flow se vuelve difícil de leer, y ahí conviene separarlo en dos.

## Costo

Self-host cuesta $0 y las corridas no se miden. En zerosoft Cloud se paga por uso (clics, reservas, emails y almacenamiento) y los asientos no se cobran, de modo que agregar ramas no suma una línea a la factura por sí misma. Sobre cómo cuenta Zapier los pasos, mirá [cuántas tareas gasta una automatización](/blog/cuantas-tareas-gasta-una-automatizacion).

Si venís de Zapier, la [comparación completa](/compare/zerosoft-vs-zapier) muestra qué tiene Flow y qué falta. Para el caso en que una rama falla en lugar de cortarse, seguí con [cuando un flow falla](/blog/cuando-un-flow-falla), y para decidir qué automatizar primero, [qué automatizar primero](/blog/que-automatizar-primero). Todo está en [Flow](/products/flow).
