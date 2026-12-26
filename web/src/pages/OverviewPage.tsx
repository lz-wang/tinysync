import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded'
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined'
import SyncRoundedIcon from '@mui/icons-material/SyncRounded'
import {
    Box,
    Button,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Divider,
    Stack,
    Typography,
} from '@mui/material'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link as RouterLink } from 'react-router-dom'

import {
    fetchHealth,
    fetchVersion,
    type JobResponse,
    listJobs,
    listRuns,
    type RunRecordResponse,
    runJob,
} from '../api'
import { useToast } from '../app/toast'
import { usePageTitle } from '../app/usePageTitle'
import {
    bytesCell,
    changesCell,
    formatDateTime,
    formatDuration,
    RunRecordChip,
} from '../features/history/shared'
import { RunProgressCard } from './RunDetailPage'

// OverviewData 是概览页的数据快照：服务健康 + 任务统计 + 近期执行
//（全部来自 /jobs 与 /runs 现成端点，不引入新接口）。
interface OverviewData {
    healthy: boolean | null
    version: string | null
    jobs: JobResponse[]
    running: RunRecordResponse[]
    recent: RunRecordResponse[]
    lastFailed: RunRecordResponse | null
    error: string | null
}

// OverviewPage 展示服务状态、任务与运行概览：任务总数 / 启用 / 运行中 /
// 最近失败 + 近期执行列表（克制版，参照 oci-sync 首页结构收敛）。
export default function OverviewPage() {
    usePageTitle('概览')
    const toast = useToast()
    const healthSlot = document.getElementById('overview-health')
    const [retrying, setRetrying] = useState(false)
    const reload = useRef<() => void>(() => {})
    const retry = async (id: string) => {
        setRetrying(true)
        try {
            await runJob(id)
            toast.success('已启动任务')
            reload.current()
        } catch (e) {
            toast.error(e instanceof Error ? e.message : String(e))
        } finally {
            setRetrying(false)
        }
    }
    const [data, setData] = useState<OverviewData | null>(null)

    useEffect(() => {
        let cancelled = false
        let timer: number
        let generation = 0
        async function load() {
            const request = ++generation
            window.clearTimeout(timer)
            const [health, version, jobs, running, recent, failedQuery] = await Promise.allSettled([
                fetchHealth(),
                fetchVersion(),
                listJobs(),
                listRuns({ status: 'running', limit: 50 }),
                listRuns({ limit: 8 }),
                // 最近失败单查一次：固定 limit 的近期窗口可能不含最新失败。
                listRuns({ status: 'failed', limit: 1 }),
            ])
            if (cancelled || request !== generation) {
                return
            }
            timer = window.setTimeout(
                load,
                running.status === 'fulfilled' && running.value.total > 0 ? 2500 : 15000,
            )
            const failed =
                [health, version, jobs, running, recent, failedQuery].find(
                    result => result.status === 'rejected',
                ) ?? null
            setData({
                healthy: health.status === 'fulfilled' ? health.value.status === 'ok' : null,
                version: version.status === 'fulfilled' ? version.value.version : null,
                jobs: jobs.status === 'fulfilled' ? jobs.value : [],
                running: running.status === 'fulfilled' ? running.value.runs : [],
                recent: recent.status === 'fulfilled' ? recent.value.runs : [],
                lastFailed:
                    failedQuery.status === 'fulfilled' ? (failedQuery.value.runs[0] ?? null) : null,
                error:
                    failed !== null && failed.status === 'rejected'
                        ? String(
                              failed.reason instanceof Error
                                  ? failed.reason.message
                                  : failed.reason,
                          )
                        : null,
            })
        }
        reload.current = () => {
            void load()
        }
        load().catch(() => {
            if (!cancelled) {
                setData({
                    healthy: null,
                    version: null,
                    jobs: [],
                    running: [],
                    recent: [],
                    lastFailed: null,
                    error: '概览加载失败',
                })
            }
        })
        return () => {
            cancelled = true
            window.clearTimeout(timer)
            reload.current = () => {}
        }
    }, [])

    return (
        <Stack spacing={2}>
            {data === null ? (
                <CircularProgress size={24} aria-label="加载中" />
            ) : (
                <>
                    {data.error !== null && (
                        <Typography variant="caption" color="error">
                            {data.error}
                        </Typography>
                    )}
                    {healthSlot &&
                        createPortal(
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                                <Chip
                                    size="small"
                                    variant="outlined"
                                    color={data.healthy ? 'success' : 'warning'}
                                    label={
                                        data.healthy
                                            ? '服务正常'
                                            : data.healthy === null
                                              ? '无法连接'
                                              : '服务异常'
                                    }
                                />
                                <Typography variant="caption" color="text.secondary">
                                    {data.version}
                                </Typography>
                            </Stack>,
                            healthSlot,
                        )}
                    <Box
                        sx={{
                            display: 'grid',
                            gridTemplateColumns: {
                                xs: 'repeat(2, minmax(0, 1fr))',
                                md: 'repeat(4, minmax(0, 1fr))',
                            },
                            gap: { xs: 1.5, md: 2 },
                        }}
                    >
                        <Stat icon={<LayersOutlinedIcon />} label="任务总数" color="primary.main">
                            {data.jobs.length}
                        </Stat>
                        <Stat
                            icon={<CheckCircleOutlineRoundedIcon />}
                            label="已启用"
                            color="success.main"
                        >
                            {data.jobs.filter(job => job.enabled).length}
                        </Stat>
                        <Stat icon={<SyncRoundedIcon />} label="运行中" color="info.main">
                            {data.running.length}
                        </Stat>
                        <Stat
                            icon={<ErrorOutlineRoundedIcon />}
                            label="最近失败"
                            color={data.lastFailed ? 'error.main' : 'text.secondary'}
                        >
                            {data.lastFailed ? (
                                <>
                                    <Box
                                        component={RouterLink}
                                        to={`/history/${data.lastFailed.id}`}
                                        sx={{
                                            display: 'block',
                                            color: 'error.main',
                                            typography: 'subtitle1',
                                            fontWeight: 600,
                                            textDecoration: 'none',
                                            '&:hover': { textDecoration: 'underline' },
                                        }}
                                    >
                                        {data.lastFailed.job_name}
                                    </Box>
                                    <Typography
                                        component="span"
                                        variant="caption"
                                        color="text.secondary"
                                        sx={{ display: 'block' }}
                                    >
                                        {formatDateTime(data.lastFailed.started_at)}
                                    </Typography>
                                </>
                            ) : (
                                '无'
                            )}
                        </Stat>
                    </Box>
                    {data.jobs.length === 0 && !data.error && (
                        <Card variant="outlined" sx={{ p: 3 }}>
                            <Typography variant="h6">创建第一个任务</Typography>
                            <Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>
                                文件同步需要先添加同步源。镜像同步使用 Registry 配置。
                            </Typography>
                            <Stack direction="row" spacing={1}>
                                <Button
                                    variant="contained"
                                    component={RouterLink}
                                    to="/sources?create=1"
                                >
                                    添加同步源
                                </Button>
                                <Button
                                    variant="outlined"
                                    component={RouterLink}
                                    to="/jobs?create=1"
                                >
                                    创建同步任务
                                </Button>
                            </Stack>
                        </Card>
                    )}
                    {data.running.map(run => (
                        <Box key={run.id}>
                            <Button component={RouterLink} to={`/history/${run.id}`}>
                                正在运行 · {run.job_name}
                            </Button>
                            {run.progress && <RunProgressCard progress={run.progress} />}
                        </Box>
                    ))}
                    {data.lastFailed && (
                        <Card variant="outlined" sx={{ p: 2, borderColor: 'error.main' }}>
                            <Typography variant="subtitle2" sx={{ overflowWrap: 'anywhere' }}>
                                最近失败 · {data.lastFailed.job_name}
                            </Typography>
                            <Typography
                                variant="body2"
                                color="text.secondary"
                                sx={{ overflowWrap: 'anywhere' }}
                            >
                                {data.lastFailed.error || '请查看运行详情'}
                            </Typography>
                            <Button component={RouterLink} to={`/history/${data.lastFailed.id}`}>
                                查看详情
                            </Button>
                            {data.jobs.some(j => j.enabled && j.id === data.lastFailed?.job_id) &&
                                !data.running.some(r => r.job_id === data.lastFailed?.job_id) && (
                                    <Button
                                        disabled={retrying}
                                        onClick={() =>
                                            data.lastFailed && void retry(data.lastFailed.job_id)
                                        }
                                    >
                                        重新运行整个任务
                                    </Button>
                                )}
                        </Card>
                    )}
                    {(data.jobs.length > 0 || data.recent.length > 0) && (
                        <>
                            {' '}
                            <Card variant="outlined">
                                <CardContent sx={{ p: 2.5 }}>
                                    <Stack spacing={1.5}>
                                        <Typography
                                            variant="subtitle1"
                                            sx={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: 1,
                                                fontWeight: 600,
                                            }}
                                        >
                                            <HistoryRoundedIcon color="primary" />
                                            近期执行
                                        </Typography>
                                        <Divider />
                                        {data.recent.length === 0 ? (
                                            <Typography
                                                variant="body2"
                                                color="text.secondary"
                                                sx={{ py: 4, textAlign: 'center' }}
                                            >
                                                暂无执行记录。手动运行任务或等待计划触发。
                                            </Typography>
                                        ) : (
                                            data.recent.map(run => (
                                                <Stack
                                                    key={run.id}
                                                    component={RouterLink}
                                                    to={`/history/${run.id}`}
                                                    direction="row"
                                                    spacing={1.5}
                                                    sx={{
                                                        alignItems: 'center',
                                                        minWidth: 0,
                                                        color: 'inherit',
                                                        textDecoration: 'none',
                                                        '&:hover': { bgcolor: 'action.hover' },
                                                        py: 0.75,
                                                        flexWrap: 'wrap',
                                                        rowGap: 0.5,
                                                    }}
                                                    useFlexGap
                                                >
                                                    <RunRecordChip run={run} />
                                                    <Typography
                                                        variant="body2"
                                                        sx={{
                                                            minWidth: 0,
                                                            overflowWrap: 'anywhere',
                                                        }}
                                                    >
                                                        {run.job_name}
                                                    </Typography>
                                                    <Typography
                                                        variant="caption"
                                                        color="text.secondary"
                                                        sx={{ whiteSpace: 'nowrap' }}
                                                    >
                                                        {run.job_kind === 'oci' ? 'OCI' : '文件'}
                                                    </Typography>
                                                    <Typography
                                                        variant="caption"
                                                        color="text.secondary"
                                                    >
                                                        {formatDuration(
                                                            run.started_at,
                                                            run.finished_at,
                                                        )}{' '}
                                                        · {changesCell(run)} · {bytesCell(run)}
                                                    </Typography>
                                                    <Box sx={{ flexGrow: 1 }} />
                                                    <Typography
                                                        variant="caption"
                                                        color="text.secondary"
                                                        sx={{ whiteSpace: 'nowrap' }}
                                                    >
                                                        {formatDateTime(run.started_at)}
                                                    </Typography>
                                                </Stack>
                                            ))
                                        )}
                                    </Stack>
                                </CardContent>
                            </Card>
                        </>
                    )}
                </>
            )}
        </Stack>
    )
}

function Stat({
    label,
    icon,
    color,
    children,
}: {
    label: string
    icon: React.ReactNode
    color: string
    children: React.ReactNode
}) {
    return (
        <Card variant="outlined" sx={{ p: { xs: 1.5, sm: 2 } }}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 0.5 }}>
                <Box
                    sx={{
                        display: 'grid',
                        placeItems: 'center',
                        color,
                        bgcolor: theme => theme.alpha(theme.palette.text.primary, 0.05),
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                    }}
                >
                    {icon}
                </Box>
                <Typography variant="body2" color="text.secondary">
                    {label}
                </Typography>
            </Stack>
            <Typography
                component="div"
                variant="h5"
                sx={{
                    fontWeight: 600,
                    overflowWrap: 'anywhere',
                    fontVariantNumeric: 'tabular-nums',
                }}
            >
                {children}
            </Typography>
        </Card>
    )
}
