/**
 * Hiring: la lista de puestos para embeber en el sitio de la empresa. Un
 * <script> que se pega en cualquier página y dibuja los puestos publicados,
 * agrupados por área o por ubicación, con links a la página de empleos. Toma
 * la tipografía y los colores del sitio (no trae estilos propios, solo clases
 * zs-jobs-* para quien quiera ajustarlo). Los datos van adentro del script: un
 * solo pedido, sin CORS. Arma el DOM con textContent: nada de lo que escribe el
 * equipo entra como HTML.
 */
import { careersStrings } from './careers-i18n';
import { jobUrl, type PublicCareers, type PublicJob } from './careers';
import { appBase } from './core';

export interface EmbedJob {
  title: string;
  department: string;
  location: string;
  workplace: string;
  employment: string;
  url: string;
}

export interface EmbedData {
  company: string;
  locale: string;
  noRoles: string;
  allJobs: string;
  careersUrl: string;
  jobs: EmbedJob[];
}

/** Datos públicos de los puestos: lo mismo que muestra la página de empleos, nada más. */
export function embedData(c: PublicCareers, jobs: PublicJob[]): EmbedData {
  const t = careersStrings(c.locale);
  return {
    company: c.company,
    locale: c.locale,
    noRoles: t.noRoles,
    allJobs: t.allJobs,
    careersUrl: `${appBase()}/careers/${c.settings.handle}`,
    jobs: jobs.map((j) => ({
      title: j.title,
      department: j.department,
      location: j.location,
      workplace: t.workplace[j.workplace] ?? '',
      employment: t.employment[j.employmentType] ?? '',
      url: jobUrl(c.settings.handle, j.slug),
    })),
  };
}

/** JSON seguro dentro de un <script> o de un .js servido aparte (sin `</script>` ni separadores de línea de JS viejos). */
function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * El script. Opciones en la etiqueta <script>:
 * - data-group="department" (por defecto), "location" o "none";
 * - data-target="<id>": dónde dibujar (por defecto #zerosoft-jobs, o justo después del script si no existe).
 */
export function embedScript(data: EmbedData): string {
  return `/* zerosoft Hiring: lista de puestos (${data.jobs.length}) */
(function () {
  var DATA = ${safeJson(data)};
  var script = document.currentScript;
  function attr(name) { return script ? script.getAttribute(name) : null; }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function render() {
    var targetId = attr('data-target') || 'zerosoft-jobs';
    var root = document.getElementById(targetId);
    if (!root) {
      root = el('div');
      root.id = targetId;
      if (script && script.parentNode) script.parentNode.insertBefore(root, script.nextSibling);
      else document.body.appendChild(root);
    }
    var group = attr('data-group');
    if (group !== 'location' && group !== 'none') group = 'department';
    var box = el('div', 'zs-jobs');
    box.setAttribute('lang', DATA.locale);
    if (DATA.jobs.length === 0) {
      var empty = el('p', 'zs-jobs-empty', DATA.noRoles);
      box.appendChild(empty);
    } else {
      var groups = [];
      var byKey = {};
      DATA.jobs.forEach(function (job) {
        var key = group === 'none' ? '' : (group === 'location' ? job.location : job.department) || '';
        if (!byKey.hasOwnProperty(key)) { byKey[key] = []; groups.push(key); }
        byKey[key].push(job);
      });
      groups.forEach(function (key) {
        var section = el('section', 'zs-jobs-group');
        if (key) section.appendChild(el('h3', 'zs-jobs-group-title', key));
        var list = el('ul', 'zs-jobs-list');
        byKey[key].forEach(function (job) {
          var item = el('li', 'zs-jobs-item');
          var link = el('a', 'zs-jobs-link', job.title);
          link.href = job.url;
          item.appendChild(link);
          // Lo que ya dice el título del grupo no se repite.
          var meta = [group === 'department' ? '' : job.department, group === 'location' ? '' : job.location, job.workplace, job.employment].filter(function (v, i, all) {
            // Sin vacíos, sin lo que ya dice el grupo y sin repetidos ("Remote" de ubicación y de modalidad).
            return v && v.toLowerCase() !== key.toLowerCase() && all.findIndex(function (w) { return w && w.toLowerCase() === v.toLowerCase(); }) === i;
          }).join(' \u00b7 ');
          if (meta) {
            item.appendChild(document.createTextNode(' '));
            item.appendChild(el('span', 'zs-jobs-meta', meta));
          }
          list.appendChild(item);
        });
        section.appendChild(list);
        box.appendChild(section);
      });
    }
    if (DATA.jobs.length > 0) {
      var more = el('p', 'zs-jobs-more');
      var all = el('a', 'zs-jobs-all', DATA.allJobs);
      all.href = DATA.careersUrl;
      more.appendChild(all);
      box.appendChild(more);
    }
    root.textContent = '';
    root.appendChild(box);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render);
  else render();
})();
`;
}

/** Respuesta cuando el handle no existe o la página está despublicada: no rompe el sitio que lo carga. */
export const EMBED_NOT_FOUND = '/* zerosoft Hiring: this careers page does not exist or is not published */\n';
