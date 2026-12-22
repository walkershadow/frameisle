package handler

import (
	"github.com/gin-gonic/gin"
	"net/http"
	"strconv"
	"time"
	"yingce/backend/internal/service"
)

func registerHall(r *gin.RouterGroup, svc *service.Service) {
	r.GET("/public/inspirations/hall", func(c *gin.Context) {
		items, err := svc.ListHall(nil)
		if err != nil {
			failService(c, err)
			return
		}
		c.Header("Cache-Control", "no-store")
		ok(c, items)
	})
	r.GET("/public/inspirations/hall/:id/:edition", func(c *gin.Context) {
		prompt, err := svc.HallPrompts(c.Param("id"), c.Param("edition"))
		if err != nil {
			failService(c, err)
			return
		}
		c.Header("Cache-Control", "no-store")
		ok(c, gin.H{"prompt": prompt})
	})
	r.GET("/public/inspirations/hall/:id/:edition/:slot", func(c *gin.Context) {
		slot, err := strconv.Atoi(c.Param("slot"))
		if err != nil {
			fail(c, 400, err)
			return
		}
		delivery, err := svc.HallDelivery(c.Param("id"), c.Param("edition"), slot, c.GetHeader("Range"))
		if err != nil {
			failService(c, err)
			return
		}
		serveResourceDelivery(c, delivery, "private, no-store", "inline")
	})
	r.GET("/admin/inspirations/hall", func(c *gin.Context) {
		u, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		items, err := svc.ListHall(u)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, items)
	})
	r.PATCH("/admin/inspirations/hall/:id", func(c *gin.Context) {
		u, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var in service.HallEdit
		if err := c.ShouldBindJSON(&in); err != nil {
			fail(c, 400, err)
			return
		}
		if err := svc.EditHall(u, c.Param("id"), in); err != nil {
			failService(c, err)
			return
		}
		ok(c, true)
	})
	r.POST("/inspirations/hall/:id/:edition/copy", func(c *gin.Context) {
		u, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		policy, available := loadRuntimePolicy(c, svc)
		if !available || !enforceRateLimit(c, "resources-import:"+u.ID, policy.Request.ResourceImportPerMinute, time.Minute) {
			return
		}
		result, err := svc.CopyHall(c.Request.Context(), u, c.Param("id"), c.Param("edition"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, result)
	})
	for _, action := range []string{"preview", "submit"} {
		r.POST("/inspirations/hall/"+action, func(c *gin.Context) {
			u, err := currentUser(c, svc)
			if err != nil {
				failService(c, err)
				return
			}
			if !enforceRateLimit(c, "hall:"+action+":"+u.ID, 30, time.Minute) {
				return
			}
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 100000)
			var in service.HallInput
			if err := c.ShouldBindJSON(&in); err != nil {
				fail(c, 400, err)
				return
			}
			var result any
			if action == "preview" {
				result, err = svc.PreviewHall(u, in)
			} else {
				result, err = svc.SubmitHall(u, in)
			}
			if err != nil {
				failService(c, err)
				return
			}
			ok(c, result)
		})
	}
}
