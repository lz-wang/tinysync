import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CloudOutlined from '@mui/icons-material/CloudOutlined'
import DeleteSymbol from '@mui/icons-material/DeleteOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import GitHub from '@mui/icons-material/GitHub'
import LanguageOutlined from '@mui/icons-material/LanguageOutlined'
import LanOutlined from '@mui/icons-material/LanOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import StorageOutlined from '@mui/icons-material/StorageOutlined'
import TerminalOutlined from '@mui/icons-material/TerminalOutlined'
import {
    Box,
    Button,
    Checkbox,
    Chip,
    CircularProgress,
    DialogActions,
    DialogContent,
    InputAdornment,
    MenuItem,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TablePagination,
    TableRow,
    TableSortLabel,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'

import {
    deleteSource,
    type GitHubReleaseConfig,
    type HTTPConfig,
    type LocalConfig,
    listJobs,
    listSources,
    type S3Config,
    type SFTPConfig,
    type SMBConfig,
    type SourceResponse,
    testSource,
    updateSource,
    type WebDAVConfig,
} from '../api'
import AppDialog from '../app/AppDialog'
import { useToast } from '../app/toast'
import { usePageTitle } from '../app/usePageTitle'
import { Heading, NameCell, SortMenu } from '../app/Workspace'
import { remoteFilesPath } from '../features/files/routes'
import { RowMenu } from '../features/settings/SettingsList'
import DeleteSourceDialog from '../features/sources/DeleteSourceDialog'
import RegistrySection from '../features/sources/RegistrySection'
import SourceDialog from '../features/sources/SourceDialog'

type SortField = 'name' | 'type' | 'location' | 'enabled'

// SourcesPage 使用原生 MUI Table 管理同步源（文件协议 Source）；页尾的
// Registry 分区承载 OCI 目标仓库与加速器配置；操作反馈统一走全局 toast。
const icons = {
    webdav: CloudOutlined,
    s3: StorageOutlined,
    sftp: TerminalOutlined,
    smb: LanOutlined,
    github_release: GitHub,
    local: FolderOutlined,
    http: LanguageOutlined,
}
type Checks = Record<string, { ok: boolean; version: string; time: string }>
export default function SourcesPage() {
    const [params] = useSearchParams()
    const view = params.get('tab')
    usePageTitle('同步源')
    return view === 'registry' || view === 'mirror' ? (
        <RegistrySection key={view} view={view} />
    ) : (
        <FileSources />
    )
}
function FileSources() {
    const toast = useToast()
    const [sources, setSources] = useState<SourceResponse[] | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [params, setParams] = useSearchParams()
    const [dialogOpen, setDialogOpen] = useState(false)
    // 深链 ?create=1 直接打开创建对话框：渲染期锁存打开动作（避免
    // effect 内 setState 级联渲染）；replace 导航不能在渲染期执行，
    // URL 参数的清理由 effect 完成。
    const createRequested = params.get('create') === '1'
    const [prevCreateRequested, setPrevCreateRequested] = useState<boolean | null>(null)
    if (prevCreateRequested === null || createRequested !== prevCreateRequested) {
        setPrevCreateRequested(createRequested)
        if (createRequested) setDialogOpen(true)
    }
    useEffect(() => {
        if (!createRequested) {
            return
        }
        const next = new URLSearchParams(params)
        next.delete('create')
        setParams(next, { replace: true })
    }, [createRequested, params, setParams])
    const [editing, setEditing] = useState<SourceResponse | null>(null)
    const [deleting, setDeleting] = useState<SourceResponse | null>(null)
    const [batchDeleting, setBatchDeleting] = useState<SourceResponse[] | null>(null)
    const [counts, setCounts] = useState<Record<string, number> | null>(null)
    const [checks, setChecks] = useState<Checks>({})
    useEffect(() => {
        void listJobs()
            .then(jobs => {
                const next: Record<string, number> = {}
                for (const { config } of jobs)
                    if ('source_id' in config)
                        next[config.source_id] = (next[config.source_id] ?? 0) + 1
                setCounts(next)
            })
            .catch(() => toast.error('无法加载关联任务数'))
    }, [toast])
    const [testing, setTesting] = useState<string | null>(null)
    const reload = useCallback(async () => setSources(await listSources()), [])
    useEffect(() => {
        const run = async () => {
            await reload()
        }
        run().catch(e => {
            setLoadError(e instanceof Error ? e.message : String(e))
            toast.error(e instanceof Error ? e.message : String(e))
        })
    }, [reload, toast])
    async function handleEnabledChanged(source: SourceResponse, enabled: boolean) {
        try {
            const saved = await updateSource(source.id, { enabled })
            setSources(prev => prev?.map(item => (item.id === saved.id ? saved : item)) ?? null)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }

    async function handleTest(source: SourceResponse) {
        setTesting(source.id)
        const record = (ok: boolean) =>
            setChecks(prev => ({
                ...prev,
                [source.id]: {
                    ok,
                    time: new Date().toLocaleTimeString(),
                    version: source.updated_at,
                },
            }))
        try {
            const result = await testSource(source.id)
            record(result.ok)
            if (result.ok) {
                toast.success(
                    source.type === 'local'
                        ? `“${source.name}”本地目录可访问，耗时 ${result.latency_ms} ms`
                        : `“${source.name}”连接成功，耗时 ${result.latency_ms} ms`,
                )
            } else {
                toast.error(
                    `“${source.name}”${source.type === 'local' ? '本地目录访问' : '连接'}失败：${result.error ?? '未知错误'}`,
                )
            }
        } catch (e) {
            record(false)
            toast.error(e instanceof Error ? e.message : String(e))
        } finally {
            setTesting(null)
        }
    }
    async function handleBatchDelete() {
        if (batchDeleting === null) return
        try {
            await Promise.all(batchDeleting.map(source => deleteSource(source.id)))
            setSources(
                prev =>
                    prev?.filter(source => !batchDeleting.some(item => item.id === source.id)) ??
                    null,
            )
            toast.success(`已删除 ${batchDeleting.length} 个同步源`)
            setBatchDeleting(null)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    return (
        <Stack spacing={3}>
            <Stack spacing={2}>
                {sources === null && loadError === null ? (
                    <CircularProgress size={24} />
                ) : sources !== null ? (
                    <SourceTable
                        sources={sources}
                        testing={testing}
                        counts={counts}
                        checks={checks}
                        onAdd={() => {
                            setEditing(null)
                            setDialogOpen(true)
                        }}
                        onTest={source => void handleTest(source)}
                        onEdit={source => {
                            setEditing(source)
                            setDialogOpen(true)
                        }}
                        onDelete={setDeleting}
                        onBatchDelete={setBatchDeleting}
                        onEnabledChanged={(source, enabled) =>
                            void handleEnabledChanged(source, enabled)
                        }
                    />
                ) : (
                    // 初始加载失败：详情已在 toast 中展示，区域保留简短失败文案。
                    <Typography variant="body2" color="text.secondary">
                        同步源加载失败。
                    </Typography>
                )}
                <SourceDialog
                    open={dialogOpen}
                    source={editing}
                    onClose={() => {
                        setDialogOpen(false)
                        setEditing(null)
                    }}
                    onSaved={() => {
                        setDialogOpen(false)
                        setEditing(null)
                        void reload()
                    }}
                />
                <DeleteSourceDialog
                    source={deleting}
                    onClose={() => setDeleting(null)}
                    onDeleted={id => {
                        setDeleting(null)
                        setSources(prev => prev?.filter(source => source.id !== id) ?? null)
                    }}
                />
                <AppDialog
                    title="删除已选同步源？"
                    icon={DeleteSymbol}
                    compact
                    tone="error"
                    open={batchDeleting !== null}
                    onClose={() => setBatchDeleting(null)}
                    maxWidth="xs"
                    fullWidth
                >
                    <DialogContent>
                        <Typography>
                            确认删除 {batchDeleting?.length ?? 0} 个同步源？不会删除源端文件。
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setBatchDeleting(null)}>取消</Button>
                        <Button
                            color="error"
                            variant="contained"
                            onClick={() => void handleBatchDelete()}
                        >
                            删除
                        </Button>
                    </DialogActions>
                </AppDialog>
            </Stack>
        </Stack>
    )
}

function SourceTable({
    sources,
    testing,
    counts,
    checks,
    onAdd,
    onTest,
    onEdit,
    onDelete,
    onBatchDelete,
    onEnabledChanged,
}: {
    sources: SourceResponse[]
    testing: string | null
    counts: Record<string, number> | null
    checks: Checks
    onAdd: () => void
    onTest: (source: SourceResponse) => void
    onEdit: (source: SourceResponse) => void
    onDelete: (source: SourceResponse) => void
    onBatchDelete: (sources: SourceResponse[]) => void
    onEnabledChanged: (source: SourceResponse, enabled: boolean) => void
}) {
    const [batch, setBatch] = useState(false)
    const [selected, setSelected] = useState<string[]>([])
    const [query, setQuery] = useState('')
    const [type, setType] = useState('all')
    const [status, setStatus] = useState('all')
    const [sort, setSort] = useState<{ field: SortField; direction: 'asc' | 'desc' }>({
        field: 'name',
        direction: 'asc',
    })
    const [page, setPage] = useState(0)
    const [rowsPerPage, setRowsPerPage] = useState(15)
    const visible = useMemo(
        () =>
            sources
                .filter(source => {
                    const needle = query.trim().toLowerCase()
                    return (
                        (needle === '' ||
                            `${source.name} ${source.type} ${locationSummary(source)}`
                                .toLowerCase()
                                .includes(needle)) &&
                        (type === 'all' || source.type === type) &&
                        (status === 'all' || String(source.enabled) === status)
                    )
                })
                .sort((a, b) => {
                    const value = (source: SourceResponse) =>
                        sort.field === 'location'
                            ? locationSummary(source)
                            : String(source[sort.field])
                    return (
                        value(a).localeCompare(value(b), 'zh-CN', { numeric: true }) *
                        (sort.direction === 'asc' ? 1 : -1)
                    )
                }),
        [sources, query, sort, status, type],
    )
    const paginated = useMemo(
        () => visible.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
        [page, rowsPerPage, visible],
    )
    // 数据缩减后把超出范围的页码钳回最后一页：渲染期对齐，避免 effect
    // 级联渲染。
    const [prevClampKey, setPrevClampKey] = useState({
        page,
        rowsPerPage,
        count: visible.length,
    })
    if (
        page !== prevClampKey.page ||
        rowsPerPage !== prevClampKey.rowsPerPage ||
        visible.length !== prevClampKey.count
    ) {
        setPrevClampKey({ page, rowsPerPage, count: visible.length })
        const lastPage = Math.max(0, Math.ceil(visible.length / rowsPerPage) - 1)
        if (page > lastPage) setPage(lastPage)
    }
    const chosen = sources.filter(source => selected.includes(source.id))
    const toggleSort = (field: SortField) => {
        setSort(prev => ({
            field,
            direction: prev.field === field && prev.direction === 'asc' ? 'desc' : 'asc',
        }))
        setPage(0)
    }
    const header = (label: string, field: SortField) => (
        <TableSortLabel
            active={sort.field === field}
            direction={sort.field === field ? sort.direction : 'asc'}
            onClick={() => toggleSort(field)}
        >
            {label}
        </TableSortLabel>
    )
    const allVisible =
        paginated.length > 0 && paginated.every(source => selected.includes(source.id))
    const someVisible = paginated.some(source => selected.includes(source.id))
    return (
        <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
            <Heading title="文件同步源">
                <Button
                    onClick={() => {
                        setBatch(!batch)
                        setSelected([])
                    }}
                >
                    {batch ? '取消选择' : '批量选择'}
                </Button>{' '}
                <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={onAdd}>
                    添加同步源
                </Button>
            </Heading>
            {chosen.length > 0 && (
                <Stack direction="row" spacing={1}>
                    <Typography variant="body2">已选 {chosen.length} 项</Typography>
                    <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        startIcon={<DeleteOutlineIcon />}
                        onClick={() => onBatchDelete(chosen)}
                    >
                        批量删除
                    </Button>
                </Stack>
            )}
            <Stack className="filters">
                <TextField
                    size="small"
                    placeholder="搜索名称、类型或位置"
                    value={query}
                    onChange={event => {
                        setQuery(event.target.value)
                        setPage(0)
                    }}
                    slotProps={{
                        input: {
                            startAdornment: (
                                <InputAdornment position="start">
                                    <SearchOutlinedIcon fontSize="small" />
                                </InputAdornment>
                            ),
                        },
                    }}
                />
                <TextField
                    select
                    size="small"
                    label="类型"
                    value={type}
                    onChange={event => {
                        setType(event.target.value)
                        setPage(0)
                    }}
                    sx={{ minWidth: 110 }}
                >
                    <MenuItem value="all">全部类型</MenuItem>
                    <MenuItem value="webdav">WebDAV</MenuItem>
                    <MenuItem value="s3">S3</MenuItem>
                    <MenuItem value="sftp">SFTP</MenuItem>
                    <MenuItem value="smb">SMB</MenuItem>
                    <MenuItem value="github_release">GitHub Release</MenuItem>
                    <MenuItem value="local">本地</MenuItem>
                    <MenuItem value="http">HTTP</MenuItem>
                </TextField>
                <TextField
                    select
                    size="small"
                    label="状态"
                    value={status}
                    onChange={event => {
                        setStatus(event.target.value)
                        setPage(0)
                    }}
                    sx={{ minWidth: 110 }}
                >
                    <MenuItem value="all">全部状态</MenuItem>
                    <MenuItem value="true">已启用</MenuItem>
                    <MenuItem value="false">已停用</MenuItem>
                </TextField>
                <SortMenu<SortField>
                    labels={{ name: '名称', type: '类型', location: '位置', enabled: '状态' }}
                    current={sort.field}
                    direction={sort.direction}
                    onSort={toggleSort}
                />
            </Stack>
            <Paper
                variant="outlined"
                sx={{
                    flex: 1,
                    width: '100%',
                    minWidth: 0,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                }}
            >
                <TableContainer
                    sx={{
                        flexGrow: 1,
                        minHeight: 0,
                        overflow: 'auto',
                        containerType: 'inline-size',
                        borderTopLeftRadius: 'inherit',
                        borderTopRightRadius: 'inherit',
                    }}
                >
                    <Table size="small" className={batch ? 'compact-list batch' : 'compact-list'}>
                        <TableHead>
                            <TableRow>
                                {batch && (
                                    <TableCell padding="checkbox">
                                        <Checkbox
                                            size="small"
                                            slotProps={{ input: { 'aria-label': '全选本页' } }}
                                            checked={allVisible}
                                            indeterminate={someVisible && !allVisible}
                                            onChange={event =>
                                                setSelected(
                                                    event.target.checked
                                                        ? [
                                                              ...new Set([
                                                                  ...selected,
                                                                  ...paginated.map(
                                                                      source => source.id,
                                                                  ),
                                                              ]),
                                                          ]
                                                        : selected.filter(
                                                              id =>
                                                                  !paginated.some(
                                                                      source => source.id === id,
                                                                  ),
                                                          ),
                                                )
                                            }
                                        />
                                    </TableCell>
                                )}
                                <TableCell>{header('名称', 'name')}</TableCell>
                                <TableCell>{header('类型', 'type')}</TableCell>
                                <TableCell>{header('位置', 'location')}</TableCell>
                                <TableCell>{header('状态', 'enabled')}</TableCell>
                                <TableCell align="center">操作</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {paginated.map(source => (
                                <TableRow
                                    key={source.id}
                                    hover
                                    selected={selected.includes(source.id)}
                                >
                                    {batch && (
                                        <TableCell padding="checkbox">
                                            <Checkbox
                                                size="small"
                                                slotProps={{
                                                    input: { 'aria-label': '选择 ' + source.name },
                                                }}
                                                checked={selected.includes(source.id)}
                                                onChange={event =>
                                                    setSelected(prev =>
                                                        event.target.checked
                                                            ? [...prev, source.id]
                                                            : prev.filter(id => id !== source.id),
                                                    )
                                                }
                                            />
                                        </TableCell>
                                    )}
                                    <TableCell className="name">
                                        <NameCell icon={<Box component={icons[source.type]} />}>
                                            <Typography
                                                component={RouterLink}
                                                to={remoteFilesPath(source.id)}
                                                variant="body2"
                                                sx={{
                                                    fontWeight: 500,
                                                    color: 'primary.main',
                                                    textDecoration: 'none',
                                                    '&:hover': { textDecoration: 'underline' },
                                                }}
                                            >
                                                {source.name}
                                            </Typography>
                                            <Typography
                                                variant="caption"
                                                color="text.secondary"
                                                sx={{ display: 'block' }}
                                            >
                                                {counts === null ? '—' : (counts[source.id] ?? 0)}{' '}
                                                个任务
                                            </Typography>
                                        </NameCell>
                                    </TableCell>
                                    <TableCell className="hidden-small">
                                        <Stack
                                            direction="row"
                                            spacing={1}
                                            sx={{ alignItems: 'center' }}
                                        >
                                            <Box
                                                component={icons[source.type]}
                                                color="primary"
                                                fontSize="small"
                                            />
                                            <Typography variant="body2">
                                                {
                                                    {
                                                        github_release: 'GitHub Release',
                                                        local: 'LOCAL',
                                                        webdav: 'WebDAV',
                                                        s3: 'S3',
                                                        smb: 'SMB',
                                                        sftp: 'SFTP',
                                                        http: 'HTTP',
                                                    }[source.type]
                                                }
                                            </Typography>
                                        </Stack>
                                    </TableCell>
                                    <TableCell
                                        sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}
                                    >
                                        <span className="path-end" title={locationSummary(source)}>
                                            <bdi dir="ltr">{locationSummary(source)}</bdi>
                                        </span>
                                        <Typography
                                            variant="caption"
                                            sx={{ display: 'block' }}
                                            color={
                                                checks[source.id]?.version !== source.updated_at
                                                    ? 'text.secondary'
                                                    : checks[source.id].ok
                                                      ? 'success.main'
                                                      : 'error.main'
                                            }
                                        >
                                            {checks[source.id]?.version !== source.updated_at
                                                ? '本页尚未测试'
                                                : `上次测试${checks[source.id].ok ? '成功' : '失败'} · ${checks[source.id].time}`}
                                        </Typography>
                                    </TableCell>
                                    <TableCell className="status">
                                        <Tooltip title={source.enabled ? '停用' : '启用'}>
                                            <Chip
                                                component="button"
                                                clickable
                                                label={source.enabled ? '已启用' : '已停用'}
                                                color={source.enabled ? 'success' : 'default'}
                                                size="small"
                                                onClick={() =>
                                                    onEnabledChanged(source, !source.enabled)
                                                }
                                            />
                                        </Tooltip>
                                    </TableCell>
                                    <TableCell align="center">
                                        <Stack
                                            direction="row"
                                            spacing={0.25}
                                            sx={{ justifyContent: 'center' }}
                                        >
                                            <Tooltip
                                                title={
                                                    source.type === 'local'
                                                        ? '测试本地目录'
                                                        : '测试连接'
                                                }
                                            >
                                                <span>
                                                    <Button
                                                        variant="text"
                                                        size="small"
                                                        aria-label={`测试 ${source.name}`}
                                                        disabled={testing !== null}
                                                        onClick={() => onTest(source)}
                                                    >
                                                        {testing === source.id ? (
                                                            <CircularProgress size={18} />
                                                        ) : (
                                                            <>测试</>
                                                        )}
                                                    </Button>
                                                </span>
                                            </Tooltip>
                                            <RowMenu
                                                name={source.name}
                                                details={
                                                    <Typography>
                                                        {locationSummary(source)}
                                                    </Typography>
                                                }
                                                items={[
                                                    { label: '编辑', action: () => onEdit(source) },
                                                    {
                                                        label: '删除',
                                                        action: () => onDelete(source),
                                                        danger: true,
                                                    },
                                                ]}
                                            />
                                        </Stack>
                                    </TableCell>
                                </TableRow>
                            ))}
                            {paginated.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={6} sx={{ px: 0 }}>
                                        <Box
                                            sx={{
                                                position: 'sticky',
                                                left: 0,
                                                width: '100cqi',
                                                py: 6,
                                                textAlign: 'center',
                                            }}
                                        >
                                            <Typography color="text.secondary">
                                                暂无匹配的同步源
                                            </Typography>
                                        </Box>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </TableContainer>
                <TablePagination
                    component="div"
                    count={visible.length}
                    page={page}
                    rowsPerPage={rowsPerPage}
                    rowsPerPageOptions={[10, 15, 20, 50, 100]}
                    labelRowsPerPage="每页"
                    onPageChange={(_, nextPage) => setPage(nextPage)}
                    onRowsPerPageChange={event => {
                        setRowsPerPage(Number.parseInt(event.target.value, 10))
                        setPage(0)
                    }}
                />
            </Paper>
        </Stack>
    )
}
function locationSummary(source: SourceResponse): string {
    const config = source.config
    switch (source.type) {
        case 'local':
            return (config as LocalConfig).root
        case 'webdav':
            return (config as WebDAVConfig).endpoint ?? ''
        case 's3': {
            const cfg = config as S3Config
            return `${urlHost(cfg.endpoint ?? '')}/${cfg.bucket}${cfg.prefix ? `/${cfg.prefix}` : ''}`
        }
        case 'sftp': {
            const cfg = config as SFTPConfig
            return `${cfg.host}:${cfg.port ?? 22}${cfg.remote_root}`
        }
        case 'smb': {
            const cfg = config as SMBConfig
            // secret 绝不拼入 URL；username 单独列展示。
            return `smb://${cfg.host}:${cfg.port ?? 445}/${cfg.share}${cfg.remote_root === '/' ? '' : cfg.remote_root}`
        }
        case 'github_release': {
            const cfg = config as GitHubReleaseConfig
            switch (cfg.release_policy) {
                case 'tag':
                    return `${cfg.repository} · ${cfg.tag ?? ''}`
                case 'recent':
                    return `${cfg.repository} · 最近 ${cfg.recent_count ?? 0} 个版本`
                case 'all':
                    return `${cfg.repository} · 全部版本`
                default:
                    return `${cfg.repository} · 最新稳定版`
            }
        }
        case 'http': {
            const cfg = config as HTTPConfig
            const mode =
                cfg.listing_mode && cfg.listing_mode !== 'auto' ? ` · ${cfg.listing_mode}` : ''
            const auth =
                cfg.auth_method && cfg.auth_method !== 'none' ? ` · ${cfg.auth_method}` : ''
            return `${cfg.base_url}${mode}${auth}`
        }
    }
}
function urlHost(endpoint: string): string {
    try {
        return endpoint === '' ? 'aws' : new URL(endpoint).host
    } catch {
        return endpoint
    }
}
