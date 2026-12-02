// widgets.js: stat tiles, progress bars, score ring, column chart and a sortable table.
import { h, mount } from '../core/dom.js';
import { pct, grade } from '../core/format.js';

export function stat(label, value, sub) {
  return h('div', { class: 'card stat' }, h('div', { class: 'label', text: label }), h('div', { class: 'value', text: value }),
    sub ? h('div', { class: 'sub', text: sub }) : null);
}

export function bar(percent, tone) {
  const fill = h('i');
  fill.style.width = `${Math.max(0, Math.min(100, percent || 0))}%`;
  return h('div', { class: `bar ${tone || grade(percent).tone}`, role: 'progressbar', 'aria-valuenow': Math.round(percent || 0), 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill);
}

export function barRow(label, right, percent, tone) {
  return h('div', { class: 'bar-row' }, h('div', { class: 'top' }, h('span', { text: label }), h('b', { text: right })), bar(percent, tone));
}

export function ring(percent, big, small) {
  const el = h('div', { class: 'ring' }, h('div', null, h('span', null, h('b', { text: big }), h('span', { class: 'muted small', text: small }))));
  el.style.setProperty('--p', Math.round(percent));
  const tone = grade(percent).tone;
  el.style.setProperty('--c', tone === 'ok' ? 'var(--ok)' : tone === 'bad' ? 'var(--bad)' : tone === 'warn' ? 'var(--warn)' : 'var(--brand)');
  return el;
}

export function columns(items) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return h('div', { class: 'cols' }, items.map((i) => {
    const col = h('i');
    col.style.height = `${(i.value / max) * 82}%`;
    return h('div', { class: 'col', title: `${i.label}: ${i.value}` }, h('b', { text: i.value || '' }), col, h('span', { text: i.label }));
  }));
}

export function percentBadge(p) {
  const g = grade(p);
  return h('span', { class: `badge ${g.tone}`, text: pct(p) });
}

/**
 * Sortable table.
 * columns: [{ key, label, num?, render?(row) -> Node|string, sort?(row) -> value }]
 */
export function dataTable({ columns, rows, empty = 'Nothing here yet.', onRowClick, initialSort }) {
  let sortKey = initialSort?.key || null, dir = initialSort?.dir || 'desc';
  const tbody = h('tbody');
  const head = h('tr');
  const wrap = h('div', { class: 'table-wrap' }, h('table', { class: 'table' }, h('thead', null, head), tbody));

  function draw() {
    mount(head, columns.map((c) => h('th', {
      class: `${c.num ? 'num' : ''} ${c.sortable === false ? '' : 'sortable'}`,
      'aria-sort': sortKey === c.key ? (dir === 'asc' ? 'ascending' : 'descending') : null,
      onClick: c.sortable === false ? null : () => { dir = sortKey === c.key && dir === 'desc' ? 'asc' : 'desc'; sortKey = c.key; draw(); }
    }, c.label + (sortKey === c.key ? (dir === 'asc' ? ' ▲' : ' ▼') : ''))));
    let list = rows.slice();
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      const get = col.sort || ((r) => r[sortKey]);
      list.sort((a, b) => {
        const x = get(a), y = get(b);
        const cmp = x === y ? 0 : x === null || x === undefined ? -1 : y === null || y === undefined ? 1 : x > y ? 1 : -1;
        return dir === 'asc' ? cmp : -cmp;
      });
    }
    mount(tbody, list.length ? list.map((r) => h('tr', { class: onRowClick ? 'clickable' : '', onClick: onRowClick ? () => onRowClick(r) : null },
      columns.map((c) => {
        const v = c.render ? c.render(r) : r[c.key];
        return h('td', { class: c.num ? 'num' : '' }, v === null || v === undefined || v === '' ? '—' : v);
      }))) : h('tr', null, h('td', { class: 'empty', colspan: columns.length, text: empty })));
  }
  draw();
  wrap.update = (newRows) => { rows = newRows; draw(); };
  return wrap;
}
