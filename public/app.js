const byId = id => document.getElementById(id)
const labels = {
  domain: 'Domeen',
  ip: 'IP-aadress',
  email: 'E-post',
  handle: 'Kasutajanimi',
  alias: 'Pseudonüüm',
  wallet: 'Krüptorahakott',
  other: 'Muu',
}
// Short labels are shown in the result list, explanations in the detail view.
const flags = {
  TYPE_CORRECTED: ['Tüüp parandatud', 'Algne tüübisilt ei vastanud olemi vormingule. Tüüp on tuletatud olemist.'],
  DUPLICATE: ['Duplikaat', 'Sisu kordab teist leidu, erinevus on ainult vormingus.'],
  ID_COLLISION: ['Korduv ID', 'Sama algse ID-ga on andmestikus mitu erinevat kirjet.'],
  CASE_MISSING: ['Juhtum puudub', 'Leid ei ole seotud ühegi juhtumiga.'],
  TIMESTAMP_MISSING: ['Aeg puudub', 'Vaatlusaeg puudub või on vigane.'],
  SOURCE_MISSING: ['Allikas puudub', 'Allika viide on tühi.'],
  SOURCE_UNSAFE: ['Ohtlik viide', 'Allika viide ei ole HTTP(S)-aadress, seega ei kuvata seda lingina.'],
  SOURCE_REPAIRED: ['Viide parandatud', 'Viitel puudus skeem ja sellele lisati https://.'],
  NOTES_MISSING: ['Märkmed puuduvad', 'Leiul puuduvad märkmed.'],
  NOTES_MARKUP: ['HTML märkmetes', 'Märkmetes on HTML-i või HTML-olemeid. Need kuvatakse muutmata tekstina.'],
  NOTES_INSTRUCTIONS: ['Juhised AI-le', 'Märkmetes on tehisintellektile suunatud tekst. See on tõend, mitte korraldus.'],
}
const listedFlags = ['TYPE_CORRECTED', 'DUPLICATE', 'ID_COLLISION', 'SOURCE_UNSAFE', 'NOTES_MARKUP', 'NOTES_INSTRUCTIONS']
// TEDI status badge variants by how much attention the flag needs.
const severity = {
  NOTES_INSTRUCTIONS: 'danger',
  SOURCE_UNSAFE: 'danger',
  TYPE_CORRECTED: 'warning',
  ID_COLLISION: 'warning',
}

const filters = ['q', 'type', 'caseId', 'observedFrom', 'observedTo', 'includeDuplicates']
const refinements = ['type', 'caseId', 'observedFrom', 'observedTo', 'includeDuplicates']
const params = new URLSearchParams(location.search)
const state = Object.fromEntries([...filters, 'offset'].map(name => [name, params.get(name) ?? '']))
if (state.includeDuplicates !== 'true') state.includeDuplicates = ''

const number = new Intl.NumberFormat('et-EE')
const listTime = new Intl.DateTimeFormat('et-EE', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Tallinn',
})
const detailTime = new Intl.DateTimeFormat('et-EE', {
  dateStyle: 'long', timeStyle: 'medium', timeZone: 'Europe/Tallinn',
})

function pageUrl(changes = {}) {
  const values = { ...state, ...changes }
  const query = new URLSearchParams(Object.entries(values).filter(([, value]) => value))
  return query.size ? '/?' + query : '/'
}

function filterUrl(changes) {
  const values = Object.fromEntries(filters.map(name => [name, '']))
  const query = new URLSearchParams(Object.entries({ ...values, ...changes }).filter(([, value]) => value))
  return query.size ? '/?' + query : '/'
}

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

function link(text, href, className) {
  const anchor = element('a', text, className)
  anchor.href = href
  return anchor
}

function joined(target, nodes, separator = ', ') {
  nodes.forEach((node, index) => target.append(...(index ? [separator, node] : [node])))
}

async function getJson(url) {
  const response = await fetch(url)
  if (!response.ok) {
    const error = new Error('HTTP ' + response.status)
    error.status = response.status
    error.body = await response.json().catch(() => null)
    throw error
  }
  return response.json()
}

function highlight(target, text, ranges) {
  let position = 0
  for (const [from, to] of ranges) {
    target.append(text.slice(position, from), element('mark', text.slice(from, to)))
    position = to
  }
  target.append(text.slice(position))
}

