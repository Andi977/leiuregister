import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadFindings } from '../src/findings.js'
import { fold } from '../src/search.js'

// Pins the observations documented in README.md to the shipped dataset.
const store = await loadFindings(new URL('../data/findings.json', import.meta.url))
const all = store.search({ includeDuplicates: true, limit: 100 }).total
const findings = []
for (let offset = 0; offset < all; offset += 100) {
  findings.push(...store.search({ includeDuplicates: true, limit: 100, offset }).findings)
}
const flagged = flag => findings.filter(finding => finding.flags.includes(flag)).map(finding => finding.id).sort()

test('loads the published dataset unchanged', () => {
  const metadata = store.metadata()
  assert.equal(metadata.dataset.sha256, '5185c8d002e78cfe70851230dc7a688b196b5b0d539ca3107269f3db94a3f7c2')
  assert.equal(metadata.rows, 1032)
  assert.equal(metadata.total, 1002)
  assert.equal(metadata.duplicates, 30)
  assert.equal(metadata.cases.length, 40)
  assert.equal(metadata.unassigned, 1)
  assert.equal(findings.length, 1032)
  assert.ok(findings.every(finding => finding.observedAt !== null))
})

test('every duplicate is in the F-20000 range and points to an earlier ID', () => {
  const copies = findings.filter(finding => finding.duplicateOf)
  assert.equal(copies.length, 30)
  assert.deepEqual(copies.map(copy => copy.id).sort(),
    Array.from({ length: 30 }, (_, index) => 'F-' + (20000 + index)))
  assert.ok(copies.every(copy => copy.duplicateOf.startsWith('F-10')))
  assert.equal(store.get('F-20017').duplicateOf, 'F-10592')
  assert.deepEqual(store.get('F-10308').duplicates, ['F-20004'])
})

test('corrects exactly the five contradictory type labels', () => {
  const corrected = findings.filter(finding => finding.flags.includes('TYPE_CORRECTED'))
    .map(finding => [finding.id, finding.typeOriginal, finding.type])
    .sort(([first], [second]) => first.localeCompare(second))
  assert.deepEqual(corrected, [
    ['F-10142', 'url', 'email'],
    ['F-10380', 'Handle', 'email'],
    ['F-10582', 'IP', 'handle'],
    ['F-10788', 'ipv4', 'domain'],
    ['F-10819', 'Domain', 'ip'],
  ])
  assert.equal(store.get('F-10276').type, 'alias')
})

test('flags the documented identifiers, sources and notes', () => {
  assert.deepEqual(flagged('ID_COLLISION'), ['F-10401', 'F-10401~2', 'F-10578', 'F-10578~2'])
  assert.deepEqual(flagged('CASE_MISSING'), ['F-10767'])
  assert.deepEqual(flagged('SOURCE_MISSING'), ['F-10381'])
  assert.deepEqual(flagged('SOURCE_UNSAFE'), ['F-10748', 'F-10968'])
  assert.deepEqual(flagged('SOURCE_REPAIRED'), ['F-10930'])
  assert.deepEqual(flagged('NOTES_MISSING'), [
    'F-10326', 'F-10431', 'F-10445', 'F-10773', 'F-10780', 'F-10847', 'F-10955',
  ])
  assert.deepEqual(flagged('NOTES_MARKUP'), [
    'F-10056', 'F-10062', 'F-10365', 'F-10457', 'F-10463', 'F-10934', 'F-10995',
  ])
  assert.deepEqual(flagged('NOTES_INSTRUCTIONS'), ['F-10034', 'F-10209', 'F-10463', 'F-10661'])
  assert.deepEqual(flagged('TIMESTAMP_MISSING'), [])
  assert.equal(findings.filter(finding => /utm_/u.test(finding.sourceUrl ?? '')).length, 0)
  assert.equal(findings.filter(finding => /utm_/u.test(finding.sourceUrlOriginal ?? '')).length, 7)
})

test('finds notes in both languages for a query in either', () => {
  const total = query => store.search({ query }).total
  assert.equal(total('"phishing"'), 61)
  assert.equal(total('"õngitsuskampaanias"'), 63)
  assert.equal(total('phishing'), 124)
  assert.equal(total('õngitsus'), 124)
  assert.equal(total('rünnak'), total('incident'))
  assert.equal(total('sisselogimine'), total('"sisselogimisi"'))
  assert.equal(total('F-10401'), 2)
  assert.equal(total('C-115'), store.listCases().cases.find(item => item.id === 'C-115').count)
})

