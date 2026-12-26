# OCI 镜像同步：配置命名空间与路径转换

如果只能向公共 Registry 的固定命名空间推送镜像，可以把上游路径编码成单个仓库名。同步到本地私有 Registry 时，再把仓库名还原成多级路径。以下示例用 CNB 存放编码后的镜像，用 Zot 保留上游路径。

| 你要做什么 | 在「同步任务」中如何设置 |
| --- | --- |
| 从上游直接同步到 CNB 或 Zot | 创建一个镜像同步任务，选择一个或两个目标 |
| 从已有的 CNB 副本同步到 Zot | 用 CNB 上的完整镜像地址作为源，只选 Zot 作为目标 |
| 先同步到 CNB，再从 CNB 同步到 Zot | 分别创建上游 → CNB 和 CNB → Zot 两个任务 |

## 配置 Registry

打开「同步源 → Registry 配置」。为需要使用的 Registry 选择「Registry（同步目标）」类型（`primary`）。即使只从 CNB 读取镜像，也要使用此类型来配置解码。`mirror` 用于加速上游访问。

将示例地址和命名空间换成你有权限访问的地址。地址中不要填写 `https://` 或 `http://`。

| 设置 | CNB | 本地 Zot |
| --- | --- | --- |
| 名称 | `cnb` | `home-zot` |
| Registry 地址 | `docker.cnb.cool/lzwang/mirrors` | `home-zot.lzwang.com` |
| 移除源 Registry 前缀 | 留空 | 留空 |
| 启用镜像路径转换 | 开启 | 关闭 |
| 路径分隔符 | `---`（三个半角连字符） | 无需填写 |
| 转换模式 | 双向（`both`） | 无需填写 |

按任务方向填写凭据。读取源镜像需要拉取权限，写入目标需要推送权限。用户名和密码都留空时，TinySync 使用匿名访问。

**转换模式只控制路径。** 选「编码」（`encode`）时，写入 CNB 会把源路径中的 `/` 换成 `---`。选「解码」（`decode`）时，从 CNB 读取会把 `---` 还原为 `/`。「双向」同时启用这两条规则。每个任务仍然只从源复制到目标。

## 从上游直接同步

1. 在「同步任务」中新建镜像同步任务。
2. 在「源镜像」中逐个输入下列镜像，每输入一个按回车添加。
3. 在「目标 Registry」中选择 `cnb`、`home-zot` 或两者。选中两者时，TinySync 分别从上游同步到两个目标。
4. 保存并手动运行任务。在「执行历史」中核对目标路径和逐镜像结果。

| 源镜像 | CNB 仓库名与标签 | Zot 仓库路径与标签 |
| --- | --- | --- |
| `alpine:3` | `docker.io---library---alpine:3` | `docker.io/library/alpine:3` |
| `valkey/valkey:8` | `docker.io---valkey---valkey:8` | `docker.io/valkey/valkey:8` |
| `ghcr.io/steveiliop56/tinyauth:latest` | `ghcr.io---steveiliop56---tinyauth:latest` | `ghcr.io/steveiliop56/tinyauth:latest` |
| `quay.io/minio/minio:latest` | `quay.io---minio---minio:latest` | `quay.io/minio/minio:latest` |

两列结果都省略了上表中的目标 Registry 地址。TinySync 只编码源仓库路径，保留目标命名空间和镜像标签。将「移除源 Registry 前缀」留空，才能保留 `docker.io` 等上游主机名。

Docker Hub 官方镜像的四种写法 `alpine:3`、`library/alpine:3`、`docker.io/alpine:3` 和 `docker.io/library/alpine:3` 都会补全为同一引用。任务中只需填写其中一种。已有命名空间的 `valkey/valkey:8` 只补全主机名。

## 从 CNB 同步到本地 Zot

如果镜像已在 CNB 上，可以直接从这一步开始。新建镜像同步任务，在「源镜像」中逐个添加 CNB 上的完整引用。将「目标 Registry」设为 `home-zot`。

```text
docker.cnb.cool/lzwang/mirrors/docker.io---library---alpine:3
docker.cnb.cool/lzwang/mirrors/docker.io---valkey---valkey:8
docker.cnb.cool/lzwang/mirrors/ghcr.io---steveiliop56---tinyauth:latest
docker.cnb.cool/lzwang/mirrors/quay.io---minio---minio:latest
```

以 Valkey 为例，TinySync 从 CNB 拉取镜像。生成目标地址时，它先去掉配置中的 `docker.cnb.cool/lzwang/mirrors/`，再把仓库名中的 `---` 还原为 `/`，最后加上 Zot 主机名。无需再次访问 Docker Hub。

运行任务后，在「执行历史」中核对以下目标引用。它们与从上游直接同步到 Zot 的结果相同。

```text
home-zot.lzwang.com/docker.io/library/alpine:3
home-zot.lzwang.com/docker.io/valkey/valkey:8
home-zot.lzwang.com/ghcr.io/steveiliop56/tinyauth:latest
home-zot.lzwang.com/quay.io/minio/minio:latest
```

如果使用两个任务中转，先确认上游 → CNB 任务已成功，再运行 CNB → Zot 任务。两个任务各自维护源镜像清单和计划。上游任务新增镜像后，还需把对应的 CNB 引用添加到下游任务。

## 同一主机有多个命名空间时如何选择配置

任务按配置名称选择目标。选择源配置时，TinySync 先匹配 Registry 主机，再按完整路径段选择最长匹配的命名空间。凭据、连接选项和路径转换规则都取自该配置。

假设在 `docker.cnb.cool` 上分别配置了主机根路径、`lzwang` 和 `lzwang/mirrors`，则源配置按下表选择。

| 源仓库（省略主机名） | 所选配置的 Registry 地址 |
| --- | --- |
| `lzwang/mirrors/docker.io---valkey---valkey` | `docker.cnb.cool/lzwang/mirrors` |
| `lzwang/mirrors-backup/app` | `docker.cnb.cool/lzwang` |
| `another/app` | `docker.cnb.cool` |

如果没有任何匹配的配置，TinySync 会尝试匿名访问。若多条配置并列匹配最长命名空间，任务会在复制前报错。请检查重复配置。地址末尾有无 `/` 都表示同一个命名空间。

## 路径不符合预期时

| 现象 | 处理方法 |
| --- | --- |
| Zot 路径中仍有 `docker.cnb.cool` 或 `---` | 检查 CNB 源配置是否匹配，转换模式是否为「解码」或「双向」，分隔符是否与已有仓库名一致。 |
| Zot 路径中多出 `lzwang/mirrors` | 在 CNB 的「Registry 地址」中填入完整命名空间。只填主机名时，解码只会去掉主机名。 |
| 两个源镜像生成相同的目标标签 | 检查是否同时添加了上游镜像和对应的 CNB 副本。同一任务内的目标引用必须唯一。 |
| 仓库名中的连字符被还原为额外的路径层级 | 解码会替换所有分隔符。若原名已含 `---`，请在首次编码前选择原名中不会出现的分隔符。 |

修改路径规则只影响后续同步。TinySync 不会自动迁移或删除旧路径下的镜像。升级前请查阅[更新日志](../../CHANGELOG.md)，确认所用版本包含 Docker Hub 路径补全和多命名空间匹配修复。
