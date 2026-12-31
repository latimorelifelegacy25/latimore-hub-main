'use client'

import { useEffect, useRef } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { getEventContext, getCurrentPageUrl, hydrateLeadContext } from '@/lib/lead'

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
    gtag?: (...args: unknown[]) => void
  }
}

const GA4_CTA_EVENTS = new Set(['call_click', 'email_click', 'book_consultation_clicked', 'instant_quote_clicked', 'lead_magnet_download', 'service_card_clicked'])

type EventPayload = ReturnType<typeof getEventContext> & {
  eventType: string
  metadata?: Record<string, unknown>
  county?: string | null
  productInterest?: string | null
}

const CTA_TEXT_PATTERN =
  /(book|schedule|consult|quote|get started|get quote|instant quote|call|text|email|download|facebook|instagram|linkedin|work with me|read full story|ready to explore|find my fit|get my recommendation)/i

const SKIP_TEXT_PATTERN = /^(home|about|products|services|education|contact|menu|close|back to home)$/i
const BOOKING_HREF_PATTERN = /(\/book(?:$|[/?#])|fillout\.com|calendar\.app\.google|schedule|consult)/i
const DOWNLOAD_HREF_PATTERN = /\.(pdf|doc|docx|xls|xlsx|ppt|pptx|zip)(\?|#|$)/i

const META_ALLOWED_HOSTS = new Set(['latimorelifelegacy.com', 'www.latimorelifelegacy.com'])

const PRODUCT_PATTERNS: Array<[RegExp, string]> = [
  [/mortgage/i, 'Mortgage_Protection'],
  [/final expense/i, 'Final_Expense'],
  [/term[\s_-]?life/i, 'Term_Life'],
  [/whole[\s_-]?life/i, 'Whole_Life'],
  [/child/i, 'Child_Whole_Life'],
  [/accident/i, 'Accident'],
  [/critical illness/i, 'Critical_Illness'],
  [/\biul\b|indexed universal life/i, 'IUL'],
  [/annuity|fia|myga/i, 'Annuity'],
  [/retirement/i, 'Retirement'],
  [/business|key person/i, 'Business'],
]

const COUNTY_PATTERNS: Array<[RegExp, string]> = [
  [/schuylkill/i, 'Schuylkill'],
  [/luzerne/i, 'Luzerne'],
  [/northumberland/i, 'Northumberland'],
]

// The owner's browser (marked by /api/track/exclude or a hub sign-in) and
// automated/AI-driven browsers are not visitors. The server filters these too.
function isExcludedBrowser(): boolean {
  if (typeof window === 'undefined') return true
  if (navigator.webdriver) return true
  return /(?:^|;\s*)ll_internal=1(?:;|$)/.test(document.cookie)
}

function shouldSendMetaEvents(): boolean {
  if (typeof window === 'undefined') return false
  if (isExcludedBrowser()) return false
  return META_ALLOWED_HOSTS.has(window.location.hostname)
}

function createMetaEventId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)

  return `${prefix}_${Date.now()}_${randomPart}`
}

async function sendMetaViewContentEvent(input: {
  eventId: string
  eventSourceUrl: string
  contentName: string
  contentCategory: string
}) {
  if (!shouldSendMetaEvents()) return

  window.fbq?.(
    'track',
    'ViewContent',
    {
      content_name: input.contentName,
      content_category: input.contentCategory,
    },
    {
      eventID: input.eventId,
    }
  )

  try {
    await fetch('/api/meta/view-content', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      keepalive: true,
      cache: 'no-store',
    })
  } catch {
    // Swallow Meta tracking failures so UX is never blocked by analytics.
  }
}

function getElementText(element: HTMLElement): string {
  return (element.getAttribute('aria-label') || element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140)
}

function inferPlacement(element: HTMLElement): string {
  if (element.closest('nav')) return 'nav'
  if (element.closest('header')) return 'header'
  if (element.closest('footer')) return 'footer'
  if (element.closest('main')) return 'main'
  return 'page'
}

function getContextText(element: HTMLElement): string {
  let current: HTMLElement | null = element
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const text = (current.textContent || '').slice(0, 2000).replace(/\s+/g, ' ').trim()
    if (text && text.length >= 20 && text.length <= 500) return text
    current = current.parentElement
  }
  return ''
}

function findProductElement(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>('[data-product-interest],[data-product-slug]')
}

function inferProductInterest(element: HTMLElement, text: string, href: string): string | null {
  const productElement = findProductElement(element)
  const explicit = element.dataset.productInterest?.trim() || productElement?.dataset.productInterest?.trim()
  if (explicit) return explicit

  const combined = `${text} ${href} ${getContextText(element)}`
  for (const [pattern, value] of PRODUCT_PATTERNS) {
    if (pattern.test(combined)) return value
  }
  return null
}

