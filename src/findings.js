import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { DEFAULT_LIMIT, FINDING_TYPES } from './contracts.js'
import { normalizeDocument } from './normalize.js'
import { fold, highlights, matchesAny, parseQuery, phrasePattern } from './search.js'
import { boundary } from './time.js'

function compareFindings(first, second) {
  if (first.observedAt !== second.observedAt) {
    if (first.observedAt === null) return 1
    if (second.observedAt === null) return -1
    return Date.parse(second.observedAt) - Date.parse(first.observedAt)
  }
  return first.id.localeCompare(second.id, 'en', { numeric: true })
}

function countBy(findings, keysOf) {
  const counts = new Map()
  for (const finding of findings) {
    for (const key of keysOf(finding)) counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

function entityKey(finding) {
  return finding.entity.normalize('NFC').toLowerCase()
}

function summarizeCases(findings, unique) {
  const rows = countBy(findings, finding => finding.caseIds)
  return [...rows.keys()].sort().map(id => {
    const members = unique.filter(finding => finding.caseIds.includes(id))
    const times = members.map(finding => finding.observedAt).filter(Boolean).sort()
    return {
      id,
      count: members.length,
      rows: rows.get(id),
      types: Object.fromEntries(FINDING_TYPES
        .map(type => [type, members.filter(finding => finding.type === type).length])
        .filter(([, count]) => count > 0)),
      firstObservedAt: times.at(0) ?? null,
      lastObservedAt: times.at(-1) ?? null,
    }
  })
}

export function createFindingsStore(document, { sha256 = null } = {}) {
  const findings = normalizeDocument(document).sort(compareFindings)
  // IDs are F-/C- codes with an optional ~N suffix, so upper case is canonical.
  const byId = new Map(findings.map(finding => [finding.id.toUpperCase(), finding]))
  const unique = findings.filter(finding => !finding.duplicateOf)
  const byEntity = Map.groupBy(unique, entityKey)
  const indexed = findings.map(finding => ({
    finding,
    entity: fold(finding.entity),
    notes: fold(finding.notes ?? ''),
    ids: [...new Set([finding.id, finding.originalId, ...finding.caseIds].map(fold))],
    time: finding.observedAt ? Date.parse(finding.observedAt) : null,
  }))

  const cases = summarizeCases(findings, unique)
  const unassigned = unique.filter(finding => finding.caseIds.length === 0).length
  const typeCounts = countBy(unique, finding => [finding.type])
  const types = FINDING_TYPES.filter(id => typeCounts.has(id)).map(id => ({
    id,
    count: typeCounts.get(id),
  }))

  function matchTerm(entry, term) {
    if (term.id && entry.ids.includes(term.token)) return true
    return matchesAny(entry.entity, term.patterns) || matchesAny(entry.notes, term.patterns)
  }

  /**
   * Higher is better: an identifier, the whole entity, the phrase inside the
   * entity, a query word in the entity, a stem or translation in the entity,
   * and last a match in the notes only.
   */
  function rank(entry, terms, phrase) {
    if (terms.some(term => term.id && entry.ids.includes(term.token))) return 5
    if (entry.entity === phrase) return 4
    if (phrase && matchesAny(entry.entity, [phrasePattern(phrase)])) return 3
    if (terms.some(term => matchesAny(entry.entity, term.exact))) return 2
    if (terms.some(term => matchesAny(entry.entity, term.patterns))) return 1
    return 0
  }

  function ownIdMatched(entry, terms) {
    const own = [entry.finding.id, entry.finding.originalId].map(fold)
    return terms.some(term => term.id && own.includes(term.token))
  }

  function search({
    query = '', type, caseId, observedFrom, observedTo, includeDuplicates = false,
    limit = DEFAULT_LIMIT, offset = 0,
  } = {}) {
    const terms = parseQuery(query)
    const phrase = terms.map(term => term.token).join(' ')
    const patterns = terms.flatMap(term => term.patterns)
    const caseFilter = caseId?.trim().toUpperCase()
    const from = observedFrom ? boundary(observedFrom, 'start') : null
    const to = observedTo ? boundary(observedTo, 'end') : null
    const hits = []
    let duplicatesHidden = 0

    for (const entry of indexed) {
      if (type && entry.finding.type !== type) continue
      if (caseFilter === 'NONE' && entry.finding.caseIds.length > 0) continue
      if (caseFilter && caseFilter !== 'NONE' && !entry.finding.caseIds.includes(caseFilter)) continue
      if ((from !== null || to !== null) && entry.time === null) continue
      if (from !== null && entry.time < from) continue
      if (to !== null && entry.time > to) continue
      if (!terms.every(term => matchTerm(entry, term))) continue
      // A duplicate stays visible when the query names its own ID.
      if (entry.finding.duplicateOf && !includeDuplicates && !ownIdMatched(entry, terms)) {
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
          ids: [entry.finding.id, entry.finding.originalId, ...entry.finding.caseIds]
            .filter((id, index, ids) => ids.indexOf(id) === index)
            .filter(id => terms.some(term => term.id && term.token === fold(id))),
        },
      })),
      total: hits.length,
      duplicatesHidden,
      limit,
      offset,
    }
  }

  /** Returns a finding with the other findings that name the same entity. */
  function get(id) {
    const finding = byId.get(id.trim().toUpperCase())
    if (!finding) return null
    const primary = finding.duplicateOf ?? finding.id
    const related = (byEntity.get(entityKey(finding)) ?? [])
      .filter(other => other.id !== primary && other.id !== finding.id)
      .map(other => ({
        id: other.id,
        type: other.type,
        caseIds: other.caseIds,
        observedAt: other.observedAt,
      }))
    return { ...finding, related }
  }

  return {
    search,
    get,
    listCases: () => ({ cases, unassigned }),
    metadata: () => ({
      total: unique.length,
      rows: findings.length,
      duplicates: findings.length - unique.length,
      types,
      cases: cases.map(({ id, count, rows }) => ({ id, count, rows })),
      unassigned,
      dataset: { sha256 },
    }),
  }
}

export async function loadFindings(path) {
  const input = await readFile(path)
  const sha256 = createHash('sha256').update(input).digest('hex')
  const text = input.toString('utf8').replace(/^\uFEFF/u, '')
  return createFindingsStore(JSON.parse(text), { sha256 })
}
