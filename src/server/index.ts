import { loadEnv } from './env'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { projects } from './routes/projects'
import { generate } from './routes/generate'
import { apps } from './apps/routes'

loadEnv()

const app = new Hono()

// 请求日志：统一格式 [req] METHOD path status duration_ms
app.use('*', async (c, next) => {
  const start = Date.now()
  await next()
  const duration = Date.now() - start
  console.log(`[req] ${c.req.method} ${c.req.path} ${c.res.status} ${duration}ms`)
})

app.get('/api/health', (c) => c.json({ ok: true, service: 'atoms-demo' }))

app.route('/api/projects', projects)
app.route('/api/projects', generate)

// 分享页与应用数据 API：需挂在 serveStatic 之前，避免 /apps/:id 被静态托管吞掉
app.route('/apps', apps)

// 托管前端构建产物（相对 server 文件位置解析，兼容部署时 CWD=dist 的情况）
const dir = path.dirname(fileURLToPath(import.meta.url))
const publicDir = path.join(dir, 'public')
app.use('*', serveStatic({ root: publicDir }))

// /api 未匹配路径：统一 JSON 404（避免落入 SPA 回退）
app.all('/api/*', (c) => c.json({ error: { code: 'NOT_FOUND', message: '接口不存在' } }, 404))

// SPA 回退：非 API 的 GET 请求返回 index.html（支持刷新 /p/:id 直达）
app.get('*', serveStatic({ path: 'index.html', root: publicDir }))

// 兜底错误处理：统一错误结构
app.onError((err, c) => {
  console.error('[error]', err)
  return c.json(
    { error: { code: 'INTERNAL', message: err instanceof Error ? err.message : String(err) } },
    500,
  )
})

const port = Number(process.env.PORT ?? 8000)

serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`Atoms Demo server listening on http://0.0.0.0:${info.port}`)
})
