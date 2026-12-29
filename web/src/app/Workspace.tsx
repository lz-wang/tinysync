import Bolt from '@mui/icons-material/BoltRounded'
import Cloud from '@mui/icons-material/CloudOutlined'
import Folder from '@mui/icons-material/FolderRounded'
import Inventory from '@mui/icons-material/Inventory2Outlined'
import Sort from '@mui/icons-material/SortRounded'
import Sync from '@mui/icons-material/SyncRounded'
import { IconButton, Menu, MenuItem, Box, Stack, Tab, Tabs, Typography } from '@mui/material'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { SettingIcon } from '../features/settings/SettingsList'

const groups = {
    '/sources': [
        ['', '文件源', Folder],
        ['registry', 'Registry', Inventory],
        ['mirror', '加速源', Bolt],
    ],
    '/files': [
        ['', '本地文件', Folder],
        ['remote', '源端文件', Cloud],
    ],
    '/images': [
        ['', '同步状态', Sync],
        ['remote', '远程镜像', Cloud],
    ],
} as const
export function WorkspaceTabs({ path }: { path: keyof typeof groups }) {
    const { search } = useLocation()
    const value = new URLSearchParams(search).get('tab')
    const items = groups[path]
    return (
        <Tabs
            aria-label="视图"
            value={items.some(([id]) => id === value) ? value : ''}
            sx={{
                minWidth: 0,
                '& .MuiTab-root': {
                    minWidth: 0,
                    px: { xs: 1, sm: 2 },
                    minHeight: 60,
                    textTransform: 'none',
                    fontSize: { xs: 13, sm: 14 },
                },
                '& svg': { display: { xs: 'none', sm: 'block' } },
            }}
        >
            {items.map(([id, label, Icon]) => (
                <Tab
                    key={id}
                    value={id}
                    component={Link}
                    to={path + (id ? '?tab=' + id : '')}
                    label={label}
                    icon={<Icon fontSize="small" />}
                    iconPosition="start"
                />
            ))}
        </Tabs>
    )
}
export function Heading({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <Stack
            direction="row"
            sx={{
                alignItems: 'center',
                gap: 0.5,
                flexWrap: 'wrap',
                '& .MuiButton-root': {
                    minWidth: 0,
                    whiteSpace: 'nowrap',
                    fontSize: { xs: 13, sm: 14 },
                    px: { xs: 1, sm: 1.5 },
                },
            }}
        >
            <Typography
                component="h2"
                sx={{
                    fontSize: { xs: 17, sm: 19 },
                    fontWeight: 650,
                    mr: 'auto',
                    overflowWrap: 'anywhere',
                    minWidth: 0,
                }}
            >
                {title}
            </Typography>
            {children}
        </Stack>
    )
}
export function NameCell({
    image,
    icon,
    children,
}: {
    image?: boolean
    icon?: ReactNode
    children: ReactNode
}) {
    return (
        <Stack
            direction="row"
            sx={{
                alignItems: 'center',
                gap: 1.5,
                '@media(max-width:360px)': { '& > span:first-child': { display: 'none' } },
            }}
        >
            <SettingIcon tone={image ? 'purple' : 'primary'}>
                {icon ?? (image ? <Inventory /> : <Folder />)}
            </SettingIcon>
            <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Box>
        </Stack>
    )
}
export function SortMenu<T extends string>({
    labels,
    current,
    direction,
    onSort,
}: {
    labels: Record<T, string>
    current: T | null
    direction: 'asc' | 'desc'
    onSort: (field: T) => void
}) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null)
    return (
        <>
            <IconButton
                aria-label="排序"
                aria-expanded={!!anchor}
                onClick={e => setAnchor(e.currentTarget)}
                sx={{ display: 'none', '@media(max-width:1174px)': { display: 'inline-flex' } }}
            >
                <Sort />
            </IconButton>
            <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
                {(Object.keys(labels) as T[]).map(field => (
                    <MenuItem
                        key={field}
                        selected={current === field}
                        onClick={() => {
                            onSort(field)
                            setAnchor(null)
                        }}
                    >
                        {labels[field]}
                        {field === current ? (direction === 'asc' ? ' ↑' : ' ↓') : ''}
                    </MenuItem>
                ))}
            </Menu>
        </>
    )
}
export const workspaceStyle = {
    fontVariantNumeric: 'tabular-nums',
    '& .MuiPaper-outlined': { borderRadius: '14px' },
    '& .MuiPaper-outlined:not(.MuiTableContainer-root)': { overflow: 'hidden' },
    '& .mobile-only': { display: 'none' },
    '& .path-end': {
        display: 'block',
        direction: 'rtl',
        textAlign: 'left',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        maxWidth: '100%',
    },
    '& .MuiTableCell-head': { fontWeight: 500 },
    '& .compact-list td.status': { whiteSpace: 'nowrap' },
    '& th': {
        bgcolor: 'action.hover',
        color: 'text.secondary',
        fontSize: 13,
        py: 1.2,
        whiteSpace: 'nowrap',
    },
    '& td': { py: 1.8, overflowWrap: 'anywhere', fontSize: 14 },
    '& tbody tr:last-child td': { borderBottom: 0 },
    '& .MuiTablePagination-toolbar': {
        borderTop: 1,
        borderColor: 'divider',
        pl: 1,
        '& .MuiTablePagination-actions': { ml: 0 },
        '& .MuiTablePagination-input': { mx: 0.5 },
    },
    '& .filters': {
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 1,
        alignItems: 'center',
        '& .MuiTextField-root': { minWidth: 0, width: 'auto', flex: { xs: 1, sm: '0 1 160px' } },
        '& .MuiTextField-root:first-child': { flex: { xs: '1 0 100%', md: '0 1 360px' } },
        '& .MuiInputBase-root': { fontSize: 14 },
    },
    '& .status .MuiChip-root, & .MuiChip-colorSuccess, & .MuiChip-colorError, & .MuiChip-colorWarning, & .MuiChip-colorInfo':
        {
            border: 0,
            bgcolor: 'transparent',
            '&:before': {
                content: '""',
                width: 7,
                height: 7,
                borderRadius: '50%',
                bgcolor: 'currentColor',
            },
            '& .MuiChip-label': { px: 0.75 },
        },
    '& .MuiChip-colorSuccess': { color: 'success.main' },
    '& .MuiChip-colorError': { color: 'error.main' },
    '& .MuiChip-colorInfo': { color: 'info.main' },
    '& .MuiChip-colorWarning': { color: 'warning.main' },
    '& .status .MuiChip-colorDefault': { color: 'text.secondary' },
    '& .MuiTableContainer-root': { containerType: 'inline-size' },
    '& .compact-list': {
        tableLayout: 'fixed',
        '& td, & th': { px: 1.25 },
        '& th:last-child': { width: 132 },
        '& th.MuiTableCell-paddingCheckbox': { width: 42 },
    },
    '@container (max-width: 870px)': {
        '& .compact-list': {
            display: 'block',
            '& tbody': { display: 'block' },
            '& thead': { display: 'none' },
            '&.batch thead': {
                display: 'block',
                '& tr': {
                    display: 'flex',
                    alignItems: 'center',
                    px: 1,
                    py: 0.5,
                    bgcolor: 'action.hover',
                    '&::after': { content: '"全选本页"', fontSize: 13, color: 'text.secondary' },
                },
                '& th:first-child': { bgcolor: 'transparent', p: 0, width: 40, border: 0 },
                '& th:not(:first-child)': { display: 'none' },
            },
            '& tbody tr': {
                display: 'grid',
                gridTemplateColumns: 'minmax(0,1fr) auto',
                alignItems: 'center',
                padding: '12px 14px',
                borderBottom: 1,
                borderColor: 'divider',
                rowGap: 0.4,
            },
            '& td': {
                border: 0,
                p: 0,
                gridColumn: 1,
                minWidth: 0,
                fontSize: 12,
                color: 'text.secondary',
                overflowWrap: 'anywhere',
            },
            '& td:not([colspan]):last-child': { gridArea: '1 / 2 / 2 / 3', alignSelf: 'start' },
            '& td[colspan]': { gridColumn: '1/-1', py: 3 },
            '& td.MuiTableCell-paddingCheckbox': { gridArea: '1 / 1', width: 34 },
            '&.batch tbody tr:has(.MuiTableCell-paddingCheckbox)': {
                gridTemplateColumns: '34px minmax(0,1fr) auto',
                '& td:not(:first-child)': { gridColumn: 2 },
                '& td:last-child': { gridColumn: 3 },
                '& td.job-route': { gridColumn: '2 / -1' },
            },
            '& td.name': { fontSize: 14, color: 'text.primary', fontWeight: 600 },
            '& .mobile-only': { display: 'block' },
            '& td:not(.name):not(:last-child):not([colspan]):not(.MuiTableCell-paddingCheckbox)': {
                pl: '48px',
                '@media(max-width:360px)': { pl: 0 },
            },
            '& tbody tr td.job-route': {
                gridColumn: '1 / -1',

                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                '& > span': {
                    maxWidth: '48%',
                    flexShrink: 0,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                },
            },
            '& .run-meta': {
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 1,
            },
            '& tbody tr:last-child': { border: 0 },
            '& td.name .MuiStack-root': { alignItems: 'flex-start' },
            '& td .MuiChip-label': { whiteSpace: 'nowrap' },
            '& td.hidden-small': { display: 'none' },
            '& td .MuiTypography-body2': { fontSize: 13 },
            '& td .MuiChip-root': { maxWidth: '100%' },
            '& td .MuiButton-root': { minWidth: 0 },
            '& td .MuiIconButton-root': { p: 0.5 },
        },
    },
}
