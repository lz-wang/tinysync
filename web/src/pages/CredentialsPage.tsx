import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import { Alert, Box, Button, CircularProgress, MenuItem, TextField } from '@mui/material'
import { IconButton, Tooltip } from '@mui/material'
import { useCallback, useEffect, useState } from 'react'

import { type CredentialResponse, listCredentials, listSources, type SourceResponse } from '../api'
import { formatTime } from '../app/formatTime'
import { useToast } from '../app/toast'
import CredentialDialog from '../features/credentials/CredentialDialog'
import DeleteCredentialDialog from '../features/credentials/DeleteCredentialDialog'
import {
    EmptySettings,
    ListTools,
    RowMenu,
    SettingIcon,
    SettingsList,
    SettingsRow,
    SettingsTitle,
} from '../features/settings/SettingsList'

// CredentialsPage 是凭据管理页：列表（名称 / 公钥指纹 / 带口令 /
// 引用数 / 更新时间）、创建 / 编辑（secret 整体替换）、删除（被引用
// fail-closed）。操作反馈统一走全局 toast。
export default function CredentialsPage() {
    const toast = useToast()
    const [credentials, setCredentials] = useState<CredentialResponse[] | null>(null)
    const [sources, setSources] = useState<SourceResponse[]>([])
    const [loadError, setLoadError] = useState<string | null>(null)
    const [dialogOpen, setDialogOpen] = useState(false)
    const [editing, setEditing] = useState<CredentialResponse | null>(null)
    const [deleting, setDeleting] = useState<CredentialResponse | null>(null)

    const refresh = useCallback(async () => {
        setLoadError(null)
        try {
            const [credentialList, sourceList] = await Promise.all([
                listCredentials(),
                listSources(),
            ])
            setCredentials(credentialList)
            setSources(sourceList)
        } catch (error) {
            setLoadError(error instanceof Error ? error.message : String(error))
            toast.error(error instanceof Error ? error.message : String(error))
        }
    }, [toast])

    useEffect(() => {
        const run = async () => {
            await refresh()
        }
        void run()
    }, [refresh])

    const handleSaved = async (saved: CredentialResponse) => {
        setDialogOpen(false)
        setEditing(null)
        toast.success(credentialEditToastText(saved))
        await refresh()
    }

    const handleDeleted = async () => {
        setDeleting(null)
        toast.success('凭据已删除')
        await refresh()
    }

    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState('all')
    const visible = (credentials ?? []).filter(
        item =>
            [item.name, item.fingerprint].some(value =>
                value.toLowerCase().includes(query.trim().toLowerCase()),
            ) &&
            (filter === 'all' ||
                (filter === 'used' ? item.referenced_by > 0 : item.referenced_by === 0)),
    )
    const create = (
        <Button
            variant="contained"
            startIcon={<AddOutlinedIcon />}
            onClick={() => {
                setEditing(null)
                setDialogOpen(true)
            }}
        >
            创建凭据
        </Button>
    )
    return (
        <>
            <SettingsTitle
                title="SSH 凭据"
                description="为 SFTP 同步源管理私钥。更换私钥后，引用它的同步源会一起更新。"
                actions={credentials?.length ? create : null}
            />
            {loadError && <Alert severity="error">{loadError}</Alert>}
            {credentials === null ? (
                !loadError && <CircularProgress size={24} />
            ) : credentials.length === 0 ? (
                <EmptySettings
                    icon={<KeyOutlinedIcon />}
                    title="暂无 SSH 凭据"
                    description="添加一把 SSH 私钥，供多个 SFTP 同步源使用。"
                    action={create}
                />
            ) : (
                <>
                    <ListTools
                        query={query}
                        onQuery={setQuery}
                        placeholder="搜索名称或公钥指纹"
                        count={visible.length}
                    >
                        <TextField
                            select
                            size="small"
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                            slotProps={{ select: { inputProps: { 'aria-label': '引用状态' } } }}
                        >
                            <MenuItem value="all">全部引用状态</MenuItem>
                            <MenuItem value="used">已引用</MenuItem>
                            <MenuItem value="unused">未引用</MenuItem>
                        </TextField>
                    </ListTools>
                    <SettingsList
                        columns="minmax(0,2fr) 1fr .8fr 1.2fr 80px"
                        labels={['名称 / 公钥指纹', '引用情况', '私钥口令', '更新时间', '操作']}
                        note="私钥与口令保存后不再显示。可通过公钥指纹核对凭据。"
                    >
                        {visible.map(item => (
                            <SettingsRow
                                key={item.id}
                                icon={
                                    <SettingIcon tone="purple">
                                        <KeyOutlinedIcon />
                                    </SettingIcon>
                                }
                                title={item.name}
                                detail={item.fingerprint}
                                actions={
                                    <>
                                        <Tooltip title="编辑">
                                            <IconButton
                                                aria-label={`编辑 ${item.name}`}
                                                onClick={() => {
                                                    setEditing(item)
                                                    setDialogOpen(true)
                                                }}
                                            >
                                                <EditOutlinedIcon />
                                            </IconButton>
                                        </Tooltip>
                                        <RowMenu
                                            name={item.name}
                                            items={[
                                                {
                                                    label: '删除',
                                                    danger: true,
                                                    action: () => setDeleting(item),
                                                },
                                            ]}
                                            details={
                                                <>
                                                    <div>公钥指纹　{item.fingerprint}</div>
                                                    <div>
                                                        更新时间　{formatTime(item.updated_at)}
                                                    </div>
                                                    <div>
                                                        引用来源　
                                                        {sources
                                                            .filter(
                                                                source =>
                                                                    source.type === 'sftp' &&
                                                                    (
                                                                        source.config as {
                                                                            credential_id?: string
                                                                        }
                                                                    ).credential_id === item.id,
                                                            )
                                                            .map(source => source.name)
                                                            .join('、') || '无'}
                                                    </div>
                                                </>
                                            }
                                        />
                                    </>
                                }
                            >
                                <Box
                                    sx={{
                                        color: item.referenced_by
                                            ? 'primary.main'
                                            : 'text.secondary',
                                    }}
                                >
                                    {item.referenced_by ? item.referenced_by + ' 个源' : '未引用'}
                                </Box>
                                <span>{item.has_passphrase ? '带口令' : '无口令'}</span>
                                <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                                    {formatTime(item.updated_at)}
                                </Box>
                            </SettingsRow>
                        ))}
                    </SettingsList>
                </>
            )}
            <CredentialDialog
                open={dialogOpen}
                credential={editing}
                onClose={() => {
                    setDialogOpen(false)
                    setEditing(null)
                }}
                onSaved={saved => void handleSaved(saved)}
            />
            <DeleteCredentialDialog
                credential={deleting}
                sources={sources}
                onClose={() => setDeleting(null)}
                onDeleted={() => void handleDeleted()}
            />
        </>
    )
}

function credentialEditToastText(saved: CredentialResponse): string {
    return saved.name === '' ? '凭据已保存' : `凭据“${saved.name}”已保存`
}
