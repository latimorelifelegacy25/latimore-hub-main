export const dynamic = 'force-dynamic'

import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { verifyUnsubscribeToken, recordUnsubscribe } from '@/lib/hub/abandoned-browse-sequence'

function confirmationPage(message: string, ok: boolean): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Email preferences — Latimore Life &amp; Legacy</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #f7f5ef; color: #333; margin: 0; padding: 48px 20px; }
    .card { max-width: 520px; margin: 0 auto; background: #fff; border-radius: 12px; padding: 36px; box-shadow: 0 2px 12px rgba(0,8,53,.08); border-top: 6px solid ${ok ? '#000835' : '#B3893A'}; }
    h1 { color: #000835; font-size: 22px; margin: 0 0 12px; }
    p { line-height: 1.6; font-size: 15px; }
    .brand { color: #B3893A; font-weight: 700; letter-spacing: .04em; font-size: 12px; text-transform: uppercase; margin-bottom: 16px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">Latimore Life &amp; Legacy</div>
    <h1>${ok ? 'You are unsubscribed' : 'Link not recognized'}</h1>
    <p>${message}</p>
    <p style="font-size:13px;color:#888;">Questions? Call or text (570) 900-1977.</p>
  </div>
</body>
</html>`
}

// One-click unsubscribe (RFC 8058 style): the link in each follow-up email
// carries a signed token. No login required; the token itself is the proof.
export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') ?? ''

  const contactId = verifyUnsubscribeToken(token)
  if (!contactId) {
    return new NextResponse(
      confirmationPage(
        'This unsubscribe link is invalid or has expired. If you keep getting emails you do not want, reply to any of them or call (570) 900-1977 and we will take care of it.',
        false,
      ),
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  }

  try {
    await recordUnsubscribe(contactId, 'one-click unsubscribe link')
  } catch (error) {
    logger.error(
      { err: error instanceof Error ? error.message : String(error), contactId },
      'Unsubscribe recording failed',
    )
    return new NextResponse(
      confirmationPage(
        'Something went wrong on our end. Please reply to any email from us or call (570) 900-1977 and we will remove you right away.',
        false,
      ),
      { status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  }

  return new NextResponse(
    confirmationPage(
      'You will no longer receive follow-up emails from Latimore Life &amp; Legacy. If this was a mistake, just reply to any of our emails and we will add you back.',
      true,
    ),
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  )
}
