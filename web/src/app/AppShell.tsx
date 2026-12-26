import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined'
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined'
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined'
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined'
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined'
import MenuIcon from '@mui/icons-material/Menu'
import MenuOpenIcon from '@mui/icons-material/MenuOpen'
import SettingsBrightnessOutlinedIcon from '@mui/icons-material/SettingsBrightnessOutlined'
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined'
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined'
import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import {
    AppBar,
    Avatar,
    Box,
    Drawer,
    IconButton,
    List,
    ListItemButton,
    Menu,
    MenuItem,
    Toolbar,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material'
import { useLayoutEffect, useRef, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useAuth } from '../features/auth/AuthProvider'
import { type ThemePreference, useColorMode } from './providers'

const expandedWidth = 216
const collapsedWidth = 64
const sidebarIconColumnWidth = 48
const collapseKey = 'tinysync-sidebar-collapsed'
// items 是一级导航（计划 §6 的七项目标，设置固定在侧栏底部）：凭据与
// 共享管理降级为设置页 tabs（R37），不再占用一级导航。
const items = [
    { to: '/', label: '概览', icon: <DashboardOutlinedIcon /> },
    { to: '/jobs', label: '同步任务', icon: <SyncOutlinedIcon /> },
    { to: '/sources', label: '同步源', icon: <StorageOutlinedIcon /> },
    { to: '/images', label: '镜像管理', icon: <Inventory2OutlinedIcon /> },
    { to: '/files', label: '文件管理', icon: <FolderOutlinedIcon /> },
    { to: '/history', label: '执行历史', icon: <HistoryOutlinedIcon /> },
    { to: '/settings', label: '设置', icon: <SettingsOutlinedIcon /> },
]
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
    const previousRoute = useRef(current)
    const pill = useRef<HTMLDivElement>(null)
    const selected = useRef<HTMLDivElement>(null)
    const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
    const theme = useTheme()
    const desktop = useMediaQuery(theme.breakpoints.up('md'))

    useLayoutEffect(() => {
        const marker = pill.current
        const button = selected.current
        const list = marker?.parentElement
        if (!marker || !button || !list) return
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
        align(previousRoute.current !== current)
        previousRoute.current = current
        if (typeof ResizeObserver === 'undefined') return
        const observer = new ResizeObserver(() => {
            if (marker.offsetTop !== button.offsetTop) align(false)
        })
        observer.observe(list)
        return () => observer.disconnect()
    }, [current, desktop, reduce])

    return (
        <List
            component="div"
            sx={{ display: 'flex', flexDirection: 'column', flex: 1, px: 1, py: 1.5, gap: 0.5 }}
        >
            <Box
                ref={pill}
                aria-hidden
                sx={{
                    position: 'absolute',
                    left: 8,
                    right: 8,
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
                                flex: '0 0 48px',
                                borderRadius: '10px',
                                mt: item.to === '/settings' ? 'auto' : 0,
                                px: 0,
                                overflow: 'hidden',
                                color: active ? 'primary.main' : 'text.secondary',
                            }}
                        >
                            <Box
                                sx={{
                                    width: sidebarIconColumnWidth,
                                    flexShrink: 0,
                                    display: 'grid',
                                    placeItems: 'center',
                                }}
                            >
                                {item.icon}
                            </Box>
                            <Typography
                                variant="body2"
                                sx={{
                                    fontWeight: active ? 700 : 500,
                                    whiteSpace: 'nowrap',
                                    opacity: compact ? 0 : 1,
                                    transition: reduce ? 'none' : 'opacity 150ms',
                                }}
                            >
                                {item.label}
                            </Typography>
                        </ListItemButton>
                    </Tooltip>
                )
            })}
        </List>
    )
}

