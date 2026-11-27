# TinySync

TinySync 是统一同步应用：文件域把同步源（网络存储或运行主机目录）的文件单向同步到本地，镜像域把容器镜像复制到自建 Registry，并通过受控的公开 URL 把同步结果分享出去。本文件是领域术语表。

## 同步源域

**同步源（Source）**：
源端普通文件树的配置身份，按类型经统一 Remote 接口读取。Local 是运行主机
的目录，与 WebDAV / S3 / SFTP / SMB / GitHub Release / HTTP 文件服务共用
单向同步引擎。
_Avoid_: 本地同步引擎、双向同步

**源根目录（LocalConfig.Root）**：
Local Source 的 canonical native 绝对路径。不是 Job 的目标目录，也不是
Source-relative 逻辑路径。

**源端路径（Job.RemoteRoot）**：
Source 内以 `/` 分隔的逻辑路径，`/` 表示源根。Local 的实际读取子树由
LocalConfig.Root 与该逻辑路径共同决定，与 Job.LocalRoot 不得相同或互相包含。

## HTTP 文件源域

**服务地址（HTTPConfig.BaseURL）**：
HTTP 文件源的只读根 URL，canonical form 为补齐尾 `/` 的 clean http(s)
URL；该 URL 本身即 Source 的 `/`，不设独立 remote_root（ADR 0009）。
_Avoid_: endpoint（WebDAV/S3 语境）、remote_root

**服务类型（HTTPConfig.ListingMode）**：
目录索引的表现形式：auto（按响应形态自动识别）/ nginx / caddy /
miniserve。nginx 与 miniserve 等只是 profile 差异，不是 Source 类型。
_Avoid_: 协议类型（Source Type 只有 http）

**目录条目上限（HTTPConfig.CaddyFileLimit）**：
与 Caddy `file_server browse.file_limit` 一致的扫描完整性参数
（默认 10000）；单目录 caddy listing 达到该值即整轮扫描失败，
防止截断快照授权 Mirror 误删除。属于安全参数，不是远端身份。
_Avoid_: 分页大小、软限制

## 任务域

**任务（Job）**:
统一任务域的配置身份：一张 jobs 表经 kind + config_json 承载全部任务类型；
调度、运行与执行历史是任务类型的公共部分。公共调度不含领域逻辑——统一域
（internal/job）不 import 任何领域引擎包（internal/syncjob / internal/oci）。
_Avoid_: SyncJob（包名已退役为文件引擎）、同步任务（作为全部类型的统称时）

**任务类型（Job Kind）**:
任务在 file（文件同步）、oci（镜像同步）与 git（规划中占位，创建被拒）之间
的判别字段，创建时确定、不可变更；领域差异全部封装在 config_json 内。
_Avoid_: 协议（协议是 Source 的类型语义）

## 镜像域

**Registry 配置（Registry）**:
镜像同步目标与凭据的配置身份：primary 为真实 Registry（主机、凭据、TLS 选项、
strip 前缀与路径转换），mirror 是上游主机的加速器列表，用于读取源镜像。
同一 mirror 配置的加速地址共用可选凭据和连接选项。
凭据以明文列存储于 registries 表，数据库与备份须按同等敏感级别保护。
_Avoid_: 镜像源（mirror 不是同步目标）、仓库配置（与 Git 仓库无关）

**镜像同步（Image Sync）**:
kind=oci 的任务类型：把源镜像引用复制到 primary Registry，按平台过滤，
目标已存在同 Digest 镜像时跳过；不落本地文件树，与文件同步引擎互不依赖。
_Avoid_: 拉取到本地、docker pull（非 docker CLI 语义）

**源镜像（Source Image）**:
镜像同步任务配置中展开后的 `仓库:标签` 引用；手动触发可用子集覆盖本轮运行
的配置快照，不落库。
_Avoid_: mirror（加速器概念）、上游（mirror 行的 host 才是上游主机）

