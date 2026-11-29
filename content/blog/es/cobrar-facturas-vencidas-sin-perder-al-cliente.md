---
title: "Cobrar facturas vencidas sin perder al cliente"
description: "Una secuencia de cobranza en cuatro pasos para equipos chicos, con textos listos para copiar, y cómo dejarla andando en Books con recordatorios por días de atraso, estado de cuenta y antigüedad de saldos."
date: "2026-11-29"
author: "zerosoft"
tags: ["books", "cobranza", "facturación"]
---

Una factura vencida casi nunca es un cliente que no quiere pagar. Suele ser una factura que llegó a la casilla equivocada, un pago que quedó esperando una aprobación o un mail enterrado bajo otros cuarenta. Cobrar bien es, sobre todo, hacer que pagar sea fácil y que el aviso salga a tiempo, sin que nadie del equipo tenga que acordarse.

Este post propone una secuencia de cuatro pasos, con textos que podés copiar, y muestra cómo dejarla corriendo en Books, la app de facturación y contabilidad de zerosoft. Una aclaración antes de seguir: Books todavía figura como "Próximamente" en el sitio. El código está en el repositorio AGPL y lo que describimos acá es lo que hace hoy, pero todavía no podés abrir una cuenta en zerosoft Cloud para usarlo.

## La secuencia: cuatro toques, cada uno más firme

