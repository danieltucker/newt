import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet, apiErrorText } from '../services/api';
import { useLiveRefresh } from '../hooks/useLiveRefresh';
import adminStyles from '../pages/AdminPage.module.css';
import styles from './AdminAnalyticsPanel.module.css';

// Admin → Overview → Analytics. First-party numbers for the operator: visits,
// where readers are sent, what the front page turns into accounts. See
// server/src/lib/analytics.ts for what is and isn't recorded; nothing here can
// name a visitor or an account, because the report never contains one.
//
// Built to the dataviz rules: one range control above everything it scopes,
// stat tiles for the totals, one axis per chart (views and follows are separate
// charts rather than two scales on one), ranked single-hue bars for the lists,
// a legend wherever there are two or more series, a hover readout that
// keyboard arrows can drive too, and a data table under each time chart so no
// value is only reachable by hovering. The series colors are validated for
// both themes (see the stylesheet).

interface SeriesPoint {
  date: string;
  views: number;
  visitors: number;
  activeUsers: number;
  signedIn: number;
  signedOut: number;
  clicks: number;
  follows: number;
  unfollows: number;
  favorites: number;
}
interface Ranked { key: string; events: number; visitors: number }
interface Report {
  enabled: boolean;
  days: number;
  from: string;
  to: string;
  rawRetentionDays: number;
  series: SeriesPoint[];
  topPages: Ranked[];
  referrers: Ranked[];
  outbound: Ranked[];
  ctr: { surface: string; layout: string; clicks: number; shown: number }[];
  followSources: Ranked[];
  funnel: { step: string; visitors: number }[];
  totals: { views: number; visitorDays: number; clicks: number; follows: number };
}

const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
  { days: 365, label: '1 year' },
];

/**
 * The range named by the address bar, when it names one of the offered ranges.
 * The range lives in the URL like the tab itself does: a 90-day view is
 * something to link to or bookmark, and the router matches on the pathname
 * alone, so a query param here disturbs nothing. 30 — the default — is written
 * as no param, so the clean address stays clean.
 */
function initialDays(): number {
  const n = Number(new URLSearchParams(window.location.search).get('days'));
  return RANGES.some(r => r.days === n) ? n : 30;
}

const SURFACE_LABELS: Record<string, string> = {
  feed: 'Feed', front: 'Front page', favorites: 'Favorites band', explore: 'Explore',
  sidebar: 'Follow a site', onboarding: 'Signup picker', opml: 'OPML import',
  manager: 'Feed manager', site: 'Site page', search: 'Search', '': 'Not recorded',
};
const LAYOUT_LABELS: Record<string, string> = { list: 'List', cards: 'Cards', magazine: 'Magazine', '': '-' };
const FUNNEL_LABELS: Record<string, string> = {
  about_open: 'Opened “What is Newt?”',
  signup_start: 'Saw the signup form',
  signup_complete: 'Created an account',
  onboarding_complete: 'Finished picking sites',
};

