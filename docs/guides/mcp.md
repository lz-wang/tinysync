# 连接 MCP 客户端

TinySync 在 Web 服务的同一端口提供 MCP。客户端使用 Streamable HTTP 向 `/mcp` 发送 POST 请求。服务按请求返回 JSON，无需单独启动进程或设置端口。

## 接入并检查权限

1. 打开 TinySync，点击侧栏底部的头像，进入「API 令牌」。
2. 给客户端创建独立令牌。建议先选「只读」并设置过期时间。已有完整令牌时可跳过此步。
3. 在创建成功的弹窗中点击「复制 MCP 配置」。配置含完整令牌，只应粘贴到可信客户端。关闭弹窗后无法再次取得完整令牌。
4. 使用已有令牌时，点击「查看连接配置」并复制模板。把 `<TINYSYNC_API_TOKEN>` 替换为完整令牌，保留 `Bearer ` 前缀及其末尾的空格。
5. 确认客户端能访问配置中的服务器地址。连接后刷新工具列表，尝试调用 `list_jobs`。没有任务时，成功返回的 `items` 为空数组。

以下示例适用于接受 `mcpServers` 和自定义请求头的客户端。其他客户端可分别填写传输方式、URL 和请求头。

```json
{
  "mcpServers": {
    "tinysync": {
      "type": "http",
      "url": "http://127.0.0.1:9466/mcp",
      "headers": {
        "Authorization": "Bearer <TINYSYNC_API_TOKEN>"
      }
    }
  }
}
```

页面使用当前浏览器的访问地址。客户端在其他主机或容器中运行时，改用它能访问的 TinySync 地址。跨主机访问请使用 HTTPS。反向代理需转发 `/mcp`、`Authorization` 和 MCP 协议请求头。

每个请求都重新校验令牌。撤销或过期后，下一次请求即被拒绝。更改权限时，请更换令牌并刷新客户端的工具列表。Web 登录 Cookie 和 URL 参数不能用于认证。

**读写令牌也能通过 [REST API](configuration.md) 管理凭据和其他令牌。** MCP 工具不提供这些管理操作。只读令牌可浏览和下载文件，也能看到已有公开链接。请按需授权，不要将配置提交到代码仓库。

## 只读工具

`read` 和 `write` 都能使用下列 11 个工具。一般列表支持 `limit` 和 `offset`，并返回 `items`、`total`、`limit` 和 `offset`。`limit` 默认 50，最大 200。`offset` 从 0 开始。文件浏览和搜索的分页规则见下表。

| 工具 | 参数与返回内容 |
| --- | --- |
| `list_sources` | 返回同步源的 `id`、名称、类型和启用状态，省略连接配置和凭据。 |
| `list_registries` | 返回镜像仓库的 `id`、名称和类型。创建 OCI 任务时使用 `primary` 仓库名称。 |
| `list_jobs` | 可按 `name` 子串、`kind` 和 `enabled` 筛选。返回任务 `id`、运行状态和计划时间。 |
| `get_job` | 传入 `job_id`，获取任务配置、调度和最近运行状态。 |
| `list_runs` | 可按 `job_id`、`kind`、`status` 和开始时间筛选。`from` 含边界，`until` 不含边界，均使用 RFC 3339。 |
| `get_run` | 传入 `run_id`，获取 `state`、运行中的 `progress` 或结束后的 `summary`。 |
| `list_run_items` | 传入 `run_id`，分页查看变更、冲突和失败等明细。未变化的文件只计入汇总。 |
| `list_files` | 用 `source_id` 浏览源端，或用 `job_id` 浏览本地目标，两者只能选一个。`path` 默认 `/`。下一页传入相同路径、`limit` 和上页 `next_cursor` 作为 `cursor`。 |
| `search_files` | 传入 `job_id` 和非空 `query`，按路径子串搜索已同步文件，忽略大小写。用 `limit` 限制条数，`truncated` 表示还有更多匹配。 |
| `list_images` | 返回 OCI 任务中的源镜像、目标仓库和最近同步状态。 |
| `list_shares` | 返回共享 `id`、名称、`slug`、公开路径、启用状态和过期时间，包含已停用或已过期的共享。 |

文件工具返回的 `download_path` 是相对于 TinySync 站点根目录的下载地址。使用相同的 Bearer 令牌发起 GET 请求。请勿将令牌传给其他站点。文件内容不经过 MCP。

## 写入工具

以下 8 个工具需要 `write`。需要确认时，客户端应先向用户说明对象和后果。只有在用户同意后才传 `confirm: true`。该参数用于避免误操作，不能代替客户端征求用户同意。

