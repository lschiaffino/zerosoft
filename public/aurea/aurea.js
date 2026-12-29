(function () {
  var LOGO = 'https://acdn-us.mitiendanube.com/stores/005/865/186/themes/common/logo-1651569978-1749415740-317009dad040e98b874a3a9256ce7cb11749415740.png';
  var STORE = 'https://www.aureabienestar.com';
  var FREE_SHIP = 99000;
  var XFER = 0.05;

  var fmt = function (n) { return '$' + Math.round(n).toLocaleString('es-AR'); };
  window.AUREA = {
    STORE: STORE, FREE_SHIP: FREE_SHIP, XFER: XFER, fmt: fmt,
    bySlug: function (s) { return (window.AUREA_PRODUCTS || []).find(function (p) { return p.slug === s; }); },
    esc: function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); },
  };

  var cats = [
    ['Almohadas', '/almohadas/'], ['Postura y espalda', '/postura-y-espalda/'], ['Home office', '/home-office/'],
    ['Rehabilitación', '/rehabilitacion-y-movilidad/'], ['Bastones y andadores', '/bastones-y-andadores/'],
  ];
  var header =
    '<div class="announce">Envío gratis desde ' + fmt(FREE_SHIP) + ' · Envíos a todo el país 🇦🇷</div>' +
    '<header class="header"><div class="wrap">' +
    '<a class="logo" href="index.html" aria-label="Áurea Bienestar"><img src="' + LOGO + '" alt="Áurea Bienestar"></a>' +
    '<nav class="nav">' + cats.map(function (c) { return '<a href="' + STORE + c[1] + '">' + c[0] + '</a>'; }).join('') +
    '<a href="separador-de-piernas.html">Separador de piernas</a></nav>' +
    '<span class="spacer"></span><a class="cart" href="' + STORE + '/comprar/">Carrito</a>' +
    '</div></header>';
  var footer =
    '<footer class="footer"><div class="wrap">' +
    '<div>Áurea Bienestar · Productos de bienestar, salud y movilidad · <a href="' + STORE + '/cambios-y-devoluciones/">Cambios y devoluciones</a> · <a href="' + STORE + '/preguntas-frecuentes/">Preguntas frecuentes</a> · <a href="https://instagram.com/aureabienestar.ok">Instagram</a></div>' +
    '<div class="demo">Concepto de rediseño (demo). La tienda oficial es <a href="' + STORE + '">aureabienestar.com</a>: los botones de compra llevan ahí.</div>' +
    '</div></footer>';

  document.addEventListener('DOMContentLoaded', function () {
    var h = document.getElementById('site-header');
    var f = document.getElementById('site-footer');
    if (h) h.outerHTML = header;
    if (f) f.outerHTML = footer;
  });
})();
