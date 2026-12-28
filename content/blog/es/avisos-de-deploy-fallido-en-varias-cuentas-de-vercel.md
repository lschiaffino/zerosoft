---
title: "Avisos de deploy fallido de Vercel en varias cuentas"
description: "Qué alertas trae Vercel cuando un deploy falla, dónde se quedan cortas si manejás varias cuentas o equipos, y cómo armar un tablero único con Fleet."
date: "2026-12-06"
author: "zerosoft"
tags: ["fleet", "vercel", "guía"]
---

Vercel explica en su [guía de avisos por deploy fallido](https://vercel.com/kb/guide/how-do-i-get-notified-when-my-vercel-deployment-fails) cómo enterarte cuando un build se rompe. Para un proyecto en una cuenta, alcanza. El problema aparece cuando trabajás con tu cuenta personal, el equipo de un cliente y el de tu empresa: los avisos llegan por tres lados, cada uno con su configuración, y nadie tiene una vista de "qué está roto ahora".

Este post repasa qué te da Vercel de fábrica, qué hueco queda con varias cuentas y cómo lo cubrimos con Fleet, la app de zerosoft para mirar deploys, pull requests y agentes de código en un solo lugar. Y te cuenta lo que Fleet todavía no hace, que en este tema importa.

## Lo que Vercel ya resuelve

Según la [documentación de notificaciones de Vercel](https://vercel.com/docs/notifications), quien creó el deploy recibe un aviso cuando falla, con web y email activados por defecto. Los canales se cambian en los ajustes de notificaciones del equipo, en la opción de fallos de deploy. Para mandar eventos a un canal de Slack, Vercel ofrece una [app de Slack](https://examples.vercel.com/marketplace/slack) que se configura con el comando `/vercel subscribe`.

Eso cubre bien el caso típico: un equipo, un canal, alguien que sabe qué hacer cuando suena. Antes de agregar nada más, revisá esto en cada equipo de Vercel que uses:

1. Que tu email esté activo para fallos de deploy.
2. Que el canal de Slack suscripto sea el que la gente mira de verdad.
3. Que los previews no inunden el canal. Si todo el equipo ignora el canal por ruido, el aviso de producción también se pierde.

## Dónde se queda corto con varias cuentas

Los avisos de Vercel van por cuenta o equipo. Si manejás tres, tenés tres configuraciones que mantener y ninguna pantalla que junte el estado. Tres situaciones concretas:

- Tu deploy falló, pero el aviso llegó al creador de otro commit, porque el que pusheó fue un compañero.
- Cambiaste de equipo en el selector de Vercel y te olvidaste de mirar el otro.
- Un push a producción quedó en rojo a las 18:00 de un viernes, y el email estaba entre treinta más.

Un aviso te dice que algo pasó. Lo que falta es un lugar al que mirar cuando preguntás "¿está todo en verde?".

## Un tablero con todas las cuentas

Fleet conecta una o más cuentas o equipos de Vercel con un token, y una o más cuentas de GitHub. Con eso arma tres pantallas:

- **Ahora**: un resumen con agentes trabajando, pull requests abiertos, checks en rojo y deploys en curso, sumando todas las cuentas.
- **Deploys**: los deploys de todos tus equipos, con estado (compilando, en cola, listo, falló, cancelado), rama, commit y pull request. Cada proyecto marca qué deploy sirve producción. Se filtra por proyecto y por estado.
- **Pull requests**: los abiertos de tus repositorios, con el estado combinado de los checks, auto-merge y conflictos.

Para tu pregunta del viernes a las 18:00, filtrás Deploys por el estado **Falló** y ves de una todos los equipos. Si el que sirve producción es un deploy viejo en verde, sabés que los usuarios no están viendo el roto, y tenés tiempo de mirar con calma.

## Cómo conectarlo, paso a paso

1. En Vercel, entrá a Account settings, después a Tokens, y creá un token con alcance al equipo que querés mirar. Un token por equipo.
2. En Fleet, abrí Ajustes y pegá el token en Vercel. Usá **Revisar token** y elegí si es la cuenta personal o un equipo.
3. Elegí los proyectos a mirar. Si no elegís ninguno, Fleet mira todos.
4. Repetí con **Conectar otra** por cada equipo. El tope es de 20 cuentas por persona.
5. Opcional: conectá GitHub con un token fine-grained de solo lectura (Pull requests, Actions, Contents, Commit statuses y Metadata) y elegí hasta 15 repositorios por cuenta.

Fleet solo lee. Con el token de Vercel lee proyectos y deploys, nunca cambia nada. Cada persona ve únicamente sus cuentas conectadas: el resto del workspace no las ve. Al desconectar una cuenta, Fleet borra el token y lo que sincronizó.

## Límites que conviene saber

Acá somos explícitos, porque en este tema la diferencia entre "avisa" y "muestra" importa:

- **Fleet no te avisa de un deploy fallido.** Lo muestra en rojo en Deploys y lo cuenta en Ahora, pero hoy no manda email, push ni mensaje por ese evento. El aviso por WhatsApp que tiene Fleet es para agentes de código: te escribe a tu propio chat cuando un agente termina o te espera. Para los deploys, seguí usando los avisos de Vercel y dejá Fleet como el lugar donde mirar.
- **No es en vivo.** Fleet sincroniza cada 5 minutos o cuando tocás **Actualizar**. Todavía no usa webhooks de Vercel ni de GitHub.
- **No ve los logs del build.** Tenés el estado y el link al deploy en Vercel; para leer por qué falló hay que ir ahí.
- **No redeploya ni vuelve atrás.** Promover o hacer rollback se sigue haciendo en Vercel.
- **Por proyecto trae los 15 deploys más recientes.** Es una vista de lo reciente, no un historial.

## Una rutina que funciona

Una rutina corta con las dos herramientas juntas:

1. Los avisos de Vercel quedan prendidos para producción, a un canal que mire más de una persona.
2. Dos veces por día (al empezar y antes de cerrar) abrís Ahora en Fleet y mirás el contador de checks en rojo y de deploys en curso.
3. Si algo está en rojo, entrás a Deploys, filtrás por **Falló**, abrís el deploy en Vercel y leés el log.
4. Si el rojo viene de un pull request, la pantalla de pull requests te muestra qué checks fallan antes de abrir GitHub.

Son cinco minutos por día, y la ventaja es que no depende de que un email llegue.

## Qué cuesta

Fleet es parte del core AGPLv3 de zerosoft. En tu servidor cuesta $0, y la guía para levantarlo está en [self-hosting con Docker paso a paso](/blog/self-hosting-con-docker-paso-a-paso). En zerosoft Cloud se paga por uso y los asientos no se cobran. Tus tokens quedan guardados cifrados en tu base, que en self-host es tuya.

Si lo que necesitás es una alerta inmediata cuando falla producción, hoy te sirven más las de Vercel. Si lo que necesitás es una sola vista de varias cuentas, Fleet ya la tiene.
