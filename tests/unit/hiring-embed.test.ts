// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { EMBED_NOT_FOUND, embedScript, type EmbedData } from '@/lib/hiring/embed';
import { embedScriptUrl, embedSnippet } from '@/lib/hiring/embed-snippet';

const base: EmbedData = {
  company: 'Acme',
  locale: 'en',
  noRoles: 'There are no open roles right now.',
  allJobs: 'All jobs',
  careersUrl: 'https://zerosoft.example/careers/acme',
  jobs: [
    { title: 'Support engineer', department: 'Support', location: 'Lisbon', workplace: 'Hybrid', employment: 'Full-time', url: 'https://zerosoft.example/careers/acme/support-engineer' },
    { title: 'Designer', department: 'Product', location: 'Remote', workplace: 'Remote', employment: 'Contract', url: 'https://zerosoft.example/careers/acme/designer' },
    { title: 'Support lead', department: 'Support', location: 'Remote', workplace: 'Remote', employment: 'Full-time', url: 'https://zerosoft.example/careers/acme/support-lead' },
  ],
};

/** Corre el script como lo haría el navegador, con la etiqueta <script> como currentScript. */
function run(data: EmbedData, attrs: Record<string, string> = {}, html = '<div id="zerosoft-jobs"></div>') {
  document.body.innerHTML = html;
  const tag = document.createElement('script');
  for (const [k, v] of Object.entries(attrs)) tag.setAttribute(k, v);
  document.body.appendChild(tag);
  Object.defineProperty(document, 'currentScript', { configurable: true, get: () => tag });
  new Function(embedScript(data))();
  Object.defineProperty(document, 'currentScript', { configurable: true, get: () => null });
}

const titles = (sel: string) => [...document.querySelectorAll(sel)].map((n) => n.textContent);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('hiring embed snippet', () => {
  it('points at embed.js next to the careers page', () => {
    expect(embedScriptUrl('https://zerosoft.example/careers/acme')).toBe('https://zerosoft.example/careers/acme/embed.js');
    expect(embedScriptUrl('https://zerosoft.example/careers/acme/')).toBe('https://zerosoft.example/careers/acme/embed.js');
    expect(embedSnippet('https://zerosoft.example/careers/acme')).toBe('<div id="zerosoft-jobs"></div>\n<script src="https://zerosoft.example/careers/acme/embed.js" async></script>');
  });

  it('the not-found answer is valid JavaScript that does nothing', () => {
    expect(() => new Function(EMBED_NOT_FOUND)()).not.toThrow();
  });
});

describe('hiring embed script', () => {
  it('groups by department by default, keeping the first-seen order, with links to each job', () => {
    run(base);
    expect(titles('.zs-jobs-group-title')).toEqual(['Support', 'Product']);
    expect(titles('.zs-jobs-link')).toEqual(['Support engineer', 'Support lead', 'Designer']);
    expect([...document.querySelectorAll<HTMLAnchorElement>('.zs-jobs-link')].map((a) => a.getAttribute('href'))).toEqual([base.jobs[0].url, base.jobs[2].url, base.jobs[1].url]);
    // El área ya está en el título del grupo: no se repite en la línea del puesto.
    expect(titles('.zs-jobs-meta')[0]).toBe('Lisbon · Hybrid · Full-time');
    expect(document.querySelector<HTMLAnchorElement>('.zs-jobs-all')?.getAttribute('href')).toBe(base.careersUrl);
    expect(document.querySelector('.zs-jobs')?.getAttribute('lang')).toBe('en');
  });

  it('groups by location or not at all, as the script tag says', () => {
    run(base, { 'data-group': 'location' });
    expect(titles('.zs-jobs-group-title')).toEqual(['Lisbon', 'Remote']);
    expect(titles('.zs-jobs-meta')[0]).toBe('Support · Hybrid · Full-time');
    // En el grupo Remote no se repite "Remote" de la modalidad.
    expect(titles('.zs-jobs-meta')[1]).toBe('Product · Contract');
    run(base, { 'data-group': 'none' });
    expect(titles('.zs-jobs-group-title')).toEqual([]);
    expect(document.querySelectorAll('.zs-jobs-group')).toHaveLength(1);
    expect(titles('.zs-jobs-meta')[1]).toBe('Product · Remote · Contract');
    run(base, { 'data-group': 'nonsense' });
    expect(titles('.zs-jobs-group-title')).toEqual(['Support', 'Product']);
  });

  it('shows the empty message when nothing is published', () => {
    run({ ...base, jobs: [] });
    expect(titles('.zs-jobs-empty')).toEqual([base.noRoles]);
    expect(document.querySelectorAll('.zs-jobs-item')).toHaveLength(0);
    expect(document.querySelector('.zs-jobs-all')).toBeNull();
  });

  it('draws after the script tag when the page has no target, or in data-target', () => {
    run(base, {}, '<p id="before"></p>');
    const root = document.getElementById('zerosoft-jobs');
    expect(root?.previousElementSibling?.tagName).toBe('SCRIPT');
    run(base, { 'data-target': 'careers' }, '<section id="careers">old</section>');
    expect(document.querySelector('#careers .zs-jobs')).not.toBeNull();
    expect(document.getElementById('careers')?.textContent).not.toContain('old');
  });

  it('never turns what the team wrote into HTML, and survives </script> in a title', () => {
    const evil = '<img src=x onerror="window.__pwned=1"></script><b>x</b>';
    const src = embedScript({ ...base, jobs: [{ ...base.jobs[0], title: evil, department: evil }] });
    expect(src).not.toContain('</script>');
    run({ ...base, jobs: [{ ...base.jobs[0], title: evil, department: evil }] });
    expect(document.querySelector('.zs-jobs img')).toBeNull();
    expect(document.querySelector('.zs-jobs-link')?.textContent).toBe(evil);
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});
