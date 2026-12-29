import CheckCircleSymbol from '@mui/icons-material/CheckCircleOutlined'
import { Alert, Box, Button, DialogActions, DialogContent, Typography } from '@mui/material'
import { useState } from 'react'

import AppDialog from '../../app/AppDialog'
import { copyText } from '../../app/clipboard'

interface RawTokenDialogProps {
    // 待展示的 raw token；null 表示关闭。关闭后父组件必须清空
    // state——raw token 无法再次查看。
    token: { name: string; raw: string } | null
    onClose: () => void
}

// RawTokenDialog 是 raw token 的唯一展示窗口：仅创建响应携带一次，
// 关闭即从 React state 清除，不能通过再次打开查看。
export default function RawTokenDialog({ token, onClose }: RawTokenDialogProps) {
    const [copied, setCopied] = useState(false)

    // 打开（新 token 到来）时重置复制标记：渲染期对齐，避免 effect 级联渲染。
    const [prevToken, setPrevToken] = useState(token)
    if (token !== prevToken) {
        setPrevToken(token)
        if (token !== null) {
            setCopied(false)
        }
    }

    const handleCopy = async () => {
        if (token === null) {
            return
        }
        await copyText(token.raw)
        setCopied(true)
    }

    return (
        <AppDialog
            title="API 令牌已创建"
            icon={CheckCircleSymbol}
            tone="success"
            open={token !== null}
            onClose={onClose}
            maxWidth="sm"
            fullWidth
        >
            <DialogContent>
                <Alert severity="warning" sx={{ mb: 2 }}>
                    请立即复制并保存「{token?.name}」的完整令牌。关闭窗口后将无法再次查看。
                </Alert>
                <Box
                    sx={{
                        p: 1.5,
                        bgcolor: 'action.hover',
                        borderRadius: 1,
                        fontFamily: 'monospace',
                        wordBreak: 'break-all',
                    }}
                >
                    {token?.raw}
                </Box>
                <Typography variant="caption" color="text.secondary" sx={{ px: 3, pb: 2 }}>
                    提示：数据库只保存 SHA-256 摘要，任何页面与 API 都不会再次返回完整令牌。
                </Typography>
            </DialogContent>
            <DialogActions>
                <Button
                    variant="outlined"
                    onClick={() => void handleCopy()}
                    disabled={token === null}
                >
                    {copied ? '已复制' : '复制'}
                </Button>
                <Button variant="contained" onClick={onClose}>
                    我已保存，关闭
                </Button>
            </DialogActions>
        </AppDialog>
    )
}
