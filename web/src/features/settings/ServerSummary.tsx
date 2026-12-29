import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded'
import DnsSymbol from '@mui/icons-material/DnsOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import {
    Alert,
    Box,
    Button,
    DialogActions,
    DialogContent,
    IconButton,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'

import {
    fetchVersion,
    fetchServerSettings,
    updateServerSettings,
    type ServerSettings,
} from '../../api'
import AppDialog from '../../app/AppDialog'
import { copyText } from '../../app/clipboard'
import { useToast } from '../../app/toast'
import SettingsSection from './SettingsSection'

export default function ServerSummary() {
    const toast = useToast()
    const [info, setInfo] = useState<ServerSettings | null>(null)
    const [draft, setDraft] = useState<ServerSettings | null>(null)
    const [failed, setFailed] = useState(false)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [version, setVersion] = useState('…')
    const [attempt, retry] = useState(0)
    useEffect(() => {
        let active = true
        void fetchServerSettings()
            .then(data => {
                if (active) setInfo(data)
            })
            .catch(() => {
                if (active) setFailed(true)
            })
        void fetchVersion()
            .then(data => {
                if (active) setVersion(data.version)
            })
            .catch(() => {
                if (active) setVersion('获取失败')
            })
        return () => {
            active = false
        }
    }, [attempt])
    const address = window.location.origin
    const fields: [string, string, boolean?][] = [
        ['服务器名称', info?.server_name ?? (failed ? '获取失败' : '…')],
        ['服务器地址', address, true],
        ['版本', version],
    ]
    async function save() {
        if (!info || !draft?.server_name.trim() || saving) return
        const patch: Partial<ServerSettings> = {}
        if (draft.server_name.trim() !== info.server_name)
            patch.server_name = draft.server_name.trim()
        if (draft.published_url.trim() !== info.published_url)
            patch.published_url = draft.published_url.trim()
        if (!Object.keys(patch).length) {
            setDraft(null)
            return
        }
        setSaving(true)
        setError('')
        try {
            setInfo(await updateServerSettings(patch))
            setDraft(null)
            toast.success('服务器信息已更新')
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : '保存服务器信息失败')
        } finally {
            setSaving(false)
        }
    }
    async function copyAddress() {
        try {
            await copyText(address)
            toast.success('服务器地址已复制')
        } catch {
            toast.error('复制失败，请手动复制地址')
        }
    }
    return (
        <SettingsSection
            title="服务器信息"
            action={
                <Button
                    size="small"
                    startIcon={<EditOutlinedIcon />}
                    disabled={!info}
                    aria-label="编辑服务器信息"
                    onClick={() => {
                        setDraft(info)
                        setError('')
                    }}
                >
                    编辑
                </Button>
            }
        >
            {failed && (
                <Alert
                    severity="error"
                    action={
                        <Button
                            onClick={() => {
                                setFailed(false)
                                retry(value => value + 1)
                            }}
                        >
                            重试
                        </Button>
                    }
                >
                    读取服务器信息失败
                </Alert>
            )}
            {draft && (
                <AppDialog
                    title="编辑服务器信息"
                    icon={DnsSymbol}
                    tone="secondary"
                    open
                    maxWidth="xs"
                    fullWidth
                    onClose={saving ? undefined : () => setDraft(null)}
                >
                    <Box
                        component="form"
                        onSubmit={event => {
                            event.preventDefault()
                            void save()
                        }}
                    >
                        <DialogContent>
                            <Stack spacing={2.5} sx={{ pt: 1 }}>
                                {error && <Alert severity="error">{error}</Alert>}
                                <TextField
                                    disabled={saving}
                                    label="服务器名称"
                                    value={draft.server_name}
                                    onChange={e =>
                                        setDraft({ ...draft, server_name: e.target.value })
                                    }
                                />
                                <TextField
                                    disabled={saving}
                                    label="对外发布地址"
                                    value={draft.published_url}
                                    onChange={e =>
                                        setDraft({ ...draft, published_url: e.target.value })
                                    }
                                    placeholder={address}
                                    helperText="可填写反向代理或公网地址，留空表示未设置。信息卡始终显示当前访问地址。"
                                />
                            </Stack>
                        </DialogContent>
                        <DialogActions>
                            <Button disabled={saving} onClick={() => setDraft(null)}>
                                取消
                            </Button>
                            <Button
                                type="submit"
                                disabled={saving || !draft.server_name.trim()}
                                variant="contained"
                            >
                                保存
                            </Button>
                        </DialogActions>
                    </Box>
                </AppDialog>
            )}
            <Paper
                variant="outlined"
                sx={{
                    borderRadius: 1.75,
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', md: '1fr 1.4fr 1fr' },
                    py: { xs: 0, md: 2.5 },
                }}
            >
                {fields.map(([label, value, copyable]) => (
                    <Box
                        key={label}
                        sx={{
                            minWidth: 0,
                            px: { xs: 2, md: 2.5, lg: 3 },
                            display: { xs: 'flex', md: 'block' },
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 1,
                            py: { xs: 1.5, md: 0 },
                            '& + &': {
                                borderTop: { xs: 1, md: 0 },
                                borderLeft: { md: 1 },
                                borderColor: { xs: 'divider', md: 'divider' },
                            },
                        }}
                    >
                        <Typography
                            variant="body2"
                            color="text.secondary"
                            sx={{ whiteSpace: 'nowrap', fontSize: 13 }}
                        >
                            {label}
                        </Typography>
                        <Stack
                            direction="row"
                            sx={{
                                mt: { xs: 0, md: 0.5 },
                                minWidth: 0,
                                alignItems: 'center',
                                gap: 0.5,
                                minHeight: 28,
                            }}
                        >
                            <Typography
                                sx={{
                                    overflowWrap: 'anywhere',
                                    fontWeight: 500,
                                    fontSize: { xs: 13, md: 15 },
                                }}
                            >
                                {value}
                            </Typography>
                            {copyable && (
                                <Tooltip title="复制服务器地址">
                                    <IconButton
                                        size="small"
                                        onClick={() => void copyAddress()}
                                        aria-label="复制服务器地址"
                                    >
                                        <ContentCopyRoundedIcon sx={{ fontSize: 17 }} />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Stack>
                    </Box>
                ))}
            </Paper>
        </SettingsSection>
    )
}
