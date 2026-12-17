'use client'

import Link from 'next/link'

export default function CoverageChecklist() {
  return (
    <section aria-labelledby="coverage-checklist" className="border-b border-[#e7dfd0] bg-[#f8f5ef] px-5 py-10 text-[#0E1A2B] sm:py-14">
      <div className="mx-auto grid max-w-[1100px] items-center gap-5 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="mb-2 text-sm font-semibold uppercase tracking-widest">Free family resource</p>
          <h2 id="coverage-checklist" className="mb-3 text-2xl font-bold sm:text-3xl">Family Coverage Checklist</h2>
          <p className="max-w-[60ch] text-base leading-relaxed text-[#475467]">Take stock of the coverage you already have, the bills your household would still need to pay, and the questions worth asking before you buy. No email or signup required.</p>
        </div>
        <div className="flex flex-col items-start gap-3 sm:items-center">
          <a href="/resources/family-coverage-checklist.pdf" download
            onClick={() => {
              try { window.gtag?.('event', 'coverage_checklist_click', { resource: 'family_coverage_checklist' }) } catch {}
            }}
            className="inline-flex min-h-12 items-center rounded-full bg-[#C9A25F] px-6 py-3 font-bold text-[#0E1A2B] hover:bg-[#e5c882]">
            Download the checklist (PDF)
          </a>
          <Link href="/contact" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">Have a question? Contact Jackson</Link>
        </div>
      </div>
    </section>
  )
}
