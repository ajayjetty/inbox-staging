/**
 * Numbers about the server itself, in the plain-text form monitoring tools read. No customer data and no per-account
 * numbers: counts of requests by route pattern, how long they took, and whether the database answers.
 */
const requests = new Map<string, number>();
const buckets = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
const seconds = { counts: buckets.map(() => 0), sum: 0, count: 0 };
const started = Date.now();

export function countRequest(method: string, route: string, status: number, ms: number): void {
  const key = `method="${method}",route="${route}",status="${Math.floor(status / 100)}xx"`;
  requests.set(key, (requests.get(key) ?? 0) + 1);
  const s = ms / 1000;
  seconds.sum += s; seconds.count++;
  buckets.forEach((b, i) => { if (s <= b) seconds.counts[i]++; });
  if (requests.size > 5000) requests.clear();
}
export function resetMetricsForTests(): void { requests.clear(); seconds.counts.fill(0); seconds.sum = 0; seconds.count = 0; }

export function metricsText(extra: Record<string, number>): string {
  const out: string[] = [
    "# HELP inbox_uptime_seconds How long this process has been running.", "# TYPE inbox_uptime_seconds gauge", `inbox_uptime_seconds ${Math.round((Date.now() - started) / 1000)}`,
    "# HELP inbox_http_requests_total Requests answered, by method, route pattern and status class.", "# TYPE inbox_http_requests_total counter",
    ...[...requests.entries()].sort().map(([k, v]) => `inbox_http_requests_total{${k}} ${v}`),
    "# HELP inbox_http_request_seconds How long requests took.", "# TYPE inbox_http_request_seconds histogram",
    ...buckets.map((b, i) => `inbox_http_request_seconds_bucket{le="${b}"} ${seconds.counts[i]}`), `inbox_http_request_seconds_bucket{le="+Inf"} ${seconds.count}`,
    `inbox_http_request_seconds_sum ${seconds.sum.toFixed(3)}`, `inbox_http_request_seconds_count ${seconds.count}`,
  ];
  for (const [name, value] of Object.entries(extra)) out.push(`# TYPE ${name} gauge`, `${name} ${value}`);
  return out.join("\n") + "\n";
}
