import ChevronRight from '@mui/icons-material/ChevronRightRounded'
import { Box, ButtonBase, Paper, Typography } from '@mui/material'

import type { RunRecordResponse } from '../../api'
import { NameCell } from '../../app/Workspace'
import { bytesCell, changesCell, formatDateTime, formatDuration, RunRecordChip } from './shared'

const layout = {
    display: 'grid',
    gridTemplateColumns: 'minmax(0,1.4fr) 1fr 1fr 1.3fr .7fr .75fr 20px',
    alignItems: 'center',
    gap: 1.25,
    px: 2,
    py: 1.5,
    width: '100%',
    textAlign: 'left',
    fontSize: 14,
}
const narrow = '@container (max-width: 840px)'
export function RunsTable({
    runs,
    onSelect,
}: {
    runs: RunRecordResponse[]
    onSelect: (id: string) => void
}) {
    return (
        <Paper variant="outlined" sx={{ containerType: 'inline-size' }}>
            <Box
                sx={{
                    ...layout,
                    fontSize: 13,
                    bgcolor: 'action.hover',
                    color: 'text.secondary',
                    [narrow]: { display: 'none' },
                }}
            >
                {['任务', '开始时间 ↓', '执行结果', '变更', '耗时', '传输量'].map(t => (
                    <span key={t}>{t}</span>
                ))}
            </Box>
            {runs.map(run => (
                <ButtonBase
                    key={run.id}
                    onClick={() => onSelect(run.id)}
                    sx={{
                        ...layout,
                        borderTop: 1,
                        borderColor: 'divider',
                        '&:hover,&.Mui-focusVisible': { bgcolor: 'action.hover' },
                        [narrow]: {
                            gridTemplateColumns: 'auto minmax(0,1fr) auto 20px',
                            fontSize: 12,
                            gap: 0.75,
                            '&:first-of-type': { border: 0 },
                            '& .summary': { gridArea: '1/1/2/4' },
                            '& .chevron': { gridArea: '1/4/3/5' },
                            '& .status': { gridArea: '2/1' },
                            '& .extra': { display: 'none' },
                        },
                    }}
                >
                    <Box className="summary">
                        <NameCell image={run.job_kind === 'oci'}>
                            <Typography component="div" variant="body2" sx={{ fontWeight: 650 }}>
                                {run.job_name}
                            </Typography>
                            <Typography component="div" variant="caption" color="text.secondary">
                                {run.job_kind === 'oci' ? 'OCI' : '文件'} ·{' '}
                                {
                                    {
                                        manual: '手动',
                                        once: '单次',
                                        interval: '固定间隔',
                                        cron: 'Cron',
                                    }[run.trigger]
                                }
                                {run.scheduled_for &&
                                    ' · 计划于 ' + formatDateTime(run.scheduled_for)}
                            </Typography>
                        </NameCell>
                    </Box>
                    <span>{formatDateTime(run.started_at)}</span>
                    <Box className="status">
                        <RunRecordChip run={run} />
                    </Box>
                    <span className="extra">{changesCell(run)}</span>
                    <span className="extra">{formatDuration(run.started_at, run.finished_at)}</span>
                    <span>{bytesCell(run)}</span>
                    <ChevronRight className="chevron" color="action" fontSize="small" />
                </ButtonBase>
            ))}
        </Paper>
    )
}
