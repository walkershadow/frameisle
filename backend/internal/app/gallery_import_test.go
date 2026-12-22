package app

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/png"
	"sync"
	"sync/atomic"
	"testing"
	"yingce/backend/internal/gallery"
)

func TestGalleryScopeCacheAndBoard(t *testing.T) {
	s := newResourceTestService(t)
	ctx := context.Background()
	req := GalleryRequest{Site: "portrait", ID: "p_1", Quality: "hd"}
	var calls atomic.Int32
	img := mediaTestPNG(t)
	fetch := func(context.Context, string, int64) ([]byte, error) { calls.Add(1); return img, nil }
	first, err := s.importGallery(ctx, "one", req, fetch)
	if err != nil || first.Cached || first.Resource.MimeType != "image/jpeg" {
		t.Fatalf("first: %+v %v", first, err)
	}
	again, err := s.importGallery(ctx, "one", req, fetch)
	if err != nil || !again.Cached || first.Resource.ID != again.Resource.ID || calls.Load() != 1 {
		t.Fatal("cache miss", err)
	}
	other, err := s.importGallery(ctx, "two", req, fetch)
	if err != nil || other.Cached || other.Resource.ID == first.Resource.ID {
		t.Fatal("cross owner", err)
	}
	req.Quality = "original"
	second, err := s.importGallery(ctx, "one", req, fetch)
	if err != nil || second.Cached || second.Resource.Size != int64(len(img)) {
		t.Fatal("quality", err)
	}
	board := GalleryRequest{Site: "board", Resources: []string{first.Resource.ID, second.Resource.ID}, Quality: "hd"}
	if _, err := s.ImportGallery(ctx, "two", board); err == nil {
		t.Fatal("foreign resources accepted")
	}
	made, err := s.ImportGallery(ctx, "one", board)
	if err != nil || made.Resource.Height != 1072 {
		t.Fatal("board", err)
	}
	cached, err := s.ImportGallery(ctx, "one", board)
	if err != nil || !cached.Cached || made.Resource.ID != cached.Resource.ID {
		t.Fatal("board cache", err)
	}
	if err := s.repo.DeleteResource("one", second.Resource.ID); err != nil {
		t.Fatal(err)
	}
	fresh, err := s.importGallery(ctx, "one", req, fetch)
	if err != nil || fresh.Cached || fresh.Resource.ID == second.Resource.ID {
		t.Fatal("deleted record reused", err)
	}
	ctx, stop := context.WithCancel(ctx)
	stop()
	if _, err = s.importGallery(ctx, "one", req, fetch); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
func TestGalleryRejectInvalidAndRetry(t *testing.T) {
	s := newResourceTestService(t)
	ctx := context.Background()
	req := GalleryRequest{Site: "pose", ID: "a", Quality: "hd"}
	var calls atomic.Int32
	img := mediaTestPNG(t)
	fetch := func(context.Context, string, int64) ([]byte, error) {
		if calls.Add(1) == 1 {
			return nil, errors.New("offline")
		}
		return img, nil
	}
	if _, err := s.importGallery(ctx, "", req, fetch); err == nil {
		t.Fatal("missing owner")
	}
	if _, err := s.importGallery(ctx, "u", req, fetch); err == nil {
		t.Fatal("failure swallowed")
	}
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := s.importGallery(ctx, "u", req, fetch); err != nil {
				t.Error(err)
			}
		}()
	}
	wg.Wait()
	if calls.Load() != 2 {
		t.Fatal("duplicate fetch", calls.Load())
	}
}
func TestGalleryLandscapeBoard(t *testing.T) {
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 90, 40))); err != nil {
		t.Fatal(err)
	}
	req := GalleryRequest{Site: "board", Quality: "hd", Resources: []string{"a", "b", "c", "d", "e", "f", "g", "h"}}
	board, err := gallery.Board(req, func(string) ([]byte, error) { return b.Bytes(), nil })
	if err != nil || board.Width > 12000 || board.Width < 11000 {
		t.Fatal(board.Width, err)
	}
}
func TestGalleryImageOptions(t *testing.T) {
	for _, bad := range []GalleryRequest{{Site: "https://example.com", ID: "a", Quality: "hd"}, {Site: "pose", ID: "../foo", Quality: "hd"}, {Site: "pose", ID: "a", Quality: "invalid"}, {Site: "board", Resources: []string{"a", "a"}, Quality: "hd"}, {Site: "board", Resources: make([]string, 9), Quality: "hd"}} {
		if bad.Valid() || bad.Source() != "" {
			t.Fatalf("accepted %v", bad)
		}
	}
	req := GalleryRequest{Site: "costume", ID: "AUT-0251", Quality: "hd"}
	if req.Source() != "https://ai-costume-gallery.pages.dev/img/AUT-0251.webp" {
		t.Fatal(req.Source())
	}
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 1024, 2048))); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		site, q string
		height  int
	}{{"portrait", "hd", 1536}, {"portrait", "fast", 768}, {"portrait", "original", 2048}, {"pose", "hd", 2048}, {"depth", "fast", 2048}} {
		req.Site, req.Quality = test.site, test.q
		result, err := gallery.Optimize(req, b.Bytes())
		if err != nil || result.Height != test.height || result.Width*2 != test.height {
			t.Fatal(test, err)
		}
		if test.height == 2048 && !bytes.Equal(result.Data, b.Bytes()) {
			t.Fatal("lossy conversion")
		}
	}
	if _, err := gallery.Optimize(req, []byte("fake")); err == nil {
		t.Fatal("invalid image")
	}
}
