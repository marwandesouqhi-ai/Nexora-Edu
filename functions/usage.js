'use strict';
/**
 * Platform usage + cost report for the owner console.
 * Reads Firestore metrics from Cloud Monitoring (server-side, service-account credentials) and, when a
 * BigQuery billing export is configured, the real invoice-to-date. Everything else is a clearly labelled estimate.
 *
 * HTTP is injected (`request(url, {method, data})` -> parsed JSON) so the logic is unit-testable offline.
 */

const FREE = { readsPerDay: 50_000, writesPerDay: 20_000, deletesPerDay: 20_000, storageGiB: 1 };
// Public Standard-edition list prices (USD). Regional prices differ: the console lets the owner override them.
const DEFAULT_RATES = { readsPer100k: 0.03, writesPer100k: 0.09, deletesPer100k: 0.01, storagePerGiBMonth: 0.18 };
const GIB = 1024 ** 3;
const MON = 'https://monitoring.googleapis.com/v3';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function sanitizeRates(input) {
  const out = { ...DEFAULT_RATES };
  if (input && typeof input === 'object') {
    for (const k of Object.keys(DEFAULT_RATES)) {
      const v = Number(input[k]);
      if (Number.isFinite(v) && v >= 0 && v <= 100) out[k] = v;
    }
  }
  return out;
}

function googleRequest() {
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  return async (url, opts = {}) => {
    const client = await auth.getClient();
    const res = await client.request({ url, method: opts.method || 'GET', data: opts.data });
    return res.data;
  };
}

