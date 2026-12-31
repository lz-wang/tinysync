# TinySync

[![codecov](https://codecov.io/gh/lz-wang/tinysync/graph/badge.svg?token=2dXeeuTCQq)](https://codecov.io/gh/lz-wang/tinysync)

TinySync 是面向 HomeLab 的同步工具。一个可执行文件内置中文 Web 界面、REST API 和 MCP 服务。

- **文件同步**　从 WebDAV、S3 / MinIO、SFTP、SMB、GitHub Release、HTTP 目录或本机目录单向同步到本地。Copy 保留目标端多出的文件。源文件删除后，Mirror 可清理本任务管理的对应副本。
- **[容器镜像同步](docs/guides/oci-image-paths.md)**　按平台将 OCI 镜像复制到自建 Registry，自动跳过摘要相同的镜像。
- **任务管理**　手动或定时运行，查看进度和历史，接收邮件或 Pushover 通知。
- **文件共享**　在线浏览和下载文件，为本地文件或目录生成可过期的公开链接。
- **[MCP 接入](docs/guides/mcp.md)**　用现有 API 令牌连接 AI 客户端。只读令牌可查询任务、文件和共享，读写令牌还可管理任务、运行和共享。

## 快速开始

下载并解压 [Linux、macOS 或 Windows 发行包](https://github.com/lz-wang/tinysync/releases)。服务默认监听所有网卡，请先限制端口访问。

```sh
./tinysync serve
```

打开 [本机管理页](http://127.0.0.1:9466)，用终端首次显示的管理员密码登录并改密。在「同步源」中添加来源，再到「同步任务」创建并运行任务。

[同步与共享](docs/guides/sync.md) · [配置与 API](docs/guides/configuration.md) · [部署与维护](docs/guides/deployment.md) · [更新日志](CHANGELOG.md) · [MITNC-1.0](LICENSE)
