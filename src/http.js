import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { hostHeaderValidation, originValidation } from '@modelcontextprotocol/node'
import { findingInput, searchInput } from './contracts.js'
import { createFindingsMcp } from './mcp.js'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
])
const searchParams = new Map([
  ['q', 'query'],
  ['type', 'type'],
  ['caseId', 'caseId'],
  ['observedFrom', 'observedFrom'],
  ['observedTo', 'observedTo'],
  ['includeDuplicates', 'includeDuplicates'],
  ['limit', 'limit'],
  ['offset', 'offset'],
])
const booleans = new Map([['true', true], ['1', true], ['false', false], ['0', false]])

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function sendError(response, status, code, message, field) {
  sendJson(response, status, { error: { code, message, ...(field ? { field } : {}) } })
}

function hostname(header) {
  if (!header) return null
  return URL.parse('http://' + header)?.hostname.toLowerCase() ?? null
}

function searchFindings(response, params, store) {
  const input = {}
  for (const [key, value] of params) {
    if (!searchParams.has(key) || params.getAll(key).length > 1) {
      return sendError(response, 400, 'INVALID_QUERY', 'Tundmatu või korduv otsinguparameeter.', key)
    }
    if (value === '' && key !== 'q') continue
    const field = searchParams.get(key)
    if ((key === 'limit' || key === 'offset') && /^\d+$/u.test(value)) input[field] = Number(value)
    else if (key === 'includeDuplicates' && booleans.has(value)) input[field] = booleans.get(value)
    else input[field] = value
  }

  const parsed = searchInput.safeParse(input)
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0]
    const key = [...searchParams].find(([, name]) => name === field)?.[0] ?? field
    return sendError(response, 400, 'INVALID_QUERY', 'Vigane otsinguparameeter.', key)
  }
  sendJson(response, 200, store.search(parsed.data))
}

function getFinding(response, encodedId, store) {
  let id
  try {
    id = decodeURIComponent(encodedId)
  } catch {
    return sendError(response, 400, 'INVALID_ID', 'Vigane leiu ID.')
  }
  const parsed = findingInput.safeParse({ id })
  if (!parsed.success) return sendError(response, 400, 'INVALID_ID', 'Vigane leiu ID.')

  const finding = store.get(parsed.data.id)
  if (!finding) return sendError(response, 404, 'NOT_FOUND', 'Leidu ei leitud.')
  sendJson(response, 200, finding)
}

/**
 * Creates the HTTP server. Only local host names are accepted unless more are
 * listed in allowedHosts. This guards the read-only API and MCP endpoint
 * against DNS rebinding from a web page in the analyst's browser.
 */
export function createApp(store, { allowedHosts = [] } = {}) {
  const hosts = [...new Set([...LOCAL_HOSTS, ...allowedHosts.map(host => host.toLowerCase())])]
  const validateMcpHost = hostHeaderValidation(hosts)
  const validateOrigin = originValidation(hosts)
  const mcp = createFindingsMcp(store)

  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('Content-Security-Policy', [
      "default-src 'none'", "script-src 'self'", "style-src 'self'", "connect-src 'self'",
      "img-src 'self'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'",
    ].join('; '))

    try {
      const { pathname, searchParams: params } = new URL(request.url, 'http://localhost')

      if (pathname === '/mcp') {
        if (validateMcpHost(request, response) && validateOrigin(request, response)) {
          await mcp.handle(request, response)
        }
        return
      }
      if (!hosts.includes(hostname(request.headers.host))) {
        return sendError(response, 403, 'HOST_NOT_ALLOWED',
          'Host ei ole lubatud. Lisa see keskkonnamuutujasse ALLOWED_HOSTS.')
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD')
        return sendError(response, 405, 'METHOD_NOT_ALLOWED', 'HTTP-meetod ei ole lubatud.')
      }
      if (pathname === '/healthz') return sendJson(response, 200, { status: 'ok' })
      if (pathname === '/api/metadata') return sendJson(response, 200, store.metadata())
      if (pathname === '/api/findings') return searchFindings(response, params, store)

      const detail = /^\/api\/findings\/([^/]+)$/u.exec(pathname)
      if (detail) return getFinding(response, detail[1], store)

      const asset = assets.get(pathname)
      if (asset) {
        const [file, type] = asset
        const data = await readFile(new URL('../public/' + file, import.meta.url))
        response.writeHead(200, { 'Content-Type': type + '; charset=utf-8' })
        response.end(data)
        return
      }
      sendError(response, 404, 'NOT_FOUND', 'Lehte ei leitud.')
    } catch (error) {
      console.error(error)
      if (response.headersSent) response.destroy()
      else sendError(response, 500, 'INTERNAL_ERROR', 'Päringu töötlemine ebaõnnestus.')
    }
  })

  async function close() {
    await mcp.close()
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
    })
  }

  return { server, close }
}