Las guías de cobranza de Xero, como [esta](https://www.xero.com/ie/guides/chasing-outstanding-invoices/), coinciden en escalar por etapas: primero un aviso amable, después algo más formal, un llamado y recién al final cobranza externa. Los plazos cambian según el país, y eso está bien: lo importante es que la escalera exista y que cada escalón sea más corto que el anterior. Esta es la versión que usaríamos para un negocio de servicios con vencimiento a 15 o 30 días.

| Toque | Cuándo | Canal | Tono |
|---|---|---|---|
| 1 | 3 días después del vencimiento | Email | Aviso, supone un descuido |
| 2 | 10 días después | Email | Firme, pide fecha de pago |
| 3 | 20 días después | Llamado o WhatsApp | Humano, pregunta qué pasó |
| 4 | 30 días después | Email | Formal, con consecuencias |

Los toques 1, 2 y 4 se pueden automatizar. El 3 no: es el único que necesita una persona, y por eso es el que más cobra.

## Textos para cada toque

**Toque 1: aviso (día 3)**

> Hola Marta, te escribo por la factura 0001-00123 de $480.000, que venció el 12. Te dejo el link para verla y pagarla. Si ya la pagaste, avisame y la marco.

**Toque 2: firme (día 10)**

> Marta, la factura 0001-00123 sigue abierta con 10 días de atraso. ¿Me confirmás para qué fecha la vas a pagar? Si hay algo que frena el pago (una orden de compra, un dato fiscal), decime y lo resuelvo hoy.

**Toque 3: llamado (día 20)**

Tres preguntas, en este orden: ¿les llegó la factura?, ¿hay algo que no esté bien en ella?, ¿cuándo la pueden pagar? Anotá la fecha prometida y, si cambia, anotá la nueva.

**Toque 4: formal (día 30)**

> Marta, la factura 0001-00123 cumple 30 días de atraso. Si no recibimos el pago hasta el viernes, vamos a pausar los servicios pendientes de entrega. Acá está el estado de cuenta con todo lo abierto.

Dos reglas valen para los cuatro: un solo pedido por mensaje y un link directo a algo que se pueda pagar. Un mail que dice "por favor regularice su situación" sin link genera otro mail de vuelta.

## Qué automatiza Books

En Configuración, pestaña **Recordatorios de pago**, definís los días después del vencimiento en que sale cada aviso, hasta cinco, separados por comas. Si no tocás nada, los valores son 3, 10 y 30 días y los recordatorios están encendidos.

Para la secuencia de arriba cargás `3, 10, 30`. El toque 3 queda fuera a propósito: es el llamado.

Cómo se comporta, según el código:

- Una vez por hora, un proceso marca como **vencidas** las facturas emitidas cuya fecha de vencimiento ya pasó.
- Para cada factura vencida, manda el recordatorio n cuando los días de atraso llegan al valor n de tu lista. Nunca manda dos en el mismo día, aunque el proceso corra varias veces.
- Solo sale si el contacto tiene email y la factura tiene su link público vigente. Si revocaste el link, no hay recordatorio.
- Cada envío queda en el registro de auditoría ("Recordatorio enviado") y la factura guarda cuántos recordatorios salieron.
- Si el envío falla, el contador vuelve atrás y se reintenta en la próxima corrida.

Lo que todavía no existe, para que no esperes de más: el texto del recordatorio es fijo (dice el número de la factura, el total, la fecha de vencimiento y el saldo pendiente) y no se edita desde la app. Tampoco hay recordatorios por WhatsApp ni cálculo automático de intereses por mora. Si querés un mensaje distinto para el toque 4, lo mandás vos desde tu mail con el link del estado de cuenta.

## Mirá todo junto con la antigüedad de saldos

Antes de decidir a quién llamar, abrí el informe **Antigüedad de saldos a cobrar**. Agrupa lo que te debe cada cliente en cinco tramos: al día, 1 a 30 días, 31 a 60, 61 a 90 y más de 90.

Una rutina de diez minutos, una vez por semana:

1. Ordená por el tramo más viejo. Los clientes con saldo en "61 a 90" o más van primero, aunque el monto sea chico.
2. Fijate quién tiene tres facturas en "1 a 30". Un cliente con varias facturas apenas vencidas suele tener un problema de proceso, no de plata.
3. Para cada cliente a llamar, abrí su **estado de cuenta**: lista facturas, pagos y notas de crédito con saldo acumulado, y se puede mandar por email o bajar en CSV.

El estado de cuenta tiene además un **portal del cliente**: un link privado donde la persona ve lo que debe y abre sus facturas abiertas para pagarlas, sin crear usuario. Lo podés revocar cuando quieras. El pago online desde la factura funciona con Stripe y Mercado Pago, pero queda como parcial en nuestra tabla de paridad con Xero y depende de que conectes tu cuenta en Configuración.

## Conectar la cobranza con el resto de la suite

Cuando una factura pasa a vencida, Books emite el evento `books.invoice.overdue` con los días de atraso, y Flow lo ofrece como disparador ("Books: factura vencida"). Lo útil es usarlo para que el toque 3 no dependa de la memoria de nadie: que te llegue un aviso concreto ("llamar a Marta por la 0001-00123, 20 días de atraso") en lugar de un informe que nadie abre. Qué acciones encadenás después depende de lo que tenga tu flow.

## Antes de cobrar: reducí lo que se vence

Casi toda la cobranza se evita con tres decisiones al emitir:

- **Plazo corto y explícito.** Poné el vencimiento en la factura y en el presupuesto aceptado. Books guarda los términos de pago por documento.
- **Factura con link de pago.** Una factura que se paga con dos clics se paga antes que una que pide una transferencia y un comprobante.
- **Facturas recurrentes** para lo que se repite cada mes: el cliente recibe siempre en la misma fecha y se acostumbra.

## Con tus datos y en tu servidor

Una ventaja concreta de que Books sea open source: la lógica de cobranza es código que podés leer. Los días, el momento exacto del aviso y qué cuenta como vencida están en el repositorio, no en una caja negra. Si lo corrés en tu servidor, la lista de a quién le debés y quién te debe vive en tu base de datos, y podés exportarla cuando quieras.

## Resumen para llevarte

1. Definí cuatro toques con fechas y dejá a la máquina los que no necesitan una voz.
2. Cargá `3, 10, 30` en recordatorios y reservá el llamado para el día 20.
3. Revisá la antigüedad de saldos una vez por semana.
4. Mandá siempre un link que se pueda pagar.
5. Anotá la fecha prometida de cada llamado y comprobala.
