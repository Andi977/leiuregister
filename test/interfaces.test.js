import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { after, before, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createFindingsStore } from '../src/findings.js'
import { createApp } from '../src/http.js'

const protocolVersion = '2026-07-28'
const clientInfo = { name: 'leiuregister-test', version: '1.0.0' }
const store = createFindingsStore({
  findings: [
    { id: 'F-1', entity: 'Öökull', type: 'alias', caseId: ['C-1', 'C-2'], notes: 'Seos uurimises.' },
    { id: 'F-1', entity: 'example.test', type: 'domain', caseId: 'C-1', notes: 'Öökull in phishing kit.' },
  ],
})
const app = createApp(store)
let base

before(async () => {
  app.server.listen(0, '127.0.0.1')
  await once(app.server, 'listening')
  base = 'http://127.0.0.1:' + app.server.address().port
})

after(() => app.close())

function rpc(method, params = {}, { version = protocolVersion, omit, headers = {} } = {}) {
  const requestHeaders = new Headers({
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json',
    'MCP-Protocol-Version': version,
    'Mcp-Method': method,
    ...(params.name ? { 'Mcp-Name': params.name } : {}),
    ...headers,
  })
  if (omit) requestHeaders.delete(omit)
  return fetch(base + '/mcp', {
    method: 'POST',
    headers: requestHeaders,
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientInfo': clientInfo,
          'io.modelcontextprotocol/clientCapabilities': {},
        },
        ...params,
      },
    }),
  })
}

test('HTTP provides search, metadata and detail with a colliding id', async () => {
  const search = await fetch(base + '/api/findings?q=ookull&type=domain&caseId=C-1&limit=1')
  assert.equal(search.status, 200)
  const { findings, total } = await search.json()
  assert.equal(total, 1)
  assert.equal(findings[0].id, 'F-1~2')
  assert.deepEqual(findings[0].matches.notes, [[0, 6]])

  const detail = await fetch(base + '/api/findings/F-1~2')
  assert.equal(detail.status, 200)
  assert.equal((await detail.json()).originalId, 'F-1')

  const metadata = await fetch(base + '/api/metadata').then(response => response.json())
  assert.equal(metadata.total, 2)
  assert.deepEqual(metadata.cases, [{ id: 'C-1', count: 2, rows: 2 }, { id: 'C-2', count: 1, rows: 1 }])

  for (const query of ['limit=0', 'limit=101', 'offset=1e2', 'type=bad', 'q=first&q=second']) {
    assert.equal((await fetch(base + '/api/findings?' + query)).status, 400, query)
  }
  assert.equal((await fetch(base + '/api/findings/missing')).status, 404)
})

test('MCP uses discovery and stateless 2026-07-28 requests', async () => {
  const direct = await rpc('tools/list')
  assert.equal(direct.status, 200)
  assert.equal(direct.headers.get('mcp-session-id'), null)
  const toolNames = ['search_findings', 'get_finding', 'list_cases']
  assert.deepEqual((await direct.json()).result.tools.map(tool => tool.name), toolNames)

  const discover = await rpc('server/discover')
  assert.equal(discover.status, 200)
  const { result } = await discover.json()
  assert.deepEqual(result.supportedVersions, [protocolVersion])
  assert.deepEqual(result.capabilities.tools, { listChanged: false })
  assert.equal(result._meta['io.modelcontextprotocol/serverInfo'].name, 'leiuregister')

  const client = new Client(clientInfo, { versionNegotiation: { mode: { pin: protocolVersion } } })
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp')))
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), toolNames)

    const args = { query: 'ookull', type: 'domain', caseId: 'C-1', limit: 1 }
    const search = await client.callTool({ name: 'search_findings', arguments: args })
    const http = await fetch(base + '/api/findings?q=ookull&type=domain&caseId=C-1&limit=1')
    assert.deepEqual(search.structuredContent, await http.json())
    assert.deepEqual(JSON.parse(search.content[0].text), search.structuredContent)

    const detail = await client.callTool({ name: 'get_finding', arguments: { id: 'F-1~2' } })
    assert.deepEqual(detail.structuredContent, store.get('F-1~2'))

    const cases = await client.callTool({ name: 'list_cases' })
    assert.deepEqual(cases.structuredContent, store.listCases())

    const missing = await client.callTool({ name: 'get_finding', arguments: { id: 'missing' } })
    assert.equal(missing.isError, true)
    assert.equal(missing.structuredContent, undefined)
    assert.match(missing.content[0].text, /missing not found/u)
  } finally {
    await client.close()
  }
})

test('MCP accepts optional client identity and requires protocol capabilities', async () => {
  const versionOnly = { 'io.modelcontextprotocol/protocolVersion': protocolVersion }
  const anonymous = await rpc('tools/list', {
    _meta: { ...versionOnly, 'io.modelcontextprotocol/clientCapabilities': {} },
  })
  assert.equal(anonymous.status, 200)
  assert.equal((await anonymous.json()).result.tools.length, 3)

  const missingCapabilities = await rpc('tools/list', { _meta: versionOnly })
  assert.equal(missingCapabilities.status, 400)
  assert.equal((await missingCapabilities.json()).error.code, -32602)
})

test('MCP validates required transport headers, version, method and origin', async () => {
  const mismatches = [
    rpc('tools/list', {}, { omit: 'Mcp-Method' }),
    rpc('tools/list', {}, { headers: { 'Mcp-Method': 'server/discover' } }),
    rpc('tools/list', {}, { headers: { 'MCP-Protocol-Version': '2025-11-25' } }),
    rpc('tools/call', { name: 'list_cases' }, { headers: { 'Mcp-Name': 'get_finding' } }),
    rpc('tools/call', { name: 'list_cases' }, { omit: 'Mcp-Name' }),
  ]
  for (const response of await Promise.all(mismatches)) {
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error.code, -32020)
  }

  const unsupported = await rpc('tools/list', {}, { version: '2040-01-01' })
  assert.equal(unsupported.status, 400)
  const { error } = await unsupported.json()
  assert.equal(error.code, -32022)
  assert.deepEqual(error.data.supported, [protocolVersion])

  const unknown = await rpc('unknown/method')
  assert.equal(unknown.status, 404)
  assert.equal((await unknown.json()).error.code, -32601)

  assert.equal((await fetch(base + '/mcp')).status, 405)
  assert.equal((await fetch(base + '/mcp', { method: 'DELETE' })).status, 405)
  assert.equal((await rpc('tools/list', {}, { headers: { Origin: 'https://other.example' } })).status, 403)

  const status = await new Promise((resolve, reject) => {
    request(base + '/healthz', { headers: { Host: 'other.example' } }, response => {
      response.resume()
      resolve(response.statusCode)
    }).once('error', reject).end()
  })
  assert.equal(status, 403)
})
