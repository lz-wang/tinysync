import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import MoreHorizRoundedIcon from '@mui/icons-material/MoreHorizRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import {
    alpha,
    Box,
    Button,
    DialogActions,
    DialogContent,
    IconButton,
    InputAdornment,
    MenuItem,
    Paper,
    Stack,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material'
import { type ReactNode, useState } from 'react'

import ActionMenu from '../../app/ActionMenu'
import AppDialog from '../../app/AppDialog'

export const narrow = '@media (max-width: 759px), (min-width: 900px) and (max-width: 1059px)'

export function SettingsTitle({
    title,
    description,
    actions,
}: {
    title: string
    description: string
    actions?: ReactNode
}) {
    return (
        <Box
            sx={{
                display: 'grid',
                alignItems: 'center',
                gridTemplateColumns: '1fr auto',
                gap: 0.75,
                mb: 3,
                '& .MuiButton-root': {
                    whiteSpace: 'nowrap',
                    minWidth: 0,
                    minHeight: 36,
                    px: { xs: 1, sm: 1.75 },
                    fontSize: { xs: 13, sm: 14 },
                },
            }}
        >
            <Typography
                component="h1"
                sx={{ fontSize: { xs: 21, sm: 25 }, fontWeight: 650, lineHeight: 1.4 }}
            >
                {title}
            </Typography>
            {actions && (
                <Stack
                    direction="row"
                    sx={{
                        gap: 0.5,
                        gridColumn: 2,
                        gridRow: '1 / 3',
                        [narrow]: { gridRow: 1 },
                        '@media (max-width:380px)': {
                            gridRow: 3,
                            gridColumn: '1 / -1',
                            justifyContent: 'flex-end',
                        },
                    }}
                >
                    {actions}
                </Stack>
            )}
            <Typography
                variant="body2"
                color="text.secondary"
                sx={{ gridColumn: 1, [narrow]: { gridColumn: '1 / -1', fontSize: 13 } }}
            >
                {description}
            </Typography>
        </Box>
    )
}

export function SettingIcon({
    children,
    tone = 'primary',
}: {
    children: ReactNode
    tone?: 'primary' | 'success' | 'purple'
}) {
    return (
        <Box
            component="span"
            sx={theme => {
                const color =
                    tone === 'purple'
                        ? theme.palette.mode === 'dark'
                            ? '#b7a1f9'
                            : '#7655c4'
                        : theme.palette[tone].main
                return {
                    display: 'grid',
                    placeItems: 'center',
                    width: 36,
                    height: 36,
                    borderRadius: 1.25,
                    flexShrink: 0,
                    color,
                    bgcolor: alpha(color, 0.12),
                    '& svg': { fontSize: 21 },
                }
            }}
        >
            {children}
        </Box>
    )
}

export function EmptySettings({
    icon,
    title,
    description,
    action,
}: {
    icon: ReactNode
    title: string
    description: string
    action: ReactNode
}) {
    return (
        <Paper variant="outlined" sx={{ p: 2, py: 7, borderRadius: 1.75 }}>
            <Stack sx={{ alignItems: 'center', gap: 1.5, textAlign: 'center' }}>
                <SettingIcon>{icon}</SettingIcon>
                <Typography component="h2" sx={{ fontSize: 18, fontWeight: 600 }}>
                    {title}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                    {description}
                </Typography>
                {action}
            </Stack>
        </Paper>
    )
}

export function ListTools({
    query,
    onQuery,
    placeholder,
    count,
    children,
}: {
    query: string
    onQuery: (s: string) => void
    placeholder: string
    count: number
    children: ReactNode
}) {
    return (
        <Stack
            direction="row"
            sx={{
                gap: 1.25,
                flexWrap: 'wrap',
                alignItems: 'center',
                mb: 2,
                '& .MuiTextField-root': { minWidth: 124, [narrow]: { flex: 1, minWidth: 0 } },
                '& .MuiInputBase-root': { fontSize: 14, bgcolor: 'background.paper' },
            }}
        >
            <TextField
                type="search"
                size="small"
                placeholder={placeholder}
                value={query}
                onChange={e => onQuery(e.target.value)}
                sx={{
                    flex: 1,
                    maxWidth: 380,
                    [narrow]: { '&&': { flex: '1 0 100%', maxWidth: 'none' } },
                }}
                slotProps={{
                    htmlInput: { 'aria-label': placeholder },
                    input: {
                        startAdornment: (
                            <InputAdornment position="start">
                                <SearchRoundedIcon fontSize="small" />
                            </InputAdornment>
                        ),
                    },
                }}
            />
            {children}
            <Typography
                variant="body2"
                color="text.secondary"
                sx={{ ml: 'auto', fontSize: 13, [narrow]: { display: 'none' } }}
            >
                共 {count} 条
            </Typography>
        </Stack>
    )
}

