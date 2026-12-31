import { afterEach, expect, it, vi } from 'vitest'

import { copyText } from './clipboard'

const text = '原文 📝\n第二行'

function setup(clipboard: unknown, command?: () => boolean) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: command })
}

afterEach(() => {
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'clipboard')
    Reflect.deleteProperty(document, 'execCommand')
    document.getSelection()?.removeAllRanges()
    document.body.replaceChildren()
})

it('等待主 API 写入完成，不调用兼容方法', async () => {
    let finish!: () => void
    const writeText = vi.fn<Clipboard['writeText']>(
        () =>
            new Promise<void>(resolve => {
                finish = resolve
            }),
    )
    const command = vi.fn<() => boolean>()
    setup({ writeText }, command)
    const done = vi.fn<() => void>()
    const pending = copyText(text).then(done)
    await Promise.resolve()
    expect(done).not.toHaveBeenCalled()
    finish()
    await pending
    expect(writeText).toHaveBeenCalledWith(text)
    expect(done).toHaveBeenCalledOnce()
    expect(command).not.toHaveBeenCalled()
})

it.each([
    ['无 Clipboard API', undefined],
    ['无 writeText', {}],
    [
        '同步异常',
        {
            writeText: () => {
                throw new Error('blocked')
            },
        },
    ],
    ['写入被拒绝', { writeText: () => Promise.reject(new Error('blocked')) }],
] as const)('%s 时在弹窗内选中完整原文，成功后恢复输入焦点和反向选区', async (_, clipboard) => {
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const input = document.createElement('input')
    input.value = 'abcdef'
    dialog.append(input)
    document.body.append(dialog)
    input.focus()
    input.setSelectionRange(1, 4, 'backward')
    const command = vi.fn<() => boolean>(() => {
        const area = dialog.querySelector('textarea')
        expect(area).toBe(document.activeElement)
        expect(area?.value.slice(area.selectionStart, area.selectionEnd)).toBe(text)
        input.setSelectionRange(0, 0)
        return true
    })
    setup(clipboard, command)
    await copyText(text)
    expect(command).toHaveBeenCalledWith('copy')
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(input)
    expect([input.selectionStart, input.selectionEnd, input.selectionDirection]).toEqual([
        1,
        4,
        'backward',
    ])
})

it.each([
    ['不可用', undefined],
    ['返回 false', (): boolean => false],
    [
        '抛出异常',
        () => {
            throw new Error('blocked')
        },
    ],
] as const)('兼容方法%s 时报告失败，移除临时元素并恢复文档选区', async (_, command) => {
    const node = document.createTextNode('选择这一段原文')
    const button = document.createElement('button')
    document.body.append(node, button)
    button.focus()
    const selection = document.getSelection()!
    selection.setBaseAndExtent(node, 2, node, 5)
    document.addEventListener('focusin', () => selection.removeAllRanges(), { once: true })
    setup(undefined, command)
    await expect(copyText(text)).rejects.toThrow(/自动复制失败|blocked/)
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(button)
    expect(selection.toString()).toBe('这一段')
})

it('焦点被其他控件抢走时不可复制错误的选区或误报成功', async () => {
    const button = document.createElement('button')
    document.body.append(button)
    document.addEventListener('focusin', () => button.focus(), { once: true })
    const command = vi.fn<() => boolean>(() => true)
    setup(undefined, command)
    await expect(copyText(text)).rejects.toThrow('自动复制失败')
    expect(command).not.toHaveBeenCalled()
    expect(document.querySelector('textarea')).toBeNull()
})

it('恢复正文跨节点反向选区的锚点和焦点', async () => {
    const first = document.createTextNode('第一行')
    const last = document.createTextNode('第二行')
    document.body.append(first, last)
    const selection = document.getSelection()!
    selection.setBaseAndExtent(last, 2, first, 1)
    setup(undefined, () => {
        selection.removeAllRanges()
        return true
    })
    await copyText(text)
    expect(selection.anchorNode).toBe(last)
    expect(selection.anchorOffset).toBe(2)
    expect(selection.focusNode).toBe(first)
    expect(selection.focusOffset).toBe(1)
})

it.each([
    [1, text.length],
    [0, text.length - 1],
])('临时输入框只选中 %i 至 %i 时不执行复制', async (start, end) => {
    vi.spyOn(HTMLTextAreaElement.prototype, 'select').mockImplementationOnce(function (
        this: HTMLTextAreaElement,
    ) {
        this.setSelectionRange(start, end)
    })
    const command = vi.fn<() => boolean>(() => true)
    setup(undefined, command)
    await expect(copyText(text)).rejects.toThrow('自动复制失败')
    expect(command).not.toHaveBeenCalled()
    expect(document.querySelector('textarea')).toBeNull()
})
