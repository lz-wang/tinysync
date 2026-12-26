package oci

import (
	"tinysync/internal/oci/image"
	"tinysync/internal/oci/registry"
)

// snapshotResolver 是 registry.Resolver 的 registries 表快照实现：
// 每轮运行 / 每次查询前由 Service 从存储读出全部行构建，运行期间配置
// 变更不影响进行中的快照（与统一 Runner 的配置快照路径同构）。
//
// docker.io 特判（跳过 primary、mirror 优先）在这里随 resolver 走，
// 引擎（registry.Client）内不出现任何主机名特判。Mirror 与上游使用各自的凭据。
type snapshotResolver struct {
	primariesByName map[string]registry.RegistryConfig
	primariesByHost map[string][]Registry
	mirrors         map[string]registry.SourcePolicy
}

// newResolver 把 registries 行集合构建为快照 resolver（oci-sync
// parseRegistryFields 语义：Host 拆分出 namespace 后参与匹配）。
func newResolver(rows []Registry) *snapshotResolver {
	res := &snapshotResolver{
		primariesByName: make(map[string]registry.RegistryConfig),
		primariesByHost: make(map[string][]Registry),
		mirrors:         make(map[string]registry.SourcePolicy),
	}
	for _, row := range rows {
		switch row.Kind {
		case KindPrimary:
			cfg := row.RegistryConfig()
			res.primariesByName[cfg.Name] = cfg
			res.primariesByHost[cfg.Registry] = append(res.primariesByHost[cfg.Registry], row)
		case KindMirror:
			policy := registry.SourcePolicy{MirrorInfo: *infoForRegistry(row)}
			for _, address := range row.Mirrors {
				// 旧数据中的无效地址不能把请求和凭据发到默认 Registry。
				if registry.ValidMirrorAddress(address) {
					policy.Mirrors = append(policy.Mirrors, address)
				}
			}
			res.mirrors[row.Host] = policy
		}
	}
	return res
}

// RegistryByName 实现 registry.Resolver：按配置名查 primary Registry
// （mirror 行不是真实 Registry，不能作为同步目标）；不存在返回 nil。
func (r *snapshotResolver) RegistryByName(name string) *registry.RegistryConfig {
	cfg, ok := r.primariesByName[name]
	if !ok {
		return nil
	}
	return &cfg
}

// RegistryForSource 与远端查询共用命名空间匹配规则，凭据与路径转换来自同一条配置。
func (r *snapshotResolver) RegistryForSource(ref *image.ImageReference) (*registry.RegistryConfig, error) {
	row, err := repositoryRegistry(r.primariesByHost[ref.Registry], ref, "")
	if err != nil {
		return nil, err
	}
	cfg := row.RegistryConfig()
	return &cfg, nil
}

// SourcePolicy 实现 registry.Resolver：docker.io 跳过 primary（mirror
// 优先、全部失败后回退 primary）；其余主机 primary 优先。
func (r *snapshotResolver) SourcePolicy(upstreamHost string) registry.SourcePolicy {
	policy := r.mirrors[upstreamHost]
	policy.SkipPrimary = shouldSkipPrimarySourceRegistry(upstreamHost)
	return policy
}

// shouldSkipPrimarySourceRegistry 对 docker.io 直接跳过 primary，
// 走配置的 mirror（mirror 是 source pull 加速器，配置了就使用）。
// docker.io 特判随 resolver 走（oci-sync 同名逻辑移植），引擎内不出现
// 主机名特判。
func shouldSkipPrimarySourceRegistry(repoRef string) bool {
	return repoRef == "docker.io"
}

// 编译期接口断言。
var _ registry.Resolver = (*snapshotResolver)(nil)
