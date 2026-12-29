import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

test('source audit ignores JSX attribute names but retains unfinished values and copy', async () => {
 const root=await mkdtemp(join(tmpdir(),'remediate-audit-'))
 try {
  await mkdir(join(root,'app'))
  await mkdir(join(root,'content'))
  const fixture=[
   '<Image placeholder="blur" />',
   '<input placeholder="Your name" />',
   '<input placeholder="TBD" />',
   '<input value={value} onChange={(e) => update(e.target.value)}',
   '  placeholder="Email address" />',
   '<input placeholder="Name" /> <p>Coming soon</p>',
   '<input title={`placeholder = "unfinished"`} />',
   '<p>placeholder = "unfinished"</p>',
   '<input placeholder="ID#2777749" />',
   '<input placeholder="placeholder" />',
   '<textarea placeholder="lorem ipsum" />',
  ].join('\n')
  await writeFile(join(root,'app','page.tsx'),fixture)
  await writeFile(join(root,'content','draft.md'),'placeholder = "draft"\n')
  await writeFile(join(root,'current.json'),JSON.stringify({findings:[{url:'/unfinished',code:'PUBLIC_PLACEHOLDER',severity:'HIGH',evidence:'TBD'}]}))
  execFileSync(process.execPath,[fileURLToPath(new URL('./client-facing-audit-remediate.mjs',import.meta.url)),'current.json','manifest.json'],{cwd:root})
  const result=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'))
  const findings=result.proposed.filter(p=>p.rule==='PLACEHOLDER_REVIEW')
  assert.deepEqual(findings.filter(p=>p.path==='app/page.tsx').map(p=>p.line),[3,6,7,8,10,11])
  assert.deepEqual(findings.filter(p=>p.path==='content/draft.md').map(p=>p.line),[1])
  assert.equal(result.patches.length,1)
  assert.equal(result.patches[0].rule,'PUBLIC_PROMO_PLACEHOLDER')
  assert.match(await readFile(join(root,'app','page.tsx'),'utf8'),/placeholder="Only if you received a code"/)
  assert.equal(result.liveFindingsNeedingAction.length,1)
  assert.equal(result.liveFindingsNeedingAction[0].code,'PUBLIC_PLACEHOLDER')
 } finally { await rm(root,{recursive:true,force:true}) }
})
