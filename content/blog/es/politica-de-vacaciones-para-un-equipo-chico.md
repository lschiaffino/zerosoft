---
title: "Política de vacaciones para un equipo chico: cuatro modelos y cómo cargarlos en People"
description: "Cuatro modelos de política de vacaciones y licencias para equipos de 5 a 30 personas, con los campos exactos para cargarlos en People: devengamiento, arrastre, tope, antigüedad y aprobación."
date: "2026-12-15"
author: "zerosoft"
tags: ["people", "licencias", "rrhh"]
---

Casi todo equipo chico arranca con la política de vacaciones en la cabeza del fundador. Funciona hasta que alguien pregunta cuántos días le quedan, dos personas piden la misma semana de enero, o entra la primera persona de otro país con otros feriados. Ahí hace falta algo escrito, y también un lugar donde los saldos se calculen solos.

Este post tiene cuatro modelos de política que alcanzan para la mayoría de los equipos de 5 a 30 personas, y para cada uno, cómo se carga en [People](/products/people). Los números son ejemplos para copiar y ajustar. Los mínimos legales dependen de tu país: revisalos antes de fijar los días.

## Antes de elegir un modelo: cinco decisiones

Toda política responde las mismas preguntas. Escribilas antes de abrir ninguna herramienta.

1. **¿Cuántos días por año?** Un número por política, no un rango.
2. **¿Cuándo se devengan?** Todos el 1 de enero, un poco cada mes, o con cada período de pago.
3. **¿Qué pasa con lo que sobra?** Se pierde, se arrastra todo o se arrastra hasta un máximo.
4. **¿Hay un techo de saldo?** Evita que alguien junte 60 días y se vaya dos meses.
5. **¿Quién aprueba y con cuánto aviso?** El manager directo es lo más simple. El aviso mínimo lo acordás por escrito, porque People no lo impone.

Esa última aclaración es real: People valida que no haya solapamiento con otro pedido, que alcance el saldo y que el rango tenga días hábiles, pero no bloquea pedidos por anticipación mínima ni por cuántas personas del mismo equipo están afuera. Eso queda entre quien pide y quien aprueba.

## Modelo 1: bolsa anual fija

El más común. Todos tienen 15 días hábiles por año, se cargan el 1 de enero y lo que sobra pasa hasta un máximo.

En **Licencias**, dentro de la configuración, creá una política nueva:

- Nombre: `Vacaciones`
- Tipo: Vacaciones
- Devengamiento: Anual, el 1 de enero
- Días por año: 15
- Arrastre hasta: 5
- Tope de saldo: vacío
- Permitir medio día: sí

Dos detalles que conviene saber. El primer año se prorratea desde la fecha de ingreso: quien entra el 1 de julio recibe aproximadamente la mitad. Y el arrastre se aplica al cerrar el año: si alguien termina diciembre con 9 días, pasan 5 al año siguiente. La ficha avisa cuántos días vencen a fin de año, así nadie se entera tarde.

## Modelo 2: más días con la antigüedad

Para retener a quien lleva años en el equipo, sin armar una política por persona. Base de 14 días, y subís a 18 desde el año 3 y a 21 desde el año 5.

La política es la misma, con dos cambios:

- Devengamiento: Mensual (así la subida se nota mes a mes y no de golpe)
- Días por año: 14
- Más días con la antigüedad: `3=18, 5=21`

El campo se lee como "desde el año 3, 18 días por año". People cuenta los años desde la fecha de ingreso que figura en la ficha, de modo que no hay que recordar aniversarios: el devengamiento sube solo ese día. Revisá que las fechas de ingreso estén bien, porque de ahí sale todo.

## Modelo 3: licencia por enfermedad aparte

Mezclar días de enfermedad con vacaciones castiga a quien se enferma y distorsiona los saldos. Mejor una segunda política:

- Nombre: `Enfermedad`
- Tipo: Enfermedad
- Devengamiento: Anual, el 1 de enero
- Días por año: 10
- Arrastre hasta: 0
- Permitir medio día: sí

