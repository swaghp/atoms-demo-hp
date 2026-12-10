import { Hono } from 'hono'
import { streamSSE } from 'hono/streaming'
import { getProject, getLastMessage, addMessage, updateProjectCode } from '../db'
import { buildMessages, streamGenerate, extractJsx, validateJsx } from '../llm'

export const generate = new Hono()

const ALLOWED_MODELS = ['deepseek-chat', 'deepseek-reasoner']

// 流式生成/迭代：POST /api/projects/:id/generate  body: { prompt, model? }
generate.post('/:id/generate', async (c) => {
  const project = getProject(c.req.param('id'))
  if (!project) return c.json({ error: { code: 'NOT_FOUND', message: '项目不存在' } }, 404)

  let body: { prompt?: unknown; model?: unknown }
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

  // 去重：与上一条消息相同的 user 消息不重复落库（覆盖重试/重复发送场景）
  const last = getLastMessage(project.id)
  if (!(last && last.role === 'user' && last.content === prompt)) {
    addMessage(project.id, 'user', prompt)
  }
  const messages = buildMessages(project.code, prompt)

  return streamSSE(c, async (stream) => {
    const sendDelta = (delta: string) => {
      stream.writeSSE({ data: JSON.stringify({ type: 'delta', text: delta }) })
    }
    const opts = { signal: c.req.raw.signal, model }

    try {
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

      addMessage(project.id, 'assistant', full, usage)
      updateProjectCode(project.id, code)
      await stream.writeSSE({ data: JSON.stringify({ type: 'done', code, usage }) })
    } catch (err) {
      if (c.req.raw.signal.aborted) return
      const message = err instanceof Error ? err.message : String(err)
      await stream.writeSSE({ data: JSON.stringify({ type: 'error', code: 'INTERNAL', message }) })
    }
  })
})
