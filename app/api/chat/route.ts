import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  createRateLimitResponse,
  getClientIp,
  isRateLimited,
} from '@/lib/rate-limit'
import { logger } from '@/lib/logger'
import { booking, guideTopic, site, steps } from '@/components/legacyGuide'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_REQUEST_BYTES = 10_000

const ALLOWED_CHAT_ORIGINS = new Set([
  'https://www.latimorelifelegacy.com',
  'https://latimorelifelegacy.com',
  'https://lifeandlegacy.vercel.app',
  ...(process.env.NODE_ENV === 'development'
    ? ['http://localhost:3000', 'http://localhost:3001']
    : []),
])

const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().trim().min(1).max(1200),
})

const ChatRequestSchema = z.object({
  messages: z.array(ChatMessageSchema).min(1).max(12),
})

function jsonReply(reply: string, init?: ResponseInit) {
  return NextResponse.json(
    { reply },
    {
      ...init,
      headers: {
        'Cache-Control': 'no-store',
        ...(init?.headers ?? {}),
      },
    },
  )
}

function getContentLength(req: NextRequest) {
  const value = Number(req.headers.get('content-length'))
  return Number.isFinite(value) && value > 0 ? value : null
}

function getOriginFromReferer(referer: string | null) {
  if (!referer) return null
  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

function isAllowedChatOrigin(req: NextRequest) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') {
    return false
  }

  const origin = req.headers.get('origin') ?? getOriginFromReferer(req.headers.get('referer'))
  if (!origin) return true
  return ALLOWED_CHAT_ORIGINS.has(origin)
}

export async function POST(req: NextRequest) {
  if (!isAllowedChatOrigin(req)) {
    return jsonReply('This chat can only be used from the Latimore Life & Legacy website.', {
      status: 403,
    })
  }

  const contentLength = getContentLength(req)
  if (contentLength && contentLength > MAX_REQUEST_BYTES) {
    return jsonReply('Please send a shorter message and try again.', { status: 413 })
  }

  const clientKey = getClientIp(req)
  if (await isRateLimited(req, 'chat', clientKey)) {
    return createRateLimitResponse('chat', {
      reply: 'You’re sending messages too quickly. Please wait a minute and try again.',
    })
  }

  try {
    const json = await req.json()
    const parsed = ChatRequestSchema.safeParse(json)

    if (!parsed.success) {
      return jsonReply('Please send a shorter message and try again.', { status: 400 })
    }

    const latestUserMessage = [...parsed.data.messages].reverse().find(message => message.role === 'user')

    if (!latestUserMessage) {
      return jsonReply('Please send a message to start the chat.', { status: 400 })
    }

    // Compatibility for clients with an older cached widget. Never call a model.
    const topic = guideTopic(latestUserMessage.content)
    const item = steps[topic]
    const link = item.resource ? site + item.resource[1] : booking
    return jsonReply(item.answer + ' ' + link)
  } catch (error) {
    logger.error({ error }, '[chat] request failed')
    return jsonReply(
      'Sorry, chat is having trouble right now. Please call 570-900-1977 or email jackson1989@latimorelegacy.com.',
      { status: 500 },
    )
  }
}
