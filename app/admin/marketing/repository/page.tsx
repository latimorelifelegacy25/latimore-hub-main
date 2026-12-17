import type { CSSProperties } from 'react'
import './repository.css'
import RepositoryApp from './_components/Dashboard'

export const metadata = {
  title: 'Content Repository | Latimore OS',
}

// Keep the typography available on builds without remote font CSS.
const fontStacks = {
  '--font-newsreader': 'Newsreader, Georgia, serif',
  '--font-hanken': '"Hanken Grotesk", system-ui, sans-serif',
  '--font-jbmono': '"JetBrains Mono", ui-monospace, monospace',
} as CSSProperties

export default function RepositoryPage() {
  return (
    <div style={fontStacks}>
      <RepositoryApp />
    </div>
  )
}
