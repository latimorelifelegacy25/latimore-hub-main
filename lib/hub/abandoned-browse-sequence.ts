import crypto from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { logger } from '@/lib/logger'

// Abandoned-browse follow-up sequence: 3 automated email touches after an
// identified visitor (intent score >= 20) leaves the site without converting.
// Enrollment rides on the existing session_exit -> follow-up-task pipeline in
// lib/hub/visitor-intent.ts, so the 24h task cooldown applies to the sequence
// too. State lives in SystemEvent rows (no migration needed); a hourly cron
// (app/api/cron/abandoned-browse) sends due touches via lib/mailer.ts.
//
// Every touch checks stop conditions first: unsubscribe, missing email, or a
// conversion event (lead_submitted / form_submit / appointment_booked) after
// enrollment. CAN-SPAM: each email carries a signed one-click unsubscribe
// link plus the business postal address.

export const ENROLLED_EVENT_TYPE = 'sequence.abandoned_browse.enrolled'
export const UNSUBSCRIBED_EVENT_TYPE = 'contact.unsubscribed'

export const TOUCH_DELAYS_MS = [
  60 * 60 * 1000, // touch 1: +1h
  24 * 60 * 60 * 1000, // touch 2: +24h
  72 * 60 * 60 * 1000, // touch 3: +72h
]

export type TouchSent = {
  index: number
  sentAt: string
  providerId: string | null
}

export type EnrollmentPayload = {
  status: 'active' | 'completed' | 'cancelled'
  contactId: string
  visitorId: string | null
  productInterest: string | null
  pageUrl: string | null
  score: number
  enrolledAt: string
  touchesSent: TouchSent[]
  nextTouchIndex: number
  nextTouchAt: string | null
  cancelReason?: string | null
}

export type EnrollmentRow = {
  id: string
  contactId: string | null
  createdAt: Date
  payload: EnrollmentPayload
}

const PRODUCT_LABELS: Record<string, string> = {
  Mortgage_Protection: 'mortgage protection',
  Final_Expense: 'final expense coverage',
  Term_Life: 'term life insurance',
  Whole_Life: 'whole life insurance',
  Child_Whole_Life: 'whole life for your child',
  Accident: 'accident coverage',
  Critical_Illness: 'critical illness coverage',
  IUL: 'indexed universal life',
  Annuity: 'annuities',
  Retirement: 'retirement income planning',
  Business: 'business protection',
}

const PRODUCT_ONE_LINERS: Record<string, string> = {
  Mortgage_Protection:
    "mortgage protection isn't the same as the insurance your lender mentions — one protects the bank, the other protects your family.",
  Final_Expense:
    "final expense isn't about building wealth — it's about not leaving a bill behind for the people you love.",
  Term_Life:
    'term life gives you the most coverage per dollar, but the length of the term you pick matters more than most people think.',
  Whole_Life:
    "whole life builds cash value, but it's the slowest, most expensive way to get lifelong coverage — know the tradeoff going in.",
  Child_Whole_Life:
    'coverage for a child is really about locking in insurability early — the death benefit is secondary.',
  Accident: 'accident coverage pays cash when the unexpected happens — but read what counts as an "accident" first.',
  Critical_Illness:
    'critical illness pays a lump sum on diagnosis — the list of covered conditions is the whole ballgame.',
  IUL: 'indexed universal life ties growth to a market index with caps and floors — the illustration is a projection, not a promise.',
  Annuity:
    'annuities trade liquidity for guarantees — the right one depends entirely on when you need the income.',
  Retirement:
    'retirement income is a math problem first: how much, for how long, and what happens if the market disagrees.',
  Business:
    'business protection is about continuity — what happens to the business if you or a key person is suddenly out.',
}

const DEFAULT_PRODUCT_LABEL = 'life insurance and retirement planning'
const DEFAULT_ONE_LINER =
  'the biggest mistake is buying before you understand what problem the product actually solves.'

