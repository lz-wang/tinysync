import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined'
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined'
import MenuIcon from '@mui/icons-material/Menu'
import MenuOpenIcon from '@mui/icons-material/MenuOpen'
import SettingsRoundedIcon from '@mui/icons-material/SettingsRounded'
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined'
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import {
    AppBar,
    Avatar,
    Box,
    createTheme,
    Drawer,
    ThemeProvider,
    IconButton,
    List,
    ListItemButton,
    Toolbar,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../features/auth/AuthProvider'
import { SettingsTabs } from '../pages/SettingsPage'

const expandedWidth = 240
const collapsedWidth = 72
const sidebarIconColumnWidth = 44
const collapseKey = 'tinysync-sidebar-collapsed'
const items = [
    { to: '/', label: '概览', icon: <DashboardOutlinedIcon /> },
    { to: '/jobs', label: '同步任务', icon: <SyncOutlinedIcon /> },
    { to: '/sources', label: '同步源', icon: <StorageOutlinedIcon /> },
    { to: '/images', label: '镜像管理', icon: <Inventory2OutlinedIcon /> },
    { to: '/files', label: '文件管理', icon: <FolderOutlinedIcon /> },
    { to: '/history', label: '执行历史', icon: <HistoryOutlinedIcon /> },
]
const settings = { to: '/settings', label: '设置' }
const panelEasing = 'cubic-bezier(.32,.72,0,1)'

function Navigation({
    compact,
    current,
    go,
}: {
    compact: boolean
    current: string
    go: (to: string) => void
}) {
    const { avatar, username } = useAuth()
    const isSettings = current === settings.to
    const previousRoute = useRef(current)
    const pill = useRef<HTMLDivElement>(null)
    const selected = useRef<HTMLDivElement>(null)
    const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
    const theme = useTheme()
    const desktop = useMediaQuery(theme.breakpoints.up('md'))

    const rowSx = {
        flex: '0 0 48px',
        borderRadius: '10px',
        px: 0,
        overflow: 'hidden',
        color: 'text.secondary',
    }
    const iconSx = {
        width: sidebarIconColumnWidth,
        flexShrink: 0,
        display: 'grid',
        placeItems: 'center',
    }
    const labelSx = {
        maxWidth: compact ? 0 : expandedWidth - collapsedWidth,
        opacity: compact ? 0 : 1,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        fontWeight: 500,
        transition: reduce ? 'none' : theme.transitions.create(['max-width', 'opacity']),
    }

    useLayoutEffect(() => {
        const marker = pill.current
        const button = selected.current
        const list = marker?.parentElement
        if (!marker || !button || !list) {
            previousRoute.current = current
            return
        }
        // 先读动画当前帧，快速切换时从当前位置接续。窗口变化只校正落点。
        const align = (animate: boolean) => {
            const previous = marker.getBoundingClientRect().top
            marker.getAnimations?.().forEach(animation => {
                animation.cancel()
            })
            marker.style.top = `${button.offsetTop}px`
            const delta = previous - marker.getBoundingClientRect().top
            if (!animate || !delta || !marker.animate) return
            const keyboard = button.matches(':focus-visible')
            marker.animate(
                reduce
                    ? [{ opacity: 0 }, { opacity: 1 }]
                    : [
                          { transform: `translateY(${delta}px)` },
                          { transform: `translateY(${delta * 0.5}px) scale(.86,1.15)` },
                          { transform: 'none' },
                      ],
                {
                    duration: reduce ? 150 : keyboard ? 180 : desktop ? 280 : 420,
                    easing: 'ease-in-out',
                },
            )
        }
        align(previousRoute.current !== settings.to && previousRoute.current !== current)
        previousRoute.current = current
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() => {
            if (marker.offsetTop !== button.offsetTop) align(false)
        })
        observer.observe(list)
        return () => observer.disconnect()
    }, [current, desktop, reduce])

    return (
        <>
            <List
                component="div"
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    flex: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    px: 1.5,
                    pt: 1,
                    gap: 0.5,
                }}
            >
                <Box
                    ref={pill}
                    aria-hidden
                    sx={{
                        position: 'absolute',
                        display: isSettings ? 'none' : 'block',
                        left: 12,
                        right: 12,
                        height: 48,
                        borderRadius: '10px',
                        bgcolor: theme.palette.mode === 'dark' ? '#1e3763' : '#d8e7ff',
                        pointerEvents: 'none',
                    }}
                />
                {items.map(item => {
                    const active = current === item.to
                    return (
                        <Tooltip key={item.to} title={compact ? item.label : ''} placement="right">
                            <ListItemButton
                                ref={active ? selected : undefined}
                                aria-label={item.label}
                                aria-current={active ? 'page' : undefined}
                                onClick={() => go(item.to)}
                                sx={{
                                    ...rowSx,
                                    color: active ? 'primary.main' : 'text.secondary',
                                }}
                            >
                                <Box sx={iconSx}>{item.icon}</Box>
                                <Typography
                                    variant="body2"
                                    sx={{ ...labelSx, fontWeight: active ? 700 : 500 }}
                                >
                                    {item.label}
                                </Typography>
                            </ListItemButton>
                        </Tooltip>
                    )
                })}
            </List>
            <Box
                sx={{ flexShrink: 0, px: 1.5, pt: 1, pb: 'max(8px, env(safe-area-inset-bottom))' }}
            >
                <Tooltip title={compact ? '偏好设置' : ''} placement="right">
                    <ListItemButton
                        aria-label={`${username} 的偏好设置`}
                        aria-current={isSettings ? 'page' : undefined}
                        selected={isSettings && !compact}
                        onClick={() => go(settings.to)}
                        sx={{
                            ...rowSx,
                            minHeight: 48,
                            borderRadius: 1.5,
                            '&:not(.Mui-selected):hover, &:not(.Mui-selected).Mui-focusVisible': {
                                bgcolor: 'transparent',
                            },
                            '&.Mui-focusVisible': {
                                outline: '2px solid',
                                outlineColor: 'primary.main',
                                outlineOffset: -2,
                            },
                        }}
                    >
                        <Box sx={iconSx}>
                            <Avatar
                                src={avatar || undefined}
                                sx={{
                                    width: 28,
                                    height: 28,
                                    outline: isSettings && compact ? '2px solid' : 'none',
                                    outlineColor: 'primary.main',
                                    outlineOffset: 3,
                                    bgcolor: 'primary.main',
                                    color: 'primary.contrastText',
                                    fontSize: 14,
                                }}
                            >
                                {username.charAt(0).toUpperCase()}
                            </Avatar>
                        </Box>
                        <Box
                            sx={{
                                ...labelSx,
                                flex: 1,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                pr: compact ? 0 : 1.5,
                            }}
                        >
                            <Typography noWrap variant="body2" sx={{ fontWeight: 600 }}>
                                {username}
                            </Typography>
                            <SettingsRoundedIcon
                                fontSize="small"
                                color={isSettings ? 'primary' : 'action'}
                            />
                        </Box>
                    </ListItemButton>
                </Tooltip>
            </Box>
        </>
    )
}

