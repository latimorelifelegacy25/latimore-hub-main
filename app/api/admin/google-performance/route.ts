import { NextRequest, NextResponse } from 'next/server'
import { fromZonedTime } from 'date-fns-tz'
import { requireAdminRole } from '@/lib/rbac'
import { getValidGoogleAccessToken } from '@/lib/calendar/google'
import { decryptToken } from '@/lib/crypto'
import { getSocialAnalytics } from '@/lib/analytics/queries'
import { analyticsFilterSchema } from '@/lib/analytics/contracts'
import { prisma } from '@/lib/prisma'

export const dynamic = 'force-dynamic'
const privacy = { 'Cache-Control': 'private, no-store' }
const hosts = ['latimorelifelegacy.com', 'www.latimorelifelegacy.com']
const websiteMetrics = ['activeUsers', 'newUsers', 'sessions', 'engagedSessions', 'screenPageViews', 'eventCount', 'keyEvents', 'totalRevenue']
const profileMetrics = ['BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH', 'BUSINESS_DIRECTION_REQUESTS', 'CALL_CLICKS', 'WEBSITE_CLICKS', 'BUSINESS_BOOKINGS']

type Table = { dimensionHeaders?: { name: string }[]; metricHeaders?: { name: string }[]; rowCount?: number; metadata?: { currencyCode?: string }; rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[] }
type Profile = { multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: { dailyMetric: string; timeSeries?: { datedValues?: { date: { year: number; month: number; day: number }; value?: string }[] } }[] }[] }
class SourceUnavailable extends Error {}

function ymd(date: Date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}

function dateRange(days: number) {
  const today = new Date(ymd(new Date()) + 'T12:00:00Z')
  const end = new Date(today)
  end.setUTCDate(end.getUTCDate() - 1)
  const start = new Date(today)
  start.setUTCDate(start.getUTCDate() - days)
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10) }
}

async function googleJson<T>(input: string, init: RequestInit, service: string): Promise<T> {
  const response = await fetch(input, { ...init, cache: 'no-store', signal: AbortSignal.timeout(8000) })
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new SourceUnavailable(service + ' access was rejected. Check the Hub integration and Google API permissions.')
    if (response.status === 429) throw new SourceUnavailable(service + ' is temporarily rate limited.')
    throw new SourceUnavailable(service + ' did not return a report (HTTP ' + response.status + ').')
  }
  return await response.json() as T
}

function table(data: Table | undefined) {
  if (!data) throw new SourceUnavailable('Google Analytics returned an incomplete batch.')
  return {
    dimensions: data.dimensionHeaders?.map(x => x.name) ?? [],
    metrics: data.metricHeaders?.map(x => x.name) ?? [],
    rows: data.rows?.map(r => ({
      labels: r.dimensionValues?.map(v => v.value) ?? [],
      values: r.metricValues?.map(v => v.value !== '' && Number.isFinite(Number(v.value)) ? Number(v.value) : null) ?? [],
    })) ?? [],
    rowCount: data.rowCount ?? 0,
  }
}

async function website(range: ReturnType<typeof dateRange>) {
  const property = process.env.GA4_PROPERTY_ID?.trim().replace(/^properties\//, '')
  if (!property || !/^\d+$/.test(property)) throw new SourceUnavailable('The Main Website property ID is not configured in the Hub.')
  const event = await prisma.systemEvent.findFirst({
    where: { type: 'GA4_CONNECTED' }, orderBy: { createdAt: 'desc' }, select: { payload: true },
  })
  const payload = event?.payload as { refresh_token?: string } | null | undefined
  const refreshToken = decryptToken(payload?.refresh_token)
  if (!refreshToken) throw new SourceUnavailable('Google Analytics is not connected in the Hub.')
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new SourceUnavailable('Google OAuth is not configured in the Hub.')
  const token = await googleJson<{ access_token?: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken }),
  }, 'Google Analytics')
  if (!token.access_token) throw new SourceUnavailable('Google Analytics did not return an access token.')

  const common = {
    dateRanges: [range],
    dimensionFilter: { filter: { fieldName: 'hostName', inListFilter: { values: hosts, caseSensitive: false } } },
  }
  const build = (dimensions: string[], metrics: string[], limit: number) => ({
    ...common,
    dimensions: dimensions.map(name => ({ name })),
    metrics: metrics.map(name => ({ name })),
    limit,
    orderBys: dimensions.length ? dimensions[0] === 'date'
      ? [{ dimension: { dimensionName: 'date' } }]
      : [{ metric: { metricName: metrics[0] }, desc: true }] : [],
  })
  const funnelEvents = ['coverage_checklist_click', 'consultation_booked', 'generate_lead']
  const funnelReport = {
    ...build(['eventName'], ['eventCount'], funnelEvents.length),
    dimensionFilter: { andGroup: { expressions: [
      common.dimensionFilter,
      { filter: { fieldName: 'eventName', inListFilter: { values: funnelEvents, caseSensitive: true } } },
    ] } },
  }
  const result = await googleJson<{ reports?: Table[] }>(
    'https://analyticsdata.googleapis.com/v1beta/properties/' + property + ':batchRunReports',
    {
      method: 'POST', headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [
        build([], websiteMetrics, 1),
        build(['date'], websiteMetrics, 90),
        build(['sessionSourceMedium', 'sessionCampaignName'], ['sessions'], 25),
        build(['eventName'], ['eventCount', 'keyEvents'], 25),
        funnelReport,
      ] }),
    }, 'Google Analytics',
  )
  const [totals, daily, campaigns, events, funnel] = result.reports ?? []
  return { currency: totals?.metadata?.currencyCode ?? 'USD', totals: table(totals), daily: table(daily), campaigns: table(campaigns), events: table(events), funnel: table(funnel) }
}