function inferCounty(element: HTMLElement, text: string, href: string): string | null {
  const explicit = element.dataset.county?.trim()
  if (explicit) return explicit

  const combined = `${text} ${href} ${getContextText(element)} ${element.closest('[data-county]')?.getAttribute('data-county') ?? ''}`
  for (const [pattern, value] of COUNTY_PATTERNS) {
    if (pattern.test(combined)) return value
  }
  return null
}

function normalizeHref(element: HTMLElement): string {
  if (element instanceof HTMLAnchorElement) return element.href
  const href = element.getAttribute('href') || element.dataset.href || ''
  if (!href) return ''
  try {
    return new URL(href, window.location.origin).toString()
  } catch {
    return href
  }
}

function isMeaningfulCta(element: HTMLElement, text: string, href: string): boolean {
  if (element.dataset.track === 'true' || element.dataset.trackCta === 'true') return true
  if (CTA_TEXT_PATTERN.test(text)) return true
  if (BOOKING_HREF_PATTERN.test(href)) return true
  if (DOWNLOAD_HREF_PATTERN.test(href)) return true

  if (element.tagName === 'BUTTON') return true

  if (href) {
    try {
      const url = new URL(href, window.location.origin)
      if (url.origin !== window.location.origin) return true
    } catch {
      return true
    }
  }

  return false
}

function classifyEvent(element: HTMLElement): { eventType: string; text: string; href: string } | null {
  const explicitEvent = element.dataset.trackEvent?.trim()
  const text = getElementText(element)
  const href = normalizeHref(element)

  if (explicitEvent) return { eventType: explicitEvent, text, href }

  if (!text && !href) return null
  if (text && SKIP_TEXT_PATTERN.test(text)) return null

  if (href.startsWith('tel:')) return { eventType: /text/i.test(text) ? 'text_click' : 'call_click', text, href }
  if (href.startsWith('sms:')) return { eventType: 'text_click', text, href }
  if (href.startsWith('mailto:')) return { eventType: 'email_click', text, href }
  if (DOWNLOAD_HREF_PATTERN.test(href) || element.hasAttribute('download')) return { eventType: 'lead_magnet_download', text, href }
  if (/ethos|instant.?quote|get.?quote/i.test(href) || /instant quote|get.?quote/i.test(text)) return { eventType: 'instant_quote_clicked', text, href }
  if (BOOKING_HREF_PATTERN.test(href) || /book|schedule|consult/i.test(text)) return { eventType: 'book_consultation_clicked', text, href }
  if (/^\/services\//i.test(new URL(href, 'https://x').pathname)) return { eventType: 'service_card_clicked', text, href }
  if (isMeaningfulCta(element, text, href)) return { eventType: 'cta_click', text, href }

  return null
}

async function sendEvent(payload: EventPayload) {
  if (isExcludedBrowser()) return
  try {
    await fetch('/api/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
      cache: 'no-store',
    })
  } catch {
    // Swallow tracking failures so UX is never blocked by analytics.
  }
}

