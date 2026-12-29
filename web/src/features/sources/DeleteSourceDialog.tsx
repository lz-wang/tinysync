import DeleteSymbol from '@mui/icons-material/DeleteOutlined'
import { Alert, Button, DialogActions, DialogContent, Typography } from '@mui/material'
import { useState } from 'react'

import { deleteSource, type SourceResponse } from '../../api'
import AppDialog from '../../app/AppDialog'

interface DeleteSourceDialogProps {
    // 待删除的 Source；null 表示对话框关闭。
    source: SourceResponse | null
    onClose: () => void
    onDeleted: (id: string) => void
}

// DeleteSourceDialog 是删除确认框：明确告知只删除本地 Source 配置，
// 不删除源端文件，为后续 Job 阶段建立正确的用户预期。
export default function DeleteSourceDialog({
    source,
    onClose,
    onDeleted,
}: DeleteSourceDialogProps) {
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 打开（待删目标变化）时重置本地状态：渲染期对齐，避免 effect 级联渲染。
    const [prevSource, setPrevSource] = useState(source)
    if (source !== prevSource) {
        setPrevSource(source)
        if (source !== null) {
            setDeleting(false)
            setError(null)
        }
    }

    async function handleDelete() {
        if (source === null) {
            return
        }
        setDeleting(true)
        setError(null)
        try {
            await deleteSource(source.id)
            onDeleted(source.id)
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        } finally {
            setDeleting(false)
        }
    }

    return (
        <AppDialog
            title="删除同步源？"
            icon={DeleteSymbol}
            compact
            tone="error"
            open={source !== null}
            onClose={onClose}
            maxWidth="xs"
            fullWidth
        >
            <DialogContent>
                <Typography>确认删除“{source?.name}”？不会删除源端文件。</Typography>
                {error !== null && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={deleting}>
                    取消
                </Button>
                <Button
                    color="error"
                    variant="contained"
                    disabled={deleting}
                    onClick={() => void handleDelete()}
                >
                    {deleting ? '删除中…' : '删除'}
                </Button>
            </DialogActions>
        </AppDialog>
    )
}
