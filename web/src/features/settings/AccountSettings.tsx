import LockSymbol from '@mui/icons-material/LockOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import LogoutRoundedIcon from '@mui/icons-material/LogoutRounded'
import PhotoCameraSymbol from '@mui/icons-material/PhotoCameraOutlined'
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined'
import {
    Avatar,
    Box,
    Button,
    DialogActions,
    DialogContent,
    Paper,
    Alert,
    Stack,
    TextField,
    Typography,
} from '@mui/material'
import { type ChangeEvent, useState } from 'react'

import { updateProfile } from '../../api'
import AppDialog from '../../app/AppDialog'
import { useToast } from '../../app/toast'
import { useAuth } from '../auth/AuthProvider'
import ServerSummary from './ServerSummary'
import SettingsSection from './SettingsSection'
import ThemeOptions from './ThemeOptions'

function cropAvatar(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('读取失败'))
        reader.onload = () => {
            const image = new Image()
            image.onerror = () => reject(new Error('图片无效'))
            image.onload = () => {
                const canvas = document.createElement('canvas')
                canvas.width = 256
                canvas.height = 256
                const context = canvas.getContext('2d')
                if (!context) return reject(new Error('浏览器不支持'))
                const edge = Math.min(image.width, image.height)
                context.drawImage(
                    image,
                    (image.width - edge) / 2,
                    (image.height - edge) / 2,
                    edge,
                    edge,
                    0,
                    0,
                    256,
                    256,
                )
                resolve(canvas.toDataURL('image/jpeg', 0.85))
            }
            if (typeof reader.result !== 'string') return reject(new Error('读取失败'))
            image.src = reader.result
        }
        reader.readAsDataURL(file)
    })
}

type DialogProps = { close: () => void }

