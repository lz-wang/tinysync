import VpnKeySymbol from '@mui/icons-material/VpnKeyOutlined'
import {
    Alert,
    Box,
    Button,
    DialogActions,
    DialogContent,
    FormControlLabel,
    Radio,
    RadioGroup,
    Stack,
    TextField,
    Typography,
} from '@mui/material'
import { type FormEvent, useCallback, useState } from 'react'

import type { APITokenScope, CreateAPITokenInput } from '../../api'
import AppDialog from '../../app/AppDialog'

const scopeOptions: Array<{ value: APITokenScope; label: string; hint: string }> = [
    { value: 'read', label: '只读', hint: '查询同步数据、下载文件' },
    { value: 'write', label: '读写', hint: '还可运行或取消任务、修改配置、管理令牌' },
]

interface CreateTokenDialogProps {
    open: boolean
    onClose: () => void
    // onCreated 提交创建；成功后由父组件打开 raw token 一次性弹窗。
    onCreated: (input: CreateAPITokenInput) => Promise<void>
}

// 令牌创建后无法更改权限和过期时间。
export default function CreateTokenDialog({ open, onClose, onCreated }: CreateTokenDialogProps) {
    const [name, setName] = useState('')
    const [scope, setScope] = useState<APITokenScope>('read')
    const [expiresAt, setExpiresAt] = useState('')
    const [submitting, setSubmitting] = useState(false)
    const [error, setError] = useState<string | null>(null)

    // 打开时重置表单：渲染期对齐 open 变化，避免 effect 级联渲染。
    const [prevOpen, setPrevOpen] = useState(open)
    if (open !== prevOpen) {
        setPrevOpen(open)
        if (open) {
            setName('')
            setScope('read')
            setExpiresAt('')
            setSubmitting(false)
            setError(null)
        }
    }

    // 打开时聚焦名称输入：input 挂载回调在 commit 阶段聚焦，时机与原
    // autoFocus 一致（先于 Modal 的焦点管理），不触发 jsx-a11y/no-autofocus。
    const focusNameInput = useCallback(
        (node: HTMLInputElement | null) => {
            if (node !== null && open) node.focus()
        },
        [open],
    )

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault()
        if (submitting) {
            return
        }
        setSubmitting(true)
        setError(null)
        try {
            await onCreated({
                name: name.trim(),
                scopes: [scope],
                ...(expiresAt === '' ? {} : { expires_at: new Date(expiresAt).toISOString() }),
            })
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <AppDialog
            title="创建 API 令牌"
            icon={VpnKeySymbol}
            open={open}
            onClose={onClose}
            maxWidth="xs"
            fullWidth
        >
            <Box component="form" onSubmit={event => void handleSubmit(event)}>
                <DialogContent>
                    <Stack spacing={2} sx={{ pt: 1 }}>
                        <TextField
                            required
                            fullWidth
                            label="名称"
                            value={name}
                            onChange={event => setName(event.target.value)}
                            disabled={submitting}
                            inputRef={focusNameInput}
                        />
                        <RadioGroup aria-label="令牌权限" value={scope} sx={{ gap: 1 }}>
                            {scopeOptions.map(option => (
                                <FormControlLabel
                                    key={option.value}
                                    value={option.value}
                                    control={<Radio />}
                                    onChange={() => setScope(option.value)}
                                    disabled={submitting}
                                    label={
                                        <Stack component="span">
                                            <Typography
                                                component="span"
                                                variant="body2"
                                                sx={{ fontWeight: 600 }}
                                            >
                                                {option.label}
                                            </Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {option.hint}
                                            </Typography>
                                        </Stack>
                                    }
                                />
                            ))}
                        </RadioGroup>
                        <TextField
                            fullWidth
                            type="datetime-local"
                            label="过期时间（留空永不过期）"
                            value={expiresAt}
                            onChange={event => setExpiresAt(event.target.value)}
                            disabled={submitting}
                            slotProps={{ inputLabel: { shrink: true } }}
                        />
                        {error !== null && <Alert severity="error">{error}</Alert>}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={onClose} disabled={submitting}>
                        取消
                    </Button>
                    <Button
                        type="submit"
                        variant="contained"
                        disabled={name.trim() === '' || submitting}
                    >
                        {submitting ? '创建中…' : '创建'}
                    </Button>
                </DialogActions>
            </Box>
        </AppDialog>
    )
}
