# 构建与发布

## 本地验证

`make version` 显示 Git 版本。HEAD 位于 `vX.Y.Z` 标签时输出 `X.Y.Z`，否则输出 `dev-<提交日期>-<提交短哈希>`。发行构建嵌入 `web/dist`，不带 `webui` 标签的 Go 构建使用 `web/fallback`。

完成[开发检查](development.md)后，验证本机启动、版本、健康接口、首页和退出行为。

```sh
make build
bash scripts/smoke.sh ./tinysync "$(make version)"
```

Windows 在 Git Bash 中设置 `RUNNER_OS=Windows`，程序路径改为 `./tinysync.exe`。端口冲突时设置 `TINYSYNC_SMOKE_PORT`。

单平台打包用 `make package-os OS=linux ARCH=amd64`。`make dist` 清理构建产物后，在 `dist/` 生成 Linux、macOS、Windows 各自的 amd64 和 arm64 发行包、逐包 `.sha256` 和 `checksums.txt`。

## 发布与验收

[Build](../../.github/workflows/build.yml) 检查面向 main 的 PR 和 main 推送，纯文档改动跳过自动构建。main 推送和手动构建还会尝试将开发快照上传到 WebDAV。

仅在用户要求发布时执行以下步骤。

1. 核对工作区和目标提交。将[更新日志](../../CHANGELOG.md)的 `[Unreleased]` 改为 `[X.Y.Z] - YYYY-MM-DD`。[发布说明脚本](../../scripts/release-notes.sh)只提取该版本段。
2. 运行 `make ci`。确认目标提交包含版本说明，再推送指向该提交的 `vX.Y.Z` 标签。重试时手动触发 [Release](../../.github/workflows/release.yml)，不要移动已有标签。
3. 核对远端测试、集成检查、加固检查和三平台启动结果。确认 GitHub Release 的标签、提交、说明、六个发行包和校验文件。
4. 分别核对 WebDAV 镜像、Homebrew 和 Pushover 结果。仅当该标签仍是最新发行版时，Homebrew 任务才更新配方。
