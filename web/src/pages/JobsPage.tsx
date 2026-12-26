import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import BoltIcon from '@mui/icons-material/Bolt'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import FolderOutlined from '@mui/icons-material/FolderOutlined'
import Inventory2Outlined from '@mui/icons-material/Inventory2Outlined'
import MoreHoriz from '@mui/icons-material/MoreHoriz'
import PlayArrowOutlined from '@mui/icons-material/PlayArrowOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import {
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    Drawer,
    IconButton,
    InputAdornment,
    LinearProgress,
    Menu,
    MenuItem,
    MenuList,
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
    useMediaQuery,
} from '@mui/material'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'

import {
    cancelRun,
    deleteJob,
    fetchJobStatus,
    getRun,
    isFileJobConfig,
    type JobResponse,
    listJobs,
    listSources,
    type RunProgressResponse,
    type RunStatusResponse,
    runJob,
    type SourceResponse,
} from '../api'
import { useToast } from '../app/toast'
import { usePageTitle } from '../app/usePageTitle'
import { localFilesPath } from '../features/files/routes'
import { formatDateTime, RunRecordChip } from '../features/history/shared'
import DeleteJobDialog from '../features/jobs/DeleteJobDialog'
import JobDialog from '../features/jobs/JobDialog'

const pollIntervalMs = 1500
type SortField = 'name' | 'source' | 'enabled' | 'lastRun' | 'nextRun'

