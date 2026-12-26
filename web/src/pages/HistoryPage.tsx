import {
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Drawer,
    MenuItem,
    Pagination,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'

import type { JobKind, RunRecordResponse } from '../api'
import { type JobResponse, listJobs, listRuns, type RunState } from '../api'
import { useToast } from '../app/toast'
import { usePageTitle } from '../app/usePageTitle'
import {
    bytesCell,
    changesCell,
    formatDateTime,
    formatDuration,
    RunRecordChip,
} from '../features/history/shared'
import { RunDetail } from './RunDetailPage'

// pageSize 是历史列表每页条数（与服务端上限一致的默认值）。
const pageSize = 50

// HistoryPage 提供全局执行历史：所有任务最近的成功 / 失败 / 跳过一览，
// 支持按任务类型（后端 kind 参数）过滤，分页浏览，点击行进入运行详情。
// 变更 / 传输量按任务类型从 result_json 渲染（oci 为镜像复制摘要）。
export default function HistoryPage() {
    const toast = useToast()
    const [runs, setRuns] = useState<RunRecordResponse[] | null>(null)
    const [total, setTotal] = useState(0)
    const [page, setPage] = useState(1)
    const [kindFilter, setKindFilter] = useState<'all' | JobKind>('all')
    const [error, setError] = useState<string | null>(null)

    const [jobs, setJobs] = useState<JobResponse[]>([])
    const [job, setJob] = useState('')
    const [status, setStatus] = useState<RunState | ''>('')
    const [from, setFrom] = useState('')
    const [until, setUntil] = useState('')
    const [selected, setSelected] = useState('')
    usePageTitle(selected ? '运行详情' : '执行历史')
    const invalid = !!from && !!until && from > until
    useEffect(() => {
        void listJobs()
            .then(setJobs)
            .catch(() => toast.error('无法加载任务筛选项'))
    }, [toast])
    // 查询条件变化时先清空旧数据与错误（渲染期对齐），effect 只负责拉取。
    // toast 来自 useMemo 的稳定引用，不参与 key。
    const queryKey = `${page}|${kindFilter}|${job}|${status}|${from}|${until}`
    const [prevQueryKey, setPrevQueryKey] = useState(queryKey)
    if (queryKey !== prevQueryKey) {
        setPrevQueryKey(queryKey)
        setError(null)
        setRuns(null)
    }
    useEffect(() => {
        let cancelled = false
        if (invalid) return
        const end = new Date(`${until}T00:00:00`)
        end.setDate(end.getDate() + 1)
        void listRuns({
            limit: pageSize,
            offset: (page - 1) * pageSize,
            ...(kindFilter === 'all' ? {} : { kind: kindFilter }),
            ...(job ? { job_id: job } : {}),
            ...(status ? { status } : {}),
            ...(from ? { from: new Date(`${from}T00:00:00`).toISOString() } : {}),
            ...(until ? { until: end.toISOString() } : {}),
        })
            .then(data => {
                if (!cancelled) {
                    setRuns(data.runs)
                    setTotal(data.total)
                }
            })
            .catch(e => {
                if (!cancelled) {
                    const message = e instanceof Error ? e.message : String(e)
                    setError(message)
                    toast.error(message)
                }
            })
        return () => {
            cancelled = true
        }
    }, [page, kindFilter, job, status, from, until, toast, invalid])
    return (
        <Card variant="outlined">
            <CardContent>
                <Stack spacing={2}>
                    <Box
                        sx={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            gap: 1.5,
                            '& .MuiTextField-root': {
                                minWidth: 126,
                                maxWidth: '100%',
                                flexGrow: 1,
                            },
                        }}
                    >
                        <TextField
                            select
                            label="任务"
                            size="small"
                            value={job || 'all'}
                            onChange={e => {
                                setJob(e.target.value === 'all' ? '' : e.target.value)
                                setPage(1)
                            }}
                        >
                            <MenuItem value="all">全部任务</MenuItem>
                            {jobs.map(j => (
                                <MenuItem key={j.id} value={j.id}>
                                    {j.name}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            select
                            label="结果"
                            size="small"
                            value={status || 'all'}
                            onChange={e => {
                                setStatus(
                                    e.target.value === 'all' ? '' : (e.target.value as RunState),
                                )
                                setPage(1)
                            }}
                        >
                            {Object.entries({
                                all: '全部结果',
                                succeeded: '成功',
                                failed: '失败',
                                running: '运行中',
                                canceled: '已取消',
                                skipped: '已跳过',
                            }).map(([key, label]) => (
                                <MenuItem key={key} value={key}>
                                    {label}
                                </MenuItem>
                            ))}
                        </TextField>
                        <TextField
                            select
                            size="small"
                            label="任务类型"
                            value={kindFilter}
                            onChange={event => {
                                setKindFilter(event.target.value as 'all' | JobKind)
                                setPage(1)
                            }}
                            sx={{ alignSelf: 'flex-start', minWidth: 130 }}
                        >
                            <MenuItem value="all">全部类型</MenuItem>
                            <MenuItem value="file">文件同步</MenuItem>
                            <MenuItem value="oci">OCI 镜像</MenuItem>
                        </TextField>
                        <TextField
                            type="date"
                            label="开始日期"
                            size="small"
                            slotProps={{ inputLabel: { shrink: true } }}
                            value={from}
                            onChange={e => {
                                setFrom(e.target.value)
                                setPage(1)
                            }}
                        />
                        <TextField
                            type="date"
                            label="结束日期"
                            size="small"
                            slotProps={{ inputLabel: { shrink: true } }}
                            value={until}
                            onChange={e => {
                                setUntil(e.target.value)
                                setPage(1)
                            }}
                        />
                        <Button
                            onClick={() => {
                                setFrom('')
                                setUntil('')
                                setStatus('')
                                setJob('')
                                setKindFilter('all')
                                setPage(1)
                            }}
                        >
                            重置
                        </Button>
                    </Box>
                    <Drawer anchor="right" open={!!selected} onClose={() => setSelected('')}>
                        {selected && (
                            <Box sx={{ width: 'min(760px,100vw)', p: 2, overflowWrap: 'anywhere' }}>
                                <RunDetail
                                    key={selected}
                                    runId={selected}
                                    onClose={() => setSelected('')}
                                />
                            </Box>
                        )}
                    </Drawer>
                    {invalid ? (
                        <Typography color="error">结束日期不能早于开始日期</Typography>
                    ) : runs === null && error === null ? (
                        <CircularProgress size={24} aria-label="加载中" />
                    ) : runs !== null && runs.length === 0 ? (
                        <Typography variant="body2" color="text.secondary">
                            没有符合条件的执行记录。
                        </Typography>
                    ) : runs !== null ? (
                        <>
                            <RunsTable onSelect={setSelected} runs={runs} />
                            {total > pageSize && (
                                <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                                    <Pagination
                                        count={Math.ceil(total / pageSize)}
                                        page={page}
                                        onChange={(_, value) => setPage(value)}
                                        size="small"
                                    />
                                </Box>
                            )}
                        </>
                    ) : (
                        // 初始加载失败：详情已在 toast 中展示，区域保留简短失败文案。
                        <Typography variant="body2" color="text.secondary">
                            执行历史加载失败。
                        </Typography>
                    )}
                </Stack>
            </CardContent>
        </Card>
    )
}

function RunsTable({
    runs,
    onSelect,
}: {
    runs: RunRecordResponse[]
    onSelect: (id: string) => void
}) {
    return (
        <TableContainer>
            <Table
                size="small"
                sx={{
                    '& td': { py: 1.25 },
                    '& td:nth-of-type(2)': { overflowWrap: 'anywhere' },
                    '& td:first-of-type': { fontVariantNumeric: 'tabular-nums' },
                }}
            >
                <TableHead>
                    <TableRow>
                        <TableCell>时间</TableCell>
                        <TableCell>任务</TableCell>
                        <TableCell>类型</TableCell>
                        <TableCell>触发方式</TableCell>
                        <TableCell>状态</TableCell>
                        <TableCell>耗时</TableCell>
                        <TableCell>变更</TableCell>
                        <TableCell align="right">传输量</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {runs.map(run => (
                        <TableRow
                            key={run.id}
                            hover
                            onClick={() => onSelect(run.id)}
                            sx={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer' }}
                        >
                            <TableCell>{formatDateTime(run.started_at)}</TableCell>
                            <TableCell>
                                <Button size="small" sx={{ textAlign: 'left' }}>
                                    {run.job_name}
                                </Button>
                            </TableCell>
                            <TableCell>
                                <Chip
                                    label={run.job_kind === 'oci' ? 'OCI' : '文件'}
                                    color={run.job_kind === 'oci' ? 'secondary' : 'default'}
                                    size="small"
                                    variant="outlined"
                                />
                            </TableCell>
                            <TableCell>
                                {
                                    {
                                        manual: '手动',
                                        once: '单次',
                                        interval: '固定间隔',
                                        cron: 'Cron',
                                    }[run.trigger]
                                }
                                {run.scheduled_for !== undefined && (
                                    <Typography
                                        variant="caption"
                                        color="text.secondary"
                                        sx={{ display: 'block' }}
                                    >
                                        计划于 {formatDateTime(run.scheduled_for)}
                                    </Typography>
                                )}
                            </TableCell>
                            <TableCell>
                                <RunRecordChip run={run} />
                            </TableCell>
                            <TableCell>{formatDuration(run.started_at, run.finished_at)}</TableCell>
                            <TableCell>{changesCell(run)}</TableCell>
                            <TableCell align="right">{bytesCell(run)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </TableContainer>
    )
}
