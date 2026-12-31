import ContentCopy from '@mui/icons-material/ContentCopy'
import { DialogContent, TextField } from '@mui/material'
import { useState } from 'react'

import AppDialog from './AppDialog'
import { copyText } from './clipboard'
import { useToast } from './toast'

export function useCopyText() {
    const toast = useToast()
    return async (text: string, label: string) => {
        try {
            await copyText(text)
        } catch {
            toast.error(`自动复制失败，请手动复制${label}`)
            return false
        }
        toast.success(`${label}已复制`)
        return true
    }
}

// 列表和路径栏没有直接显示完整原文。复制失败时提供只读文本框。
export function useCopyWithDialog() {
    const copyText = useCopyText()
    const [manual, setManual] = useState<{ text: string; label: string } | null>(null)
    const copy = async (text: string, label: string) => {
        if (!(await copyText(text, label))) setManual({ text, label })
    }
    const dialog = manual && (
        <AppDialog
            title="手动复制"
            icon={ContentCopy}
            open
            onClose={() => setManual(null)}
            maxWidth="sm"
        >
            <DialogContent>
                <TextField
                    fullWidth
                    multiline
                    maxRows={8}
                    label={manual.label}
                    value={manual.text}
                    slotProps={{ htmlInput: { readOnly: true } }}
                    onFocus={event => event.target.select()}
                />
            </DialogContent>
        </AppDialog>
    )
    return { copy, dialog }
}