// JobsPage 将任务配置、最近一次运行和常用操作收敛到一个可筛选的基础表格。
export default function JobsPage() {
    usePageTitle('同步任务')
    const toast = useToast()
    const [jobs, setJobs] = useState<JobResponse[] | null>(null)
    const [sources, setSources] = useState<SourceResponse[]>([])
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
    const [editing, setEditing] = useState<JobResponse | null>(null)
    const [deleting, setDeleting] = useState<JobResponse | null>(null)
    const [batchDeleting, setBatchDeleting] = useState<JobResponse[] | null>(null)
    const [runStates, setRunStates] = useState<Record<string, RunStatusResponse>>({})
    // runProgress 是运行中任务的实时进度快照（经 GET /runs/:id 轮询），
    // 供任务行内总进度摘要；任务落终态后移除。
    const [runProgress, setRunProgress] = useState<Record<string, RunProgressResponse>>({})
    const runStatesRef = useRef(runStates)
    useEffect(() => {
        runStatesRef.current = runStates
    }, [runStates])
    // jobsRef 供轮询定时器读取当前任务全集：轮询必须覆盖所有任务，
    // 自动调度在页面打开后才启动的 run 才能被发现。
    const jobsRef = useRef(jobs)
    useEffect(() => {
        jobsRef.current = jobs
    }, [jobs])
    const reload = useCallback(async () => {
        const results = await Promise.allSettled([listJobs(), listSources()])
        const nextJobs = results[0].status === 'fulfilled' ? results[0].value : null
        setSources(results[1].status === 'fulfilled' ? results[1].value : [])
        if (nextJobs !== null) {
            const statuses = await Promise.allSettled(nextJobs.map(job => fetchJobStatus(job.id)))
            setRunStates(
                Object.fromEntries(
                    nextJobs.flatMap((job, index) =>
                        statuses[index].status === 'fulfilled'
                            ? [[job.id, statuses[index].value]]
                            : [],
                    ),
                ),
            )
        }
        setJobs(nextJobs)
    }, [])
    useEffect(() => {
        const run = async () => {
            await reload()
        }
        run().catch(e => {
            setLoadError(e instanceof Error ? e.message : String(e))
            toast.error(e instanceof Error ? e.message : String(e))
        })
    }, [reload, toast])
    useEffect(() => {
        const timer = window.setInterval(() => {
            // 轮询覆盖全部任务而非仅已知 running 的任务：自动调度在页面
            // 打开后启动的 run，只有轮询全部任务才能被发现（进入运行中
            // 状态、显示进度与停止按钮）。
            for (const id of (jobsRef.current ?? []).map(job => job.id)) {
                void fetchJobStatus(id)
                    .then(status => {
                        setRunStates(prev => ({ ...prev, [id]: status }))
                        if (status.state === 'running' && status.run_id !== undefined) {
                            // 运行中的任务顺带轮询运行详情：总进度摘要是运行详情
                            // progress 字段的投影；详情页仍是进度的唯一完整视图。
                            void getRun(status.run_id)
                                .then(record =>
                                    setRunProgress(prev => {
                                        if (
                                            record.status === 'running' &&
                                            record.progress !== undefined
                                        ) {
                                            return { ...prev, [id]: record.progress }
                                        }
                                        if (!(id in prev)) {
                                            return prev
                                        }
                                        const next = { ...prev }
                                        delete next[id]
                                        return next
                                    }),
                                )
                                .catch(() => undefined)
                        } else {
                            // 落终态即清理残留进度；对未运行任务是无操作。
                            setRunProgress(prev => {
                                if (!(id in prev)) {
                                    return prev
                                }
                                const next = { ...prev }
                                delete next[id]
                                return next
                            })
                        }
                    })
                    .catch(() => undefined)
            }
        }, pollIntervalMs)
        return () => window.clearInterval(timer)
    }, [])
    const handleRun = async (job: JobResponse) => {
        try {
            const started = await runJob(job.id)
            // 保留启动响应的 run_id：停止按钮立即可用（不必等下一轮
            // status 轮询补全），下一轮轮询也能直接取运行详情进度。
            setRunStates(prev => ({
                ...prev,
                [job.id]: { run_id: started.run_id, state: started.state, result: emptyStats() },
            }))
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    const handleStop = async (job: JobResponse) => {
        const runId = runStatesRef.current[job.id]?.run_id
        if (runId === undefined) {
            return
        }
        try {
            await cancelRun(runId)
            toast.info(`已发送停止请求：${job.name}`)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    const handleBatchDelete = async () => {
        if (batchDeleting === null) return
        try {
            const results = await Promise.allSettled(batchDeleting.map(job => deleteJob(job.id)))
            const failed = results.filter(result => result.status === 'rejected').length
            if (failed > 0) throw new Error(`${failed} 个任务删除失败`)
            setJobs(
                prev =>
                    prev?.filter(job => !batchDeleting.some(item => item.id === job.id)) ?? null,
            )
            setBatchDeleting(null)
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        }
    }
    return (
        <Stack spacing={2}>
            {jobs === null && loadError === null ? (
                <CircularProgress size={24} />
            ) : jobs !== null ? (
                <JobTable
                    jobs={jobs}
                    sources={sources}
                    runStates={runStates}
                    runProgress={runProgress}
                    onAdd={() => {
                        setEditing(null)
                        setDialogOpen(true)
                    }}
                    onRun={job => void handleRun(job)}
                    onStop={job => void handleStop(job)}
                    onEdit={job => {
                        setEditing(job)
                        setDialogOpen(true)
                    }}
                    onDelete={setDeleting}
                    onBatchDelete={setBatchDeleting}
                />
            ) : (
                // 初始加载失败：详情已在 toast 中展示，区域保留简短失败文案。
                <Typography variant="body2" color="text.secondary">
                    同步任务加载失败。
                </Typography>
            )}
            <JobDialog
                open={dialogOpen}
                job={editing}
                sources={sources}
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
            <DeleteJobDialog
                job={deleting}
                onClose={() => setDeleting(null)}
                onDeleted={id => {
                    setDeleting(null)
                    setJobs(prev => prev?.filter(job => job.id !== id) ?? null)
                }}
            />
            <Dialog
                open={batchDeleting !== null}
                onClose={() => setBatchDeleting(null)}
                maxWidth="xs"
                fullWidth
            >
                <DialogTitle>删除已选同步任务？</DialogTitle>
                <DialogContent>
                    <Typography>
                        确认删除 {batchDeleting?.length ?? 0} 个任务？已下载到本地的文件会保留。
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
            </Dialog>
        </Stack>
    )
}

function JobTable({
    jobs,
    sources,
    runStates,
    runProgress,
    onAdd,
    onRun,
    onStop,
    onEdit,
    onDelete,
    onBatchDelete,
}: {
    jobs: JobResponse[]
    sources: SourceResponse[]
    runStates: Record<string, RunStatusResponse>
    runProgress: Record<string, RunProgressResponse>
    onAdd: () => void
    onRun: (job: JobResponse) => void
    onStop: (job: JobResponse) => void
    onEdit: (job: JobResponse) => void
    onDelete: (job: JobResponse) => void
    onBatchDelete: (jobs: JobResponse[]) => void
}) {
    const compact = useMediaQuery('(max-width: 1150px)')
    const [filters, setFilters] = useState(false)
    const [actions, setActions] = useState<{ anchor: HTMLElement; id: string } | null>(null)
    const active = jobs.find(j => j.id === actions?.id)
    const locked = active && runStates[active.id]?.state === 'running'
    const options = active && (
        <>
            <MenuItem
                disabled={locked}
                onClick={() => {
                    setActions(null)
                    onEdit(active)
                }}
            >
                <EditOutlinedIcon sx={{ mr: 1 }} />
                编辑
            </MenuItem>
            <MenuItem
                disabled={locked}
                sx={{ color: 'error.main' }}
                onClick={() => {
                    setActions(null)
                    onDelete(active)
                }}
            >
                <DeleteOutlineIcon sx={{ mr: 1 }} />
                删除
            </MenuItem>
        </>
    )
    const [selected, setSelected] = useState<string[]>([])
    const [query, setQuery] = useState('')
    const [sourceFilter, setSourceFilter] = useState('all')
    const [statusFilter, setStatusFilter] = useState('all')
    const [sort, setSort] = useState<{ field: SortField; direction: 'asc' | 'desc' }>({
        field: 'name',
        direction: 'asc',
    })
    const [page, setPage] = useState(0)
    const [rowsPerPage, setRowsPerPage] = useState(15)
    const sourceName = useCallback(
        (sourceId: string) => sources.find(source => source.id === sourceId)?.name ?? sourceId,
        [sources],
    )
    // targetSummary 把任务的「数据来源 / 目标」压缩为一行文本：file 为
    // 同步源名，oci 为目标 Registry 列表。
    const targetSummary = useCallback(
        (job: JobResponse): string =>
            isFileJobConfig(job.config)
                ? sourceName(job.config.source_id)
                : job.config.dst_servers.join('、'),
        [sourceName],
    )
    const visible = useMemo(
        () =>
            jobs
                .filter(job => {
                    const state = runStates[job.id]?.state ?? 'idle'
                    const needle = query.trim().toLowerCase()
                    const modeText = isFileJobConfig(job.config) ? job.config.mode : ''
                    return (
                        (needle === '' ||
                            `${job.name} ${job.kind} ${targetSummary(job)} ${modeText}`
                                .toLowerCase()
                                .includes(needle)) &&
                        (sourceFilter === 'all' ||
                            (isFileJobConfig(job.config) &&
                                job.config.source_id === sourceFilter)) &&
                        (statusFilter === 'all' || state === statusFilter)
                    )
                })
                .sort((a, b) => {
                    const value = (job: JobResponse) => {
                        const state = runStates[job.id]
                        switch (sort.field) {
                            case 'source':
                                return targetSummary(job)
                            case 'lastRun':
                                return state?.finished_at ?? state?.started_at ?? ''
                            case 'nextRun':
                                return state?.next_run_at ?? ''
                            default:
                                return String(job[sort.field])
                        }
                    }
                    return (
                        value(a).localeCompare(value(b), 'zh-CN', { numeric: true }) *
                        (sort.direction === 'asc' ? 1 : -1)
                    )
                }),
        [jobs, query, runStates, sort, sourceFilter, statusFilter, targetSummary],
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
    const chosen = jobs.filter(job => selected.includes(job.id))
    const allVisible = paginated.length > 0 && paginated.every(job => selected.includes(job.id))
    const someVisible = paginated.some(job => selected.includes(job.id))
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
    return (
        <Stack spacing={2} sx={{ flex: 1, minHeight: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
                <TextField
                    sx={{ flex: compact ? 1 : undefined, minWidth: 0 }}
                    size="small"
                    placeholder="搜索任务或同步源"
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
                {compact && (
                    <Button
                        aria-expanded={filters}
                        variant="outlined"
                        onClick={() => setFilters(!filters)}
                    >
                        筛选{sourceFilter !== 'all' || statusFilter !== 'all' ? ' •' : ''}
                    </Button>
                )}
                {(!compact || filters) && (
                    <>
                        <TextField
                            select
                            size="small"
                            label="同步源"
                            value={sourceFilter}
                            onChange={event => {
                                setSourceFilter(event.target.value)
                                setPage(0)
                            }}
                            sx={{ minWidth: 130 }}
                        >
                            <MenuItem value="all">全部同步源</MenuItem>
                            {sources.map(source => (
                                <MenuItem key={source.id} value={source.id}>
                                    {source.name}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            select
                            size="small"
                            label="结果"
                            value={statusFilter}
                            onChange={event => {
                                setStatusFilter(event.target.value)
                                setPage(0)
                            }}
                            sx={{ minWidth: 110 }}
                        >
                            <MenuItem value="all">全部结果</MenuItem>
                            <MenuItem value="idle">未运行</MenuItem>
                            <MenuItem value="running">运行中</MenuItem>
                            <MenuItem value="succeeded">成功</MenuItem>
                            <MenuItem value="failed">失败</MenuItem>
                            <MenuItem value="skipped">已跳过</MenuItem>
                            <MenuItem value="canceled">已取消</MenuItem>
                        </TextField>
                        {compact && (
                            <TextField
                                select
                                size="small"
                                label="排序"
                                value={sort.field}
                                onChange={e => toggleSort(e.target.value as SortField)}
                            >
                                {Object.entries({
                                    name: '名称',
                                    source: '来源',
                                    enabled: '状态',
                                    lastRun: '最近运行',
                                    nextRun: '下次运行',
                                }).map(([key, label]) => (
                                    <MenuItem key={key} value={key}>
                                        {label}
                                    </MenuItem>
                                ))}
                            </TextField>
                        )}
                        {compact && (
                            <Button onClick={() => toggleSort(sort.field)}>
                                {sort.direction === 'asc' ? '升序 ↑' : '降序 ↓'}
                            </Button>
                        )}
                    </>
                )}
                {!compact && <Box sx={{ flexGrow: 1 }} />}
                {!compact && (
                    <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={onAdd}>
                        添加任务
                    </Button>
                )}
            </Box>
            <Box
                sx={{
                    display: chosen.length ? 'flex' : 'none',
                    alignItems: 'center',
                    gap: 1,
                    flexWrap: 'wrap',
                }}
            >
                {chosen.length > 0 && (
                    <>
                        <Typography variant="body2">已选 {chosen.length} 项</Typography>
                        <Button
                            size="small"
                            variant="outlined"
                            startIcon={<BoltIcon />}
                            disabled={chosen.some(
                                job => !job.enabled || runStates[job.id]?.state === 'running',
                            )}
                            onClick={() => chosen.forEach(onRun)}
                        >
                            批量运行
                        </Button>
                        <Button
                            size="small"
                            color="error"
                            variant="outlined"
                            startIcon={<DeleteOutlineIcon />}
                            disabled={chosen.some(job => runStates[job.id]?.state === 'running')}
                            onClick={() => onBatchDelete(chosen)}
                        >
                            批量删除
                        </Button>
                    </>
                )}
            </Box>
            <Paper
                variant="outlined"
                sx={{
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
                    <Table
                        size="small"
                        sx={
                            compact
                                ? {
                                      display: 'block',
                                      '& th:first-child,& td:first-child': {
                                          width: 40,
                                          p: 0,
                                          textAlign: 'center',
                                      },
                                      '& thead, & tbody': { display: 'block' },
                                      '& thead tr': {
                                          display: 'flex',
                                          alignItems: 'center',
                                          bgcolor: 'action.hover',
                                      },
                                      '& th': { border: 0 },
                                      '& th:nth-of-type(n+3)': { display: 'none' },
                                      '& tbody tr': {
                                          display: 'grid',
                                          gridTemplateColumns: '40px minmax(0,1fr) auto',
                                          alignItems: 'center',
                                          py: 1,
                                          borderBottom: 1,
                                          borderColor: 'divider',
                                      },
                                      '& td': { border: 0, p: 0.5, minWidth: 0 },
                                      '& td:nth-of-type(5), & td:nth-of-type(6)': {
                                          gridColumn: '2 / -1',
                                      },
                                      '& td:nth-of-type(3)': { gridColumn: 2 },
                                      '& td:nth-of-type(4)': {
                                          gridColumn: 3,
                                          gridRow: 2,
                                          textAlign: 'right',
                                          pr: 2,
                                      },
                                      '& td:nth-of-type(7)': { gridColumn: 3, gridRow: 1 },
                                      '& td[colspan]': { gridColumn: '1/-1' },
                                  }
                                : {
                                      '& td': { py: 1.25, px: 1.5 },
                                      '& td:first-of-type,& th:first-of-type': {
                                          width: 48,
                                          px: 0.5,
                                          textAlign: 'center',
                                      },
                                      tableLayout: 'fixed',
                                      '& th:nth-of-type(4)': { width: 92 },
                                      '& th:last-child': { width: 142 },
                                  }
                        }
                    >
                        <TableHead>
                            <TableRow>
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
                                                              ...paginated.map(job => job.id),
                                                          ]),
                                                      ]
                                                    : selected.filter(
                                                          id =>
                                                              !paginated.some(job => job.id === id),
                                                      ),
                                            )
                                        }
                                    />
                                </TableCell>
                                <TableCell>{header('名称', 'name')}</TableCell>

                                <TableCell>{header('同步源 → 目标', 'source')}</TableCell>

                                <TableCell>{header('状态', 'enabled')}</TableCell>
                                <TableCell>{header('最近运行', 'lastRun')}</TableCell>
                                <TableCell>{header('下次运行', 'nextRun')}</TableCell>
                                <TableCell align="center">操作</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {paginated.map(job => {
                                const state = runStates[job.id]
                                const running = state?.state === 'running'
                                return (
                                    <TableRow
                                        key={job.id}
                                        hover
                                        selected={selected.includes(job.id)}
                                    >
                                        <TableCell padding="checkbox">
                                            <Checkbox
                                                size="small"
                                                slotProps={{
                                                    input: { 'aria-label': `选择 ${job.name}` },
                                                }}
                                                checked={selected.includes(job.id)}
                                                onChange={event =>
                                                    setSelected(prev =>
                                                        event.target.checked
                                                            ? [...prev, job.id]
                                                            : prev.filter(id => id !== job.id),
                                                    )
                                                }
                                            />
                                        </TableCell>
                                        <TableCell sx={{ overflowWrap: 'anywhere' }}>
                                            <Stack
                                                direction="row"
                                                spacing={1}
                                                sx={{ alignItems: 'center' }}
                                            >
                                                {!compact &&
                                                    (job.kind === 'oci' ? (
                                                        <Inventory2Outlined color="primary" />
                                                    ) : (
                                                        <FolderOutlined color="primary" />
                                                    ))}
                                                <Box>
                                                    {isFileJobConfig(job.config) ? (
                                                        <Typography
                                                            component={RouterLink}
                                                            to={localFilesPath(job.id)}
                                                            variant="body2"
                                                            sx={{
                                                                fontWeight: 600,
                                                                color: 'text.primary',
                                                                textDecoration: 'none',
                                                                '&:hover': {
                                                                    color: 'primary.main',
                                                                },
                                                            }}
                                                        >
                                                            {job.name}
                                                        </Typography>
                                                    ) : (
                                                        <Typography
                                                            component={RouterLink}
                                                            to="/images"
                                                            variant="body2"
                                                            sx={{ color: 'primary.main' }}
                                                        >
                                                            {job.name}
                                                        </Typography>
                                                    )}
                                                    <Typography
                                                        sx={{ display: 'block' }}
                                                        variant="caption"
                                                        color="text.secondary"
                                                    >
                                                        {isFileJobConfig(job.config)
                                                            ? '文件 · ' +
                                                              (job.config.mode === 'copy'
                                                                  ? '复制'
                                                                  : '镜像')
                                                            : 'OCI 镜像'}
                                                    </Typography>
                                                </Box>
                                            </Stack>
                                        </TableCell>
                                        <TableCell sx={{ overflowWrap: 'anywhere' }}>
                                            {isFileJobConfig(job.config)
                                                ? sourceName(job.config.source_id)
                                                : `${job.config.src_images.length} 个镜像`}
                                            <Typography
                                                sx={{ display: 'block' }}
                                                variant="caption"
                                                color="text.secondary"
                                            >
                                                →{' '}
                                                {isFileJobConfig(job.config)
                                                    ? job.config.local_root
                                                    : targetSummary(job)}
                                            </Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Typography variant="caption" color="text.secondary">
                                                {job.enabled ? '已启用' : '已停用'}
                                            </Typography>
                                        </TableCell>
                                        <TableCell>
                                            <Box>
                                                <LastRunTime job={job} status={state} />
                                                {running && runProgress[job.id] !== undefined && (
                                                    <RunningProgress
                                                        progress={runProgress[job.id]}
                                                    />
                                                )}
                                            </Box>
                                        </TableCell>
                                        <TableCell>
                                            <Typography variant="body2" color="text.secondary">
                                                {compact ? '下次运行 · ' : ''}
                                                {formatDateTime(state?.next_run_at)}
                                            </Typography>
                                        </TableCell>
                                        <TableCell align="center">
                                            <Stack
                                                direction="row"
                                                sx={{
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                }}
                                            >
                                                <Button
                                                    size="small"
                                                    variant="outlined"
                                                    color={running ? 'error' : 'primary'}
                                                    startIcon={
                                                        compact ? undefined : running ? (
                                                            <StopCircleOutlinedIcon />
                                                        ) : (
                                                            <PlayArrowOutlined />
                                                        )
                                                    }
                                                    aria-label={
                                                        (running
                                                            ? '停止 '
                                                            : state?.state === 'failed'
                                                              ? '重试 '
                                                              : '运行 ') + job.name
                                                    }
                                                    disabled={!running && !job.enabled}
                                                    onClick={() =>
                                                        running ? onStop(job) : onRun(job)
                                                    }
                                                >
                                                    {running
                                                        ? '停止'
                                                        : state?.state === 'failed'
                                                          ? '重试'
                                                          : '运行'}
                                                </Button>
                                                <IconButton
                                                    aria-label={`更多操作 ${job.name}`}
                                                    onClick={event =>
                                                        setActions({
                                                            anchor: event.currentTarget,
                                                            id: job.id,
                                                        })
                                                    }
                                                >
                                                    <MoreHoriz />
                                                </IconButton>
                                            </Stack>
                                        </TableCell>
                                    </TableRow>
                                )
                            })}
                            {paginated.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={7} sx={{ px: 0 }}>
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
                                                暂无匹配的同步任务
                                            </Typography>
                                        </Box>
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </TableContainer>
                <TablePagination
                    sx={{
                        '& .MuiTablePagination-toolbar': { pl: 1 },
                        '& .MuiTablePagination-actions': { ml: 0 },
                        '& .MuiTablePagination-input': { mx: 0.5 },
                    }}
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
            {compact && (
                <Box
                    sx={{
                        position: 'sticky',
                        bottom: 0,
                        py: 1,
                        bgcolor: 'background.default',
                        zIndex: 1,
                    }}
                >
                    <Button
                        variant="contained"
                        fullWidth
                        startIcon={<AddOutlinedIcon />}
                        onClick={onAdd}
                    >
                        添加任务
                    </Button>
                </Box>
            )}
            {compact ? (
                <Drawer anchor="bottom" open={!!active} onClose={() => setActions(null)}>
                    <MenuList sx={{ p: 2 }}>{options}</MenuList>
                </Drawer>
            ) : (
                <Menu
                    anchorEl={actions?.anchor ?? null}
                    open={!!active}
                    onClose={() => setActions(null)}
                >
                    {active && <Box>{options}</Box>}
                </Menu>
            )}
        </Stack>
    )
}
function emptyStats() {
    return {
        files_total: 0,
        files_created: 0,
        files_updated: 0,
        files_deleted: 0,
        files_skipped: 0,
        bytes_transferred: 0,
    }
}

// RunningProgress 是运行中任务行内的总进度摘要：进度条 + 百分比。
// 分母是否已知由 phase 决定：scanning / planning 尚未定，indeterminate；
// transferring / finalizing 已定，work_total=0 表示无需同步（0/0）。
// 原始计数在运行详情页。
function RunningProgress({ progress }: { progress: RunProgressResponse }) {
    const known = progress.phase === 'transferring' || progress.phase === 'finalizing'
    const percent = known
        ? progress.work_total === 0
            ? 100
            : Math.min(100, (progress.work_done / progress.work_total) * 100)
        : undefined
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
            <LinearProgress
                variant={percent !== undefined ? 'determinate' : 'indeterminate'}
                value={percent}
                sx={{ width: 96, height: 4, borderRadius: 2 }}
                aria-label="同步进度"
            />
            {percent !== undefined && (
                <Typography variant="caption" color="text.secondary">
                    {percent.toFixed(0)}%
                </Typography>
            )}
        </Box>
    )
}

function LastRunTime({ job, status }: { job: JobResponse; status: RunStatusResponse | undefined }) {
    if (status?.run_id === undefined) {
        return (
            <Typography variant="caption" color="text.secondary">
                尚未运行
            </Typography>
        )
    }
    const time = status.finished_at ?? status.started_at
    return (
        <Tooltip title={`${runStateLabel(status.state)}，点击查看运行详情`}>
            <Box
                component={RouterLink}
                to={`/history/${status.run_id}`}
                sx={{
                    color: runStateColor(status.state),
                    display: 'inline-flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: 0.5,
                    fontSize: '0.875rem',
                    textDecoration: 'none',
                    '&:hover': { textDecoration: 'underline' },
                }}
            >
                <RunRecordChip
                    run={{ job_kind: job.kind, status: status.state, result: status.result }}
                />
                <Typography variant="caption" color="text.secondary">
                    {formatShortDateTime(time)}
                </Typography>
            </Box>
        </Tooltip>
    )
}

// formatShortDateTime 为列表保留足以辨识的本地月日与分钟，避免占用过宽列。
function formatShortDateTime(value?: string): string {
    if (value === undefined || value === '') {
        return '—'
    }
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
        return value
    }
    const pad = (part: number) => String(part).padStart(2, '0')
    return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function runStateColor(state: RunStatusResponse['state']): string {
    switch (state) {
        case 'succeeded':
            return 'success.main'
        case 'failed':
            return 'error.main'
        case 'skipped':
            return 'warning.main'
        case 'running':
            return 'info.main'
        case 'canceled':
            return 'text.primary'
        default:
            return 'text.secondary'
    }
}

function runStateLabel(state: RunStatusResponse['state']): string {
    switch (state) {
        case 'succeeded':
            return '运行成功'
        case 'failed':
            return '运行失败'
        case 'skipped':
            return '运行已跳过'
        case 'running':
            return '正在运行'
        case 'canceled':
            return '已手动停止'
        default:
            return '尚未运行'
    }
}
