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
const params = new URLSearchParams(location.search)
const state = Object.fromEntries(
  ['q', 'type', 'caseId', 'offset'].map(name => [name, params.get(name) ?? '']),
)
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

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (className) node.className = className
  return node
}

async function getJson(url) {
  const response = await fetch(url)
  if (!response.ok) {
    const error = new Error('HTTP ' + response.status)
    error.status = response.status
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

function findingRow(finding) {
  const row = element('tr')
  row.setAttribute('role', 'row')

  const entity = element('a', undefined, 'entity')
  entity.href = pageUrl({ id: finding.id })
  highlight(entity, finding.entity, finding.matches.entity)

  const summary = element('td', undefined, 'summary-cell')
  summary.append(entity, element('span', finding.id, 'result-id'))
  if (finding.notes) {
    const notes = element('p', undefined, 'note-text')
    highlight(notes, finding.notes, finding.matches.notes)
    summary.append(notes)
  }

  const type = element('td')
  type.append(element('span', labels[finding.type], 'type-label'))

  const cases = element('td', finding.caseIds.join(', ') || 'Määramata')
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

  const first = number.format(data.offset + 1)
  const last = number.format(data.offset + data.findings.length)
  const count = number.format(data.total) + (data.total === 1 ? ' leid' : ' leidu')
  const range = first === last ? first : first + '–' + last
  status.textContent = data.total === 1 ? count : count + ' · kuvatakse ' + range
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

async function browse() {
  byId('q').value = state.q
  byId('reset').hidden = !Object.values(state).some(Boolean)
  const query = new URLSearchParams(Object.entries(state).filter(([, value]) => value))
  const form = byId('search-form')
  const type = byId('type')
  const caseId = byId('caseId')
  try {
    const [metadata, data] = await Promise.all([
      getJson('/api/metadata'),
      getJson('/api/findings?' + query),
    ])
    fillOptions(type, metadata.types, state.type, id => labels[id])
    fillOptions(caseId, metadata.cases, state.caseId, id => id)
    type.addEventListener('change', () => form.requestSubmit())
    caseId.addEventListener('change', () => form.requestSubmit())
    renderPage(data)
  } catch (error) {
    byId('results-status').textContent = error.status === 400
      ? 'Otsingu parameetrid on vigased. Tühjenda filtrid ja proovi uuesti.'
      : 'Leidude laadimine ebaõnnestus. Värskenda lehte ja proovi uuesti.'
  }
}

function showSource(finding) {
  const container = byId('detail-source')
  if (finding.sourceUrl) {
    const link = element('a', finding.sourceUrl)
    link.href = finding.sourceUrl
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    container.append(link)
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
    const type = byId('detail-type')
    type.append(element('span', labels[finding.type], 'type-label'))
    if (finding.typeOriginal && finding.typeOriginal !== finding.type) {
      type.append(element('small', 'Algne tüüp ' + finding.typeOriginal, 'original-type'))
    }
    byId('detail-cases').textContent = finding.caseIds.join(', ') || 'Määramata'
    byId('detail-time').replaceChildren(timeElement(finding.observedAt, detailTime))
    byId('detail-notes').textContent = finding.notes || 'Märkmed puuduvad.'
    showSource(finding)
    status.hidden = true
    byId('detail').hidden = false
  } catch (error) {
    status.textContent = error.status === 404
      ? 'Leidu ei leitud.'
      : 'Leiu laadimine ebaõnnestus. Värskenda lehte ja proovi uuesti.'
  }
}

if (params.has('id')) {
  await showDetail(params.get('id'))
} else {
  await browse()
}
