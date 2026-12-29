package api

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"tinysync/internal/auth"
	"tinysync/internal/serversettings"
)

func registerServerSettingsRoutes(group *gin.RouterGroup, store *serversettings.Store) {
	if store == nil {
		return
	}
	group.GET("/settings", requireScope(auth.ScopeAdmin), func(c *gin.Context) {
		settings, err := store.Get(c.Request.Context())
		if err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "读取服务器信息失败"})
			return
		}
		c.JSON(http.StatusOK, settings)
	})
	group.PATCH("/settings", requireScope(auth.ScopeAdmin), func(c *gin.Context) {
		var patch serversettings.Patch
		if !strictBind(c, &patch) {
			return
		}
		settings, err := store.Update(c.Request.Context(), patch)
		switch {
		case err == nil:
			c.JSON(http.StatusOK, settings)
		case errors.Is(err, serversettings.ErrEmpty), errors.Is(err, serversettings.ErrName), errors.Is(err, serversettings.ErrURL):
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		default:
			c.JSON(http.StatusInternalServerError, gin.H{"error": "保存服务器信息失败"})
		}
	})
}
