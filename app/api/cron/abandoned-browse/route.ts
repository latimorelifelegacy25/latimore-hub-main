export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireCronAuth } from '@/lib/ai/shared'
import { logger } from '@/lib/logger'
import { sendMail } from '@/lib/mailer'
import {
  findDueEnrollments,
  hasConvertedSince,
  isUnsubscribed,
  markTouchSent,
  cancelEnrollment,
  renderTouchEmail,
  unsubscribeUrlFor,
  type EnrollmentPayload,
  type EnrollmentRow,
} from '@/lib/hub/abandoned-browse-sequence'

const FROM = process.env.RESEND_FROM_EMAIL ?? process.env.OUTBOUND_FROM_EMAIL ?? 'Latimore Life & Legacy <onboarding@resend.dev>'

async function processEnrollment(row: EnrollmentRow): Promise<{ status: string; detail?: string }> {
  const payload = row.payload as EnrollmentPayload
  const touchIndex = payload.nextTouchIndex

  const contact = await prisma.contact.findUnique({
    where: { id: payload.contactId },
    select: { id: true, email: true, firstName: true },
  })

  if (!contact?.email) {
    await cancelEnrollment(row.id, payload, 'contact has no email')
    return { status: 'cancelled', detail: 'no email' }
  }
  if (await isUnsubscribed(contact.id)) {
    await cancelEnrollment(row.id, payload, 'contact unsubscribed')
    return { status: 'cancelled', detail: 'unsubscribed' }
  }
  const enrolledAt = new Date(payload.enrolledAt)
  if (await hasConvertedSince(contact.id, enrolledAt)) {
    await cancelEnrollment(row.id, payload, 'contact converted after enrollment')
    return { status: 'cancelled', detail: 'converted' }
  }

  const unsubscribeUrl = unsubscribeUrlFor(contact.id)
  const email = renderTouchEmail(touchIndex, {
    firstName: contact.firstName,
    productInterest: payload.productInterest,
    unsubscribeUrl,
  })

  const sendResult = await sendMail({
    to: contact.email,
    from: FROM,
    subject: email.subject,
    html: email.html,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  })

  await prisma.emailLog.create({
    data: {
      contactId: contact.id,
      toAddr: contact.email,
      fromAddr: FROM,
      subject: email.subject,
      template: `abandoned_browse_touch_${touchIndex + 1}`,
      status: sendResult.ok ? 'sent' : 'failed',
      providerId: sendResult.id ?? null,
      error: sendResult.ok ? null : (sendResult.error ?? 'unknown'),
    },
  })

  if (!sendResult.ok) {
    logger.warn(
      { enrollmentId: row.id, contactId: contact.id, touchIndex, error: sendResult.error },
      'Abandoned-browse touch failed to send',
    )
    return { status: 'failed', detail: sendResult.error }
  }

  await markTouchSent(row.id, payload, touchIndex, sendResult.id ?? null)
  logger.info(
    { enrollmentId: row.id, contactId: contact.id, touchIndex, providerId: sendResult.id },
    'Abandoned-browse touch sent',
  )
  return { status: 'sent' }
}

export async function GET(req: NextRequest) {
  const authError = requireCronAuth(req)
  if (authError) return authError

  try {
    const due = await findDueEnrollments(25)
    if (due.length === 0) {
      return NextResponse.json({ ok: true, due: 0 })
    }

    const results: Array<{ enrollmentId: string; contactId: string | null; status: string; detail?: string }> = []
    for (const row of due) {
      try {
        const outcome = await processEnrollment(row)
        results.push({ enrollmentId: row.id, contactId: row.contactId, ...outcome })
      } catch (error) {
        logger.error(
          { err: error instanceof Error ? error.message : String(error), enrollmentId: row.id },
          'Abandoned-browse enrollment processing failed',
        )
        results.push({ enrollmentId: row.id, contactId: row.contactId, status: 'error' })
      }
    }

    const sent = results.filter((r) => r.status === 'sent').length
    return NextResponse.json({ ok: true, due: due.length, sent, results })
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      'Abandoned-browse cron failed',
    )
    return NextResponse.json({ ok: false, error: 'Internal server error' }, { status: 500 })
  }
}
