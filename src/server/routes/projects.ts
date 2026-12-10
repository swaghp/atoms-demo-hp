import { Hono } from 'hono'
import {
  listProjects,
  createProject,
  getProject,
  renameProject,
  deleteProject,
  listMessages,
} from '../db'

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
