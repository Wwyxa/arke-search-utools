import type { ServiceResult } from '../../shared/contracts'

export interface DialogSwitchHost {
  hideMainWindow(): boolean
  outPlugin(): void
  simulateKeyboardTap(key: string, ...modifiers: string[]): void
  copyText(text: string): boolean
  wait(milliseconds: number): Promise<void>
}

export function createDialogSwitchHost(utools: {
  hideMainWindow(): boolean
  outPlugin(): void
  simulateKeyboardTap(key: string, ...modifiers: string[]): void
  copyText(text: string): boolean
}): DialogSwitchHost {
  return {
    hideMainWindow: () => utools.hideMainWindow(),
    outPlugin: () => utools.outPlugin(),
    simulateKeyboardTap: (key, ...modifiers) => utools.simulateKeyboardTap(key, ...modifiers),
    copyText: (text) => utools.copyText(text),
    wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  }
}

export async function switchDialogDirectory(
  host: DialogSwitchHost,
  path: string,
): Promise<ServiceResult<null>> {
  const directory = path.trim()
  if (!directory) return { status: 'error', code: 'switch_failed' }
  if (!host.hideMainWindow()) return { status: 'error', code: 'switch_failed' }

  try {
    host.simulateKeyboardTap('l', 'ctrl')
    if (!host.copyText(directory)) return { status: 'error', code: 'switch_failed' }
    await host.wait(150)
    host.simulateKeyboardTap('v', 'ctrl')
    host.simulateKeyboardTap('enter')
  } catch {
    return { status: 'error', code: 'switch_failed' }
  }

  host.outPlugin()
  return { status: 'ok', data: null }
}