/** Lists every firestore.googleapis.com metric type so we never depend on a guessed metric name. */
async function discoverMetrics(request, project) {
  const types = [];
  let pageToken = '';
  do {
    const filter = encodeURIComponent('metric.type = starts_with("firestore.googleapis.com/")');
    const url = `${MON}/projects/${project}/metricDescriptors?filter=${filter}&pageSize=200${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const body = await request(url);
    for (const d of body.metricDescriptors ?? []) types.push(d.type);
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return types;
}

function pickMetrics(types) {
  const first = (re) => types.find((t) => re.test(t)) ?? null;
  return {
    reads: first(/^firestore\.googleapis\.com\/document\/read(_ops)?_count$/),
    writes: first(/^firestore\.googleapis\.com\/document\/write(_ops)?_count$/),
    deletes: first(/^firestore\.googleapis\.com\/document\/delete(_ops)?_count$/),
    storage: first(/^firestore\.googleapis\.com\/(.*\/)?(storage|stored|total_bytes|data_size|database_size)[^/]*$/) ??
      types.find((t) => /storage|total_bytes|data_size/.test(t) && !/_sizes$|_latencies$/.test(t)) ?? null,
  };
}

/** Collapses a time series list to [{end, value}], preferring the series for our database, else summing all. */
function mergeSeries(timeSeries, databaseId) {
  const list = timeSeries ?? [];
  const own = list.filter((s) => s.resource?.labels?.database_id === databaseId);
  const use = own.length ? own : list;
  const byEnd = new Map();
  for (const s of use) {
    for (const p of s.points ?? []) {
      const end = p.interval?.endTime;
      const raw = p.value?.int64Value ?? p.value?.doubleValue ?? 0;
      byEnd.set(end, (byEnd.get(end) ?? 0) + Number(raw));
    }
  }
  return [...byEnd.entries()]
    .map(([end, value]) => ({ end: new Date(end), value }))
    .sort((a, b) => a.end - b.end);
}

async function fetchSeries(request, project, databaseId, type, start, end, period, aligner) {
  const base =
    `${MON}/projects/${project}/timeSeries?filter=${encodeURIComponent(`metric.type="${type}"`)}` +
    `&interval.startTime=${start.toISOString()}&interval.endTime=${end.toISOString()}` +
    `&aggregation.alignmentPeriod=${period}s&aggregation.perSeriesAligner=${aligner}` +
    `&aggregation.crossSeriesReducer=REDUCE_SUM`;
  let body;
  try {
    body = await request(`${base}&aggregation.groupByFields=resource.label.database_id`);
  } catch {
    body = await request(base);
  }
  return mergeSeries(body.timeSeries, databaseId);
}

const dayKey = (d) => d.toISOString().slice(0, 10);

/** Hourly buckets END at `end`; a bucket belongs to the UTC day in which it started. */
function bucketByDay(points, periodMs) {
  const out = new Map();
  for (const p of points) {
    const k = dayKey(new Date(p.end.getTime() - periodMs));
    out.set(k, (out.get(k) ?? 0) + p.value);
  }
  return out;
}

function estimateCost({ days, storageBytes, now, rates }) {
  const dim = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsed = Math.max(1, now.getUTCDate());
  let reads = 0, writes = 0, deletes = 0;
  for (const d of days) {
    reads += Math.max(0, d.reads - FREE.readsPerDay);
    writes += Math.max(0, d.writes - FREE.writesPerDay);
    deletes += Math.max(0, d.deletes - FREE.deletesPerDay);
  }
  const ops = {
    reads: (reads / 1e5) * rates.readsPer100k,
    writes: (writes / 1e5) * rates.writesPer100k,
    deletes: (deletes / 1e5) * rates.deletesPer100k,
  };
  const storageGiB = (storageBytes ?? 0) / GIB;
  const storageMonthly = Math.max(0, storageGiB - FREE.storageGiB) * rates.storagePerGiBMonth;
  const storageMtd = storageMonthly * (elapsed / dim);
  const mtd = ops.reads + ops.writes + ops.deletes + storageMtd;
  const projected = ((ops.reads + ops.writes + ops.deletes) / elapsed) * dim + storageMonthly;
  const r = (n) => Math.round(n * 10000) / 10000;
  return {
    currency: 'USD',
    monthToDate: { reads: r(ops.reads), writes: r(ops.writes), deletes: r(ops.deletes), storage: r(storageMtd), total: r(mtd) },
    projectedMonth: r(projected),
    billableOps: { reads, writes, deletes },
  };
}

/** Optional: real cost from the Cloud Billing -> BigQuery export. Needs BILLING_EXPORT_TABLE=project.dataset.table */
async function fetchBilling(request, project, table, now) {
  if (!table) return { available: false, reason: 'NOT_CONFIGURED' };
  if (!/^[A-Za-z0-9_.-]+$/.test(table)) return { available: false, reason: 'BAD_TABLE_NAME' };
  const month = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const query =
    `SELECT service.description AS service, ` +
    `SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS net, ANY_VALUE(currency) AS currency ` +
    `FROM \`${table}\` WHERE invoice.month = @month AND project.id = @project GROUP BY service ORDER BY net DESC`;
  const body = await request(`https://bigquery.googleapis.com/bigquery/v2/projects/${project}/queries`, {
    method: 'POST',
    data: {
      query,
      useLegacySql: false,
      parameterMode: 'NAMED',
      queryParameters: [
        { name: 'month', parameterType: { type: 'STRING' }, parameterValue: { value: month } },
        { name: 'project', parameterType: { type: 'STRING' }, parameterValue: { value: project } },
      ],
    },
  });
  const rows = (body.rows ?? []).map((r) => ({
    service: r.f[0].v,
    net: Number(r.f[1].v) || 0,
    currency: r.f[2].v,
  }));
  return {
    available: true,
    month,
    currency: rows[0]?.currency ?? 'USD',
    total: Math.round(rows.reduce((s, r) => s + r.net, 0) * 100) / 100,
    byService: rows.slice(0, 8),
  };
}

async function collectUsage({ request, project, databaseId, rates, billingTable, now = new Date() }) {
  const errors = [];
  const types = await discoverMetrics(request, project);
  const metrics = pickMetrics(types);
  const R = sanitizeRates(rates);

  const HOUR = 3600;
  const end = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000); // align buckets to the hour
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Math.min(monthStart.getTime(), end.getTime() - 14 * 86_400_000));

  const perDay = {};
  const last24 = {};
  for (const key of ['reads', 'writes', 'deletes']) {
    perDay[key] = new Map();
    last24[key] = 0;
    if (!metrics[key]) { errors.push(`metric_missing:${key}`); continue; }
    try {
      const pts = await fetchSeries(request, project, databaseId, metrics[key], start, end, HOUR, 'ALIGN_SUM');
      perDay[key] = bucketByDay(pts, HOUR * 1000);
      const since = end.getTime() - 86_400_000;
      last24[key] = pts.filter((p) => p.end.getTime() > since).reduce((s, p) => s + p.value, 0);
    } catch (e) {
      errors.push(`${key}:${String(e.message || e).slice(0, 160)}`);
    }
  }

  let storageBytes = null;
  if (metrics.storage) {
    try {
      const pts = await fetchSeries(request, project, databaseId, metrics.storage, new Date(end.getTime() - 6 * 3_600_000), end, HOUR, 'ALIGN_MEAN');
      storageBytes = pts.length ? pts[pts.length - 1].value : null;
    } catch (e) {
      errors.push(`storage:${String(e.message || e).slice(0, 160)}`);
    }
  } else {
    errors.push('metric_missing:storage');
  }

  const allDays = new Set([...perDay.reads.keys(), ...perDay.writes.keys(), ...perDay.deletes.keys()]);
  const daily = [...allDays].sort().map((day) => ({
    day,
    reads: perDay.reads.get(day) ?? 0,
    writes: perDay.writes.get(day) ?? 0,
    deletes: perDay.deletes.get(day) ?? 0,
  }));
  const monthPrefix = dayKey(monthStart).slice(0, 7);
  const monthDays = daily.filter((d) => d.day.startsWith(monthPrefix));
  const sum = (arr, k) => arr.reduce((s, d) => s + d[k], 0);
  const today = daily.find((d) => d.day === dayKey(now)) ?? { day: dayKey(now), reads: 0, writes: 0, deletes: 0 };

  let billing;
  try {
    billing = await fetchBilling(request, project, billingTable, now);
  } catch (e) {
    billing = { available: false, reason: 'ERROR', message: String(e.message || e).slice(0, 200) };
  }

  return {
    generatedAt: now.toISOString(),
    project,
    databaseId,
    metrics,
    discovered: types,
    today: { reads: today.reads, writes: today.writes, deletes: today.deletes },
    last24h: last24,
    month: { reads: sum(monthDays, 'reads'), writes: sum(monthDays, 'writes'), deletes: sum(monthDays, 'deletes') },
    daily: daily.slice(-14),
    storageBytes,
    free: FREE,
    rates: R,
    estimate: estimateCost({ days: monthDays, storageBytes, now, rates: R }),
    billing,
    errors,
  };
}

module.exports = {
  FREE, DEFAULT_RATES, sanitizeRates, googleRequest, discoverMetrics, pickMetrics, mergeSeries,
  bucketByDay, estimateCost, fetchBilling, collectUsage, num,
};
