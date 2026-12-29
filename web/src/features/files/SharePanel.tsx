import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteSymbol from '@mui/icons-material/DeleteOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined'
import FolderRoundedIcon from '@mui/icons-material/FolderRounded'
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined'
import SortRoundedIcon from '@mui/icons-material/SortRounded'
import {
    Box,
    Button,
    Checkbox,
    CircularProgress,
    DialogActions,
    DialogContent,
    IconButton,
    MenuItem,
    Stack,
    TablePagination,
    TableSortLabel,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { deleteShare, listShares, type ShareResponse, shareEntryURL, updateShare } from '../../api'
import AppDialog from '../../app/AppDialog'
import { copyText } from '../../app/clipboard'
import { useToast } from '../../app/toast'
import { formatDateTime } from '../history/shared'
import {
    EmptySettings,
    ListTools,
    narrow,
    RowMenu,
    SettingIcon,
    SettingStatus,
    SettingsList,
    SettingsRow,
    SettingsTitle,
} from '../settings/SettingsList'

type SortField = 'name' | 'target' | 'type' | 'enabled' | 'expiresAt'
const nameOf = (s: ShareResponse) => s.name ?? s.local_path.split(/[\\/]/).pop() ?? s.local_path

export default function SharePanel() {
    const toast = useToast()
    const [shares, setShares] = useState<ShareResponse[] | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [deleting, setDeleting] = useState<ShareResponse[] | null>(null)
    const [removing, setRemoving] = useState(false)
    const [copied, setCopied] = useState<string | null>(null)
    const reload = useCallback(async () => setShares(await listShares()), [])
    useEffect(() => {
        const run = async () => {
            await reload()
        }
        run().catch(e => {
            setLoadError(e instanceof Error ? e.message : String(e))
            toast.error(e instanceof Error ? e.message : String(e))
        })
    }, [reload, toast])
    const saveEnabled = async (share: ShareResponse, enabled: boolean) => {
        try {
            const next = await updateShare(share.id, { enabled })
            setShares(old => old?.map(item => (item.id === next.id ? next : item)) ?? null)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    const remove = async () => {
        if (!deleting || removing) return
        setRemoving(true)
        try {
            const results = await Promise.allSettled(deleting.map(s => deleteShare(s.id)))
            const removed = new Set(
                deleting.filter((_, i) => results[i].status === 'fulfilled').map(s => s.id),
            )
            const failed = deleting.filter(s => !removed.has(s.id))
            setShares(old => old?.filter(s => !removed.has(s.id)) ?? null)
            setDeleting(failed.length ? failed : null)
            if (failed.length) toast.error(`${failed.length} 个共享删除失败，可重试。`)
            else toast.success(`已删除 ${removed.size} 个共享`)
        } finally {
            setRemoving(false)
        }
    }
    const copy = async (s: ShareResponse) => {
        try {
            await copyText(shareEntryURL(s))
            setCopied(s.id)
            toast.success('共享链接已复制')
            window.setTimeout(() => setCopied(null), 1500)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    return (
        <Stack spacing={2}>
            {shares === null && loadError === null ? (
                <CircularProgress size={24} />
            ) : shares !== null ? (
                <ShareTable
                    shares={shares}
                    copied={copied}
                    onEnabledChanged={saveEnabled}
                    onCopy={copy}
                    onDelete={setDeleting}
                />
            ) : (
                // 初始加载失败：详情已在 toast 中展示，区域保留简短失败文案。
                <Typography variant="body2" color="text.secondary">
                    共享列表加载失败。
                </Typography>
            )}
            <AppDialog
                title="删除已选共享？"
                icon={DeleteSymbol}
                compact
                tone="error"
                open={deleting !== null}
                onClose={removing ? undefined : () => setDeleting(null)}
                maxWidth="xs"
                fullWidth
            >
                <DialogContent>
                    <Typography>
                        确定删除 {deleting?.length ?? 0}{' '}
                        个共享？公开链接将立即失效，本地文件会保留。
                    </Typography>
                </DialogContent>
                <DialogActions>
                    <Button disabled={removing} onClick={() => setDeleting(null)}>
                        取消
                    </Button>
                    <Button
                        disabled={removing}
                        color="error"
                        variant="contained"
                        onClick={() => void remove()}
                    >
                        删除
                    </Button>
                </DialogActions>
            </AppDialog>
        </Stack>
    )
}

function ShareTable({
    shares,
    copied,
    onEnabledChanged,
    onCopy,
    onDelete,
}: {
    shares: ShareResponse[]
    copied: string | null
    onEnabledChanged: (share: ShareResponse, enabled: boolean) => Promise<void>
    onCopy: (s: ShareResponse) => Promise<void>
    onDelete: (s: ShareResponse[]) => void
}) {
    const [batch, setBatch] = useState(false)
    const [selected, setSelected] = useState<string[]>([]),
        [query, setQuery] = useState(''),
        [type, setType] = useState('all'),
        [status, setStatus] = useState('all'),
        [sort, setSort] = useState<{ field: SortField; direction: 'asc' | 'desc' }>({
            field: 'name',
            direction: 'asc',
        }),
        [page, setPage] = useState(0),
        [rows, setRows] = useState(15)
    const visible = useMemo(
        () =>
            shares
                .filter(s => {
                    const q = query.trim().toLowerCase()
                    return (
                        (!q ||
                            `${nameOf(s)} ${shareEntryURL(s)} ${s.local_path}`
                                .toLowerCase()
                                .includes(q)) &&
                        (type === 'all' || (type === 'directory' ? s.is_dir : !s.is_dir)) &&
                        (status === 'all' || (status === 'enabled' ? s.enabled : !s.enabled))
                    )
                })
                .sort((a, b) => {
                    const value = (s: ShareResponse) =>
                        sort.field === 'name'
                            ? nameOf(s)
                            : sort.field === 'target'
                              ? s.local_path
                              : sort.field === 'type'
                                ? String(s.is_dir)
                                : sort.field === 'enabled'
                                  ? String(s.enabled)
                                  : s.expires_at
                    return (
                        value(a).localeCompare(value(b), 'zh-CN', { numeric: true }) *
                        (sort.direction === 'asc' ? 1 : -1)
                    )
                }),
        [shares, query, type, status, sort],
    )
    const pageRows = visible.slice(page * rows, page * rows + rows),
        chosen = shares.filter(s => selected.includes(s.id)),
        all = pageRows.length > 0 && pageRows.every(s => selected.includes(s.id)),
        some = pageRows.some(s => selected.includes(s.id))
    // 数据缩减后把超出范围的页码钳回第一页：渲染期对齐，避免 effect
    // 级联渲染。
    const [prevClampKey, setPrevClampKey] = useState({ page, rows, count: visible.length })
    if (
        page !== prevClampKey.page ||
        rows !== prevClampKey.rows ||
        visible.length !== prevClampKey.count
    ) {
        setPrevClampKey({ page, rows, count: visible.length })
        if (page > Math.max(0, Math.ceil(visible.length / rows) - 1)) setPage(0)
    }
    const toggle = (field: SortField) => {
        setSort(p => ({
            field,
            direction: p.field === field && p.direction === 'asc' ? 'desc' : 'asc',
        }))
        setPage(0)
    }
    const head = (label: string, field: SortField) => (
        <TableSortLabel
            active={sort.field === field}
            direction={sort.field === field ? sort.direction : 'asc'}
            onClick={() => toggle(field)}
        >
            {label}
        </TableSortLabel>
    )

    const browse = (
        <Button
            component={Link}
            to="/files"
            startIcon={<FolderOpenOutlinedIcon />}
            variant="outlined"
            color="inherit"
            sx={{ borderColor: 'divider' }}
        >
            前往文件管理
        </Button>
    )
    const togglePage = (checked: boolean) =>
        setSelected(old =>
            checked
                ? [...new Set([...old, ...pageRows.map(s => s.id)])]
                : old.filter(id => !pageRows.some(s => s.id === id)),
        )
    const [pending, setPending] = useState(false)
    return (
        <Box>
            <SettingsTitle
                title="共享管理"
                description="管理已发布的文件和目录。新共享从文件管理中创建。"
                actions={
                    shares.length > 0 && (
                        <>
                            <Button
                                onClick={() => {
                                    setBatch(!batch)
                                    setSelected([])
                                }}
                            >
                                {batch ? '取消' : '批量选择'}
                            </Button>
                            {browse}
                        </>
                    )
                }
            />
            {shares.length === 0 ? (
                <EmptySettings
                    title="暂无共享"
                    description="在文件管理中选择文件或目录，然后点击共享。"
                    icon={<FolderOpenOutlinedIcon />}
                    action={browse}
                />
            ) : (
                <>
                    <ListTools
                        query={query}
                        onQuery={value => {
                            setQuery(value)
                            setPage(0)
                        }}
                        placeholder="搜索名称、链接或本地目标"
                        count={visible.length}
                    >
                        <TextField
                            select
                            size="small"
                            value={type}
                            slotProps={{ select: { inputProps: { 'aria-label': '共享类型' } } }}
                            onChange={e => {
                                setType(e.target.value)
                                setPage(0)
                            }}
                        >
                            <MenuItem value="all">全部类型</MenuItem>
                            <MenuItem value="file">文件</MenuItem>
                            <MenuItem value="directory">目录</MenuItem>
                        </TextField>
                        <TextField
                            select
                            size="small"
                            value={status}
                            slotProps={{ select: { inputProps: { 'aria-label': '共享状态' } } }}
                            onChange={e => {
                                setStatus(e.target.value)
                                setPage(0)
                            }}
                        >
                            <MenuItem value="all">全部状态</MenuItem>
                            <MenuItem value="enabled">已启用</MenuItem>
                            <MenuItem value="disabled">已停用</MenuItem>
                        </TextField>
                        <TextField
                            select
                            size="small"
                            value={sort.field + '-' + sort.direction}
                            sx={{
                                display: 'none',
                                [narrow]: { '&&': { display: 'flex', flex: '0 0 40px' } },
                                '& .MuiSelect-select': {
                                    '&&': {
                                        p: 0,
                                        display: 'grid',
                                        placeItems: 'center',
                                        height: 38,
                                    },
                                },
                            }}
                            slotProps={{
                                select: {
                                    IconComponent: () => null,
                                    renderValue: () => <SortRoundedIcon fontSize="small" />,
                                    inputProps: { 'aria-label': '共享排序' },
                                },
                            }}
                            onChange={event => {
                                const [field, direction] = event.target.value.split('-')
                                setSort({
                                    field: field as SortField,
                                    direction: direction === 'asc' ? 'asc' : 'desc',
                                })
                                setPage(0)
                            }}
                        >
                            {Object.entries({
                                name: '名称',
                                target: '本地目标',
                                type: '类型',
                                enabled: '状态',
                                expiresAt: '过期时间',
                            }).flatMap(([field, label]) =>
                                ['asc', 'desc'].map(direction => (
                                    <MenuItem
                                        key={field + direction}
                                        value={field + '-' + direction}
                                    >
                                        {label} · {direction === 'asc' ? '升序' : '降序'}
                                    </MenuItem>
                                )),
                            )}
                        </TextField>
                    </ListTools>
                    {batch && (
                        <Stack
                            direction="row"
                            sx={{ mb: 1.5, alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
                        >
                            <Checkbox
                                checked={all}
                                disabled={!pageRows.length}
                                indeterminate={some && !all}
                                onChange={e => togglePage(e.target.checked)}
                                slotProps={{ input: { 'aria-label': '选择本页' } }}
                            />
                            <Typography variant="body2">已选 {chosen.length} 项</Typography>
                            <Button
                                size="small"
                                disabled={!chosen.length}
                                color="error"
                                variant="outlined"
                                startIcon={<DeleteOutlineIcon />}
                                onClick={() => onDelete(chosen)}
                            >
                                批量删除
                            </Button>
                        </Stack>
                    )}
                    <SettingsList
                        columns="minmax(0,2.4fr) .65fr .85fr 1.2fr 80px"
                        labels={[
                            <Stack key="name" direction="row" sx={{ gap: 0.5 }}>
                                {head('名称', 'name')} / {head('本地目标', 'target')}
                            </Stack>,
                            head('类型', 'type'),
                            head('状态', 'enabled'),
                            head('过期时间', 'expiresAt'),
                            '操作',
                        ]}
                        note="停用共享会暂停公开访问，本地文件会保留。"
                        footer={
                            visible.length > 15 && (
                                <TablePagination
                                    component="div"
                                    count={visible.length}
                                    page={page}
                                    onPageChange={(_, p) => setPage(p)}
                                    rowsPerPage={rows}
                                    onRowsPerPageChange={e => {
                                        setRows(Number(e.target.value))
                                        setPage(0)
                                    }}
                                    rowsPerPageOptions={[15, 30, 50]}
                                    sx={{
                                        '& .MuiTablePagination-toolbar': {
                                            pl: 1,
                                            flexWrap: 'wrap',
                                        },
                                        '& .MuiTablePagination-actions': { ml: 0 },
                                    }}
                                />
                            )
                        }
                    >
                        {pageRows.map(s => {
                            const name = nameOf(s)
                            const expiry = s.expires_at ? formatDateTime(s.expires_at) : '永久有效'
                            return (
                                <SettingsRow
                                    key={s.id}
                                    mono={false}
                                    title={
                                        <Box
                                            component="a"
                                            href={shareEntryURL(s)}
                                            target="_blank"
                                            rel="noreferrer"
                                            sx={{
                                                color: 'inherit',
                                                textDecoration: 'none',
                                                '&:hover': { textDecoration: 'underline' },
                                            }}
                                        >
                                            {name}
                                        </Box>
                                    }
                                    detail={s.local_path}
                                    icon={
                                        batch ? (
                                            <Checkbox
                                                size="small"
                                                checked={selected.includes(s.id)}
                                                slotProps={{
                                                    input: { 'aria-label': '选择 ' + name },
                                                }}
                                                onChange={e =>
                                                    setSelected(
                                                        e.target.checked
                                                            ? [...selected, s.id]
                                                            : selected.filter(id => id !== s.id),
                                                    )
                                                }
                                            />
                                        ) : (
                                            <SettingIcon tone={s.is_dir ? 'primary' : 'success'}>
                                                {s.is_dir ? (
                                                    <FolderRoundedIcon />
                                                ) : (
                                                    <InsertDriveFileOutlinedIcon />
                                                )}
                                            </SettingIcon>
                                        )
                                    }
                                    actions={
                                        <>
                                            <Tooltip
                                                title={copied === s.id ? '已复制' : '复制链接'}
                                            >
                                                <IconButton
                                                    aria-label={`复制 ${name} 的链接`}
                                                    onClick={() => void onCopy(s)}
                                                >
                                                    <ContentCopyIcon />
                                                </IconButton>
                                            </Tooltip>
                                            <RowMenu
                                                name={name}
                                                details={
                                                    <>
                                                        <div>本地目标　{s.local_path}</div>
                                                        <div>共享链接　{shareEntryURL(s)}</div>
                                                        <div>过期时间　{expiry}</div>
                                                    </>
                                                }
                                                items={[
                                                    {
                                                        label: s.enabled ? '停用共享' : '启用共享',
                                                        disabled: pending,
                                                        action: () => {
                                                            setPending(true)
                                                            void onEnabledChanged(
                                                                s,
                                                                !s.enabled,
                                                            ).finally(() => setPending(false))
                                                        },
                                                    },
                                                    {
                                                        label: '删除共享',
                                                        danger: true,
                                                        action: () => onDelete([s]),
                                                    },
                                                ]}
                                            />
                                        </>
                                    }
                                >
                                    <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
                                        {s.is_dir ? '目录' : '文件'}
                                    </Box>
                                    <SettingStatus
                                        label={s.enabled ? '已启用' : '已停用'}
                                        color={s.enabled ? 'success.main' : 'text.secondary'}
                                    />
                                    <span>{expiry}</span>
                                </SettingsRow>
                            )
                        })}
                    </SettingsList>
                </>
            )}
        </Box>
    )
}
