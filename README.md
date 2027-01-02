<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <img src="web/public/tinysync.svg" width="88" height="88" alt="TinySync">
</p>

<h1 align="center">TinySync</h1>

<p align="center">Sync files to your home server and copy container images to your own registry.</p>

<p align="center">
  <a href="https://github.com/lz-wang/tinysync/releases"><img src="https://img.shields.io/github/v/release/lz-wang/tinysync" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MITNC--1.0-blue" alt="License: MITNC-1.0"></a>
  <a href="https://codecov.io/gh/lz-wang/tinysync"><img src="https://codecov.io/gh/lz-wang/tinysync/graph/badge.svg?token=2dXeeuTCQq" alt="Codecov"></a>
</p>

## Features

TinySync runs as a single executable with a Chinese web interface, a REST API, and an MCP server.

- **File sync.** Copy files in one direction to local storage from WebDAV, S3/MinIO, SFTP, SMB, GitHub Releases, HTTP directories, or local folders.
- **Container images.** Copy OCI images for selected platforms to your registry. TinySync skips images with matching digests.
- **Scheduled jobs.** Run jobs manually or on a schedule. Track progress, review past runs, and receive email or Pushover notifications.
- **File sharing.** Browse and download files in your browser. Create public links for files or folders and set an expiration date.

## Installation

### Homebrew (macOS and Linux)

```sh
brew install lz-wang/tap/tinysync
```

### Release archives (Linux, macOS, and Windows)

Download the [release archive](https://github.com/lz-wang/tinysync/releases) for your operating system and CPU architecture. Extract it into an empty folder.

## Quick start

TinySync listens on all network interfaces by default. Restrict access to port `9466` before you start the server.

Run this command from a writable folder. TinySync stores its configuration, job history, and logs in `./data` by default.

```sh
tinysync serve
```

If you extracted an archive, run `./tinysync serve` from that folder on Linux or macOS. In Windows PowerShell, run `.\tinysync.exe serve`.

### Copy your first file

1. Open the [local dashboard](http://127.0.0.1:9466). Sign in with the administrator password shown in the terminal on first startup. Change the password.
2. On the server, create two folders side by side, `source` and `target`. Put a test file in `source`. Leave `target` empty.
3. In **同步源** (Sources), add `source` as a local directory. Test read access.
4. In **同步任务** (Jobs), create a **Copy** job with `target` as the destination. The TinySync process needs write access to this folder.
5. Run the job. Check that the file appears in `target` and that the original remains in `source`.

**Copy** can overwrite local edits to synced files. It keeps files that disappear from the source.
**Mirror** can delete those copies if the job manages them and their size and modification time still match the last write.

## Agent integration

Connect an MCP client to `http://127.0.0.1:9466/mcp` over Streamable HTTP. The web server provides this endpoint.

Under **API 令牌** (API tokens), create a read-only token. Use **复制 MCP 配置** (Copy MCP configuration) only with a trusted client. The configuration contains the full token.

Call `list_jobs` to check the connection. Read-only tokens allow queries about jobs, files, and shares. Read-write tokens also allow clients to change jobs, start runs, and manage shares. See [MCP configuration and permissions](docs/guides/mcp.md).

## Documentation

The guides are in Chinese.

- [File sync and sharing](docs/guides/sync.md) · [OCI image paths](docs/guides/oci-image-paths.md)
- [Server configuration and REST API](docs/guides/configuration.md) · [Deployment and maintenance](docs/guides/deployment.md)
- [Development and testing](docs/agents/development.md) · [Changelog](CHANGELOG.md) · [License (MITNC-1.0)](LICENSE)