export default function PublicTracker() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const lastPageRef = useRef('')
  const sessionStartedAtRef = useRef(0)
  const pageCountRef = useRef(0)
  const maxScrollDepthRef = useRef(0)
  const interactionCountRef = useRef(0)
  const exitSentRef = useRef(false)
  const sameOriginNavigationRef = useRef(false)

  useEffect(() => {
    if (!pathname) return
    if (sessionStartedAtRef.current === 0) sessionStartedAtRef.current = Date.now()

    const search = searchParams?.toString()
    const pageUrl = search ? `${pathname}?${search}` : pathname

    if (lastPageRef.current === pageUrl) return
    lastPageRef.current = pageUrl
    pageCountRef.current += 1
    exitSentRef.current = false
    sameOriginNavigationRef.current = false

    const context = hydrateLeadContext({ pageUrl })
    const metaEventId = createMetaEventId('viewcontent')
    const contentName = typeof document !== 'undefined' ? document.title || 'Latimore Life & Legacy' : 'Latimore Life & Legacy'
    const contentCategory = pathname.startsWith('/pahs') ? 'PAHS Campaign' : 'Insurance Education'

    void sendEvent({
      leadSessionId: context.leadSessionId,
      pageUrl: context.pageUrl,
      referrer: context.referrer,
      source: context.source,
      medium: context.medium,
      campaign: context.campaign,
      term: context.term,
      content: context.content,
      county: null,
      productInterest: null,
      eventType: 'page_view',
      metadata: {
        title: contentName,
        metaEventId,
      },
    })

    void sendMetaViewContentEvent({
      eventId: metaEventId,
      eventSourceUrl: typeof window !== 'undefined' ? window.location.href : context.pageUrl,
      contentName,
      contentCategory,
    })

    // SPEC-HARDENING §5 — fire gbp_service_visit when traffic arrives via GBP
    if (context.medium === 'business_profile' || searchParams?.get('utm_medium') === 'business_profile') {
      void sendEvent({
        leadSessionId: context.leadSessionId,
        pageUrl: context.pageUrl,
        referrer: context.referrer,
        source: context.source,
        medium: context.medium,
        campaign: context.campaign,
        term: context.term,
        content: context.content,
        county: null,
        productInterest: null,
        eventType: 'gbp_service_visit',
        metadata: {
          utmContent: searchParams?.get('utm_content') ?? null,
        },
      })
    }
  }, [pathname, searchParams])

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (!target) return

      const clickable = target.closest<HTMLElement>('a[href],button,[role="button"],[data-track-event],[data-track="true"]')
      if (!clickable) return
      // A guided answer is not a quote request, form lead or booking.
      if (clickable.closest('#legacy-guide') && !(clickable instanceof HTMLAnchorElement)) return

      const classified = classifyEvent(clickable)
      if (!classified) return
      // Send only event name and page/placement, never URLs with query parameters or user inputs.
      if (GA4_CTA_EVENTS.has(classified.eventType)) {
        window.gtag?.('event', classified.eventType, { page_path: window.location.pathname, placement: inferPlacement(clickable) })
      }

      interactionCountRef.current += 1

      if (clickable instanceof HTMLAnchorElement && classified.href) {
        try {
          const destination = new URL(classified.href, window.location.origin)
          sameOriginNavigationRef.current = destination.origin === window.location.origin
        } catch {
          sameOriginNavigationRef.current = false
        }
      }

      const currentPage = getCurrentPageUrl()
      const productElement = findProductElement(clickable)
      const productInterest = inferProductInterest(clickable, classified.text, classified.href)
      const county = inferCounty(clickable, classified.text, classified.href)

      void sendEvent({
        ...getEventContext({
          pageUrl: currentPage,
          county: county ?? undefined,
          productInterest: productInterest ?? undefined,
        }),
        eventType: classified.eventType,
        county,
        productInterest,
        metadata: {
          label: classified.text,
          href: classified.href,
          placement: inferPlacement(clickable),
          tagName: clickable.tagName.toLowerCase(),
          id: clickable.id || null,
          target: clickable.getAttribute('target'),
          productSlug: clickable.dataset.productSlug || productElement?.dataset.productSlug || null,
          explicitTrackEvent: clickable.dataset.trackEvent || null,
          trackCta: clickable.dataset.trackCta || null,
        },
      })
    }

    document.addEventListener('click', handleClick, true)
    return () => document.removeEventListener('click', handleClick, true)
  }, [])

  useEffect(() => {
    // One form_start per form element per page, on first field focus. Only the
    // form's name and placement are sent, never field values.
    const startedForms = new WeakSet<Element>()
    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement | null
      if (!target || !/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return
      if ((target as HTMLInputElement).type === 'hidden') return
      const form = target.closest('form')
      if (!form || form.closest('#legacy-guide') || startedForms.has(form)) return
      startedForms.add(form)

      void sendEvent({
        ...getEventContext({ pageUrl: getCurrentPageUrl() }),
        eventType: 'form_start',
        metadata: {
          formId: form.id || null,
          formName: form.getAttribute('name') || form.getAttribute('aria-label') || null,
          placement: inferPlacement(form),
        },
      })
    }

    document.addEventListener('focusin', handleFocusIn)
    return () => document.removeEventListener('focusin', handleFocusIn)
  }, [])

  useEffect(() => {
    let scrollFrame: number | null = null
    const updateScrollDepth = () => {
      scrollFrame = null
      const scrollable = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0)
      const depth = scrollable === 0 ? 100 : Math.min(100, Math.round((window.scrollY / scrollable) * 100))
      maxScrollDepthRef.current = Math.max(maxScrollDepthRef.current, depth)
    }
    const onScroll = () => {
      if (scrollFrame === null) scrollFrame = window.requestAnimationFrame(updateScrollDepth)
    }

    const sendExit = (event: PageTransitionEvent) => {
      // A BFCache pause or an ordinary same-site navigation is not an
      // abandoned visit. The next page view continues the same session.
      if (event.persisted || sameOriginNavigationRef.current || exitSentRef.current || isExcludedBrowser()) return
      exitSentRef.current = true
      updateScrollDepth()

      const context = getEventContext({ pageUrl: getCurrentPageUrl() })
      const payload: EventPayload = {
        ...context,
        eventType: 'session_exit',
        metadata: {
          durationMs: Math.max(0, Date.now() - sessionStartedAtRef.current),
          pageCount: pageCountRef.current,
          maxScrollDepth: maxScrollDepthRef.current,
          interactionCount: interactionCountRef.current,
          exitReason: 'pagehide',
        },
      }
      const body = JSON.stringify(payload)

      if (navigator.sendBeacon) {
        const queued = navigator.sendBeacon('/api/event', new Blob([body], { type: 'application/json' }))
        if (queued) return
      }

      void fetch('/api/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
        cache: 'no-store',
      }).catch(() => undefined)
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', sendExit)
    updateScrollDepth()

    return () => {
      window.removeEventListener('scroll', onScroll)
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame)
      window.removeEventListener('pagehide', sendExit)
    }
  }, [])

  return null
}
