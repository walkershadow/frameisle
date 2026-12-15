package logging

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func TestDailyRetentionAndReopen(t *testing.T) {
	dir := t.TempDir()
	w, err := NewDailyWriter(dir, "runtime", 14)
	if err != nil {
		t.Fatal(err)
	}
	w.now = func() time.Time { return time.Date(2026, 12, 15, 1, 0, 0, 0, time.UTC) }
	for _, name := range []string{"runtime-2026-12-01.log", "runtime-2026-12-02.log", "requests-2026-12-01.log", "keep.txt"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("old\n"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Cleanup(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "runtime-2026-12-01.log")); !os.IsNotExist(err) {
		t.Fatal("expired file retained")
	}
	for _, name := range []string{"runtime-2026-12-02.log", "requests-2026-12-01.log", "keep.txt"} {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Fatal(err)
		}
	}
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := w.Write([]byte("record\n")); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	// A new process/writer appends to the same day's existing file.
	w2 := &DailyWriter{dir: dir, prefix: "runtime", days: 14, now: w.now}
	if _, err := w2.Write([]byte("restart\n")); err != nil {
		t.Fatal(err)
	}
	p, err := os.ReadFile(filepath.Join(dir, "runtime-2026-12-15.log"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(string(p), "\n") != 21 {
		t.Fatalf("records lost: %q", p)
	}
	w.now = func() time.Time { return time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC) }
	if _, err := w.Write([]byte("next day\n")); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(filepath.Join(dir, "runtime-2026-12-16.log"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("file permissions: %v %v", info, err)
	}
}

func TestRequestAuditPreservesHTTPAndRedacts(t *testing.T) {
	gin.SetMode(gin.TestMode)
	var output bytes.Buffer
	r := gin.New()
	r.Use(RequestAudit(&output), Recovery())
	request := `{"model":"MODEL_000010","prompt":"a boat","apiKey":"private-key","inputJson":"{\"password\":\"nested-secret\",\"seconds\":5}","url":"https://host/path?token=secret"}`
	r.POST("/api/tasks", func(c *gin.Context) {
		p, _ := io.ReadAll(c.Request.Body)
		if string(p) != request {
			t.Error("request modified")
		}
		c.Set("canvas.audit_user_id", "user-1")
		c.Header("X-Request-ID", "req-1")
		c.JSON(403, gin.H{"code": 40301, "reason": "quota_exceeded", "msg": "积分不足"})
	})
	rec := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/api/tasks?token=query-secret", strings.NewReader(request))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer header-secret")
	r.ServeHTTP(rec, req)
	if rec.Code != 403 || !strings.Contains(rec.Body.String(), "quota_exceeded") {
		t.Fatal(rec)
	}
	for _, secret := range []string{"private-key", "nested-secret", "query-secret", "header-secret", "https://"} {
		if strings.Contains(output.String(), secret) {
			t.Fatalf("secret leaked: %s", secret)
		}
	}
	var entry map[string]any
	if err := json.Unmarshal(output.Bytes(), &entry); err != nil {
		t.Fatal(err)
	}
	if entry["user_id"] != "user-1" || entry["request_id"] != "req-1" || entry["response"].(map[string]any)["reason"] != "quota_exceeded" {
		t.Fatal(entry)
	}
	if entry["request"].(map[string]any)["prompt"] != "a boat" {
		t.Fatal("diagnostic payload lost")
	}
}

func TestRequestAuditLimitsAndStreams(t *testing.T) {
	var b auditBuffer
	_, _ = b.Write([]byte(strings.Repeat("x", auditBodyLimit+100)))
	if b.Len() != auditBodyLimit || auditJSON(&b, "application/json").(map[string]any)["omitted"] != "body_limit" {
		t.Fatal("unbounded body")
	}
	var output bytes.Buffer
	r := gin.New()
	r.Use(RequestAudit(&output))
	r.GET("/api/tasks/:id/text-events", func(c *gin.Context) {
		c.Header("Content-Type", "text/event-stream")
		c.Writer.WriteString("data: secret-stream\n\n")
		c.Writer.Flush()
	})
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, httptest.NewRequest("GET", "/api/tasks/t1/text-events", nil))
	if !rec.Flushed || !strings.Contains(rec.Body.String(), "secret-stream") || strings.Contains(output.String(), "secret-stream") {
		t.Fatal("stream semantics changed or content leaked")
	}
}

func TestPersistentLogConfigRejectsInvalidRetention(t *testing.T) {
	t.Setenv("CANVAS_LOG_RETENTION_DAYS", "0")
	if _, _, _, err := PersistentLogs(t.Context(), t.TempDir()); err == nil {
		t.Fatal("invalid retention accepted")
	}
}
