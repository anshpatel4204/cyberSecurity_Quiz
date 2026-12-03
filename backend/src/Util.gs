/**
 * Util.gs: small shared helpers.
 */
var Util = (function () {
  function iso(v) {
    if (!v) return null;
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  function round1(n) { return Math.round(n * 10) / 10; }
  function pct(score, total) { return total ? round1(score / total * 100) : 0; }
  function num(v) { var n = Number(v); return isNaN(n) ? 0 : n; }

  // Unit scores are stored in one readable cell, e.g. "U1 8/10; U2 10/10".
  function formatUnitScores(list) {
    return list.map(function (u) { return 'U' + u.unit + ' ' + u.correct + '/' + u.total; }).join('; ');
  }
  function parseUnitScores(text) {
    return String(text || '').split(';').map(function (part) {
      var m = /^\s*U(\d+)\s+(\d+)\/(\d+)\s*$/.exec(part);
      return m ? { unit: Number(m[1]), correct: Number(m[2]), total: Number(m[3]) } : null;
    }).filter(Boolean);
  }

  // Announcement emails are on unless the student turned them off ("off"). Older rows are blank = on.
  function wantsEmails(u) { return String((u && u.EmailUpdates) || '').toLowerCase() !== 'off'; }

  return { iso: iso, round1: round1, pct: pct, num: num, formatUnitScores: formatUnitScores, parseUnitScores: parseUnitScores,
    wantsEmails: wantsEmails };
})();