export function productLabel(productInterest: string | null | undefined): string {
  if (!productInterest) return DEFAULT_PRODUCT_LABEL
  return PRODUCT_LABELS[productInterest] ?? DEFAULT_PRODUCT_LABEL
}

function productOneLiner(productInterest: string | null | undefined): string {
  if (!productInterest) return DEFAULT_ONE_LINER
  return PRODUCT_ONE_LINERS[productInterest] ?? DEFAULT_ONE_LINER
}

function unsubscribeSecret(): string {
  return process.env.UNSUBSCRIBE_SECRET ?? process.env.CRON_SECRET ?? 'dev-only-unsubscribe-secret'
}

export function signUnsubscribeToken(contactId: string): string {
  const sig = crypto.createHmac('sha256', unsubscribeSecret()).update(contactId).digest('hex')
  return `${contactId}.${sig}`
}

export function verifyUnsubscribeToken(token: string): string | null {
  const dot = token.lastIndexOf('.')
  if (dot <= 0) return null
  const contactId = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  const expected = crypto.createHmac('sha256', unsubscribeSecret()).update(contactId).digest('hex')
  if (sig.length !== expected.length) return null
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  return contactId
}

export function unsubscribeUrlFor(contactId: string): string {
  const base = (process.env.UNSUBSCRIBE_BASE_URL ?? 'https://hub.latimorelifelegacy.com').replace(/\/$/, '')
  return `${base}/api/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(contactId))}`
}

export async function isUnsubscribed(contactId: string): Promise<boolean> {
  const row = await prisma.systemEvent.findFirst({
    where: { type: UNSUBSCRIBED_EVENT_TYPE, contactId },
    select: { id: true },
  })
  return Boolean(row)
}

export async function recordUnsubscribe(contactId: string, reason: string | null): Promise<void> {
  const already = await isUnsubscribed(contactId)
  if (!already) {
    await prisma.systemEvent.create({
      data: {
        type: UNSUBSCRIBED_EVENT_TYPE,
        contactId,
        payload: { reason: reason ?? 'one-click unsubscribe', at: new Date().toISOString() },
      },
    })
  }
  // Cancel any active sequence enrollments for this contact.
  const active = await prisma.$queryRaw<Array<{ id: string; payload: unknown }>>`
    SELECT id, payload
    FROM "SystemEvent"
    WHERE type = ${ENROLLED_EVENT_TYPE}
      AND "contactId" = ${contactId}
      AND (payload->>'status') = 'active'
  `
  for (const row of active) {
    const payload = row.payload as EnrollmentPayload
    await prisma.systemEvent.update({
      where: { id: row.id },
      data: {
        payload: {
          ...payload,
          status: 'cancelled',
          cancelReason: 'contact unsubscribed',
          nextTouchAt: null,
        },
      },
    })
  }
  logger.info({ contactId, cancelledEnrollments: active.length }, 'Contact unsubscribed; sequences cancelled')
}

