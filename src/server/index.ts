import { serve } from '@hono/node-server'
import { Hono } from 'hono'

const app = new Hono()

app.get('/api/health', (c) => c.json({ ok: true }))

const port = Number(process.env.PORT ?? 8000)

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Atoms Demo server listening on http://0.0.0.0:${info.port}`)
})
