import { isAnalyticsAllowed } from '@/lib/consent'

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void
  }
}

/**
 * Consent-aware GA4 event helper. No-ops when the visitor opted out of
 * analytics in Privacy choices, or when gtag isn't loaded. Never throws —
 * analytics must never break the user experience.
 */
export function trackGA4Event(eventName: string, params?: Record<string, unknown>): void {
  if (typeof window === 'undefined') return
  try {
    if (!isAnalyticsAllowed()) return
    window.gtag?.('event', eventName, params ?? {})
  } catch {
    // Swallow analytics failures so UX is never blocked by measurement.
  }
}
