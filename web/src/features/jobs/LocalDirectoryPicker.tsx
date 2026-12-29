import ArrowUpwardOutlinedIcon from '@mui/icons-material/ArrowUpwardOutlined'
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
    Tooltip,
    Typography,
} from '@mui/material'
import { useCallback, useEffect, useState } from 'react'

import type { LocalDirectoriesResponse } from '../../api'
import { createLocalDirectory, listLocalDirectoriesWithOptions } from '../../api'
import AppDialog from '../../app/AppDialog'
import NewFolderDialog from '../files/NewFolderDialog'

// LocalDirectoryPicker 浏览运行 TinySync 的主机目录；只列出可进入的目录，
// 选择当前目录后把 canonical 路径交回 Job 表单。
export default function LocalDirectoryPicker({
    open,
    initialPath,
    onClose,
    onPick,
}: {
    open: boolean
    initialPath: string
    onClose: () => void
    onPick: (path: string) => void
}) {
    const [path, setPath] = useState('')
    const [parentPath, setParentPath] = useState('')
    const [directories, setDirectories] = useState<LocalDirectoriesResponse['directories']>([])
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [showHidden, setShowHidden] = useState(false)
    const [folderOpen, setFolderOpen] = useState(false)
    const browse = useCallback((target: string, includeHidden: boolean) => {
        setLoading(true)
        setError(null)
        return listLocalDirectoriesWithOptions(target, includeHidden)
            .then(response => {
                setPath(response.path)
                setParentPath(response.parent ?? '')
                setDirectories(response.directories)
            })
            .catch(reason => setError(reason instanceof Error ? reason.message : String(reason)))
            .finally(() => setLoading(false))
    }, [])

    // 打开时重置隐藏文件开关（渲染期对齐），effect 只负责拉取目录。
    const [prevPickerKey, setPrevPickerKey] = useState({ open, initialPath })
    if (open !== prevPickerKey.open || initialPath !== prevPickerKey.initialPath) {
        setPrevPickerKey({ open, initialPath })
        if (open) setShowHidden(false)
    }

    useEffect(() => {
        if (!open) {
            return
        }
        const run = async () => {
            await browse(initialPath.trim(), false)
        }
        void run()
    }, [browse, initialPath, open])

    return (
        <AppDialog
            title="选择本地目录"
            icon={FolderOutlinedIcon}
            open={open}
            onClose={onClose}
            maxWidth="sm"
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
                                if (path !== '') {
                                    void browse(path, checked)
                                }
                            }}
                        />
                    }
                    label={<Typography variant="body2">显示隐藏文件</Typography>}
                />
                <Tooltip title="新建文件夹">
                    <span>
                        <IconButton
                            aria-label="新建文件夹"
                            disabled={loading || path === ''}
                            onClick={() => setFolderOpen(true)}
                        >
                            <CreateNewFolderOutlinedIcon />
                        </IconButton>
                    </span>
                </Tooltip>
            </Box>
            <DialogContent
                dividers
                sx={{ minHeight: 0, display: 'flex', flexDirection: 'column', py: 1 }}
            >
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1, flexShrink: 0 }}>
                    {path || '正在读取目录…'}
                </Typography>
                {error !== null && <Alert severity="error">{error}</Alert>}
                {loading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                        <CircularProgress size={28} aria-label="正在读取目录" />
                    </Box>
                ) : (
                    <List disablePadding sx={{ flex: 1, overflowY: 'auto' }}>
                        {parentPath !== '' && (
                            <ListItemButton onClick={() => void browse(parentPath, showHidden)}>
                                <ListItemIcon>
                                    <ArrowUpwardOutlinedIcon />
                                </ListItemIcon>
                                <ListItemText primary="上级目录" />
                            </ListItemButton>
                        )}
                        {directories.map(directory => (
                            <ListItemButton
                                key={directory.path}
                                onClick={() => void browse(directory.path, showHidden)}
                            >
                                <ListItemIcon>
                                    <FolderOutlinedIcon color="primary" />
                                </ListItemIcon>
                                <ListItemText primary={directory.name} />
                            </ListItemButton>
                        ))}
                    </List>
                )}
            </DialogContent>
            <DialogActions>
                <Button onClick={onClose}>取消</Button>
                <Button
                    variant="contained"
                    disabled={loading || path === ''}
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
                        const created = await createLocalDirectory(path, name)
                        await browse(created.path, showHidden)
                    }}
                />
            )}
        </AppDialog>
    )
}
