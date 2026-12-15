/* global document, location, URLSearchParams, FLOWS */
// Renders the screen catalogue in screens.js into phone-sized wireframes.
// Each element is a tuple: [type, ...args]. See README.md for the list of types.

(function () {
  'use strict';

  const TABS = ['Home', 'Appointments', 'Records', 'Pharmacy', 'Profile'];

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function badge(spec) {
    if (!spec) return '';
    const [text, kind] = Array.isArray(spec) ? spec : [spec, ''];
    return `<span class="badge ${esc(kind)}">${esc(text)}</span>`;
  }

  function renderAll(elements) {
    return (elements || []).map(renderEl).join('');
  }

  function renderEl(el) {
    const [type, a, b, c] = el;
    switch (type) {
      case 'title':
        return `<p class="w-title">${esc(a)}</p>`;
      case 'text':
        return `<p class="w-text">${esc(a)}</p>`;
      case 'muted':
        return `<p class="w-muted">${esc(a)}</p>`;
      case 'label':
        return `<div class="w-label">${esc(a)}</div>`;
      case 'input':
        return `<label class="w-field"><span>${esc(a)}</span><div>${esc(b)}</div></label>`;
      case 'select':
        return `<label class="w-field select"><span>${esc(a)}</span><div>${esc(b)}</div></label>`;
      case 'search':
        return `<div class="w-search">${esc(a)}</div>`;
      case 'btn':
        return `<div class="w-btn ${esc(b || '')}">${esc(a)}</div>`;
      case 'btns':
        return `<div class="w-btns">${a
          .map(([t, v]) => `<div class="w-btn ${esc(v || '')}">${esc(t)}</div>`)
          .join('')}</div>`;
      case 'link':
        return `<div class="w-link">${esc(a)}</div>`;
      case 'emergency':
        return `<div class="w-emergency">${esc(a || 'Emergency: call ambulance')}</div>`;
      case 'card': {
        const lines = (a.s || []).map((s) => `<span class="cs">${esc(s)}</span>`).join('');
        const right = a.r ? `<span>${esc(a.r)}</span>` : badge(a.b);
        const act = a.act ? `<span class="ca">${esc(a.act)} ›</span>` : '';
        return `<div class="w-card"><div class="ct"><span>${esc(a.t)}</span>${right}</div>${lines}${act}</div>`;
      }
      case 'rows':
        return `<div class="w-rows">${a
          .map(
            ([t, s, r, bd]) =>
              `<div class="w-row"><span class="av"></span><span class="rt"><b>${esc(t)}</b>${
                s ? `<small>${esc(s)}</small>` : ''
              }</span>${bd ? badge(bd) : ''}${r ? `<span class="rr">${esc(r)}</span>` : ''}</div>`,
          )
          .join('')}</div>`;
      case 'plainrows':
        return `<div class="w-rows">${a
          .map(
            ([t, s, r]) =>
              `<div class="w-row"><span class="rt"><b>${esc(t)}</b>${
                s ? `<small>${esc(s)}</small>` : ''
              }</span><span class="rr">${esc(r || '›')}</span></div>`,
          )
          .join('')}</div>`;
      case 'chips':
        return `<div class="w-chips">${a
          .map((t, i) => `<span class="${i === b ? 'on' : ''}">${esc(t)}</span>`)
          .join('')}</div>`;
      case 'seg':
        return `<div class="w-seg">${a
          .map((t, i) => `<span class="${i === b ? 'on' : ''}">${esc(t)}</span>`)
          .join('')}</div>`;
      case 'img':
        return `<div class="w-img" style="height:${Number(b) || 80}px"><span>${esc(a)}</span></div>`;
      case 'otp':
        return `<div class="w-otp">${'<span></span>'.repeat(a || 6)}</div>`;
      case 'check':
        return `<div class="w-check ${b ? 'on' : ''}">${esc(a)}</div>`;
      case 'toggle':
        return `<div class="w-toggle ${b ? 'on' : ''} ${c === 'locked' ? 'locked' : ''}"><span>${esc(
          a,
        )}${c && c !== 'locked' ? `<small>${esc(c)}</small>` : ''}${
          c === 'locked' ? '<small>Always on</small>' : ''
        }</span><i></i></div>`;
      case 'notice':
        return `<div class="w-notice ${esc(a)}">${esc(b)}</div>`;
      case 'kv':
        return `<dl class="w-kv">${a
          .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`)
          .join('')}</dl>`;
      case 'steps':
        return `<ol class="w-steps">${a
          .map((t, i) => `<li class="${i < b ? 'done' : i === b ? 'now' : ''}">${esc(t)}</li>`)
          .join('')}</ol>`;
      case 'grid':
        return `<div class="w-grid">${a.map((t) => `<span>${esc(t)}</span>`).join('')}</div>`;
      case 'slots':
        return `<div class="w-slots">${a
          .map(
            (t, i) =>
              `<span class="${i === b ? 'on' : ''} ${(c || []).includes(i) ? 'off' : ''}">${esc(t)}</span>`,
          )
          .join('')}</div>`;
      case 'video':
        return `<div class="w-video">${esc(a)}${b ? `<span class="pip">${esc(b)}</span>` : ''}</div>`;
      case 'callbar':
        return `<div class="w-callbar">${a
          .map((t) => `<span class="${t === 'End' ? 'end' : ''}">${esc(t)}</span>`)
          .join('')}</div>`;
      case 'icon':
        return `<div class="w-icon ${esc(b || '')}"><b>${esc(a)}</b></div>`;
      case 'table':
        return `<table class="w-table"><thead><tr>${a
          .map((h) => `<th>${esc(h)}</th>`)
          .join('')}</tr></thead><tbody>${b
          .map(
            (row) =>
              `<tr class="${row[row.length - 1] === '!' ? 'flag' : ''}">${row
                .filter((cell) => cell !== '!')
                .map((cell) => `<td>${esc(cell)}</td>`)
                .join('')}</tr>`,
          )
          .join('')}</tbody></table>`;
      case 'bars':
        return `<div class="w-bars">${a
          .map(
            (h) => `<span class="${h === 0 ? 'miss' : ''}" style="height:${h ? h : 30}%"></span>`,
          )
          .join('')}</div>`;
      case 'timer':
        return `<div class="w-timer">${esc(a)}</div>`;
      case 'hr':
        return '<hr class="w-hr">';
      case 'spacer':
        return '<div class="w-spacer"></div>';
      case 'notif':
        return `<div class="w-notif"><small>${esc(a)}</small><b>${esc(b)}</b>${
          c
            ? `<div class="w-btns">${c
                .map((t) => `<div class="w-btn ghost">${esc(t)}</div>`)
                .join('')}</div>`
            : ''
        }</div>`;
      case 'clock':
        return `<p class="w-clock">${esc(a)}</p>`;
      default:
        return `<div class="w-notice danger">Unknown element: ${esc(type)}</div>`;
    }
  }

  function renderOverlay(o) {
    if (!o) return '';
    const kind = o.kind === 'dialog' ? 'dialog' : 'sheet';
    return `<div class="overlay ${kind === 'dialog' ? 'center' : ''}"><div class="${kind}"><h3>${esc(
      o.title,
    )}</h3>${renderAll(o.el)}</div></div>`;
  }

  function renderScreen(s) {
    const lock = s.lock ? 'lock' : '';
    let bar = '';
    if (s.bar) {
      const left = s.bar.back ? '<span class="back" aria-hidden="true">‹</span>' : '';
      const profile = s.bar.profile
        ? `<span class="profile-chip">${esc(s.bar.profile)} ▾</span>`
        : '';
      const right = s.bar.r ? `<span class="r">${esc(s.bar.r)}</span>` : '';
      bar = `<div class="appbar">${left}<span class="t">${esc(s.bar.t)}</span>${profile}${right}</div>`;
    }
    const banners = [
      s.offline
        ? '<div class="banner offline">You are offline. Showing what was already loaded.</div>'
        : '',
      s.pb ? `<div class="banner">Viewing ${esc(s.pb)}</div>` : '',
    ].join('');
    const tabs =
      s.tab === undefined || s.tab === null
        ? ''
        : `<nav class="tabbar">${TABS.map(
            (t, i) => `<span class="${i === s.tab ? 'on' : ''}">${t}</span>`,
          ).join('')}</nav>`;
    return `<figure class="screen" id="${esc(s.id)}">
  <div class="phone ${lock}" role="img" aria-label="${esc(s.name)} wireframe">
    <div class="status"><span>9:41</span><span>●●● ▮</span></div>
    ${bar}${banners}
    <div class="content">${renderAll(s.el)}</div>
    ${tabs}
    ${renderOverlay(s.overlay)}
  </div>
  <figcaption><span class="sid">${esc(s.id)} · ${esc(s.name)}</span>
    <span class="spec">${esc(s.spec)}</span>
    ${s.note ? `<span class="note">${esc(s.note)}</span>` : ''}
  </figcaption>
</figure>`;
  }

  function render() {
    const toc = document.getElementById('toc');
    const main = document.getElementById('flows');
    let count = 0;
    toc.innerHTML = FLOWS.map(
      (f) => `<a href="#${esc(f.id)}">${esc(f.code)}. ${esc(f.title)} (${f.screens.length})</a>`,
    ).join('');
    const only = new URLSearchParams(location.search).get('flow');
    const shown = only ? FLOWS.filter((f) => f.code === only.toUpperCase()) : FLOWS;
    main.innerHTML = shown
      .map((f) => {
        count += f.screens.length;
        return `<section class="flow" id="${esc(f.id)}" aria-labelledby="${esc(f.id)}-h">
  <h2 id="${esc(f.id)}-h">${esc(f.code)}. ${esc(f.title)}</h2>
  <p>${esc(f.intro)}</p>
  <div class="screens">${f.screens.map(renderScreen).join('')}</div>
</section>`;
      })
      .join('');
    document.getElementById('count').textContent = String(count);
  }

  render();
})();