export default function AppShell() {
    const theme = useTheme()
    const desktop = useMediaQuery(theme.breakpoints.up('md'))
    const location = useLocation()
    const navigate = useNavigate()
    const [mobileOpen, setMobileOpen] = useState(false)
    // 切到桌面断点时收起移动端抽屉：渲染期对齐，避免 effect 级联渲染。
    const [prevDesktop, setPrevDesktop] = useState(desktop)
    if (desktop !== prevDesktop) {
        setPrevDesktop(desktop)
        if (desktop) setMobileOpen(false)
    }
    const [collapsed, setCollapsed] = useState(
        () => window.localStorage.getItem(collapseKey) === '1',
    )
    const width = collapsed ? collapsedWidth : expandedWidth
    const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
    const drawerTransition = desktop && !reduce ? theme.transitions.create('width') : 'none'
    const toggle = () => {
        window.localStorage.setItem(collapseKey, collapsed ? '0' : '1')
        setCollapsed(!collapsed)
    }
    const go = (to: string) => {
        void navigate(to)
        setMobileOpen(false)
    }
    const current =
        [settings, ...items].find(
            item => item.to !== '/' && location.pathname.startsWith(item.to),
        ) ?? items[0]
    const personal = location.pathname === settings.to || location.pathname === settings.to + '/'
    const pageTheme = useMemo(() => {
        if (!personal) return theme
        const mode = theme.palette.mode
        const dark = mode === 'dark'
        return createTheme({
            motion: { reducedMotion: 'system' },
            palette: {
                mode,
                primary: { main: dark ? '#90caf9' : '#2196f3' },
                background: dark
                    ? { default: '#0f0f10', paper: '#1b1b1d' }
                    : { default: '#f5f7fa', paper: '#fff' },
            },
            shape: { borderRadius: 8 },
            typography: { fontFamily: theme.typography.fontFamily },
            components: { MuiButton: { defaultProps: { disableElevation: true } } },
        })
    }, [personal, theme])
    const sidebar = (permanent: boolean) => {
        const compact = permanent && collapsed
        return (
            <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                {permanent && (
                    <Toolbar disableGutters sx={{ minHeight: '60px !important', flexShrink: 0 }}>
                        <Box sx={{ width: collapsedWidth, display: 'grid', placeItems: 'center' }}>
                            <Tooltip title={compact ? '展开侧边栏' : '折叠侧边栏'}>
                                <IconButton
                                    onClick={toggle}
                                    aria-label={compact ? '展开侧边栏' : '折叠侧边栏'}
                                    aria-pressed={compact}
                                >
                                    {compact ? <MenuIcon /> : <MenuOpenIcon />}
                                </IconButton>
                            </Tooltip>
                        </Box>
                    </Toolbar>
                )}
                <Navigation current={current.to} compact={compact} go={go} />
            </Box>
        )
    }
    return (
        <ThemeProvider theme={pageTheme}>
            <Box
                sx={{
                    display: 'flex',
                    minHeight: '100vh',
                    bgcolor: 'background.default',
                    color: 'text.primary',
                }}
            >
                <AppBar
                    position="fixed"
                    color="transparent"
                    elevation={0}
                    sx={{
                        width: desktop ? `calc(100% - ${width}px)` : '100%',
                        transition: drawerTransition,
                        borderBottom: 1,
                        borderColor: 'divider',
                        bgcolor: current === settings ? 'background.paper' : 'background.default',
                    }}
                >
                    <Toolbar
                        sx={{
                            minHeight: '60px !important',
                            px: current === settings ? { xs: 2, md: 4 } : undefined,
                        }}
                    >
                        <IconButton
                            aria-label="打开导航"
                            onClick={() => setMobileOpen(true)}
                            sx={{ display: { md: 'none' }, mr: 1 }}
                        >
                            <MenuIcon />
                        </IconButton>
                        {current === settings ? (
                            <SettingsTabs />
                        ) : (
                            <>
                                <Typography variant="h6" sx={{ fontWeight: 700, flex: 1 }}>
                                    {current.label}
                                </Typography>
                                <Box id="overview-health" sx={{ mr: 1 }} />
                            </>
                        )}
                    </Toolbar>
                </AppBar>
                <Box
                    component="nav"
                    sx={{ width: desktop ? width : 0, transition: drawerTransition, flexShrink: 0 }}
                >
                    <Drawer
                        variant="temporary"
                        open={mobileOpen && !desktop}
                        transitionDuration={reduce ? 0 : 390}
                        slotProps={{ transition: { easing: panelEasing } }}
                        onClose={() => setMobileOpen(false)}
                        sx={{
                            display: { md: 'none' },
                            '& .MuiDrawer-paper': {
                                width: expandedWidth,
                                borderRadius: '0 24px 24px 0',
                            },
                        }}
                    >
                        {sidebar(false)}
                    </Drawer>
                    <Drawer
                        variant="permanent"
                        sx={{
                            display: { xs: 'none', md: 'block' },
                            '& .MuiDrawer-paper': {
                                bgcolor: theme =>
                                    theme.palette.mode === 'dark' && !personal
                                        ? '#101827'
                                        : 'background.paper',
                                width,
                                transition: drawerTransition,
                                boxSizing: 'border-box',
                                overflowX: 'hidden',
                            },
                        }}
                    >
                        {sidebar(true)}
                    </Drawer>
                </Box>
                <Box
                    component="main"
                    sx={{ flexGrow: 1, minWidth: 0, pt: '60px', overflowX: 'clip' }}
                >
                    <Box
                        sx={{
                            maxWidth: 1440,
                            mx: 'auto',
                            p: { xs: 2, md: current === settings ? 4 : 3 },
                        }}
                    >
                        <Outlet />
                    </Box>
                </Box>
            </Box>
        </ThemeProvider>
    )
}
