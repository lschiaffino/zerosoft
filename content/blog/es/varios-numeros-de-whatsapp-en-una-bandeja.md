---
title: "Varios números de WhatsApp en una sola bandeja: cómo ordenarlos"
description: "Cómo manejar ventas, soporte y cobranzas desde una bandeja de WhatsApp compartida: un dueño por línea, colores, quién ve qué y cómo responder sin duplicar chats."
date: "2026-12-21"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "guía"]
---

Un equipo chico termina con tres o cuatro números de WhatsApp sin habérselo propuesto. El de ventas, el de soporte, el de la dueña y el que se compró para cobranzas. Cada uno vive en un teléfono distinto, nadie sabe cuál tiene mensajes sin leer y el cliente que escribió al número equivocado espera una respuesta que nadie ve.

Periskope, que vende una bandeja de WhatsApp para equipos, [publicó una guía sobre cómo manejar varios números desde una sola bandeja](https://periskope.app/blog/how-to-manage-multiple-whatsapp-numbers-from-one-inbox). Parte del mismo dolor. Acá va nuestra versión, con Lines, la bandeja de WhatsApp de zerosoft (AGPL, self-host por $0 o zerosoft Cloud), y con lo que se puede decidir antes de conectar el primer número.

## Antes de conectar nada: tres decisiones

Una bandeja con muchos números se desordena cuando nadie decidió estas cosas. Anotalas en una hoja:

1. **Qué hace cada número.** Un número, un propósito: ventas, soporte, cobranzas. Si un número hace dos cosas, los chats se mezclan y los reportes dejan de servir.
2. **Quién es el responsable de cada uno.** Una persona con nombre y apellido, no "el equipo". Es quien se entera cuando el número se cae.
3. **Quién necesita ver qué.** Cobranzas probablemente no debería ser visible para todo el mundo.

Con eso resuelto, la configuración lleva unos minutos y el resto es costumbre.

## Conectar los números

En Lines cada número es una línea. Se conectan desde Ajustes › Números. Hay dos formas, a elegir por línea:

- **Por QR**, escaneando desde el teléfono, con nuestro servidor de Evolution API o con tu propio gateway WAHA o Evolution API. Es lo que permite gestionar grupos. Usa una sesión no oficial de WhatsApp Web, y WhatsApp puede restringir un número usado así, sobre todo si le agregás muchos desconocidos de golpe o mandás mensajes que nadie pidió.
- **Con la API oficial de Meta (Cloud API)**, para chats 1:1, media y plantillas. Según [su documentación](https://docs.periskope.app/get-started/connect-whatsapp.md), Periskope no vincula números de la API de WhatsApp; Lines sí, aunque esa parte todavía no la probamos con un WhatsApp real, solo contra una API simulada.

Un workspace admite hasta 50 números. Para un equipo chico es un techo que no se toca.

Una aclaración honesta: la conexión por QR también la probamos contra un gateway simulado y todavía no con un número real. La pantalla y el flujo existen y funcionan, pero en nuestra [tabla de paridad con Periskope](/products/lines) esas filas figuran como parciales hasta que las pasemos por WhatsApp de verdad. Empezá con un número de prueba.

## Un dueño, un nombre y un color por línea

Ajustes › Números lista todas las líneas en una tabla: nombre, número, dueño, estado, la hora del último mensaje (sin contenido) y cuántos chats tiene abiertos. Se busca y se ordena por cualquier columna, y la cabecera queda fija cuando la tabla scrollea.

Tres cosas conviene dejar hechas el primer día:

- **Renombrá la línea** en su misma fila: "Ventas AR", "Soporte", "Cobranzas". El número solo no le dice nada a nadie.
- **Elegí el dueño.** El dueño es quien está a cargo de la línea. Siempre ve sus chats, aunque la línea esté restringida, y si un admin le permite conectar números, también puede reconectarla, renombrarla, compartirla y borrarla. Solo un admin cambia el dueño, y hay un botón para asignar dueño de una vez a todas las líneas que no tienen. Los chats se asignan a otras personas: el dueño responde por la línea.
- **Elegí un color** de la paleta corta. La lista de chats muestra un punto de ese color en cada conversación, y el mismo color aparece en el selector de línea y en "Responder desde". Cuando tenés cinco números, saber de un vistazo por cuál entró un mensaje ahorra errores.

Si una línea se desconecta, Lines avisa y te deja escanear el QR de nuevo. Quien es dueño de la línea es la persona a quien le conviene recibir ese aviso.

## Quién ve qué

Es la parte que más se subestima. Cada línea puede estar abierta a todo el workspace o restringida. Lo que ve cada persona:

- Un **admin** ve todas las líneas.
- Un **member** ve las líneas abiertas a todo el workspace, las que son suyas y las que le compartieron.
- En tu **espacio personal** ves las líneas que agregaste ahí, y no las de un workspace.

Cuando tenés varias líneas con el mismo tipo de acceso, hay grupos de líneas (Ventas, Operaciones): les das acceso a una persona o a un equipo de una vez, también para las líneas que sumes después. Si borrás un grupo, las líneas quedan ahí, sin grupo, y quien las veía solo por ese grupo deja de verlas.

Una regla práctica: restringí todo y abrí lo que haga falta. Es más fácil dar acceso que explicar por qué alguien leyó un chat de cobranzas.

## Trabajar con todas las líneas a la vez

En la bandeja hay un selector: elegís una línea o ves todas juntas. La elección se recuerda por persona. Cuando ves todas, cada chat muestra su etiqueta de línea.

El caso que pocas guías cubren es el de un contacto o un grupo que habla con dos de tus números. En Lines es **una sola fila** con los no leídos de todas las líneas. Al abrirla ves los mensajes de todas en orden, sin las copias que un grupo manda a cada número, y cada mensaje dice por qué línea entró. Leer, archivar, posponer o cerrar la fila vale para todas las líneas. Solo cuentan las líneas que esa persona puede ver.

Para responder, el campo de escribir muestra **Responder desde**, con la línea del último mensaje por defecto. Todo lo que mandes sale por la línea elegida. No se pueden elegir líneas desconectadas ni líneas que salieron del grupo, y un chat 1:1 solo se contesta desde líneas que ya tienen ese chat. Ese último límite evita escribirle por primera vez a un cliente desde el número equivocado.

## Una rutina de la semana

Con las decisiones tomadas, mantener esto lleva poco:

- **Cada mañana:** abrir la bandeja con "todas las líneas" y revisar los no leídos.
- **Una vez por semana:** mirar la tabla de Ajustes › Números. Una línea con estado caído o con la hora del último mensaje de hace días es la que hay que revisar.
- **Cada vez que alguien entra o sale del equipo:** revisar los dueños y los accesos.

## Lo que todavía falta

- Muchas de las filas que dependen de WhatsApp están probadas contra un proveedor simulado y figuran como parciales hasta que las probemos con números reales.
- Los números de la Cloud API oficial no crean grupos ni administran miembros. Eso pasa por una línea conectada por QR.
- No hay apps nativas en App Store ni Google Play. Hay una app instalable con avisos push.

## Precio

Self-host a $0 con AGPLv3, con todas las funciones. Vos corrés el gateway de WhatsApp o le pagás a Meta por la API oficial. En zerosoft Cloud hay un plan gratis para empezar y después pagás por uso; los asientos no se cobran, así que sumar a otra persona al equipo no cambia la factura. Periskope cobra por asiento (su plan Starter cuesta cerca de $25 por asiento por mes en [su lista de precios](https://periskope.app/pricing)); la comparación completa está en [Lines vs Periskope](/compare/periskope-alternative).

Si todavía no tenés un criterio para armar los grupos de tus clientes, el siguiente paso es [una plantilla de grupo de WhatsApp para cada cliente nuevo](/blog/plantillas-de-grupo-de-whatsapp-para-clientes).