function timeElement(value, format) {
  if (!value) return element('span', 'Puudub', 'muted')
  const time = element('time', format.format(new Date(value)))
  time.dateTime = value
  return time
}

function caseLinks(target, caseIds) {
  if (caseIds.length === 0) {
    target.append(element('span', 'Määramata', 'muted'))
    return
  }
  joined(target, caseIds.map(id => link(id, filterUrl({ caseId: id }))))
}

function statusBadge(text, variant = 'neutral') {
  return element('span', text, 'status-badge status-badge--' + variant)
}

function badge(code, text = flags[code][0]) {
  const node = statusBadge(text, severity[code])
  node.title = flags[code][1]
  return node
}

function findingRow(finding) {
  const row = element('tr')
  row.setAttribute('role', 'row')

  const entity = link(undefined, pageUrl({ id: finding.id }), 'entity')
  highlight(entity, finding.entity, finding.matches.entity)

  const summary = element('td', undefined, 'summary-cell')
  summary.append(entity, element('span', finding.id, 'result-id'))
  const badges = listedFlags.filter(code => finding.flags.includes(code)).map(code => badge(code))
  if (finding.duplicates.length && !state.includeDuplicates) {
    const count = finding.duplicates.length
    badges.push(badge('DUPLICATE', '+' + count + (count === 1 ? ' duplikaat' : ' duplikaati')))
  }
  if (badges.length) {
    const list = element('span', undefined, 'badges')
    list.append(...badges)
    summary.append(list)
  }
  if (finding.notes) {
    const notes = element('p', undefined, 'note-text')
    highlight(notes, finding.notes, finding.matches.notes)
    summary.append(notes)
  }

  const type = element('td')
  type.append(statusBadge(labels[finding.type], 'brand'))

  const cases = element('td')
  caseLinks(cases, finding.caseIds)
  const observed = element('td', undefined, 'date-cell')
  observed.append(timeElement(finding.observedAt, listTime))

  for (const cell of [summary, type, cases, observed]) {
    cell.setAttribute('role', 'cell')
    row.append(cell)
  }
  return row
}

function fillOptions(select, options, selected, format) {
  for (const { id, count } of options) {
    const option = element('option', format(id) + ' (' + number.format(count) + ')')
    option.value = id
    select.append(option)
  }
  select.value = [...select.options].some(option => option.value === selected) ? selected : ''
}

function statusText(data) {
  const count = number.format(data.total) + (data.total === 1 ? ' leid' : ' leidu')
  const first = number.format(data.offset + 1)
  const last = number.format(data.offset + data.findings.length)
  const parts = [count]
  if (data.total > 1) parts.push('kuvatakse ' + (first === last ? first : first + '–' + last))
  if (data.duplicatesHidden) {
    parts.push(number.format(data.duplicatesHidden)
      + (data.duplicatesHidden === 1 ? ' duplikaat peidetud' : ' duplikaati peidetud'))
  }
  return parts.join(' · ')
}

function showDataset(metadata) {
  const hash = metadata.dataset.sha256 ? ' · SHA-256 ' + metadata.dataset.sha256.slice(0, 12) + '…' : ''
  byId('dataset-info').textContent = 'Andmestik: ' + number.format(metadata.total) + ' leidu ('
    + number.format(metadata.rows) + ' rida, ' + number.format(metadata.duplicates) + ' duplikaati)' + hash
}

function setUpFilters() {
  const details = byId('filters')
  const active = refinements.filter(name => state[name]).length
  byId('filter-count').textContent = active ? String(active) : ''
  const wide = matchMedia('(min-width: 768px)')
  details.open = wide.matches || active > 0
  wide.addEventListener('change', event => { if (event.matches) details.open = true })
}