function ThemeIcon({ preference }: { preference: ThemePreference }) {
    if (preference === 'light') return <LightModeOutlinedIcon fontSize="small" />
    if (preference === 'dark') return <DarkModeOutlinedIcon fontSize="small" />
    return <SettingsBrightnessOutlinedIcon fontSize="small" />
}
export default function AppShell() {
    const theme = useTheme()
    const desktop = useMediaQuery(theme.breakpoints.up('md'))
    const location = useLocation()
    const navigate = useNavigate()
    const auth = useAuth()
    const { preference, setPreference } = useColorMode()
    const [mobileOpen, setMobileOpen] = useState(false)
    // 切到桌面断点时收起移动端抽屉：渲染期对齐，避免 effect 级联渲染。
    const [prevDesktop, setPrevDesktop] = useState(desktop)
    if (desktop !== prevDesktop) {
        setPrevDesktop(desktop)
        if (desktop) setMobileOpen(false)
    }
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null)
    const [collapsed, setCollapsed] = useState(
        () => window.localStorage.getItem(collapseKey) === '1',
    )
    const width = collapsed ? collapsedWidth : expandedWidth
    const reduce = useMediaQuery('(prefers-reduced-motion: reduce)')
    const content = useRef<HTMLDivElement>(null)
    const previousLeft = useRef<number | null>(null)
    const toggle = () => {
        previousLeft.current = content.current?.getBoundingClientRect().left ?? null
        window.localStorage.setItem(collapseKey, collapsed ? '0' : '1')
        setCollapsed(!collapsed)
    }
    useLayoutEffect(() => {
        const node = content.current
        if (!node || previousLeft.current === null) return
        node.getAnimations?.().forEach(animation => {
            animation.cancel()
        })
        const delta = previousLeft.current - node.getBoundingClientRect().left
        previousLeft.current = null
        if (!reduce)
            node.animate?.([{ transform: `translateX(${delta}px)` }, { transform: 'none' }], {
                duration: collapsed ? 220 : 260,
                easing: panelEasing,
            })
    }, [collapsed, reduce])
    const go = (to: string) => {
        void navigate(to)
        setMobileOpen(false)
    }
    const signOut = async () => {
        setMenuAnchor(null)
        await auth.logout()
        void navigate('/login', { replace: true })
    }
    const current =
        items.find(item => item.to !== '/' && location.pathname.startsWith(item.to)) ?? items[0]
    const sidebar = (permanent: boolean) => {
        const compact = permanent && collapsed
        return (
            <Box sx={{ minHeight: '100%', display: 'flex', flexDirection: 'column' }}>
                <Toolbar disableGutters sx={{ minHeight: '60px !important', flexShrink: 0 }}>
                    <Box sx={{ width: collapsedWidth, display: 'grid', placeItems: 'center' }}>
                        {permanent ? (
                            <Tooltip title={compact ? '展开侧边栏' : '折叠侧边栏'}>
                                <IconButton
                                    onClick={toggle}
                                    aria-label={compact ? '展开侧边栏' : '折叠侧边栏'}
                                    aria-pressed={compact}
                                >
                                    {compact ? <MenuIcon /> : <MenuOpenIcon />}
                                </IconButton>
                            </Tooltip>
                        ) : (
                            <SyncOutlinedIcon color="primary" />
                        )}
                    </Box>
                    {!compact && (
                        <Typography variant="h6" sx={{ fontWeight: 700, letterSpacing: '-.03em' }}>
                            {permanent && (
                                <SyncOutlinedIcon
                                    sx={{ mr: 1, verticalAlign: 'middle', color: 'primary.main' }}
                                />
                            )}
                            TinySync
                        </Typography>
                    )}
                </Toolbar>
                <Navigation current={current.to} compact={compact} go={go} />
            </Box>
        )
    }
    return (
        <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
            <AppBar
                position="fixed"
                color="transparent"
                elevation={0}
                sx={{
                    width: desktop ? `calc(100% - ${width}px)` : '100%',
                    ml: desktop ? `${width}px` : 0,
                    borderBottom: 1,
                    borderColor: 'divider',
                    bgcolor: 'background.default',
                }}
            >
                <Toolbar sx={{ minHeight: '60px !important' }}>
                    <IconButton
                        aria-label="打开导航"
                        onClick={() => setMobileOpen(true)}
                        sx={{ display: { md: 'none' }, mr: 1 }}
                    >
                        <MenuIcon />
                    </IconButton>
                    <Typography variant="h6" sx={{ fontWeight: 700, flex: 1 }}>
                        {current.label}
                    </Typography>
                    <Box id="overview-health" sx={{ mr: 1 }} />
                    <IconButton
                        aria-label="用户菜单"
                        aria-haspopup="menu"
                        aria-expanded={Boolean(menuAnchor)}
                        onClick={event => setMenuAnchor(event.currentTarget)}
                    >
                        <Avatar
                            src={auth.avatar || undefined}
                            sx={{ width: 32, height: 32, bgcolor: 'primary.main' }}
                        >
                            A
                        </Avatar>
                    </IconButton>
                </Toolbar>
            </AppBar>
            <Box component="nav" sx={{ width: desktop ? width : 0, flexShrink: 0 }}>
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
                                theme.palette.mode === 'dark' ? '#101827' : 'background.paper',
                            width,
                            boxSizing: 'border-box',
                            overflowX: 'hidden',
                        },
                    }}
                >
                    {sidebar(true)}
                </Drawer>
            </Box>
            <Box component="main" sx={{ flexGrow: 1, minWidth: 0, pt: '60px', overflowX: 'clip' }}>
                <Box ref={content} sx={{ maxWidth: 1440, mx: 'auto', p: { xs: 2, md: 3 } }}>
                    <Outlet />
                </Box>
            </Box>
            <Menu
                anchorEl={menuAnchor}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                transitionDuration={reduce ? 0 : desktop ? 260 : 390}
                slotProps={{
                    transition: { easing: panelEasing },
                    paper: { sx: { mt: 0.5, minWidth: 184 } },
                    list: {
                        sx: {
                            px: 1,
                            '& .MuiMenuItem-root': { borderRadius: 1, minHeight: 44 },
                            '@media (prefers-reduced-motion: no-preference)': {
                                '@keyframes menuReveal': {
                                    from: { opacity: 0 },
                                    to: { opacity: 1 },
                                },
                                '& .MuiMenuItem-root': {
                                    animation: 'menuReveal 110ms ease-out backwards',
                                    animationDelay: desktop ? '130ms' : '195ms',
                                },
                                '& .MuiMenuItem-root:nth-of-type(2)': {
                                    animationDelay: desktop ? '155ms' : '220ms',
                                },
                                '& .MuiMenuItem-root:nth-of-type(3)': {
                                    animationDelay: desktop ? '180ms' : '245ms',
                                },
                            },
                        },
                    },
                }}
                open={Boolean(menuAnchor)}
                onClose={() => setMenuAnchor(null)}
            >
                <MenuItem
                    onClick={() => {
                        setMenuAnchor(null)
                        go('/settings')
                    }}
                >
                    <SettingsOutlinedIcon fontSize="small" sx={{ mr: 1.5 }} />
                    用户设置
                </MenuItem>
                <MenuItem
                    onClick={() =>
                        setPreference(
                            preference === 'system'
                                ? 'light'
                                : preference === 'light'
                                  ? 'dark'
                                  : 'system',
                        )
                    }
                >
                    <ThemeIcon preference={preference} />
                    <Typography sx={{ ml: 1.5 }}>
                        {preference === 'system'
                            ? '自动主题'
                            : preference === 'light'
                              ? '亮色主题'
                              : '暗色主题'}
                    </Typography>
                </MenuItem>
                <MenuItem onClick={() => void signOut()}>
                    <LogoutOutlinedIcon fontSize="small" sx={{ mr: 1.5 }} />
                    登出
                </MenuItem>
            </Menu>
        </Box>
    )
}
