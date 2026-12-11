import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { getProject, getLastMessage, addMessage, updateProjectApp, addProjectVersion } from '../db'
import {
  buildMessages,
  streamGenerate,
  generateBrief,
  extractJsx,
  validateJsx,
  generateAppDsl,
  parseAppDsl,
} from '../llm'
import { validateDsl, initApp } from '../apps/engine'
import type { AppDsl } from '../apps/engine'
import type { Usage } from '../llm'

export const generate = new Hono()

const ALLOWED_MODELS = ['deepseek-chat', 'deepseek-reasoner']
const ALLOWED_MODES = ['build', 'plan'] as const
type Mode = (typeof ALLOWED_MODES)[number]

// 流式生成/迭代：POST /api/projects/:id/generate  body: { prompt, model?, mode? }
generate.post('/:id/generate', async (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)

  let body: { prompt?: unknown; model?: unknown; mode?: unknown }
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: { code: 'BAD_REQUEST', message: '请求体不是合法 JSON' } }, 400)
  }
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt) return c.json({ error: { code: 'BAD_REQUEST', message: 'prompt 不能为空' } }, 400)

  const model = typeof body.model === 'string' ? body.model : undefined
  if (model !== undefined && !ALLOWED_MODELS.includes(model)) {
    return c.json({ error: { code: 'BAD_REQUEST', message: '不支持的 model' } }, 400)
  }

  let mode: Mode = 'build'
  if (body.mode !== undefined) {
    if (typeof body.mode !== 'string' || !(ALLOWED_MODES as readonly string[]).includes(body.mode)) {
      return c.json({ error: { code: 'BAD_REQUEST', message: '不支持的 mode' } }, 400)
    }
    mode = body.mode as Mode
  }

  // 去重：与上一条消息相同的 user 消息不重复落库（覆盖重试/重复发送场景）
  const last = getLastMessage(project.id)
  if (!(last && last.role === 'user' && last.content === prompt)) {
    addMessage(project.id, 'user', prompt)
  }

  return streamSSE(c, async (stream) => {
    const sendDelta = (delta: string) => {
      stream.writeSSE({ data: JSON.stringify({ type: 'delta', text: delta }) })
    }
    const sendAgent = (payload: Record<string, unknown>) => {
      stream.writeSSE({ data: JSON.stringify({ type: 'agent', ...payload }) })
    }
    const opts = { signal: c.req.raw.signal, model }

    try {
      // 1. Team Leader（Mike）拆解需求为执行 brief；失败则降级跳过，不阻断主流程
      let briefText = ''
      let briefUsage: Usage | null = null
      let briefOk = false
      try {
        await sendAgent({ id: 'team_leader', name: 'Mike', role: 'Team Leader' })
        const brief = await generateBrief(prompt, sendDelta, {
          ...opts,
          maxTokens: mode === 'plan' ? 800 : 400,
        })
        briefText = brief.text
        briefUsage = brief.usage
        briefOk = true
      } catch {
        briefText = ''
        briefUsage = null
        briefOk = false
      }

      // 2. Plan 模式：只出方案，不生成代码
      if (mode === 'plan') {
        if (briefOk) addMessage(project.id, 'assistant', briefText, briefUsage, 'team_leader')
        await stream.writeSSE({
          data: JSON.stringify({ type: 'done', code: '', usage: briefUsage ?? null, plan: briefText }),
        })
        return
      }

      // 3. 后端规划：先提取数据模型 DSL（在编码前，作为表名契约传给工程师；失败不阻断）
      let dsl: AppDsl | null = null
      let dslJson: string | null = null
      try {
        const dslResult = await generateAppDsl(prompt, () => {}, opts, briefOk ? briefText : undefined)
        const parsed = parseAppDsl(dslResult.text)
        if (parsed) {
          const validated = validateDsl(parsed)
          dsl = validated
          dslJson = JSON.stringify(validated)
        }
      } catch {
        dsl = null
        dslJson = null
      }

      // 4. Build 模式：委派工程师 Alex 生成代码（携带数据模型契约）
      await sendAgent({
        id: 'engineer',
        name: 'Alex',
        role: 'Engineer',
        steps: ['读取需求', '设计组件结构', '编写 JSX 代码', '自检渲染输出'],
      })
      const messages = buildMessages(project.code, prompt, dsl)

      let first = await streamGenerate(messages, sendDelta, opts)
      let full = first.text
      let usage = first.usage
      let code = extractJsx(full)
      let check = validateJsx(code)

      // 首次输出不合格时，携带上下文做一次修正（先发分隔事件，前端据此清空累计文本）
      if (!check.valid) {
        await stream.writeSSE({ data: JSON.stringify({ type: 'restart' }) })
        messages.push({ role: 'assistant', content: full })
        messages.push({
          role: 'user',
          content: `你刚才的输出不符合要求：${check.reason}。请重新输出完整合法的 JSX 代码，不要任何解释。`,
        })
        const second = await streamGenerate(messages, sendDelta, opts)
        full = second.text
        usage = second.usage
        code = extractJsx(full)
        check = validateJsx(code)
      }

      if (!check.valid) {
        await stream.writeSSE({
          data: JSON.stringify({
            type: 'error',
            code: 'GENERATION_INVALID',
            message: check.reason ?? '生成结果不合法',
          }),
        })
        return
      }

      // 5. 落库 + 版本快照 + done
      if (briefOk) addMessage(project.id, 'assistant', briefText, null, 'team_leader')
      addMessage(project.id, 'assistant', full, usage, 'engineer')

      if (dsl && dslJson) {
        updateProjectApp(project.id, code, dslJson)
        try {
          initApp(project.id, dsl)
        } catch {
          // 应用库初始化失败不阻断主流程
        }
      } else {
        updateProjectApp(project.id, code, null)
      }
      // 每次成功生成都自动版本快照（含纯前端应用）
      addProjectVersion(project.id, code, dslJson, prompt.slice(0, 30))

      await stream.writeSSE({
        data: JSON.stringify({
          type: 'done',
          code,
          usage,
          plan: briefText,
          brief_usage: briefUsage,
          app: dsl ? { name: project.name, dsl } : null,
        }),
      })
    } catch (err) {
      if (c.req.raw.signal.aborted) return
      const message = err instanceof Error ? err.message : String(err)
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', code: 'INTERNAL', message }) })
    }
  })
})