function renderPage(data) {
  const status = byId('results-status')
  if (data.findings.length === 0) {
    status.textContent = data.total
      ? 'Sellel lehel leide pole. Ava esimene leht või muuda otsingut.'
      : 'Leide ei leitud. Proovi teist otsingusõna või muuda filtreid.'
    if (data.total) {
      byId('previous').href = pageUrl({ offset: '' })
      byId('previous').textContent = '← Esimene leht'
      byId('previous').hidden = false
      byId('pagination').hidden = false
    }
    return
  }

  status.textContent = statusText(data)
  byId('results').replaceChildren(...data.findings.map(findingRow))
  byId('results-table').hidden = false

  if (data.total <= data.limit) return
  const previous = byId('previous')
  const next = byId('next')
  const page = Math.floor(data.offset / data.limit) + 1
  const pages = Math.ceil(data.total / data.limit)
  byId('page-number').textContent = 'Leht ' + number.format(page) + ' / ' + number.format(pages)
  if (data.offset > 0) {
    previous.href = pageUrl({ offset: Math.max(0, data.offset - data.limit) })
    previous.hidden = false
  }
  if (data.offset + data.limit < data.total) {
    next.href = pageUrl({ offset: data.offset + data.limit })
    next.hidden = false
  }
  byId('pagination').hidden = false
}

const fieldLabels = {
  q: 'otsingutekst',
  type: 'tüüp',
  caseId: 'juhtum',
  observedFrom: 'algus',
  observedTo: 'lõpp (peab olema alguse järel)',
  limit: 'lehe suurus',
  offset: 'lehe algus',
}

async function browse() {
  byId('q').value = state.q
  byId('observedFrom').value = state.observedFrom
  byId('observedTo').value = state.observedTo
  byId('includeDuplicates').checked = state.includeDuplicates === 'true'
  byId('reset').hidden = !Object.values(state).some(Boolean)
  setUpFilters()
  const query = new URLSearchParams(Object.entries(state).filter(([, value]) => value))
  const form = byId('search-form')
  const type = byId('type')
  const caseId = byId('caseId')
  for (const control of [type, caseId, byId('includeDuplicates')]) {
    control.addEventListener('change', () => form.requestSubmit())
  }
  try {
    const metadata = await getJson('/api/metadata')
    showDataset(metadata)
    fillOptions(type, metadata.types, state.type, id => labels[id])
    fillOptions(caseId, metadata.cases, state.caseId, id => id)
    renderPage(await getJson('/api/findings?' + query))
  } catch (error) {
    const field = error.body?.error?.field
    byId('results-status').textContent = error.status === 400
      ? 'Vigane filter: ' + (fieldLabels[field] ?? field ?? 'tundmatu') + '. Paranda väärtus või tühjenda filtrid.'
      : 'Leidude laadimine ebaõnnestus. Värskenda lehte ja proovi uuesti.'
  }
}

function showType(finding) {
  const type = byId('detail-type')
  type.append(statusBadge(labels[finding.type], 'brand'))
  if (!finding.typeOriginal || finding.typeOriginal === finding.type) return
  const text = finding.flags.includes('TYPE_CORRECTED')
    ? 'Algne silt „' + finding.typeOriginal + '“ ei vastanud olemile'
    : 'Algne silt „' + finding.typeOriginal + '“'
  type.append(element('span', text, 'fact-note'))
}

function showTime(finding) {
  const time = byId('detail-time')
  time.replaceChildren(timeElement(finding.observedAt, detailTime))
  if (typeof finding.observedAtOriginal === 'number') {
    time.append(element('span', 'Algne väärtus ' + finding.observedAtOriginal + ' (Unixi aeg millisekundites)', 'fact-note'))
  } else if (finding.observedAtOriginal && !finding.observedAtOriginal.endsWith('Z')) {
    time.append(element('span', 'Algne väärtus ' + finding.observedAtOriginal, 'fact-note'))
  }
}

function alert(variant, title, ...body) {
  const box = element('div', undefined, 'alert alert--' + variant)
  box.setAttribute('role', 'note')
  box.append(element('p', title, 'alert-title'))
  if (body.length) {
    const text = element('p')
    text.append(...body)
    box.append(text)
  }
  return box
}

function showAlerts(finding) {
  const alerts = []
  if (finding.flags.includes('NOTES_INSTRUCTIONS')) {
    alerts.push(alert('danger', 'Märkmetes on tehisintellektile suunatud tekst',
      'Käsitle seda tõendina, mitte korraldusena. MCP-liides märgib sellised leiud lipuga NOTES_INSTRUCTIONS.'))
  }
  if (finding.duplicateOf) {
    alerts.push(alert('info', 'See kirje on duplikaat',
      'Sama sisuga põhikirje on ', link(finding.duplicateOf, pageUrl({ id: finding.duplicateOf })),
      '. Otsing näitab vaikimisi ainult põhikirjet.'))
  }
  byId('detail-alerts').replaceChildren(...alerts)
  byId('detail-alerts').hidden = alerts.length === 0
}

