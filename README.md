# TinySync

TinySync 是面向 HomeLab 的统一同步应用，以单一二进制提供两类同步能力：文件同步，将 WebDAV、S3、SFTP、SMB、GitHub Release、HTTP 文件服务或运行主机上的文件单向同步到本地；OCI 镜像同步，把容器镜像从上游 Registry 复制到自建 Registry。Git 仓库同步在规划中。内置中文 Web 界面，支持定时调度、运行进度与统一执行历史、完成通知，以及通过公开链接分享本地文件。

## 安装与开始使用

从 [Releases](https://github.com/lz-wang/tinysync/releases) 下载适合 Linux、macOS 或 Windows 的发行包（amd64 / arm64），解压即可运行，无需安装其他运行时。Linux 常驻服务配置见[部署指南](docs/guides/deployment.md)。

```bash
./tinysync serve --datadir ./data --port 9466
```

打开 `http://127.0.0.1:9466`，使用首次启动时终端输出的管理员密码登录，并在「用户设置」中修改密码。

1. 在「同步源」中添加文件来源，填写连接信息并测试访问。
2. 在「同步任务」中新建文件同步任务，选择同步源、源端路径和本地目标目录，设置同步模式与计划。
3. 手动运行一次，查看进度与运行结果；之后按计划自动同步。

本地目标目录位于运行 TinySync 的主机上，服务用户需要具有写入权限。通过其他设备访问时使用主机地址；对外部署请配置 HTTPS，反向代理需转发 `X-Forwarded-Proto: https`。

## 同步源

| 类型 | 配置与用途 |
| --- | --- |
| WebDAV | 服务地址、根目录、用户名与密码，适用于 NAS 等 WebDAV 服务 |
| S3 / MinIO | 服务地址、区域、存储桶、路径前缀与访问密钥；支持 path-style |
| SFTP | 主机、端口、用户名与根目录，支持密码或 SSH 私钥认证、主机密钥指纹校验 |
| SMB / CIFS | 主机、共享名、共享内路径、用户名与密码，可填写域 |
| GitHub Release | 仓库地址，选择最新版本、指定 Tag、最近 N 个或全部版本；私有仓库需提供 Token |
| 本地文件 | 运行主机上的源根目录，无需凭据，可在界面中浏览、选择或创建目录 |
| HTTP 文件服务 | 只读目录镜像 URL，支持 nginx 目录索引、Caddy `file_server browse` 与 miniserve，可自动识别服务类型，支持无认证 / Basic / Bearer Token |

SFTP 可在保存前检查连接与目录权限。SSH 私钥可保存到「凭据」中供多个同步源引用，更新一条凭据后，引用它的源在下一轮同步使用新私钥。GitHub Release 支持「测试并预览」版本和制品，预发布版本默认排除。

本地文件源可同步整个目录或其中的子目录。例如源根目录为 `/data/media`、源端路径为 `/photos`、目标为 `/backup/photos`，实际同步的是 `/data/media/photos → /backup/photos`。源目录与目标目录不能相同或互相包含；只同步普通文件和目录，发现符号链接、特殊文件或目录读取失败时，本轮同步失败。

HTTP 文件源以只读目录镜像 URL 为源根（如 `https://mirror.example.com/releases/`），适合镜像站与内网文件分发。服务类型可自动识别或显式指定 nginx / Caddy / miniserve；`auto` 模式遇到空 JSON 数组 `[]` 时无法确认服务类型，会明确失败，需显式选择 nginx 或 Caddy（已识别过服务类型也不例外）。识别到符号链接或目录索引不完整（例如 Caddy 目录条目达到 `file_limit` 上限）时本轮同步直接失败，绝不依据截断快照执行 Mirror 删除——使用 Caddy 时请把 `file_limit` 设置为与服务器一致。地址栏不支持 query 与锚点，认证请使用 Basic / Bearer 字段；服务端推荐开启精确大小输出（nginx `autoindex_format json`、miniserve `--no-symlinks`）。

## 同步任务

任务分两种类型，共用同一套调度、进度与执行历史：

**文件同步**：把同步源中的文件单向同步到本地目标目录。

- **Copy**：新增和更新文件，保留目标目录中多出的文件。
- **Mirror**：在 Copy 的基础上，删除源端已消失且由当前任务管理的文件；目标目录中原有的其他文件不会因此被删除。

文件任务可通过 include / exclude 规则筛选文件。已同步的本地文件缺失，或大小、修改时间与上次同步时不一致时，下一轮会从源端重新下载。请将需要保留的本地编辑另存到同步目录之外。Mirror 在源文件消失后只删除仍与上次落地大小、修改时间一致的普通文件。

**镜像同步**：把一组源镜像（`仓库:标签`）复制到自建 Registry，支持按平台（操作系统 / 架构 / 变体）筛选；目标已存在相同 Digest 的镜像时自动跳过。见[镜像同步](#镜像同步)。

**Git 仓库同步**：规划中，暂不可创建。

任务支持手动运行、单次定时、固定间隔和 Cron 计划。计划时间默认使用运行主机的时区；同一任务仍在运行时，新的计划触发会跳过；全部任务共享进程级的并发上限（默认同时运行 2 个任务）。

运行中可查看阶段与进度并手动停止：文件任务展示文件进度与传输量，镜像任务展示逐镜像的复制状态。执行历史保留结果、耗时与变更明细（文件变更或逐镜像结果），重启后仍可查询。

在「设置 → 通知」中配置 Pushover 或 SMTP 邮件，任务成功、失败或取消后会发送结果摘要，通知标题按任务类型区分（`[tinysync][文件同步]` / `[tinysync][镜像同步]`）。填写配置后先保存，再发送测试通知或测试邮件。

## 镜像同步

镜像同步任务把源镜像复制到自建 Registry，不依赖文件同步源，使用独立的 Registry 配置：

| 配置类型 | 用途 |
| --- | --- |
| primary | 真实 Registry：主机（可含命名空间）、用户名与密码、TLS 选项、strip 前缀与镜像路径转换，是同步目标与凭据来源 |
| mirror | 上游主机（如 `docker.io`）的加速器地址列表，用于拉取镜像和查询远端元数据。可配置用户名、密码和 TLS 选项 |

在「同步源 → Registry 配置」中添加 Registry 或加速源。加速地址填写主机和可选端口、路径，例如 `mirror.example.com/dockerhub`。同一加速源的地址按填写顺序尝试，共用同一组凭据和连接选项。用户名和密码均留空时使用匿名访问。

两类配置均可跳过 TLS 证书校验或使用 Plain HTTP。删除仍被镜像任务引用的 Registry 会被拒绝。Registry 凭据保存在数据库中，请按[备份与维护](#备份与维护)的要求保护数据目录与备份文件。

「镜像管理」页汇总全部镜像同步任务的源镜像与最近执行状态：查询远端镜像元数据（标签、摘要、平台），批量立即同步，或把镜像加入任务。手动触发时还可临时指定任务内的源镜像子集，仅影响本轮运行、不改动任务配置。路径转换后，同一任务的每个目标镜像引用必须唯一。重命名或删除 Registry 前，请先解除任务对它的引用。

## 文件浏览与共享

点击同步源或任务名称可直接打开文件管理，也可在「源端文件」和「本地文件」之间切换，浏览目录与下载文件。

在本地文件页可共享单个文件、目录或整个任务目标目录。共享名称可自定义，也可自动生成；在「共享管理」中设置过期时间或禁用链接。

- 浏览链接：`https://tinysync.example/shared/<共享名称>`
- 文件直链：`https://tinysync.example/shared/<共享名称>/<文件路径>`

持有链接的人无需登录即可访问。共享目录会公开其下的文件，包括并非由 TinySync 同步的文件；公开页面隐藏点文件和符号链接。更改共享名称会更改 URL，旧链接随即失效。

## 服务配置

命令行参数优先于环境变量。默认数据目录为 `./data`，端口为 `9466`。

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

任务统一为 `kind + config` 模型：`kind=file`（文件同步）、`kind=oci`（镜像同步）。`kind=oci` 的 `config` 示例：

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

其中 `dst_servers` 引用 primary Registry 配置名，`platforms` 省略时同步全部平台。`kind=git` 目前为规划中占位，创建请求会被拒绝。

## 备份与维护

同一数据目录只能运行一个实例。执行数据库检查、备份或恢复前，请先停止服务：

```bash
./tinysync db check --datadir ./data
./tinysync db backup --datadir ./data
./tinysync db restore --datadir ./data --from "./data/backups/<备份文件>.db" --force
```

备份保存在 `<数据目录>/backups/`，包含登录与同步源凭据，请妥善保存；同步文件所在目录需要单独备份。恢复会覆盖当前数据库，执行前会自动备份当前库。

忘记管理员密码时，可在运行主机执行 `./tinysync auth set-password --datadir ./data` 重置，已有登录会话随即失效。使用 `./tinysync version` 查看版本；运行日志位于 `<数据目录>/logs/tinysync.log`。

版本变化见[更新日志](CHANGELOG.md)。

## License

[MITNC-1.0](LICENSE)（MIT + NO CLAUDE License）
