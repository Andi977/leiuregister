import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { loadFindings } from './findings.js'
import { createApp } from './http.js'

try {
  const path = process.env.FINDINGS_PATH ?? fileURLToPath(new URL('../data/findings.json', import.meta.url))
  const host = process.env.HOST ?? '127.0.0.1'
  const port = Number(process.env.PORT ?? '8080')
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('PORT peab olema täisarv vahemikus 1–65535.')
  }

  const store = await loadFindings(path)
  const { server, close } = createApp(store)
  server.listen(port, host)
  await once(server, 'listening')
  console.log('Leiuregister töötab aadressil http://' + host + ':' + port + ' (' + store.metadata().total + ' leidu).')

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
  if (error.code === 'ENOENT') console.error('Andmefaili hankimiseks käivita ./scripts/fetch-data.sh.')
  process.exitCode = 1
}
