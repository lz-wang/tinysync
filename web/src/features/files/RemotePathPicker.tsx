import ArrowUpwardOutlinedIcon from '@mui/icons-material/ArrowUpwardOutlined'
import CloudSymbol from '@mui/icons-material/CloudOutlined'
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined'
import FolderOutlinedIcon from '@mui/icons-material/FolderOutlined'
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    DialogActions,
    DialogContent,
    FormControlLabel,
    IconButton,
    List,
    ListItemButton,
    ListItemIcon,
    ListItemText,
    MenuItem,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useState } from 'react'

import { createRemoteDirectory, listRemoteFiles, listSources, type SourceResponse } from '../../api'
import AppDialog from '../../app/AppDialog'
import NewFolderDialog from './NewFolderDialog'

// RemotePathPicker 与本地目录选择器采用同一尺寸与交互：只展示目录，默认
// 隐藏点开头的条目，并可在当前远端目录创建直接子目录。readOnly 用于
// 只读协议（GitHub Release 等）：隐藏新建文件夹入口，浏览仍可用。
export default function RemotePathPicker({
    open,
    onClose,
    onPick,
    boundSourceId,
    initialPath,
    readOnly,
}: {
    open: boolean
    onClose: () => void
    onPick: (path: string) => void
    boundSourceId?: string
    initialPath?: string
    readOnly?: boolean
}) {
    const [sources, setSources] = useState<SourceResponse[]>([])
    const [pickedSourceId, setPickedSourceId] = useState('')
    const [path, setPath] = useState(initialPath ?? '/')
    const [directories, setDirectories] = useState<Array<{ path: string; name: string }>>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [showHidden, setShowHidden] = useState(false)
    const [folderOpen, setFolderOpen] = useState(false)
    const activeSourceId = boundSourceId ?? pickedSourceId
    const browse = useCallback(async (sourceId: string, target: string, includeHidden: boolean) => {
        if (sourceId === '') return
        setLoading(true)
        setError(null)
        try {
            const page = await listRemoteFiles(sourceId, target, 500, undefined, includeHidden)
            setPath(page.path)
            setDirectories(
                page.entries
                    .filter(entry => entry.kind === 'directory')
                    .map(entry => ({ path: entry.path, name: entry.name })),
            )
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason))
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        if (!open || boundSourceId !== undefined) return
        let cancelled = false
        listSources()
            .then(list => {
                if (!cancelled) {
                    setSources(list)
                    setPickedSourceId(previous =>
                        previous === '' && list.length > 0 ? list[0].id : previous,
                    )
                }
            })
            .catch(() => {
                if (!cancelled) setSources([])
            })
        return () => {
            cancelled = true
        }
    }, [boundSourceId, open])

    // 打开或切换源时重置隐藏文件开关（渲染期对齐），effect 只负责拉取。
    const [prevPickerKey, setPrevPickerKey] = useState({ open, activeSourceId, initialPath })
    if (
        open !== prevPickerKey.open ||
        activeSourceId !== prevPickerKey.activeSourceId ||
        initialPath !== prevPickerKey.initialPath
    ) {
        setPrevPickerKey({ open, activeSourceId, initialPath })
        if (open && activeSourceId !== '') setShowHidden(false)
    }

    useEffect(() => {
        if (!open || activeSourceId === '') return
        const run = async () => {
            await browse(activeSourceId, initialPath ?? '/', false)
        }
        void run()
    }, [activeSourceId, browse, initialPath, open])

    const parentPath = path === '/' ? '/' : path.slice(0, path.lastIndexOf('/')) || '/'
    return (
        <AppDialog
            title="选择源端目录"
            icon={CloudSymbol}
            open={open}
            onClose={onClose}
            maxWidth="sm"
            disableRestoreFocus
            sx={{ '& .MuiDialog-paper': { height: 'min(640px,85dvh)' } }}
        >
            <Box
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    px: 2,
                }}
            >
                <FormControlLabel
                    sx={{ mr: 0 }}
                    control={
                        <Checkbox
                            size="small"
                            checked={showHidden}
                            onChange={event => {
                                const checked = event.target.checked
                                setShowHidden(checked)
                                void browse(activeSourceId, path, checked)
                            }}
                        />
                    }
                    label={<Typography variant="body2">显示隐藏文件</Typography>}
                />
                {!readOnly && (
                    <Tooltip title="新建文件夹">
                        <span>
                            <IconButton
                                aria-label="新建文件夹"
                                disabled={loading || activeSourceId === ''}
                                onClick={() => setFolderOpen(true)}
                            >
                                <CreateNewFolderOutlinedIcon />
                            </IconButton>
                        </span>
                    </Tooltip>
                )}
            </Box>
            <DialogContent
                dividers
                sx={{ minHeight: 0, display: 'flex', flexDirection: 'column', py: 1 }}
            >
                {boundSourceId === undefined && (
                    <TextField
                        select
                        size="small"
                        label="同步源"
                        value={pickedSourceId}
                        onChange={event => setPickedSourceId(event.target.value)}
                        sx={{ minWidth: 260, mb: 1 }}
                    >
                        {sources.map(source => (
                            <MenuItem key={source.id} value={source.id}>
                                {source.name}（{source.type}）
                            </MenuItem>
                        ))}
                    </TextField>
                )}
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1, flexShrink: 0 }}>
                    {activeSourceId === '' ? '请先选择同步源。' : path}
                </Typography>
                {error !== null && <Alert severity="error">{error}</Alert>}
                {activeSourceId !== '' &&
                    (loading ? (
                        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                            <CircularProgress size={28} aria-label="正在读取目录" />
                        </Box>
                    ) : (
                        <List disablePadding sx={{ flex: 1, overflowY: 'auto' }}>
                            {path !== '/' && (
                                <ListItemButton
                                    onClick={() =>
                                        void browse(activeSourceId, parentPath, showHidden)
                                    }
                                >
                                    <ListItemIcon>
                                        <ArrowUpwardOutlinedIcon />
                                    </ListItemIcon>
                                    <ListItemText primary="上级目录" />
                                </ListItemButton>
                            )}
                            {directories.map(directory => (
                                <ListItemButton
                                    key={directory.path}
                                    onClick={() =>
                                        void browse(activeSourceId, directory.path, showHidden)
                                    }
                                >
                                    <ListItemIcon>
                                        <FolderOutlinedIcon color="primary" />
                                    </ListItemIcon>
                                    <ListItemText primary={directory.name} />
                                </ListItemButton>
                            ))}
                        </List>
                    ))}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>取消</Button>
                <Button
                    variant="contained"
                    disabled={loading || activeSourceId === ''}
                    onClick={() => onPick(path)}
                >
                    使用此目录
                </Button>
            </DialogActions>
            {folderOpen && (
                <NewFolderDialog
                    path={path}
                    onClose={() => setFolderOpen(false)}
                    create={async name => {
                        const created = await createRemoteDirectory(activeSourceId, path, name)
                        await browse(activeSourceId, created.path, showHidden)
                    }}
                />
            )}
        </AppDialog>
    )
}
