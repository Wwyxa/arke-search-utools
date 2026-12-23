import { describe, expect, it, vi } from 'vitest'
import { switchDialogDirectory, type DialogSwitchHost } from '../bridge/dialog/switch'

function host(overrides: Partial<DialogSwitchHost> = {}): DialogSwitchHost {
  return {
    hideMainWindow: vi.fn(() => true),
    outPlugin: vi.fn(),
    simulateKeyboardTap: vi.fn(),
    copyText: vi.fn(() => true),
    wait: vi.fn(async () => undefined),
    ...overrides,
  }
}

describe('dialog directory switch', () => {
  it('focuses the address bar and pastes a Unicode folder path', async () => {
    const api = host()
    await expect(switchDialogDirectory(api, ' D:\\资料\\报告 ')).resolves.toEqual({
      status: 'ok',
      data: null,
    })

    expect(api.hideMainWindow).toHaveBeenCalledOnce()
    expect(api.simulateKeyboardTap).toHaveBeenNthCalledWith(1, 'l', 'ctrl')
    expect(api.simulateKeyboardTap).toHaveBeenNthCalledWith(2, 'v', 'ctrl')
    expect(api.simulateKeyboardTap).toHaveBeenNthCalledWith(3, 'enter')
    expect(api.copyText).toHaveBeenCalledWith('D:\\资料\\报告')
    expect(api.wait).toHaveBeenCalledWith(150)
    expect(api.outPlugin).toHaveBeenCalledOnce()
  })

  it('rejects empty paths without touching the host', async () => {
    const api = host()
    await expect(switchDialogDirectory(api, '   ')).resolves.toEqual({
      status: 'error',
      code: 'switch_failed',
    })
    expect(api.hideMainWindow).not.toHaveBeenCalled()
  })

  it('does not send keys when the main window cannot be hidden', async () => {
    const api = host({ hideMainWindow: vi.fn(() => false) })
    await expect(switchDialogDirectory(api, 'D:\\Work')).resolves.toEqual({
      status: 'error',
      code: 'switch_failed',
    })
    expect(api.simulateKeyboardTap).not.toHaveBeenCalled()
    expect(api.copyText).not.toHaveBeenCalled()
    expect(api.outPlugin).not.toHaveBeenCalled()
  })

  it('does not paste when copying the folder fails', async () => {
    const api = host({ copyText: vi.fn(() => false) })
    await expect(switchDialogDirectory(api, 'D:\\Work')).resolves.toEqual({
      status: 'error',
      code: 'switch_failed',
    })
    expect(api.simulateKeyboardTap).toHaveBeenCalledOnce()
    expect(api.simulateKeyboardTap).toHaveBeenCalledWith('l', 'ctrl')
    expect(api.outPlugin).not.toHaveBeenCalled()
  })
})
