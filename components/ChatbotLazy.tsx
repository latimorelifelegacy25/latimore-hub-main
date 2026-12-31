'use client'

import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'

const Chatbot = dynamic(() => import('@/components/Chatbot'), { ssr: false })

export default function ChatbotLazy() {
  const path = usePathname()
  const [standalone, setStandalone] = useState(false)
  useEffect(() => setStandalone(window.self === window.top), [])
  if (!standalone || /^\/(admin|crm|dashboard|login|os|composer)(\/|$)/.test(path ?? '')) return null
  return <Chatbot />
}
