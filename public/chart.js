// Charts for the Reports tab. A chart is a short list of named values drawn as horizontal bars, with its numbers
// printed so nothing depends on colour, and a line saying what kind of claim it makes. A chart with no such label
// is not drawn at all.
const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const nice = (n) => (Number.isInteger(n) ? String(n) : (Math.round(n * 10) / 10).toString());

export function renderChart(chart, labels) {
  if (!chart || !chart.label || !labels || !labels[chart.label]) throw new Error(`The chart "${chart && (chart.title || chart.id)}" has no label saying what kind of claim it makes, so it is not shown.`);
  const rows = Array.isArray(chart.rows) ? chart.rows : [];
  const max = Math.max(1, ...rows.map((r) => Number(r.value) || 0));
  const bars = rows.length ? rows.map((r) => {
    const tip = `${r.name}: ${nice(r.value)}${chart.unit ? ` ${chart.unit}` : ""}${r.detail ? `. ${r.detail}` : ""}`;
    return `<div class="bar-row" title="${esc(tip)}"><span class="bar-name">${esc(r.name)}</span><span class="bar-track"><span class="bar" style="width:${Math.max(0.5, (Number(r.value) / max) * 100).toFixed(1)}%"></span></span><span class="bar-value">${esc(nice(r.value))}</span></div>`;
  }).join("") : `<p class="muted">Nothing to show for this period.</p>`;
  return `<figure class="chart"><figcaption><strong>${esc(chart.title)}</strong>${chart.unit ? ` <span class="muted">(${esc(chart.unit)})</span>` : ""}<span class="claim claim-${esc(chart.label)}">${esc(labels[chart.label])}</span></figcaption>${bars}${chart.note ? `<p class="muted small">${esc(chart.note)}</p>` : ""}</figure>`;
}
