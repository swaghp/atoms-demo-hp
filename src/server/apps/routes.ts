import { Hono } from 'hono'
import { getProject } from '../db'
import type { Project } from '../db'
import { validateDsl, initApp, listRows, createRow, updateRow, removeRow } from './engine'
import type { AppDsl } from './engine'
import { renderAppPage } from './template'

export const apps = new Hono()

type ResolveResult =
  | { ok: true; project: Project; dsl: AppDsl }
  | { ok: false; status: 404 | 500; error: string }

// 校验项目与数据模型：项目不存在/无数据模型 → 404；dsl 解析校验失败 → 500
function resolveApp(appId: string): ResolveResult {
  const project = getProject(appId)
  if (!project) return { ok: false, status: 404, error: '项目不存在' }
  if (!project.app_dsl) return { ok: false, status: 404, error: '该应用无数据模型' }
  try {
    const dsl = validateDsl(JSON.parse(project.app_dsl))
    return { ok: true, project, dsl }
  } catch (err) {
    return { ok: false, status: 500, error: err instanceof Error ? err.message : String(err) }
  }
}

function findTable(dsl: AppDsl, name: string): AppDsl['tables'][number] | undefined {
  return dsl.tables.find((t) => t.name === name)
}

const toError = (err: unknown): string => (err instanceof Error ? err.message : String(err))

// 分享页：GET /apps/:id
apps.get('/:id', (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: '项目不存在' }, 404)
  if (!project.code) return c.json({ error: '应用代码不存在' }, 404)
  return c.html(renderAppPage(project.code, project.id, !!project.app_dsl))
})

// 数据查询：GET /apps/:id/api/:table
apps.get('/:id/api/:table', (c) => {
  const r = resolveApp(c.req.param('id'))
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const table = findTable(r.dsl, c.req.param('table'))
  if (!table) return c.json({ error: '表不存在' }, 404)
  initApp(r.project.id, r.dsl)
  try {
    const rows = listRows(r.project.id, r.dsl, table.name, {
      order_by: c.req.query('order_by'),
      dir: c.req.query('dir'),
    })
    return c.json({ rows })
  } catch (err) {
    return c.json({ error: toError(err) }, 400)
  }
})

// 新增行：POST /apps/:id/api/:table
apps.post('/:id/api/:table', async (c) => {
  const r = resolveApp(c.req.param('id'))
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const table = findTable(r.dsl, c.req.param('table'))
  if (!table) return c.json({ error: '表不存在' }, 404)
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: '请求体不是合法 JSON' }, 400)
  }
  if (typeof body !== 'object' || body === null) return c.json({ error: '请求体应为对象' }, 400)
  initApp(r.project.id, r.dsl)
  try {
    const row = createRow(r.project.id, r.dsl, table.name, body as Record<string, unknown>)
    return c.json({ row }, 201)
  } catch (err) {
    return c.json({ error: toError(err) }, 400)
  }
})

// 更新行：PATCH /apps/:id/api/:table/:rowId
apps.patch('/:id/api/:table/:rowId', async (c) => {
  const r = resolveApp(c.req.param('id'))
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const table = findTable(r.dsl, c.req.param('table'))
  if (!table) return c.json({ error: '表不存在' }, 404)
  const rowId = Number(c.req.param('rowId'))
  if (!Number.isInteger(rowId)) return c.json({ error: 'rowId 不合法' }, 400)
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: '请求体不是合法 JSON' }, 400)
  }
  if (typeof body !== 'object' || body === null) return c.json({ error: '请求体应为对象' }, 400)
  initApp(r.project.id, r.dsl)
  try {
    const row = updateRow(r.project.id, r.dsl, table.name, rowId, body as Record<string, unknown>)
    if (!row) return c.json({ error: '行不存在' }, 404)
    return c.json({ row })
  } catch (err) {
    return c.json({ error: toError(err) }, 400)
  }
})

// 删除行：DELETE /apps/:id/api/:table/:rowId
apps.delete('/:id/api/:table/:rowId', (c) => {
  const r = resolveApp(c.req.param('id'))
  if (!r.ok) return c.json({ error: r.error }, r.status)
  const table = findTable(r.dsl, c.req.param('table'))
  if (!table) return c.json({ error: '表不存在' }, 404)
  const rowId = Number(c.req.param('rowId'))
  if (!Number.isInteger(rowId)) return c.json({ error: 'rowId 不合法' }, 400)
  initApp(r.project.id, r.dsl)
  try {
    const ok = removeRow(r.project.id, r.dsl, table.name, rowId)
    if (!ok) return c.json({ error: '行不存在' }, 404)
    return c.json({ ok: true })
  } catch (err) {
    return c.json({ error: toError(err) }, 400)
  }
})
