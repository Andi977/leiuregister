import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DEFAULT_LIMIT, FINDING_TYPES } from './contracts.js'
import { normalizeDocument } from './normalize.js'

const graphemes = new Intl.Segmenter('et', { granularity: 'grapheme' })

function fold(text) {
  return text.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '')
}

function queryTerms(query) {
  return [...new Set(fold(query).split(/\s+/u).filter(Boolean))]
}

function highlights(text, foldedText, terms) {
  const occurrences = []
  for (const term of terms) {
    for (let at = foldedText.indexOf(term); at !== -1; at = foldedText.indexOf(term, at + 1)) {
      occurrences.push([at, at + term.length])
    }
  }
  if (occurrences.length === 0) return []

  // Preserve the original boundaries of graphemes, including decomposed accents.
  const positions = []
  for (const { index, segment } of graphemes.segment(text)) {
    const span = [index, index + segment.length]
    for (let unit = 0; unit < fold(segment).length; unit += 1) positions.push(span)
  }

  occurrences.sort((first, second) => first[0] - second[0])
  const ranges = []
  for (const [from, to] of occurrences) {
    const start = positions[from][0]
    const end = positions[to - 1][1]
    const previous = ranges.at(-1)
    if (previous && start <= previous[1]) {
      previous[1] = Math.max(end, previous[1])
    } else {
      ranges.push([start, end])
    }
  }
  return ranges
}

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

  function search({
    query = '', type, caseId, includeDuplicates = false, limit = DEFAULT_LIMIT, offset = 0,
  } = {}) {
    const terms = queryTerms(query)
    const phrase = fold(query).trim().replace(/\s+/gu, ' ')
    const caseFilter = caseId?.trim().toUpperCase()
    const hits = []
    let duplicatesHidden = 0

    for (const entry of indexed) {
      if (type && entry.finding.type !== type) continue
      if (caseFilter && !entry.finding.caseIds.includes(caseFilter)) continue
      if (!terms.every(term => entry.entity.includes(term) || entry.notes.includes(term))) continue
      if (entry.finding.duplicateOf && !includeDuplicates) {
        duplicatesHidden += 1
        continue
      }

      let rank = 0
      if (terms.length) {
        if (entry.entity === phrase) rank = 3
        else if (entry.entity.includes(phrase)) rank = 2
        else if (terms.some(term => entry.entity.includes(term))) rank = 1
      }
      hits.push({ ...entry, rank })
    }

    if (terms.length) hits.sort((first, second) => second.rank - first.rank)
    return {
      findings: hits.slice(offset, offset + limit).map(entry => ({
        ...entry.finding,
        matches: {
          entity: highlights(entry.finding.entity, entry.entity, terms),
          notes: highlights(entry.finding.notes ?? '', entry.notes, terms),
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
