import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded'
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded'
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded'
import SettingsBrightnessRoundedIcon from '@mui/icons-material/SettingsBrightnessRounded'
import { Box, ButtonBase, Stack, Typography } from '@mui/material'
import { alpha, type Theme } from '@mui/material/styles'

import { useColorMode } from '../../app/providers'

const panelSx = { borderRadius: 1.75, overflow: 'hidden', bgcolor: 'background.paper' }
function choiceSx(selected: boolean) {
    return {
        ...panelSx,
        border: 1,
        borderColor: selected ? 'primary.main' : 'divider',
        color: selected ? 'primary.main' : 'text.primary',
        boxShadow: selected ? 'inset 0 0 0 1px currentColor' : 'none',
        backgroundImage: selected
            ? (theme: Theme) => {
                  const tint = alpha(theme.palette.primary.main, 0.08)
                  return `linear-gradient(${tint},${tint})`
              }
            : undefined,
        '&:hover': { borderColor: 'primary.main' },
        '&.Mui-focusVisible': { outline: '2px solid', outlineOffset: 3 },
    }
}
const options = [
    { value: 'system', label: '跟随系统', Icon: SettingsBrightnessRoundedIcon },
    { value: 'light', label: '浅色', Icon: LightModeRoundedIcon },
    { value: 'dark', label: '深色', Icon: DarkModeRoundedIcon },
] as const

function Preview({ dark = false, split = false }) {
    const paper = dark ? '#292b32' : '#fff'
    const line = dark ? '#484d59' : '#dce3ec'
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 250 96"
            preserveAspectRatio="none"
            style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                background: dark ? '#181a20' : '#eef2f7',
                clipPath: split ? 'polygon(60% 0,100% 0,100% 100%,40% 100%)' : undefined,
            }}
        >
            <rect width="58" height="96" fill={paper} />
            <rect x="10" y="15" width="38" height="6" rx="3" fill="#50a8f9" />
            <rect x="10" y="30" width="38" height="6" rx="3" fill={line} />
            <rect x="10" y="45" width="38" height="6" rx="3" fill={line} />
            <rect x="72" y="15" width="72" height="6" rx="3" fill={line} />
            {[72, 129, 186].map(x => (
                <g key={x}>
                    <rect x={x} y="33" width="49" height="50" rx="4" fill={paper} />
                    <rect x={x + 9} y="68" width="31" height="5" rx="2" fill={line} />
                </g>
            ))}
        </svg>
    )
}

export default function ThemeOptions() {
    const { preference, setPreference } = useColorMode()
    return (
        <Box
            component="fieldset"
            aria-label="主题模式"
            sx={{
                display: 'grid',
                m: 0,
                p: 0,
                border: 0,
                minWidth: 0,
                gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
                gap: { xs: 1, md: 2 },
            }}
        >
            {options.map(({ value, label, Icon }) => {
                const selected = value === preference
                return (
                    <ButtonBase
                        key={value}
                        aria-pressed={selected}
                        onClick={() => setPreference(value)}
                        sx={{
                            display: 'block',
                            p: { xs: 0.75, md: 1.5 },
                            ...choiceSx(selected),
                        }}
                    >
                        <Box
                            sx={{
                                position: 'relative',
                                overflow: 'hidden',
                                borderRadius: 1,
                                border: 1,
                                borderColor: 'divider',
                                height: { xs: 50, sm: 64, md: 90 },
                            }}
                        >
                            {value !== 'dark' && <Preview />}
                            {value !== 'light' && <Preview dark split={value === 'system'} />}
                        </Box>
                        <Stack
                            direction="row"
                            sx={{
                                alignItems: 'center',
                                mt: 1,
                                gap: { xs: 0.5, md: 1 },
                                justifyContent: { xs: 'center', md: 'start' },
                            }}
                        >
                            <Icon fontSize="small" sx={{ display: { xs: 'none', md: 'block' } }} />
                            <Typography
                                variant="body2"
                                sx={{ fontWeight: 500, fontSize: { xs: 13, md: 14 } }}
                            >
                                {label}
                            </Typography>
                            {selected ? (
                                <CheckCircleRoundedIcon
                                    sx={{ ml: { md: 'auto' }, fontSize: { xs: 16, md: 20 } }}
                                />
                            ) : (
                                <RadioButtonUncheckedRoundedIcon
                                    sx={{
                                        display: { xs: 'none', md: 'block' },
                                        ml: 'auto',
                                        fontSize: 20,
                                        color: 'text.disabled',
                                    }}
                                />
                            )}
                        </Stack>
                    </ButtonBase>
                )
            })}
        </Box>
    )
}
