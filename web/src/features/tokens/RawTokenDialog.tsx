import CheckCircleSymbol from '@mui/icons-material/CheckCircleOutlined'
import {
    Alert,
    Box,
    Button,
    DialogActions,
    DialogContent,
    TextField,
    Typography,
} from '@mui/material'
import { useState } from 'react'

import AppDialog from '../../app/AppDialog'
import { useCopyText } from '../../app/useCopyText'
import { mcpConfig } from './mcp'

interface RawTokenDialogProps {
    token: { name: string; raw: string }
    onClose: () => void
}

// RawTokenDialog 是 raw token 的唯一展示窗口：仅创建响应携带一次，
// 关闭即从 React state 清除，不能通过再次打开查看。
export default function RawTokenDialog({ token, onClose }: RawTokenDialogProps) {
    const copy = useCopyText()
    const [showConfig, setShowConfig] = useState(false)
    async function copyConfig() {
        if (!(await copy(mcpConfig(token.raw), 'MCP 配置'))) setShowConfig(true)
    }

    return (
        <AppDialog
            title="API 令牌已创建"
            icon={CheckCircleSymbol}
            tone="success"
            open
            onClose={onClose}
            maxWidth="sm"
            fullWidth
        >
            <DialogContent>
                <Alert severity="warning" sx={{ mb: 2 }}>
                    请立即复制并保存「{token.name}」的完整令牌。关闭窗口后将无法再次查看。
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
                    {token.raw}
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                    MCP 配置包含完整令牌，请仅粘贴到可信客户端。
                </Typography>
                {showConfig && (
                    <TextField
                        label="手动复制 MCP 配置"
                        fullWidth
                        multiline
                        value={mcpConfig(token.raw)}
                        slotProps={{ htmlInput: { readOnly: true } }}
                        onFocus={event => event.target.select()}
                        sx={{ mt: 1.5 }}
                    />
                )}
            </DialogContent>
            <DialogActions>
                <Button variant="outlined" onClick={() => void copy(token.raw, '令牌')}>
                    复制令牌
                </Button>
                <Button variant="outlined" onClick={() => void copyConfig()}>
                    复制 MCP 配置
                </Button>
                <Button variant="contained" onClick={onClose}>
                    我已保存，关闭
                </Button>
            </DialogActions>
        </AppDialog>
    )
}
