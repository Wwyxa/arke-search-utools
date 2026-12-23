import { copyFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as buildInterface } from 'vite'
import { build as buildBridge } from 'esbuild'
import { checkDist } from './check-dist.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const distDir = path.join(root, 'dist')
process.chdir(root)

await rm(distDir, { recursive: true, force: true })
await buildInterface({ configFile: path.join(root, 'vite.config.mts') })
await mkdir(distDir, { recursive: true })
await Promise.all([
  copyFile(path.join(root, 'public', 'plugin.json'), path.join(distDir, 'plugin.json')),
  copyFile(path.join(root, 'public', 'logo.png'), path.join(distDir, 'logo.png')),
])
await buildBridge({
  entryPoints: [path.join(root, 'bridge', 'preload.ts')],
  outfile: path.join(distDir, 'preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20.19',
  legalComments: 'none',
})
checkDist(distDir)
