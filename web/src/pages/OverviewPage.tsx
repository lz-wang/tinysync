import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded'
import DnsOutlinedIcon from '@mui/icons-material/DnsOutlined'
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined'
import SyncRoundedIcon from '@mui/icons-material/SyncRounded'
import {
    Box,
    Card,
    CardContent,
    Chip,
    CircularProgress,
    Divider,
    Stack,
    Typography,
} from '@mui/material'
import { useEffect, useState } from 'react'
import { Link as RouterLink } from 'react-router-dom'
import {
    fetchHealth,
    fetchVersion,
    type JobResponse,
    listJobs,
    listRuns,
    type RunRecordResponse,
} from '../api'
import { usePageTitle } from '../app/usePageTitle'
import { formatDateTime, RunRecordChip } from '../features/history/shared'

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
    const [data, setData] = useState<OverviewData | null>(null)

    useEffect(() => {
        let cancelled = false
        async function load() {
            const [health, version, jobs, running, recent, failedQuery] = await Promise.allSettled([
                fetchHealth(),
                fetchVersion(),
                listJobs(),
                listRuns({ status: 'running', limit: 50 }),
                listRuns({ limit: 8 }),
                // 最近失败单查一次：固定 limit 的近期窗口可能不含最新失败。
                listRuns({ status: 'failed', limit: 1 }),
            ])
            if (cancelled) {
                return
            }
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
                    <Card variant="outlined">
                        <Stack
                            direction="row"
                            sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5, p: 2.5 }}
                        >
                            <DnsOutlinedIcon color="primary" />
                            <Typography variant="subtitle2">服务状态</Typography>
                            <Chip
                                size="small"
                                color={
                                    data.healthy === null
                                        ? 'error'
                                        : data.healthy
                                          ? 'success'
                                          : 'warning'
                                }
                                label={
                                    data.healthy === null
                                        ? '无法连接'
                                        : data.healthy
                                          ? '运行中'
                                          : '异常'
                                }
                            />
                            <Typography
                                variant="body2"
                                color="text.secondary"
                                sx={{ ml: 'auto', overflowWrap: 'anywhere' }}
                            >
                                版本 <Box component="code">{data.version ?? '-'}</Box>
                            </Typography>
                        </Stack>
                    </Card>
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
                                            direction="row"
                                            spacing={1.5}
                                            sx={{
                                                alignItems: 'center',
                                                minWidth: 0,
                                                flexWrap: 'wrap',
                                                rowGap: 0.5,
                                            }}
                                            useFlexGap
                                        >
                                            <RunRecordChip run={run} />
                                            <Typography
                                                variant="body2"
                                                sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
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
        <Card variant="outlined" sx={{ p: { xs: 2, sm: 2.5 } }}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1.5 }}>
                <Box
                    sx={{
                        display: 'grid',
                        placeItems: 'center',
                        color,
                        bgcolor: theme => theme.alpha(theme.palette.text.primary, 0.05),
                        width: 36,
                        height: 36,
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
                variant="h4"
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
