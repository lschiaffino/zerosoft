---
title: "CRM de zerosoft vs. HubSpot: qué hace cada uno hoy"
description: "HubSpot vs. el CRM de zerosoft, revisado en diciembre de 2026: dónde gana HubSpot, qué hace hoy zerosoft (firma y cobro, llamadas, IA) y quién debería elegir cuál."
date: "2026-10-05"
updated: "2026-12-29"
author: "zerosoft"
tags: ["crm", "hubspot", "comparativa"]
---

HubSpot es una plataforma de marketing, ventas, soporte y contenido con un CRM en el medio, construida durante casi dos décadas por una empresa grande. El CRM de zerosoft es un CRM de ventas: contactos, empresas, deals, leads y tickets, con email, llamadas, cotizaciones y reportes alrededor. Este post dice dónde gana HubSpot, qué hace hoy nuestro CRM y quién debería elegir cuál.

La primera versión es de octubre. La revisamos el 29 de diciembre de 2026 contra el código y la [tabla de paridad del CRM](/products/crm), porque varias cosas que decíamos que faltaban ya están: firma y cobro en cotizaciones, llamadas desde el navegador, resúmenes y asistente con IA, auditoría, permisos por campo y sync con HubSpot.

## La versión corta

- **Quedate en HubSpot** si tu marketing pasa por el CRM (campañas masivas, landing pages, nurturing según el comportamiento en tu sitio), si dependés de su marketplace de integraciones, si tu equipo vende desde la app del celular o si usás objetos propios con pipelines y workflows.
- **Mirá el CRM de zerosoft** si usás el pipeline, las fichas, el email y las llamadas de ventas, las cotizaciones y los reportes, pagás asientos que no aprovechás y preferís ser dueño de la base, la API y el código.

## Dónde HubSpot sigue adelante

**Marketing.** Campañas de email masivas, landing pages, flujos de nurturing y segmentación por comportamiento web. Nuestro CRM no tiene módulo de marketing: tiene formularios de captura, lead scoring y secuencias de ventas uno a uno.

**Integraciones.** HubSpot tiene un marketplace enorme de apps de terceros. Nosotros tenemos Slack, Zoom, Stripe, Zapier y Make integrados, API REST, webhooks y Flow, que conecta con el resto de la suite y con cualquier API por HTTP. No hay un directorio de apps de terceros.

**Apps móviles.** HubSpot tiene apps nativas en App Store y Google Play. Nuestro CRM se instala como app web (PWA) en iOS y Android, las vistas ya abiertas andan sin conexión y las listas y el board pasan a tarjetas en el celular, pero no hay app en las tiendas.

**Email.** HubSpot conecta Gmail y Outlook hace años. Conectar Gmail en zerosoft requiere que Google verifique la app para los permisos de lectura y envío; hasta entonces solo funciona con usuarios de prueba. La conexión con Outlook y Microsoft 365 es nueva y todavía no la probamos con cuentas reales.

**Objetos propios y automatización.** En zerosoft podés crear hasta 20 objetos propios, con ficha, tabla, asociaciones, import y API, pero todavía sin pipelines, listas, workflows ni reportes sobre ellos. Los workflows se arman en una lista de pasos, sin lienzo visual.

**Reuniones grabadas.** Las llamadas y reuniones del timeline tienen resumen con IA y próximos pasos, pero nuestro bot que entra a grabar solo funciona en Google Meet; Zoom y Teams todavía no.

**Madurez.** Años de uso por miles de empresas, una red de partners y documentación de cumplimiento. Eso no se reemplaza con funciones.

## Qué hace hoy el CRM de zerosoft

**Registros y asociaciones.** Contactos, empresas, deals, leads y tickets con su timeline y sus tareas. Un contacto puede estar en varias empresas, con etiquetas (decisor, facturación, champion) y una primaria. Jerarquía de empresas, detección y merge de duplicados, papelera, campos propios, tags e historial de cada propiedad.

**Pipelines.** Varios pipelines con etapas y probabilidades propias, campos obligatorios por etapa, reglas para no saltear etapas, tabla y tablero kanban, ganado o perdido con motivo e indicador de deals estancados. Más en [cómo mantener el pipeline al día](/blog/higiene-del-pipeline).

**Email y llamadas.** Envío desde tu Gmail en el timeline, sync de la bandeja con los hilos en el contacto correcto, plantillas y snippets con variables, tracking de aperturas y clics, y secuencias que se cortan solas si el contacto responde, reserva o se da de baja. Llamadas desde el navegador con Twilio (la cuenta y los minutos los ponés vos), con grabación opcional con aviso, transcripción y resumen en el timeline.