export async function hasActiveEnrollment(contactId: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM "SystemEvent"
    WHERE type = ${ENROLLED_EVENT_TYPE}
      AND "contactId" = ${contactId}
      AND (payload->>'status') = 'active'
    LIMIT 1
  `
  return rows.length > 0
}

export async function enrollAbandonedBrowseSequence(input: {
  visitorId: string
  contactId: string
  score: number
  productInterest?: string | null
  pageUrl?: string | null
}): Promise<string | null> {
  const contact = await prisma.contact.findUnique({
    where: { id: input.contactId },
    select: { id: true, email: true, firstName: true },
  })
  if (!contact?.email) {
    logger.info({ contactId: input.contactId }, 'Skipping browse-sequence enrollment: no email on contact')
    return null
  }
  if (await isUnsubscribed(input.contactId)) {
    logger.info({ contactId: input.contactId }, 'Skipping browse-sequence enrollment: contact unsubscribed')
    return null
  }
  if (await hasActiveEnrollment(input.contactId)) {
    logger.info({ contactId: input.contactId }, 'Skipping browse-sequence enrollment: active enrollment exists')
    return null
  }

  const enrolledAt = new Date()
  const payload: EnrollmentPayload = {
    status: 'active',
    contactId: input.contactId,
    visitorId: input.visitorId,
    productInterest: input.productInterest ?? null,
    pageUrl: input.pageUrl ?? null,
    score: input.score,
    enrolledAt: enrolledAt.toISOString(),
    touchesSent: [],
    nextTouchIndex: 0,
    nextTouchAt: new Date(enrolledAt.getTime() + TOUCH_DELAYS_MS[0]).toISOString(),
  }

  const event = await prisma.systemEvent.create({
    data: {
      type: ENROLLED_EVENT_TYPE,
      contactId: input.contactId,
      leadSessionId: input.visitorId,
      payload: payload as unknown as Record<string, unknown>,
    },
  })
  logger.info(
    { enrollmentId: event.id, contactId: input.contactId, score: input.score },
    'Enrolled contact in abandoned-browse sequence',
  )
  return event.id
}

export function findDueEnrollments(limit = 25): Promise<EnrollmentRow[]> {
  return prisma.$queryRaw<EnrollmentRow[]>`
    SELECT id, "contactId", "createdAt", payload
    FROM "SystemEvent"
    WHERE type = ${ENROLLED_EVENT_TYPE}
      AND (payload->>'status') = 'active'
      AND (payload->>'nextTouchAt')::timestamptz <= now()
    ORDER BY "createdAt" ASC
    LIMIT ${limit}
  `
}

export async function hasConvertedSince(contactId: string, since: Date): Promise<boolean> {
  const row = await prisma.event.findFirst({
    where: {
      contactId,
      eventType: { in: ['lead_submitted', 'form_submit', 'appointment_booked'] },
      occurredAt: { gt: since },
    },
    select: { id: true },
  })
  return Boolean(row)
}

export async function markTouchSent(
  enrollmentId: string,
  payload: EnrollmentPayload,
  touchIndex: number,
  providerId: string | null,
): Promise<void> {
  const touchesSent = [...payload.touchesSent, { index: touchIndex, sentAt: new Date().toISOString(), providerId }]
  const nextTouchIndex = touchIndex + 1
  const done = nextTouchIndex >= TOUCH_DELAYS_MS.length
  await prisma.systemEvent.update({
    where: { id: enrollmentId },
    data: {
      payload: {
        ...payload,
        touchesSent,
        nextTouchIndex,
        nextTouchAt: done ? null : new Date(Date.now() + TOUCH_DELAYS_MS[nextTouchIndex]).toISOString(),
        status: done ? 'completed' : 'active',
      },
    },
  })
}

export async function cancelEnrollment(enrollmentId: string, payload: EnrollmentPayload, reason: string): Promise<void> {
  await prisma.systemEvent.update({
    where: { id: enrollmentId },
    data: {
      payload: { ...payload, status: 'cancelled', cancelReason: reason, nextTouchAt: null },
    },
  })
}

export type TouchEmail = { subject: string; html: string; text: string }

const EMAIL_FOOTER_HTML = (unsubscribeUrl: string) => `
  <p style="font-size:12px;color:#888;margin-top:28px;border-top:1px solid #eee;padding-top:16px;">
    Latimore Life &amp; Legacy LLC · 1544 Route 61 Hwy S, Ste 6104, Pottsville, PA 17901 · (570) 900-1977<br/>
    <a href="${unsubscribeUrl}" style="color:#888;">Unsubscribe</a> from these follow-up emails.
  </p>`

const EMAIL_FOOTER_TEXT = (unsubscribeUrl: string) =>
  `\n\n--\nLatimore Life & Legacy LLC | 1544 Route 61 Hwy S, Ste 6104, Pottsville, PA 17901 | (570) 900-1977\nUnsubscribe from these follow-up emails: ${unsubscribeUrl}`

const SIGNATURE_HTML = `
  <p>— Jackson<br/>
  <span style="color:#666;">Jackson M. Latimore Sr., MBA, MPA<br/>Latimore Life &amp; Legacy LLC · (570) 900-1977</span></p>`

const SIGNATURE_TEXT = `\n\n— Jackson\nJackson M. Latimore Sr., MBA, MPA\nLatimore Life & Legacy LLC | (570) 900-1977`

export function renderTouchEmail(
  touchIndex: number,
  input: { firstName: string | null; productInterest: string | null; unsubscribeUrl: string },
): TouchEmail {
  const name = input.firstName?.trim() ? ` ${input.firstName.trim()}` : ''
  const label = productLabel(input.productInterest)
  const oneLiner = productOneLiner(input.productInterest)
  const footerHtml = EMAIL_FOOTER_HTML(input.unsubscribeUrl)
  const footerText = EMAIL_FOOTER_TEXT(input.unsubscribeUrl)

  if (touchIndex === 0) {
    const subject = `Still thinking about ${label}?`
    const text =
      `Hi${name},\n\nI noticed you were looking at ${label} information on latimorelifelegacy.com earlier. No pitch here — most people just want straight answers before they talk to anyone.\n\nThe one thing I'd want you to know: ${oneLiner}\n\nIf a question comes up, just reply to this email. I read every one.` +
      SIGNATURE_TEXT +
      footerText
    const html = `<p>Hi${name},</p>
      <p>I noticed you were looking at ${label} information on latimorelifelegacy.com earlier. No pitch here — most people just want straight answers before they talk to anyone.</p>
      <p>The one thing I'd want you to know: ${oneLiner}</p>
      <p>If a question comes up, just reply to this email. I read every one.</p>${SIGNATURE_HTML}${footerHtml}`
    return { subject, html, text }
  }

  if (touchIndex === 1) {
    const subject = `3 questions to ask before you buy ${label}`
    const text =
      `Hi${name},\n\nQuick educational note — whether you ever talk to me or not, get these three questions answered in plain English before you buy ${label}:\n\n1. What exact problem does this solve for my family — and what does it NOT cover?\n2. What's the total cost over the time I'll hold it — not just the monthly number?\n3. What happens if my situation changes — can this adapt?\n\nAnswer those and you'll be ahead of most buyers. Happy to walk through them with you — just reply.` +
      SIGNATURE_TEXT +
      footerText
    const html = `<p>Hi${name},</p>
      <p>Quick educational note — whether you ever talk to me or not, get these three questions answered in plain English before you buy ${label}:</p>
      <ol>
        <li>What exact problem does this solve for my family — and what does it NOT cover?</li>
        <li>What's the total cost over the time I'll hold it — not just the monthly number?</li>
        <li>What happens if my situation changes — can this adapt?</li>
      </ol>
      <p>Answer those and you'll be ahead of most buyers. Happy to walk through them with you — just reply.</p>${SIGNATURE_HTML}${footerHtml}`
    return { subject, html, text }
  }

  const subject = `A free 15-minute review — no pressure, ever`
  const text =
    `Hi${name},\n\nLast note from me on this. If you'd like a second set of eyes on ${label} — what you have, what you're considering, or whether you even need it — I'll give you 15 minutes and a straight answer.\n\nNo pressure, no obligation. Just reply to this email or call/text (570) 900-1977.` +
    SIGNATURE_TEXT +
    footerText
  const html = `<p>Hi${name},</p>
    <p>Last note from me on this. If you'd like a second set of eyes on ${label} — what you have, what you're considering, or whether you even need it — I'll give you 15 minutes and a straight answer.</p>
    <p>No pressure, no obligation. Just reply to this email or call/text (570) 900-1977.</p>${SIGNATURE_HTML}${footerHtml}`
  return { subject, html, text }
}
