import { readFile } from 'node:fs/promises'
import * as z from 'zod/v4'
import { DEFAULT_LIMIT, FINDING_TYPES } from './contracts.js'

const isoTimestamp = z.iso.datetime({ offset: true })
const graphemes = new Intl.Segmenter('et', { granularity: 'grapheme' })
const domainReference = /^[\w-]+(?:\.[\w-]+)+(?::\d{1,5})?(?:[/?#]|$)/u

function nonEmptyText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function normalizeType(value) {
  const type = value?.trim().toLowerCase()
  if (type === 'ipv4') return 'ip'
  return FINDING_TYPES.includes(type) ? type : 'other'
}

function normalizeCaseIds(value) {
  const ids = Array.isArray(value) ? value : [value]
  return [...new Set(ids.map(nonEmptyText).filter(Boolean).map(id => id.toUpperCase()))]
}

function normalizeTimestamp(value) {
  if (!Number.isSafeInteger(value) && !isoTimestamp.safeParse(value).success) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function normalizeSource(value) {
  const text = nonEmptyText(value)
  if (!text || /[\s\u0000-\u001f\u007f\\]/u.test(text)) return null

  let address = text
  if (!/^https?:\/\//iu.test(text)) {
    if (!domainReference.test(text)) return null
    address = 'https://' + text
  }
  const url = URL.parse(address)
  if (!url || url.username || url.password) return null
  return url.href
}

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

function normalizeRows(document) {
  if (!Array.isArray(document?.findings)) {
    throw new Error('Andmefailis peab olema findings-massiiv.')
  }

  const sourceIds = new Set(document.findings.map(row => nonEmptyText(row?.id)))
  const usedIds = new Set()
  const nextSuffix = new Map()

  return document.findings.map((row, index) => {
    const originalId = nonEmptyText(row?.id)
    const entity = nonEmptyText(row?.entity)
    if (!originalId || !entity) {
      throw new Error('Puuduv id või entity real ' + (index + 1) + '.')
    }

    let id = originalId
    if (usedIds.has(id)) {
      let suffix = nextSuffix.get(originalId) ?? 2
      do {
        id = originalId + '~' + suffix
        suffix += 1
      } while (sourceIds.has(id) || usedIds.has(id))
      nextSuffix.set(originalId, suffix)
    }
    usedIds.add(id)

    const typeOriginal = typeof row.type === 'string' ? row.type : null
    const sourceUrlOriginal = typeof row.sourceUrl === 'string' ? row.sourceUrl : null
    const observedAtOriginal = typeof row.observedAt === 'string' || typeof row.observedAt === 'number'
      ? row.observedAt
      : null

    return {
      id,
      originalId,
      entity,
      type: normalizeType(typeOriginal),
      typeOriginal,
      caseIds: normalizeCaseIds(row.caseId),
      observedAt: normalizeTimestamp(observedAtOriginal),
      observedAtOriginal,
      sourceUrl: normalizeSource(sourceUrlOriginal),
      sourceUrlOriginal,
      notes: typeof row.notes === 'string' ? row.notes : null,
    }
  })
}

function compareFindings(first, second) {
  if (first.observedAt !== second.observedAt) {
    if (first.observedAt === null) return 1
    if (second.observedAt === null) return -1
    return Date.parse(second.observedAt) - Date.parse(first.observedAt)
  }
  return first.id.localeCompare(second.id, 'en')
}

export function createFindingsStore(document) {
  const findings = normalizeRows(document).sort(compareFindings)
  const byId = new Map(findings.map(finding => [finding.id, finding]))
  const indexed = findings.map(finding => ({
    finding,
    entity: fold(finding.entity),
    notes: fold(finding.notes ?? ''),
  }))
  const caseCounts = new Map()
  const typeCounts = new Map()
  for (const finding of findings) {
    typeCounts.set(finding.type, (typeCounts.get(finding.type) ?? 0) + 1)
    for (const caseId of finding.caseIds) {
      caseCounts.set(caseId, (caseCounts.get(caseId) ?? 0) + 1)
    }
  }
  const cases = [...caseCounts.keys()].sort().map(id => ({ id, count: caseCounts.get(id) }))
  const types = FINDING_TYPES.filter(id => typeCounts.has(id)).map(id => ({
    id,
    count: typeCounts.get(id),
  }))

  function search({ query = '', type, caseId, limit = DEFAULT_LIMIT, offset = 0 } = {}) {
    const terms = queryTerms(query)
    const phrase = fold(query).trim().replace(/\s+/gu, ' ')
    const caseFilter = caseId?.trim().toUpperCase()
    const hits = []

    for (const entry of indexed) {
      if (type && entry.finding.type !== type) continue
      if (caseFilter && !entry.finding.caseIds.includes(caseFilter)) continue
      if (!terms.every(term => entry.entity.includes(term) || entry.notes.includes(term))) continue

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
      limit,
      offset,
    }
  }

  return {
    search,
    get: id => byId.get(id) ?? null,
    listCases: () => cases,
    metadata: () => ({ total: findings.length, types, cases }),
  }
}

export async function loadFindings(path) {
  const input = await readFile(path, 'utf8')
  return createFindingsStore(JSON.parse(input.replace(/^\uFEFF/u, '')))
}