## 共享域

**共享（Share）**:
一条把本地文件、目录或同步任务本地根暴露为公开 URL 的显式策略；包含名称、启停与过期。
_Avoid_: 发布、Publish、PublishedFile、公开策略

**共享名称（Slug）**:
共享在公开 URL `/shared/` 之下的唯一标识段；由用户自定义或系统随机生成，二者同一字段、无独立展示名。
_Avoid_: public_path、公开路径、分享链接名

**共享目标（Target）**:
共享指向的本地路径：单文件、目录，或同步任务（Job）的本地根。创建时必须已存在于磁盘，创建后与 Job 生命周期解耦。
_Avoid_: local_path（API 字段名除外）

**浏览页**:
`/shared/<slug>`，唯一公开页面；展示共享目录的内容或被单独共享的文件。

**文件直链**:
`/shared/<slug>/<路径>` 指向具体文件的公开下载链接；指向目录或不存在内容的直链不可服务。

**同形 404**:
不可服务（禁用、过期、目标缺失、路径逃逸）的共享在直链侧与不存在的共享返回同样响应，不泄露存在性。

**可服务**:
共享处于启用且未过期的状态；是公开浏览和直链可用的共同前提。

## 运行域

**工作项（Work Item）**:
一轮运行计划处理的单个动作——文件任务的下载、更新、跳过、释放或删除，镜像任务的逐镜像复制或跳过；是运行进度的计量单位，在计划完成后确定、不再增减。
_Avoid_: 文件数（与远端扫描到的文件数是不同概念）、任务

**运行进度（Run Progress）**:
一轮运行在执行过程中的瞬时完成情况：当前阶段、已完成工作项数与在途文件字节量。只存在于运行期间，进程内存态，不持久化。
_Avoid_: 实时统计（与最终统计 RunStats 是不同事实）

**已取消（Canceled）**:
用户手动停止导致的运行终态（run 级与文件级明细同用）；服务关闭、超时等非用户意愿的中断不属于取消，仍记失败。
_Avoid_: 中止、终止、aborted、interrupted

**断点文件（Partial File）**:
未完成传输的确定性临时文件 `.tinysync-part-v1-<target>-<remote>`，
文件名编码 Job + 本地路径 + 远端指纹身份；其长度即断点位置，可跨
run 与进程重启续传（ADR 0010）。不是 managed file，永不参与 Mirror
删除授权，完成校验前不触碰目标。
_Avoid_: 临时文件（与 legacy 随机临时文件混淆）、checkpoint、下载会话

## 凭据域

**凭据（Credential）**:
一条命名的 secret 记录，独立于任何单个同步源存在，可被多个同步源同时引用；由用户显式创建、更新与删除。SSH 私钥形态下，私钥与其解密口令是不可分割的整体，随凭据存取。
_Avoid_: 密钥库、秘钥、钥匙串

**凭据引用（Credential Reference）**:
同步源配置中指向凭据的指针；一个源至多引用一条凭据。引用凭据的源不得再内联持有同类 secret——引用与内联互斥。
_Avoid_: 绑定、关联、外键

**内联凭据（Inline Credential）**:
直接存放在单个同步源自身之内的 secret（旧形态，继续可用）；与凭据引用并存但不混用。
_Avoid_: 私有凭据、本地凭据

**主机密钥指纹（Host Key Fingerprint）**:
SFTP 服务器主机公钥的 SHA256 标识，用于严格校验连接目标是否可信；属于同步源的连接配置。
_Avoid_: 指纹（单独使用时与公钥指纹混淆）

**公钥指纹（Public Key Fingerprint）**:
由凭据中的私钥派生的公钥 SHA256 标识，用于在人面前区分多把钥匙；随私钥内容唯一确定，不可手改，不参与任何校验决策。
_Avoid_: 指纹（单独使用时与主机密钥指纹混淆）、密钥 ID
