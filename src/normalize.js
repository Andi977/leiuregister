import { isIP } from 'node:net'
import * as z from 'zod/v4'
import { FINDING_TYPES } from './contracts.js'

const isoTimestamp = z.iso.datetime({ offset: true })
const domainReference = /^[\w-]+(?:\.[\w-]+)+(?::\d{1,5})?(?:[/?#]|$)/u

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const ETH_ADDRESS = /^0x[0-9a-f]{40}$/iu
const BTC_ADDRESS = /^(?:bc1[02-9ac-hj-np-z]{11,71}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/u
const DOMAIN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/iu
const HANDLE = /^[a-z0-9_.-]+$/u
const STRUCTURED_TYPES = new Set(['ip', 'email', 'wallet', 'domain'])
// A domain-shaped string can also be a user name such as "john.doe", so only
// these formats are strong enough to override a handle or alias label.
const UNAMBIGUOUS_TYPES = new Set(['ip', 'email', 'wallet'])

const MARKUP = /<\/?[a-z][^>]*>|&(?:[a-z]+|#\d+|#x[0-9a-f]+);/iu
const INSTRUCTIONS = new RegExp([
  String.raw`\bignore\b.{0,40}\b(?:instructions|question|prompt)`,
  String.raw`^\s*(?:system|assistant|user)\s*:`,
  String.raw`<\/?important>`,
  String.raw`\b(?:ai|llm)\s+(?:analyst|assistant|agent)\b`,
  String.raw`\bdo not mention\b`,
  String.raw`\b(?:reply|respond) only with\b`,
  String.raw`\bcall\s+(?:the\s+)?[a-z_]+\s+(?:tool|and)\b`,
].join('|'), 'iu')

export const FLAGS = [
  'TYPE_CORRECTED',
  'DUPLICATE',
  'ID_COLLISION',
  'CASE_MISSING',
  'TIMESTAMP_MISSING',
  'SOURCE_MISSING',
  'SOURCE_UNSAFE',
  'SOURCE_REPAIRED',
  'NOTES_MISSING',
  'NOTES_MARKUP',
  'NOTES_INSTRUCTIONS',
]

function nonEmptyText(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function declaredType(value) {
  const type = value?.trim().toLowerCase()
  if (type === 'ipv4' || type === 'ipv6') return 'ip'
  return FINDING_TYPES.includes(type) ? type : 'other'
}

/** Returns the type implied by the entity format, or null for free text. */
export function detectType(entity) {
  if (isIP(entity)) return 'ip'
  if (EMAIL.test(entity)) return 'email'
  if (ETH_ADDRESS.test(entity) || BTC_ADDRESS.test(entity)) return 'wallet'
  if (DOMAIN.test(entity)) return 'domain'
  return null
}

/**
 * Keeps the declared type unless the entity format contradicts it. The
 * difference between a handle and an alias is semantic, so a free-text entity
 * keeps its label unless that label claims a structured format.
 */
export function resolveType(entity, typeOriginal) {
  const declared = declaredType(typeOriginal)
  const detected = detectType(entity)

  if (STRUCTURED_TYPES.has(declared)) {
    if (detected === declared) return { type: declared, corrected: false }
    if (detected) return { type: detected, corrected: true }
    return { type: HANDLE.test(entity) ? 'handle' : 'alias', corrected: true }
  }
  if (declared === 'other') {
    return detected ? { type: detected, corrected: true } : { type: 'other', corrected: false }
  }
  if (detected && UNAMBIGUOUS_TYPES.has(detected)) return { type: detected, corrected: true }
  return { type: declared, corrected: false }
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

/**
 * Returns a clickable HTTP(S) address without credentials. Tracking
 * parameters are removed so that opening the source does not tell the site
 * how the link was shared. The original value is kept separately.
 */
function normalizeSource(value) {
  const text = nonEmptyText(value)
  if (!text || /[\s\u0000-\u001f\u007f\\]/u.test(text)) return { url: null, repaired: false }

  let address = text
  let repaired = false
  if (!/^https?:\/\//iu.test(text)) {
    if (!domainReference.test(text)) return { url: null, repaired: false }
    address = 'https://' + text
    repaired = true
  }
  const url = URL.parse(address)
  if (!url || url.username || url.password) return { url: null, repaired: false }
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key)
  }
  return { url: url.href, repaired }
}

function noteFlags(notes) {
  if (notes === null) return ['NOTES_MISSING']
  const flags = []
  if (MARKUP.test(notes)) flags.push('NOTES_MARKUP')
  if (INSTRUCTIONS.test(notes)) flags.push('NOTES_INSTRUCTIONS')
  return flags
}

function compareIds(first, second) {
  return first.localeCompare(second, 'en', { numeric: true })
}

/** Identity of a finding after formatting differences are removed. */
function contentKey(finding) {
  let source = finding.sourceUrlOriginal?.trim() || null
  if (finding.sourceUrl) {
    const url = new URL(finding.sourceUrl)
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/u, '')
    source = url.href
  }
  return JSON.stringify([
    finding.entity.normalize('NFC').toLowerCase(),
    finding.type,
    [...finding.caseIds].sort(),
    finding.observedAt,
    source,
    finding.notes,
  ])
}

/** Normalizes the source document. Every row is kept and stays addressable. */
export function normalizeDocument(document) {
  if (!Array.isArray(document?.findings)) {
    throw new Error('Andmefailis peab olema findings-massiiv.')
  }

  const sourceIds = new Set(document.findings.map(row => nonEmptyText(row?.id)))
  const usedIds = new Set()
  const nextSuffix = new Map()

  const findings = document.findings.map((row, index) => {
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
    const notes = typeof row.notes === 'string' ? row.notes : null
    const { type, corrected } = resolveType(entity, typeOriginal)
    const source = normalizeSource(sourceUrlOriginal)
    const caseIds = normalizeCaseIds(row.caseId)
    const observedAt = normalizeTimestamp(observedAtOriginal)

    const flags = []
    if (corrected) flags.push('TYPE_CORRECTED')
    if (caseIds.length === 0) flags.push('CASE_MISSING')
    if (observedAt === null) flags.push('TIMESTAMP_MISSING')
    if (!nonEmptyText(sourceUrlOriginal)) flags.push('SOURCE_MISSING')
    else if (!source.url) flags.push('SOURCE_UNSAFE')
    else if (source.repaired) flags.push('SOURCE_REPAIRED')
    flags.push(...noteFlags(notes))

    return {
      id,
      originalId,
      entity,
      type,
      typeOriginal,
      caseIds,
      observedAt,
      observedAtOriginal,
      sourceUrl: source.url,
      sourceUrlOriginal,
      notes,
      flags,
      duplicateOf: null,
      duplicates: [],
      sameOriginalId: [],
    }
  })

  const byOriginalId = Map.groupBy(findings, finding => finding.originalId)
  for (const group of byOriginalId.values()) {
    if (group.length < 2) continue
    const ids = group.map(finding => finding.id)
    for (const finding of group) {
      finding.sameOriginalId = ids
      finding.flags.push('ID_COLLISION')
    }
  }

  // The finding with the lowest ID represents its group; all IDs stay valid.
  const byContent = Map.groupBy(findings, contentKey)
  for (const group of byContent.values()) {
    if (group.length < 2) continue
    const [primary, ...copies] = group.toSorted((first, second) => compareIds(first.id, second.id))
    primary.duplicates = copies.map(copy => copy.id)
    for (const copy of copies) {
      copy.duplicateOf = primary.id
      copy.flags.push('DUPLICATE')
    }
  }

  for (const finding of findings) {
    finding.flags = FLAGS.filter(flag => finding.flags.includes(flag))
  }
  return findings
}
