import { GLOSSARY } from './glossary.js'

const graphemes = new Intl.Segmenter('et', { granularity: 'grapheme' })
const WORD_CHARACTER = /[\p{L}\p{N}]/u
const NATURAL_WORD = /^\p{L}+(?:-\p{L}+)*$/u
const ID_TOKEN = /^[FC]-\d+(?:~\d+)?$/u
const SHORT_TERM = 3
const STEM_FROM = 6
const MIN_STEM = 5

/** Case- and diacritic-insensitive form used for both the index and queries. */
export function fold(text) {
  return text.toUpperCase().normalize('NFD').replace(/\p{M}/gu, '')
}

const glossary = GLOSSARY.map(group => group.map(fold))

function pattern(text) {
  // Short fragments match only at the start of a word, so "ip" finds
  // "IP-aadress" but not "Tühipüüdja".
  return { text, wordStart: text.length <= SHORT_TERM }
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

function translations(token, tokenStem) {
  const words = []
  for (const group of glossary) {
    const related = group.some(word =>
      token.startsWith(word)
      || (tokenStem && tokenStem.startsWith(word))
      || (token.length >= 4 && word.startsWith(token)))
    if (related) words.push(...group)
  }
  return words
}

/**
 * Splits a query into terms. Every term must match the entity, the notes or
 * an identifier. Quoted text is matched as one exact phrase.
 */
export function parseQuery(query = '') {
  const terms = []
  const seen = new Set()
  for (const [, quoted, word] of query.matchAll(/"([^"]*)"|(\S+)/gu)) {
    const token = fold(quoted ?? word).trim().replace(/\s+/gu, ' ')
    if (!token || seen.has(token)) continue
    seen.add(token)

    if (quoted !== undefined) {
      terms.push({ token, id: false, patterns: [pattern(token)], exact: [pattern(token)] })
      continue
    }
    const tokenStem = stem(token)
    const alternatives = new Map([[token, pattern(token)]])
    if (tokenStem) alternatives.set(tokenStem, { text: tokenStem, wordStart: true })
    for (const word of translations(token, tokenStem)) {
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

function isWordStart(text, at) {
  return at === 0 || !WORD_CHARACTER.test(text[at - 1])
}

function occurrences(foldedText, { text, wordStart }) {
  const found = []
  for (let at = foldedText.indexOf(text); at !== -1; at = foldedText.indexOf(text, at + 1)) {
    if (!wordStart || isWordStart(foldedText, at)) found.push([at, at + text.length])
  }
  return found
}

export function matchesAny(foldedText, patterns) {
  return patterns.some(item => occurrences(foldedText, item).length > 0)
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
