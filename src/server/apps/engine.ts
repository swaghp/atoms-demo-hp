import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import type { Database as SqlJsDatabase, SqlValue } from 'sql.js'
import { SQL, getProject } from '../db'

export interface AppField {
  name: string
  type: 'text' | 'number' | 'boolean' | 'date'
  required?: boolean
}

export interface AppTable {
  name: string
  fields: AppField[]
}

export interface AppDsl {
  tables: AppTable[]
}

export interface AppSnapshot {
  code: string
  dsl: AppDsl
}

interface AppEntry {
  db: SqlJsDatabase
  dsl: AppDsl
}

const NAME_RE = /^[a-z][a-z0-9_]{0,30}$/
const ALLOWED_TYPES = ['text', 'number', 'boolean', 'date'] as const

const SQL_TYPE: Record<AppField['type'], string> = {
  text: 'TEXT',
  number: 'REAL',
  boolean: 'INTEGER',
  date: 'TEXT',
}

// 应用库文件目录：系统临时目录下按 appId 独立 .db
const appsDir = path.join(os.tmpdir(), 'atoms-apps')
fs.mkdirSync(appsDir, { recursive: true })

// 懒加载缓存：appId → { db, dsl }
const cache = new Map<string, AppEntry>()

// 校验 DSL 结构并返回规范化后的 AppDsl，失败抛出带中文原因的 Error
export function validateDsl(dsl: unknown): AppDsl {
  if (typeof dsl !== 'object' || dsl === null) throw new Error('数据模型格式错误：应为对象')
  const obj = dsl as Record<string, unknown>
  if (!Array.isArray(obj.tables)) throw new Error('数据模型缺少 tables 数组')
  if (obj.tables.length > 5) throw new Error('数据表数量不能超过 5 个')

  const tables: AppTable[] = []
  const seenTables = new Set<string>()
  for (const rawTable of obj.tables) {
    if (typeof rawTable !== 'object' || rawTable === null) throw new Error('数据表定义格式错误')
    const table = rawTable as Record<string, unknown>
    const name = table.name
    if (typeof name !== 'string' || !NAME_RE.test(name)) {
      throw new Error(`数据表名不合法：${String(name)}（需为小写英文 snake_case）`)
    }
    if (seenTables.has(name)) throw new Error(`数据表名重复：${name}`)
    seenTables.add(name)

    if (!Array.isArray(table.fields)) throw new Error(`数据表 ${name} 缺少 fields 数组`)
    if (table.fields.length > 12) throw new Error(`数据表 ${name} 字段数不能超过 12 个`)

    const fields: AppField[] = []
    const seenFields = new Set<string>()
    for (const rawField of table.fields) {
      if (typeof rawField !== 'object' || rawField === null) {
        throw new Error(`数据表 ${name} 的字段定义格式错误`)
      }
      const field = rawField as Record<string, unknown>
      const fieldName = field.name
      if (typeof fieldName !== 'string' || !NAME_RE.test(fieldName)) {
        throw new Error(`数据表 ${name} 的字段名不合法：${String(fieldName)}（需为小写英文 snake_case）`)
      }
      if (seenFields.has(fieldName)) throw new Error(`数据表 ${name} 的字段名重复：${fieldName}`)
      seenFields.add(fieldName)

      const type = field.type
      if (typeof type !== 'string' || !(ALLOWED_TYPES as readonly string[]).includes(type)) {
        throw new Error(`数据表 ${name} 的字段 ${fieldName} 类型不合法：${String(type)}`)
      }
      fields.push({ name: fieldName, type: type as AppField['type'], required: field.required === true })
    }
    tables.push({ name, fields })
  }
  return { tables }
}

function appDbPath(appId: string): string {
  return path.join(appsDir, `${appId}.db`)
}

function saveApp(appId: string, entry: AppEntry): void {
  fs.writeFileSync(appDbPath(appId), Buffer.from(entry.db.export()))
}

