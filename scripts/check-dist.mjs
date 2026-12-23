import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function resolveInside(root, relative) {
  assert(!path.isAbsolute(relative), `产物路径必须是相对路径: ${relative}`)
  const resolved = path.resolve(root, relative)
  assert(
    resolved === root || resolved.startsWith(`${root}${path.sep}`),
    `产物路径越界: ${relative}`,
  )
  return resolved
}

function listFiles(directory, root = directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...listFiles(fullPath, root))
    else files.push(path.relative(root, fullPath))
  }
  return files
}

export function checkDist(distDir) {
  const pluginPath = path.join(distDir, 'plugin.json')
  assert(existsSync(pluginPath), '缺少 dist/plugin.json')
  const plugin = JSON.parse(readFileSync(pluginPath, 'utf8'))
  assert(isRecord(plugin), 'plugin.json 必须是对象')
  assert(typeof plugin.main === 'string', 'plugin.json 缺少 main')
  assert(typeof plugin.logo === 'string', 'plugin.json 缺少 logo')
  assert(typeof plugin.preload === 'string', 'plugin.json 缺少 preload')
  assert(Array.isArray(plugin.features) && plugin.features.length > 0, 'plugin.json 缺少 features')

  for (const key of ['main', 'logo', 'preload']) {
    const relative = plugin[key]
    assert(typeof relative === 'string', `${key} 必须是字符串`)
    const fullPath = resolveInside(distDir, relative)
    assert(
      existsSync(fullPath) && statSync(fullPath).isFile(),
      `${key} 指向的文件不存在: ${relative}`,
    )
  }

  const mainPath = resolveInside(distDir, plugin.main)
  const html = readFileSync(mainPath, 'utf8')
  const references = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
  for (const match of references) {
    const reference = match[1]
    if (!reference || /^(?:[a-z]+:|#|\/\/)/i.test(reference)) continue
    const fullPath = resolveInside(distDir, reference)
    assert(existsSync(fullPath), `HTML 引用的资源不存在: ${reference}`)
  }

  const preloadPath = resolveInside(distDir, plugin.preload)
  const preload = readFileSync(preloadPath, 'utf8')
  assert(!preload.includes('sourceMappingURL'), 'preload 不得包含源码映射')
  assert(!/(?:localhost|127\.0\.0\.1|0\.0\.0\.0)/.test(preload), 'preload 不得包含开发服务器地址')
  const syntax = spawnSync(process.execPath, ['--check', preloadPath], { encoding: 'utf8' })
  assert(syntax.status === 0, `preload CommonJS 语法检查失败: ${syntax.stderr}`)

  const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]))
  for (const match of preload.matchAll(/require\(["']([^"']+)["']\)/g)) {
    const specifier = match[1]
    assert(specifier, 'preload 存在空的 require')
    if (builtins.has(specifier)) continue
    assert(specifier.startsWith('.'), `preload 包含未打包的外部依赖: ${specifier}`)
    const fullPath = resolveInside(distDir, path.join(path.dirname(plugin.preload), specifier))
    assert(existsSync(fullPath), `preload 依赖缺失: ${specifier}`)
  }

  const files = listFiles(distDir)
  const allowedRoots = new Set(['plugin.json', 'index.html', 'logo.png', 'preload.js'])
  for (const file of files) {
    assert(!file.endsWith('.map'), `产物不得包含源码映射: ${file}`)
    assert(
      allowedRoots.has(file) || file.startsWith(`assets${path.sep}`),
      `产物包含无关文件: ${file}`,
    )
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkDist(path.resolve(process.argv[2] ?? 'dist'))
}