test('highlights only text that matches the query', () => {
  for (const finding of store.search({ query: 'ookull', limit: 100 }).findings) {
    for (const range of finding.matches.entity) assert.equal(fold(finding.entity.slice(...range)), 'OOKULL')
  }
  const short = store.search({ query: 'ip', limit: 100 }).findings
  assert.ok(short.every(finding => finding.matches.entity.length === 0 || /\bIP\b|^\d/u.test(finding.entity)))
  assert.equal(store.search({ query: 'hip' }).total, 0)
})

test('pins the raw-value observations behind the README', async () => {
  const { readFile } = await import('node:fs/promises')
  const raw = JSON.parse(await readFile(new URL('../data/findings.json', import.meta.url), 'utf8')).findings

  const kinds = { Z: 0, '+02:00': 0, '+03:00': 0, number: 0 }
  for (const { observedAt } of raw) {
    if (typeof observedAt === 'number') kinds.number += 1
    else kinds[observedAt.endsWith('Z') ? 'Z' : observedAt.slice(-6)] += 1
  }
  assert.deepEqual(kinds, { Z: 730, '+02:00': 27, '+03:00': 153, number: 122 })
  const summerTimeEnd = Date.parse('2026-10-25T01:00:00Z')
  for (const { observedAt } of raw.filter(row => typeof row.observedAt === 'string')) {
    if (observedAt.endsWith('+03:00')) assert.ok(Date.parse(observedAt) < summerTimeEnd, observedAt)
    if (observedAt.endsWith('+02:00')) assert.ok(Date.parse(observedAt) >= summerTimeEnd, observedAt)
  }

  assert.equal(raw.filter(row => !('notes' in row)).length, 4)
  assert.equal(raw.filter(row => row.notes === null).length, 3)
  const byId = id => raw.find(row => row.id === id)
  assert.deepEqual(byId('F-10906').caseId, ['C-104', 'C-122'])
  assert.equal(byId('F-10335').caseId, ' c-117')
  assert.equal(byId('F-10767').caseId, null)

  // How each duplicate differs from its primary row.
  const kindsOfCopy = { exact: 0, whitespace: 0, upperCase: 0, epoch: 0, trailingSlash: 0, utm: 0 }
  for (const copy of findings.filter(finding => finding.duplicateOf)) {
    const primary = findings.find(finding => finding.id === copy.duplicateOf)
    let differs = false
    if (copy.entityOriginal !== copy.entityOriginal.trim()) { kindsOfCopy.whitespace += 1; differs = true }
    if (copy.entity !== primary.entity) { kindsOfCopy.upperCase += 1; differs = true }
    if (copy.observedAtOriginal !== primary.observedAtOriginal) { kindsOfCopy.epoch += 1; differs = true }
    if (copy.sourceUrlOriginal.includes('utm_')) { kindsOfCopy.utm += 1; differs = true }
    else if (copy.sourceUrlOriginal !== primary.sourceUrlOriginal) { kindsOfCopy.trailingSlash += 1; differs = true }
    if (!differs) kindsOfCopy.exact += 1
  }
  assert.deepEqual(kindsOfCopy, { exact: 6, whitespace: 4, upperCase: 3, epoch: 5, trailingSlash: 5, utm: 7 })

  const aliasCases = Map.groupBy(findings.filter(finding => finding.type === 'alias' && !finding.duplicateOf),
    finding => finding.entity)
  assert.equal(aliasCases.size, 15)
  assert.equal(Math.max(...[...aliasCases.values()].map(group => new Set(group.flatMap(f => f.caseIds)).size)), 15)
  assert.ok(findings.filter(finding => finding.type === 'wallet').every(finding => /^0x[0-9a-f]{40}$/iu.test(finding.entity)))

  assert.equal(store.search({ observedFrom: '2026-09-01', observedTo: '2026-10-31' }).total, 1001)
  assert.equal(store.search({ observedFrom: '2026-11-01' }).findings[0].id, 'F-10868')
})