**Productos y cotizaciones.** Catálogo con SKU, impuestos y recurrencia; líneas en cada deal; varias monedas. Las cotizaciones tienen página pública donde el cliente firma (nombre y firma dibujada, con certificado de auditoría descargable) y paga con Stripe Checkout; al pagar, la cotización queda pagada y el deal ganado.

**Captura y calificación.** Formularios en pasos, con campos condicionales, UTMs, CAPTCHA y dueño por respuesta o round-robin. Hasta 10 lead scores con reglas de propiedades, actividad y email.

**IA.** Si la IA está activada: borrador de emails, resumen de contactos, empresas y deals, un asistente que busca y propone cambios que se aplican solo al confirmar, y agentes que completan datos de empresas y contactos o escriben el primer email de prospección. Cada cambio y cada email pasa por tu revisión.

**Equipos y permisos.** Equipos anidados, permisos de ver, editar y borrar por objeto (todo, lo propio o lo del equipo), propiedades propias de solo lectura u ocultas por equipo, cuotas y un registro de auditoría de exports, imports, borrados y cambios de ajustes. SSO por SAML y SCIM están en la edición Enterprise (carpeta `/ee`, con licencia aparte de la AGPL).

**Workflows y reportes.** Workflows para contactos, empresas, deals y tickets con 22 disparadores, ramas y esperas. Reportes de embudo, forecast, origen, responsable y actividad, reportes entre objetos y dashboards con widgets. Ver [cinco recetas](/blog/workflows-crm-tareas-de-seguimiento) y [la revisión semanal](/blog/revision-semanal-del-crm).

**Importar, exportar y API.** Migración directa desde HubSpot por API (registros, actividades, asociaciones, propiedades y listas), import CSV con presets para HubSpot y otros CRMs, y exportación a Excel, CSV o JSON. API REST en `/api/v1/crm/*` con scopes por clave, documentada en [/docs](/docs).

**El resto de la suite.** Cada reserva de Cal crea el contacto y registra la reunión, y los chats de WhatsApp de Inbox y Lines crean contactos y se ven en su ficha.

## Precios

HubSpot tiene un CRM gratis y hubs pagos por plan y por asiento, con algunos productos que cobran por contactos de marketing. Los detalles cambian seguido: mirá su página de precios. Si estás entre HubSpot y Zoho, comparamos [planes, límites y exportación de los dos](/blog/zoho-crm-vs-hubspot).

El CRM de zerosoft cuesta $0 en tu servidor, con todas las funciones del core, bajo AGPLv3. En zerosoft Cloud hay un plan gratis y después pago por uso (emails, almacenamiento). No se cobra por asiento ni por contacto.

## Quién debería quedarse en HubSpot

- Equipos donde **marketing y ventas comparten el CRM** y viven de campañas y landing pages.
- Empresas cuyo stack depende del **marketplace de integraciones**.
- Vendedores que trabajan desde **la app nativa del celular**.
- Equipos que **dependen de Outlook** y no quieren ser los primeros en probar una conexión nueva.
- Quien modela su negocio con **objetos propios con pipelines, workflows y reportes**.

## A quién le sirve el CRM de zerosoft

- Equipos chicos que usan HubSpot como **base de contactos, pipeline, email y cotizaciones** y pagan por mucho más.
- Founders y agencias que quieren **secuencias, cotizaciones con firma y cobro, y reportes** sin una llamada de ventas.
- **Developers** que quieren una API documentada, exportación completa y self-hosting sobre SQLite o Turso.
- Equipos a los que les importa **dónde viven los datos de sus clientes**. Más sobre eso en [tus contactos son tuyos](/blog/tus-contactos-son-tuyos-no-de-hubspot).
- Quien ya usa **Cal, Link, Inbox o Lines** de zerosoft.

## Probalo con tus datos

Hay dos caminos. El rápido: conectá tu cuenta de HubSpot en Ajustes del CRM, mirá la vista previa y traé contactos, empresas, deals y actividades; reimportar actualiza en vez de duplicar. Si querés usar los dos un tiempo, el sync de ida y vuelta mantiene a zerosoft al día con HubSpot cada minuto, y la escritura hacia HubSpot es un interruptor aparte, apagado por defecto. El manual: exportá un CSV y seguí [la guía de migración por CSV](/blog/migrar-contactos-de-hubspot-por-csv).

Después armá un pipeline y hacé tu próxima revisión semanal desde ahí. Con una tarde alcanza para saber si te sirve.
