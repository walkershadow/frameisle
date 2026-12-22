package gallery

import (
	"bytes"
	"fmt"
	"image"
	"image/draw"
	"image/jpeg"
	_ "image/png"
	"regexp"
	"strconv"
	"strings"

	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
	_ "golang.org/x/image/webp"
)

type Request struct {
	Site      string   `json:"site"`
	ID        string   `json:"id"`
	Quality   string   `json:"quality"`
	Resources []string `json:"resources"`
}

var identifier = regexp.MustCompile("^[a-zA-Z0-9_-]{1,100}$")
var origins = map[string]string{
	"portrait": "https://ai-portrait-gallery.pages.dev/img/full/",
	"costume":  "https://ai-costume-gallery.pages.dev/png/",
	"pose":     "https://ai-pose-gallery.pages.dev/img/",
	"depth":    "https://ai-pose-depth-gallery.pages.dev/img/",
}

// A board references existing workspace resources in prompt order. Never accept a URL.
func (r Request) Valid() bool {
	if r.Quality != "hd" && r.Quality != "fast" && r.Quality != "original" {
		return false
	}
	if r.Site != "board" {
		return origins[r.Site] != "" && identifier.MatchString(r.ID) && len(r.Resources) == 0
	}
	if r.ID != "" || len(r.Resources) < 1 || len(r.Resources) > 8 {
		return false
	}
	seen := map[string]bool{}
	for _, id := range r.Resources {
		if !identifier.MatchString(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}
func (r Request) Source() string {
	if !r.Valid() || r.Site == "board" {
		return ""
	}
	if r.Site == "costume" && r.Quality != "original" {
		return "https://ai-costume-gallery.pages.dev/img/" + r.ID + ".webp"
	}
	return origins[r.Site] + r.ID + ".png"
}
func (r Request) Key() string {
	q := r.Quality
	if r.Site == "depth" || r.Site == "pose" && q == "hd" {
		q = "original"
	}
	return "gallery:v1:" + r.Site + ":" + r.ID + ":" + q + ":" + strings.Join(r.Resources, ",")
}

type Image struct {
	Data          []byte
	Format        string
	Width, Height int
}

func inspect(data []byte) (Image, error) {
	c, f, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (f != "jpeg" && f != "png" && f != "webp") || c.Width < 1 || c.Height < 1 || c.Width > 8192 || c.Height > 8192 || int64(c.Width)*int64(c.Height) > 12000000 {
		return Image{}, fmt.Errorf("invalid gallery image")
	}
	return Image{data, f, c.Width, c.Height}, nil
}
func encode(src image.Image, quality int) (Image, error) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, src, &jpeg.Options{Quality: quality}); err != nil {
		return Image{}, err
	}
	return Image{buf.Bytes(), "jpeg", src.Bounds().Dx(), src.Bounds().Dy()}, nil
}
func Optimize(r Request, data []byte) (Image, error) {
	info, err := inspect(data)
	if err != nil {
		return Image{}, err
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return Image{}, err
	}
	if r.Quality == "original" || r.Site == "depth" || (r.Quality == "hd" && (r.Site == "pose" || r.Site == "costume" && info.Format == "webp")) {
		return info, nil
	}
	edge, q := 1536, 90
	if r.Quality == "fast" {
		edge, q = 768, 82
	}
	w, h := info.Width, info.Height
	if max(w, h) > edge {
		w, h = max(1, w*edge/max(w, h)), max(1, h*edge/max(w, h))
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(dst, dst.Bounds(), image.White, image.Point{}, draw.Src)
	xdraw.ApproxBiLinear.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Over, nil)
	return encode(dst, q)
}

// Decode only one source at a time. Bound both output width and aggregate pixel cost.
func Board(r Request, read func(string) ([]byte, error)) (Image, error) {
	h, q := 1024, 91
	if r.Quality == "fast" {
		h, q = 640, 83
	}
	if r.Quality == "original" {
		h, q = 1280, 96
	}
	if !r.Valid() || r.Site != "board" {
		return Image{}, fmt.Errorf("invalid board")
	}
	// Reserve a slot for every source, including eight landscape images.
	maxWidth := min(2*h, (12000-32)/len(r.Resources)-16)
	dst := image.NewRGBA(image.Rect(0, 0, 32+len(r.Resources)*(maxWidth+16), h+48))
	draw.Draw(dst, dst.Bounds(), image.White, image.Point{}, draw.Src)
	x := 24
	for i, id := range r.Resources {
		data, err := read(id)
		if err != nil {
			return Image{}, err
		}
		info, err := inspect(data)
		if err != nil {
			return Image{}, err
		}
		w := min(maxWidth, max(1, info.Width*h/info.Height))
		if x+w+24 > dst.Bounds().Dx() {
			return Image{}, fmt.Errorf("board too wide")
		}
		height := min(h, max(1, w*info.Height/info.Width))
		y := 24 + (h-height)/2
		src, _, err := image.Decode(bytes.NewReader(data))
		if err != nil {
			return Image{}, err
		}
		xdraw.ApproxBiLinear.Scale(dst, image.Rect(x, y, x+w, y+height), src, src.Bounds(), draw.Over, nil)
		badge := image.NewRGBA(image.Rect(0, 0, 14, 18))
		draw.Draw(badge, badge.Bounds(), image.Black, image.Point{}, draw.Src)
		d := font.Drawer{Dst: badge, Src: image.White, Face: basicfont.Face7x13, Dot: fixed.P(4, 13)}
		d.DrawString(strconv.Itoa(i + 1))
		xdraw.NearestNeighbor.Scale(dst, image.Rect(x+8, y+8, x+50, y+62), badge, badge.Bounds(), draw.Src, nil)
		x += w + 16
	}
	return encode(dst.SubImage(image.Rect(0, 0, x+8, h+48)), q)
}
