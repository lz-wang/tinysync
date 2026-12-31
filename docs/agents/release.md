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

[WebDAV 上传脚本](../../.github/scripts/webdav.py)使用 Python 标准库。请在仓库 Secrets 中配置 `WEBDAV_SERVER`、`WEBDAV_USERNAME` 和 `WEBDAV_PASSWORD`。脚本逐级检查并创建目录，仅上传指定文件。开发快照存入 `Shares/github/<所有者>/<仓库>/snapshots/<版本>/`。正式镜像存入 `Shares/github/<所有者>/<仓库>/<版本>/`。上传失败不阻断构建或发布。通知单独显示 WebDAV 结果。任一平台的快照上传失败时，WebDAV 显示 `FAILURE`。

版本确定后，Linux 和 Windows 原生冒烟、协议集成、加固和测试并行执行。测试通过后才能开始六平台交叉构建及快照上传。通知等待所有任务结束。

构建任务分别缓存 Go 模块（GoMod）和编译结果（Go）。模块按运行系统、架构、实际 Go 版本、go.mod 和 go.sum 区分。测试任务写入 Linux 模块缓存，原生冒烟任务写入 Windows 模块缓存。编译缓存还区分覆盖率、各协议、加固、原生和每个交叉目标。命中只表示恢复了对应目录。真实协议测试每次都运行。缓存缺失时，各任务自行下载和编译。

主分支构建使用 `CODECOV_TOKEN` 上传 backend 报告。测试和报告生成必须成功，上传故障不阻断构建。PR 运行相同检查，不上传到 Codecov 或 WebDAV，也不发送通知。

[通知工作流](../../.github/workflows/notify.yml)按本次尝试汇总必需阶段、北京时间起止、耗时、任务累计时间和最慢任务。分配 Runner 前就被取消且没有执行步骤的任务，其等待时间计入整体耗时，不计入任务累计时间和最慢任务。通知还会列出所有任务都未运行的最长间隔和已记录的缓存命中次数。该间隔不包含其他任务运行期间的排队时间。工作流摘要按耗时列出各步骤。构建通知只在上传成功时附 Codecov 链接。GitHub Release 验收成功后附实际标签的 Release 链接。此后若 WebDAV 或 Homebrew 失败，通知显示「发布部分失败」。缺少 `PUSHOVER_TOKEN` 或 `PUSHOVER_USER` 时跳过通知。

普通构建不依赖 Actions Artifact。发布工作流锁定标签对应的提交。测试、协议集成、加固和打包都使用该提交。手动重试旧标签时，若只有 npm 锁文件且没有 `.node-version`，沿用 Node.js 24 和标签中的 npm 安装目标。工作流从 `github.workflow_sha` 获取发布和上传工具。

Ubuntu 只打包一次。[发布脚本](../../.github/scripts/release_assets.py)逐个核对六个发行包、六个 `.sha256` 和 `checksums.txt`。正式发布的 Artifact 包含这 13 个文件和发布说明，保留一天。Linux 和 Windows 先核对清单摘要和各包内容的 SHA-256，再解压各自的 amd64 发行包，运行对应标签的冒烟脚本。

全部检查通过后，发布任务复核标签指向、清单摘要和 13 个文件。已有附件必须逐一下载并与本次打包结果一致。脚本只补传缺失文件，上传后再下载核验。若发现多余附件或同名文件内容不同，立即停止。重试时优先重跑失败任务，以复用本次打包的文件。重新打包可能改变归档摘要，不能覆盖原附件。GitHub Release 验收成功后才上传正式 WebDAV 镜像。

仅在用户要求发布时执行以下步骤。

1. 核对工作区和目标提交。将[更新日志](../../CHANGELOG.md)的 `[Unreleased]` 改为 `[X.Y.Z] - YYYY-MM-DD`。[发布说明脚本](../../scripts/release-notes.sh)只提取该版本段。
2. 运行 `make ci`。确认目标提交包含版本说明，再推送指向该提交的 `vX.Y.Z` 标签。重试时手动触发 [Release](../../.github/workflows/release.yml)，不要移动已有标签。
3. 核对远端测试、集成检查、加固检查及 Linux、Windows 的启动结果。确认 GitHub Release 的标签、提交、说明、六个发行包和校验文件。Ubuntu 交叉编译两个 macOS 发行包。如需验证 macOS 启动行为，在 Mac 上运行上文的冒烟脚本。
4. 分别核对 WebDAV 镜像、Homebrew 和 Pushover 结果。Homebrew 任务在 Ubuntu 上检查最新正式版和现有配方版本。任务下载 macOS 和 Linux 各两个架构的发行包，逐个比对打包阶段记录的 SHA-256。仅在 `Formula/tinysync.rb` 有变化时提交。推送前再次检查最新正式版。标签已过期或配方版本更高时跳过更新，通知显示 `SKIPPED`。发布工作流不执行 Homebrew 安装或测试。
