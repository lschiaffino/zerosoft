---
title: "Reemplazar Firebase Dynamic Links con deep links diferidos en Link"
description: "Cómo hacer que un link corto abra tu app en la pantalla correcta, incluso si la persona todavía no la instaló: configuración en Link, llamada de la app al abrirse y límites reales."
date: "2026-12-24"
author: "zerosoft"
tags: ["link", "deep links", "apps móviles"]
---

Si tu app móvil usaba Firebase Dynamic Links, ya sabés cómo termina: Google [anunció su cierre](https://firebase.google.com/support/dynamic-links-faq) y los links que repartiste dejan de resolver. Lo que más se extraña no es el link corto, que cualquier acortador resuelve. Es el comportamiento diferido: alguien toca el link sin tener la app, va a la tienda, la instala y, al abrirla por primera vez, aterriza en la pantalla del producto que tocó y no en la home.

Este post arma ese flujo en Link, el acortador de zerosoft, y dice qué cubre y qué no.

## Las tres situaciones que tiene que resolver

Un link de app se encuentra con tres casos distintos:

1. **La app está instalada.** El link tiene que abrirla en la pantalla correcta.
2. **La app no está instalada.** El link tiene que mandar a la tienda (o a la web).
3. **La app se instala después de tocar el link.** Al primer arranque, la app tiene que enterarse de qué link la trajo.

Los dos primeros se configuran en el link. El tercero necesita una llamada de tu app, y es lo que antes hacía el SDK de Firebase.

## Paso 1: cargar la app en el link

Abrí el link, andá a **Ruteo** y en la sección **Deep links** completá:

- **URL de la app en iOS**, por ejemplo `miapp://producto/42`, o un universal link `https`.
- **URL de la app en Android**, con el mismo criterio.
- **Fallback** para cada plataforma: la ficha de tu app en la tienda, o una página web.

Cómo se comporta según lo que cargues:

- **Con un esquema propio (`miapp://`)**, Link responde con una página mínima que intenta abrir la app. Si en un rato corto no pasó nada (la página no se oculta porque la app no abrió), manda al fallback. Si no definiste fallback, usa el destino web del link.
- **Con un universal link o app link `https`**, Link redirige a esa URL y deja que el sistema operativo decida si abre la app o el navegador. No hay fallback propio en ese caso: lo resuelve tu sitio.

El deep link gana a las reglas web en su plataforma. Un iPhone con un deep link de iOS cargado nunca llega a las reglas por país. El orden completo, con las reglas y el test A/B, está en [un link con varios destinos](/blog/un-link-varios-destinos-pais-dispositivo-ab).

Una aclaración de alcance: Link no genera ni sirve los archivos `apple-app-site-association` y `assetlinks.json`. Si usás universal links o app links, esos archivos viven en el dominio que los declara, y los configurás vos.

## Paso 2: la publishable key

Para el caso diferido, la app necesita identificar a tu workspace. En **Conversiones** de Link hay una **publishable key** (empieza con `zs_pk_`). Va dentro de la app, no es una API key y solo sirve para esta consulta. Si se filtra o querés cambiarla, **Rotar key** la reemplaza y la anterior deja de funcionar al instante, así que tenés que publicar una versión nueva de la app con la nueva.

## Paso 3: preguntar al abrir

Al primer arranque, tu app hace un POST:

```
POST https://zerosoft.ai/api/v1/links/track/open
Authorization: Bearer zs_pk_...
Content-Type: application/json

{ "platform": "ios", "domain": "go.tuempresa.com" }
```

`platform` es `ios` o `android`. `domain` es opcional y limita la búsqueda a los links de ese dominio. Si tu instancia es self-host, la URL base es la de tu instancia.

La respuesta, cuando hay coincidencia:

```json
{
  "matched": "deferred",
  "clickId": "Qh3k...",
  "link": {
    "id": "lnk_9f3ka2",
    "shortLink": "https://go.tuempresa.com/promo",
    "url": "https://tuempresa.com/producto/42",
    "deepLink": "miapp://producto/42",
    "protected": false
  }
}
```

Con `deepLink` abrís la pantalla. Si no hay coincidencia, la respuesta es un 404 con `matched: null` y mostrás la home normal.

Si la app se abrió con un universal link, mandá ese link en el campo `deepLink` del body y Link lo resuelve directo (`matched: "deep_link"`), sin adivinar.

## Cómo se hace la coincidencia, y dónde falla

Acá conviene ser honestos, porque cualquier solución diferida sin SDK de atribución tiene el mismo límite. Cuando alguien toca el link desde el celular, Link guarda un hash de su IP y su plataforma. Cuando la app pregunta, Link busca la visita más reciente con el mismo hash y la entrega una sola vez.

Lo que eso implica:

- **No guardamos la IP en claro.** Es un hash con una sal del servidor, y se borra a la hora. La ventana de coincidencia es de 60 minutos.
- **Es probabilística.** Si la persona toca el link con wifi y abre la app con datos móviles, la IP cambia y no hay coincidencia. Si dos personas comparten red y tocan el link en el mismo rato, la app puede recibir la visita equivocada. Diseñá la pantalla de destino para que un error se note poco: abrir el producto equivocado es mejor que un error, pero la home siempre es una salida segura.
- **Se consume.** Cada coincidencia se entrega una vez.
- **Tiene límites de uso.** La consulta está limitada por key y por IP, y las keys inválidas se frenan rápido.

Los links archivados, vencidos, bloqueados o sin clicks disponibles no devuelven nada. Un link con contraseña devuelve solo el link corto, sin destino ni deep link.

## Atribución: el click id

Si el link tiene activado el seguimiento de conversiones, el redirect agrega `zs_id=<click id>` a la URL de la app. La respuesta de `track/open` también devuelve ese `clickId`. Así podés guardar de qué click vino la instalación y, cuando la persona se registre o compre, [atribuir el lead o la venta al link](/blog/que-link-trae-clientes-leads-y-ventas-por-click).

## Lo que no hacemos

- **No hay SDK.** Link no publica SDKs para iOS ni Android. La integración es la llamada HTTP de arriba, que se hace con cualquier cliente HTTP.
- **No hay atribución de instalaciones por la tienda.** No usamos el referrer de Google Play ni identificadores de publicidad. Es solo la coincidencia de arriba.
- **Los links viejos de Firebase no se migran solos.** Si ya repartiste links con el dominio de Firebase, esos dependen de Google. Lo que sí podés hacer es crear en Link los links nuevos con tu propio dominio y [verificarlo con DNS](/blog/dominios-propios-dns-paso-a-paso), para que la próxima mudanza no te dependa de nadie.

## Checklist para probarlo

1. Creá un link con el deep link de iOS o Android y un fallback a la tienda.
2. Desinstalá la app del teléfono de prueba y tocá el link desde el chat o el navegador.
3. Instalá la app (en test, desde TestFlight o un APK) y abrila sobre la misma red.
4. Verificá que `track/open` devuelva `matched: "deferred"` y que la pantalla abra el producto.
5. Repetí con la app ya instalada para el caso 1, y con datos móviles para ver el caso en que no coincide.

Todo esto corre en el core AGPL, con tus datos en tu base. Si hoy tus links viven en un servicio que puede cerrar, [leé qué pasa con tus links cuando un acortador cierra](/blog/que-pasa-con-tus-links-si-el-acortador-cierra).
