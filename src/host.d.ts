import type { ArkeServices } from '../shared/contracts'

export interface MatchWindow {
  id: number
  title: string
  x: number
  y: number
  width: number
  height: number
  appPath: string
  pid: number
  app: string
}

interface PluginEnterAction {
  code: string
  type: 'text' | 'img' | 'files' | 'regex' | 'over' | 'window'
  payload: string | MatchFile[] | MatchWindow
  from: 'main' | 'panel' | 'hotkey' | 'redirect'
}

export interface MatchFile {
  isFile: boolean
  isDirectory: boolean
  name: string
  path: string
}

declare global {
  interface Window {
    services: ArkeServices
  }

  const utools: {
    isDarkColors(): boolean
    onPluginEnter(callback: (action: PluginEnterAction) => void): void
    onPluginOut(callback: (isKill: boolean) => void): void
    setSubInput(
      callback: (value: { text: string }) => void,
      placeholder?: string,
      isFocus?: boolean,
    ): boolean
    removeSubInput(): void
    setSubInputValue(text: string): boolean
    subInputFocus(): void
    getFileIconAsync(filePath: string): Promise<string>
    shellOpenPath(fullPath: string): Promise<string>
    copyText(text: string): boolean
    copyFile(filePath: string): boolean
    startDrag(data: Array<{ filePath: string }>): void
  }
}

export {}
