/*
 * Flipnizzy bug reports, shared by both apps (desktop loads this file; Android mirrors it in
 * Report.kt, checked by ReportParityTest against shared/tests/report-golden.json).
 *
 * A report becomes a pre-filled GitHub issue (.github/ISSUE_TEMPLATE/bug.yml). GitHub can fill an issue
 * form's text fields from the link but not its dropdowns, so the type goes in the title. Links over
 * ~8 KB are refused, so the oldest log lines are dropped until it fits. Screenshots can't go in a link:
 * the apps hand them over separately (clipboard on desktop, the share sheet on Android).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlipReport = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const NEW_ISSUE = 'https://github.com/icyreimu/flipnizzy/issues/new';
  const MAX_URL = 7600;
  const MAX_LOG_LINES = 80;

  const TYPES = [
    { id: 'bug', label: 'Something broke' },
    { id: 'price', label: 'Wrong price or game' },
    { id: 'idea', label: 'Idea' },
    { id: 'other', label: 'Other' },
  ];
  const typeLabel = (id) => (TYPES.find((t) => t.id === id) || TYPES[0]).label;

  /** "[Android] Wrong price or game: Mario Kart shows the wrong CeX price" (one line, ≤ 100 chars). */
  function title(r) {
    const first = String(r.what || '').trim().split(/\r?\n/)[0].replace(/\s+/g, ' ');
    const head = `[${r.app}] ${typeLabel(r.type)}`;
    const room = 100 - head.length - 2;
    return first ? `${head}: ${first.length > room ? `${first.slice(0, room - 1).trimEnd()}…` : first}` : head;
  }

  function whatField(r) {
    const parts = [String(r.what || '').trim()];
    if (String(r.steps || '').trim()) parts.push(`Steps:\n${String(r.steps).trim()}`);
    if (r.screenshot) parts.push('(Screenshot to follow.)');
    return parts.filter(Boolean).join('\n\n');
  }

  function detailsField(r, logLines) {
    const lines = [`Flipnizzy ${r.version} · ${r.app}`];
    if (r.device) lines.push(r.device);
    if (r.games && r.games.length) lines.push('', 'Games in this scan:', ...r.games.map((g) => `- ${g}`));
    if (logLines.length) lines.push('', 'Activity log:', ...logLines);
    return lines.join('\n');
  }

  function link(r, logLines) {
    const q = new URLSearchParams({
      template: 'bug.yml',
      title: title(r),
      version: r.version,
      what: whatField(r),
      details: detailsField(r, logLines),
    });
    return `${NEW_ISSUE}?${q.toString()}`;
  }

  /**
   * The GitHub link for a report. Returns { url, logLines }: how many log lines fitted.
   * r: { type, app, version, device, what, steps, games: [string], log: [string], screenshot: bool }
   */
  function issueUrl(r) {
    let log = (r.log || []).slice(-MAX_LOG_LINES);
    let url = link(r, log);
    while (url.length > MAX_URL && log.length) {
      log = log.slice(Math.max(1, Math.ceil(log.length / 4)));
      url = link(r, log);
    }
    if (url.length > MAX_URL) {
      // Only a very long description gets here: shorten it rather than fail.
      const cut = Object.assign({}, r, { what: `${String(r.what).slice(0, 2500)}…`, steps: String(r.steps || '').slice(0, 1000), games: (r.games || []).slice(0, 20) });
      url = link(cut, []);
    }
    return { url, logLines: log.length };
  }

  /** The whole report as text, for copying or sharing (nothing trimmed except the log's length). */
  function text(r) {
    return `${title(r)}\n\n${whatField(r)}\n\n${detailsField(r, (r.log || []).slice(-MAX_LOG_LINES))}\n`;
  }

  return { TYPES, MAX_URL, title, issueUrl, text };
});
