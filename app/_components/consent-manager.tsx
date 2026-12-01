'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getConsent,
  hasDecided,
  setConsent,
  onConsentChange,
  OPEN_PRIVACY_EVENT,
  type ConsentState,
} from '@/lib/consent'

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void
    ttq?: { page?: (...args: unknown[]) => void; track?: (...args: unknown[]) => void }
  }
}

type Props = {
  metaPixelId: string
  tiktokPixelId: string
}

function injectMetaPixel(pixelId: string) {
  if (typeof window === 'undefined' || !pixelId) return
  const w = window as unknown as Record<string, unknown>
  if (w.fbq && (w.fbq as { loaded?: boolean }).loaded) return
  // Standard Meta stub: queues calls until fbevents.js loads, then replays them.
  if (typeof w.fbq !== 'function') {
    const stub = (...args: unknown[]) => {
      const s = stub as unknown as {
        callMethod?: (...a: unknown[]) => void
        queue: unknown[][]
      }
      if (s.callMethod) s.callMethod(...args)
      else s.queue.push(args)
    }
    ;(stub as unknown as { queue: unknown[][]; loaded: boolean }).queue = []
    ;(stub as unknown as { loaded: boolean }).loaded = true
    w.fbq = stub
  }
  const doc = window.document
  if (!doc.querySelector('script[data-ll-consent="marketing"][data-pixel="meta"]')) {
    const script = doc.createElement('script')
    script.async = true
    script.src = 'https://connect.facebook.net/en_US/fbevents.js'
    script.setAttribute('data-ll-consent', 'marketing')
    script.setAttribute('data-pixel', 'meta')
    const first = doc.getElementsByTagName('script')[0]
    first?.parentNode?.insertBefore(script, first)
  }
  try {
    window.fbq?.('init', pixelId)
    window.fbq?.('track', 'PageView')
  } catch {
    /* ignore */
  }
}

function injectTikTokPixel(pixelId: string) {
  if (typeof window === 'undefined' || !pixelId) return
  const doc = window.document
  if (doc.querySelector('script[data-ll-consent="marketing"][data-pixel="tiktok"]')) return
  const script = doc.createElement('script')
  script.async = true
  script.src = `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(pixelId)}&lib=ttq`
  script.setAttribute('data-ll-consent', 'marketing')
  script.setAttribute('data-pixel', 'tiktok')
  const first = doc.getElementsByTagName('script')[0]
  first?.parentNode?.insertBefore(script, first)
  try {
    ;(window as unknown as { ttq?: { page?: () => void } }).ttq?.page?.()
  } catch {
    /* ignore */
  }
}

const NAVY = '#000835'
const GOLD = '#E1B54B'