const fmt = (n: number) => n.toLocaleString('en');
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(n / d < 0.1 ? 1 : 0)}%` : '-');

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export default function AdminAnalyticsPanel() {
  const [days, setDays] = useState(initialDays);
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The range in the address bar, so a view can be linked or bookmarked.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (days === 30) url.searchParams.delete('days');
    else url.searchParams.set('days', String(days));
    window.history.replaceState(null, '', url);
  }, [days]);

  // One fetch, two callers: the effect below, which manages the loading state
  // and cancellation when the range changes, and the live pulse, which must
  // disturb neither — today's numbers move through the day, and a panel left
  // open should move with them. Values only: the charts re-render in place.
  const request = useCallback((signal: { cancelled: boolean }) => {
    apiGet<Report>(`/api/v1/admin/analytics?days=${days}`)
      .then(r => { if (!signal.cancelled) { setReport(r); setError(''); } })
      .catch(e => { if (!signal.cancelled) setError(apiErrorText(e, 'Could not load analytics')); })
      .finally(() => { if (!signal.cancelled) setLoading(false); });
  }, [days]);

  useEffect(() => {
    const signal = { cancelled: false };
    setLoading(true);
    request(signal);
    return () => { signal.cancelled = true; };
  }, [request]);

  useLiveRefresh(() => { request({ cancelled: false }); });

  return (
    <div className={`${adminStyles.body} ${styles.panel}`}>
      <div className={styles.filters}>
        <div className={styles.range} role="group" aria-label="Date range">
          {RANGES.map(r => (
            <button
              key={r.days}
              type="button"
              className={`${styles.rangeBtn} ${days === r.days ? styles.rangeOn : ''}`}
              aria-pressed={days === r.days}
              onClick={() => setDays(r.days)}
            >
              {r.label}
            </button>
          ))}
        </div>
        <span className={styles.note}>
          UTC days, today included. Visitors are counted per day and can’t be added up across days.
        </span>
      </div>

      {error && !report && <div className={adminStyles.emptyResult}>{error}</div>}
      {!report && !error && <div className={adminStyles.emptyResult}>Loading…</div>}

      {report && (
        // The previous report stays up, dimmed, while a new range loads:
        // swapping it for a spinner would jump the whole page.
        <div className={loading ? styles.stale : undefined} aria-busy={loading}>
          {!report.enabled && (
            <div className={styles.off} role="status">
              Analytics is switched off on this instance (<code>ANALYTICS=false</code>), so nothing new is being
              recorded. What was recorded before is still shown.
            </div>
          )}

          <div className={styles.tiles}>
            <Tile label="Page views" value={report.totals.views} />
            <Tile label="Visitor-days" value={report.totals.visitorDays}
              hint="One visitor on two days counts twice: the daily salt is what stops them being recognised." />
            <Tile label="Active users / day" value={average(report.series, 'activeUsers')}
              hint="Signed-in accounts doing at least one thing a day, averaged over this range. An account counts once a day, however much it did. Each day's figure is in the chart below; a signed-out visitor can never be counted this way — see Visitor-days." />
            <Tile label="Clicks out to sites" value={report.totals.clicks} />
            <Tile label="Sites followed" value={report.totals.follows} />
          </div>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>Page views and visitors</h3>
            <TimeChart
              points={report.series}
              series={[
                { key: 'views', label: 'Page views', color: 'var(--series-1)' },
                { key: 'visitors', label: 'Visitors', color: 'var(--series-2)' },
              ]}
            />
            <SplitBar
              parts={[
                { label: 'Signed out', value: sum(report.series, 'signedOut'), color: 'var(--series-1)' },
                { label: 'Signed in', value: sum(report.series, 'signedIn'), color: 'var(--series-2)' },
              ]}
            />
          </section>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>Daily active users</h3>
            <p className={styles.cardNote}>
              Signed-in accounts that did at least one thing that day. Counted, never named: the report holds the
              number and not one account. Today is part-finished, like every chart here.
            </p>
            <TimeChart
              points={report.series}
              series={[{ key: 'activeUsers', label: 'Active users', color: 'var(--series-1)' }]}
            />
          </section>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>Follows and favorites</h3>
            <TimeChart
              points={report.series}
              series={[
                { key: 'follows', label: 'Follows', color: 'var(--series-1)' },
                { key: 'favorites', label: 'Favorites', color: 'var(--series-2)' },
                { key: 'unfollows', label: 'Unfollows', color: 'var(--series-3)' },
              ]}
            />
          </section>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>Signup funnel</h3>
            <p className={styles.cardNote}>
              Visitors at each step, counted per day and summed over the range. Each figure on the right is the
              share of the step before it.
            </p>
            <Funnel steps={report.funnel} />
          </section>

          <div className={styles.grid}>
            <section className={styles.card}>
              <h3 className={styles.cardTitle}>Traffic sent to sites</h3>
              <p className={styles.cardNote}>Articles followed out to the site that published them.</p>
              <RankedBars rows={report.outbound} empty="No clicks out yet." />
            </section>
            <section className={styles.card}>
              <h3 className={styles.cardTitle}>Top pages</h3>
              <p className={styles.cardNote}>By route, never the address itself.</p>
              <RankedBars rows={report.topPages} empty="No page views yet." mono />
            </section>
            <section className={styles.card}>
              <h3 className={styles.cardTitle}>Where visitors came from</h3>
              <p className={styles.cardNote}>The referring site’s host. Most visits arrive with none.</p>
              <RankedBars rows={report.referrers} empty="No outside referrers yet." />
            </section>
            <section className={styles.card}>
              <h3 className={styles.cardTitle}>Where follows started</h3>
              <RankedBars
                rows={report.followSources.map(r => ({ ...r, key: SURFACE_LABELS[r.key] ?? r.key }))}
                empty="No follows yet."
              />
            </section>
          </div>

          <section className={styles.card}>
            <h3 className={styles.cardTitle}>Click-through by surface and layout</h3>
            <p className={styles.cardNote}>Clicks out to a site, against the cards drawn on that surface in that layout.</p>
            <CtrTable rows={report.ctr} />
          </section>

          <p className={styles.footnote}>
            Raw events are kept {report.rawRetentionDays} days; the daily totals these charts read are kept after
            that. No cookies, no IP addresses, no search terms, and nothing from a browser that sends Do Not Track
            or Global Privacy Control.
          </p>
        </div>
      )}
    </div>
  );
}

function sum(points: SeriesPoint[], key: keyof SeriesPoint): number {
  return points.reduce((n, p) => n + (p[key] as number), 0);
}

/** The mean per day, to one decimal. A daily figure can't be summed, so the tile averages it. */
function average(points: SeriesPoint[], key: keyof SeriesPoint): number {
  if (points.length === 0) return 0;
  return Math.round((sum(points, key) / points.length) * 10) / 10;
}

function Tile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className={styles.tile} title={hint}>
      <span className={styles.tileValue}>{fmt(value)}</span>
      <span className={styles.tileLabel}>{label}</span>
    </div>
  );
}

// ── Time chart ──────────────────────────────────────────────────────────────

type SeriesKey = 'views' | 'visitors' | 'activeUsers' | 'follows' | 'favorites' | 'unfollows';

/** The y-axis top: a round number at or above the largest value. */
function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function TimeChart({ points, series }: {
  points: SeriesPoint[];
  series: { key: SeriesKey; label: string; color: string }[];
}) {
  const W = 600, H = 160;
  const max = niceMax(Math.max(0, ...points.flatMap(p => series.map(s => p[s.key]))));
  const n = points.length;
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const y = (v: number) => H - (v / max) * H;
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const pick = (clientX: number) => {
    const r = wrap.current?.getBoundingClientRect();
    if (!r || r.width === 0 || n === 0) return;
    const frac = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    setHover(Math.round(frac * (n - 1)));
  };
  // The keyboard gets the same readout the pointer does.
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setHover(h => {
      const cur = h ?? n - 1;
      return Math.min(n - 1, Math.max(0, cur + (e.key === 'ArrowRight' ? 1 : -1)));
    });
  };

  const hovered = hover !== null ? points[hover] : null;
  const frac = hover !== null && n > 1 ? hover / (n - 1) : 0.5;
  const totals = series.map(s => sum(points, s.key));

  return (
    <div className={styles.chartBlock}>
      <ul className={styles.legend}>
        {series.map((s, i) => (
          <li key={s.key}>
            <span className={styles.swatch} style={{ background: s.color }} aria-hidden />
            {s.label} <span className={styles.legendTotal}>{fmt(totals[i])}</span>
          </li>
        ))}
      </ul>
      <div className={styles.plotRow}>
        <div className={styles.yAxis} aria-hidden>
          <span>{fmt(max)}</span>
          <span>{fmt(max / 2)}</span>
          <span>0</span>
        </div>
        <div
          className={styles.plot}
          ref={wrap}
          tabIndex={0}
          role="img"
          aria-label={`${series.map(s => s.label).join(' and ')} by day. Use the arrow keys to read each day.`}
          onPointerMove={e => pick(e.clientX)}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={onKey}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={styles.svg} aria-hidden>
            {[0, 0.5, 1].map(t => (
              <line key={t} x1={0} x2={W} y1={H * t} y2={H * t} className={styles.gridline} vectorEffect="non-scaling-stroke" />
            ))}
            {series.map(s => (
              <polyline
                key={s.key}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={points.map((p, i) => `${x(i).toFixed(1)},${y(p[s.key]).toFixed(1)}`).join(' ')}
              />
            ))}
            {hover !== null && (
              <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className={styles.guide} vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          {/* Markers in HTML, so they stay round however the SVG is stretched. */}
          {hovered && series.map(s => (
            <span
              key={s.key}
              className={styles.marker}
              style={{ left: `${frac * 100}%`, top: `${(y(hovered[s.key]) / H) * 100}%`, background: s.color }}
            />
          ))}
          {hovered && (
            <div
              className={styles.tip}
              style={{
                left: `${frac * 100}%`,
                // Beside the guide, on whichever side has room, so it never covers
                // the markers it is describing.
                transform: frac > 0.5 ? 'translateX(calc(-100% - 12px))' : 'translateX(12px)',
              }}
            >
              <span className={styles.tipDate}>{shortDate(hovered.date)}</span>
              {series.map(s => (
                <span key={s.key} className={styles.tipRow}>
                  <span className={styles.swatch} style={{ background: s.color }} aria-hidden />
                  {s.label} <strong>{fmt(hovered[s.key])}</strong>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className={styles.xAxis} aria-hidden>
        <span>{points[0] ? shortDate(points[0].date) : ''}</span>
        <span>{n > 2 ? shortDate(points[Math.floor((n - 1) / 2)].date) : ''}</span>
        <span>{points[n - 1] ? shortDate(points[n - 1].date) : ''}</span>
      </div>
      <details className={styles.tableView}>
        <summary>Data table</summary>
        <table className={styles.table}>
          <thead>
            <tr><th>Day</th>{series.map(s => <th key={s.key} className={styles.num}>{s.label}</th>)}</tr>
          </thead>
          <tbody>
            {[...points].reverse().map(p => (
              <tr key={p.date}>
                <td>{shortDate(p.date)}</td>
                {series.map(s => <td key={s.key} className={styles.num}>{fmt(p[s.key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

// ── The other forms ─────────────────────────────────────────────────────────

/** One whole split in two, with its figures beside it rather than on it. */
function SplitBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  if (total === 0) return null;
  return (
    <div className={styles.split}>
      <div className={styles.splitBar} aria-hidden>
        {parts.filter(p => p.value > 0).map(p => (
          <span key={p.label} style={{ flexGrow: p.value, background: p.color }} />
        ))}
      </div>
      <ul className={styles.legend}>
        {parts.map(p => (
          <li key={p.label}>
            <span className={styles.swatch} style={{ background: p.color }} aria-hidden />
            {p.label} <span className={styles.legendTotal}>{fmt(p.value)} · {pct(p.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ranked horizontal bars, one hue, largest first. */
function RankedBars({ rows, empty, mono = false }: { rows: Ranked[]; empty: string; mono?: boolean }) {
  if (rows.length === 0) return <div className={styles.empty}>{empty}</div>;
  const max = Math.max(...rows.map(r => r.events));
  return (
    <ol className={styles.bars}>
      {rows.map(r => (
        <li key={r.key} className={styles.barRow}>
          <span className={`${styles.barName} ${mono ? styles.mono : ''}`} title={r.key}>{r.key}</span>
          <span className={styles.barTrack} aria-hidden>
            <span className={styles.barFill} style={{ width: `${Math.max(2, (r.events / max) * 100)}%` }} />
          </span>
          <span className={styles.barValue}>{fmt(r.events)}</span>
        </li>
      ))}
    </ol>
  );
}

function Funnel({ steps }: { steps: { step: string; visitors: number }[] }) {
  const max = Math.max(1, ...steps.map(s => s.visitors));
  return (
    <ol className={styles.bars}>
      {steps.map((s, i) => (
        <li key={s.step} className={styles.barRow}>
          <span className={styles.barName}>{FUNNEL_LABELS[s.step] ?? s.step}</span>
          <span className={styles.barTrack} aria-hidden>
            <span className={styles.barFill} style={{ width: `${Math.max(s.visitors > 0 ? 2 : 0, (s.visitors / max) * 100)}%` }} />
          </span>
          <span className={styles.barValue}>
            {fmt(s.visitors)}
            {i > 0 && <span className={styles.step}> {pct(s.visitors, steps[i - 1].visitors)}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function CtrTable({ rows }: { rows: Report['ctr'] }) {
  if (rows.length === 0) return <div className={styles.empty}>No cards shown yet.</div>;
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>Surface</th><th>Layout</th>
          <th className={styles.num}>Cards shown</th><th className={styles.num}>Clicks</th><th className={styles.num}>Rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={`${r.surface}|${r.layout}`}>
            <td>{SURFACE_LABELS[r.surface] ?? r.surface}</td>
            <td>{LAYOUT_LABELS[r.layout] ?? r.layout}</td>
            <td className={styles.num}>{fmt(r.shown)}</td>
            <td className={styles.num}>{fmt(r.clicks)}</td>
            <td className={styles.num}>{pct(r.clicks, r.shown)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
