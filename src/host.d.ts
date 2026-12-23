import type { ArkeServices } from '../shared/contracts'

declare global {
  interface Window {
    services: ArkeServices
  }

  const utools: {
    isDarkColors(): boolean
    onPluginEnter(callback: (action: { code: string }) => void): void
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
  }
}

export {}
