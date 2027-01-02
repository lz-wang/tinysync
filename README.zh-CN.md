<p align="center"><a href="README.md">English</a> · 简体中文</p>

<p align="center">
  <img src="web/public/tinysync.svg" width="88" height="88" alt="TinySync">
</p>

<h1 align="center">TinySync</h1>

<p align="center">将文件同步到家庭服务器，把容器镜像复制到自建镜像仓库。</p>

<p align="center">
  <a href="https://github.com/lz-wang/tinysync/releases"><img src="https://img.shields.io/github/v/release/lz-wang/tinysync" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MITNC--1.0-blue" alt="License: MITNC-1.0"></a>
  <a href="https://codecov.io/gh/lz-wang/tinysync"><img src="https://codecov.io/gh/lz-wang/tinysync/graph/badge.svg?token=2dXeeuTCQq" alt="Codecov"></a>
</p>

## 主要特性

TinySync 在一个可执行文件中集成了中文 Web 界面、REST API 和 MCP 服务。

- **文件同步**。从 WebDAV、S3/MinIO、SFTP、SMB、GitHub Releases、HTTP 目录或本机目录单向同步文件到本地。
- **容器镜像**。按平台将 OCI 镜像复制到自建镜像仓库。TinySync 自动跳过摘要相同的镜像。
- **任务调度**。手动或定时运行任务，查看进度和历史记录，接收邮件或 Pushover 通知。
- **文件共享**。在浏览器中查看和下载文件，为文件或目录创建公开链接并设置过期时间。

## 安装

### Homebrew（macOS 和 Linux）

```sh
brew install lz-wang/tap/tinysync
```

### 发行包（Linux、macOS 和 Windows）

按操作系统和处理器架构下载对应的[发行包](https://github.com/lz-wang/tinysync/releases)，解压到空目录。

## 快速开始

TinySync 默认监听所有网卡。启动前请限制对 `9466` 端口的访问。

在可写目录中运行以下命令。TinySync 默认将配置、任务历史和日志保存在当前目录下的 `./data` 中。

```sh
tinysync serve
```

如果使用发行包，请进入解压目录。Linux 和 macOS 用户运行 `./tinysync serve`，Windows 用户在 PowerShell 中运行 `.\tinysync.exe serve`。

### 第一次同步文件

1. 打开[本机管理页](http://127.0.0.1:9466)。使用首次启动时终端显示的管理员密码登录，然后修改密码。
2. 在服务器上创建两个同级目录 `source` 和 `target`。在 `source` 中放一个测试文件，保持 `target` 为空。
3. 在「同步源」中添加本地目录 `source`，测试读取权限。
4. 在「同步任务」中创建 **Copy** 任务，将目标目录设为 `target`。运行 TinySync 的用户需要对该目录有写权限。
5. 运行任务。确认 `target` 中出现测试文件，且 `source` 中的原文件仍然存在。

**Copy** 可能覆盖对已同步文件的本地修改。删除源文件后，Copy 会保留目标端的副本。
**Mirror** 可以删除这些副本，但仅限当前任务管理、大小和修改时间仍与上次写入一致的文件。

## Agent 集成

TinySync 的 Web 服务同时提供 MCP 接口。客户端通过 Streamable HTTP 连接 `http://127.0.0.1:9466/mcp`。

在「API 令牌」中创建只读令牌，点击「复制 MCP 配置」。配置包含完整令牌，请仅粘贴到可信客户端。

调用 `list_jobs` 验证连接。只读令牌可查询任务、文件和共享。读写令牌还允许客户端修改任务、启动同步和管理共享。详见 [MCP 配置与权限](docs/guides/mcp.md)。

## 文档

- [文件同步与共享](docs/guides/sync.md) · [OCI 镜像路径](docs/guides/oci-image-paths.md)
- [服务配置与 REST API](docs/guides/configuration.md) · [部署与维护](docs/guides/deployment.md)
- [开发与测试](docs/agents/development.md) · [更新日志](CHANGELOG.md) · [许可证（MITNC-1.0）](LICENSE)