export default function ConsentManager({ metaPixelId, tiktokPixelId }: Props) {
  const [bannerVisible, setBannerVisible] = useState(false)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const [analytics, setAnalytics] = useState(true)
  const [marketing, setMarketing] = useState(false)
  const [savedFlash, setSavedFlash] = useState(false)
  const pixelsInjected = useRef(false)

  const applyMarketingPixels = useCallback(
    (state: ConsentState) => {
      if (state.marketing && !pixelsInjected.current) {
        pixelsInjected.current = true
        injectMetaPixel(metaPixelId)
        injectTikTokPixel(tiktokPixelId)
      }
    },
    [metaPixelId, tiktokPixelId],
  )

  useEffect(() => {
    const initial = getConsent()
    setAnalytics(initial.analytics)
    setMarketing(initial.marketing)
    if (!hasDecided()) {
      setBannerVisible(true)
    } else {
      applyMarketingPixels(initial)
    }
    const offChange = onConsentChange((next) => {
      setAnalytics(next.analytics)
      setMarketing(next.marketing)
      setBannerVisible(false)
      applyMarketingPixels(next)
    })
    const openPrefs = () => {
      const current = getConsent()
      setAnalytics(current.analytics)
      setMarketing(current.marketing)
      setPrefsOpen(true)
    }
    window.addEventListener(OPEN_PRIVACY_EVENT, openPrefs)
    return () => {
      offChange()
      window.removeEventListener(OPEN_PRIVACY_EVENT, openPrefs)
    }
  }, [applyMarketingPixels])

  const save = (next: { analytics: boolean; marketing: boolean }) => {
    setConsent(next)
    setPrefsOpen(false)
    setBannerVisible(false)
    setSavedFlash(true)
    window.setTimeout(() => setSavedFlash(false), 4000)
  }

  const acceptAll = () => save({ analytics: true, marketing: true })
  const essentialOnly = () => save({ analytics: false, marketing: false })

  return (
    <>
      {bannerVisible && !prefsOpen && (
        <div
          role="dialog"
          aria-live="polite"
          aria-label="Cookie and privacy choices"
          style={{
            position: 'fixed',
            left: 16,
            right: 16,
            bottom: 16,
            zIndex: 9999,
            maxWidth: 560,
            margin: '0 auto',
            background: '#ffffff',
            border: `2px solid ${NAVY}`,
            borderRadius: 12,
            boxShadow: '0 8px 32px rgba(0,8,53,0.25)',
            padding: '20px 22px',
          }}
        >
          <p style={{ margin: '0 0 8px', fontWeight: 700, color: NAVY, fontSize: 16 }}>
            Your privacy choices
          </p>
          <p style={{ margin: '0 0 14px', color: '#333', fontSize: 14, lineHeight: 1.55 }}>
            We measure site visits with Google Analytics so we know which pages visitors find
            useful. With your permission, we also use advertising pixels (Meta, TikTok) to
            measure our campaigns. Nothing advertising-related runs until you say yes, and you
            can change your mind anytime.
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={acceptAll}
              style={{
                background: NAVY,
                color: '#fff',
                border: `2px solid ${NAVY}`,
                borderRadius: 8,
                padding: '10px 18px',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: 14,
              }}
            >
              Accept all
            </button>
            <button
              type="button"
              onClick={essentialOnly}
              style={{
                background: '#fff',
                color: NAVY,
                border: `2px solid ${NAVY}`,
                borderRadius: 8,
                padding: '10px 18px',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: 14,
              }}
            >
              Essential only
            </button>
            <button
              type="button"
              onClick={() => setPrefsOpen(true)}
              style={{
                background: 'transparent',
                color: NAVY,
                border: 'none',
                borderRadius: 8,
                padding: '10px 12px',
                fontWeight: 600,
                cursor: 'pointer',
                fontSize: 14,
                textDecoration: 'underline',
              }}
            >
              Customize
            </button>
          </div>
        </div>
      )}

      {prefsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Privacy preferences"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            background: 'rgba(0,8,53,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
          onClick={() => setPrefsOpen(false)}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: 12,
              maxWidth: 480,
              width: '100%',
              padding: '26px 28px',
              borderTop: `6px solid ${GOLD}`,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <p style={{ margin: '0 0 6px', fontWeight: 800, color: NAVY, fontSize: 18 }}>
              Privacy preferences
            </p>
            <p style={{ margin: '0 0 18px', color: '#555', fontSize: 14, lineHeight: 1.55 }}>
              Choose what you&apos;re comfortable with. Your choice is saved on this device.
            </p>

            <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 16, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={analytics}
                onChange={(e) => setAnalytics(e.target.checked)}
                style={{ marginTop: 4, width: 18, height: 18, accentColor: NAVY }}
              />
              <span>
                <span style={{ display: 'block', fontWeight: 700, color: NAVY, fontSize: 14 }}>
                  Analytics
                </span>
                <span style={{ display: 'block', color: '#555', fontSize: 13, lineHeight: 1.5 }}>
                  Google Analytics — helps us understand which pages visitors find useful.
                  No ad targeting.
                </span>
              </span>
            </label>

            <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginBottom: 22, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={marketing}
                onChange={(e) => setMarketing(e.target.checked)}
                style={{ marginTop: 4, width: 18, height: 18, accentColor: NAVY }}
              />
              <span>
                <span style={{ display: 'block', fontWeight: 700, color: NAVY, fontSize: 14 }}>
                  Marketing
                </span>
                <span style={{ display: 'block', color: '#555', fontSize: 13, lineHeight: 1.5 }}>
                  Meta and TikTok pixels — lets us measure our ad campaigns and show
                  relevant ads. Off until you turn it on.
                </span>
              </span>
            </label>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setPrefsOpen(false)}
                style={{
                  background: 'transparent',
                  color: NAVY,
                  border: `2px solid ${NAVY}`,
                  borderRadius: 8,
                  padding: '10px 16px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => save({ analytics, marketing })}
                style={{
                  background: NAVY,
                  color: '#fff',
                  border: `2px solid ${NAVY}`,
                  borderRadius: 8,
                  padding: '10px 18px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: 14,
                }}
              >
                Save choices
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Persistent "Privacy choices" control — always available, bottom-left. */}
      <button
        type="button"
        onClick={() => {
          const current = getConsent()
          setAnalytics(current.analytics)
          setMarketing(current.marketing)
          setPrefsOpen(true)
        }}
        aria-label="Open privacy choices"
        style={{
          position: 'fixed',
          left: 14,
          bottom: 14,
          zIndex: 9998,
          background: 'rgba(255,255,255,0.92)',
          color: NAVY,
          border: `1px solid ${NAVY}`,
          borderRadius: 999,
          padding: '7px 14px',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
          boxShadow: '0 2px 10px rgba(0,8,53,0.15)',
        }}
      >
        Privacy choices
      </button>

      {savedFlash && (
        <div
          role="status"
          style={{
            position: 'fixed',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 70,
            zIndex: 10001,
            background: NAVY,
            color: '#fff',
            borderRadius: 8,
            padding: '10px 18px',
            fontSize: 13,
            fontWeight: 600,
            boxShadow: '0 4px 16px rgba(0,8,53,0.3)',
          }}
        >
          Privacy preferences saved.
        </div>
      )}
    </>
  )
}
