import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFindingsStore } from '../src/findings.js'

const store = createFindingsStore({
  findings: [
    {
      id: 'F-1', entity: '  O\u0308ökull ', notes: 'Kasutaja märgiti õngitsuskampaanias.',
      type: ' ALIAS ', caseId: [' c-1 ', 'C-2', 'C-1'],
      observedAt: '2026-10-25T02:30:00+03:00', sourceUrl: 'forum.example/thread/88',
    },
    {
      id: 'F-2', entity: '203.0.113.8', notes: 'Ookull appeared in a phishing kit.',
      type: 'ipv4', caseId: null, observedAt: Date.parse('2026-10-25T00:30:00Z'),
    },
    {
      id: 'F-1', entity: 'Test.example', notes: 'Phishing kit. <b>Unverified</b>',
      type: 'domain', caseId: ' c-2 ', observedAt: '2026-09-10T12:00:00Z',
      sourceUrl: 'data:text/plain,unverified',
    },
    {
      id: 'F-3', entity: 'una@example.test', type: 'url', caseId: null,
      observedAt: '2026-09-10T12:00:00',
    },
  ],
})

test('normalizes fields and keeps both records sharing an original id', () => {
  const first = store.get('F-1')
  const duplicate = store.get('F-1~2')
  assert.equal(first.entity, 'O\u0308ökull')
  assert.equal(first.type, 'alias')
  assert.deepEqual(first.caseIds, ['C-1', 'C-2'])
  assert.equal(first.observedAt, '2026-10-24T23:30:00.000Z')
  assert.equal(first.sourceUrl, 'https://forum.example/thread/88')
  assert.equal(duplicate.originalId, 'F-1')
  assert.equal(duplicate.sourceUrl, null)
  assert.equal(duplicate.sourceUrlOriginal, 'data:text/plain,unverified')
  assert.equal(duplicate.notes, 'Phishing kit. <b>Unverified</b>')
  assert.equal(store.get('F-3').type, 'email')
  assert.equal(store.get('F-3').typeOriginal, 'url')
  assert.deepEqual(store.get('F-3').flags, ['TYPE_CORRECTED', 'CASE_MISSING', 'TIMESTAMP_MISSING', 'SOURCE_MISSING', 'NOTES_MISSING'])
  assert.equal(store.get('F-3').observedAt, null)
  assert.equal(store.get('F-3').notes, null)
  assert.equal(store.get('absent'), null)
})

test('reserves original ids when assigning a duplicate suffix', () => {
  const findings = ['F-1', 'F-1', 'F-1~2'].map((id, index) => ({ id, entity: String(index) }))
  const duplicateStore = createFindingsStore({ findings })
  assert.equal(duplicateStore.get('F-1~2').entity, '2')
  assert.equal(duplicateStore.get('F-1~3').entity, '1')
})

test('matches both languages, keeps punctuation and returns original text ranges', () => {
  const [alias, address] = store.search({ query: 'ookull' }).findings
  assert.equal(alias.id, 'F-1')
  assert.equal(address.id, 'F-2')
  assert.deepEqual(alias.matches.entity, [[0, 7]])
  assert.equal(alias.entity.slice(...alias.matches.entity[0]), 'O\u0308ökull')
  // "õngitsus" also finds the English "phishing" through the glossary.
  assert.equal(store.search({ query: 'OÖKULL ONGITSUS' }).total, 2)
  assert.equal(store.search({ query: '"OÖKULL" "ONGITSUSKAMPAANIAS"' }).total, 1)
  assert.deepEqual(store.search({ query: 'phishing kit' }).findings.map(row => row.id), [
    'F-2', 'F-1~2',
  ])
  assert.equal(store.search({ query: '0.113.8' }).findings[0].id, 'F-2')
  // Punctuation around a word, such as a wildcard, is ignored.
  assert.equal(store.search({ query: 'example*' }).total, store.search({ query: 'example' }).total)
})

test('combines case and type filters before stable pagination', () => {
  const { cases, unassigned } = store.listCases()
  assert.deepEqual(cases.map(({ id, count, rows }) => ({ id, count, rows })), [
    { id: 'C-1', count: 1, rows: 1 }, { id: 'C-2', count: 2, rows: 2 },
  ])
  assert.deepEqual(cases[1].types, { alias: 1, domain: 1 })
  assert.equal(cases[1].firstObservedAt, '2026-09-10T12:00:00.000Z')
  assert.equal(cases[1].lastObservedAt, '2026-10-24T23:30:00.000Z')
  assert.equal(unassigned, 2)
  const result = store.search({ caseId: 'c-2', type: 'domain', query: 'kit' })
  assert.equal(result.total, 1)
  assert.equal(result.findings[0].id, 'F-1~2')
  const page = store.search({ limit: 1, offset: 1 })
  assert.equal(page.total, 4)
  assert.equal(page.findings[0].id, 'F-1')
})
