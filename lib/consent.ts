// Cookie/tracking consent state for the public site.
//
// Policy (documented choice):
// - Analytics (Google Analytics / GA4): ON by default. This is first-party
//   measurement of Jackson's own site — which pages visitors find useful —
//   not ad targeting. Visitors can opt out anytime via "Privacy choices".
// - Marketing (Meta pixel, TikTok pixel, Conversions API): strictly OPT-IN.
//   Nothing marketing-related loads or fires until the visitor accepts.
//
// The choice persists in localStorage under CONSENT_KEY. Components read it
// via hasMarketingConsent() / isAnalyticsAllowed() and subscribe via
// onConsentChange() (backed by a window CustomEvent) so a mid-session choice
// change takes effect without a reload.

export type ConsentState = {
  analytics: boolean
  marketing: boolean
  decidedAt: string | null
}

export const CONSENT_KEY = 'll_cookie_consent'
export const CONSENT_CHANGE_EVENT = 'll:consent-change'
export const OPEN_PRIVACY_EVENT = 'll:open-privacy'

const DEFAULT_STATE: ConsentState = {
  analytics: true,
  marketing: false,
  decidedAt: null,
}

function readStored(): ConsentState | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ConsentState>
    return {
      analytics: typeof parsed.analytics === 'boolean' ? parsed.analytics : DEFAULT_STATE.analytics,
      marketing: typeof parsed.marketing === 'boolean' ? parsed.marketing : DEFAULT_STATE.marketing,
      decidedAt: typeof parsed.decidedAt === 'string' ? parsed.decidedAt : null,
    }
  } catch {
    return null
  }
}

export function getConsent(): ConsentState {
  return readStored() ?? { ...DEFAULT_STATE }
}

/** True once the visitor has made any choice (banner no longer shows). */
export function hasDecided(): boolean {
  const stored = readStored()
  return stored?.decidedAt != null
}

export function hasMarketingConsent(): boolean {
  return getConsent().marketing
}

export function isAnalyticsAllowed(): boolean {
  return getConsent().analytics
}

export function setConsent(next: { analytics: boolean; marketing: boolean }): ConsentState {
  const state: ConsentState = {
    analytics: next.analytics,
    marketing: next.marketing,
    decidedAt: new Date().toISOString(),
  }
  try {
    window.localStorage.setItem(CONSENT_KEY, JSON.stringify(state))
  } catch {
    // Storage failures must never break the page; in-memory default applies.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ConsentState>(CONSENT_CHANGE_EVENT, { detail: state }))
  }
  return state
}

export function onConsentChange(callback: (state: ConsentState) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: Event) => {
    callback((event as CustomEvent<ConsentState>).detail ?? getConsent())
  }
  window.addEventListener(CONSENT_CHANGE_EVENT, handler)
  return () => window.removeEventListener(CONSENT_CHANGE_EVENT, handler)
}

/** Opens the privacy-preferences modal rendered by <ConsentManager/>. */
export function openPrivacyChoices(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(OPEN_PRIVACY_EVENT))
}
