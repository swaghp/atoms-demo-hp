import fs from 'node:fs'
import path from 'node:path'

// 极简 .env 加载器：避免 dotenv（CJS）在 esbuild ESM 打包下动态 require 报错
export function loadEnv(file = '.env'): void {
  try {
    const content = fs.readFileSync(path.resolve(process.cwd(), file), 'utf8')
    for (const raw of content.split('\n')) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq === -1) continue
      const key = line.slice(0, eq).trim()
      let value = line.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = value
      }
    }
  } catch {
    // .env 不存在则忽略
  }
}
