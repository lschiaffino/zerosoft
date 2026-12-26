---
title: "Tablero de pull requests de varias organizaciones de GitHub"
description: "Cómo ver en una sola pantalla los pull requests abiertos de varias cuentas y organizaciones de GitHub, con checks y conflictos, y qué cubre Fleet y qué no."
date: "2026-12-18"
author: "zerosoft"
tags: ["fleet", "github", "guía"]
---

GitHub renovó su página de pull requests y la dejó disponible para todos, según su [anuncio en el changelog](https://blog.github.com/changelog/2026-07-09-new-pull-requests-dashboard-is-now-generally-available/): una bandeja con los pedidos de revisión, los que necesitan arreglos y los listos para mergear, filtros predefinidos y búsquedas que combinan condiciones con AND y OR para abarcar varias organizaciones. Si tu día se resuelve en GitHub, esa bandeja es lo primero que tenés que probar.

Este post parte de otra pregunta: qué hacés cuando lo que querés saber no es "qué me toca revisar" sino "qué está parado, en rojo o con conflictos en todo lo que mantengo". Vamos a armar esa vista con Fleet, la app de zerosoft para mirar pull requests, deploys y agentes de código, y a dejar claro qué le falta frente a GitHub.

## Dos preguntas distintas

La bandeja de GitHub está organizada alrededor de vos: lo que te pidieron, lo que escribiste, lo que te mencionaron. Es la herramienta correcta para el trabajo de revisión.

Un tablero por repositorio responde otra cosa: dónde se está atascando el trabajo. Sirve cuando:

- Mantenés repositorios en tu cuenta personal, en la organización de tu empresa y en la de un cliente.
- Sos la persona que mira el estado general antes de una reunión o un corte de semana.
- Hay agentes de código abriendo pull requests y querés ver rápido cuáles pasan los checks.

En esos casos, abrir tres organizaciones una por una cuesta más que la revisión misma.

## Lo que muestra Fleet

La pantalla **Pull requests** de Fleet junta los abiertos de todas las cuentas de GitHub que conectaste, agrupados por repositorio. De cada uno muestra:

- título, número, autor y rama;
- cantidad de líneas agregadas y borradas, con el número de archivos cambiados al pasar el mouse;
- el estado combinado de los checks del último commit (en verde, en rojo o corriendo);
- si es borrador, si tiene auto-merge activado, si tiene conflictos y si está atrás de la rama base;
- hace cuánto se actualizó.

Arriba tenés una búsqueda por título, número, autor, rama o repositorio, un filtro por estado de los checks y, si hay más de un repositorio, un filtro por repositorio. Debajo de la lista aparecen las últimas corridas de workflows y los releases recientes.

## Paso a paso

1. En GitHub, andá a Settings, Developer settings, Fine-grained tokens, y creá un token de solo lectura con acceso a los repositorios que querés mirar. Los permisos que pide Fleet son Pull requests, Actions, Contents, Commit statuses y Metadata. Un token fine-grained pertenece a un solo dueño (tu cuenta o una organización), así que vas a crear uno por cada uno.
2. En Fleet, abrí Ajustes, pegá el token en GitHub y usá **Revisar token**.
3. Elegí los repositorios. El tope es de 15 por cuenta, así que elegí los que importan: los que reciben pull requests de verdad.
4. Repetí con **Conectar otra** por cada organización. Podés tener hasta 20 conexiones entre GitHub y Vercel.
5. Abrí **Pull requests**. Fleet sincroniza cada 5 minutos o cuando tocás **Actualizar**.

## Cuatro filtros para triar en cinco minutos

Una vez conectado, estas lecturas dan más información que mirar la lista entera:

**Checks en rojo.** Filtrá por "Checks en rojo". Son pull requests que nadie va a poder mergear sin trabajo extra. Si el mismo repositorio aparece con varios, probablemente falla algo de la rama base y no cada cambio.

**Con conflictos.** Buscá la marca "Conflictos". Un pull request en conflicto no avanza solo, y cuanto más tiempo pasa, más difícil se resuelve. La marca "Atrás de la rama base" es la versión suave del mismo problema.

**Con auto-merge.** Los que tienen auto-merge activado están esperando únicamente a que pasen los checks. No hace falta que los mires.

**Los viejos.** Mirá la hora de actualización al final de cada fila. Un pull request sin cambios hace dos semanas es una decisión pendiente: mergearlo, cerrarlo o preguntar.

Con una lista de veinte pull requests abiertos, este recorrido deja a dos o tres que necesitan una persona hoy.

## Lo que Fleet no hace

Acá el tablero queda por detrás de GitHub y conviene saberlo antes de depender de él:

- **No muestra pedidos de revisión ni el estado de las reviews.** No sabe si te pidieron que revises ni si un pull request ya fue aprobado. Para eso, usá la bandeja de GitHub.
- **Es de solo lectura.** No revisa, comenta, mergea ni cierra desde la app. Cada fila lleva a GitHub.
- **Trae los 30 pull requests abiertos más recientemente actualizados por repositorio.** En un repositorio con más, los más viejos no aparecen.
- **No muestra cada check ni sus logs.** Solo el estado combinado del último commit.
- **No es instantáneo.** No usa webhooks de GitHub todavía: sincroniza cada 5 minutos o con **Actualizar**.
- **No avisa.** Un pull request que se pone en rojo se ve en el tablero, pero Fleet no manda un mensaje por ese evento. Los avisos por WhatsApp que tiene Fleet son para agentes de código.

## Cómo combinarlo con GitHub

Una rutina corta que usa cada herramienta para lo que hace mejor:

1. Al empezar el día, abrís la bandeja de GitHub y resolvés lo que te pidieron revisar.
2. Antes de cerrar la semana, abrís **Pull requests** en Fleet, filtrás por rojo y por conflictos, y decidís qué se destraba el lunes.
3. Si trabajás con agentes de código, la pantalla **Ahora** de Fleet junta en un resumen los agentes trabajando, los pull requests abiertos y los checks en rojo.

## Privacidad y costo

El token de GitHub queda guardado en tu base de datos y cada persona ve solo sus propias conexiones, no el resto del workspace. Al desconectar una cuenta, Fleet borra el token y lo que sincronizó. Como usa un token de solo lectura, lo peor que puede hacer con él es leer.

Fleet es parte del core AGPLv3 de zerosoft. Self-host cuesta $0 (hay una guía en [self-hosting con Docker paso a paso](/blog/self-hosting-con-docker-paso-a-paso)). En zerosoft Cloud se paga por uso y los asientos no se cobran. Si tu problema es Vercel y no GitHub, mirá [avisos de deploy fallido en varias cuentas de Vercel](/blog/avisos-de-deploy-fallido-en-varias-cuentas-de-vercel).
