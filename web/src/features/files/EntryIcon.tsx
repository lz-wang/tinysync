import Folder from '@mui/icons-material/FolderRounded'
import Document from '@mui/icons-material/InsertDriveFileOutlined'
import Pdf from '@mui/icons-material/PictureAsPdfOutlined'
import Sheet from '@mui/icons-material/TableChartOutlined'
export default function EntryIcon({ name, directory }: { name: string; directory: boolean }) {
    if (directory) return <Folder />
    if (/\.pdf$/i.test(name)) return <Pdf color="error" />
    if (/\.(xlsx?|csv)$/i.test(name)) return <Sheet color="success" />
    return <Document />
}
