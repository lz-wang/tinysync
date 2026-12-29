import ArrowUpwardOutlinedIcon from '@mui/icons-material/ArrowUpwardOutlined'
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined'
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined'
import FolderIcon from '@mui/icons-material/FolderOutlined'
import FileIcon from '@mui/icons-material/InsertDriveFileOutlined'
import MoreHoriz from '@mui/icons-material/MoreHoriz'
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined'
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import {
    Box,
    Breadcrumbs,
    Button,
    Chip,
    CircularProgress,
    DialogContent,
    IconButton,
    Link,
    MenuItem,
    Paper,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TableSortLabel,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
} from '@mui/material'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { FileEntry } from '../../api'
import AppDialog from '../../app/AppDialog'
import { copyText } from '../../app/clipboard'
import { useToast } from '../../app/toast'
import { NameCell } from '../../app/Workspace'
import { formatShortDateTime, formatBytes, formatDateTime } from '../history/shared'
import EntryIcon from './EntryIcon'

export interface FileManagerResource {
    id: string
    label: string
}

type FileSortField = 'name' | 'kind' | 'size' | 'modifiedAt' | 'managed'

// ReadOnlyFileManager 复用 Cloud Center 文件管理器的「位置栏 + 工具栏 +
// 表格」工作流。TinySync 的浏览端点是只读的，所以只公开目录导航、刷新、
// 下载和本地受管理文件的发布入口，不呈现不可执行的写入动作。
export default function ReadOnlyFileManager({
    resourceLabel,
    resources,
    resourceId,
    path,
    onResourceChange,
    onPathChange,
    load,
    downloadURL,
    renderActions,
    renderBadge,
    toolbarActions,
    showHidden = false,
    onShowHiddenChange,
    showManaged,
}: {
    resourceLabel: string
    resources: FileManagerResource[]
    resourceId: string
    path: string
    onResourceChange: (id: string) => void
    onPathChange: (path: string) => void
    load: (path: string, cursor?: string) => Promise<{ entries: FileEntry[]; nextCursor: string }>
    downloadURL: (path: string) => string
    renderBadge?: (entry: FileEntry) => React.ReactNode
    renderActions?: (entry: FileEntry, inMenu: boolean) => React.ReactNode
    toolbarActions?: React.ReactNode
    showHidden?: boolean
    onShowHiddenChange?: (showHidden: boolean) => void
    showManaged?: boolean
}) {
    const toast = useToast()
    const compact = useMediaQuery('(max-width: 1120px)')
    const [more, setMore] = useState<string | null>(null)
    const [entries, setEntries] = useState<FileEntry[]>([])
    const [nextCursor, setNextCursor] = useState('')
    const [loading, setLoading] = useState(false)
    // loadFailed 区分「目录为空」与「加载失败」：失败时表格区域不显示
    // 目录为空 文案，错误详情只经 toast 提示。
    const [loadFailed, setLoadFailed] = useState(false)
    const [sort, setSort] = useState<{ field: FileSortField; direction: 'asc' | 'desc' }>({
        field: 'name',
        direction: 'asc',
    })

    const generation = useRef(0)
    const invalidate = useCallback(() => {
        generation.current++
    }, [])
    const fetchPage = useCallback(
        async (cursor?: string) => {
            if (resourceId === '') return
            const request = ++generation.current
            setLoading(true)
            setLoadFailed(false)
            try {
                const page = await load(path, cursor)
                if (request !== generation.current) return
                setEntries(previous =>
                    cursor === undefined ? page.entries : [...previous, ...page.entries],
                )
                setNextCursor(page.nextCursor)
            } catch (loadError) {
                if (request !== generation.current) return
                // 目录加载失败不清空已展示的表格；错误详情经 toast 提示。
                setLoadFailed(true)
                toast.error(
                    `加载目录失败：${
                        loadError instanceof Error ? loadError.message : String(loadError)
                    }`,
                )
            } finally {
                if (request === generation.current) setLoading(false)
            }
        },
        [load, path, resourceId, toast],
    )

    // 只用资源和目录标识查询，避免将加载函数误作 React 状态更新器执行。
    const queryKey = JSON.stringify([resourceId, path, showHidden])
    const [previousKey, setPreviousKey] = useState(queryKey)
    if (queryKey !== previousKey) {
        setPreviousKey(queryKey)
        setEntries([])
        setNextCursor('')
        setMore(null)
    }
    useEffect(() => {
        const run = async () => {
            await fetchPage()
        }
        void run()
        return () => invalidate()
    }, [fetchPage, invalidate])

    const openDirectory = (nextPath: string) => onPathChange(nextPath)
    const selectedEntry = entries.find(entry => entry.path === more)
    const pathParts = useMemo(() => path.split('/').filter(Boolean), [path])
    const parentPath = pathParts.length === 0 ? '/' : `/${pathParts.slice(0, -1).join('/')}`
    const sortedEntries = useMemo(
        () =>
            [...entries].sort((a, b) => {
                const value = (entry: FileEntry): string | number => {
                    switch (sort.field) {
                        case 'kind':
                            return entry.kind
                        case 'size':
                            return entry.size
                        case 'modifiedAt':
                            return entry.modified_at ?? ''
                        case 'managed':
                            return entry.managed === true ? 1 : 0
                        default:
                            return entry.name
                    }
                }
                const aValue = value(a)
                const bValue = value(b)
                const compared =
                    typeof aValue === 'number' && typeof bValue === 'number'
                        ? aValue - bValue
                        : String(aValue).localeCompare(String(bValue), 'zh-CN', { numeric: true })
                return compared * (sort.direction === 'asc' ? 1 : -1)
            }),
        [entries, sort],
    )
    const toggleSort = (field: FileSortField) =>
        setSort(previous => ({
            field,
            direction: previous.field === field && previous.direction === 'asc' ? 'desc' : 'asc',
        }))
    const sortableHeader = (label: string, field: FileSortField) => (
        <TableSortLabel
            active={sort.field === field}
            direction={sort.field === field ? sort.direction : 'asc'}
            onClick={() => toggleSort(field)}
        >
            {label}
        </TableSortLabel>
    )

    if (resources.length === 0) {
        return <Typography color="text.secondary">尚无可浏览的{resourceLabel}。</Typography>
    }

    return (
        <Stack spacing={2}>
            <Stack
                component="nav"
                aria-label="文件位置"
                direction="row"
                sx={{
                    gap: 1,
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    '& .MuiBreadcrumbs-root': { fontSize: 14 },
                    '& .MuiTextField-root': { maxWidth: '100%' },
                }}
            >
                <TextField
                    select
                    size="small"
                    label={resourceLabel}
                    value={resourceId}
                    onChange={event => onResourceChange(event.target.value)}
                    sx={{ minWidth: { xs: '100%', md: 190 } }}
                >
                    {resources.map(resource => (
                        <MenuItem key={resource.id} value={resource.id}>
                            {resource.label}
                        </MenuItem>
                    ))}
                </TextField>
                {pathParts.length > 0 && (
                    <Button
                        size="small"
                        startIcon={<ArrowUpwardOutlinedIcon />}
                        disabled={pathParts.length === 0}
                        onClick={() => openDirectory(parentPath)}
                    >
                        上一级
                    </Button>
                )}
                <Breadcrumbs
                    aria-label="当前位置"
                    separator="›"
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        '& li': { maxWidth: '100%', overflowWrap: 'anywhere' },
                        '& button': { textAlign: 'left' },
                    }}
                >
                    <Link component="button" underline="hover" onClick={() => openDirectory('/')}>
                        根目录
                    </Link>
                    {pathParts.map((part, index) => {
                        const crumbPath = `/${pathParts.slice(0, index + 1).join('/')}`
                        const isCurrent = index === pathParts.length - 1
                        return isCurrent ? (
                            <Typography key={crumbPath} color="text.primary" noWrap>
                                {part}
                            </Typography>
                        ) : (
                            <Link
                                component="button"
                                underline="hover"
                                key={crumbPath}
                                onClick={() => openDirectory(crumbPath)}
                            >
                                {part}
                            </Link>
                        )
                    })}
                </Breadcrumbs>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                    <Tooltip title="复制当前相对路径">
                        <IconButton
                            size="small"
                            aria-label="复制当前相对路径"
                            onClick={() =>
                                void copyText(path)
                                    .then(() => toast.success('已复制当前相对路径'))
                                    .catch(() => toast.error('复制路径失败'))
                            }
                        >
                            <ContentCopyOutlined fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    {onShowHiddenChange !== undefined && (
                        <Tooltip
                            title={showHidden ? '隐藏隐藏文件和文件夹' : '显示隐藏文件和文件夹'}
                        >
                            <IconButton
                                aria-label={
                                    showHidden ? '隐藏隐藏文件和文件夹' : '显示隐藏文件和文件夹'
                                }
                                aria-pressed={showHidden}
                                onClick={() => onShowHiddenChange(!showHidden)}
                                size="small"
                            >
                                {showHidden ? (
                                    <VisibilityOutlinedIcon fontSize="small" />
                                ) : (
                                    <VisibilityOffOutlinedIcon fontSize="small" />
                                )}
                            </IconButton>
                        </Tooltip>
                    )}
                    <Tooltip title="刷新当前目录">
                        <IconButton
                            aria-label="刷新当前目录"
                            size="small"
                            onClick={() => void fetchPage()}
                        >
                            <RefreshOutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    {toolbarActions}
                </Stack>
            </Stack>
            <TableContainer
                component={Paper}
                variant="outlined"
                sx={{
                    maxHeight: 'max(300px, calc(100dvh - 255px))',
                    minHeight: 80,
                    overflowY: 'auto',
                }}
            >
                <Table
                    size="small"
                    aria-label="文件列表"
                    sx={
                        compact
                            ? {
                                  tableLayout: 'fixed',
                                  '& tr>*:not(:first-child):not(:last-child)': { display: 'none' },
                                  '& th:last-child': { width: 76 },
                                  '& td': { px: 1 },
                                  '& button': { maxWidth: '100%' },
                              }
                            : { '& td': { py: 1.5 }, tableLayout: 'fixed' }
                    }
                >
                    <TableHead>
                        <TableRow>
                            <TableCell>{sortableHeader('名称', 'name')}</TableCell>
                            <TableCell sx={{ width: 100 }}>
                                {sortableHeader('类型', 'kind')}
                            </TableCell>
                            <TableCell sx={{ width: 95 }}>
                                {sortableHeader('大小', 'size')}
                            </TableCell>
                            <TableCell sx={{ width: 155 }}>
                                {sortableHeader('修改时间', 'modifiedAt')}
                            </TableCell>
                            {showManaged && (
                                <TableCell sx={{ width: 110 }}>
                                    {sortableHeader('状态', 'managed')}
                                </TableCell>
                            )}
                            <TableCell align="center" sx={{ width: 108 }}>
                                操作
                            </TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {sortedEntries.map(entry => {
                            const directory = entry.kind === 'directory'
                            const file = entry.kind === 'file'
                            return (
                                <TableRow hover key={entry.path}>
                                    <TableCell>
                                        <NameCell
                                            icon={
                                                <EntryIcon
                                                    directory={directory}
                                                    name={entry.name}
                                                />
                                            }
                                        >
                                            {directory ? (
                                                <Link
                                                    component="button"
                                                    underline="hover"
                                                    color="inherit"
                                                    onClick={() => openDirectory(entry.path)}
                                                    sx={{
                                                        textAlign: 'left',
                                                        overflowWrap: 'anywhere',
                                                        maxWidth: '100%',
                                                        fontWeight: 600,
                                                        fontSize: 14,
                                                    }}
                                                >
                                                    {entry.name}
                                                </Link>
                                            ) : (
                                                <Typography variant="body2" title={entry.path}>
                                                    {entry.name}
                                                </Typography>
                                            )}
                                            {renderBadge?.(entry)}
                                            {compact && (
                                                <Typography
                                                    variant="caption"
                                                    sx={{ display: 'block' }}
                                                    color="text.secondary"
                                                >
                                                    {file
                                                        ? formatBytes(entry.size)
                                                        : directory
                                                          ? '文件夹'
                                                          : entry.kind}{' '}
                                                    {entry.modified_at
                                                        ? ' · ' +
                                                          formatShortDateTime(entry.modified_at)
                                                        : ''}
                                                    {showManaged &&
                                                        (entry.managed ? ' · 受管理' : ' · 未管理')}
                                                </Typography>
                                            )}
                                        </NameCell>
                                    </TableCell>
                                    <TableCell>
                                        {directory
                                            ? '文件夹'
                                            : file
                                              ? '文件'
                                              : entry.kind === 'symlink'
                                                ? '符号链接'
                                                : '其他'}
                                    </TableCell>
                                    <TableCell>{file ? formatBytes(entry.size) : '-'}</TableCell>
                                    <TableCell>
                                        {file
                                            ? formatDateTime(entry.modified_at ?? undefined, '-')
                                            : '-'}
                                    </TableCell>
                                    {showManaged && (
                                        <TableCell>
                                            {entry.managed === true ? (
                                                <Chip
                                                    color="success"
                                                    label="受管理"
                                                    size="small"
                                                    variant="outlined"
                                                />
                                            ) : (
                                                <Chip
                                                    label="未管理"
                                                    size="small"
                                                    variant="outlined"
                                                />
                                            )}
                                        </TableCell>
                                    )}
                                    <TableCell align="center">
                                        {compact ? (
                                            (file || renderActions) && (
                                                <IconButton
                                                    aria-label={`更多操作 ${entry.name}`}
                                                    onClick={() => setMore(entry.path)}
                                                >
                                                    <MoreHoriz />
                                                </IconButton>
                                            )
                                        ) : (
                                            <Box className="file-actions">
                                                {file && (
                                                    <IconButton
                                                        aria-label={`下载 ${entry.name}`}
                                                        href={downloadURL(entry.path)}
                                                        size="small"
                                                    >
                                                        <DownloadOutlinedIcon fontSize="small" />
                                                    </IconButton>
                                                )}
                                                {renderActions?.(entry, false)}
                                            </Box>
                                        )}
                                    </TableCell>
                                </TableRow>
                            )
                        })}
                        {entries.length === 0 && !loading && !loadFailed && (
                            <TableRow>
                                <TableCell
                                    align="center"
                                    colSpan={showManaged ? 6 : 5}
                                    sx={{ py: 5 }}
                                >
                                    <Typography color="text.secondary">目录为空</Typography>
                                </TableCell>
                            </TableRow>
                        )}
                    </TableBody>
                </Table>
            </TableContainer>
            {(loading || nextCursor !== '') && (
                <Box sx={{ display: 'flex', flexShrink: 0, justifyContent: 'center', p: 1.5 }}>
                    {loading ? (
                        <CircularProgress size={22} />
                    ) : (
                        <Button size="small" onClick={() => void fetchPage(nextCursor)}>
                            加载更多
                        </Button>
                    )}
                </Box>
            )}
            <AppDialog
                title={selectedEntry?.name ?? ''}
                icon={selectedEntry?.kind === 'directory' ? FolderIcon : FileIcon}
                maxWidth="xs"
                open={compact && !!selectedEntry}
                onClose={() => setMore(null)}
            >
                {selectedEntry && (
                    <DialogContent
                        sx={{
                            '& .MuiButton-root': {
                                width: '100%',
                                justifyContent: 'flex-start',
                                minHeight: 46,
                            },
                        }}
                    >
                        {selectedEntry.kind === 'file' && (
                            <Button
                                href={downloadURL(selectedEntry.path)}
                                startIcon={<DownloadOutlinedIcon />}
                                onClick={() => setMore(null)}
                            >
                                下载
                            </Button>
                        )}
                        <Box component="span" onClick={() => setMore(null)}>
                            {renderActions?.(selectedEntry, true)}
                        </Box>
                        <Button
                            startIcon={<ContentCopyOutlined />}
                            onClick={() => {
                                setMore(null)
                                void copyText(selectedEntry.path)
                                    .then(() => toast.success('已复制相对路径'))
                                    .catch(() => toast.error('复制路径失败'))
                            }}
                        >
                            复制相对路径
                        </Button>
                    </DialogContent>
                )}
            </AppDialog>
        </Stack>
    )
}