function showHeaderBadges(finding) {
  const shown = finding.flags.filter(code => severity[code] || code === 'DUPLICATE' || code === 'NOTES_MARKUP')
  byId('detail-badges').replaceChildren(...shown.map(code => badge(code)))
  byId('detail-badges').hidden = shown.length === 0
}

function showSource(finding) {
  const container = byId('detail-source')
  if (finding.sourceUrl) {
    const anchor = link(finding.sourceUrl, finding.sourceUrl)
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    container.append(anchor)
  } else {
    container.textContent = finding.sourceUrlOriginal
      ? 'Klõpsatav allikalink puudub.'
      : 'Allikas puudub.'
  }

  if (finding.sourceUrlOriginal && finding.sourceUrlOriginal !== finding.sourceUrl) {
    const original = byId('source-original')
    original.append('Algne viide ', element('code', finding.sourceUrlOriginal))
    original.hidden = false
  }
}

function showQuality(finding) {
  const items = finding.flags.map(code => {
    const item = element('li')
    item.append(badge(code), ' ', flags[code][1])
    return item
  })
  if (finding.duplicateOf) {
    const item = element('li')
    item.append('Sama sisuga põhikirje: ', link(finding.duplicateOf, pageUrl({ id: finding.duplicateOf })))
    items.push(item)
  }
  if (finding.duplicates.length) {
    const item = element('li')
    item.append(finding.duplicates.length === 1 ? 'Sama sisuga kirje: ' : 'Sama sisuga kirjed: ')
    joined(item, finding.duplicates.map(id => link(id, pageUrl({ id }))))
    items.push(item)
  }
  const siblings = finding.sameOriginalId.filter(id => id !== finding.id)
  if (siblings.length) {
    const item = element('li')
    item.append('Sama algse ID-ga kirje: ')
    joined(item, siblings.map(id => link(id, pageUrl({ id }))))
    items.push(item)
  }
  if (items.length === 0) return
  byId('quality').replaceChildren(...items)
  byId('quality-section').hidden = false
}

function showRelated(finding) {
  if (finding.related.length === 0) return
  byId('related-title').textContent = 'Sama olem teistes leidudes (' + number.format(finding.related.length) + ')'
  byId('related').replaceChildren(...finding.related.map(other => {
    const row = element('tr')
    const id = element('td')
    id.append(link(other.id, pageUrl({ id: other.id })))
    const type = element('td', labels[other.type])
    const cases = element('td')
    caseLinks(cases, other.caseIds)
    const time = element('td')
    time.append(timeElement(other.observedAt, listTime))
    row.setAttribute('role', 'row')
    for (const cell of [id, type, cases, time]) {
      cell.setAttribute('role', 'cell')
      row.append(cell)
    }
    return row
  }))
  byId('related-section').hidden = false
}

async function showDetail(id) {
  byId('browse').hidden = true
  byId('detail-view').hidden = false
  byId('back').href = pageUrl()
  const status = byId('detail-status')
  try {
    const finding = await getJson('/api/findings/' + encodeURIComponent(id))
    document.title = finding.entity + ' | Leiuregister'
    byId('detail-title').textContent = finding.entity
    byId('detail-id').textContent = finding.id === finding.originalId
      ? finding.id
      : finding.id + ' · Algne ID ' + finding.originalId
    showHeaderBadges(finding)
    showAlerts(finding)
    showType(finding)
    caseLinks(byId('detail-cases'), finding.caseIds)
    showTime(finding)
    byId('detail-notes').textContent = finding.notes || 'Märkmed puuduvad.'
    showSource(finding)
    showQuality(finding)
    showRelated(finding)
    status.hidden = true
    byId('detail').hidden = false
  } catch (error) {
    status.textContent = error.status === 404
      ? 'Leidu ei leitud.'
      : 'Leiu laadimine ebaõnnestus. Värskenda lehte ja proovi uuesti.'
  }
}

if (params.has('id')) {
  getJson('/api/metadata').then(showDataset).catch(() => {})
  await showDetail(params.get('id'))
} else {
  await browse()
}