function columnDef(field: AppField): string {
  const sqlType = SQL_TYPE[field.type]
  if (!field.required) return `${field.name} ${sqlType}`
  const def = field.type === 'number' || field.type === 'boolean' ? '0' : "''"
  return `${field.name} ${sqlType} NOT NULL DEFAULT ${def}`
}

function existingColumns(db: SqlJsDatabase, table: string): Set<string> {
  const result = db.exec(`PRAGMA table_info(${table})`)
  const set = new Set<string>()
  if (result.length > 0) {
    const nameIdx = result[0].columns.indexOf('name')
    for (const row of result[0].values) set.add(String(row[nameIdx]))
  }
  return set
}

// 对 dsl 每个表建表（含增量补列）；表名/字段名已经过白名单校验，可直接内插
function applySchema(entry: AppEntry, dsl: AppDsl): void {
  for (const table of dsl.tables) {
    const cols = ['id INTEGER PRIMARY KEY AUTOINCREMENT', ...table.fields.map(columnDef)]
    entry.db.run(`CREATE TABLE IF NOT EXISTS ${table.name} (${cols.join(', ')})`)
    const existing = existingColumns(entry.db, table.name)
    for (const field of table.fields) {
      if (existing.has(field.name)) continue
      entry.db.run(`ALTER TABLE ${table.name} ADD COLUMN ${columnDef(field)}`)
    }
  }
}

// 加载已有应用库（无则新建），按 dsl 建表/补列并持久化写盘
export function initApp(appId: string, dsl: AppDsl): AppEntry {
  const cached = cache.get(appId)
  if (cached) {
    applySchema(cached, dsl)
    cached.dsl = dsl
    saveApp(appId, cached)
    return cached
  }
  const file = appDbPath(appId)
  const db = fs.existsSync(file) ? new SQL.Database(fs.readFileSync(file)) : new SQL.Database()
  const entry: AppEntry = { db, dsl }
  applySchema(entry, dsl)
  cache.set(appId, entry)
  saveApp(appId, entry)
  return entry
}

function getEntry(appId: string): AppEntry {
  const entry = cache.get(appId)
  if (!entry) throw new Error('应用数据未初始化')
  return entry
}

function requireTable(dsl: AppDsl, name: string): AppTable {
  const table = dsl.tables.find((t) => t.name === name)
  if (!table) throw new Error('表不存在')
  return table
}

function queryAll(
  db: SqlJsDatabase,
  sql: string,
  params: SqlValue[] = [],
): Record<string, SqlValue>[] {
  const stmt = db.prepare(sql)
  try {
    stmt.bind(params)
    const rows: Record<string, SqlValue>[] = []
    while (stmt.step()) rows.push(stmt.getAsObject())
    return rows
  } finally {
    stmt.free()
  }
}

function queryOne(
  db: SqlJsDatabase,
  sql: string,
  params: SqlValue[] = [],
): Record<string, SqlValue> | undefined {
  return queryAll(db, sql, params)[0]
}

// 字段类型/必填校验：失败抛中文 Error；多余字段在调用方丢弃
function coerceValue(field: AppField, raw: unknown): SqlValue {
  switch (field.type) {
    case 'text':
      if (typeof raw !== 'string') throw new Error(`字段 ${field.name} 必须是文本`)
      return raw
    case 'number':
      if (typeof raw !== 'number' || Number.isNaN(raw)) throw new Error(`字段 ${field.name} 必须是数字`)
      return raw
    case 'boolean':
      if (typeof raw === 'boolean') return raw ? 1 : 0
      if (raw === 0 || raw === 1) return raw
      throw new Error(`字段 ${field.name} 必须是布尔值（true/false 或 0/1）`)
    case 'date':
      if (typeof raw !== 'string') throw new Error(`字段 ${field.name} 必须是日期字符串`)
      return raw
  }
}

export interface ListQuery {
  order_by?: string
  dir?: string
}

