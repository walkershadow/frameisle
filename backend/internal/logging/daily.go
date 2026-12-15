package logging

import (
	"context"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// DailyWriter owns only its prefix's dated files. UTC dates include today in retention.
type DailyWriter struct {
	mu          sync.Mutex
	dir, prefix string
	days        int
	now         func() time.Time
}

func NewDailyWriter(dir, prefix string, days int) (*DailyWriter, error) {
	if days < 1 || days > 3650 {
		return nil, fmt.Errorf("log retention days must be between 1 and 3650")
	}
	if prefix != "runtime" && prefix != "requests" {
		return nil, fmt.Errorf("invalid log prefix")
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, err
	}
	w := &DailyWriter{dir: dir, prefix: prefix, days: days, now: time.Now}
	if err := w.Cleanup(); err != nil {
		return nil, err
	}
	if _, err := w.Write(nil); err != nil {
		return nil, err
	}
	return w, nil
}

func (w *DailyWriter) Write(p []byte) (n int, err error) {
	defer func() {
		if err != nil && Every("persistent-log-write-"+w.prefix, time.Minute) {
			fmt.Fprintln(os.Stderr, "persistent log write failed:", w.prefix, err)
		}
	}()
	w.mu.Lock()
	defer w.mu.Unlock()
	// Reopen on every record: no stale descriptors across rotation or shutdown.
	f, err := os.OpenFile(filepath.Join(w.dir, w.prefix+"-"+w.now().UTC().Format("2006-01-02")+".log"), os.O_WRONLY|os.O_CREATE|os.O_APPEND, 0600)
	if err != nil {
		return 0, err
	}
	n, err = f.Write(p)
	closeErr := f.Close()
	if err == nil {
		err = closeErr
	}
	return n, err
}

func (w *DailyWriter) Cleanup() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	entries, err := os.ReadDir(w.dir)
	if err != nil {
		return err
	}
	now := w.now().UTC()
	cutoff := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC).AddDate(0, 0, 1-w.days)
	for _, entry := range entries {
		if !entry.Type().IsRegular() {
			continue
		}
		name := entry.Name()
		if !strings.HasPrefix(name, w.prefix+"-") || !strings.HasSuffix(name, ".log") {
			continue
		}
		day, err := time.Parse("2006-01-02", strings.TrimSuffix(strings.TrimPrefix(name, w.prefix+"-"), ".log"))
		if err == nil && day.Before(cutoff) {
			if err := os.Remove(filepath.Join(w.dir, name)); err != nil {
				return err
			}
		}
	}
	return nil
}

// PersistentLogs starts cleanup even when there is no traffic. Call stop before exit.
func PersistentLogs(ctx context.Context, dataDir string) (io.Writer, io.Writer, func(), error) {
	days := 14
	if raw := strings.TrimSpace(os.Getenv("CANVAS_LOG_RETENTION_DAYS")); raw != "" {
		value, err := strconv.Atoi(raw)
		if err != nil || value < 1 || value > 3650 {
			return nil, nil, nil, fmt.Errorf("CANVAS_LOG_RETENTION_DAYS must be between 1 and 3650")
		}
		days = value
	}
	dir := strings.TrimSpace(os.Getenv("CANVAS_LOG_DIR"))
	if dir == "" {
		dir = filepath.Join(dataDir, "logs")
	}
	runtime, err := NewDailyWriter(dir, "runtime", days)
	if err != nil {
		return nil, nil, nil, err
	}
	requests, err := NewDailyWriter(dir, "requests", days)
	if err != nil {
		return nil, nil, nil, err
	}
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				for _, w := range []*DailyWriter{runtime, requests} {
					if err := w.Cleanup(); err != nil {
						fmt.Fprintln(os.Stderr, "persistent log cleanup failed:", err)
					}
				}
			}
		}
	}()
	return io.MultiWriter(os.Stderr, runtime), requests, func() { cancel(); <-done }, nil
}
