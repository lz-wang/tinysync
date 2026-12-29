import AccountCircleRoundedIcon from '@mui/icons-material/AccountCircleRounded'
import CodeRoundedIcon from '@mui/icons-material/CodeRounded'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined'
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined'
import { Box, Tab, Tabs, useMediaQuery } from '@mui/material'
import { useLocation, useNavigate } from 'react-router-dom'

import { usePageTitle } from '../app/usePageTitle'
import AccountSettings from '../features/settings/AccountSettings'
import NotificationSettings from '../features/settings/NotificationSettings'
import CredentialsPage from './CredentialsPage'
import SharesPage from './SharesPage'
import TokensPage from './TokensPage'

const tabs = [
    {
        path: '/settings',
        label: '个性化',
        short: '偏好',
        icon: <AccountCircleRoundedIcon />,
        page: <AccountSettings />,
    },
    {
        path: '/settings/notifications',
        label: '通知',
        short: '通知',
        icon: <NotificationsOutlinedIcon />,
        page: <NotificationSettings />,
    },
    {
        path: '/settings/credentials',
        label: 'SSH 凭据',
        short: '凭据',
        icon: <KeyOutlinedIcon />,
        page: <CredentialsPage />,
    },
    {
        path: '/settings/shares',
        label: '共享管理',
        short: '共享',
        icon: <ShareOutlinedIcon />,
        page: <SharesPage />,
    },
    {
        path: '/settings/tokens',
        label: 'API 令牌',
        short: '令牌',
        icon: <CodeRoundedIcon />,
        page: <TokensPage />,
    },
]
function useSettingsTab() {
    const { pathname } = useLocation()
    return tabs.find(item => item.path === pathname.replace(/\/$/, '')) ?? tabs[0]
}

export function SettingsTabs() {
    const navigate = useNavigate()
    const current = useSettingsTab()
    const compact = useMediaQuery('(max-width: 759px), (min-width: 900px) and (max-width: 979px)')
    return (
        <Tabs
            value={current.path}
            onChange={(_, path: string) => void navigate(path)}
            aria-label="设置分类"
            variant={compact ? 'fullWidth' : 'standard'}
            sx={{
                flex: 1,
                minWidth: 0,
                '& .MuiTab-root': {
                    minHeight: 60,
                    minWidth: 0,
                    px: compact ? 0 : 1.75,
                    py: 0,
                    fontSize: compact ? 12 : 14,
                    gap: compact ? 0.25 : 1,
                    textTransform: 'none',
                    '& svg': { fontSize: 20, m: 0 },
                    '&.Mui-focusVisible': {
                        outline: '2px solid',
                        outlineColor: 'primary.main',
                        outlineOffset: -3,
                    },
                },
                '& .MuiTabs-indicator': { height: 3, borderRadius: '3px 3px 0 0' },
            }}
        >
            {tabs.map(({ path, icon, label, short }) => (
                <Tab
                    key={path}
                    disableRipple
                    value={path}
                    icon={icon}
                    iconPosition={compact ? 'top' : 'start'}
                    aria-label={label}
                    label={compact ? short : label}
                />
            ))}
        </Tabs>
    )
}

export default function SettingsPage() {
    const tab = useSettingsTab()
    usePageTitle(tab.label + ' · 设置')
    return <Box sx={{ minWidth: 0 }}>{tab.page}</Box>
}
