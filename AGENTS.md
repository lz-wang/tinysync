# TinySync 协作约定

开发和测试见[开发与验证](docs/agents/development.md)。运维见[部署与维护](docs/guides/deployment.md)。发布见[构建与发布](docs/agents/release.md)。
评估性能先读[基准录制与比较](docs/agents/benchmarks.md)，对照[同步扫描报告](docs/reports/2026-09-21-scan/README.md)。用 `gh` 管理项目 GitHub Issues。

## 代码探索

- 优先用 CodeGraph 理解代码结构、定位符号和追踪调用关系。`rg` 和直接阅读源码仅用于补充或核实。
- 缺少索引时可直接建索引。索引过期或结果不完整时可强制同步。
- 若 CodeGraph 的 MCP 工具和 CLI 均不可用，先询问用户是否安装并使用，获同意后再安装。
- MCP 用 `codegraph_explore` 或 `codegraph_node`。CLI 用 `codegraph explore "<问题或符号>"` 或 `codegraph node <符号或文件>`。

## 实现边界

- 禁用 CGO。版本号只取自 Git。保留无 Node 的 Go fallback 构建。
- 文件只从源端同步到本地。Mirror 只能删除当前任务管理且大小、修改时间仍与上次写入一致的普通文件。
- `internal/job` 只管公共调度与历史，不导入文件引擎 `internal/syncjob` 或镜像引擎 `internal/oci`。
- Web 操作反馈用 `useToast`，禁止自建 Snackbar。对话框表单错误、空态和公开浏览页用内联 Alert。
- 测试用临时数据目录，不碰真实同步文件。

## 交付

- 改代码、测试、脚本或工具配置后运行 `make check` 和 `make test`。其他检查见开发指南。
- 用户可见变更写入 `CHANGELOG.md` 的 `[Unreleased]`，只用「新增」「修复」「移除」。
- 文档和交付说明优先用中文。交付时说明验证结果、未覆盖项和 Git 状态。
- 仅按用户要求提交或推送。提交遵循 Conventional Commits，类型用英文，正文用中文。

## 文档

- README 保留主要特性、快速开始和指南入口。用户操作写入 `docs/guides/`，开发规范写入 `docs/agents/`。
- 验收报告放入 `docs/reports/`，方案调研放入 `docs/research/`。按需创建 `YYYY-MM-DD-<topic>/README.md`，附件与正文同目录。
- 引用历史结论前核实版本和适用条件。移动文件后检查相对链接和附件路径。
