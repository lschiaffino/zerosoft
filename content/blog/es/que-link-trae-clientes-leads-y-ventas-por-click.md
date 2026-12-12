---
title: "Qué link trae clientes: leads y ventas por click en Link"
description: "Cómo saber qué link corto termina en un registro y en plata: click id, cookie en tu dominio, dos llamadas a la API y la conexión con Stripe, con el código real de Link."
date: "2026-12-12"
author: "zerosoft"
tags: ["link", "conversiones", "analytics"]
---

Un link tiene 800 clics este mes. ¿Cuántos se registraron? ¿Cuántos pagaron? Los clics responden a "¿lo vieron?". Para decidir dónde poner el próximo peso de publicidad o la próxima hora de trabajo hace falta saber qué link trajo a quién. Eso se llama atribución, y en Link se arma con tres piezas chicas que podés leer enteras.

Dub, el competidor con el que nos comparamos, [recomienda en su guía de UTMs](https://dub.co/blog/utm-guide) medir conversiones con cookies propias y eventos del servidor, porque las UTMs pueden pisar la fuente original cuando se usan en links internos. Coincidimos con el diagnóstico. Este post cuenta cómo lo resolvemos nosotros, con pasos que podés copiar.

## El recorrido en cuatro saltos

1. **Clic.** Alguien abre `go.tuempresa.com/promo`. Link genera un click id aleatorio y lo agrega al destino como `?zs_id=<id>`.
2. **Llegada.** Tu sitio recibe la visita con ese parámetro. Un script de una línea lo guarda 90 días en una cookie de tu propio dominio.
3. **Lead.** Cuando esa persona se registra, tu servidor lee la cookie y se la manda a Link junto con el id del cliente en tu sistema.
4. **Venta.** Cuando paga, avisás el monto con el mismo id de cliente. Link lo atribuye al click original, y por lo tanto al link.

Nada de esto pasa por el navegador de tus visitas hacia zerosoft. El script solo lee `zs_id` y lo guarda en tu dominio. No le manda nada a zerosoft y no pone cookies de terceros.

## Paso 1: activar la medición en el link

En el formulario del link está la opción **Medir leads y ventas**. Con ella encendida, cada visita lleva su click id al destino. Los links que no la tienen siguen igual que siempre: sin parámetro extra.

Dos advertencias que Link te muestra y conviene saber de antemano:

- Si el link usa **cloaking** (mantener la URL corta en la barra), el destino corre dentro de un iframe y los navegadores bloquean sus cookies. Los leads y ventas de ese link no se atribuyen. Para medir conversiones, usá el redirect normal.
- Si tu destino reescribe o descarta los parámetros de la URL antes de que corra el script, el click id se pierde. Probalo una vez abriendo el link y mirando la barra de direcciones.

## Paso 2: pegar el script en tu sitio

En **Ajustes de Link, pestaña Conversiones**, vas a ver la línea lista para copiar:

```html
<script src="https://zerosoft.ai/link-tracking.js" defer></script>
```

Si hospedás zerosoft vos, la URL es la de tu instancia. El script mira si la visita trae `zs_id`, valida que tenga entre 16 y 32 caracteres alfanuméricos y lo guarda en una cookie `zs_id` con `Max-Age` de 90 días, `SameSite=Lax` y `Secure` si la página va por HTTPS. En el navegador, `window.zsLink.clickId()` devuelve el valor.

Un detalle de privacidad que te toca a vos: esa cookie vive en tu sitio, así que las reglas de consentimiento de tu país aplican a tu aviso de cookies. Consultá cuáles son en tu caso.

## Paso 3: avisar el lead desde tu servidor

Creá una API key con permiso `links:write` en **Ajustes, API keys**. Después, en el momento del registro, mandá el click id y el id del usuario:

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/lead \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"clickId":"<cookie zs_id>","eventName":"Sign up","customerExternalId":"user_123"}'
```

En un handler real, la cookie viaja en el pedido del registro, así que la leés del lado del servidor:

```js
app.post('/signup', async (req, res) => {
  const user = await createUser(req.body);
  const clickId = req.cookies.zs_id;
  if (clickId) {
    await fetch('https://zerosoft.ai/api/v1/links/track/lead', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.ZS_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clickId,
        eventName: 'Sign up',
        customerExternalId: user.id,
        customerEmail: user.email, // opcional
      }),
    });
  }
  res.redirect('/bienvenida');
});
```

Cosas que el código de Link garantiza, leídas de la implementación:

- **`customerExternalId` es obligatorio.** Es el id de la persona en tu sistema, y es lo que después une las ventas con el lead.
- **Repetir no duplica.** El mismo cliente con el mismo `eventName` devuelve el lead existente (HTTP 200) en lugar de crear otro (201). Podés reintentar sin miedo.
- **El primer click se queda con el crédito.** Si el mismo cliente vuelve por otro link, la atribución sigue siendo la del primero.
- **El nombre del evento es libre** (hasta 100 caracteres): "Sign up", "Demo request", "Trial started". Si no lo ponés, queda "Sign up".
- **Si el click id no existe en tu workspace**, la respuesta es 404 `click_not_found`. No se cuenta nada y no se filtra información de otro workspace.

## Paso 4: avisar la venta

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/sale \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"customerExternalId":"user_123","amount":4900,"currency":"USD","invoiceId":"inv_1"}'
```

