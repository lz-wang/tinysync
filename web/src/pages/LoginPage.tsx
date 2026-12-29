import SyncRoundedIcon from '@mui/icons-material/SyncRounded'
import VisibilityOff from '@mui/icons-material/VisibilityOffOutlined'
import Visibility from '@mui/icons-material/VisibilityOutlined'
import { IconButton } from '@mui/material'
import { Alert, Box, Button, Card, CardContent, TextField, Typography } from '@mui/material'
import { type FormEvent, useCallback, useState } from 'react'
import { Navigate } from 'react-router-dom'

import { usePageTitle } from '../app/usePageTitle'
import { useAuth } from '../features/auth/AuthProvider'
import { SettingIcon } from '../features/settings/SettingsList'

// LoginPage 是唯一登录入口：只有密码（单一 Local Admin，无注册 /
// 忘记密码入口）；忘记密码由 operator 在服务器执行
// `tinysync auth set-password`。
export default function LoginPage() {
    const [visible, setVisible] = useState(false)
    usePageTitle('登录')
    const auth = useAuth()
    const [password, setPassword] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)
    // 进入登录页即聚焦密码输入：input 挂载回调在 commit 阶段聚焦，时机
    // 与原 autoFocus 一致，不触发 jsx-a11y/no-autofocus。
    const focusPasswordInput = useCallback((node: HTMLInputElement | null) => {
        if (node !== null) node.focus()
    }, [])

    if (auth.status === 'authenticated') {
        return <Navigate to="/" replace />
    }

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault()
        if (password === '' || submitting) {
            return
        }
        setSubmitting(true)
        setError(null)
        try {
            await auth.login(password)
        } catch (err) {
            // 统一凭据错误语义：后端不区分原因，这里按 401 提示。
            setError(
                err instanceof Error && err.name === 'UnauthorizedError'
                    ? '密码错误，请重试。'
                    : err instanceof Error
                      ? err.message
                      : String(err),
            )
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <Box
            sx={{
                minHeight: '100vh',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: 'background.default',
                px: 2,
            }}
        >
            <Card variant="outlined" sx={{ width: '100%', maxWidth: 416, borderRadius: '14px' }}>
                <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 3 }}>
                        <SettingIcon>
                            <SyncRoundedIcon />
                        </SettingIcon>
                        <Typography variant="h5" component="h1" sx={{ fontWeight: 650 }}>
                            TinySync
                        </Typography>
                    </Box>
                    <Typography variant="h6" sx={{ mb: 2 }}>
                        管理员登录
                    </Typography>
                    {auth.sessionExpired && (
                        <Alert
                            severity="warning"
                            sx={{ mb: 2 }}
                            onClose={auth.dismissSessionExpired}
                        >
                            会话已过期，请重新登录。
                        </Alert>
                    )}
                    <Box component="form" onSubmit={event => void handleSubmit(event)} noValidate>
                        <TextField
                            fullWidth
                            required
                            type={visible ? 'text' : 'password'}
                            slotProps={{
                                input: {
                                    endAdornment: (
                                        <IconButton
                                            aria-label={visible ? '隐藏密码' : '显示密码'}
                                            onClick={() => setVisible(!visible)}
                                        >
                                            {visible ? <VisibilityOff /> : <Visibility />}
                                        </IconButton>
                                    ),
                                },
                            }}
                            label="密码"
                            autoComplete="current-password"
                            value={password}
                            onChange={event => setPassword(event.target.value)}
                            disabled={submitting}
                            inputRef={focusPasswordInput}
                            sx={{ mb: 2 }}
                        />
                        {error !== null && (
                            <Alert severity="error" sx={{ mb: 2 }}>
                                {error}
                            </Alert>
                        )}
                        <Button
                            fullWidth
                            variant="contained"
                            size="large"
                            type="submit"
                            disabled={password === '' || submitting}
                        >
                            {submitting ? '登录中…' : '登录'}
                        </Button>
                    </Box>
                    <Box
                        component="details"
                        sx={{
                            mt: 2.5,
                            fontSize: 13,
                            color: 'text.secondary',
                            '& summary': { cursor: 'pointer', color: 'primary.main', mb: 1 },
                        }}
                    >
                        <summary>忘记密码？</summary>在服务器上执行
                        <Box component="code" sx={{ mx: 0.5 }}>
                            tinysync auth set-password
                        </Box>
                        重置（会立即失效全部会话）。
                    </Box>
                </CardContent>
            </Card>
        </Box>
    )
}
