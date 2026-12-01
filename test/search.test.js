import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFindingsStore } from '../src/findings.js'
import { fold, highlights, parseQuery } from '../src/search.js'

const store = createFindingsStore({
  findings: [
    { id: 'F-1', entity: 'lumen_pixel11', type: 'handle', caseId: 'C-1',
      notes: 'Kasutaja märgiti õngitsuskampaanias.', observedAt: '2026-10-05T10:00:00Z' },
    { id: 'F-2', entity: '192.0.2.157', type: 'ip', caseId: 'C-2',
      notes: 'Seen in phishing kit config for 192.0.2.157.', observedAt: '2026-10-04T10:00:00Z' },
    { id: 'F-3', entity: 'zephyr-pixel.test', type: 'domain', caseId: 'C-1',
      notes: 'Domeen registreeriti kolm päeva enne rünnakut.', observedAt: '2026-10-03T10:00:00Z' },
    { id: 'F-4', entity: 'Tühipüüdja', type: 'alias', caseId: 'C-3',
      notes: 'Žurnaal näitas korduvaid sisselogimisi öösel.', observedAt: '2026-10-02T10:00:00Z' },
    { id: 'F-5', entity: 'cobalt-onyx.test', type: 'domain', caseId: ['C-3', 'C-117'],
      notes: 'Sõnum saadeti ühelt ja samalt IP-aadressilt.', observedAt: '2026-10-01T10:00:00Z' },
    { id: 'F-6', entity: 'raven-harbor.test', type: 'domain', caseId: 'C-2',
      notes: 'Registered three days before the incident.', observedAt: '2026-09-30T10:00:00Z' },
  ],
})

const ids = query => store.search({ query }).findings.map(finding => finding.id)

test('finds Estonian and English notes with the same meaning', () => {
  assert.deepEqual(ids('phishing'), ['F-1', 'F-2'])
  assert.deepEqual(ids('õngitsus'), ['F-1', 'F-2'])
  assert.deepEqual(ids('attack'), ['F-3', 'F-6'])
  assert.deepEqual(ids('rünnak'), ['F-3', 'F-6'])
  assert.deepEqual(ids('login'), ['F-4'])
  assert.deepEqual(ids('night'), ['F-4'])
  assert.deepEqual(ids('three days'), ['F-3', 'F-6'])
})

test('matches inflected forms of longer words', () => {
  assert.deepEqual(ids('sisselogimine'), ['F-4'])
  assert.deepEqual(ids('domeeni'), ['F-3'])
  assert.deepEqual(ids('rünnakud'), ['F-3', 'F-6'])
  assert.deepEqual(ids('registered'), ['F-3', 'F-6'])
})

test('matches short fragments only at the start of a word', () => {
  assert.deepEqual(ids('ip'), ['F-5'])
  assert.deepEqual(ids('kit'), ['F-2'])
  assert.deepEqual(ids('157'), ['F-2'])
  assert.deepEqual(ids('2.157'), ['F-2'])
  assert.deepEqual(ids('hip'), [])
})

test('keeps substring search for entities and compound words', () => {
  assert.deepEqual(ids('0.2.15'), ['F-2'])
  assert.deepEqual(ids('pixel'), ['F-1', 'F-3'])
  assert.deepEqual(ids('kampaania'), ['F-1'])
  assert.deepEqual(ids('ookull'), [])
})

test('matches finding and case identifiers exactly', () => {
  assert.deepEqual(ids('F-2'), ['F-2'])
  assert.deepEqual(ids('f-2'), ['F-2'])
  assert.deepEqual(ids('C-117'), ['F-5'])
  assert.deepEqual(ids('C-1'), ['F-1', 'F-3'])
  assert.deepEqual(ids('C-1 phishing'), ['F-1'])
})

test('treats quoted text as an exact phrase without translation', () => {
  assert.deepEqual(ids('"phishing kit"'), ['F-2'])
  assert.deepEqual(ids('"phishing"'), ['F-2'])
  assert.deepEqual(ids('"kit config"'), ['F-2'])
  assert.deepEqual(ids('"config kit"'), [])
})

test('ranks entity matches above matches in notes', () => {
  const found = store.search({ query: 'cobalt-onyx.test' })
  assert.equal(found.findings[0].id, 'F-5')
  assert.equal(found.total, 1)
  assert.deepEqual(ids('192.0.2.157'), ['F-2'])
})

