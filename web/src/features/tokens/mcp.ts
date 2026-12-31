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
