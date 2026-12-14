package handler

import (
	"encoding/json"
	"errors"
	"github.com/gin-gonic/gin"
	"io"
	"mime"
	"net/http"
	"time"
	"yingce/backend/internal/service"
)

func RegisterCreationEventRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.POST("/creation/events", func(c *gin.Context) {
		mediaType, _, parseErr := mime.ParseMediaType(c.GetHeader("Content-Type"))
		if parseErr != nil || mediaType != "application/json" {
			fail(c, http.StatusUnsupportedMediaType, errors.New("创作事件只接受 application/json"))
			return
		}
		actor, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		if !enforceRateLimit(c, "creation-events:"+actor.ID, 120, time.Minute) {
			return
		}
		if c.GetHeader("DNT") == "1" || c.GetHeader("Sec-GPC") == "1" {
			ok(c, gin.H{"recorded": false})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		var in service.CreationEventInput
		decoder := json.NewDecoder(c.Request.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&in); err != nil {
			fail(c, http.StatusBadRequest, err)
			return
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			fail(c, http.StatusBadRequest, errors.New("请求必须只包含一个 JSON 对象"))
			return
		}
		if err := svc.RecordCreationEvent(c.Request.Context(), actor, in); err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"recorded": true})
	})
	r.GET("/admin/users/:id/creation-events", func(c *gin.Context) {
		actor, err := currentUser(c, svc)
		if err != nil {
			failService(c, err)
			return
		}
		var before time.Time
		if value := c.Query("before"); value != "" {
			before, err = time.Parse(time.RFC3339Nano, value)
			if err != nil {
				fail(c, http.StatusBadRequest, err)
				return
			}
		}
		rows, err := svc.AdminCreationEvents(c.Request.Context(), actor, c.Param("id"), before)
		if err != nil {
			failService(c, err)
			return
		}
		ok(c, gin.H{"events": rows})
	})
}