test('highlights every matched alternative in the original text', () => {
  const [estonian] = store.search({ query: 'phishing' }).findings
  assert.equal(estonian.notes.slice(...estonian.matches.notes[0]), 'õngits')
  const [english] = store.search({ query: 'õngitsus', type: 'ip' }).findings
  assert.equal(english.notes.slice(...english.matches.notes[0]), 'phish')
  const [alias] = store.search({ query: 'tuhi' }).findings
  assert.equal(alias.entity.slice(...alias.matches.entity[0]), 'Tühi')
})

test('parses terms, stems and translations', () => {
  const [term] = parseQuery('Sisselogimine')
  assert.equal(term.token, 'SISSELOGIMINE')
  assert.ok(term.patterns.some(item => item.text === 'SISSELOGIMI' && item.wordStart))
  assert.ok(term.patterns.some(item => item.text === fold('login')))
  assert.deepEqual(parseQuery('a a "b  c"').map(item => item.token), ['A', 'B C'])
  assert.equal(parseQuery('F-10401~2')[0].id, true)
  assert.deepEqual(parseQuery('server')[0].patterns, [
    { text: 'SERVER', wordStart: false, wordEnd: false }, { text: 'SERVE', wordStart: true, wordEnd: false },
  ])
})

test('maps folded matches back to decomposed characters', () => {
  const text = 'O\u0308ökull ja Õun'
  const patterns = parseQuery('ookull oun').flatMap(term => term.patterns)
  const ranges = highlights(text, fold(text), patterns)
  assert.deepEqual(ranges.map(range => text.slice(...range)), ['O\u0308ökull', 'Õun'])
})

test('translates only natural words with endings of the same language', () => {
  const expanded = query => parseQuery(query)[0].patterns.map(item => item.text)
  for (const word of ['user.lumen@flat.test', 'dayton', 'checksum', 'casefile_77', 'hashcat', 'samantha', 'mess']) {
    assert.ok(expanded(word).every(text => text.startsWith(fold(word).slice(0, 4))), word)
  }
  assert.ok(expanded('attacks').includes(fold('rünnak')))
  assert.ok(expanded('rünnakut').includes('ATTACK'))
  assert.ok(expanded('sisselogimisi').includes('LOGIN'))
  assert.ok(expanded('kontrolli').includes('CHECK'))
  assert.ok(expanded('domai').includes('DOMEEN'))
  assert.ok(!expanded('failed').includes('FILE'))
})

test('normalizes quotes and punctuation around words', () => {
  assert.deepEqual(ids('„phishing kit“'), ['F-2'])
  assert.deepEqual(ids('«phishing kit»'), ['F-2'])
  assert.deepEqual(ids('"phishing kit'), ['F-2'])
  assert.deepEqual(ids('(phishing),'), ['F-1', 'F-2'])
  assert.deepEqual(ids('"F-2"'), ['F-2'])
  assert.deepEqual(ids('(C-117),'), ['F-5'])
  assert.deepEqual(ids('"hing kit"'), [])
  assert.deepEqual(ids('"192.0.2.15"'), [])
  assert.deepEqual(ids('"192.0.2.157"'), ['F-2'])
})

test('ranks entity matches by strength and reports matched IDs', () => {
  const ranked = createFindingsStore({
    findings: [
      { id: 'F-1', entity: 'Tühipüüdja', type: 'alias', notes: 'Sõnum saadeti samalt IP-aadressilt.',
        observedAt: '2026-10-05T10:00:00Z' },
      { id: 'F-2', entity: 'ip-range.test', type: 'domain', notes: 'n', observedAt: '2026-10-01T10:00:00Z' },
      { id: 'F-3', entity: 'rünnak.test', type: 'domain', notes: 'n', observedAt: '2026-10-01T10:00:00Z' },
      { id: 'F-4', entity: 'other.test', type: 'domain', notes: 'Attack noted.', observedAt: '2026-10-09T10:00:00Z' },
    ],
  })
  assert.deepEqual(ranked.search({ query: 'ip' }).findings.map(finding => finding.id), ['F-2', 'F-1'])
  assert.deepEqual(ranked.search({ query: 'attack' }).findings.map(finding => finding.id), ['F-3', 'F-4'])
  assert.deepEqual(store.search({ query: 'C-117' }).findings[0].matches.ids, ['C-117'])
  assert.deepEqual(store.search({ query: 'f-2' }).findings[0].matches.ids, ['F-2'])
  assert.deepEqual(store.search({ query: 'phishing' }).findings[0].matches.ids, [])
})