Con el arrastre en cero, el saldo vuelve a 10 cada enero. Cada pedido elige su política, así que quien se enferma no toca sus vacaciones. La aprobación llega a la misma persona, y la licencia aprobada aparece como "Fuera hasta" en el directorio sin mostrar el tipo: tus compañeros ven que alguien no está, no por qué.

## Modelo 4: sin saldo, solo registro

Algunos equipos prefieren confianza en vez de contadores: "tomate lo que necesites, avisá y coordiná". Se puede llevar así en People, con una limitación que decimos de frente: hoy no existe una política "ilimitada" con reglas propias, como un mínimo obligatorio de días o un tope por tanda. Lo que hay es una política con devengamiento **Sin saldo (solo registro)**.

Con ella, los pedidos pasan por aprobación y quedan registrados, pero People no compara contra ningún saldo. Sirve para tener el calendario del equipo completo y ver cuántos días tomó cada persona. No te avisa si alguien lleva diez meses sin descansar: eso lo mirás vos.

Hay un quinto caso parecido, la bolsa manual: devengamiento **A mano, por HR**. Arranca en cero y HR suma o resta días en la ficha con fecha y nota, por ejemplo "+1 día por guardia del 24/12". Queda un historial de quién hizo cada ajuste y la persona lo ve. Es útil para días compensatorios.

## Feriados y países

Los pedidos descuentan solo días hábiles: sábados, domingos y feriados del país de la persona no cuentan. People trae feriados nacionales cargados para Argentina, Brasil, México, Estados Unidos, España y Colombia, y podés sumar los tuyos (el día del aniversario de la empresa, un puente). Para otro país tenés que cargar los feriados a mano.

Si tu equipo está repartido, limitá cada política por área, ubicación, país o tipo de contratación. Una política sin límites vale para todos. Una limitada a `Argentina` solo aparece para las personas con ese país en la ficha, así que podés tener 15 días para el equipo de Buenos Aires y 20 para el de Madrid sin que nadie vea la política del otro.

## Qué pasa cuando alguien pide días

1. La persona elige política y fechas. Con medio día habilitado, puede pedir la mañana o la tarde de un solo día.
2. People rechaza el pedido si se solapa con otro, si el rango no tiene días hábiles o si el saldo no alcanza.
3. Le llega un aviso al manager directo. Si no tiene, a HR.
4. Al aprobar, se bloquea la agenda de la persona en [Cal](/products/cal) para esos días, de modo que nadie le reserva una reunión mientras está afuera, y se dispara el evento `people.timeoff.approved` para usarlo en [Flow](/products/flow).
5. Si cambian los planes, el pedido se edita o se cancela antes de que termine. Uno aprobado que se edita vuelve a aprobación y libera la agenda hasta que se apruebe de nuevo.

Un saldo a futuro también se puede consultar: elegís una fecha de hasta dos años adelante y ves cuántos días tendrá cada persona ese día, con lo devengado, el arrastre y lo ya aprobado. Es la respuesta rápida a "si me tomo septiembre, ¿llego?".

## Plantilla para pegar en tu wiki

Copiá esto en un doc de [Docs](/products/docs) y completá los corchetes:

```
Vacaciones: [15] días hábiles por año, se cargan el 1 de enero.
Antigüedad: [18] días desde el año [3], [21] desde el año [5].
Arrastre: hasta [5] días al año siguiente. Lo que exceda se pierde.
Pedidos: por People, con [15] días de aviso para tandas de más de 5 días.
Aprobación: tu manager directo. Si hay conflicto, gana el primer pedido.
Enfermedad: [10] días por año, sin arrastre, aviso el mismo día.
Feriados: los nacionales de tu país más [los de la empresa].
```

People permite crear un manual de políticas en Docs y pedirle a cada persona que lo lea, con confirmación de lectura, así la política escrita y la cargada no se separan.

## Qué todavía falta

People no liquida sueldos, no tiene licencias regionales especiales con reglas legales propias ni sincroniza ausencias con un sistema de sueldos. El estado de cada fila está en la tabla de paridad de [People](/products/people).

Lo que sí cubre alcanza para que la política deje de vivir en la memoria de una persona: reglas escritas, saldos que se calculan solos y un calendario de quién está afuera. Podés probar People en zerosoft Cloud o correrlo en tu propio servidor.