| 工具 | 参数与行为 |
| --- | --- |
| `create_job` | 传入 `name`、`kind` 和 `config`。默认启用、手动调度。可设置 `enabled` 和 `schedule`。返回 `job_id`。 |
| `update_job` | 传入 `job_id`，并至少提供 `name`、`enabled`、`config`、`schedule` 中的一项。省略的字段保持不变。提供 `config` 或 `schedule` 时须传入该对象的完整内容。任务类型不可更改。 |
| `delete_job` | 传入 `job_id` 并确认。删除任务及其管理记录，保留本地文件。已有共享独立生效。 |
| `start_job` | 传入 `job_id`，异步启动并返回 `run_id`。OCI 任务可传 `src_images` 指定本次运行的非空子集。 |
| `cancel_run` | 传入 `run_id`。`cancel_requested` 表示已请求取消，已完成的传输会保留。 |
| `create_share` | 传入 `job_id`、`path` 并确认。可指定 `name`、`enabled`、`expires_at`。默认立即公开且永不过期，`/` 会共享整个目标目录。返回 `id` 和 `public_path`。 |
| `update_share` | 传入 `share_id`，可修改 `name`、`enabled` 和 `expires_at`。传 `clear_expires: true` 可取消过期时间。共享目标不可更改。 |
| `delete_share` | 传入 `share_id`，删除链接并保留文件。 |

### 创建和运行任务

先用 `list_sources` 获取同步源 ID。以下是 `create_job` 的文件任务参数示例。`local_root` 是服务端目录。创建时可自动建目录，修改时目录须已存在。`remote_root` 默认 `/`，`mode` 默认 `copy`。可通过 `include` 和 `exclude` 设置过滤规则。

```json
{
  "name": "每小时同步报告",
  "kind": "file",
  "config": {
    "source_id": "src_替换为实际ID",
    "remote_root": "/reports",
    "local_root": "/srv/tinysync/reports",
    "mode": "copy",
    "include": ["**/*.pdf"]
  },
  "schedule": { "type": "interval", "value": "1h" }
}
```

创建或提交 `mirror` 配置、启用 Mirror 任务、修改其调度或手动启动时均需确认。Mirror 可能删除源端已不存在的副本。仅当普通文件归本任务管理，且大小和修改时间仍与上次写入一致时才可删除。详见[同步与共享](sync.md)。

创建镜像任务时，指定 `kind` 为 `oci`，并使用下列 `config`。目标仓库须已配置。省略 `platforms` 时同步全部平台。

```json
{
  "src_images": ["docker.io/library/alpine:latest"],
  "dst_servers": ["替换为目标仓库名称"],
  "platforms": [{ "os": "linux", "architecture": "amd64" }]
}
```

`schedule.type` 可用 `manual`、`once`、`interval` 或 `cron`。手动调度省略 `value`。其余三种分别填写 RFC 3339 时间、至少一分钟的时长或五段 cron 表达式。只有 `cron` 支持 `timezone`，例如 `Asia/Shanghai`。

调用 `start_job` 或 `cancel_run` 后，用 `get_run` 查询最终状态。`running` 表示仍在执行。最终状态包括 `succeeded`、`failed`、`canceled` 和 `skipped`。运行中不能修改、删除或重复启动同一任务。

### 更新共享

从 `list_shares` 取得 `id`，用它作为 `share_id`。以下调用停用链接，保留原有过期时间和共享目标。

```json
{ "share_id": "shr_替换为实际ID", "enabled": false }
```

重新启用、更改链接名称、设置或清除过期时间需确认。非空 `name` 会替换链接中的 `slug`，旧链接随即失效。传空字符串只清除显示名称。`expires_at` 必须是将来的 RFC 3339 时间，不能与 `clear_expires: true` 同时使用。以下调用在用户确认后重新启用并移除过期限制。

```json
{ "share_id": "shr_替换为实际ID", "enabled": true, "clear_expires": true, "confirm": true }
```

`public_path` 以站点根目录为起点。任何知道有效公开链接的人都能访问共享内容。停用、过期或删除后，访问链接返回 HTTP 404。

## 排查错误

- HTTP 401 表示令牌缺失、无效、已过期或已撤销。检查客户端是否在每个请求中发送完整的 Bearer 令牌。
- HTTP 403 时检查请求来源。HTTP 405 时检查是否使用 Streamable HTTP 和 `POST /mcp`。请求体上限为 1 MiB。
- 工具失败时，`isError` 为 `true`。读取 `structuredContent.code` 和 `message`。`PERMISSION_DENIED` 表示权限不足。`CONFIRMATION_REQUIRED` 表示需要先向用户确认。
- `INVALID_ARGUMENT` 表示参数不符合工具要求。`NOT_FOUND` 表示对象不存在。`CONFLICT` 表示名称、目录或并发冲突。
- `JOB_DISABLED`、`SOURCE_DISABLED` 和 `JOB_ALREADY_RUNNING` 分别表示任务停用、同步源停用和任务正在运行。`RUN_FINISHED` 表示运行已结束。
- `REMOTE_ERROR` 或 `INTERNAL_ERROR` 表示源端或服务端操作失败。请在 TinySync 中查看执行历史和服务日志。
