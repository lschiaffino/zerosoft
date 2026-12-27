---
title: "SOP que no se pudre: procedimientos con Docs"
description: "Cómo escribir un SOP en Docs y mantenerlo al día: páginas verificadas con vencimiento, aviso al dueño, plantilla propia, cambios sugeridos y bloqueo de páginas."
date: "2026-12-17"
author: "zerosoft"
tags: ["docs", "notion", "guía"]
---

La guía de Notion sobre [plantillas de SOP para startups](https://www.notion.com/blog/sop-template-for-startups) recomienda partir de una plantilla con propósito, contexto, definiciones, herramientas, roles y procedimiento, y agregar apéndices como preguntas frecuentes, material de lectura, capturas y videos. Es un buen esqueleto.

Lo que ninguna plantilla resuelve es el día en que el procedimiento deja de ser verdad. Alguien cambia de proveedor de facturación, el SOP "Cómo emitir una factura" sigue diciendo lo de antes y una persona nueva lo sigue al pie de la letra. Este post arma un SOP en Docs pensado para ese día: tiene dueño, tiene fecha de vencimiento y se corrige sin romper nada.

## Qué es un SOP y cuándo vale la pena

Un SOP es la versión escrita de algo que se hace más de una vez y que debería salir igual sin importar quién lo haga. No hace falta uno para todo. Escribilo cuando pase alguna de estas tres cosas:

- Una tarea la hace una sola persona y no hay quien la cubra en vacaciones.
- La misma pregunta llega al chat por tercera vez.
- Un error repetido cuesta plata o clientes (una factura mal emitida, un deploy sin avisar).

Para una tarea que hacés una vez al año, una nota de tres líneas alcanza.

## La plantilla: una página, siete bloques

Docs trae una galería de 16 plantillas, pero ninguna es de SOP. Armá la tuya una vez. Creá una página vacía y pegá este Markdown (Docs convierte títulos, listas y tareas en bloques al pegar):

```
## Para qué sirve
Una frase: qué resultado produce este procedimiento.

## Cuándo se usa
El disparador. Ejemplo: "Cuando un cliente pide cambiar de plan".

## Quién lo hace y quién lo revisa
- Responsable:
- Reemplazo:

## Antes de empezar
- [ ] Acceso a:
- [ ] Datos que necesitás tener a mano:

## Pasos
1. Paso con un verbo al principio.
2. Un paso, una acción.

## Si algo sale mal
Qué se revisa primero y a quién se avisa.

## Cómo sabés que terminó
El resultado que se puede ver o comprobar.
```

Después, en el menú de la página, elegí **Guardar como plantilla**. Docs copia la página tal como está en ese momento y la deja en la sección de plantillas de tu workspace, en el inicio de Docs. Cada SOP nuevo arranca de ahí. El tope es de 100 plantillas por workspace, de sobra para este uso.

## Cómo escribir los pasos

Las reglas que más pesan, en orden de importancia:

1. **Un verbo por paso.** "Entrá al panel de facturación" es un paso. "Revisá el panel y fijate que el cliente esté bien" son dos.
2. **El dato exacto, no la referencia.** "Elegí el plan Equipo" funciona. "Elegí el plan que corresponda" obliga a preguntar.
3. **Los pasos opcionales van en un desplegable.** El bloque de lista desplegable (**/** y buscá "desplegable") esconde los casos raros y la página principal queda corta. Se anidan con Tab hasta seis niveles.
4. **Lo peligroso va en un destacado.** Un bloque **Destacado** antes del paso que no tiene vuelta atrás ("Esto envía el mail al cliente") frena a quien lee en diagonal.
5. **Los links van en el momento del paso.** Escribí `[[` y el título de otra página para enlazar el SOP vecino, o `@` para nombrar a una persona. La búsqueda con Cmd+P mira títulos y contenido, así que un título concreto ("Emitir una factura") se encuentra solo.

## La parte que casi nadie hace: el vencimiento

Esta es la razón del título. Docs permite **verificar** una página: en el menú de la página, **Verificar página**, elegís por cuánto tiempo (7, 30, 90, 180 o 365 días, o sin vencimiento) y quién es el dueño. La página muestra un check de "Verificada" y el mismo check aparece en los resultados de búsqueda.

Cuando llega la fecha, el dueño recibe un aviso en la app y por email con un link para revisar la página. Hay un solo aviso por página y por vencimiento. Si el SOP sigue siendo correcto, **Verificar de nuevo**. Si no, se corrige y se verifica. Mientras tanto la página muestra "Verificación vencida", así que quien la abre sabe que no está garantizada.

Una guía razonable para elegir el plazo:

| Tipo de SOP | Plazo |
|---|---|
| Toca plata, contratos o datos de clientes | 90 días |
| Depende de una herramienta que cambia seguido | 90 días |
| Rutina interna estable (ingreso de personal, rituales) | 180 o 365 días |
| Política que no cambia sin decisión explícita | Sin vencimiento |

El inicio de Docs lista la wiki con el estado de verificación de cada página, así que una vez por mes el responsable de operaciones mira qué venció y reparte revisiones. Nadie tiene que acordarse de nada.

Una aclaración: la verificación avisa que hay que revisar, no revisa por sí sola. Si el dueño toca "Verificar de nuevo" sin leer, el check miente. Eso es una cuestión de equipo, no de herramienta.

## Cambios sin pisarse: sugerir en vez de editar

Un SOP con diez personas editando pierde la coherencia. Dos mecanismos ayudan:

- **Sugerir cambios** (menú de la página): lo que se escribe o se borra queda como sugerencia, con inserciones subrayadas y borrados tachados. Quien tiene edición acepta o rechaza de a una o todas, y el dueño de la página recibe un aviso. Quien solo tiene permiso de comentar también puede sugerir. Funciona sobre bloques de texto.
- **Bloquear página**: para un SOP crítico, bloquealo y nadie lo edita hasta que alguien con edición lo desbloquee. Los comentarios siguen abiertos. Cada bloqueo queda en el registro de auditoría. También existe "Desbloquear solo para mí" para corregir algo sin abrirlo al resto.

Si algo sale mal, el **Historial de versiones** guarda las últimas 50 versiones de cada página, muestra qué cambió bloque por bloque y permite restaurar.

## Ejecutar sin ensuciar el original

Para un SOP que se ejecuta con casillas (un checklist de cierre de mes, un alta de cliente), duplicá la página, renombrala con la fecha ("Cierre de mes 2026-12") y tildá ahí. El original queda limpio y las copias son el registro de que se hizo.

## Una semana para pasar de cero a cinco SOPs

1. **Lunes:** guardá la plantilla de arriba.
2. **Martes:** anotá las cinco tareas que más preguntas generan en el chat.
3. **Miércoles y jueves:** escribí dos por día. Pedile a quien hace la tarea que dicte los pasos mientras vos los escribís.
4. **Viernes:** que una persona que nunca hizo la tarea la ejecute siguiendo solo la página. Cada duda es un paso que falta.
5. **Después:** verificá cada página con su plazo y su dueño.

## Lo que Docs todavía no tiene

- No hay una plantilla de SOP incluida: la armás una vez y la guardás.
- El PDF se genera con las fuentes estándar: las páginas en alfabetos como cirílico o griego no salen en PDF (la página ofrece imprimir desde el navegador).

## Cuánto cuesta

Docs es parte de la suite zerosoft y es AGPLv3. En tu propio servidor cuesta $0. En zerosoft Cloud hay plan gratis para empezar y después pagás por uso (almacenamiento, entre otras cosas); los asientos no se cobran, así que sumar a todo el equipo a la wiki no cambia la cuenta. Si ya tenés tus SOP en Notion, [la guía de migración](/blog/migrar-de-notion-a-docs) cubre cómo traerlos, y [la comparación completa](/blog/zerosoft-docs-vs-notion) tiene el detalle. Para armar la wiki alrededor, mirá [Una wiki interna con Docs, paso a paso](/blog/wiki-interna-con-docs) o la página de [Docs](/products/docs).