function AvatarDialog({ close }: DialogProps) {
    const user = useAuth()
    const toast = useToast()
    const original = user.avatar
    const [preview, setPreview] = useState(original)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    async function selectFile(event: ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (
            !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
            file.size > 10 * 1024 * 1024
        ) {
            setError('请选择不超过 10 MB 的 JPG、PNG 或 WebP 图片。')
            return
        }
        setBusy(true)
        setError('')
        try {
            setPreview(await cropAvatar(file))
        } catch {
            setError('无法读取图片，请重新选择。')
        } finally {
            setBusy(false)
        }
    }
    async function save() {
        setBusy(true)
        setError('')
        try {
            await updateProfile({ avatar: preview })
            await user.refreshProfile()
            toast.success('头像已更新')
            close()
        } catch {
            setError('头像保存失败，请重试。')
        } finally {
            setBusy(false)
        }
    }
    return (
        <AppDialog
            title="编辑头像"
            icon={PhotoCameraSymbol}
            open
            maxWidth="xs"
            fullWidth
            onClose={busy ? undefined : close}
        >
            <DialogContent>
                {error && <Alert severity="error">{error}</Alert>}
                <Stack sx={{ alignItems: 'center', gap: 2, pt: 1 }}>
                    <Avatar
                        src={preview || undefined}
                        alt="头像预览"
                        sx={{
                            width: 112,
                            height: 112,
                            bgcolor: 'primary.main',
                            color: 'primary.contrastText',
                            fontSize: 44,
                        }}
                    >
                        {user.username.charAt(0).toUpperCase()}
                    </Avatar>
                    <Stack
                        direction="row"
                        sx={{ gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}
                    >
                        <Button
                            component="label"
                            variant="outlined"
                            startIcon={<PhotoCameraOutlinedIcon />}
                            disabled={busy}
                        >
                            更换头像
                            <input
                                hidden
                                type="file"
                                disabled={busy}
                                accept="image/png,image/jpeg,image/webp"
                                onChange={event => void selectFile(event)}
                            />
                        </Button>
                        {preview && (
                            <Button color="error" disabled={busy} onClick={() => setPreview('')}>
                                移除头像
                            </Button>
                        )}
                    </Stack>
                    <Typography variant="body2" color="text.secondary" align="center">
                        支持 JPG、PNG、WebP，最大 10 MB
                    </Typography>
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button onClick={close} disabled={busy}>
                    取消
                </Button>
                <Button
                    variant="contained"
                    onClick={() => void save()}
                    disabled={busy || preview === original}
                >
                    {busy ? '保存中…' : '保存'}
                </Button>
            </DialogActions>
        </AppDialog>
    )
}

function PasswordDialog({ close }: DialogProps) {
    const auth = useAuth()
    const toast = useToast()
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [current, setCurrent] = useState('')
    const [next, setNext] = useState('')
    const [confirm, setConfirm] = useState('')
    const passwordTooShort = Array.from(next).length < 6
    const changePassword = async () => {
        if (!current || !next || next !== confirm || passwordTooShort) return
        setSaving(true)
        try {
            await updateProfile({ current_password: current, new_password: next })
            close()
            toast.success('密码已修改，请使用新密码重新登录。')
            await auth.logout()
        } catch {
            setError('密码修改失败，请检查当前密码和新密码。')
        } finally {
            setSaving(false)
        }
    }
    return (
        <AppDialog
            title="修改密码"
            icon={LockSymbol}
            open
            onClose={() => !saving && close()}
            fullWidth
            maxWidth="xs"
        >
            <DialogContent>
                {error && <Alert severity="error">{error}</Alert>}
                <Stack spacing={2} sx={{ pt: 1 }}>
                    <TextField
                        label="当前密码"
                        type="password"
                        autoComplete="current-password"
                        value={current}
                        onChange={event => setCurrent(event.target.value)}
                    />
                    <TextField
                        label="新密码"
                        type="password"
                        autoComplete="new-password"
                        value={next}
                        error={next !== '' && passwordTooShort}
                        helperText={
                            next !== '' && passwordTooShort
                                ? '新密码至少需要 6 个字符'
                                : '至少 6 个字符'
                        }
                        onChange={event => setNext(event.target.value)}
                    />
                    <TextField
                        label="确认新密码"
                        type="password"
                        autoComplete="new-password"
                        value={confirm}
                        error={confirm !== '' && confirm !== next}
                        helperText={confirm !== '' && confirm !== next ? '两次输入不一致' : ''}
                        onChange={event => setConfirm(event.target.value)}
                    />
                </Stack>
            </DialogContent>
            <DialogActions>
                <Button disabled={saving} onClick={() => close()}>
                    取消
                </Button>
                <Button
                    variant="contained"
                    disabled={saving || !current || !next || next !== confirm || passwordTooShort}
                    onClick={() => void changePassword()}
                >
                    确认修改
                </Button>
            </DialogActions>
        </AppDialog>
    )
}
function Profile() {
    const user = useAuth()
    const [editing, setEditing] = useState<'avatar' | 'password' | null>(null)
    const close = () => setEditing(null)

    return (
        <Paper
            variant="outlined"
            sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 2,
                px: { xs: 2, md: 3 },
                py: { xs: 2, md: 2.75 },
                borderRadius: 1.75,
            }}
        >
            <Avatar
                src={user.avatar || undefined}
                sx={{
                    width: 58,
                    height: 58,
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    fontSize: 26,
                }}
            >
                {user.username.charAt(0).toUpperCase()}
            </Avatar>
            <Box sx={{ flex: '1 1 160px', minWidth: 0 }}>
                <Typography sx={{ fontSize: 18, fontWeight: 600, overflowWrap: 'anywhere' }}>
                    {user.username}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    管理员
                </Typography>
            </Box>
            <Stack
                direction="row"
                sx={{
                    gap: 1,
                    flexWrap: 'wrap',
                    width: { xs: '100%', sm: 'auto' },
                    '& .MuiButton-outlined': {
                        borderColor: 'divider',
                        flex: { xs: 1, sm: 'none' },
                        whiteSpace: 'nowrap',
                        px: { xs: 1, sm: 2 },
                        fontSize: { xs: 13, sm: 14 },
                    },
                }}
            >
                <Button
                    variant="outlined"
                    color="inherit"
                    startIcon={<PhotoCameraOutlinedIcon />}
                    onClick={() => setEditing('avatar')}
                >
                    编辑头像
                </Button>
                <Button
                    variant="outlined"
                    color="inherit"
                    startIcon={<LockOutlinedIcon />}
                    onClick={() => setEditing('password')}
                >
                    修改密码
                </Button>
            </Stack>
            {editing === 'avatar' && <AvatarDialog close={close} />}
            {editing === 'password' && <PasswordDialog close={close} />}
        </Paper>
    )
}

export default function AccountSettings() {
    const auth = useAuth()
    const toast = useToast()
    const [pending, setPending] = useState(false)
    async function signOut() {
        setPending(true)
        try {
            await auth.logout()
        } catch {
            toast.error('退出登录失败，请重试。')
            setPending(false)
        }
    }
    return (
        <Stack sx={{ gap: 2.75, maxWidth: 1040 }}>
            <SettingsSection title="我的账号">
                <Profile />
            </SettingsSection>
            <SettingsSection title="主题模式">
                <ThemeOptions />
            </SettingsSection>
            <ServerSummary />
            <Button
                variant="text"
                color="error"
                startIcon={<LogoutRoundedIcon />}
                disabled={pending}
                onClick={() => void signOut()}
                sx={{ alignSelf: 'flex-start', py: 1, px: 0.5 }}
            >
                退出登录
            </Button>
        </Stack>
    )
}
