import { Hono } from 'hono'
import {
  listProjects,
  createProject,
  getProject,
  renameProject,
  deleteProject,
  listMessages,
  addProjectVersion,
  listProjectVersions,
  getProjectVersion,
  updateProjectApp,
} from '../db'
import { validateDsl, initApp } from '../apps/engine'
import type { AppDsl } from '../apps/engine'

export const projects = new Hono()

projects.get('/', (c) => c.json({ projects: listProjects() }))

projects.post('/', async (c) => {
  let body: { name?: unknown }
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: { code: 'BAD_REQUEST', message: '请求体不是合法 JSON' } }, 400)
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: { code: 'BAD_REQUEST', message: 'name 不能为空' } }, 400)
  return c.json({ project: createProject(name) }, 201)
})

projects.get('/:id', (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)
  return c.json({ project, messages: listMessages(project.id) })
})

projects.patch('/:id', async (c) => {
  let body: { name?: unknown }
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: { code: 'BAD_REQUEST', message: '请求体不是合法 JSON' } }, 400)
  }
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return c.json({ error: { code: 'BAD_REQUEST', message: 'name 不能为空' } }, 400)
  const project = renameProject(c.req.param('id'), name)
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)
  return c.json({ project })
})

projects.delete('/:id', (c) => {
  const ok = deleteProject(c.req.param('id'))
  if (!ok) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)
  return c.json({ ok: true })
})

projects.get('/:id/versions', (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)
  return c.json({ versions: listProjectVersions(project.id) })
})

projects.post('/:id/versions/:versionId/restore', (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)
  const version = getProjectVersion(project.id, c.req.param('versionId'))
  if (!version) return c.json({ error: { code: 'NOT_FOUND', message: '版本不存在' } }, 404)

  // 回滚前先对当前项目态做自动快照（当前无代码则跳过）
  if (project.code) {
    addProjectVersion(project.id, project.code, project.app_dsl ?? null, '回滚前自动快照')
  }

  let dsl: AppDsl | null = null
  if (version.app_dsl) {
    try {
      dsl = validateDsl(JSON.parse(version.app_dsl))
    } catch {
      dsl = null
    }
  }

  updateProjectApp(project.id, version.code, version.app_dsl ?? null)
  if (dsl) {
    try {
      initApp(project.id, dsl)
    } catch {
      // 应用库初始化失败不阻断回滚
    }
  }
  return c.json({ project: getProject(project.id) })
})
