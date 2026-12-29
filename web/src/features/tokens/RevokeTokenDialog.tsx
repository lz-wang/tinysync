import DeleteSymbol from '@mui/icons-material/DeleteOutlined'
import { Alert, Button, DialogActions, DialogContent, Typography } from '@mui/material'
import { useState } from 'react'

import type { APITokenResponse } from '../../api'
import AppDialog from '../../app/AppDialog'

interface RevokeTokenDialogProps {
    // 待撤销的 token；null 表示对话框关闭。
    token: APITokenResponse | null
    onClose: () => void
    onRevoked: (id: string) => Promise<void>
}

// RevokeTokenDialog 是撤销确认框：撤销立即失效且 scope / 过期
// 不可变更，需要变更时撤销后重建。
export default function RevokeTokenDialog({ token, onClose, onRevoked }: RevokeTokenDialogProps) {
    const [revoking, setRevoking] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 打开（目标变化）时重置本地状态：渲染期对齐，避免 effect 级联渲染。
    const [prevToken, setPrevToken] = useState(token)
    if (token !== prevToken) {
        setPrevToken(token)
        if (token !== null) {
            setRevoking(false)
            setError(null)
        }
    }

    async function handleRevoke() {
        if (token === null) {
            return
        }
        setRevoking(true)
        setError(null)
        try {
            await onRevoked(token.id)
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        } finally {
            setRevoking(false)
        }
    }

    return (
        <AppDialog
            title="撤销令牌？"
            icon={DeleteSymbol}
            compact
            tone="error"
            open={token !== null}
            onClose={onClose}
            maxWidth="xs"
            fullWidth
        >
            <DialogContent>
                <Typography>
                    撤销「{token?.name}」后，使用它的脚本将无法继续访问 API。此操作无法撤销。
                </Typography>
                {error !== null && (
                    <Alert severity="error" sx={{ mt: 2 }}>
                        {error}
                    </Alert>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose} disabled={revoking}>
                    取消
                </Button>
                <Button
                    color="error"
                    variant="contained"
                    disabled={revoking}
                    onClick={() => void handleRevoke()}
                >
                    {revoking ? '撤销中…' : '撤销'}
                </Button>
            </DialogActions>
        </AppDialog>
    )
}
