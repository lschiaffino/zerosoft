/*
 * Dibuja diagramas Mermaid dentro del iframe con sandbox (public/sandbox/mermaid.html). Al cargar le pasa a la
 * página que lo contiene un MessageChannel (solo si es de este sitio); por ese canal la página manda
 * { type: 'zs-mermaid-render', id, text, theme, types, secure } y recibe { type: 'zs-mermaid-result', id, svg } o
 * { ..., error }. No escucha mensajes de ninguna ventana.
 */
(function () {
  'use strict';
  var seq = 0;
  var queue = Promise.resolve();

  function cleanup(id) {
    var left = document.getElementById(id);
    if (left) left.remove();
    left = document.getElementById('d' + id);
    if (left) left.remove();
  }

  function render(d) {
    var id = 'zsm' + ++seq;
    var done;
    // Sin Mermaid (no cargó): no es un error del texto.
    if (!window.mermaid) return Promise.resolve({ error: 'unavailable' });
    try {
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: d.theme === 'dark' ? 'dark' : 'default',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        maxTextSize: 20000,
        maxEdges: 500,
        suppressErrorRendering: true,
        fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
        journey: { textPlacement: 'tspan' },
        secure: d.secure,
      });
      var type;
      try {
        type = window.mermaid.detectType(d.text);
      } catch (e) {
        return Promise.resolve({ error: 'syntax' });
      }
      if (d.types.indexOf(type) < 0) return Promise.resolve({ error: 'unsupported' });
      done = window.mermaid.render(id, d.text, document.getElementById('host')).then(
        function (r) {
          return { svg: r.svg };
        },
        function () {
          return { error: 'syntax' };
        },
      );
    } catch (e) {
      done = Promise.resolve({ error: 'syntax' });
    }
    // Lo que Mermaid deja en la página se borra cuando termina de dibujar, no antes (lo usa mientras dibuja).
    return done.then(function (r) {
      cleanup(id);
      return r;
    });
  }

  // Un canal propio con la página que abrió el iframe: los textos llegan y los SVG vuelven solo por acá. El aviso
  // de que está listo (con el otro extremo del canal) va únicamente al origen de este sitio, el mismo de esta página
  // (el iframe tiene origen opaco, pero su dirección es la del sitio).
  var channel = new MessageChannel();
  channel.port1.onmessage = function (e) {
    var d = e.data || {};
    if (d.type !== 'zs-mermaid-render' || typeof d.id !== 'string' || typeof d.text !== 'string' || !Array.isArray(d.types) || !Array.isArray(d.secure)) return;
    queue = queue
      .then(function () {
        return render(d);
      })
      .then(function (r) {
        channel.port1.postMessage({ type: 'zs-mermaid-result', id: d.id, svg: r.svg || null, error: r.error || null });
      });
  };
  // Con el número que la página puso en el fragmento: así sabe que este es el iframe que ella cargó.
  window.parent.postMessage({ type: 'zs-mermaid-ready', nonce: window.location.hash.slice(1) }, new URL(window.location.href).origin, [channel.port2]);
})();
