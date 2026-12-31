import { copyText } from '../../app/clipboard'
import { useToast } from '../../app/toast'

export function mcpEndpoint() {
    return window.location.origin + '/mcp'
}

export function mcpConfig(token = '<TINYSYNC_API_TOKEN>') {
    return JSON.stringify(
        {
            mcpServers: {
                tinysync: {
                    type: 'http',
                    url: mcpEndpoint(),
                    headers: { Authorization: 'Bearer ' + token },
                },
            },
        },
        null,
        2,
    )
}

export function useCopyConnection() {
    const toast = useToast()
    return async (value: string, label: string) => {
        try {
            await copyText(value)
            toast.success(label + '已复制')
        } catch {
            toast.error('复制失败，请检查浏览器的剪贴板权限。')
        }
    }
}
