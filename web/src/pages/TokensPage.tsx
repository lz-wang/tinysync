import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import TerminalRoundedIcon from '@mui/icons-material/TerminalRounded'
import { Alert, Box, Button, CircularProgress, MenuItem, Stack, TextField } from '@mui/material'
import { useCallback, useEffect, useState } from 'react'

import {
    type APITokenResponse,
    type CreateAPITokenInput,
    createAPIToken,
    listAPITokens,
    revokeAPIToken,
} from '../api'
import { formatTime } from '../app/formatTime'
import { useToast } from '../app/toast'
import {
    EmptySettings,
    ListTools,
    RowMenu,
    SettingIcon,
    SettingsList,
    SettingsRow,
    SettingsTitle,
    SettingStatus,
} from '../features/settings/SettingsList'
import CreateTokenDialog from '../features/tokens/CreateTokenDialog'
import RawTokenDialog from '../features/tokens/RawTokenDialog'
import RevokeTokenDialog from '../features/tokens/RevokeTokenDialog'

// tokenStatus 计算 token 展示状态：撤销优先于过期。
function tokenStatus(token: APITokenResponse): {
    label: string
    color: 'success' | 'warning' | 'error'
} {
    if (token.revoked_at !== '') {
        return { label: '已撤销', color: 'error' }
    }
    if (token.expires_at !== '' && new Date(token.expires_at).getTime() <= Date.now()) {
        return { label: '已过期', color: 'warning' }
    }
    return { label: '有效', color: 'success' }
}

// TokensPage 是 API Token 管理页：列表 / 创建（raw 一次性展示）/
// 撤销。scope 与 expiration 创建后不可变，需要变更时 revoke + 新建。
export default function TokensPage() {
    const toast = useToast()
    const [tokens, setTokens] = useState<APITokenResponse[] | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [createOpen, setCreateOpen] = useState(false)
    const [rawToken, setRawToken] = useState<{ name: string; raw: string } | null>(null)
    const [revokeTarget, setRevokeTarget] = useState<APITokenResponse | null>(null)

    const refresh = useCallback(async () => {
        setLoadError(null)
        try {
            setTokens(await listAPITokens())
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

    const handleCreate = async (input: CreateAPITokenInput): Promise<void> => {
        const response = await createAPIToken(input)
        setCreateOpen(false)
        // raw 只出现一次：交给一次性弹窗展示，关闭即清空 state。
        setRawToken({ name: response.api_token.name, raw: response.raw_token })
        await refresh()
    }

    const handleRevoke = async (id: string): Promise<void> => {
        await revokeAPIToken(id)
        setRevokeTarget(null)
        await refresh()
    }

    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState('全部状态')
    const visible = (tokens ?? []).filter(
        item =>
            [item.name, item.prefix].some(value =>
                value.toLowerCase().includes(query.trim().toLowerCase()),
            ) &&
            (filter === '全部状态' || tokenStatus(item).label === filter),
    )
    const create = (
        <Button
            variant="contained"
            startIcon={<AddOutlinedIcon />}
            onClick={() => setCreateOpen(true)}
        >
            创建令牌
        </Button>
    )
    return (
        <>
            <SettingsTitle
                title="API 令牌"
                description="为自动化脚本分配访问权限，查看使用情况并撤销不再需要的令牌。"
                actions={tokens?.length ? create : null}
            />
            {loadError && <Alert severity="error">{loadError}</Alert>}
            {tokens === null ? (
                !loadError && <CircularProgress size={24} />
            ) : tokens.length === 0 ? (
                <EmptySettings
                    icon={<TerminalRoundedIcon />}
                    title="暂无 API 令牌"
                    description="为脚本创建令牌，只授予所需的权限。"
                    action={create}
                />
            ) : (
                <>
                    <ListTools
                        query={query}
                        onQuery={setQuery}
                        placeholder="搜索名称或令牌前缀"
                        count={visible.length}
                    >
                        <TextField
                            select
                            size="small"
                            value={filter}
                            onChange={e => setFilter(e.target.value)}
                            slotProps={{ select: { inputProps: { 'aria-label': '令牌状态' } } }}
                        >
                            {['全部状态', '有效', '已过期', '已撤销'].map(value => (
                                <MenuItem key={value} value={value}>
                                    {value}
                                </MenuItem>
                            ))}
                        </TextField>
                    </ListTools>
                    <SettingsList
                        columns="minmax(0,1.65fr) 1fr .75fr 1.2fr 1.2fr 40px"
                        labels={['名称 / 前缀', '权限', '状态', '最近使用', '过期时间', '操作']}
                        note="完整令牌仅在创建时显示一次，请在关闭弹窗前妥善保存。"
                    >
                        {visible.map(token => {
                            const status = tokenStatus(token)
                            const last = token.last_used_at
                                ? formatTime(token.last_used_at)
                                : '从未使用'
                            const expires = token.expires_at
                                ? formatTime(token.expires_at)
                                : '永久有效'
                            return (
                                <SettingsRow
                                    key={token.id}
                                    icon={
                                        <SettingIcon>
                                            <TerminalRoundedIcon />
                                        </SettingIcon>
                                    }
                                    title={token.name}
                                    detail={token.prefix + '…'}
                                    actions={
                                        <RowMenu
                                            name={token.name}
                                            items={
                                                token.revoked_at
                                                    ? []
                                                    : [
                                                          {
                                                              label: '撤销令牌',
                                                              danger: true,
                                                              action: () => setRevokeTarget(token),
                                                          },
                                                      ]
                                            }
                                            details={
                                                <>
                                                    <div>
                                                        创建时间　{formatTime(token.created_at)}
                                                    </div>
                                                    <div>最近使用　{last}</div>
                                                    <div>过期时间　{expires}</div>
                                                    {token.revoked_at && (
                                                        <div>
                                                            撤销时间　{formatTime(token.revoked_at)}
                                                        </div>
                                                    )}
                                                </>
                                            }
                                        />
                                    }
                                >
                                    <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
                                        {token.scopes.map(scope => (
                                            <Box
                                                key={scope}
                                                sx={{
                                                    border: 1,
                                                    borderColor: 'divider',
                                                    borderRadius: 0.75,
                                                    px: 0.75,
                                                    fontSize: 12,
                                                    fontFamily: 'monospace',
                                                }}
                                            >
                                                {scope}
                                            </Box>
                                        ))}
                                    </Stack>
                                    <SettingStatus
                                        label={status.label}
                                        color={
                                            token.revoked_at
                                                ? 'text.secondary'
                                                : status.color + '.main'
                                        }
                                    />
                                    <span>
                                        <Box
                                            component="span"
                                            sx={{ display: { xs: 'inline', sm: 'none' } }}
                                        >
                                            {token.last_used_at ? '最近使用 ' : ''}
                                        </Box>
                                        {last}
                                    </span>
                                    <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                                        {expires}
                                    </Box>
                                </SettingsRow>
                            )
                        })}
                    </SettingsList>
                </>
            )}
            <CreateTokenDialog
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                onCreated={handleCreate}
            />
            <RawTokenDialog token={rawToken} onClose={() => setRawToken(null)} />
            <RevokeTokenDialog
                token={revokeTarget}
                onClose={() => setRevokeTarget(null)}
                onRevoked={handleRevoke}
            />
        </>
    )
}
