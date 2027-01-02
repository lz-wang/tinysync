# Benchmarks

性能基准的录制与对比。目标：优化前后数据**同硬件、同 Go 版本、同
benchmark 文件版本**可比，作为优化决策依据；wall-clock 指标不作为
CI 门禁（见 `make hardening` 的注释与 `internal/*/benchmark_test.go`
中的确定性请求计数指标）。

## 目录结构

```text
benchmarks/
├── README.md            # 工具入口
├── results/             # 录制的原始结果（工作目录）
│   ├── <name>.bench     # 标准 go test benchmark 输出，benchstat 可直接消费
│   └── <name>.meta      # 录制环境 metadata（key=value）
└── comparisons/         # benchstat 对比输出（工作目录）
    └── <base>-vs-<new>.txt
```

## `.bench` 格式

标准 `go test -bench` 输出，不含任何自定义内容，保证
`benchstat before.bench after.bench` 可直接使用。

## `.meta` 格式

```text
commit=<录制时 HEAD 完整 SHA>
dirty=false
date=<UTC ISO8601>
go_version=go1.x.x
goos=<GOOS>
goarch=<GOARCH>
cpu=<CPU 型号；获取失败留空>
count=<采样次数>
benchtime=<每 benchmark 时长>
```

刻意不记录 hostname、用户名、HOME 与绝对工作目录：机器标识不进仓库。

## 录制流程

长时间测试须事先取得用户同意。

```bash
# 1. tracked 工作树必须干净（未跟踪文件不影响）——.bench 必须能
#    准确对应一个 commit SHA。
make benchmark-record NAME=example-before

# 2. 完成优化后（同一台机器）：
make benchmark-record NAME=example-after

# 3. 对比：
make benchmark-compare \
    BASE=benchmarks/results/example-before.bench \
    NEW=benchmarks/results/example-after.bench
# 输出 -> benchmarks/comparisons/example-before-vs-example-after.txt
```

参数默认 `BENCH_COUNT=10`、`BENCH_TIME=1s`（benchstat 的 95% 置信
区间需要 ≥ 6 个样本，10 个样本保证对比输出带区间而非 `± ∞`）；
benchstat 版本固定于 `Makefile` 的 `BENCHSTAT_VERSION`。

## 跨 Go 版本可比性

`.meta` 记录的 `go_version` 是可比性前提：**不同 Go 版本录制的
`.bench` 不直接做 benchstat 对比**——compiler、runtime、GC 与
scheduler 的变化会混入 trend，无法与代码变更的影响区分。建立长期
性能历史（v0.10 → v0.11 → …）时先确认两端的 `go_version` 一致；
工具链升级后的第一份录制作为新基线。

## 指标解读

- **确定性算法指标**（PROPFIND/op、listobjects/op、单测断言的
  ReadDir 次数）：协议请求规模是算法属性，优化目标是把它从「目录数
  主导」降为「页数主导」；这类指标同时是单元测试断言。
- **耗时与内存分配**（ns/op、B/op、allocs/op）：仅用于记录与
  benchstat 对比，不作硬阈值。

## 各协议 benchmark 的数据面

WebDAV / SFTP / S3 的 benchmark 走进程内真实协议栈；**SMB 无进程内
server 可用**（真实 Samba 属 env-gated 集成测试，见
`internal/e2e/smb_integration_test.go` 与 `make integration-smb`），
`internal/source/smb/benchmark_test.go` 的数据面为内存 fake conn：
度量的是 adapter 层（remotePath 映射、toFileInfo 转换、walkDirectory
枚举、PageSlice 切页、ReadCloser 包装），不含网络往返。SMB 的
wall-clock 基线只用于 adapter 层优化的相对对比；真实网络吞吐
（SMB 是典型高延迟网络文件协议）以集成环境的实测为准。

## 保存结果

从仓库根目录录制。完成比较后，将需要留存的脱敏样本、元数据和摘要放入同一份日期报告，参见[同步扫描对比](../reports/2026-09-21-scan/README.md)。临时输出留在本地。