Tres reglas para no equivocarte:

1. **El monto va en la unidad menor**: `4900` son 49,00. Es un entero, sin decimales.
2. **`invoiceId` evita contar dos veces.** La misma factura reenviada no suma otra venta. Usá el id real de tu factura o de tu pago.
3. **Podés mandar `clickId` en lugar de `customerExternalId`** para una compra directa, sin lead previo.

## Con Stripe, sin escribir la segunda llamada

Si cobrás con Stripe, la conexión del workspace cuenta como ventas los Checkout pagados y las facturas pagadas, y las facturas siguientes del mismo cliente también cuentan, así que el ingreso recurrente se atribuye al link original. Para que Link sepa a quién pertenece cada pago, pasá el click id al crear la sesión de Checkout, o poné en `metadata.zs_customer_id` el mismo id que usaste en el lead. Shopify funciona con un webhook de pago de pedido: cada tienda pega su secreto de firma.

## Qué mirar después

En la vista del link y en el análisis general aparecen la tasa de leads, el embudo de clics a leads a ventas, los ingresos y la lista de conversiones, que podés exportar a CSV. Una rutina simple para un equipo chico:

- **Cada lunes**, mirá los ingresos de la semana por link antes que los clics.
- **Compará tasa de lead por link.** Un link con pocos clics y tasa alta merece más difusión. Uno con muchos clics y cero leads suele tener un problema de destino, no de audiencia.
- **Cruzalo con el A/B de destinos.** Si un link manda a dos páginas con peso 50/50, la tasa de lead por variante te dice cuál convierte.
- **Mirá el país y el dispositivo** de cada conversión antes de cambiar una campaña entera.

También se emite el evento `link.lead` a tus webhooks, útil para que un Flow avise en el canal de ventas cada vez que entra un lead de un link en particular.

## Lo que todavía no hay

Para que el post sea útil y no solo vendedor: Link no tiene programa de partners ni afiliados con pagos, que es lo que Dub vende encima de las conversiones. Y la atribución es de primer click, sin reparto entre varios toques. Si necesitás eso hoy, Link no alcanza todavía. Figura como pendiente en la tabla de paridad pública de Link.

## Resumen

- Activá **Medir leads y ventas** solo en los links que te importa atribuir.
- Pegá el script, guardá el click id en tu dominio y mandalo desde tu servidor al registrar.
- Mandá las ventas con `invoiceId` y montos en centavos, o conectá Stripe.
- Decidí con ingresos por link, no con clics.

Si necesitás un destino distinto por país o un A/B antes de medir, [este post explica cómo armarlo](/blog/un-link-varios-destinos-pais-dispositivo-ab). Para una convención de UTMs que no se rompa, mirá [UTMs sin planilla](/blog/utms-sin-planilla).
