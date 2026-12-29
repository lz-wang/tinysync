import ChannelIcon from '@mui/icons-material/MailOutlineRounded'
import { Button, Chip, Stack, Typography, MenuItem, TextField } from '@mui/material'
import { useState } from 'react'

import type { EmailSettingsPatch, EmailSettingsResponse, NotificationSecurity } from '../../api'
import SecretField from '../sources/SecretField'
import { NotificationChannel, type ChannelControls } from './NotificationChannel'

// EmailSettings 是 SMTP 邮件渠道配置卡：none / starttls / tls 三种
// 安全模式，收件人按逗号分隔输入；password 三态同 Pushover。
export default function EmailSettings({
    settings,
    onSave,
    ...controls
}: ChannelControls & {
    settings: EmailSettingsResponse
    onSave: (patch: EmailSettingsPatch) => void
}) {
    const [enabled, setEnabled] = useState(settings.enabled)
    const [host, setHost] = useState(settings.host)
    const [port, setPort] = useState(String(settings.port))
    const [security, setSecurity] = useState<NotificationSecurity>(settings.security)
    const [username, setUsername] = useState(settings.username)
    const [from, setFrom] = useState(settings.from)
    const [to, setTo] = useState(settings.to.join(', '))
    const [password, setPassword] = useState('')
    const [clearPassword, setClearPassword] = useState(false)

    // 保存成功后 settings 刷新：表单回到「已保存」态。渲染期对齐
    // settings 变化，避免 effect 级联渲染。
    const [prevSettings, setPrevSettings] = useState(settings)
    if (settings !== prevSettings) {
        setPrevSettings(settings)
        setEnabled(settings.enabled)
        setHost(settings.host)
        setPort(String(settings.port))
        setSecurity(settings.security)
        setUsername(settings.username)
        setFrom(settings.from)
        setTo(settings.to.join(', '))
        setPassword('')
        setClearPassword(false)
    }

    const portNumber = Number.parseInt(port, 10)
    const portValid = Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= 65535

    const dirty =
        enabled !== settings.enabled ||
        host !== settings.host ||
        portNumber !== settings.port ||
        security !== settings.security ||
        username !== settings.username ||
        from !== settings.from ||
        to !== settings.to.join(', ') ||
        password !== '' ||
        clearPassword !== false

    const save = () => {
        const patch: EmailSettingsPatch = {
            enabled,
            host,
            port: portNumber,
            security,
            username,
            from,
            to: to
                .split(/[,，]/)
                .map(item => item.trim())
                .filter(item => item !== ''),
        }
        if (clearPassword) patch.clear_password = true
        else if (password !== '') patch.password = password
        onSave(patch)
    }

    return (
        <NotificationChannel
            {...controls}
            name="邮件"
            configured={!!settings.host && !!settings.from && settings.to.length > 0}
            description={settings.to.join('、') || '通过 SMTP 发送任务摘要'}
            valid={portValid}
            icon={<ChannelIcon />}
            enabled={enabled}
            onEnabled={setEnabled}
            dirty={dirty}
            save={save}
        >
            <TextField
                label="SMTP 服务器"
                value={host}
                onChange={event => setHost(event.target.value)}
            />
            <TextField
                label="端口"
                value={port}
                error={!portValid}
                helperText={!portValid ? '1–65535' : undefined}
                onChange={event => setPort(event.target.value.replace(/[^0-9]/g, ''))}
                sx={{ '&&': { gridColumn: { xs: 'span 2', sm: 'span 1' } } }}
            />
            <TextField
                select
                label="连接安全"
                value={security}
                onChange={event => setSecurity(event.target.value as NotificationSecurity)}
                sx={{ '&&': { gridColumn: { xs: 'span 4', sm: 'span 2' } } }}
            >
                <MenuItem value="none">无加密</MenuItem>
                <MenuItem value="starttls">STARTTLS</MenuItem>
                <MenuItem value="tls">TLS</MenuItem>
            </TextField>
            <TextField
                label="用户名"
                value={username}
                onChange={event => setUsername(event.target.value)}
                helperText="匿名 SMTP 可留空"
            />
            <SecretField
                label="密码"
                value={password}
                dirty={password !== ''}
                cleared={false}
                chip={
                    clearPassword ? (
                        <Chip
                            label="保存后将删除"
                            size="small"
                            color="warning"
                            variant="outlined"
                        />
                    ) : settings.password_configured ? (
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                            <Typography variant="caption" color="text.secondary">
                                已配置；留空保持不变
                            </Typography>
                            <Button
                                size="small"
                                color="error"
                                onClick={() => setClearPassword(true)}
                            >
                                删除
                            </Button>
                        </Stack>
                    ) : (
                        <Typography variant="caption" color="text.secondary">
                            未配置
                        </Typography>
                    )
                }
                onChange={value => {
                    setPassword(value)
                    if (value !== '') setClearPassword(false)
                }}
                onClear={() => setPassword('')}
            />
            <TextField
                label="发件地址"
                value={from}
                onChange={event => setFrom(event.target.value)}
            />
            <TextField
                label="收件地址"
                value={to}
                onChange={event => setTo(event.target.value)}
                helperText="多个地址以逗号分隔"
            />
        </NotificationChannel>
    )
}
