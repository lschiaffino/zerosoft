/*
 * App del sidebar de tickets de Zendesk para zerosoft Track.
 *
 * Muestra los issues de Track vinculados al ticket abierto y deja crear uno,
 * vincular uno existente o desvincular uno. Llama a la API v1 de zerosoft
 * (/api/v1/track/tickets y /api/v1/track/projects) por el proxy de Zendesk
 * con `secure: true`: la key queda en los ajustes seguros de la app
 * ({{setting.zerosoft_key}}) y nunca llega al navegador.
 *
 * strings.js (lo arma zerosoft al descargar la app) define ZS_ORIGIN y
 * ZS_STRINGS (en, es, pt).
 */
(function () {
  'use strict';

  var ORIGIN = window.ZS_ORIGIN;
  var ALL = window.ZS_STRINGS || {};
  var t = ALL.en || {};
  var client = window.ZAFClient ? window.ZAFClient.init() : null;
  var root = document.getElementById('app');
  var ticket = { id: '', subject: '', subdomain: '', url: '' };
  var issues = [];
  var notice = null;

  function fill(s, vars) {
    return String(s || '').replace(/\{(\w+)\}/g, function (m, k) {
      return vars && vars[k] !== undefined ? vars[k] : m;
    });
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') node.textContent = attrs[k];
      else if (k === 'onClick') node.addEventListener('click', attrs[k]);
      else if (k === 'onSubmit') node.addEventListener('submit', attrs[k]);
      else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) node.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) {
      if (c) node.appendChild(c);
    });
    return node;
  }

  function resize() {
    if (!client) return;
    var h = Math.min(Math.max(document.documentElement.scrollHeight, 80), 640);
    client.invoke('resize', { width: '100%', height: h + 'px' });
  }

  function render(nodes) {
    while (root.firstChild) root.removeChild(root.firstChild);
    nodes.forEach(function (n) {
      if (n) root.appendChild(n);
    });
    resize();
  }

  function api(method, path, body) {
    return client.request({
      url: ORIGIN + path,
      type: method,
      headers: { Authorization: 'Bearer {{setting.zerosoft_key}}', 'x-zerosoft-app': 'zendesk' },
      secure: true,
      contentType: 'application/json',
      data: body ? JSON.stringify(body) : undefined,
      dataType: 'json',
    });
  }

  function statusOf(err) {
    return (err && (err.status || (err.responseJSON && err.responseJSON.status))) || 0;
  }

  function errorText(err) {
    var status = statusOf(err);
    if (status === 401) return t.badKey;
    if (status === 404) return t.notFound;
    return t.error;
  }

  function query() {
    return '?provider=zendesk&ticket=' + encodeURIComponent(ticket.id) + (ticket.subdomain ? '&account=' + encodeURIComponent(ticket.subdomain) : '');
  }

  function link(body) {
    var payload = { provider: 'zendesk', ticket: ticket.id, ticketTitle: ticket.subject.slice(0, 300) };
    if (ticket.subdomain) payload.account = ticket.subdomain;
    if (ticket.url) payload.url = ticket.url;
    Object.keys(body).forEach(function (k) {
      payload[k] = body[k];
    });
    return api('POST', '/api/v1/track/tickets', payload);
  }

  function noticeNode() {
    if (!notice) return null;
    var n = el('p', { class: notice.error ? 'error' : 'muted', role: notice.error ? 'alert' : 'status', text: notice.text });
    notice = null;
    return n;
  }

  function home() {
    var list = issues.length
      ? el(
          'ul',
          {},
          issues.map(function (i) {
            return el('li', {}, [
              el('a', { href: i.url, target: '_blank', rel: 'noopener' }, [
                el('span', { class: 'issue-id', text: i.identifier }),
                el('span', { class: 'issue-title', text: i.title }),
                el('span', { class: 'issue-status', text: (i.status && i.status.name) || '' }),
              ]),
              el('button', { type: 'button', class: 'link', text: t.unlinkOne, 'aria-label': t.unlinkOne + ' ' + i.identifier, onClick: function () { unlink(i); } }),
            ]);
          }),
        )
      : el('p', { class: 'muted', text: t.none });
    render([
      el('h2', { text: t.linked }),
      noticeNode(),
      list,
      el('div', { class: 'actions' }, [
        el('button', { type: 'button', class: 'primary', text: t.create, onClick: createForm }),
        el('button', { type: 'button', text: t.link, onClick: linkForm }),
      ]),
    ]);
  }

  function load() {
    render([el('p', { class: 'muted', text: t.loading })]);
    return api('GET', '/api/v1/track/tickets' + query())
      .then(function (res) {
        issues = (res && res.data) || [];
        home();
      })
      .catch(function (err) {
        render([el('p', { class: 'error', role: 'alert', text: errorText(err) })]);
      });
  }

  function field(label, control) {
    return el('label', {}, [el('span', { text: label }), control]);
  }

  function createForm() {
    render([el('p', { class: 'muted', text: t.loading })]);
    api('GET', '/api/v1/track/projects')
      .then(function (res) {
        var teams = (res && res.data) || [];
        if (!teams.length) {
          notice = { text: t.noTeams, error: true };
          home();
          return;
        }
        var team = el('select', { name: 'team' }, teams.map(function (p) { return el('option', { value: p.id, text: p.name }); }));
        var title = el('input', { name: 'title', type: 'text', maxlength: '500', value: ticket.subject.slice(0, 500) });
        var description = el('textarea', { name: 'description', maxlength: '20000' });
        var pr = t.priorities || {};
        var priority = el('select', { name: 'priority' }, ['none', 'urgent', 'high', 'medium', 'low'].map(function (p) { return el('option', { value: p, text: pr[p] || p }); }));
        var error = el('p', { class: 'error', role: 'alert' });
        var submit = el('button', { type: 'submit', class: 'primary', text: t.submitCreate });
        var form = el(
          'form',
          {
            onSubmit: function (e) {
              e.preventDefault();
              if (!title.value.trim()) {
                error.textContent = t.titleRequired;
                title.focus();
                resize();
                return;
              }
              submit.disabled = true;
              link({ create: { projectId: team.value, title: title.value.trim(), description: description.value || undefined, priority: priority.value } })
                .then(function (res) {
                  issues = res.data || [];
                  notice = { text: fill(t.created, { id: res.issue.identifier }) };
                  home();
                })
                .catch(function (err) {
                  submit.disabled = false;
                  error.textContent = errorText(err);
                  resize();
                });
            },
          },
          [
            el('h2', { text: t.create }),
            field(t.team, team),
            field(t.title, title),
            field(t.description, description),
            field(t.priority, priority),
            error,
            el('div', { class: 'actions' }, [submit, el('button', { type: 'button', text: t.cancel, onClick: home })]),
          ],
        );
        form.addEventListener('keydown', function (e) {
          if (e.key === 'Escape') home();
        });
        render([form]);
        title.focus();
      })
      .catch(function (err) {
        notice = { text: errorText(err), error: true };
        home();
      });
  }

  function linkForm() {
    var input = el('input', { name: 'issue', type: 'text', placeholder: t.issuePlaceholder, maxlength: '2000' });
    var error = el('p', { class: 'error', role: 'alert' });
    var submit = el('button', { type: 'submit', class: 'primary', text: t.submitLink });
    var form = el(
      'form',
      {
        onSubmit: function (e) {
          e.preventDefault();
          var ref = input.value.trim();
          if (!ref) {
            error.textContent = t.notFound;
            input.focus();
            resize();
            return;
          }
          submit.disabled = true;
          link({ issue: ref })
            .then(function (res) {
              issues = res.data || [];
              notice = { text: fill(t.linkedOk, { id: res.issue.identifier }) };
              home();
            })
            .catch(function (err) {
              submit.disabled = false;
              error.textContent = errorText(err);
              resize();
            });
        },
      },
      [
        el('h2', { text: t.link }),
        field(t.issue, input),
        error,
        el('div', { class: 'actions' }, [submit, el('button', { type: 'button', text: t.cancel, onClick: home })]),
      ],
    );
    form.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') home();
    });
    render([form]);
    input.focus();
  }

  function unlink(issue) {
    api('DELETE', '/api/v1/track/tickets' + query() + '&issue=' + encodeURIComponent(issue.id))
      .then(function (res) {
        issues = (res && res.data) || [];
        notice = { text: fill(t.unlinkedOk, { id: issue.identifier }) };
        home();
      })
      .catch(function (err) {
        notice = { text: errorText(err), error: true };
        home();
      });
  }

  if (!client || !ORIGIN) {
    render([el('p', { class: 'error', text: t.error })]);
    return;
  }

  client
    .get(['ticket.id', 'ticket.subject', 'currentUser.locale', 'currentAccount.subdomain'])
    .then(function (data) {
      var locale = String(data['currentUser.locale'] || 'en').toLowerCase().slice(0, 2);
      t = ALL[locale] || ALL.en || {};
      ticket.id = String(data['ticket.id'] || '');
      ticket.subject = String(data['ticket.subject'] || '');
      ticket.subdomain = String(data['currentAccount.subdomain'] || '');
      ticket.url = ticket.subdomain && ticket.id ? 'https://' + ticket.subdomain + '.zendesk.com/agent/tickets/' + ticket.id : '';
      if (!/^\d+$/.test(ticket.id)) {
        render([el('p', { class: 'muted', text: t.noTicket })]);
        return;
      }
      load();
    })
    .catch(function () {
      render([el('p', { class: 'error', role: 'alert', text: t.error })]);
    });
})();