async function profileLocation(token: string) {
  const configured = process.env.GBP_LOCATION_NAME?.trim()
  if (configured) {
    const id = configured.match(/^(?:accounts\/\d+\/)?locations\/(\d+)$/)?.[1]
    if (id) return id
    throw new SourceUnavailable('The configured Business Profile location is invalid.')
  }
  // Prefer the configured location; otherwise use an exact hostname and business-name
  // match from the authenticated profile account. Do not guess if it is ambiguous.
  const endpoint = 'https://mybusinessbusinessinformation.googleapis.com/v1/accounts/-/locations'
  const matches = new Set<string>()
  let pageToken: string | undefined
  for (let page = 0; page < 3; page++) {
    const query = new URLSearchParams({ readMask: 'name,title,websiteUri', pageSize: '100' })
    if (pageToken) query.set('pageToken', pageToken)
    const found = await googleJson<{
      locations?: { name?: string; title?: string; websiteUri?: string }[];
      nextPageToken?: string;
    }>(endpoint + '?' + query.toString(), { headers: { Authorization: 'Bearer ' + token } }, 'Google Business Profile')
    for (const location of found.locations ?? []) {
      const id = location.name?.match(/^locations\/(\d+)$/)?.[1]
      if (!id || !/^latimore life (?:&|and) legacy(?:\s*,?\s*llc)?$/i.test(location.title?.trim() ?? '')) continue
      try {
        if (location.websiteUri && hosts.includes(new URL(location.websiteUri).hostname)) matches.add(id)
      } catch {
        // A malformed business URL does not identify this location.
      }
    }
    pageToken = found.nextPageToken
    if (!pageToken) break
  }
  if (!pageToken && matches.size === 1) return [...matches][0]
  throw new SourceUnavailable('The Hub could not identify one matching Business Profile location. Check the integration or configure the location explicitly.')
}

async function businessProfile(range: ReturnType<typeof dateRange>) {
  let token: string
  try {
    token = await getValidGoogleAccessToken()
  } catch {
    throw new SourceUnavailable('The Hub could not get a Google Business Profile access token. Check the Google connection.')
  }
  const location = await profileLocation(token)
  const query = new URLSearchParams()
  for (const metric of profileMetrics) query.append('dailyMetrics', metric)
  for (const key of ['startDate', 'endDate'] as const) {
    const [year, month, day] = range[key].split('-').map(Number)
    const prefix = key === 'startDate' ? 'dailyRange.start_date.' : 'dailyRange.end_date.'
    for (const [part, value] of Object.entries({ year, month, day })) query.set(prefix + part, String(value))
  }
  const result = await googleJson<Profile>(
    'https://businessprofileperformance.googleapis.com/v1/locations/' + location + ':fetchMultiDailyMetricsTimeSeries?' + query.toString(),
    { headers: { Authorization: 'Bearer ' + token } }, 'Google Business Profile',
  )
  return profileMetrics.map(metric => {
    const series = result.multiDailyMetricTimeSeries?.flatMap(group => group.dailyMetricTimeSeries ?? []).find(row => row.dailyMetric === metric)
    const daily = (series?.timeSeries?.datedValues ?? []).map(({ date, value }) => ({
      date: [date.year, date.month, date.day].map(n => String(n).padStart(2, '0')).join('-'),
      value: value === undefined ? 0 : Number(value),
    })).filter(row => Number.isFinite(row.value))
    return { metric, daily, value: daily.length ? daily.reduce((sum, row) => sum + row.value, 0) : null }
  })
}

async function readSource<T>(request: Promise<T>) {
  try {
    return { data: await request, error: null }
  } catch (error) {
    return { data: null, error: error instanceof SourceUnavailable ? error.message : 'Reporting is temporarily unavailable. Try Refresh.' }
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireAdminRole()
  if (!auth.ok) return auth.response
  const selected = request.nextUrl.searchParams.get('range') ?? '30d'
  if (!['7d', '30d', '90d'].includes(selected)) return NextResponse.json({ error: 'Invalid range.' }, { status: 400, headers: privacy })
  const range = dateRange(Number.parseInt(selected, 10))
  const filter = analyticsFilterSchema.parse({ range: 'custom', from: range.startDate, to: range.endDate })
  const createdAt = {
    gte: fromZonedTime(range.startDate + 'T00:00:00.000', 'America/New_York'),
    lte: fromZonedTime(range.endDate + 'T23:59:59.999', 'America/New_York'),
  }
  const [ga4, profile, social, crm] = await Promise.all([
    readSource(website(range)),
    readSource(businessProfile(range)),
    readSource(getSocialAnalytics(filter).then(data => {
      return {
        publishedPosts: data.publishedPosts, totalImpressions: data.totalImpressions, totalReach: data.totalReach,
        totalClicks: data.totalClicks, totalReactions: data.totalReactions, totalEngagement: data.totalEngagement,
        platformBreakdown: data.platformBreakdown,
      }
    })),
    readSource(Promise.all([
      prisma.inquiry.count({ where: { createdAt } }),
      prisma.appointment.count({ where: { createdAt, NOT: { status: 'Cancelled' } } }),
    ]).then(([inquiries, appointments]) => ({ inquiries, appointments }))),
  ])
  return NextResponse.json({ range, checkedAt: new Date().toISOString(), ga4, profile, social, crm }, { headers: privacy })
}
