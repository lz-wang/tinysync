import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import HubOutlinedIcon from '@mui/icons-material/HubOutlined'
import {
    Box,
    Button,
    DialogActions,
    DialogContent,
    IconButton,
    Tooltip,
    Typography,
} from '@mui/material'
import { useState } from 'react'

import AppDialog from '../../app/AppDialog'
import { useCopyText } from '../../app/useCopyText'
import { mcpConfig, mcpEndpoint } from './mcp'

export default function McpConnection() {
    const [open, setOpen] = useState(false)
    const copy = useCopyText()
    const endpoint = mcpEndpoint()
    return (
        <>
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    mb: 2.5,
                    pl: 1.5,
                    pr: 1,
                    py: 0.75,
                    border: 1,
                    borderColor: 'divider',
                    borderRadius: 1.5,
                    flexWrap: 'wrap',
                }}
            >
                <HubOutlinedIcon color="primary" fontSize="small" />
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    MCP 接入
                </Typography>
                <Box
                    sx={{
                        display: 'flex',
                        alignItems: 'center',
                        minWidth: 0,
                        gap: 0.5,
                        order: { xs: 1, sm: 0 },
                        width: { xs: '100%', sm: 'auto' },
                        flex: { sm: 1 },
                    }}
                >
                    <Box
                        component="code"
                        sx={{ color: 'text.secondary', fontSize: 13, overflowWrap: 'anywhere' }}
                    >
                        {endpoint}
                    </Box>
                    <Tooltip title="复制 MCP 地址">
                        <IconButton size="small" onClick={() => void copy(endpoint, 'MCP 地址')}>
                            <ContentCopyRoundedIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                    </Tooltip>
                </Box>
                <Button size="small" sx={{ ml: 'auto' }} onClick={() => setOpen(true)}>
                    查看连接配置
                </Button>
            </Box>
            <AppDialog
                title="MCP 连接配置"
                icon={HubOutlinedIcon}
                open={open}
                onClose={() => setOpen(false)}
                maxWidth="sm"
            >
                <DialogContent>
                    <Typography variant="body2">
                        在支持 Streamable HTTP 的客户端中添加 TinySync。将示例中的占位符替换为 API
                        令牌，并确认客户端能访问此地址。
                    </Typography>
                    <Box
                        component="pre"
                        sx={{
                            my: 2,
                            p: 1.5,
                            borderRadius: 1,
                            bgcolor: 'action.hover',
                            fontSize: 13,
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                        }}
                    >
                        {mcpConfig()}
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                        建议先用只读令牌查询任务和文件。运行任务或管理共享需要读写令牌。创建令牌时可直接复制含令牌的配置。
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button variant="outlined" onClick={() => setOpen(false)}>
                        关闭
                    </Button>
                    <Button variant="contained" onClick={() => void copy(mcpConfig(), '配置模板')}>
                        复制配置模板
                    </Button>
                </DialogActions>
            </AppDialog>
        </>
    )
}
