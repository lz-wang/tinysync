import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded'
import SendOutlinedIcon from '@mui/icons-material/SendOutlined'
import { Box, Button, ButtonBase, Paper, Stack, Switch, Typography } from '@mui/material'
import { type ReactNode, useId } from 'react'

import { SettingIcon, SettingStatus } from './SettingsList'

export interface ChannelControls {
    expanded: boolean
    toggle: () => void
    saving: boolean
    testing: boolean
    onTest: () => Promise<void>
}

export function NotificationChannel({
    name,
    icon,
    description,
    configured,
    enabled,
    onEnabled,
    dirty,
    valid = true,
    save,
    children,
    expanded,
    toggle,
    saving,
    testing,
    onTest,
}: ChannelControls & {
    name: string
    icon: ReactNode
    description: string
    configured: boolean
    enabled: boolean
    onEnabled: (enabled: boolean) => void
    dirty: boolean
    valid?: boolean
    save: () => void
    children: ReactNode
}) {
    const id = useId()
    const state = dirty ? '未保存' : enabled ? '已启用' : configured ? '已停用' : '未配置'
    const testLabel = name === '邮件' ? '发送测试邮件' : '发送测试通知'
    return (
        <Paper variant="outlined" sx={{ borderRadius: 1.75, overflow: 'hidden' }}>
            <Stack direction="row" sx={{ alignItems: 'center', px: { xs: 1.5, sm: 3 }, gap: 1 }}>
                <ButtonBase
                    aria-expanded={expanded}
                    aria-controls={id}
                    aria-label={'配置' + name}
                    onClick={toggle}
                    sx={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        justifyContent: 'flex-start',
                        gap: { xs: 1.25, sm: 2 },
                        py: 2.25,
                        '&.Mui-focusVisible': {
                            outline: '2px solid',
                            outlineColor: 'primary.main',
                            outlineOffset: -2,
                        },
                    }}
                >
                    <SettingIcon tone={name === '邮件' ? 'primary' : 'purple'}>{icon}</SettingIcon>
                    <Box component="span" sx={{ minWidth: 0, flex: 1 }}>
                        <Box
                            component="span"
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1.5,
                                flexWrap: 'wrap',
                                fontSize: 16,
                                fontWeight: 600,
                            }}
                        >
                            {name}
                            <SettingStatus
                                label={state}
                                color={
                                    dirty
                                        ? 'warning.main'
                                        : enabled
                                          ? 'success.main'
                                          : 'text.secondary'
                                }
                            />
                        </Box>
                        <Typography
                            component="span"
                            noWrap
                            sx={{
                                display: 'block',
                                fontSize: 13,
                                color: 'text.secondary',
                                mt: 0.4,
                            }}
                        >
                            {description}
                        </Typography>
                    </Box>
                </ButtonBase>
                {(configured || expanded || dirty) && (
                    <Switch
                        size="small"
                        checked={enabled}
                        disabled={saving}
                        slotProps={{ input: { 'aria-label': '启用' + name } }}
                        onChange={event => {
                            onEnabled(event.target.checked)
                            if (!expanded) toggle()
                        }}
                    />
                )}
                <ButtonBase
                    aria-label={expanded ? '收起' + name : '展开' + name}
                    aria-expanded={expanded}
                    aria-controls={id}
                    onClick={toggle}
                    sx={{ p: 1, borderRadius: '50%', color: 'text.secondary' }}
                >
                    <ExpandMoreRoundedIcon
                        sx={{ transform: expanded ? 'rotate(180deg)' : 'none' }}
                    />
                </ButtonBase>
            </Stack>
            <Box id={id} hidden={!expanded}>
                <Box
                    component="fieldset"
                    disabled={saving}
                    sx={{
                        m: 0,
                        p: { xs: 2, sm: 3 },
                        border: 0,
                        borderBlock: '1px solid',
                        borderColor: 'divider',
                        minWidth: 0,
                        display: 'grid',
                        alignItems: 'start',
                        gridTemplateColumns: 'repeat(6,minmax(0,1fr))',
                        gap: 2.25,
                        '& > *': { gridColumn: { xs: 'span 6', sm: 'span 3' }, minWidth: 0 },
                        '& .MuiOutlinedInput-root': { bgcolor: 'background.default', fontSize: 14 },
                        '& .MuiInputBase-input': { py: 1.25 },
                        '& .MuiInputLabel-root': {
                            fontSize: 14,
                            transform: 'translate(14px, 10px) scale(1)',
                        },
                        '& .MuiInputLabel-shrink': {
                            transform: 'translate(14px, -9px) scale(0.8)',
                        },
                        '& .MuiFormHelperText-root': { mx: 0 },
                    }}
                >
                    {children}
                </Box>
                <Stack
                    direction="row"
                    sx={{
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 1,
                        px: { xs: 1.5, sm: 3 },
                        py: 1.75,
                        flexWrap: 'wrap',
                    }}
                >
                    <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mr: 'auto', fontSize: 13, display: { xs: 'none', sm: 'block' } }}
                    >
                        测试使用已保存的配置
                    </Typography>
                    <Button
                        variant="outlined"
                        aria-label={testLabel}
                        disabled={dirty || saving || testing || !enabled || !configured}
                        startIcon={<SendOutlinedIcon />}
                        onClick={() => void onTest()}
                    >
                        发送测试
                    </Button>
                    <Button
                        variant="contained"
                        disabled={saving || !dirty || !valid}
                        onClick={save}
                    >
                        保存配置
                    </Button>
                </Stack>
            </Box>
        </Paper>
    )
}
