import type { CSSProperties } from 'react'
import { Hanken_Grotesk, JetBrains_Mono } from 'next/font/google'
import './repository.css'
import RepositoryApp from './_components/Dashboard'

export const metadata = {
  title: 'Content Repository | Latimore OS',
}

const hanken = Hanken_Grotesk({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-hanken' })
const jbmono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-jbmono' })

export default function RepositoryPage() {
  return (
    <div
      className={`${hanken.variable} ${jbmono.variable}`}
      style={{ '--font-newsreader': 'Newsreader, Georgia, serif' } as CSSProperties}
    >
      <RepositoryApp />
    </div>
  )
}