export function listRows(
  appId: string,
  dsl: AppDsl,
  table: string,
  query: ListQuery = {},
): Record<string, SqlValue>[] {
  const entry = getEntry(appId)
  const t = requireTable(dsl, table)
  let orderField = 'id'
  if (query.order_by) {
    if (!t.fields.some((f) => f.name === query.order_by)) {
      throw new Error(`排序字段不存在：${query.order_by}`)
    }
    orderField = query.order_by
  }
  const dir = query.dir ?? 'asc'
  if (dir !== 'asc' && dir !== 'desc') throw new Error('dir 参数不合法')
  return queryAll(entry.db, `SELECT * FROM ${t.name} ORDER BY ${orderField} ${dir.toUpperCase()}`)
}

export function createRow(
  appId: string,
  dsl: AppDsl,
  table: string,
  body: Record<string, unknown>,
): Record<string, SqlValue> {
  const entry = getEntry(appId)
  const t = requireTable(dsl, table)
  const cols: string[] = []
  const values: SqlValue[] = []
  for (const field of t.fields) {
    const raw = body[field.name]
    if (raw === undefined || raw === null) {
      if (field.required) throw new Error(`字段 ${field.name} 不能为空`)
      if (raw === null) {
        cols.push(field.name)
        values.push(null)
      }
      continue
    }
    cols.push(field.name)
    values.push(coerceValue(field, raw))
  }
  if (cols.length === 0) {
    entry.db.run(`INSERT INTO ${t.name} DEFAULT VALUES`)
  } else {
    const placeholders = cols.map(() => '?').join(', ')
    entry.db.run(`INSERT INTO ${t.name} (${cols.join(', ')}) VALUES (${placeholders})`, values)
  }
  const lastId = entry.db.exec('SELECT last_insert_rowid() AS id')[0].values[0][0]
  saveApp(appId, entry)
  return queryOne(entry.db, `SELECT * FROM ${t.name} WHERE id = ?`, [lastId])!
}

export function updateRow(
  appId: string,
  dsl: AppDsl,
  table: string,
  rowId: number,
  body: Record<string, unknown>,
): Record<string, SqlValue> | undefined {
  const entry = getEntry(appId)
  const t = requireTable(dsl, table)
  const sets: string[] = []
  const values: SqlValue[] = []
  for (const field of t.fields) {
    if (!(field.name in body)) continue
    const raw = body[field.name]
    if (raw === undefined || raw === null) {
      if (field.required) throw new Error(`字段 ${field.name} 不能为空`)
      sets.push(`${field.name} = NULL`)
      continue
    }
    sets.push(`${field.name} = ?`)
    values.push(coerceValue(field, raw))
  }
  if (sets.length === 0) {
    return queryOne(entry.db, `SELECT * FROM ${t.name} WHERE id = ?`, [rowId])
  }
  values.push(rowId)
  entry.db.run(`UPDATE ${t.name} SET ${sets.join(', ')} WHERE id = ?`, values)
  const changes = entry.db.getRowsModified()
  saveApp(appId, entry)
  if (changes === 0) return undefined
  return queryOne(entry.db, `SELECT * FROM ${t.name} WHERE id = ?`, [rowId])
}

export function removeRow(
  appId: string,
  dsl: AppDsl,
  table: string,
  rowId: number,
): boolean {
  const entry = getEntry(appId)
  const t = requireTable(dsl, table)
  entry.db.run(`DELETE FROM ${t.name} WHERE id = ?`, [rowId])
  const changes = entry.db.getRowsModified()
  saveApp(appId, entry)
  return changes > 0
}

// 从主库 projects 读取应用快照（code + dsl）
export function getAppSnapshot(appId: string): AppSnapshot | null {
  const project = getProject(appId)
  if (!project || !project.code || !project.app_dsl) return null
  try {
    const dsl = validateDsl(JSON.parse(project.app_dsl))
    return { code: project.code, dsl }
  } catch {
    return null
  }
}
