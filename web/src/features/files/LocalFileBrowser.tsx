import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined'
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import {
    Button,
    Alert,
    Box,
    CircularProgress,
    IconButton,
    Tooltip,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'

import {
    isFileJobConfig,
    type JobResponse,
    listJobs,
    listLocalFiles,
    listShares,
    localFileDownloadURL,
    runJob,
    type ShareResponse,
} from '../../api'
import { useToast } from '../../app/toast'
import { Heading } from '../../app/Workspace'
import { formatDateTime } from '../history/shared'
import ReadOnlyFileManager from './ReadOnlyFileManager'
import ShareDialog from './ShareDialog'

// LocalFileBrowser 使用 Job.LocalRoot 作为唯一命名空间。Job 和路径都
// 来源于 URL，因此浏览位置可以被后退、刷新和分享链接准确恢复。
export default function LocalFileBrowser({ onChanged }: { onChanged?: () => void }) {
    const toast = useToast()
    const [shares, setShares] = useState<ShareResponse[]>([])
    const refreshShares = useCallback(() => {
        void listShares()
            .then(setShares)
            .catch(() => toast.error('无法加载共享状态'))
    }, [toast])
    useEffect(refreshShares, [refreshShares])
    const [jobs, setJobs] = useState<JobResponse[] | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [running, setRunning] = useState(false)
    const [shareTargetPath, setShareTargetPath] = useState<string | null>(null)
    const [searchParams, setSearchParams] = useSearchParams()
    const jobId = searchParams.get('job') ?? ''
    const path = searchParams.get('path') ?? '/'
    const config = jobs?.find(j => j.id === jobId)?.config
    const shareLabels = useMemo(() => {
        const labels = new Map<string, ShareResponse[]>()
        if (!config || !isFileJobConfig(config)) return labels
        const root = config.local_root.replaceAll('\\', '/').replace(/\/$/, '')
        for (const share of shares) {
            const target = share.local_path.replaceAll('\\', '/')
            if (target !== root && !target.startsWith(`${root}/`)) continue
            const relative = target.slice(root.length) || '/'
            labels.set(relative, [...(labels.get(relative) ?? []), share])
        }
        return labels
    }, [config, shares])
    const badges = (target: string) =>
        shareLabels.get(target)?.map(s => (
            <Typography
                key={s.id}
                variant="caption"
                sx={{ display: 'block', overflowWrap: 'anywhere' }}
                color={
                    !s.enabled || Date.parse(s.expires_at) <= Date.now()
                        ? 'text.secondary'
                        : 'primary.main'
                }
            >
                {!s.enabled
                    ? '共享已停用'
                    : Date.parse(s.expires_at) <= Date.now()
                      ? '共享已过期'
                      : s.expires_at
                        ? `已共享 · ${formatDateTime(s.expires_at)} 到期`
                        : '已共享 · 永不过期'}
            </Typography>
        ))
    const showHidden = searchParams.get('hidden') === 'true'

    useEffect(() => {
        let cancelled = false
        listJobs()
            .then(list => {
                if (!cancelled) setJobs(list.filter(j => isFileJobConfig(j.config)))
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    const message = error instanceof Error ? error.message : String(error)
                    setLoadError(message)
                    toast.error(message)
                }
            })
        return () => {
            cancelled = true
        }
    }, [toast])

    useEffect(() => {
        if (jobs === null || jobs.length === 0 || jobs.some(job => job.id === jobId)) return
        const next = new URLSearchParams(searchParams)
        next.set('job', jobs[0].id)
        next.set('path', '/')
        setSearchParams(next, { replace: true })
    }, [jobId, jobs, searchParams, setSearchParams])

    const resources = useMemo(
        () => (jobs ?? []).map(job => ({ id: job.id, label: job.name })),
        [jobs],
    )
    const updateLocation = (nextJobId: string, nextPath: string, nextShowHidden = showHidden) => {
        const next = new URLSearchParams(searchParams)
        next.set('job', nextJobId)
        next.set('path', nextPath)
        if (nextShowHidden) next.set('hidden', 'true')
        else next.delete('hidden')
        setSearchParams(next)
    }
    const load = useCallback(
        async (targetPath: string, cursor?: string) => {
            const page = await listLocalFiles(jobId, targetPath, 100, cursor, showHidden)
            return { entries: page.entries, nextCursor: page.next_cursor }
        },
        [jobId, showHidden],
    )
    const triggerRun = async () => {
        setRunning(true)
        try {
            await runJob(jobId)
        } catch (error) {
            toast.error(error instanceof Error ? error.message : String(error))
        } finally {
            setRunning(false)
        }
    }

    if (loadError === null && (jobs === null || (jobs.length > 0 && !config))) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                <CircularProgress />
            </Box>
        )
    }
    // 初始加载失败：详情已在 toast 中展示，区域保留简短失败文案。
    if (loadError !== null)
        return (
            <Typography variant="body2" color="text.secondary">
                同步任务加载失败。
            </Typography>
        )
    if (jobs?.length === 0)
        return <Alert severity="info">尚未创建同步任务；请先在“同步任务”页面添加。</Alert>

    return (
        <>
            <Heading title="本地文件">
                <Tooltip title={path === '/' ? '共享任务根目录' : '共享当前目录'}>
                    <span>
                        <Button
                            aria-label={path === '/' ? '共享任务根目录' : '共享当前目录'}
                            disabled={jobId === ''}
                            onClick={() => setShareTargetPath(path)}
                            variant="outlined"
                            startIcon={<ShareOutlinedIcon />}
                        >
                            共享
                        </Button>
                    </span>
                </Tooltip>
                <Tooltip title={running ? '正在触发同步…' : '立即同步'}>
                    <span>
                        <Button
                            aria-label="立即同步"
                            disabled={running || jobId === ''}
                            onClick={() => void triggerRun()}
                            variant="contained"
                            startIcon={<SyncOutlinedIcon />}
                        >
                            立即同步
                        </Button>
                    </span>
                </Tooltip>
            </Heading>
            <ReadOnlyFileManager
                downloadURL={entryPath => localFileDownloadURL(jobId, entryPath)}
                load={load}
                onPathChange={nextPath => updateLocation(jobId, nextPath)}
                onResourceChange={nextJobId => updateLocation(nextJobId, '/')}
                onShowHiddenChange={nextShowHidden => updateLocation(jobId, path, nextShowHidden)}
                path={path}
                renderBadge={entry => badges(entry.path)}
                renderActions={(entry, inMenu) =>
                    entry.kind === 'file' || entry.kind === 'directory' ? (
                        inMenu ? (
                            <Button
                                startIcon={<ShareOutlinedIcon />}
                                onClick={() => setShareTargetPath(entry.path)}
                            >
                                {entry.kind === 'directory' ? '共享目录' : '共享文件'}
                            </Button>
                        ) : (
                            <Tooltip title="分享">
                                <IconButton
                                    aria-label={`分享 ${entry.name}`}
                                    onClick={() => setShareTargetPath(entry.path)}
                                    size="small"
                                >
                                    <ShareOutlinedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        )
                    ) : null
                }
                resourceId={jobId}
                resourceLabel="同步任务"
                resources={resources}
                showManaged
                showHidden={showHidden}
                toolbarActions={<>{badges(path)}</>}
            />
            {shareTargetPath !== null && (
                <ShareDialog
                    targetPath={shareTargetPath}
                    jobId={jobId}
                    onClose={() => setShareTargetPath(null)}
                    onCreated={() => {
                        refreshShares()
                        onChanged?.()
                    }}
                    open
                />
            )}
        </>
    )
}
