// 局域网 HTTP 可能没有 Clipboard API。浏览器也可能拒绝已提供的 API。
export async function copyText(text: string): Promise<void> {
    try {
        if (typeof navigator.clipboard?.writeText === 'function') {
            await navigator.clipboard.writeText(text)
            return
        }
    } catch {
        // 权限拒绝、同步异常和 API 缺失都走同一条兼容路径。
    }

    const active = document.activeElement
    const input =
        active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? active : null
    const start = input?.selectionStart
    const end = input?.selectionEnd
    const direction = input?.selectionDirection
    const selection = document.getSelection()
    // Range 不记录选择方向。单段选区保留锚点和焦点，多段选区逐段恢复。
    const single =
        selection?.rangeCount === 1 && selection.anchorNode && selection.focusNode
            ? ([
                  selection.anchorNode,
                  selection.anchorOffset,
                  selection.focusNode,
                  selection.focusOffset,
              ] as const)
            : null
    const ranges =
        selection && !single
            ? Array.from({ length: selection.rangeCount }, (_, i) =>
                  selection.getRangeAt(i).cloneRange(),
              )
            : []

    // MUI 会把焦点拉回弹窗。将临时输入框放在当前弹窗内，避免复制到原选区。
    const host =
        active?.closest('dialog, [role="dialog"]') ??
        document.querySelector('[aria-modal="true"]:not([aria-hidden="true"] *)') ??
        document.body
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.readOnly = true
    textarea.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
    host.appendChild(textarea)
    try {
        textarea.focus({ preventScroll: true })
        textarea.select()
        if (
            document.activeElement !== textarea ||
            textarea.selectionStart !== 0 ||
            textarea.selectionEnd !== textarea.value.length ||
            document.execCommand?.('copy') !== true
        ) {
            throw new Error('自动复制失败')
        }
    } finally {
        textarea.remove()
        if (active instanceof HTMLElement) active.focus({ preventScroll: true })
        selection?.removeAllRanges()
        if (single) {
            selection?.setBaseAndExtent(...single)
        } else {
            for (const range of ranges) selection?.addRange(range)
        }
        if (input && start != null && end != null) {
            input.setSelectionRange(start, end, direction ?? undefined)
        }
    }
}
