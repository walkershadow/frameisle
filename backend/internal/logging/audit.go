package logging

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

const auditBodyLimit = 1 << 20

type auditBuffer struct {
	bytes.Buffer
	size int
}

func (b *auditBuffer) Write(p []byte) (int, error) {
	b.size += len(p)
	if left := auditBodyLimit - b.Len(); left > 0 {
		if left > len(p) {
			left = len(p)
		}
		_, _ = b.Buffer.Write(p[:left])
	}
	return len(p), nil
}

type auditBody struct {
	io.Reader
	io.Closer
}
type auditResponse struct {
	gin.ResponseWriter
	body *auditBuffer
}

func (w *auditResponse) Write(p []byte) (int, error) {
	n, err := w.ResponseWriter.Write(p)
	_, _ = w.body.Write(p[:n])
	return n, err
}
func (w *auditResponse) WriteString(p string) (int, error) { return w.Write([]byte(p)) }

// Body capture is restricted to generation commands. Auth, admin secrets, uploads,
// downloads and SSE retain metadata only; headers/query strings are never persisted.
func auditGenerationPath(path string) bool {
	return path == "/api/tasks" || path == "/api/workbench/tasks" ||
		(strings.HasPrefix(path, "/api/tasks/") && (strings.HasSuffix(path, "/retry") || strings.HasSuffix(path, "/recover-media"))) ||
		strings.HasPrefix(path, "/api/creation/") ||
		(strings.HasPrefix(path, "/api/teams/") && strings.Contains(path, "/tasks"))
}

func RequestAudit(output io.Writer) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		capture := c.Request.Method == http.MethodPost && auditGenerationPath(c.Request.URL.Path)
		var request, response auditBuffer
		if capture {
			if c.Request.Body != nil {
				c.Request.Body = &auditBody{Reader: io.TeeReader(c.Request.Body, &request), Closer: c.Request.Body}
			}
			c.Writer = &auditResponse{ResponseWriter: c.Writer, body: &response}
		}
		c.Next()
		route := c.FullPath()
		if route == "" {
			route = "<unmatched>"
		}
		record := map[string]any{
			"time": start.UTC().Format(time.RFC3339Nano), "method": c.Request.Method,
			"route": route, "status": c.Writer.Status(), "latency_ms": time.Since(start).Milliseconds(),
			"request_id": c.Writer.Header().Get("X-Request-ID"), "trace_id": c.Writer.Header().Get("X-Canvas-Trace-ID"),
			"user_id": c.GetString("canvas.audit_user_id"),
		}
		if strings.Contains(route, "/tasks/:id") {
			record["task_id"] = redactAuditValue(c.Param("id"))
		}
		if capture {
			record["request"] = auditJSON(&request, c.GetHeader("Content-Type"))
			record["response"] = auditJSON(&response, c.Writer.Header().Get("Content-Type"))
		}
		encoded, err := json.Marshal(record)
		if err == nil {
			_, err = output.Write(append(encoded, '\n'))
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "request audit write failed:", err)
		}
	}
}

func auditJSON(b *auditBuffer, contentType string) any {
	if b.size == 0 {
		return map[string]any{"omitted": "empty_or_unread"}
	}
	if b.size > auditBodyLimit {
		return map[string]any{"omitted": "body_limit", "bytes": b.size}
	}
	mediaType, _, _ := mime.ParseMediaType(contentType)
	if mediaType != "application/json" {
		return map[string]any{"omitted": "non_json", "bytes": b.size}
	}
	var value any
	decoder := json.NewDecoder(bytes.NewReader(b.Bytes()))
	decoder.UseNumber()
	if err := decoder.Decode(&value); err != nil {
		return map[string]any{"omitted": "invalid_json", "bytes": b.size}
	}
	return redactAuditValue(value)
}

var auditURL = regexp.MustCompile(`(?i)(?:https?://|data:)[^\s<>"']+`)
var auditCredential = regexp.MustCompile(`(?i)(?:bearer\s+[^\s"']+|sk-[a-z0-9_-]+)`)

func redactAuditValue(value any) any {
	switch v := value.(type) {
	case map[string]any:
		for key, item := range v {
			normalized := strings.ToLower(strings.NewReplacer("_", "", "-", "").Replace(key))
			if strings.Contains(normalized, "token") || strings.Contains(normalized, "secret") || strings.Contains(normalized, "password") || strings.Contains(normalized, "apikey") || strings.Contains(normalized, "authorization") || strings.Contains(normalized, "cookie") || strings.Contains(normalized, "header") || normalized == "credential" || normalized == "credentials" || normalized == "base64" {
				v[key] = "[redacted]"
			} else {
				v[key] = redactAuditValue(item)
			}
		}
	case []any:
		for i := range v {
			v[i] = redactAuditValue(v[i])
		}
	case string:
		// Task inputJson and provider error strings may themselves contain JSON.
		trimmed := strings.TrimSpace(v)
		if strings.HasPrefix(trimmed, "{") || strings.HasPrefix(trimmed, "[") {
			var nested any
			decoder := json.NewDecoder(strings.NewReader(v))
			decoder.UseNumber()
			if decoder.Decode(&nested) == nil {
				encoded, err := json.Marshal(redactAuditValue(nested))
				if err == nil {
					return string(encoded)
				}
			}
		}
		return auditCredential.ReplaceAllString(auditURL.ReplaceAllString(v, "[url redacted]"), "[redacted]")
	}
	return value
}
