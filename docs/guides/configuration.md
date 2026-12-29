# 服务配置与 API

## 启动参数

`./tinysync serve` 的命令行参数优先于环境变量。

| 参数 | 环境变量 | 默认值 / 用途 |
| --- | --- | --- |
| `--datadir` | `TINYSYNC_DATADIR` | `./data`，保存配置、运行历史、备份与日志 |
| `--port` | `TINYSYNC_PORT` | `9466`，Web 界面与 API 端口 |
| `--max-concurrent-jobs` | `TINYSYNC_MAX_CONCURRENT_JOBS` | `2`，同时运行的任务数 |
| `--max-concurrent-transfers` | `TINYSYNC_MAX_CONCURRENT_TRANSFERS` | `4`，同时传输的文件数 |
| `--transfer-timeout` | `TINYSYNC_TRANSFER_TIMEOUT` | `0`，不限制单文件单次传输耗时；可设为 `30m`、`1h` 等 |

## API 接入

在 Web 界面的「API Tokens」中创建令牌，完整令牌只显示一次，可设置有效期并随时撤销。脚本通过 `Authorization: Bearer <令牌>` 访问 REST API。

| 权限 | 能力 |
| --- | --- |
| `read` | 查询同步源、任务、运行记录与文件，下载文件 |
| `run` | 手动触发任务，不包含查询权限 |
| `admin` | 全部权限，包括修改配置与管理令牌 |

```bash
curl -H "Authorization: Bearer $TINYSYNC_TOKEN" \
  http://127.0.0.1:9466/api/v1/sources
```

## 服务器信息

在「个性化」的「服务器信息」中点击「编辑」。服务器名称默认为 `TinySync`。对外发布地址可填写 HTTP 或 HTTPS 地址，留空可清除。保存后，同一实例的所有客户端都能读取这两项设置。

信息卡显示并复制当前浏览器的访问地址。对外发布地址不改变监听端口、反向代理或共享链接。

管理员可通过 `GET /api/v1/settings` 读取配置，通过 `PATCH /api/v1/settings` 更新 `server_name` 和 `published_url`。省略的字段保留原值。

## 创建镜像任务

`POST /api/v1/jobs` 用 `kind` 区分文件任务（`file`）和镜像任务（`oci`）。下面的示例需要 `admin` 权限和名为 `my-registry` 的 [primary 配置](sync.md)。省略 `platforms` 时同步全部平台。

```bash
curl -X POST -H "Authorization: Bearer $TINYSYNC_TOKEN" \
  -H "Content-Type: application/json" \
  http://127.0.0.1:9466/api/v1/jobs \
  -d '{
    "name": "基础镜像同步",
    "kind": "oci",
    "enabled": true,
    "config": {
      "src_images": ["docker.io/library/nginx:1.27", "docker.io/library/redis:7"],
      "dst_servers": ["my-registry"],
      "platforms": [{"os": "linux", "architecture": "arm64"}]
    }
  }'
```
