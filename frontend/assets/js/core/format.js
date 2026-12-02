// format.js: dates, durations and numbers for display (Indian English formats).
const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function date(v) { return v ? dateFmt.format(new Date(v)) : '—'; }
export function dateTime(v) { return v ? dateTimeFmt.format(new Date(v)) : '—'; }

export function ago(v) {
  if (!v) return 'never';
  const s = Math.round((Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return date(v);
}

export function duration(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} min ${s} s` : `${s} s`;
}

export function clock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60), s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function pct(v) { return v === null || v === undefined ? '—' : `${Math.round(v * 10) / 10}%`; }

export function grade(p) {
  if (p === null || p === undefined) return { tone: '', label: 'Not attempted' };
  if (p >= 80) return { tone: 'ok', label: 'Excellent' };
  if (p >= 60) return { tone: 'brand', label: 'Good' };
  if (p >= 40) return { tone: 'warn', label: 'Fair' };
  return { tone: 'bad', label: 'Needs work' };
}
