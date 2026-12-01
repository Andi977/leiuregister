import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { localhostHostValidation, localhostOriginValidation } from '@modelcontextprotocol/node'
import { findingInput, searchInput } from './contracts.js'
import { createFindingsMcp } from './mcp.js'

const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/styles.css', ['styles.css', 'text/css']],
])
const searchParams = new Set(['q', 'type', 'caseId', 'includeDuplicates', 'limit', 'offset'])
const booleans = new Map([['true', true], ['1', true], ['false', false], ['0', false]])
const validateHost = localhostHostValidation()
const validateOrigin = localhostOriginValidation()

function sendJson(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function sendError(response, status, code, message, field) {
  sendJson(response, status, { error: { code, message, ...(field ? { field } : {}) } })
}

function searchFindings(response, params, store) {
  const input = {}
  for (const [key, value] of params) {
    if (!searchParams.has(key) || params.getAll(key).length > 1) {
      return sendError(response, 400, 'INVALID_QUERY', 'Tundmatu või korduv otsinguparameeter.', key)
    }
    const field = key === 'q' ? 'query' : key
    const numeric = key === 'limit' || key === 'offset'
    if (numeric && /^\d+$/u.test(value)) input[field] = Number(value)
    else if (key === 'includeDuplicates' && booleans.has(value)) input[field] = booleans.get(value)
    else input[field] = value
  }

  const parsed = searchInput.safeParse(input)
  if (!parsed.success) {
    const key = parsed.error.issues[0]?.path[0]
    return sendError(response, 400, 'INVALID_QUERY', 'Vigane otsinguparameeter.', key === 'query' ? 'q' : key)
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

export function createApp(store) {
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
      if (!validateHost(request, response)) return
      const { pathname, searchParams: params } = new URL(request.url, 'http://localhost')

      if (pathname === '/mcp') {
        if (validateOrigin(request, response)) await mcp.handle(request, response)
        return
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
