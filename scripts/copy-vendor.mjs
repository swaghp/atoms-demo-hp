import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'public', 'vendor')

const files = [
  ['node_modules/react/umd/react.production.min.js', 'react.production.min.js'],
  ['node_modules/react-dom/umd/react-dom.production.min.js', 'react-dom.production.min.js'],
  ['node_modules/@babel/standalone/babel.min.js', 'babel.min.js'],
]

await mkdir(outDir, { recursive: true })

for (const [src, name] of files) {
  await copyFile(join(root, src), join(outDir, name))
  console.log(`copied ${src} -> public/vendor/${name}`)
}
