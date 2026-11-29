/*
 * Pasa un texto Mermaid a formas de Excalidraw dentro del iframe con sandbox (public/sandbox/mermaid-excalidraw.html),
 * con el conversor de Excalidraw (@excalidraw/mermaid-to-excalidraw, en /vendor/mermaid-to-excalidraw.js). Al cargar
 * le pasa a la página que lo contiene un MessageChannel (solo si es de este sitio, con el número que la página puso en
 * el fragmento); por ese canal la página manda { type: 'zs-m2e-parse', id, text, fontSize } y recibe
 * { type: 'zs-m2e-result', id, elements, files } o { ..., error }. No escucha mensajes de ninguna ventana.
 */
(function () {
  'use strict';
  var queue = Promise.resolve();
  var channel = new MessageChannel();

  function convert(d) {
    var parse = globalThis.zsMermaidToExcalidraw;
    // Sin Mermaid o sin el conversor (no cargaron): no es un error del texto.
    if (!window.mermaid || typeof parse !== 'function') return Promise.resolve({ error: 'unavailable' });
    var size = Number(d.fontSize);
    var config = size > 0 && size <= 200 ? { themeVariables: { fontSize: size + 'px' } } : undefined;
    return Promise.resolve()
      .then(function () {
        return parse(d.text, config);
      })
      .then(
        function (r) {
          return { elements: (r && r.elements) || [], files: (r && r.files) || {} };
        },
        function (err) {
          return { error: String((err && err.message) || err || 'syntax').slice(0, 500) };
        },
      );
  }

  channel.port1.onmessage = function (e) {
    var d = e.data || {};
    if (d.type !== 'zs-m2e-parse' || typeof d.id !== 'string' || typeof d.text !== 'string') return;
    queue = queue
      .then(function () {
        return convert(d);
      })
      .then(function (r) {
        try {
          channel.port1.postMessage(Object.assign({ type: 'zs-m2e-result', id: d.id }, r));
        } catch (err) {
          // Algo que no se puede copiar entre ventanas: se avisa en vez de quedar sin respuesta.
          channel.port1.postMessage({ type: 'zs-m2e-result', id: d.id, error: 'unavailable' });
        }
      });
  };
  // Con el número que la página puso en el fragmento: así sabe que este es el iframe que ella cargó.
  window.parent.postMessage({ type: 'zs-sandbox-ready', nonce: window.location.hash.slice(1) }, new URL(window.location.href).origin, [channel.port2]);
})();
