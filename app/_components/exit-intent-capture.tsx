'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { getEventContext } from '@/lib/lead'

const SHOWN_KEY = 'll_exit_intent_shown'
const LEAD_SUBMITTED_KEY = 'll_lead_submitted'
const MIN_SECONDS_BEFORE_SHOW = 20
// Touch fallback: show after 45s with real engagement when the visitor
// scrolls up fast (the mobile "I'm leaving" gesture).
const TOUCH_MIN_SECONDS = 45
const TOUCH_MIN_SCROLL_DEPTH = 40
const TOUCH_UP_SCROLL_PX = 300
const TOUCH_UP_SCROLL_WINDOW_MS = 1200

function isExcludedBrowser(): boolean {
  if (typeof window === 'undefined') return true
  if (navigator.webdriver) return true
  return /(?:^|;\s*)ll_internal=1(?:;|$)/.test(document.cookie)
}

function isTargetPath(pathname: string | null): boolean {
  if (!pathname) return false
  const lower = pathname.toLowerCase()
  return lower.startsWith('/pahs') || lower.includes('quote')
}

export default function ExitIntentCapture() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const [errorMessage, setErrorMessage] = useState('')
  const shownRef = useRef(false)
  const mountedAtRef = useRef(0)
  const maxScrollDepthRef = useRef(0)
  const lastScrollYRef = useRef(0)
  const lastScrollTimeRef = useRef(0)
  const emailInputRef = useRef<HTMLInputElement | null>(null)

  const markShown = useCallback(() => {
    shownRef.current = true
    try {
      sessionStorage.setItem(SHOWN_KEY, '1')
    } catch {
      // sessionStorage unavailable — the in-memory ref still guards this mount.
    }
  }, [])

  const tryShow = useCallback(() => {
    if (shownRef.current || open) return
    if (isExcludedBrowser()) return
    try {
      if (sessionStorage.getItem(SHOWN_KEY) === '1') return
      if (sessionStorage.getItem(LEAD_SUBMITTED_KEY) === '1') return
    } catch {
      // Ignore storage errors and fall back to the in-memory guard.
    }
    if (Date.now() - mountedAtRef.current < MIN_SECONDS_BEFORE_SHOW * 1000) return
    markShown()
    setOpen(true)
  }, [markShown, open])

  useEffect(() => {
    if (!isTargetPath(pathname)) return
    mountedAtRef.current = Date.now()
    lastScrollTimeRef.current = Date.now()

    const canHover =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(hover: hover)').matches

    const handleMouseOut = (event: MouseEvent) => {
      // Classic desktop exit intent: the cursor leaves through the top chrome.
      if (event.relatedTarget) return
      if (event.clientY > 0) return
      tryShow()
    }

    const handleScroll = () => {
      const now = Date.now()
      const y = window.scrollY
      const scrollable = Math.max(document.documentElement.scrollHeight - window.innerHeight, 0)
      const depth = scrollable === 0 ? 100 : Math.min(100, Math.round((y / scrollable) * 100))
      maxScrollDepthRef.current = Math.max(maxScrollDepthRef.current, depth)

      if (!canHover) {
        const scrolledUp = lastScrollYRef.current - y
        const elapsed = now - lastScrollTimeRef.current
        if (
          scrolledUp >= TOUCH_UP_SCROLL_PX &&
          elapsed <= TOUCH_UP_SCROLL_WINDOW_MS &&
          maxScrollDepthRef.current >= TOUCH_MIN_SCROLL_DEPTH &&
          now - mountedAtRef.current >= TOUCH_MIN_SECONDS * 1000
        ) {
          tryShow()
        }
      }

      lastScrollYRef.current = y
      lastScrollTimeRef.current = now
    }

    document.addEventListener('mouseout', handleMouseOut)
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => {
      document.removeEventListener('mouseout', handleMouseOut)
      window.removeEventListener('scroll', handleScroll)
    }
  }, [pathname, tryShow])

  useEffect(() => {
    if (!open) return
    emailInputRef.current?.focus()
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [open ])

  if (!open) return null

  const isPahs = (pathname ?? '').toLowerCase().startsWith('/pahs')
  const headline = isPahs ? 'Still deciding?' : 'Before you go…'
  const subcopy = isPahs
    ? 'Leave your email and Jackson will send the free PAHS protection checklist for Coal Region families. Education first — no pressure, ever.'
    : 'Leave your email for a free, no-pressure protection review with Jackson. Education first — no pressure, ever.'

  const close = () => setOpen(false)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setErrorMessage('Please enter a valid email address.')
      setStatus('error')
      return
    }
    setStatus('sending')
    setErrorMessage('')

    const context = getEventContext()
    try {
      const response = await fetch('/api/lead', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: trimmed,
          leadSessionId: context.leadSessionId,
          source: context.source,
          medium: context.medium,
          campaign: context.campaign,
          term: context.term,
          content: context.content,
          referrer: context.referrer,
          landingPage: context.pageUrl,
          metadata: {
            placement: 'exit_intent',
            pageUrl: context.pageUrl,
          },
        }),
        cache: 'no-store',
      })
      const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (!response.ok || !result?.ok) {
        throw new Error(result?.error || 'Something went wrong. Please try again.')
      }
      setStatus('done')
      try {
        sessionStorage.setItem(LEAD_SUBMITTED_KEY, '1')
      } catch {
        // Non-fatal; the modal already converted.
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
      setStatus('error')
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="exit-intent-title"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        backgroundColor: 'rgba(0, 8, 53, 0.72)',
      }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 440,
          borderRadius: 16,
          backgroundColor: '#ffffff',
          borderTop: '6px solid #E1B54B',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.35)',
          padding: '32px 28px',
          fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
          color: '#333333',
          position: 'relative',
        }}
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: '1px solid #e5e5e5',
            background: '#fff',
            color: '#2C3E50',
            fontSize: 18,
            lineHeight: 1,
            cursor: 'pointer',
          }}
        >
          ×
        </button>

        {status === 'done' ? (
          <div style={{ textAlign: 'center' }}>
            <h2 id="exit-intent-title" style={{ color: '#000835', margin: '0 0 12px', fontSize: 24 }}>
              You&apos;re on the list.
            </h2>
            <p style={{ margin: 0, lineHeight: 1.6 }}>
              Thanks — Jackson will follow up personally. Protecting today, securing tomorrow.
            </p>
          </div>
        ) : (
          <>
            <p style={{ margin: '0 0 6px', fontSize: 12, letterSpacing: 2, color: '#B3893A', fontWeight: 700 }}>
              LATIMORE LIFE &amp; LEGACY
            </p>
            <h2 id="exit-intent-title" style={{ color: '#000835', margin: '0 0 10px', fontSize: 26, lineHeight: 1.25 }}>
              {headline}
            </h2>
            <p style={{ margin: '0 0 20px', lineHeight: 1.6 }}>{subcopy}</p>
            <form onSubmit={submit}>
              <label
                htmlFor="exit-intent-email"
                style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#2C3E50', marginBottom: 8 }}
              >
                Email address
              </label>
              <input
                ref={emailInputRef}
                id="exit-intent-email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={status === 'sending'}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '12px 14px',
                  fontSize: 16,
                  borderRadius: 8,
                  border: '1px solid #c9c9c9',
                  marginBottom: 12,
                }}
              />
              {status === 'error' && errorMessage ? (
                <p role="alert" style={{ color: '#a33', fontSize: 13, margin: '0 0 12px' }}>
                  {errorMessage}
                </p>
              ) : null}
              <button
                type="submit"
                disabled={status === 'sending'}
                style={{
                  width: '100%',
                  padding: '14px',
                  fontSize: 16,
                  fontWeight: 700,
                  borderRadius: 8,
                  border: 'none',
                  cursor: status === 'sending' ? 'wait' : 'pointer',
                  backgroundColor: '#000835',
                  color: '#E1B54B',
                  opacity: status === 'sending' ? 0.7 : 1,
                }}
              >
                {status === 'sending' ? 'Sending…' : 'Send it over'}
              </button>
              <p style={{ fontSize: 12, color: '#777', margin: '12px 0 0', lineHeight: 1.5 }}>
                We&apos;ll only use your email to follow up on this request. No spam, no sharing.
              </p>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
