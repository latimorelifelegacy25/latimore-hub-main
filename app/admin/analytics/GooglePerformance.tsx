'use client'

import { useEffect, useState } from 'react'

type Table = {
  dimensions: string[]
  metrics: string[]
  rows: { labels: string[]; values: (number | null)[] }[]
  rowCount: number
}
type Response = {
  checkedAt: string
  crm: { error: string | null; data: { inquiries: number; appointments: number } | null }
  range: { startDate: string; endDate: string }
  ga4: { error: string | null; data: { currency: string; totals: Table; daily: Table; campaigns: Table; events: Table; funnel?: Table } | null }
  profile: { error: string | null; data: { metric: string; value: number | null; daily: { date: string; value: number }[] }[] | null }
  social: { error: string | null; data: {
    totalPosts: number; publishedPosts: number; totalImpressions: number; totalReach: number;
    totalClicks: number; totalReactions: number; totalEngagement: number;
    platformBreakdown: { platform: string; impressions: number; engagement: number; clicks: number }[]
  } | null }
}

const labels: Record<string, string> = {
  activeUsers: 'Active visitors', newUsers: 'New visitors', sessions: 'Sessions', engagedSessions: 'Engaged sessions',
  screenPageViews: 'Page views', eventCount: 'Tracked events', keyEvents: 'GA4 key events', totalRevenue: 'GA4 recorded revenue',
  sessionSourceMedium: 'Source / medium', sessionCampaignName: 'Campaign', date: 'Date', eventName: 'Event',
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: 'Maps impressions (desktop)', BUSINESS_IMPRESSIONS_MOBILE_MAPS: 'Maps impressions (mobile)',
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: 'Search impressions (desktop)', BUSINESS_IMPRESSIONS_MOBILE_SEARCH: 'Search impressions (mobile)',
  BUSINESS_DIRECTION_REQUESTS: 'Direction requests', CALL_CLICKS: 'Call clicks', WEBSITE_CLICKS: 'Website clicks',
  BUSINESS_BOOKINGS: 'Bookings reported by Google Business Profile',
}

function format(n: number | null | undefined, currency?: string) {
  if (n === undefined || n === null) return 'Not reported'
  return currency ? n.toLocaleString('en-US', { style: 'currency', currency }) : n.toLocaleString('en-US')
}

function Grid({ values }: { values: { label: string; value: string }[] }) {
  return <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
    {values.map(({ label, value }) => <div className="rounded-lg border border-white/10 p-3" key={label}>
      <dt className="text-sm text-gray-300">{label}</dt><dd className="mt-1 font-semibold">{value}</dd>
    </div>)}
  </dl>
}

function TableDetails({ title, table, currency }: { title: string; table: Table; currency: string }) {
  return <details className="mt-3 rounded-lg border border-white/10 p-3">
    <summary className="cursor-pointer font-medium">{title}</summary>
    {table.rows.length === 0 ? <p className="mt-2 text-sm text-gray-300">No rows reported.</p> :
      <div className="overflow-x-auto">
        <table className="mt-2 w-full text-left text-sm">
          <thead><tr>{[...table.dimensions, ...table.metrics].map(key =>
            <th key={key} scope="col" className="p-2">{labels[key] ?? key}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, i) => <tr key={i} className="border-t border-white/10">
            {row.labels.map((label, j) => <td key={'label' + j} className="p-2">
              {table.dimensions[j] === 'date' && /^\d{8}$/.test(label)
                ? label.slice(0, 4) + '-' + label.slice(4, 6) + '-' + label.slice(6) : label}
            </td>)}
            {row.values.map((value, j) => <td key={'value' + j} className="p-2">
              {format(value, table.metrics[j] === 'totalRevenue' ? currency : undefined)}
            </td>)}
          </tr>)}</tbody>
        </table>
      </div>}
    {table.rowCount > table.rows.length && <p className="mt-1 text-xs text-gray-300">Showing {table.rows.length} of {table.rowCount} rows.</p>}
  </details>
}

