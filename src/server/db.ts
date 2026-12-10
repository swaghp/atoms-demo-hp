import initSqlJs from 'sql.js'
import type { Database as SqlJsDatabase, SqlValue } from 'sql.js'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import type { Usage } from './llm'

// 数据库存放目录：系统临时目录（部署环境会映射到 TMPDIR），本地同样可用
const dataDir = path.join(os.tmpdir(), 'atoms-demo')
fs.mkdirSync(dataDir, { recursive: true })
const dbFile = path.join(dataDir, 'atoms.db')

// sql.js 纯 WASM 实现，无原生依赖，规避部署环境 ABI/GLIBC 不匹配问题。
// wasm 文件从 node_modules 定位：本地 dev CWD=项目根，生产 CWD=dist（node_modules 已随构建拷入）。
const wasmPath = path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
const SQL = await initSqlJs({ locateFile: () => wasmPath })

let db: SqlJsDatabase
if (fs.existsSync(dbFile)) {
  db = new SQL.Database(fs.readFileSync(dbFile))
} else {
  db = new SQL.Database()
}

db.exec(`
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id);
`)

// 迁移：为 messages 表增加 token 用量列（旧库可能已存在，忽略重复列错误）
for (const col of ['usage_prompt_tokens', 'usage_completion_tokens', 'usage_total_tokens']) {
  try {
    db.exec(`ALTER TABLE messages ADD COLUMN ${col} INTEGER`)
  } catch (err) {
    if (!String(err).includes('duplicate column name')) throw err
  }
}

// 迁移：为 messages 表增加 agent 列（旧库可能已存在，忽略重复列错误）
try {
  db.exec(`ALTER TABLE messages ADD COLUMN agent TEXT`)
} catch (err) {
  if (!String(err).includes('duplicate column name')) throw err
}

// 写回持久化：sql.js 常驻内存，每次变更后全量导出到文件
function save(): void {
  fs.writeFileSync(dbFile, Buffer.from(db.export()))
}

export interface Project {
  id: string
  name: string
  code: string
  created_at: number
  updated_at: number
  message_count: number
}

export interface Message {
  id: string
  project_id: string
  role: 'user' | 'assistant'
  content: string
  created_at: number
  agent: string | null
  usage_prompt_tokens: number | null
  usage_completion_tokens: number | null
  usage_total_tokens: number | null
}

const now = () => Date.now()

function allRows<T>(sql: string, params: SqlValue[] = []): T[] {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows: T[] = []
    while (stmt.step()) rows.push(stmt.getAsObject() as T)
    return rows
  } finally {
    stmt.free()
  }
}

function oneRow<T>(sql: string, params: SqlValue[] = []): T | undefined {
  return allRows<T>(sql, params)[0]
}

// 执行写操作并写回文件，返回受影响行数
function exec(sql: string, params: SqlValue[] = []): number {
  db.run(sql, params)
  const changes = db.getRowsModified()
  save()
  return changes
}

export function listProjects(): Project[] {
  return allRows<Project>(
    'SELECT p.*, (SELECT COUNT(*) FROM messages m WHERE m.project_id = p.id) AS message_count FROM projects p ORDER BY p.updated_at DESC',
  )
}

export function createProject(name: string): Project {
  const id = randomUUID()
  const t = now()
  exec('INSERT INTO projects (id, name, code, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', [
    id,
    name,
    '',
    t,
    t,
  ])
  return getProject(id)!
}

export function getProject(id: string): Project | undefined {
  return oneRow<Project>(
    'SELECT p.*, (SELECT COUNT(*) FROM messages m WHERE m.project_id = p.id) AS message_count FROM projects p WHERE p.id = ?',
    [id],
  )
}

export function renameProject(id: string, name: string): Project | undefined {
  const changes = exec('UPDATE projects SET name = ?, updated_at = ? WHERE id = ?', [name, now(), id])
  if (changes === 0) return undefined
  return getProject(id)
}

export function deleteProject(id: string): boolean {
  exec('DELETE FROM messages WHERE project_id = ?', [id])
  const changes = exec('DELETE FROM projects WHERE id = ?', [id])
  return changes > 0
}

export function updateProjectCode(id: string, code: string): void {
  exec('UPDATE projects SET code = ?, updated_at = ? WHERE id = ?', [code, now(), id])
}

export function listMessages(projectId: string): Message[] {
  return allRows<Message>('SELECT * FROM messages WHERE project_id = ? ORDER BY created_at ASC', [
    projectId,
  ])
}

export function addMessage(
  projectId: string,
  role: 'user' | 'assistant',
  content: string,
  usage?: Usage | null,
  agent?: string | null,
): Message {
  const id = randomUUID()
  const t = now()
  exec(
    `INSERT INTO messages (id, project_id, role, content, created_at, agent, usage_prompt_tokens, usage_completion_tokens, usage_total_tokens)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      projectId,
      role,
      content,
      t,
      agent ?? null,
      usage?.prompt_tokens ?? null,
      usage?.completion_tokens ?? null,
      usage?.total_tokens ?? null,
    ],
  )
  return {
    id,
    project_id: projectId,
    role,
    content,
    created_at: t,
    agent: agent ?? null,
    usage_prompt_tokens: usage?.prompt_tokens ?? null,
    usage_completion_tokens: usage?.completion_tokens ?? null,
    usage_total_tokens: usage?.total_tokens ?? null,
  }
}

export function getLastMessage(projectId: string): Message | undefined {
  return oneRow<Message>(
    'SELECT * FROM messages WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1',
    [projectId],
  )
}
