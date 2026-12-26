---
title: "Checklist de offboarding para un equipo chico, con plantilla"
description: "Una checklist de offboarding de 18 tareas con responsable y plazo, y cómo armarla en People para que cortar accesos y recuperar equipos no dependa de la memoria."
date: "2026-12-26"
author: "zerosoft"
tags: ["people", "bamboohr", "guía"]
---

Cuando alguien se va de un equipo de diez personas, nadie tiene un proceso. Se acuerdan del mail, se olvidan de la cuenta de la herramienta de diseño, y tres meses después descubren que la persona sigue con acceso al repositorio. Una checklist de offboarding resuelve eso: una lista corta, con un responsable por tarea y una fecha.

BambooHR publica [una guía con diez consejos de offboarding](https://www.bamboohr.com/blog/exit-formalities-for-offboarding) y una plantilla descargable. Es un buen punto de partida pensado para empresas con un área de RR.HH. Acá va la versión para equipos donde el fundador, el manager y alguien de sistemas son tres personas, o la misma.

## Qué tiene que cubrir

Todo offboarding mueve cuatro cosas:

1. **Conocimiento.** Lo que la persona sabe y no está escrito.
2. **Accesos.** Cuentas, claves y permisos.
3. **Cosas.** Equipos, tarjetas, llaves.
4. **Personas.** Equipo, clientes y la propia persona que se va.

Si una tarea no cae en una de las cuatro, probablemente sobra.

## La plantilla: 18 tareas

Los plazos son días respecto del último día de trabajo. Negativo es antes. Los responsables son los cuatro que usa People: la persona, su manager, IT y HR.

**Antes de salir**

- Acordar la fecha de salida y qué se cuenta y cuándo (HR, -14)
- Avisar al equipo directo (manager, -10)
- Listar clientes y proyectos abiertos de la persona (la persona, -10)
- Elegir quién hereda cada uno (manager, -8)
- Escribir un documento de traspaso por proyecto: dónde está todo, qué está pendiente, quién decide qué (la persona, -7)
- Pasar las reuniones recurrentes a quien las hereda (manager, -5)
- Reunión de traspaso con quien hereda (la persona, -3)
- Agendar la entrevista de salida (HR, -3)

**El último día**

- Devolver notebook, celular y llaves (la persona, 0)
- Revisar que el equipo devuelto funcione y borrarlo (IT, 0)
- Quitar la cuenta de los servicios externos: correo, dominio, herramientas de pago (IT, 0)
- Rotar las claves compartidas que la persona conocía (IT, 0)
- Hacer la entrevista de salida (HR, 0)
- Cerrar el acceso al workspace (HR, 0)

**Después**

- Redirigir el mail y dejar una respuesta automática por 30 días (IT, 1)
- Avisar a clientes quién es el nuevo contacto (manager, 1)
- Confirmar con contabilidad la liquidación final y los días de vacaciones pendientes (HR, 3)
- Revisar a los 30 días que no quedó ninguna cuenta a su nombre (IT, 30)

Son 18 en total. Para un equipo de cinco personas podés borrar la mitad. Lo importante es que lo que dejes tenga nombre y fecha.

## Cómo se arma en People

En [People](/products/people), la pestaña de onboarding maneja las dos checklists. Para offboarding:

1. En **Plantillas**, tocá **Nueva plantilla** y elegí el tipo **Offboarding**.
2. Con **Agregar tarea**, cargá cada una con su título, un detalle, **Quién la hace** (La persona, Su manager, IT o HR) y los **Días desde la fecha de salida**. El campo acepta de -365 a 365, y una plantilla guarda hasta 100 tareas.
3. Cuando alguien se va, abrí su ficha y usá **Offboarding**. Pide el **Último día**, la **Checklist de salida** que querés iniciar y una casilla, **Sacar del workspace**.
4. Al confirmar, los plazos se calculan desde el último día, y cada responsable ve sus tareas.

Algunas cosas que pasan solas:

- La ficha queda en estado "Por salir". Si el último día ya pasó, la ficha avisa "Pasó la fecha de salida: confirmala" y la cerrás con **Cerrar salida**. Si cambian los planes, está **Cancelar salida**.
- Los bloqueos que las licencias aprobadas de la persona dejaban en su agenda de Cal se cancelan desde el último día.
- Se registra el cambio de estado en el historial de la ficha.
- Quien tiene una tarea abierta recibe un recordatorio en la app y por mail el día antes, el día del vencimiento y el día después, a las 9:00 de su zona horaria.
- La persona que se va ve solo sus tareas. Lo que hacen IT o HR, como quitar accesos o la entrevista, no lo ve.

## Cortar accesos de verdad

La casilla **Sacar del workspace** hace lo mismo que sacar a alguien desde **Ajustes › Miembros**: corta sus claves de API y su acceso a Cal, Chat, Talk, Track y Docs, y lo que tenía compartido. Requiere ser owner o admin del workspace, y un admin no puede sacar a otro admin. Si no se puede, no se cambia nada en la ficha.

Dos límites. La casilla corta el acceso a zerosoft y nada más: el correo, el dominio y las herramientas de terceros quedan en las tareas de IT. Y corta ahora, no a las 18:00 del último día, así que marcala cuando termine la jornada o dejá ese paso como tarea de HR con plazo 0.

## La entrevista de salida

People tiene un formulario propio: motivo principal (otro trabajo, sueldo, crecimiento, manager, mudanza, personal, despido, desempeño u otro), cuánto nos recomendaría de 0 a 10, si se puede volver a contratar, qué le gustó, qué podría mejorar y notas de HR. Solo la ve HR, queda cifrada, y cada vista se registra en la auditoría.

Para que sirva, hacela con las mismas cinco preguntas cada vez:

1. ¿Qué te hizo empezar a buscar otro trabajo?
2. ¿Qué parte de tu trabajo te gustaba más?
3. ¿Qué te hubiera hecho quedarte?
4. ¿Qué le dirías a tu reemplazo sobre cómo funciona acá?
5. ¿Volverías a trabajar con nosotros?

Con cinco o seis salidas ya vas a ver patrones. Con una, no saques conclusiones.

## Automatizarlo con Flow

El offboarding dispara el evento `people.offboarded`, que podés usar como disparador en [Flow](/products/flow). Un flow simple puede avisarle a IT por un canal de [Chat](/products/chat) con el nombre y la fecha, o crear tareas en [Track](/products/track). Solo funciona con flows armados por HR. Los cambios de campos de la ficha no disparan nada.

## Qué falta

People todavía no tiene un paquete de documentos de salida para firmar ni integra con sistemas de sueldos, así que la liquidación final sigue siendo una tarea manual para HR. Tampoco quita accesos en servicios que no sean zerosoft. El detalle fila por fila está en la tabla de paridad de [People](/products/people), y la comparación completa en [zerosoft vs BambooHR](/compare/zerosoft-vs-bamboohr).

## Costo

People viene con el core: en tu servidor cuesta $0 y en zerosoft Cloud no se cobran asientos. BambooHR cotiza según el tamaño de la empresa, con los números en [su página de precios](https://www.bamboohr.com/pricing). Para un equipo chico, el costo de una checklist es el tiempo de escribirla una vez. Pegá la plantilla de arriba, borrá lo que no aplique y tenela lista antes de que alguien la necesite.
