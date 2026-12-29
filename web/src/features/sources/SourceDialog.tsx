import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import NetworkCheckOutlinedIcon from '@mui/icons-material/NetworkCheckOutlined'
import StorageSymbol from '@mui/icons-material/StorageOutlined'
import {
    Alert,
    Box,
    IconButton,
    Button,
    Chip,
    DialogActions,
    DialogContent,
    FormControl,
    FormControlLabel,
    InputLabel,
    MenuItem,
    Select,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useRef, useState } from 'react'

import {
    type CredentialResponse,
    checkSFTPSource,
    createSource,
    type GitHubReleaseConfig,
    type HTTPConfig,
    type LocalConfig,
    listCredentials,
    type S3Config,
    type SFTPConfig,
    type SFTPCredentials,
    type SMBConfig,
    type SourceConfig,
    type SourceCredentials,
    type SourceResponse,
    type SourceType,
    type UpdateSourceInput,
    updateSource,
    type WebDAVConfig,
} from '../../api'
import AppDialog from '../../app/AppDialog'
import { DialogOptions } from '../../app/DialogOptions'
import { useToast } from '../../app/toast'
import RemotePathPicker from '../files/RemotePathPicker'
import LocalDirectoryPicker from '../jobs/LocalDirectoryPicker'
import GitHubReleaseFields from './GitHubReleaseFields'
import PromoteCredentialDialog from './PromoteCredentialDialog'
import SecretField from './SecretField'

interface SourceDialogProps {
    open: boolean
    // 编辑时传入现有 Source；创建时为 null。
    source: SourceResponse | null
    onClose: () => void
    onSaved: (source: SourceResponse) => void
}

// secretKey 标识一个可三态更新的 secret 字段。
type SecretKey =
    | 'webdav.password'
    | 's3.secret_key'
    | 'sftp.password'
    | 'sftp.private_key'
    | 'sftp.passphrase'
    | 'smb.password'
    | 'github.token'
    | 'http.password'
    | 'http.token'

