# 开发与验证

使用 [go.mod](../../go.mod) 指定的 Go 版本和 Node.js 26、pnpm 12.31.0。在仓库根目录运行 `make setup` 安装工具和依赖，检查锁文件差异。全部命令见 [Makefile](../../Makefile) 和 `make help`。

## 本地运行

```sh
make build
./tinysync serve --datadir "$(mktemp -d)" --port 19466
```

同步测试另用临时源目录和目标目录。端口和并发参数见[配置与 API](../guides/configuration.md)。

## 改动与检查

| 改动 | 交付前检查 |
| --- | --- |
| 仅文档 | 核对链接、路径、命令和功能描述。运行 `git diff --check`，新文件另用 `git diff --no-index --check /dev/null <文件>` |
| 代码、测试、脚本或工具配置 | 运行 `make check`，检查 Go 格式、依赖、vet 和 Web 的 Oxlint、Oxfmt、TypeScript。运行 `make test` 执行 Go 和 Vitest 测试 |
| 前端构建或嵌入资源 | 追加 `make build` 验证 Web UI 嵌入 |
| 启动、版本或打包 | 追加[构建与发布](release.md)中的启动检查或平台构建 |

定位问题可单跑 `make web-check`、`make go-test`、`make web-lint`、`make web-typecheck` 或 `make web-test`。跨仓库标准入口 `make go-check`、`make go-test`、`make go-build` 分别对应 Go 侧静态检查（`make check` 的 Go 部分）、Go 测试和无 Web 依赖的编译检查。修复后重跑完整检查。不要放宽规则或跳过测试。无法完成时说明阻塞和未验证范围。组件测试不覆盖真实浏览器操作。

## 常用命令

- `make fmt` 修改 Go 和 Web 源码格式。原来的 `make format` 仍可用。
- `make ci-install` 安装固定版本的开发工具和锁定依赖。`make ci` 顺序执行依赖安装、静态检查、两端测试和本机生产构建。
- `make test GO_COVERAGE=1` 在同一轮 Go 测试中生成 `coverage/backend.out` 和 `coverage/backend.html`。仅需后端报告时使用 `make coverage`。
- `make go-build` 不需要 Node.js。带 Web UI 的二进制构建和冒烟验证见[构建与发布](release.md)。

## 实现约定

- 保持 `CGO_ENABLED=0`。按 Makefile 配置整理 Go 导入。错误保留操作、目标和底层原因，支持 `errors.Is/As`。
- Web 使用严格 TypeScript 和[类型化 API 客户端](../../web/src/api.ts)。遵循 [Oxlint 规则](../../web/.oxlintrc.json)和 [Oxfmt 配置](../../web/.oxfmtrc.json)，只格式化相关文件。
- API 变更同步更新前后端和测试。覆盖成功与失败路径，区分 API 404、错误方法和 SPA 回退。
- 配置测试覆盖默认值、环境变量、命令行优先级和无效输入。
