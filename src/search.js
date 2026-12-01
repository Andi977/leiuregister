import { ENDINGS, GLOSSARY } from './glossary.js'

const graphemes = new Intl.Segmenter('et', { granularity: 'grapheme' })
const WORD_CHARACTER = /[\p{L}\p{N}]/u
const NATURAL_WORD = /^\p{L}+(?:-\p{L}+)*$/u
const ID_TOKEN = /^[FC]-\d+(?:~\d+)?$/u
const TYPOGRAPHIC_QUOTES = /[“”„‟«»]/gu
// Punctuation around a word, such as "(C-117)," or "@handle". Inner dots,
// hyphens and @ signs stay, so IP addresses, e-mails and IDs keep their form.
const EDGE_PUNCTUATION = /^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu
const SHORT_TERM = 3
const STEM_FROM = 6
const MIN_STEM = 5

/** Case- and diacritic-insensitive form used for both the index and queries. */
export function fold(text) {
  return text.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '')
}

const glossary = GLOSSARY.map(group => ({
  words: [...group.en, ...group.et].map(fold),
  roots: [
    ...group.en.map(root => ({ root: fold(root), endings: new Set(ENDINGS.en.map(fold)) })),
    ...group.et.map(root => ({ root: fold(root), endings: new Set(ENDINGS.et.map(fold)) })),
  ],
}))

function pattern(text) {
  // Short fragments match only at the start of a word, so "ip" finds
  // "IP-aadress" but not "Tühipüüdja".
  return { text, wordStart: text.length <= SHORT_TERM, wordEnd: false }
}

/**
 * Estonian and English inflect words with endings. A natural-language word of
 * six or more letters also matches words that start with it minus its last
 * two letters: "sisselogimine" finds "sisselogimisi", "domeeni" finds
 * "Domeen" and "attacks" finds "attack".
 */
function stem(token) {
  if (!NATURAL_WORD.test(token) || token.length < STEM_FROM) return null
  return token.slice(0, Math.max(MIN_STEM, token.length - 2))
}

/**
 * A word expands to its glossary group only if it is a glossary root followed
 * by an ending of the root's language, or an almost complete root. Identifiers
 * such as "user.lumen@flat.test" and unrelated words such as "dayton" or
 * "checksum" are not translated.
 */
function translations(token) {
  if (!NATURAL_WORD.test(token)) return []
  const words = []
  for (const group of glossary) {
    const related = group.roots.some(({ root, endings }) =>
      (token.startsWith(root) && endings.has(token.slice(root.length)))
      || (token.length >= 4 && root.startsWith(token) && root.length - token.length <= 2))
    if (related) words.push(...group.words)
  }
  return words
}

function normalizeQuotes(query) {
  const text = query.replace(TYPOGRAPHIC_QUOTES, '"')
  // An unmatched quote would otherwise be searched as a character.
  const quotes = text.split('"').length - 1
  return quotes % 2 === 0 ? text : text.replace(/"(?=[^"]*$)/u, ' ')
}

/**
 * Splits a query into terms. Every term must match the entity, the notes or
 * an identifier. Quoted text is matched as one exact phrase of whole words.
 */
export function parseQuery(query = '') {
  const terms = []
  const seen = new Set()
  for (const [, quoted, word] of normalizeQuotes(query).matchAll(/"([^"]*)"|(\S+)/gu)) {
    const raw = quoted ?? word.replace(EDGE_PUNCTUATION, '')
    const token = fold(raw).trim().replace(/\s+/gu, ' ')
    if (!token || seen.has(token)) continue
    seen.add(token)

    if (quoted !== undefined) {
      const phrase = { text: token, wordStart: true, wordEnd: true }
      terms.push({ token, id: ID_TOKEN.test(token), patterns: [phrase], exact: [phrase] })
      continue
    }
    const tokenStem = stem(token)
    const alternatives = new Map([[token, pattern(token)]])
    if (tokenStem) alternatives.set(tokenStem, { text: tokenStem, wordStart: true, wordEnd: false })
    for (const word of translations(token)) {
      if (!alternatives.has(word)) alternatives.set(word, pattern(word))
    }
    terms.push({
      token,
      id: ID_TOKEN.test(token),
      patterns: [...alternatives.values()],
      exact: [pattern(token)],
    })
  }
  return terms
}

/** True when the character at index is outside the text or not a letter or digit. */
function isBoundary(text, index) {
  return index < 0 || index >= text.length || !WORD_CHARACTER.test(text[index])
}

function occurrences(foldedText, { text, wordStart, wordEnd }) {
  const found = []
  for (let at = foldedText.indexOf(text); at !== -1; at = foldedText.indexOf(text, at + 1)) {
    const end = at + text.length
    if (wordStart && !isBoundary(foldedText, at - 1)) continue
    if (wordEnd && !isBoundary(foldedText, end)) continue
    found.push([at, end])
  }
  return found
}

export function matchesAny(foldedText, patterns) {
  return patterns.some(item => occurrences(foldedText, item).length > 0)
}

/** The same rule as for query terms, applied to a whole phrase. */
export function phrasePattern(text) {
  return pattern(text)
}

/**
 * Returns highlight ranges as UTF-16 indexes in the original text. Each pair
 * is an inclusive start and an exclusive end. Folding can change the length
 * of a grapheme, so ranges are mapped back through grapheme boundaries.
 */
export function highlights(text, foldedText, patterns) {
  const found = patterns.flatMap(item => occurrences(foldedText, item))
  if (found.length === 0) return []

  const positions = []
  for (const { index, segment } of graphemes.segment(text)) {
    const span = [index, index + segment.length]
    for (let unit = 0; unit < fold(segment).length; unit += 1) positions.push(span)
  }

  found.sort((first, second) => first[0] - second[0] || second[1] - first[1])
  const ranges = []
  for (const [from, to] of found) {
    const start = positions[from][0]
    const end = positions[to - 1][1]
    const previous = ranges.at(-1)
    if (previous && start <= previous[1]) previous[1] = Math.max(end, previous[1])
    else ranges.push([start, end])
  }
  return ranges
}
