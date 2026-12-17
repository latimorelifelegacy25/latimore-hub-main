import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

export const dynamic = 'force-static'

export async function GET() {
  const doc = await PDFDocument.create()
  doc.setTitle('Family Coverage Checklist')
  doc.setAuthor('Latimore Life & Legacy LLC')
  doc.setLanguage('en-US')
  const page = doc.addPage([612, 792])
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const serif = await doc.embedFont(StandardFonts.TimesRomanBold)
  const navy = rgb(0.055, 0.102, 0.169)
  const gold = rgb(0.79, 0.64, 0.37)
  const white = rgb(1, 1, 1)
  const slate = rgb(0.26, 0.32, 0.40)
  page.drawRectangle({ x: 0, y: 631, width: 612, height: 161, color: navy })
  const write = (text: string, y: number, size: number, font = normal, color = navy, x = 46) =>
    page.drawText(text, { x, y, size, font, color, maxWidth: 520, lineHeight: 16 })
  write('LATIMORE LIFE & LEGACY LLC', 751, 12, bold, gold)
  write('Family Coverage Checklist', 702, 32, serif, white)
  write('A one-page worksheet to review what you have and what you still need.', 668, 12, normal, white)

  const sections = [
    ['01  List what your household would need', [
      'Name the people who rely on your income or unpaid care.',
      'List bills that would continue: housing, debts, childcare and daily expenses.',
      'Write down the savings you could realistically use and what you would keep.',
    ]],
    ['02  Find the coverage you already have', [
      'Gather personal policies and your employer benefits summary.',
      'Note each benefit amount, premium, term end date and beneficiary.',
      'Ask whether coverage through work can continue if you change jobs.',
    ]],
    ['03  Bring these questions to a review', [
      'What does this policy cover, and what is excluded?',
      'Can the premium or benefit change? When would coverage end?',
      'How would the person I named file a claim and find the policy?',
    ]],
  ] as const

  let y = 592
  for (const [heading, items] of sections) {
    write(heading, y, 15, bold)
    y -= 28
    for (const item of items) {
      page.drawRectangle({ x: 47, y: y - 1, width: 10, height: 10, borderWidth: 0.9, borderColor: slate })
      write(item, y, 11, normal, slate, 66)
      y -= 22
    }
    y -= 18
  }
  write('One question I want answered:', 247, 13, bold)
  for (const lineY of [221, 199, 177]) {
    page.drawLine({ start: { x: 46, y: lineY }, end: { x: 566, y: lineY }, color: rgb(0.73, 0.77, 0.81), thickness: 0.6 })
  }
  page.drawRectangle({ x: 46, y: 84, width: 520, height: 66, color: rgb(0.97, 0.957, 0.934) })
  write('Want help reviewing your answers?', 127, 13, bold, navy, 61)
  write('latimorelifelegacy.com/book  |  (570) 900-1977', 103, 11, normal, navy, 61)
  write('Educational use only. Keep this worksheet private. Do not enter account numbers.', 58, 9, normal, slate)
  write('Jackson M. Latimore Sr.  |  Pennsylvania Insurance License #1268820', 42, 9, normal, slate)

  const bytes = await doc.save()
  return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': 'attachment; filename="Family-Coverage-Checklist.pdf"',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
