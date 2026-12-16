package handler

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"yingce/backend/internal/model"
	"yingce/backend/internal/service"
)

func registerRewardRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.GET("/admin/reward-policy", func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		p, err := svc.AdminRewardPolicy(user)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, p)
	})
	r.PATCH("/admin/reward-policy", func(c *gin.Context) {
		user, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10)
		var req struct {
			Version *int64             `json:"version" binding:"required"`
			Enabled *bool              `json:"enabled" binding:"required"`
			Tiers   []model.RewardTier `json:"tiers" binding:"required"`
		}
		if err = c.ShouldBindJSON(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		p, err := svc.UpdateRewardPolicy(user, *req.Version, *req.Enabled, req.Tiers)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, p)
	})
}
