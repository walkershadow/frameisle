package handler

import (
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"io"
	"mime"
	"net/http"
	"yingce/backend/internal/service"
)

func RegisterManualGrantRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.GET("/admin/users/:id/restricted-grants", func(c *gin.Context) {
		actor, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		grants, err := svc.AdminUserRestrictedGrants(c.Request.Context(), actor, c.Param("id"))
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"grants": grants})
	})
	r.POST("/admin/users/:id/restricted-grants", func(c *gin.Context) {
		contentType, _, err := mime.ParseMediaType(c.GetHeader("Content-Type"))
		if err != nil || contentType != "application/json" {
			fail(c, http.StatusUnsupportedMediaType, errors.New("只接受 application/json"))
			return
		}
		actor, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if err := svc.RequireAdmin(actor); err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 32<<10)
		var req service.ManualGrantRequest
		decoder := json.NewDecoder(c.Request.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&req); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			fail(c, http.StatusBadRequest, errors.New("请求格式无效"))
			return
		}
		grant, err := svc.GrantUserRestrictedCredits(c.Request.Context(), actor, c.Param("id"), req)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"grant": grant})
	})
}
