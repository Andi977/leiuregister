import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DEFAULT_LIMIT, FINDING_TYPES } from './contracts.js'
import { normalizeDocument } from './normalize.js'
import { fold, highlights, matchesAny, parseQuery } from './search.js'

function compareFindings(first, second) {
  if (first.observedAt !== second.observedAt) {
    if (first.observedAt === null) return 1
    if (second.observedAt === null) return -1
    return Date.parse(second.observedAt) - Date.parse(first.observedAt)
  }
  return first.id.localeCompare(second.id, 'en')
}

function countBy(findings, keysOf) {
  const counts = new Map()
  for (const finding of findings) {
    for (const key of keysOf(finding)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export function createFindingsStore(document, { sha256 = null } = {}) {
  const findings = normalizeDocument(document).sort(compareFindings)
  const byId = new Map(findings.map(finding => [finding.id, finding]))
  const unique = findings.filter(finding => !finding.duplicateOf)
  const indexed = findings.map(finding => ({
    finding,
    entity: fold(finding.entity),
    notes: fold(finding.notes ?? ''),
    ids: [...new Set([finding.id, finding.originalId, ...finding.caseIds].map(fold))],
  }))

  const caseCounts = countBy(unique, finding => finding.caseIds)
  const caseRows = countBy(findings, finding => finding.caseIds)
  const cases = [...caseRows.keys()].sort().map(id => ({
    id,
    count: caseCounts.get(id) ?? 0,
    rows: caseRows.get(id),
  }))
  const typeCounts = countBy(unique, finding => [finding.type])
  const types = FINDING_TYPES.filter(id => typeCounts.has(id)).map(id => ({
    id,
    count: typeCounts.get(id),
  }))

  function matchTerm(entry, term) {
    if (term.id && entry.ids.includes(term.token)) return true
    return matchesAny(entry.entity, term.patterns) || matchesAny(entry.notes, term.patterns)
  }

  function rank(entry, terms, phrase) {
    if (terms.some(term => term.id && entry.ids.includes(term.token))) return 4
    if (entry.entity === phrase) return 3
    if (entry.entity.includes(phrase)) return 2
    if (terms.some(term => matchesAny(entry.entity, term.exact))) return 1
    return 0
  }

  function search({
    query = '', type, caseId, includeDuplicates = false, limit = DEFAULT_LIMIT, offset = 0,
  } = {}) {
    const terms = parseQuery(query)
    const phrase = fold(query).replaceAll('"', ' ').trim().replace(/\s+/gu, ' ')
    const patterns = terms.flatMap(term => term.patterns)
    const caseFilter = caseId?.trim().toUpperCase()
    const hits = []
    let duplicatesHidden = 0

    for (const entry of indexed) {
      if (type && entry.finding.type !== type) continue
      if (caseFilter && !entry.finding.caseIds.includes(caseFilter)) continue
      if (!terms.every(term => matchTerm(entry, term))) continue
      if (entry.finding.duplicateOf && !includeDuplicates) {
        duplicatesHidden += 1
        continue
      }
      hits.push({ ...entry, rank: terms.length ? rank(entry, terms, phrase) : 0 })
    }

    if (terms.length) hits.sort((first, second) => second.rank - first.rank)
    return {
      findings: hits.slice(offset, offset + limit).map(entry => ({
        ...entry.finding,
        matches: {
          entity: highlights(entry.finding.entity, entry.entity, patterns),
          notes: highlights(entry.finding.notes ?? '', entry.notes, patterns),
        },
      })),
      total: hits.length,
      duplicatesHidden,
      limit,
      offset,
    }
  }

  return {
    search,
    get: id => byId.get(id) ?? null,
    listCases: () => cases,
    metadata: () => ({
      total: unique.length,
      rows: findings.length,
      duplicates: findings.length - unique.length,
      types,
      cases,
      dataset: { sha256 },
    }),
  }
}

export async function loadFindings(path) {
  const input = await readFile(path)
  const sha256 = createHash('sha256').update(input).digest('hex')
  const text = input.toString('utf8').replace(/^﻿/u, '')
  return createFindingsStore(JSON.parse(text), { sha256 })
}
