# 同步扫描基准对比

2026-09-21，Apple M1 Max，darwin/arm64，Go 1.27.1。每项采样时长 1 秒。比较文件中的 benchmarks 路径为原始录制路径。

| 阶段 | 基线 | 对照 | 统计 |
|---|---|---|---|
| 初测，5 次 | [da41fe3](results/p1-before.meta) | [258d562](results/p1-after.meta) | [初测结果](comparisons/p1-scan-before-after.txt) |
| 复测，10 次 | [da41fe3](results/p1-before-10.meta) | [2fa0f77](results/p1-final.meta) | [复测结果](comparisons/p1-scan-final.txt) |

复测中，S3 一万项平铺和深层扫描的单次耗时分别减少 9.76% 和 13.36%。平铺扫描的分配次数增加 69.30%。这些数据只适用于该基准环境，不能推算生产网络吞吐量。

[原始样本与环境](results/)按同名 .bench 和 .meta 配对。复测请遵循[录制指南](../../agents/benchmarks.md)。
