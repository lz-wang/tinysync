package api

import (
	"github.com/gin-gonic/gin"

	"tinysync/internal/auth"
	"tinysync/internal/oci"
)

// registerOciRoutes 注册 OCI 领域端点（handler 在 internal/oci 内实现，
// 本层只做路由与 scope 中间件）。svc 为 nil 时跳过注册（依赖缺失由
// 未知路径 404 兜底）。
//
// 只读令牌可查询 Registry 列表与镜像状态。配置变更和使用已存凭据
// 访问远端的 tags / inspect / remote 接口需要读写权限。
func registerOciRoutes(group *gin.RouterGroup, svc *oci.Service) {
	if svc == nil {
		return
	}
	h := oci.NewHandlers(svc)
	group.GET("/registries", requireScope(auth.ScopeRead), h.ListRegistries)
	group.POST("/registries", requireScope(auth.ScopeWrite), h.CreateRegistry)
	group.PATCH("/registries/:id", requireScope(auth.ScopeWrite), h.UpdateRegistry)
	group.DELETE("/registries/:id", requireScope(auth.ScopeWrite), h.DeleteRegistry)

	group.GET("/images", requireScope(auth.ScopeRead), h.ListImages)
	group.GET("/images/tags", requireScope(auth.ScopeWrite), h.ListImageTags)
	group.GET("/images/inspect", requireScope(auth.ScopeWrite), h.InspectImage)
	group.GET("/images/inspect/platform", requireScope(auth.ScopeWrite), h.InspectImagePlatform)
	group.GET("/remote/repositories", requireScope(auth.ScopeWrite), h.SearchRemoteRepositories)
	group.GET("/remote/tags", requireScope(auth.ScopeWrite), h.ListRemoteTags)
}