export function SettingsList({
    columns,
    labels,
    children,
    note,
    footer,
}: {
    columns: string
    labels: ReactNode[]
    children: ReactNode[]
    note: string
    footer?: ReactNode
}) {
    return (
        <>
            <Paper
                variant="outlined"
                sx={{
                    borderRadius: 1.75,
                    overflow: 'hidden',
                    fontSize: 14,
                    '& .settings-row': {
                        display: 'grid',
                        gridTemplateColumns: columns,
                        gap: 1.5,
                        alignItems: 'center',
                        px: { xs: 1.5, lg: 3 },
                        py: 2.25,
                        '& > *': { minWidth: 0 },

                        '&:hover': { bgcolor: 'action.hover' },
                    },
                    '& .settings-row + .settings-row': { borderTop: 1, borderColor: 'divider' },
                    '& .settings-labels': {
                        py: 1.5,
                        fontSize: 13,
                        color: 'text.secondary',
                        bgcolor: theme => alpha(theme.palette.text.primary, 0.035),
                        '& > :last-child': { textAlign: 'right' },
                    },
                    '& .settings-meta': { display: 'contents' },
                    [narrow]: {
                        '& .settings-row': {
                            gridTemplateColumns: 'minmax(0, 1fr) auto',
                            gap: 1,
                            py: 1.75,
                        },
                        '& .settings-labels': { display: 'none' },
                        '& .settings-meta': {
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'center',
                            gap: 1.25,
                            pl: 6,
                            gridColumn: '1 / -1',
                            fontSize: 12,
                            color: 'text.secondary',
                        },
                        '& .settings-actions': { gridColumn: 2, gridRow: 1 },
                    },
                }}
            >
                <Box className="settings-row settings-labels">
                    {labels.map((label, i) => (
                        <Box key={i}>{label}</Box>
                    ))}
                </Box>
                {children.length ? (
                    children
                ) : (
                    <Typography sx={{ p: 4, textAlign: 'center' }} color="text.secondary">
                        没有匹配项，请调整筛选条件。
                    </Typography>
                )}
                {footer}
            </Paper>
            <Stack
                direction="row"
                sx={{
                    alignItems: 'flex-start',
                    color: 'text.secondary',
                    fontSize: 13,
                    mt: 2,
                    gap: 1,
                }}
            >
                <InfoOutlinedIcon sx={{ fontSize: 17, mt: 0.2 }} />
                {note}
            </Stack>
        </>
    )
}

export function SettingsRow({
    icon,
    title,
    detail,
    children,
    actions,
    mono = true,
}: {
    icon: ReactNode
    title: ReactNode
    detail: string
    children: ReactNode
    actions: ReactNode
    mono?: boolean
}) {
    return (
        <Box className="settings-row">
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
                {icon}
                <Box sx={{ minWidth: 0 }}>
                    <Typography
                        component="div"
                        sx={{ fontWeight: 600, fontSize: 15, overflowWrap: 'anywhere' }}
                    >
                        {title}
                    </Typography>
                    <Tooltip title={detail} enterTouchDelay={250}>
                        <Typography
                            noWrap
                            sx={{
                                direction: mono ? 'ltr' : 'rtl',
                                textAlign: 'left',
                                fontFamily: mono ? 'monospace' : 'inherit',
                                fontSize: mono ? 12 : 13,
                                mt: 0.25,
                                color: 'text.secondary',
                            }}
                        >
                            <bdi dir="ltr">{detail}</bdi>
                        </Typography>
                    </Tooltip>
                </Box>
            </Stack>
            <Box className="settings-meta">{children}</Box>
            <Stack
                className="settings-actions"
                direction="row"
                sx={{
                    justifyContent: 'flex-end',
                    '& .MuiIconButton-root': { p: 1 },
                    '& svg': { fontSize: 20 },
                }}
            >
                {actions}
            </Stack>
        </Box>
    )
}

export function SettingStatus({ label, color }: { label: string; color: string }) {
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                gap: 0.8,
                alignItems: 'center',
                color,
                fontSize: 13,
                whiteSpace: 'nowrap',
                '&:before': {
                    content: '""',
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    bgcolor: 'currentColor',
                },
            }}
        >
            {label}
        </Box>
    )
}

export function RowMenu({
    name,
    items,
    details,
}: {
    name: string
    items: { label: string; action: () => void; danger?: boolean; disabled?: boolean }[]
    details?: ReactNode
}) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null)
    const [open, setOpen] = useState(false)
    return (
        <>
            <IconButton
                aria-label={`更多操作 ${name}`}
                aria-haspopup="menu"
                aria-expanded={!!anchor}
                onClick={event => setAnchor(event.currentTarget)}
            >
                <MoreHorizRoundedIcon />
            </IconButton>
            <ActionMenu name={name} anchor={anchor} onClose={() => setAnchor(null)}>
                {details && (
                    <MenuItem
                        onClick={() => {
                            setAnchor(null)
                            setOpen(true)
                        }}
                    >
                        查看详情
                    </MenuItem>
                )}
                {items.map(({ label, action, danger, disabled }) => (
                    <MenuItem
                        key={label}
                        disabled={disabled}
                        sx={{ color: danger ? 'error.main' : undefined }}
                        onClick={() => {
                            setAnchor(null)
                            action()
                        }}
                    >
                        {label}
                    </MenuItem>
                ))}
            </ActionMenu>
            {details && open && (
                <AppDialog
                    title={name}
                    icon={InfoOutlinedIcon}
                    open
                    onClose={() => setOpen(false)}
                    fullWidth
                    maxWidth="xs"
                    sx={{ overflowWrap: 'anywhere' }}
                >
                    <DialogContent>
                        <Stack spacing={1.5}>{details}</Stack>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setOpen(false)}>关闭</Button>
                    </DialogActions>
                </AppDialog>
            )}
        </>
    )
}