export default function GooglePerformance({ range, refresh }: { range: string; refresh: number }) {
  const [state, setState] = useState<{ key: string; data: Response | null; error?: string }>()
  const key = range + ':' + refresh
  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch('/api/admin/google-performance?range=' + encodeURIComponent(range),
          { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error('Unable to load private Google reports.')
        const data = await response.json() as Response
        if (!controller.signal.aborted) setState({ key, data })
      } catch {
        if (!controller.signal.aborted) setState({ key, data: null, error: 'Unable to load private Google reports. Try Refresh.' })
      }
    }
    void load()
    return () => controller.abort()
  }, [key, range])
  const report = state?.key === key ? state : undefined
  const data = report?.data
  const ga = data?.ga4.data
  const social = data?.social.data
  return <section aria-labelledby="google-performance" className="mb-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
    <h2 id="google-performance" className="text-lg font-semibold">Website, Google and social performance</h2>
    {!report && <p role="status" className="mt-2 text-sm text-gray-300">Loading Google reports…</p>}
    {report?.error && <p role="status" className="mt-2 text-sm text-amber-200">{report.error}</p>}
    {data && <>
      <p className="mb-4 text-sm text-gray-300">{data.range.startDate} to {data.range.endDate} (Eastern) · Checked {new Date(data.checkedAt).toLocaleString('en-US', { timeZone: 'America/New_York' })} ET</p>
      <h3 className="mb-2 font-semibold">Leads and appointments · Hub CRM</h3>
      <p className="mb-3 text-sm text-gray-300">New inquiry records and non-cancelled appointments created during this period. These are not estimates from clicks or page views.</p>
      {data.crm.data ? <Grid values={[
        { label: 'New inquiries', value: format(data.crm.data.inquiries) },
        { label: 'Appointments recorded', value: format(data.crm.data.appointments) },
      ]} /> : <p role="status" className="text-sm text-amber-200">{data.crm.error}</p>}
      <h3 className="mb-2 mt-5 font-semibold">Main website · Google Analytics</h3>
      <p className="mb-3 text-sm text-gray-300">Only the main website hostnames. GA4 events and campaign clicks are not confirmed leads or appointments.</p>
      {ga ? <>
        <Grid values={ga.totals.metrics.map((metric, index) => ({
          label: labels[metric] ?? metric,
          value: format(ga.totals.rows[0]?.values[index], metric === 'totalRevenue' ? ga.currency : undefined),
        }))} />
        {ga.funnel && <>
          <h4 className="mb-2 mt-4 font-medium">Website actions</h4>
          <p className="mb-3 text-sm text-gray-300">Browser events received by Google. A download click is not a lead, and a booking event is not a substitute for the CRM record.</p>
          <Grid values={([
            ['coverage_checklist_click', 'Checklist download clicks'],
            ['generate_lead', 'Tracked lead submissions'],
            ['consultation_booked', 'Bookings tracked by Google'],
          ]).map(([event, label]) => ({
            label,
            value: format(ga.funnel?.rows.find(row => row.labels[0] === event)?.values[0]),
          }))} />
        </>}
        <TableDetails title="Daily website stats" table={ga.daily} currency={ga.currency} />
        <TableDetails title="Tracking links and campaign attribution" table={ga.campaigns} currency={ga.currency} />
        <TableDetails title="Tracked website events" table={ga.events} currency={ga.currency} />
      </> : <p role="status" className="text-sm text-amber-200">{data.ga4.error} <a className="underline" href="/admin/settings/analytics">Analytics settings</a></p>}
      <h3 className="mb-2 mt-5 font-semibold">Google Business Profile</h3>
      <p className="mb-3 text-sm text-gray-300">Google Search and Maps metrics are separate from website sessions and CRM appointments.</p>
      {data.profile.data ? <>
        <Grid values={data.profile.data.map(item => ({ label: labels[item.metric] ?? item.metric, value: format(item.value) }))} />
        <details className="mt-3 rounded-lg border border-white/10 p-3">
          <summary className="cursor-pointer font-medium">Daily Business Profile stats</summary>
          <div className="grid gap-3 sm:grid-cols-2">
            {data.profile.data.map(item => <div key={item.metric} className="mt-2">
              <h4 className="font-medium">{labels[item.metric] ?? item.metric}</h4>
              {item.daily.length ? <dl className="text-sm">{item.daily.map(row =>
                <div key={row.date} className="flex justify-between gap-3 border-t border-white/10 py-1">
                  <dt>{row.date}</dt><dd>{format(row.value)}</dd>
                </div>)}</dl> : <p className="text-sm text-gray-300">No rows reported.</p>}
            </div>)}
          </div>
        </details>
      </> : <p role="status" className="text-sm text-amber-200">{data.profile.error} <a className="underline" href="/admin/connectors">Integrations</a></p>}
      <h3 className="mb-2 mt-5 font-semibold">Social performance · Hub records</h3>
      <p className="mb-3 text-sm text-gray-300">Only metrics already synced to the Hub. Totals may not cover every platform or account.</p>
      {social ? <>
        <Grid values={[
          { label: 'Posts published via Hub', value: format(social.publishedPosts) },
          ...Object.entries({
            Impressions: social.totalImpressions, Reach: social.totalReach, Clicks: social.totalClicks,
            Reactions: social.totalReactions, Engagement: social.totalEngagement,
          }).map(([label, value]) => ({ label, value: format(social.platformBreakdown.length ? value : null) })),
        ]} />
        {social.platformBreakdown.length ? <TableDetails title="Social stats by platform" currency="USD" table={{
          dimensions: ['Platform'], metrics: ['Impressions', 'Clicks', 'Engagement'], rowCount: social.platformBreakdown.length,
          rows: social.platformBreakdown.map(row => ({ labels: [row.platform], values: [row.impressions, row.clicks, row.engagement] })),
        }} /> : <p className="mt-2 text-sm text-gray-300">No synced platform metrics for this period.</p>}
      </> : <p role="status" className="text-sm text-amber-200">{data.social.error}</p>}
    </>}
  </section>
}
