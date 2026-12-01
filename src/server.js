import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { loadFindings } from './findings.js'
import { createApp } from './http.js'

try {
  const path = process.env.FINDINGS_PATH ?? fileURLToPath(new URL('../data/findings.json', import.meta.url))
  const host = process.env.HOST ?? '127.0.0.1'
  const port = Number(process.env.PORT ?? '8080')
  const allowedHosts = (process.env.ALLOWED_HOSTS ?? '').split(',').map(name => name.trim()).filter(Boolean)
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT peab olema täisarv vahemikus 1–65535.')
  }

  const store = await loadFindings(path)
  const { server, close } = createApp(store, { allowedHosts })
  server.listen(port, host)
  await once(server, 'listening')
  const { total, rows, dataset } = store.metadata()
  console.log('Leiuregister töötab aadressil http://' + host + ':' + port
    + ' (' + total + ' leidu, ' + rows + ' rida, SHA-256 ' + dataset.sha256.slice(0, 12) + ').')
  if (allowedHosts.length) console.log('Lisaks kohalikele nimedele on lubatud: ' + allowedHosts.join(', ') + '.')

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      close().catch(error => {
        console.error(error.message)
        process.exitCode = 1
      })
    })
  }
} catch (error) {
  console.error('Käivitamine ebaõnnestus. ' + error.message)
  if (error.code === 'ENOENT') console.error('Andmefaili kontrollimiseks käivita ./scripts/fetch-data.sh.')
  process.exitCode = 1
}
