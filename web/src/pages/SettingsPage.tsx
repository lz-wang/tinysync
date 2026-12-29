import AccountCircleRoundedIcon from '@mui/icons-material/AccountCircleRounded'
import CodeRoundedIcon from '@mui/icons-material/CodeRounded'
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined'
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined'
import ShareOutlinedIcon from '@mui/icons-material/ShareOutlined'
import { Stack, Tab, Tabs } from '@mui/material'
import { useLocation, useNavigate } from 'react-router-dom'

import { usePageTitle } from '../app/usePageTitle'
import AccountSettings from '../features/settings/AccountSettings'
import NotificationSettings from '../features/settings/NotificationSettings'
import CredentialsPage from './CredentialsPage'
import SharesPage from './SharesPage'
import TokensPage from './TokensPage'

// SettingsPage 负责帐号、通知、凭据、共享管理和开发者设置的导航。
type SettingsTab = 'account' | 'notifications' | 'credentials' | 'shares' | 'developer'

function tabFromPath(pathname: string): SettingsTab {
    if (pathname === '/settings/notifications') return 'notifications'
    if (pathname === '/settings/credentials') return 'credentials'
    if (pathname === '/settings/shares') return 'shares'
    if (pathname === '/settings/tokens') return 'developer'
    return 'account'
}

function pathFromTab(tab: SettingsTab): string {
    if (tab === 'notifications') return '/settings/notifications'
    if (tab === 'credentials') return '/settings/credentials'
    if (tab === 'shares') return '/settings/shares'
    if (tab === 'developer') return '/settings/tokens'
    return '/settings'
}

const TAB_TITLES: Record<SettingsTab, string> = {
    account: '个性化 · 设置',
    notifications: '通知 · 设置',
    credentials: '凭据 · 设置',
    shares: '共享管理 · 设置',
    developer: '开发者 · 设置',
}

export function SettingsTabs() {
    const location = useLocation()
    const navigate = useNavigate()
    const tab = tabFromPath(location.pathname)
    return (
        <Tabs
            value={tab}
            onChange={(_, value: SettingsTab) => void navigate(pathFromTab(value))}
            aria-label="设置分类"
            variant="scrollable"
            scrollButtons="auto"
            sx={{
                minWidth: 0,
                '& .MuiTab-root': { minHeight: 60, px: 1.5 },
                '& .MuiTabs-indicator': { height: 3, borderRadius: '3px 3px 0 0' },
            }}
        >
            <Tab
                icon={<AccountCircleRoundedIcon />}
                iconPosition="start"
                value="account"
                label="个性化"
            />
            <Tab
                value="notifications"
                icon={<NotificationsOutlinedIcon />}
                iconPosition="start"
                label="通知"
            />
            <Tab value="credentials" icon={<KeyOutlinedIcon />} iconPosition="start" label="凭据" />
            <Tab
                value="shares"
                icon={<ShareOutlinedIcon />}
                iconPosition="start"
                label="共享管理"
            />
            <Tab
                icon={<CodeRoundedIcon />}
                iconPosition="start"
                value="developer"
                label="开发者设置"
            />
        </Tabs>
    )
}
export default function SettingsPage() {
    const location = useLocation()
    const tab = tabFromPath(location.pathname)
    usePageTitle(TAB_TITLES[tab])
    return (
        <Stack spacing={3} sx={{ maxWidth: 1080 }}>
            {tab === 'notifications' ? (
                <NotificationSettings />
            ) : tab === 'credentials' ? (
                <CredentialsPage />
            ) : tab === 'shares' ? (
                <SharesPage />
            ) : tab === 'developer' ? (
                <TokensPage />
            ) : (
                <AccountSettings />
            )}
        </Stack>
    )
}
