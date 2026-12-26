import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { parsePreferences, type Preferences } from '../../shared/preferences'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { ServiceResult, SettingsData } from '../../shared/contracts'

export interface OpenDialogOptions {
  title: string
  filters: Array<{ name: string; extensions: string[] }>
  properties: string[]
  defaultPath?: string
}

export interface SettingsHost {
  getPluginLocalDataPath(): string
  showOpenDialog(options: OpenDialogOptions): string[] | undefined
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
}

export class SettingsStore {
  private readonly host: SettingsHost

  constructor(host: SettingsHost) {
    this.host = host
  }

  loadPreferences(): ServiceResult<Preferences | null> {
    try {
      const file = path.join(this.host.getPluginLocalDataPath(), 'preferences.json')
      const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!isRecord(data) || data.version !== 1) return { status: 'error', code: 'configuration' }
      const preferences = parsePreferences(data)
      if (
        !Array.isArray(data.savedFilters) ||
        preferences.savedFilters.length !== data.savedFilters.length
      ) {
        return { status: 'error', code: 'configuration' }
      }
      return { status: 'ok', data: preferences }
    } catch (error) {
      if (isMissingFile(error)) return { status: 'ok', data: null }
      return { status: 'error', code: 'configuration' }
    }
  }

  // 只在用户修改偏好时写入，返回成功前完成替换，避免紧接着退出时丢失最后一次修改。
  savePreferences(value: Preferences): ServiceResult<null> {
    let temp: string | undefined
    try {
      const dir = this.host.getPluginLocalDataPath()
      mkdirSync(dir, { recursive: true })
      const data = parsePreferences(value)
      if (data.savedFilters.length !== value.savedFilters.length)
        return { status: 'error', code: 'configuration' }
      temp = path.join(dir, `.preferences-${randomUUID()}.tmp`)
      writeFileSync(temp, `${JSON.stringify({ version: 1, ...data })}\n`, {
        encoding: 'utf8',
        flag: 'wx',
        flush: true,
      })
      renameSync(temp, path.join(dir, 'preferences.json'))
      return { status: 'ok', data: null }
    } catch {
      if (temp) {
        try {
          rmSync(temp, { force: true })
        } catch {
          /* 保留原配置并报告写入失败 */
        }
      }
      return { status: 'error', code: 'configuration' }
    }
  }

  private settingsPath(): string {
    return path.join(this.host.getPluginLocalDataPath(), 'settings.json')
  }

  async getSettings(): Promise<ServiceResult<SettingsData>> {
    const filePath = this.settingsPath()
    let text: string
    try {
      text = await readFile(filePath, 'utf8')
    } catch (error) {
      if (isMissingFile(error)) return { status: 'ok', data: { arkePath: null } }
      return { status: 'error', code: 'configuration' }
    }

    let value: unknown
    try {
      value = JSON.parse(text) as unknown
    } catch {
      return { status: 'error', code: 'configuration' }
    }
    if (!isRecord(value) || value.version !== 1) {
      return { status: 'error', code: 'configuration' }
    }
    if (value.arkePath === null) return { status: 'ok', data: { arkePath: null } }
    if (typeof value.arkePath !== 'string') {
      return { status: 'error', code: 'configuration' }
    }
    if (!(await isValidArkePath(value.arkePath))) {
      return { status: 'error', code: 'configuration' }
    }
    return { status: 'ok', data: { arkePath: value.arkePath } }
  }

  async discoverArke(): Promise<ServiceResult<SettingsData>> {
    const current = await this.getSettings()
    if (current.status === 'ok' && current.data.arkePath) return current
    for (const candidate of candidatePaths(
      this.host.platform ?? process.platform,
      this.host.env ?? process.env,
    )) {
      if (!(await isValidArkePath(candidate))) continue
      return this.savePath(candidate)
    }
    return current.status === 'ok' ? current : { status: 'ok', data: { arkePath: null } }
  }

  async chooseArke(): Promise<ServiceResult<SettingsData>> {
    const current = await this.getSettings()
    const selected = this.host.showOpenDialog({
      title: '选择 Arke 可执行文件',
      filters: [{ name: 'Arke 程序', extensions: ['exe'] }],
      properties: ['openFile', 'dontAddToRecent'],
    })
    if (!selected?.[0]) return current
    if (!(await isValidArkePath(selected[0]))) {
      return { status: 'error', code: 'configuration' }
    }

    return this.savePath(selected[0])
  }

  private async savePath(filePath: string): Promise<ServiceResult<SettingsData>> {
    const settingsPath = this.settingsPath()
    const tempPath = path.join(path.dirname(settingsPath), `.settings-${randomUUID()}.tmp`)
    try {
      await mkdir(path.dirname(settingsPath), { recursive: true })
      await writeFile(tempPath, `${JSON.stringify({ version: 1, arkePath: filePath })}\n`, {
        encoding: 'utf8',
        flag: 'wx',
      })
      await rename(tempPath, settingsPath)
    } catch {
      await unlink(tempPath).catch(() => undefined)
      return { status: 'error', code: 'configuration' }
    }
    return { status: 'ok', data: { arkePath: filePath } }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isMissingFile(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT'
}

async function isValidArkePath(filePath: string): Promise<boolean> {
  if (!path.isAbsolute(filePath) || path.extname(filePath).toLowerCase() !== '.exe') return false
  try {
    return (await stat(filePath)).isFile()
  } catch {
    return false
  }
}

export function candidatePaths(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform !== 'win32') return []
  const candidates = [
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'arke.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Arke', 'arke.exe'),
    env.ProgramFiles && path.join(env.ProgramFiles, 'Arke', 'arke.exe'),
    env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'Arke', 'arke.exe'),
  ].filter((value): value is string => Boolean(value))
  for (const directory of (env.PATH ?? '').split(path.delimiter)) {
    const cleaned = directory.replace(/^"|"$/g, '').trim()
    if (cleaned) candidates.push(path.join(cleaned, 'arke.exe'))
  }
  const seen = new Set<string>()
  return candidates.filter((value) => {
    const key = path.normalize(value.toLowerCase())
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
