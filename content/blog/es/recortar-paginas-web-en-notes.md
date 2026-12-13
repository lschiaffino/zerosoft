---
title: "Guardar páginas web como notas: qué recorte usar y cómo armar tu carpeta de investigación"
description: "Artículo, página entera, selección, marcador o captura: cuándo conviene cada recorte en Notes, qué guarda de verdad, los límites y un flujo para que lo guardado se vuelva a encontrar."
date: "2026-12-13"
author: "zerosoft"
tags: ["notes", "evernote", "guía"]
---

Guardar una página para leerla después es el hábito de notas más común y el que peor termina. Se acumulan cien links en una lista, la mitad ya no abre y de la otra mitad nadie recuerda por qué la guardó. Evernote construyó buena parte de su fama sobre el recorte web: su [guía rápida del Web Clipper](https://help.evernote.com/hc/articles/209125877) describe tipos de recorte como artículo, artículo simplificado, captura de pantalla, selección y marcador.

La herramienta importa menos que la decisión que tomás cada vez: qué parte de la página vale la pena conservar. Este post propone una regla para decidirlo y muestra cómo se aplica en Notes, la app de notas de zerosoft.

## Primero, para qué guardás

Antes de apretar el botón, respondé una pregunta: ¿voy a necesitar el contenido o solo el camino hasta él?

- **Necesito el contenido.** Un dato, una tabla de precios, una receta, un argumento que voy a citar. Si la página cambia o desaparece, lo perdés. Guardá el texto.
- **Necesito el camino.** Una herramienta que quizás pruebe, una página de documentación que consulto seguido. Alcanza con el link.
- **Necesito un párrafo.** El resto de la página es ruido. Guardá solo eso.
- **Necesito ver cómo se veía.** Un diseño, un precio en una pantalla, un error. Guardá una imagen.

Cada respuesta corresponde a un modo de recorte de Notes.

## Los cinco modos y cuándo usarlos

Notes ofrece cinco, y en el formulario de recorte cada uno trae una línea que explica qué guarda.

1. **Artículo.** Se queda con el texto principal y las imágenes, y deja afuera menús, columnas laterales y pie. Es el modo por defecto cuando no marcaste nada. Usalo para notas largas, posts y documentación.
2. **Página entera.** Convierte todo lo que hay en la página en texto e imágenes. Sirve para páginas de producto o tablas de precios, donde lo importante vive justo en los márgenes que el modo artículo recorta.
3. **Selección.** Guarda solo el texto que marcaste. Si seleccionaste algo antes de abrir el recorte, este es el modo que arranca elegido. El tope es de 8.000 caracteres.
4. **Marcador.** Solo el link, con el título de la página. Es el sustituto de tu lista de "leer después".
5. **Captura.** El navegador te deja elegir una pestaña o ventana, y Notes guarda lo que muestra como imagen. Depende de que tu navegador permita compartir pantalla; si no puede, la opción no aparece.

Una regla práctica: si en la primera lectura no marcaste nada, guardá como marcador. Si marcaste algo, guardá la selección. Artículo y página entera se reservan para lo que vas a usar como fuente.

## Cómo se instala

Notes recorta con un bookmarklet, un favorito del navegador que corre en la página que estás mirando. No hay extensión que instalar.

1. En Notes, abrí **Recortar páginas**. Aparece en el estado vacío y en los ajustes.
2. Arrastrá el botón **Guardar en Notas** a tu barra de favoritos. Si no la ves, mostrala con Cmd+Shift+B (Ctrl+Shift+B en Windows).
3. Si no podés arrastrarlo, creá un favorito nuevo y pegá el código que muestra la pantalla como dirección.
4. En cualquier página, hacé clic en el favorito. Se abre una ventana chica con el título, el link y los modos. Revisás y guardás con Cmd+Enter.

Como el bookmarklet manda la página tal como la ves en tu navegador, también sirve para páginas que exigen que hayas iniciado sesión. Eso es una diferencia real con un recorte que baja la página desde un servidor: el servidor no tiene tu sesión. Cuando no llega el HTML de la página, Notes intenta bajarla por su cuenta, y si falla te lo dice y te sugiere abrir la página y usar el bookmarklet o guardarla como marcador.

Desde el teléfono, si instalaste zerosoft como app, la opción Compartir de otras apps manda un link a Notes y abre el mismo formulario.

## Qué queda guardado

Cada recorte crea una nota con el título de la página, el link a la fuente arriba y la etiqueta `clip`. Algunos límites que conviene conocer:

- Las imágenes se copian a la nota, hasta **12 por recorte** y de hasta 5 MB cada una. Las que no se pueden bajar quedan como link.
- El HTML que procesa el recorte tiene un tope de 2 MB, y la nota resultante, de 800 bloques.
- Tablas complejas, videos incrustados y contenido que se arma con scripts después de cargar pueden quedar incompletos. Si algo importante falta, probá el modo página entera o la captura.
- El recorte no guarda el diseño de la página. Guarda su contenido como bloques editables.
- Todavía no hay una extensión de navegador ni un modo "artículo simplificado" aparte del artículo.

Nada se guarda por el solo hecho de abrir la pantalla de recorte: la nota se crea cuando confirmás.

## Un flujo para que lo guardado se encuentre

Guardar es la mitad. Estos hábitos hacen la otra:

1. **Dale un nombre a lo que vas a buscar.** El título que trae la página rara vez dice por qué te importa. Antes de guardar, agregale una palabra tuya: "Precios Calendly 2026" en lugar de "Pricing".
2. **Una línea de por qué.** Arriba del recorte, escribí una frase: "Para decidir el plan de la oficina". Dentro de seis meses es lo único que vas a leer.
3. **Revisión semanal.** Filtrá por la etiqueta `clip`. Cada nota termina en una de tres: movida a su libreta con las etiquetas de tu sistema, convertida en una tarea, o borrada. La nota que nadie movió en dos semanas probablemente no importaba.
4. **Buscá antes de recortar.** La búsqueda de Notes mira todo el texto, así que un recorte en modo artículo se encuentra por cualquier frase de la página, no solo por el título. Eso es lo que hace útil guardar el contenido y no solo el link. El sistema de [libretas y etiquetas](/blog/organizar-notas-libretas-y-etiquetas) que armamos antes sirve de destino para lo que sobrevive a la revisión.

## Tus recortes son tuyos

Un archivo de recortes crece durante años, y ahí es donde importa dónde vive. En Notes podés exportar todo a ENEX, el formato de Evernote que también leen Apple Notes, Bear, Joplin y Obsidian, o a HTML. Si el día de mañana cambiás de herramienta, los recortes van con vos, con sus imágenes adentro mientras entren en el tope del archivo.

Notes corre en zerosoft Cloud, donde los asientos no se cobran, o en tu propio servidor con el core AGPLv3 a $0. Si venís de Evernote, [migrar de Evernote a Notes](/blog/migrar-de-evernote-a-notes) cubre cómo traer las notas que ya tenés, recortes viejos incluidos.

## Probalo hoy

Abrí [Notes](/products/notes), instalá el bookmarklet y guardá tres páginas que tengas abiertas en pestañas: una como marcador, una como selección y una como artículo. Mañana, buscá una frase de la del artículo. Con eso ya sabés si el hábito te sirve.
