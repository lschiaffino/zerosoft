---
title: "Cómo revisar el diff que deja un agente de código antes del PR"
description: "Un método de diez minutos para revisar el trabajo de un agente de código: qué mirar en el diff, cómo pedir correcciones y cómo lo resuelve Crew, que todavía está en vista previa."
date: "2026-12-14"
author: "zerosoft"
tags: ["crew", "orca", "guía"]
---

Cuando un agente de código termina, lo difícil empieza: alguien tiene que decidir si lo que dejó se puede mergear. Orca, el IDE open source para correr varios agentes en paralelo, le dedica una parte de su documentación a eso. Según su [README](https://github.com/stablyai/orca), se puede dejar notas en líneas concretas del diff y devolvérselas al agente para que las corrija. No pudimos abrir esa página de docs desde donde escribimos, así que no vamos a describir cómo funciona por dentro. Sí podemos contarte el método que usamos nosotros, y qué parte hace hoy Crew.

Crew es la app de zerosoft que corre agentes de código en paralelo, cada uno en su propia VM y su propia rama. Hoy está en vista previa interna: todavía no la abre cualquiera. El método de abajo sirve con cualquier agente y cualquier herramienta de diff; donde hablemos de Crew lo vas a ver marcado.

## Por qué el diff de un agente se revisa distinto

El código que escribe una persona viene con contexto: sabés quién es, qué estaba tocando, qué duda tenía. El de un agente viene con un resumen amable y un montón de líneas. Tres cosas que se repiten:

- **Hace lo pedido y algo más.** Renombra una función "ya que estaba" o agrega un helper que nadie pidió.
- **Pasa los tests que él mismo escribió.** Si el pedido era arreglar un bug, un test nuevo que verifica el arreglo no prueba que el arreglo sea correcto.
- **Toca archivos que no tendría que tocar.** Lockfiles, configuración, archivos generados.

Por eso la revisión empieza por el alcance, no por las líneas.

## El método: cinco pasadas, diez minutos

### 1. Leé el pedido antes que el diff

Volvé a leer lo que le pediste. Escribí en una línea qué cambio esperabas. Sin esa línea, cualquier diff prolijo parece razonable.

En Crew el pedido queda guardado en la tarea, arriba del diff, así que se lee sin salir de la pantalla.

### 2. Mirá la lista de archivos, no el contenido

Antes de abrir un solo archivo, contá cuántos cambió y cuáles. Un pedido de "arreglá el loop de redirección del login" que toca doce archivos merece una pregunta. Descartá de entrada lo que no tiene por qué estar: formateo masivo, cambios en `package-lock.json`, archivos de CI.

Crew muestra el diff archivo por archivo, con el estado de cada uno (nuevo, cambiado, borrado, renombrado) y sus líneas agregadas y borradas. Cada archivo se pliega, y las líneas largas hacen scroll dentro de su archivo en vez de romper la página.

### 3. Leé los tests primero

Abrí los tests nuevos antes que el código. Preguntate si fallarían sin el arreglo. Si el agente escribió un test que solo repite la implementación, lo vas a ver enseguida: la aserción compara el resultado con el mismo cálculo que hace el código.

### 4. Buscá lo que falta

Un diff solo muestra lo que cambió. Pensá en lo que debería haber cambiado y no está: la migración, el texto traducido, la entrada en el changelog, el caso de error. Una lista corta por proyecto ayuda. La nuestra, para cualquier cambio de interfaz:

- ¿Está en los tres idiomas?
- ¿Se ve bien en modo oscuro y a 390 píxeles de ancho?
- ¿Se puede usar con teclado?

### 5. Corré el cambio

Leer no alcanza. Bajá la rama y probá el flujo que cambió. Si tardás más de diez minutos en poder probarlo, el problema no es el agente: es tu entorno de desarrollo.

## Cómo devolver correcciones

Si algo está mal, hay dos caminos.

**Corregirlo vos.** Para un detalle de una línea es lo más rápido. Bajás la rama, arreglás y pusheás.

**Pedirle otra vuelta al agente.** Para algo más grande, escribí un pedido nuevo que incluya lo que viste: archivo, línea y qué esperabas. Un pedido como "en `login.ts`, la redirección ignora el parámetro `next`; hacé que lo respete y agregá un test que lo cubra" se resuelve a la primera. "Está mal, arreglalo" no.

Orca lo hace más cómodo, porque las notas se escriben sobre las líneas del diff y viajan al agente solas. En Crew todavía no existe: no hay notas en líneas ni seguimiento sobre la misma tarea. Lo que hay es **Correr de nuevo**, que arranca una tarea nueva con el mismo pedido, y la opción de escribir una tarea nueva con tus correcciones. Cada una trabaja en su propia rama, así que no pisan a la anterior.

## Lo que hace Crew hoy en la revisión

Para que no tengas que adivinar, esto es lo que existe, verificado en el código:

- **Una VM y una rama por tarea.** Cada tarea corre en una microVM de Vercel Sandbox con un clon nuevo del repositorio, en una rama `crew/<título>-<id>`. Podés tener hasta 6 tareas trabajando a la vez por persona y cada una se corta a los 30 minutos.
- **Salida en vivo, de solo lectura.** Ves lo que imprime el agente mientras trabaja. No podés escribirle.
- **Diff con números de línea** viejos y nuevos, que se guarda hasta 400.000 caracteres. Si el diff es más largo, Crew te avisa que lo que ves es el principio.
- **Abrir pull request** desde la tarea. El servidor arma el commit y el PR con tu cuenta de GitHub. El mensaje de commit es el título de la tarea y el PR usa el pedido: todavía no se redactan a partir del diff.
- **Falla antes de entregar un PR incompleto.** Si el agente deja archivos de más de 1 MB, o más archivos de los que entran en el PR, la tarea queda en "Falló" con el error `changes_too_large`. El diff se puede mirar igual. Preferimos eso a un PR al que le faltan archivos sin que te enteres.
- **Tu token no llega al agente.** El token de GitHub se usa para clonar y se borra de la VM antes de que corra el agente. Si todavía aparece en la configuración de git, la tarea falla sin correr nada.
- **Privada por defecto.** Una tarea la ve solo quien la creó. Con **Compartir con el workspace** la lee, en solo lectura, la gente del workspace que también tiene ese repositorio. Solo quien la creó abre el PR, la cancela o la borra. Pedirle a un colega una segunda mirada sobre el diff no requiere pasarle credenciales.

## Lo que falta

Para que no te lleves una idea de más: Crew todavía no tiene notas en líneas del diff, no puede mandarle al agente los checks en rojo ni los comentarios del review, no te avisa cuando una tarea termina, no corre más agentes que Claude Code y Codex y no deja editar archivos a mano. La lista completa está en la tabla de paridad de la app, y en nuestro [roadmap público](/feedback-board/roadmap) la ordenamos por lo que más nos frena.

También hay una diferencia de fondo con Orca: Orca corre en tu máquina con tu propia suscripción del agente. Crew corre en una VM en la nube con una clave de modelo configurada en el servidor, así que el costo del modelo lo paga quien administra ese servidor. Y como es open source con licencia AGPL, ese servidor puede ser el tuyo.

## Una plantilla para pegar en el PR

Sea cual sea la herramienta, copiá esto en la descripción de cualquier PR que venga de un agente:

```
Pedido original: <una línea>
Archivos tocados: <n>, de los cuales fuera de alcance: <ninguno / cuáles>
Tests: <nuevos y qué verifican>
Probado a mano: <flujo y resultado>
Falta: <migración, traducciones, changelog, o nada>
```

Rellenarla lleva dos minutos y obliga a hacer las cinco pasadas. Si no podés completar una línea, el PR no está listo.