// SourceDialog 创建 / 编辑 Source。创建时选择协议类型并按类型动态
// 表单；编辑时 Type readonly（协议不支持原地转换）。secret 绝不回填：
// 保持空白且未修改则不发送；输入新值即替换；Clear 明确清除（空串）。
export default function SourceDialog({ open, source, onClose, onSaved }: SourceDialogProps) {
    const toast = useToast()
    const checkRequest = useRef(0)
    const [name, setName] = useState('')
    const [type, setType] = useState<SourceType>('webdav')
    const [enabled, setEnabled] = useState(true)
    const [saving, setSaving] = useState(false)
    const [checking, setChecking] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [remotePickerOpen, setRemotePickerOpen] = useState(false)
    const [localPickerOpen, setLocalPickerOpen] = useState(false)
    const [local, setLocal] = useState<LocalConfig>({ root: '' })

    // 各协议非敏感配置字段。
    const [webdav, setWebdav] = useState<WebDAVConfig>({
        endpoint: '',
        remote_root: '/',
        username: '',
    })
    const [s3, setS3] = useState<S3Config>({
        endpoint: '',
        region: '',
        bucket: '',
        prefix: '',
        path_style: true,
        access_key: '',
    })
    const [sftp, setSftp] = useState<SFTPConfig>({
        host: '',
        port: 22,
        username: '',
        remote_root: '',
        auth_method: 'password',
        host_key_fingerprint: '',
        credential_id: '',
    })
    const [smb, setSmb] = useState<SMBConfig>({
        host: '',
        port: 445,
        share: '',
        remote_root: '/',
        username: '',
        domain: '',
        signing: 'required',
    })
    // keySource 决定 private_key 方式的私钥来源：凭据库引用（与内联
    // 互斥）或一次性粘贴。credentials 是凭据库可选项。
    const [keySource, setKeySource] = useState<'credential' | 'inline'>('inline')
    const [credentials, setCredentials] = useState<CredentialResponse[]>([])
    const [promoteOpen, setPromoteOpen] = useState(false)
    const [github, setGithub] = useState<GitHubReleaseConfig>({
        repository: '',
        release_policy: 'latest',
        tag: '',
        recent_count: 0,
        include_prereleases: false,
        verify_sha256: 'if_available',
    })
    const [http, setHttp] = useState<HTTPConfig>({
        base_url: '',
        listing_mode: 'auto',
        auth_method: 'none',
        username: '',
        caddy_file_limit: 10000,
    })

    // secret 输入与三态标记：dirty 表示实际编辑，cleared 表示显式清除。
    const [secrets, setSecrets] = useState<Record<SecretKey, string>>({
        'webdav.password': '',
        's3.secret_key': '',
        'sftp.password': '',
        'sftp.private_key': '',
        'sftp.passphrase': '',
        'smb.password': '',
        'github.token': '',
        'http.password': '',
        'http.token': '',
    })
    const [secretsDirty, setSecretsDirty] = useState<Set<SecretKey>>(new Set())
    const [secretsCleared, setSecretsCleared] = useState<Set<SecretKey>>(new Set())

    // 打开或编辑目标变化时重置表单：渲染期对齐 prop 变更，避免 effect
    // 级联渲染。prevDialogKey 初始为 null 保证首渲染必对齐一次，等价于
    // 原 effect 的挂载即执行。
    const [prevDialogKey, setPrevDialogKey] = useState<{
        open: boolean
        source: SourceResponse | null
    } | null>(null)
    if (prevDialogKey === null || open !== prevDialogKey.open || source !== prevDialogKey.source) {
        setPrevDialogKey({ open, source })
        if (open) {
            setName(source?.name ?? '')
            setType(source?.type ?? 'webdav')
            setEnabled(source?.enabled ?? true)
            setLocal({ root: source?.type === 'local' ? (source.config as LocalConfig).root : '' })
            setLocalPickerOpen(false)
            setWebdav({
                endpoint:
                    source?.type === 'webdav'
                        ? ((source.config as WebDAVConfig).endpoint ?? '')
                        : '',
                remote_root:
                    source?.type === 'webdav'
                        ? ((source.config as WebDAVConfig).remote_root ?? '/')
                        : '/',
                username:
                    source?.type === 'webdav'
                        ? ((source.config as WebDAVConfig).username ?? '')
                        : '',
            })
            setS3(
                source?.type === 's3'
                    ? (() => {
                          const cfg = source.config as S3Config
                          return {
                              endpoint: cfg.endpoint ?? '',
                              region: cfg.region ?? '',
                              bucket: cfg.bucket ?? '',
                              prefix: cfg.prefix ?? '',
                              path_style: cfg.path_style ?? true,
                              access_key: cfg.access_key ?? '',
                          }
                      })()
                    : {
                          endpoint: '',
                          region: '',
                          bucket: '',
                          prefix: '',
                          path_style: true,
                          access_key: '',
                      },
            )
            setSftp(
                source?.type === 'sftp'
                    ? (() => {
                          const cfg = source.config as SFTPConfig
                          return {
                              host: cfg.host ?? '',
                              port: cfg.port ?? 22,
                              username: cfg.username ?? '',
                              remote_root: cfg.remote_root ?? '',
                              auth_method: cfg.auth_method ?? 'password',
                              host_key_fingerprint: cfg.host_key_fingerprint ?? '',
                              credential_id: cfg.credential_id ?? '',
                          }
                      })()
                    : {
                          host: '',
                          port: 22,
                          username: '',
                          remote_root: '',
                          auth_method: 'password',
                          host_key_fingerprint: '',
                          credential_id: '',
                      },
            )
            setSmb(
                source?.type === 'smb'
                    ? (() => {
                          const cfg = source.config as SMBConfig
                          return {
                              host: cfg.host ?? '',
                              port: cfg.port ?? 445,
                              share: cfg.share ?? '',
                              remote_root: cfg.remote_root ?? '/',
                              username: cfg.username ?? '',
                              domain: cfg.domain ?? '',
                              signing: cfg.signing ?? 'required',
                          }
                      })()
                    : {
                          host: '',
                          port: 445,
                          share: '',
                          remote_root: '/',
                          username: '',
                          domain: '',
                          signing: 'required',
                      },
            )
            // 私钥来源按现有引用态初始化；凭据列表在打开时加载。
            setKeySource(
                source?.type === 'sftp' && (source.config as SFTPConfig).credential_id
                    ? 'credential'
                    : 'inline',
            )
            setGithub(
                source?.type === 'github_release'
                    ? (() => {
                          const cfg = source.config as GitHubReleaseConfig
                          return {
                              repository: cfg.repository ?? '',
                              release_policy: cfg.release_policy ?? 'latest',
                              tag: cfg.tag ?? '',
                              recent_count: cfg.recent_count ?? 0,
                              include_prereleases: cfg.include_prereleases ?? false,
                              verify_sha256: cfg.verify_sha256 ?? 'if_available',
                          }
                      })()
                    : {
                          repository: '',
                          release_policy: 'latest',
                          tag: '',
                          recent_count: 0,
                          include_prereleases: false,
                          verify_sha256: 'if_available',
                      },
            )
            setHttp(
                source?.type === 'http'
                    ? (() => {
                          const cfg = source.config as HTTPConfig
                          return {
                              base_url: cfg.base_url ?? '',
                              listing_mode: cfg.listing_mode ?? 'auto',
                              auth_method: cfg.auth_method ?? 'none',
                              username: cfg.username ?? '',
                              caddy_file_limit: cfg.caddy_file_limit ?? 10000,
                          }
                      })()
                    : {
                          base_url: '',
                          listing_mode: 'auto',
                          auth_method: 'none',
                          username: '',
                          caddy_file_limit: 10000,
                      },
            )
            setSecrets({
                'webdav.password': '',
                's3.secret_key': '',
                'sftp.password': '',
                'sftp.private_key': '',
                'sftp.passphrase': '',
                'smb.password': '',
                'github.token': '',
                'http.password': '',
                'http.token': '',
            })
            setSecretsDirty(new Set())
            setSecretsCleared(new Set())
            setSaving(false)
            setChecking(false)
            setError(null)
        }
    }

    // 对话框切换 / 卸载时让在途连接检查过期：只递增 ref，不含 setState。
    useEffect(() => {
        checkRequest.current += 1
        return () => {
            checkRequest.current += 1
        }
    }, [open, source])

    // 打开时聚焦名称输入：input 挂载回调在 commit 阶段聚焦，时机与原
    // autoFocus 一致（先于 Modal 的焦点管理），不触发 jsx-a11y/no-autofocus。
    const focusNameInput = useCallback(
        (node: HTMLInputElement | null) => {
            if (node !== null && open) node.focus()
        },
        [open],
    )

    // 凭据库选项：SFTP 表单打开时加载；失败按空列表降级（选择器内
    // 提示先建凭据）。
    useEffect(() => {
        if (!open || type !== 'sftp') {
            return
        }
        let cancelled = false
        listCredentials()
            .then(list => {
                if (!cancelled) {
                    setCredentials(list)
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setCredentials([])
                }
            })
        return () => {
            cancelled = true
        }
    }, [open, type])

    function setSecret(key: SecretKey, value: string) {
        setSecrets(prev => ({ ...prev, [key]: value }))
        setSecretsDirty(prev => new Set(prev).add(key))
        setSecretsCleared(prev => {
            const next = new Set(prev)
            next.delete(key)
            return next
        })
    }

    function clearSecret(key: SecretKey) {
        setSecrets(prev => ({ ...prev, [key]: '' }))
        setSecretsDirty(prev => new Set(prev).add(key))
        setSecretsCleared(prev => new Set(prev).add(key))
    }

    function secretState(key: SecretKey): { configured: boolean; label: string | null } {
        if (source === null) {
            return { configured: false, label: null }
        }
        const configured = isSecretConfigured(source, key)
        if (secretsCleared.has(key)) {
            return { configured, label: '保存后将清除' }
        }
        return { configured, label: configured ? '已配置' : '未设置' }
    }

    function buildConfig(): SourceConfig {
        if (type === 'local') return { ...local }
        if (type === 'webdav') {
            return { ...webdav }
        }
        if (type === 's3') {
            return { ...s3 }
        }
        if (type === 'smb') {
            return { ...smb }
        }
        if (type === 'github_release') {
            return { ...github }
        }
        if (type === 'http') {
            // none / bearer 不携带 username（后端归一化同样清空，
            // 前端先行保证 PATCH 幂等比较稳定）。
            if (http.auth_method !== 'basic') {
                return { ...http, username: '' }
            }
            return { ...http }
        }
        // 内联一次性私钥时 credential_id 恒为空：引用与内联互斥。
        return keySource === 'credential' ? { ...sftp } : { ...sftp, credential_id: '' }
    }

    function buildCredentials(): SourceCredentials | undefined {
        if (type === 'local') return undefined
        if (type === 'webdav') {
            if (secretsDirty.has('webdav.password')) {
                return { password: secrets['webdav.password'] }
            }
            return undefined
        }
        if (type === 's3') {
            if (secretsDirty.has('s3.secret_key')) {
                return { secret_key: secrets['s3.secret_key'] }
            }
            return undefined
        }
        if (type === 'smb') {
            if (secretsDirty.has('smb.password')) {
                return { password: secrets['smb.password'] }
            }
            return undefined
        }
        if (type === 'github_release') {
            if (secretsDirty.has('github.token')) {
                return { token: secrets['github.token'] }
            }
            return undefined
        }
        if (type === 'http') {
            // credentials 只描述当前认证方式的 secret：另一方式的存量
            // 由后端在 Update 时按生效 auth_method 清理（存储不变量），
            // 前端不发送对方字段。
            const creds: { password?: string; bearer_token?: string } = {}
            let changed = false
            if (http.auth_method === 'basic' && secretsDirty.has('http.password')) {
                creds.password = secrets['http.password']
                changed = true
            }
            if (http.auth_method === 'bearer' && secretsDirty.has('http.token')) {
                creds.bearer_token = secrets['http.token']
                changed = true
            }
            return changed ? creds : undefined
        }
        if (keySource === 'credential') {
            // 引用与内联互斥：凭据库模式下残留的 dirty 内联输入一律丢弃。
            return undefined
        }
        const creds: SFTPCredentials = {}
        let changed = false
        for (const key of ['sftp.password', 'sftp.private_key', 'sftp.passphrase'] as const) {
            if (!secretsDirty.has(key)) {
                continue
            }
            changed = true
            if (key === 'sftp.password') {
                creds.password = secrets[key]
            } else if (key === 'sftp.private_key') {
                creds.private_key = secrets[key]
            } else {
                creds.private_key_passphrase = secrets[key]
            }
        }
        return changed ? creds : undefined
    }

    function canCheckSFTP(): boolean {
        if (sftp.host.trim() === '' || sftp.username.trim() === '') return false
        const port = sftp.port ?? 22
        if (!Number.isInteger(port) || port < 0 || port > 65535) return false
        if (sftp.auth_method === 'private_key' && keySource === 'credential') {
            return (sftp.credential_id ?? '') !== ''
        }
        const key = sftp.auth_method === 'password' ? 'sftp.password' : 'sftp.private_key'
        return secretsDirty.has(key)
            ? secrets[key] !== ''
            : source !== null && isSecretConfigured(source, key)
    }

    async function handleCheckSFTP() {
        const request = ++checkRequest.current
        setChecking(true)
        const config = buildConfig() as SFTPConfig
        try {
            const result = await checkSFTPSource({
                source_id: source?.id,
                config,
                credentials: buildCredentials() as SFTPCredentials | undefined,
            })
            if (request !== checkRequest.current) return
            if (result.ok) {
                toast.success(
                    `SFTP 检查通过：${config.host}:${config.port || 22}，源端路径「${config.remote_root || '用户 Home'}」存在且可读取（${result.latency_ms} ms）`,
                )
            } else {
                toast.error(`SFTP 检查失败：${result.error ?? '未知错误'}`)
            }
        } catch (e) {
            if (request === checkRequest.current) {
                toast.error(`SFTP 检查失败：${e instanceof Error ? e.message : String(e)}`)
            }
        } finally {
            if (request === checkRequest.current) setChecking(false)
        }
    }

    async function handleSave() {
        setSaving(true)
        setError(null)
        try {
            if (source === null) {
                const credentials = buildCredentials()
                const created = await createSource({
                    name,
                    type,
                    config: buildConfig(),
                    credentials:
                        credentials !== undefined && Object.keys(credentials).length > 0
                            ? credentials
                            : undefined,
                    enabled,
                })
                onSaved(created)
                return
            }
            const patch: UpdateSourceInput = {}
            if (name !== source.name) {
                patch.name = name
            }
            const nextConfig = buildConfig()
            if (JSON.stringify(nextConfig) !== JSON.stringify(source.config)) {
                patch.config = nextConfig
            }
            const credentials = buildCredentials()
            if (credentials !== undefined) {
                patch.credentials = credentials
            }
            if (enabled !== source.enabled) {
                patch.enabled = enabled
            }
            const updated = await updateSource(source.id, patch)
            onSaved(updated)
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e))
        } finally {
            setSaving(false)
        }
    }

    function canSave(): boolean {
        if (name.trim() === '') {
            return false
        }
        if (type === 'local') return local.root.trim() !== ''
        if (type === 'webdav') {
            return webdav.endpoint.trim() !== ''
        }
        if (type === 's3') {
            return source !== null
                ? s3.endpoint?.trim() !== '' &&
                      s3.bucket.trim() !== '' &&
                      s3.access_key.trim() !== ''
                : s3.endpoint?.trim() !== '' &&
                      s3.bucket.trim() !== '' &&
                      s3.access_key.trim() !== '' &&
                      secrets['s3.secret_key'].trim() !== ''
        }
        if (type === 'smb') {
            // 创建时密码必填（guest 不支持）；编辑时存量已配置即可。
            const passwordReady =
                source !== null
                    ? (source.credential_state.smb?.password_set ?? false)
                    : secrets['smb.password'].trim() !== ''
            return (
                smb.host.trim() !== '' &&
                smb.share.trim() !== '' &&
                smb.username.trim() !== '' &&
                passwordReady
            )
        }
        if (type === 'http') {
            if (http.base_url.trim() === '') {
                return false
            }
            if (http.auth_method === 'basic') {
                if ((http.username ?? '').trim() === '') {
                    return false
                }
                // 显式清除（或经认证方式切换联动清除）后必须重新提供：
                // basic 必须持有密码，提交「清空密码的 basic」会被后端拒绝。
                if (secretsCleared.has('http.password')) {
                    return secrets['http.password'].trim() !== ''
                }
                // 存量已配置（未清除）或本次输入了新密码即可。
                const hasStored =
                    source !== null && (source.credential_state.http?.password_set ?? false)
                return hasStored || secrets['http.password'].trim() !== ''
            }
            if (http.auth_method === 'bearer') {
                if (secretsCleared.has('http.token')) {
                    return secrets['http.token'].trim() !== ''
                }
                const hasStoredToken =
                    source !== null && (source.credential_state.http?.bearer_token_set ?? false)
                return hasStoredToken || secrets['http.token'].trim() !== ''
            }
            return true
        }
        if (type === 'github_release') {
            if (github.repository.trim() === '') {
                return false
            }
            if (github.release_policy === 'tag' && (github.tag ?? '').trim() === '') {
                return false
            }
            if (github.release_policy === 'recent') {
                const count = github.recent_count ?? 0
                if (!Number.isInteger(count) || count < 1 || count > 1000) {
                    return false
                }
            }
            return true
        }
        if (sftp.host.trim() === '' || sftp.username.trim() === '') {
            return false
        }
        if (sftp.auth_method === 'private_key') {
            if (keySource === 'credential') {
                return (sftp.credential_id ?? '') !== ''
            }
            // 内联模式必须持有私钥：存量已有（未清除）或本次粘贴——
            // 从引用态切回内联时存量已被清除，必须重贴。
            const hasStored =
                source !== null && (source.credential_state.sftp?.private_key_set ?? false)
            const pasted = secrets['sftp.private_key'].trim() !== ''
            return hasStored || pasted
        }
        return true
    }

    // promoteEligible：编辑态 + 内联私钥已存 + 未引用 → 可一键提升为
    // 凭据（提升后由后端改写为引用态）。
    const promoteEligible =
        source !== null &&
        type === 'sftp' &&
        sftp.auth_method === 'private_key' &&
        keySource === 'inline' &&
        (source.credential_state.sftp?.private_key_set ?? false)

    const secretChip = (key: SecretKey, label: string) => {
        if (source === null) {
            return null
        }
        const state = secretState(key)
        return (
            <Chip
                size="small"
                label={`${label}：${state.label ?? '未设置'}`}
                color={secretsCleared.has(key) ? 'warning' : 'default'}
            />
        )
    }

    return (
        <AppDialog
            title={source === null ? '创建同步源' : '编辑同步源'}
            icon={StorageSymbol}
            open={open}
            onClose={onClose}
            scroll="paper"
            disableRestoreFocus
        >
            <DialogContent>
                <Stack spacing={2} sx={{ pt: 1 }}>
                    {error !== null && <Alert severity="error">{error}</Alert>}
                    <Box
                        sx={{
                            display: 'grid',
                            gap: 1.5,
                            gridTemplateColumns: {
                                xs: 'minmax(0,1fr) minmax(0,1.1fr)',
                                sm: '1fr 1fr',
                            },
                        }}
                    >
                        <TextField
                            label="名称"
                            value={name}
                            onChange={e => setName(e.target.value)}
                            required
                            inputRef={focusNameInput}
                        />
                        <FormControl fullWidth>
                            <InputLabel id="source-type-label">类型</InputLabel>
                            <Select
                                labelId="source-type-label"
                                value={type}
                                label="类型"
                                disabled={source !== null}
                                onChange={e => setType(e.target.value as SourceType)}
                            >
                                <MenuItem value="webdav">WebDAV</MenuItem>
                                <MenuItem value="s3">S3</MenuItem>
                                <MenuItem value="sftp">SFTP</MenuItem>
                                <MenuItem value="smb">SMB (SMB2/SMB3)</MenuItem>
                                <MenuItem value="github_release">GitHub Release</MenuItem>
                                <MenuItem value="local">本地文件</MenuItem>
                                <MenuItem value="http">HTTP 文件服务</MenuItem>
                            </Select>
                        </FormControl>
                    </Box>
                    {source !== null && (
                        <Typography variant="caption" color="text.secondary">
                            创建后不能修改同步源类型。
                        </Typography>
                    )}

                    {type === 'local' && (
                        <TextField
                            label="源根目录"
                            value={local.root}
                            onChange={e => setLocal({ root: e.target.value })}
                            required

                            placeholder="/data/photos"
                            helperText="运行 TinySync 的主机目录；请选择已有目录。"
                            sx={{ '& input': { fontFamily: 'monospace' } }}
                            fullWidth
                            slotProps={{
                                input: {
                                    endAdornment: (
                                        <IconButton
                                            color="primary"
                                            edge="end"
                                            aria-label="浏览"
                                            title="浏览源根目录"
                                            onClick={() => setLocalPickerOpen(true)}
                                            disabled={saving}
                                        >
                                            <FolderOpenOutlinedIcon fontSize="small" />
                                        </IconButton>
                                    ),
                                },
                            }}
                        />
                    )}
                    {type === 'webdav' && (
                        <>
                            <TextField
                                label="服务地址"
                                value={webdav.endpoint}
                                onChange={e => setWebdav({ ...webdav, endpoint: e.target.value })}
                                required
                                placeholder="https://nas.example.com:5006/dav"
                                sx={{ '& input': { fontFamily: 'monospace' } }}
                            />
                            <RootField
                                value={webdav.remote_root ?? '/'}
                                onChange={value => setWebdav({ ...webdav, remote_root: value })}
                                onAction={() => setRemotePickerOpen(true)}
                                disabled={source === null}
                                helperText={
                                    source === null
                                        ? '保存同步源后可浏览选择目录。'
                                        : '留在此目录下同步，任务中的路径相对此根目录。'
                                }
                            />
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="用户名"
                                    value={webdav.username}
                                    onChange={e =>
                                        setWebdav({ ...webdav, username: e.target.value })
                                    }
                                />
                                <SecretField
                                    label="密码"
                                    value={secrets['webdav.password']}
                                    dirty={secretsDirty.has('webdav.password')}
                                    cleared={secretsCleared.has('webdav.password')}
                                    chip={secretChip('webdav.password', '密码')}
                                    onChange={v => setSecret('webdav.password', v)}
                                    onClear={() => clearSecret('webdav.password')}
                                />
                            </Box>
                        </>
                    )}

                    {type === 's3' && (
                        <>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="服务地址"
                                    value={s3.endpoint ?? ''}
                                    onChange={e => setS3({ ...s3, endpoint: e.target.value })}
                                    placeholder="https://s3.example.com"
                                    required
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                />
                                <TextField
                                    label="区域"
                                    value={s3.region}
                                    onChange={e => setS3({ ...s3, region: e.target.value })}
                                    placeholder="us-east-1"
                                />
                            </Box>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'minmax(0, 1fr) minmax(0, 1fr) auto',
                                    },
                                    gap: 2,
                                    alignItems: 'center',
                                }}
                            >
                                <TextField
                                    label="存储桶"
                                    value={s3.bucket}
                                    onChange={e => setS3({ ...s3, bucket: e.target.value })}
                                    required
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                />
                                <TextField
                                    label="前缀（可选）"
                                    value={s3.prefix ?? ''}
                                    onChange={e => setS3({ ...s3, prefix: e.target.value })}
                                    placeholder="tinysync"
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                />
                                <FormControlLabel
                                    control={
                                        <Switch
                                            checked={s3.path_style ?? true}
                                            onChange={e =>
                                                setS3({ ...s3, path_style: e.target.checked })
                                            }
                                        />
                                    }
                                    label="路径风格寻址（MinIO / 自托管）"
                                />
                            </Box>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="Access Key"
                                    value={s3.access_key}
                                    onChange={e => setS3({ ...s3, access_key: e.target.value })}
                                    required
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                />
                                <SecretField
                                    label="Secret Key"
                                    value={secrets['s3.secret_key']}
                                    dirty={secretsDirty.has('s3.secret_key')}
                                    cleared={secretsCleared.has('s3.secret_key')}
                                    chip={secretChip('s3.secret_key', 'Secret Key')}
                                    onChange={v => setSecret('s3.secret_key', v)}
                                    onClear={() => clearSecret('s3.secret_key')}
                                />
                            </Box>
                        </>
                    )}

                    {type === 'smb' && (
                        <>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr) 92px',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="主机"
                                    value={smb.host}
                                    onChange={e => setSmb({ ...smb, host: e.target.value })}
                                    required
                                    placeholder="192.168.2.10"
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                    helperText="裸主机名 / IP，不要带 smb:// 或共享名。"
                                />
                                <TextField
                                    label="端口"
                                    type="number"
                                    value={smb.port ?? 445}
                                    onChange={e => setSmb({ ...smb, port: Number(e.target.value) })}
                                />
                            </Box>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="共享名称"
                                    value={smb.share}
                                    onChange={e => setSmb({ ...smb, share: e.target.value })}
                                    required
                                    placeholder="backup"
                                    sx={{ '& input': { fontFamily: 'monospace' } }}
                                />
                                <TextField
                                    label="Domain / Workgroup（可选）"
                                    value={smb.domain ?? ''}
                                    onChange={e => setSmb({ ...smb, domain: e.target.value })}
                                    placeholder="WORKGROUP"
                                />
                            </Box>
                            <TextField
                                label="用户名"
                                value={smb.username}
                                onChange={e => setSmb({ ...smb, username: e.target.value })}
                                required
                            />
                            <SecretField
                                label="密码"
                                value={secrets['smb.password']}
                                dirty={secretsDirty.has('smb.password')}
                                cleared={secretsCleared.has('smb.password')}
                                chip={secretChip('smb.password', '密码')}
                                onChange={v => setSecret('smb.password', v)}
                                onClear={() => clearSecret('smb.password')}
                            />
                            <FormControl fullWidth>
                                <InputLabel id="smb-signing-label">消息签名</InputLabel>
                                <Select
                                    labelId="smb-signing-label"
                                    value={smb.signing}
                                    label="消息签名"
                                    onChange={e =>
                                        setSmb({
                                            ...smb,
                                            signing: e.target.value as SMBConfig['signing'],
                                        })
                                    }
                                >
                                    <MenuItem value="required">要求签名（推荐）</MenuItem>
                                    <MenuItem value="auto">服务器决定</MenuItem>
                                </Select>
                            </FormControl>
                            <RootField
                                value={smb.remote_root || '/'}
                                onChange={value => setSmb({ ...smb, remote_root: value })}
                                onAction={() => setRemotePickerOpen(true)}
                                disabled={source === null}
                                helperText={
                                    source === null
                                        ? '保存同步源后可浏览选择目录。'
                                        : 'share 内的目录（/ 表示共享根）；任务中的路径相对此根目录。'
                                }
                            />
                        </>
                    )}

                    {type === 'github_release' && (
                        <GitHubReleaseFields
                            config={github}
                            onChange={setGithub}
                            token={secrets['github.token']}
                            tokenDirty={secretsDirty.has('github.token')}
                            tokenCleared={secretsCleared.has('github.token')}
                            tokenChip={secretChip('github.token', 'Token')}
                            onTokenChange={v => setSecret('github.token', v)}
                            onTokenClear={() => clearSecret('github.token')}
                            source={source}
                        />
                    )}

                    {type === 'http' && (
                        <>
                            <TextField
                                label="服务地址"
                                value={http.base_url}
                                onChange={e => setHttp({ ...http, base_url: e.target.value })}
                                required
                                placeholder="https://mirror.example.com/releases/"
                                sx={{ '& input': { fontFamily: 'monospace' } }}
                                helperText="该 URL 即同步源根目录；不要携带 query 或锚点。"
                            />
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr)',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <FormControl fullWidth>
                                    <InputLabel id="http-listing-label">服务类型</InputLabel>
                                    <Select
                                        labelId="http-listing-label"
                                        value={http.listing_mode}
                                        label="服务类型"
                                        onChange={e =>
                                            setHttp({
                                                ...http,
                                                listing_mode: e.target
                                                    .value as HTTPConfig['listing_mode'],
                                            })
                                        }
                                    >
                                        <MenuItem value="auto">自动识别</MenuItem>
                                        <MenuItem value="nginx">nginx</MenuItem>
                                        <MenuItem value="caddy">Caddy</MenuItem>
                                        <MenuItem value="miniserve">miniserve</MenuItem>
                                    </Select>
                                </FormControl>
                                <FormControl fullWidth>
                                    <InputLabel id="http-auth-label">认证方式</InputLabel>
                                    <Select
                                        labelId="http-auth-label"
                                        value={http.auth_method}
                                        label="认证方式"
                                        onChange={e => {
                                            const next = e.target.value as HTTPConfig['auth_method']
                                            // 认证方式切换即显式清除另一方式的 secret：
                                            // 后端 Update 会按新方式清理存量（不变量的
                                            // 最终保证），前端先行清除让三态 PATCH 与
                                            // 「保存后将清除」回显保持一致。
                                            if (next !== 'basic') {
                                                clearSecret('http.password')
                                            }
                                            if (next !== 'bearer') {
                                                clearSecret('http.token')
                                            }
                                            setHttp({ ...http, auth_method: next })
                                        }}
                                    >
                                        <MenuItem value="none">无认证</MenuItem>
                                        <MenuItem value="basic">Basic</MenuItem>
                                        <MenuItem value="bearer">Bearer Token</MenuItem>
                                    </Select>
                                </FormControl>
                            </Box>
                            {http.auth_method === 'basic' && (
                                <Box
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: {
                                            xs: 'minmax(0,1fr)',
                                            sm: 'repeat(2, minmax(0, 1fr))',
                                        },
                                        gap: 2,
                                    }}
                                >
                                    <TextField
                                        label="用户名"
                                        value={http.username ?? ''}
                                        onChange={e =>
                                            setHttp({ ...http, username: e.target.value })
                                        }
                                        required
                                    />
                                    <SecretField
                                        label="密码"
                                        value={secrets['http.password']}
                                        dirty={secretsDirty.has('http.password')}
                                        cleared={secretsCleared.has('http.password')}
                                        chip={secretChip('http.password', '密码')}
                                        onChange={v => setSecret('http.password', v)}
                                        onClear={() => clearSecret('http.password')}
                                    />
                                </Box>
                            )}
                            {http.auth_method === 'bearer' && (
                                <SecretField
                                    label="Token"
                                    value={secrets['http.token']}
                                    dirty={secretsDirty.has('http.token')}
                                    cleared={secretsCleared.has('http.token')}
                                    chip={secretChip('http.token', 'Token')}
                                    onChange={v => setSecret('http.token', v)}
                                    onClear={() => clearSecret('http.token')}
                                />
                            )}
                            {(http.listing_mode === 'caddy' || http.listing_mode === 'auto') && (
                                <TextField
                                    label="Caddy directory file_limit"
                                    type="number"
                                    value={http.caddy_file_limit ?? 10000}
                                    onChange={e =>
                                        setHttp({
                                            ...http,
                                            caddy_file_limit: Number(e.target.value),
                                        })
                                    }
                                    helperText="必须与服务器 browse.file_limit 保持一致；当单目录返回条目数达到此值时，本轮同步将失败，以防止 Mirror 基于截断目录删除本地文件。"
                                />
                            )}
                        </>
                    )}

                    {type === 'sftp' && (
                        <>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'minmax(0,1fr) 92px',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="主机"
                                    value={sftp.host}
                                    onChange={e => setSftp({ ...sftp, host: e.target.value })}
                                    required
                                    placeholder="nas.example.com"
                                />
                                <TextField
                                    label="端口"
                                    type="number"
                                    value={sftp.port ?? 22}
                                    onChange={e =>
                                        setSftp({ ...sftp, port: Number(e.target.value) })
                                    }
                                />
                            </Box>
                            <Box
                                sx={{
                                    display: 'grid',
                                    gridTemplateColumns: {
                                        xs: 'repeat(2,minmax(0,1fr))',
                                        sm: 'repeat(2, minmax(0, 1fr))',
                                    },
                                    gap: 2,
                                }}
                            >
                                <TextField
                                    label="用户名"
                                    value={sftp.username}
                                    onChange={e => setSftp({ ...sftp, username: e.target.value })}
                                    required
                                />
                                <FormControl fullWidth>
                                    <InputLabel id="sftp-auth-label">认证方式</InputLabel>
                                    <Select
                                        labelId="sftp-auth-label"
                                        value={sftp.auth_method}
                                        label="认证方式"
                                        onChange={e => {
                                            const next = e.target.value as SFTPConfig['auth_method']
                                            if (next === 'password') {
                                                // 密码方式不携带凭据引用：清引用并
                                                // 复位私钥来源，避免过期 credential_id
                                                // 触发后端 400。
                                                setKeySource('inline')
                                                setSftp({
                                                    ...sftp,
                                                    auth_method: next,
                                                    credential_id: '',
                                                })
                                                return
                                            }
                                            setSftp({ ...sftp, auth_method: next })
                                        }}
                                    >
                                        <MenuItem value="password">密码</MenuItem>
                                        <MenuItem value="private_key">私钥</MenuItem>
                                    </Select>
                                </FormControl>
                            </Box>
                            {sftp.auth_method === 'password' ? (
                                <SecretField
                                    label="密码"
                                    value={secrets['sftp.password']}
                                    dirty={secretsDirty.has('sftp.password')}
                                    cleared={secretsCleared.has('sftp.password')}
                                    chip={secretChip('sftp.password', '密码')}
                                    onChange={v => setSecret('sftp.password', v)}
                                    onClear={() => clearSecret('sftp.password')}
                                />
                            ) : (
                                <>
                                    <FormControl fullWidth>
                                        <InputLabel id="sftp-key-source-label">私钥来源</InputLabel>
                                        <Select
                                            labelId="sftp-key-source-label"
                                            value={keySource}
                                            label="私钥来源"
                                            onChange={e => {
                                                const next = e.target.value as
                                                    | 'credential'
                                                    | 'inline'
                                                setKeySource(next)
                                                if (next === 'inline') {
                                                    setSftp({ ...sftp, credential_id: '' })
                                                }
                                            }}
                                        >
                                            <MenuItem value="credential">从凭据库选择</MenuItem>
                                            <MenuItem value="inline">粘贴一次性私钥</MenuItem>
                                        </Select>
                                    </FormControl>
                                    {keySource === 'credential' ? (
                                        <FormControl fullWidth required>
                                            <InputLabel id="sftp-credential-label">凭据</InputLabel>
                                            <Select
                                                labelId="sftp-credential-label"
                                                value={sftp.credential_id ?? ''}
                                                label="凭据"
                                                onChange={e =>
                                                    setSftp({
                                                        ...sftp,
                                                        credential_id: e.target.value,
                                                    })
                                                }
                                            >
                                                {credentials.length === 0 && (
                                                    <MenuItem value="">
                                                        <em>凭据库为空或加载中</em>
                                                    </MenuItem>
                                                )}
                                                {credentials.map(credential => (
                                                    <MenuItem
                                                        key={credential.id}
                                                        value={credential.id}
                                                    >
                                                        {credential.name} · {credential.fingerprint}
                                                        {credential.has_passphrase
                                                            ? '（带口令）'
                                                            : ''}
                                                    </MenuItem>
                                                ))}
                                            </Select>
                                            {credentials.length === 0 ? (
                                                <Typography
                                                    variant="caption"
                                                    color="text.secondary"
                                                    sx={{ mt: 1 }}
                                                >
                                                    凭据库为空：请先在「凭据」页创建 SSH 私钥凭据。
                                                </Typography>
                                            ) : (
                                                <Typography
                                                    variant="caption"
                                                    color="text.secondary"
                                                    sx={{ mt: 1 }}
                                                >
                                                    引用态换钥在「凭据」页一次完成，全部引用源自动生效；引用与内联私钥互斥。
                                                </Typography>
                                            )}
                                        </FormControl>
                                    ) : (
                                        <>
                                            <SecretField
                                                label="私钥（PEM）"
                                                value={secrets['sftp.private_key']}
                                                dirty={secretsDirty.has('sftp.private_key')}
                                                cleared={secretsCleared.has('sftp.private_key')}
                                                chip={secretChip('sftp.private_key', '私钥')}
                                                onChange={v => setSecret('sftp.private_key', v)}
                                                onClear={() => clearSecret('sftp.private_key')}
                                                multiline
                                            />
                                            <SecretField
                                                label="私钥口令（可选）"
                                                value={secrets['sftp.passphrase']}
                                                dirty={secretsDirty.has('sftp.passphrase')}
                                                cleared={secretsCleared.has('sftp.passphrase')}
                                                chip={secretChip('sftp.passphrase', '私钥口令')}
                                                onChange={v => setSecret('sftp.passphrase', v)}
                                                onClear={() => clearSecret('sftp.passphrase')}
                                            />
                                            {promoteEligible && (
                                                <Box>
                                                    <Button
                                                        variant="outlined"
                                                        size="small"
                                                        startIcon={
                                                            <KeyOutlinedIcon fontSize="small" />
                                                        }
                                                        onClick={() => setPromoteOpen(true)}
                                                    >
                                                        提升为凭据
                                                    </Button>
                                                    <Typography
                                                        variant="caption"
                                                        color="text.secondary"
                                                        sx={{ display: 'block', mt: 0.5 }}
                                                    >
                                                        把已保存的私钥转存为命名凭据并改为引用，换钥一次生效全部。
                                                    </Typography>
                                                </Box>
                                            )}
                                        </>
                                    )}
                                </>
                            )}
                            <RootField
                                value={sftp.remote_root ?? ''}
                                onChange={value => setSftp({ ...sftp, remote_root: value })}
                                onAction={() => void handleCheckSFTP()}
                                action="check"
                                checking={checking}
                                disabled={saving || checking || !canCheckSFTP()}
                                helperText="留空使用该用户 Home；检查当前连接信息及目录是否存在、可读取。"
                            />
                        </>
                    )}

                    {type === 'sftp' && (
                        <DialogOptions
                            label="主机密钥校验"
                            summary={
                                sftp.host_key_fingerprint ? '已设置指纹' : '未设置，将跳过校验'
                            }
                        >
                            <TextField
                                label="主机密钥指纹（SHA256，可选）"
                                value={sftp.host_key_fingerprint}
                                onChange={e =>
                                    setSftp({ ...sftp, host_key_fingerprint: e.target.value })
                                }
                                placeholder="SHA256:UC1Dk4I9LLQOV3B8eZ5FlrUUcbbNie4INffe2TDTz3k"
                                sx={{ '& input': { fontFamily: 'monospace' } }}
                                helperText="留空将跳过主机密钥校验；填写后会严格校验。"
                            />
                        </DialogOptions>
                    )}
                </Stack>
            </DialogContent>
            <DialogActions>
                <FormControlLabel
                    control={
                        <Switch
                            checked={enabled}
                            onChange={e => setEnabled(e.target.checked)}
                            disabled={saving}
                        />
                    }
                    label="启用"
                    sx={{ mr: 'auto' }}
                />
                <Button onClick={onClose} disabled={saving}>
                    取消
                </Button>
                <Button
                    onClick={() => void handleSave()}
                    variant="contained"
                    disabled={saving || checking || !canSave()}
                >
                    {saving ? '保存中…' : '保存'}
                </Button>
            </DialogActions>
            <LocalDirectoryPicker
                open={localPickerOpen}
                initialPath={local.root}
                onClose={() => setLocalPickerOpen(false)}
                onPick={path => {
                    setLocal({ root: path })
                    setLocalPickerOpen(false)
                }}
            />
            <RemotePathPicker
                open={remotePickerOpen}
                onClose={() => setRemotePickerOpen(false)}
                onPick={path => {
                    if (type === 'webdav') {
                        setWebdav({ ...webdav, remote_root: path })
                    } else if (type === 'smb') {
                        setSmb({ ...smb, remote_root: path })
                    } else {
                        setSftp({ ...sftp, remote_root: path })
                    }
                    setRemotePickerOpen(false)
                }}
                boundSourceId={source?.id}
                initialPath={
                    type === 'webdav'
                        ? (webdav.remote_root ?? '/')
                        : type === 'smb'
                          ? smb.remote_root || '/'
                          : sftp.remote_root || '/'
                }
            />
            <PromoteCredentialDialog
                open={promoteOpen}
                source={promoteEligible ? source : null}
                onClose={() => setPromoteOpen(false)}
                onPromoted={updated => {
                    setPromoteOpen(false)
                    onSaved(updated)
                }}
            />
        </AppDialog>
    )
}

