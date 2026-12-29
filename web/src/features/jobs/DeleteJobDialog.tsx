import DeleteSymbol from '@mui/icons-material/DeleteOutlined'
import { Alert, Button, DialogActions, DialogContent, Typography } from '@mui/material'
import { useState } from 'react'

import { deleteJob, type JobResponse } from '../../api'
import AppDialog from '../../app/AppDialog'

interface DeleteJobDialogProps {
    // 待删除的 Job；null 表示对话框关闭。
    job: JobResponse | null
    onClose: () => void
    onDeleted: (id: string) => void
}

// DeleteJobDialog 是删除确认框：只删除 Job 配置与同步元数据，
// 已同步到本地的真实文件永远保留。
export default function DeleteJobDialog({ job, onClose, onDeleted }: DeleteJobDialogProps) {
    const [deleting, setDeleting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 打开（待删目标变化）时重置本地状态：渲染期对齐 prop 变更，
    // 避免 effect 内同步 setState 触发级联渲染。
    const [prevJob, setPrevJob] = useState(job)
    if (job !== prevJob) {
        setPrevJob(job)
        if (job !== null) {
            setDeleting(false)
            setError(null)
        }
    }

    async function handleDelete() {
        if (job === null) {
            return
        }
        setDeleting(true)
        setError(null)
        try {
            await deleteJob(job.id)
            onDeleted(job.id)
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        } finally {
            setDeleting(false)
        }
    }

    return (
        <AppDialog
            title="删除同步任务？"
            icon={DeleteSymbol}
            compact
            tone="error"
            open={job !== null}
            onClose={onClose}
            maxWidth="xs"
            fullWidth
        >
            <DialogContent>
                <Typography>确认删除“{job?.name}”？已下载到本地的文件会保留。</Typography>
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
