package app

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"yingce/backend/internal/gallery"
	"yingce/backend/internal/model"
)

type GalleryRequest = gallery.Request
type GalleryResult struct {
	Resource  *model.Resource `json:"resource"`
	Cached    bool            `json:"cached"`
	FetchMS   int64           `json:"fetchMs"`
	ProcessMS int64           `json:"processMs"`
	StoreMS   int64           `json:"storeMs"`
	TotalMS   int64           `json:"totalMs"`
}

// Bound concurrent image decodes across sessions; coalesce identical requests
// before download. The database's owner/upload-key index also protects multiple replicas.
var gallerySlots = make(chan struct{}, 3)
var galleryLocks [256]sync.Mutex

func (s *Service) ImportGallery(ctx context.Context, owner string, req GalleryRequest) (GalleryResult, error) {
	return s.importGallery(ctx, owner, req, downloadGalleryImage)
}
func downloadGalleryImage(ctx context.Context, source string, limit int64) ([]byte, error) {
	client := OutboundHTTPClient(40 * time.Second)
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, source, nil)
	if err != nil {
		return nil, err
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, WrapAppError(502, "图库读取失败", err)
	}
	defer response.Body.Close()
	if response.StatusCode != 200 || response.ContentLength > limit {
		return nil, NewAppError(502, "图库图片不可用或过大")
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, WrapAppError(502, "图库图片读取失败或过大", err)
	}
	return data, nil
}

func (s *Service) importGallery(ctx context.Context, owner string, req GalleryRequest, fetch func(context.Context, string, int64) ([]byte, error)) (GalleryResult, error) {
	start := time.Now()
	var result GalleryResult
	if strings.TrimSpace(owner) == "" || !req.Valid() {
		return result, BadAuthRequest("无效图库参数")
	}
	// Separate namespace from the general upload API's SHA256 keys.
	sum := sha256.Sum256([]byte(owner + "\x00" + req.Key()))
	key := "g1" + hex.EncodeToString(sum[:30])
	lock := &galleryLocks[sum[0]]
	lock.Lock()
	defer lock.Unlock()
	if err := ctx.Err(); err != nil {
		return result, err
	}
	existing, err := s.resourceForUploadKey(owner, &key)
	if err != nil {
		return result, err
	}
	if existing != nil {
		if existing.Status == model.ResourceStatusReady && existing.Kind == "image" {
			result.Resource = existing
			result.Cached = true
			result.TotalMS = time.Since(start).Milliseconds()
			return result, nil
		}
		if existing.Status != model.ResourceStatusFailed {
			return result, resourceUploadInProgress()
		}
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return result, err
	}
	limit := min(int64(25000000), megabytes(policy.Resource.ResourceUploadMB))
	select {
	case gallerySlots <- struct{}{}:
		defer func() { <-gallerySlots }()
	case <-ctx.Done():
		return result, ctx.Err()
	}
	var output gallery.Image
	processStart := time.Now()
	if req.Site == "board" {
		output, err = gallery.Board(req, func(id string) ([]byte, error) {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			resource, err := s.repo.ResourceForUser(owner, id)
			if err != nil || resource.Kind != "image" || resource.Size > limit || resource.Status != model.ResourceStatusReady {
				return nil, BadAuthRequest("无法访问参考图")
			}
			stream, err := s.openResourceRange(owner, resource, "")
			if err != nil {
				return nil, err
			}
			defer stream.Body.Close()
			data, err := io.ReadAll(io.LimitReader(stream.Body, limit+1))
			if int64(len(data)) > limit {
				return nil, BadAuthRequest("参考图过大")
			}
			return data, err
		})
	} else {
		data, downloadErr := fetch(ctx, req.Source(), limit)
		result.FetchMS = time.Since(processStart).Milliseconds()
		if downloadErr != nil {
			return result, downloadErr
		}
		processStart = time.Now()
		output, err = gallery.Optimize(req, data)
	}
	result.ProcessMS = time.Since(processStart).Milliseconds()
	if err != nil {
		return result, WrapAppError(422, "参考图处理失败", err)
	}
	if int64(len(output.Data)) > limit {
		return result, BadAuthRequest("参考图过大")
	}
	if err = ctx.Err(); err != nil {
		return result, err
	}
	saveStart := time.Now()
	result.Resource, err = s.storeFetchedResource(owner, existing, &key, "gallery-"+req.Site+"."+output.Format, output.Data, output.Width, output.Height, 0)
	result.StoreMS = time.Since(saveStart).Milliseconds()
	result.TotalMS = time.Since(start).Milliseconds()
	return result, err
}