function RootField({
    value,
    onChange,
    onAction,
    action = 'browse',
    checking = false,
    disabled,
    helperText,
}: {
    value: string
    onChange: (value: string) => void
    onAction: () => void
    action?: 'browse' | 'check'
    checking?: boolean
    disabled: boolean
    helperText: string
}) {
    return (
        <TextField
            label="源端路径"
            value={value}
            onChange={event => onChange(event.target.value)}
            placeholder="/"
            helperText={helperText}
            sx={{ minWidth: 0, '& input': { fontFamily: 'monospace' } }}
            fullWidth
            slotProps={{
                input: {
                    endAdornment:
                        action === 'check' ? (
                            <Button
                                startIcon={<NetworkCheckOutlinedIcon />}
                                size="small"
                                disabled={disabled}
                                onClick={onAction}
                                sx={{ flexShrink: 0 }}
                            >
                                {checking ? '检查中…' : '检查'}
                            </Button>
                        ) : (
                            <IconButton
                                color="primary"
                                edge="end"
                                aria-label="浏览"
                                title="浏览源端路径"
                                onClick={onAction}
                                disabled={disabled}
                            >
                                <FolderOpenOutlinedIcon fontSize="small" />
                            </IconButton>
                        ),
                },
            }}
        />
    )
}

// isSecretConfigured 从响应 credential_state 读取 secret 是否已设置。
function isSecretConfigured(source: SourceResponse, key: SecretKey): boolean {
    const state = source.credential_state
    switch (key) {
        case 'webdav.password':
            return state.webdav?.password_set ?? false
        case 's3.secret_key':
            return state.s3?.secret_key_set ?? false
        case 'sftp.password':
            return state.sftp?.password_set ?? false
        case 'sftp.private_key':
            return state.sftp?.private_key_set ?? false
        case 'sftp.passphrase':
            return state.sftp?.private_key_passphrase_set ?? false
        case 'smb.password':
            return state.smb?.password_set ?? false
        case 'github.token':
            return state.github_release?.token_set ?? false
        case 'http.password':
            return state.http?.password_set ?? false
        case 'http.token':
            return state.http?.bearer_token_set ?? false
    }
}
