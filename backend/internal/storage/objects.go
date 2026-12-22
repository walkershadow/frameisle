package storage

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	osscredentials "github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/credentials"
	"github.com/aliyun/alibabacloud-oss-go-sdk-v2/oss/signer"
	"github.com/aws/aws-sdk-go/aws/credentials"
	awsv4 "github.com/aws/aws-sdk-go/aws/signer/v4"
	qiniuAuth "github.com/qiniu/go-sdk/v7/auth"
	qiniuStorage "github.com/qiniu/go-sdk/v7/storage"
	cos "github.com/tencentyun/cos-go-sdk-v5"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
	"yingce/backend/internal/kernel"
	"yingce/backend/internal/outbound"
)

func transferTimeout(setting Settings) time.Duration {
	setting = NormalizeSettings(setting)
	return setting.Runtime.TransferTimeout
}

func accessURLTTL(setting Settings) time.Duration {
	setting = NormalizeSettings(setting)
	return setting.Runtime.AccessURLTTL
}

func providerAccessURLTTL(setting Settings) time.Duration {
	setting = NormalizeSettings(setting)
	return setting.Runtime.ProviderAccessURLTTL
}

func maxBufferedUploadSize(setting Settings) int64 {
	setting = NormalizeSettings(setting)
	return setting.Runtime.MaxBufferedUploadSize
}

func errorBodyLimit(setting Settings) int64 {
	setting = NormalizeSettings(setting)
	return setting.Runtime.ErrorBodyLimit
}
func PutOSSObject(setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	return PutOSSObjectContext(context.Background(), setting, objectKey, mimeType, size, body)
}

// PutOSSObjectContext 与 PutOSSObject 相同，但整个写入（含 SDK 内部重试）受 ctx 约束。
func PutOSSObjectContext(ctx context.Context, setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	setting = NormalizeSettings(setting)
	if setting.Provider == tencentCOSProvider {
		return putCOSObject(ctx, setting, objectKey, mimeType, size, body)
	}
	if setting.Provider == qiniuKodoProvider {
		return putQiniuObject(ctx, setting, objectKey, mimeType, size, body)
	}
	if usesS3Protocol(setting.Provider) {
		return putS3Object(ctx, setting, objectKey, mimeType, size, body)
	}
	return putAliyunOSSObject(ctx, setting, objectKey, mimeType, size, body)
}

// 阿里云 OSS 继续沿用原有 V1 签名和请求路径，避免已有部署行为发生变化。
func PutAliyunOSSObject(setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	return putAliyunOSSObject(context.Background(), setting, objectKey, mimeType, size, body)
}

func putAliyunOSSObject(ctx context.Context, setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	req, err := NewOSSRequest(http.MethodPut, setting, objectKey, mimeType, body)
	if err != nil {
		return "", err
	}
	req = req.WithContext(ctx)
	if size > 0 {
		req.ContentLength = size
	}
	resp, err := outbound.OutboundHTTPClient(transferTimeout(setting)).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, errorBodyLimit(setting)))
		return "", newHTTPStatusError(setting.Provider, resp, detail)
	}
	return strings.Trim(resp.Header.Get("ETag"), `"`), nil
}

type ObjectStream struct {
	Body          io.ReadCloser
	StatusCode    int
	ETag          string
	ContentLength int64
	ContentRange  string
	AcceptRanges  string
}

func GetOSSObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	setting = NormalizeSettings(setting)
	// This compatibility entry point is also used by older callers that only
	// know CDNBaseURL. The application delivery policy uses GetOriginObjectRange
	// for an explicit private-proxy fallback, so a missing CDN auth mode never
	// turns that fallback into an accidental CDN request.
	if setting.CDNBaseURL != "" && (setting.Delivery.CDNAuthMode == "" || CDNEnabled(setting)) {
		return getCDNObjectRange(setting, objectKey, rangeHeader)
	}
	return GetOriginObjectRange(setting, objectKey, rangeHeader)
}

func GetOriginObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	return GetOriginObjectRangeContext(context.Background(), setting, objectKey, rangeHeader)
}

// GetOriginObjectRangeContext keeps synchronous delivery within the caller's
// budget while preserving the existing provider signing and outbound policy.
func GetOriginObjectRangeContext(ctx context.Context, setting Settings, objectKey, rangeHeader string) (*ObjectStream, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	setting = NormalizeSettings(setting)
	if usesS3Protocol(setting.Provider) {
		return getS3ObjectRange(ctx, setting, objectKey, rangeHeader)
	}
	if setting.Provider == tencentCOSProvider {
		return getCOSObjectRange(ctx, setting, objectKey, rangeHeader)
	}
	if setting.Provider == qiniuKodoProvider {
		return getQiniuObjectRange(ctx, setting, objectKey, rangeHeader)
	}
	return getAliyunOSSObjectRange(ctx, setting, objectKey, rangeHeader)
}

func getCDNObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	var (
		urlValue string
		err      error
	)
	if setting.Delivery.CDNAuthMode == "" {
		urlValue, err = OssCDNObjectURL(setting.CDNBaseURL, objectKey)
	} else {
		urlValue, err = SignCDNURL(setting, objectKey, time.Now().Add(accessURLTTL(setting)))
	}
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequest(http.MethodGet, urlValue, nil)
	if err != nil {
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	outbound.ApplyDefaultOutboundHeaders(req)
	resp, err := outbound.OutboundHTTPClient(transferTimeout(setting)).Do(req)
	if err != nil {
		return nil, fmt.Errorf("CDN 读取失败：%w", err)
	}
	if (resp.StatusCode < 200 || resp.StatusCode >= 300) && resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
		defer resp.Body.Close()
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, errorBodyLimit(setting)))
		return nil, fmt.Errorf("CDN 读取失败：%s %s", resp.Status, strings.TrimSpace(string(detail)))
	}
	return &ObjectStream{Body: resp.Body, ETag: resp.Header.Get("ETag"), StatusCode: resp.StatusCode, ContentLength: resp.ContentLength, ContentRange: resp.Header.Get("Content-Range"), AcceptRanges: kernel.FirstNonEmpty(resp.Header.Get("Accept-Ranges"), "bytes")}, nil
}

func GetAliyunOSSObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	return getAliyunOSSObjectRange(context.Background(), setting, objectKey, rangeHeader)
}

func getAliyunOSSObjectRange(ctx context.Context, setting Settings, objectKey, rangeHeader string) (*ObjectStream, error) {
	setting = NormalizeSettings(setting)
	req, err := NewOSSRequest(http.MethodGet, setting, objectKey, "", nil)
	if err != nil {
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	resp, err := outbound.OutboundHTTPClient(transferTimeout(setting)).Do(req.WithContext(ctx))
	if err != nil {
		return nil, err
	}
	if (resp.StatusCode < 200 || resp.StatusCode >= 300) && resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
		defer resp.Body.Close()
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, errorBodyLimit(setting)))
		return nil, fmt.Errorf("OSS 读取失败：%s %s", resp.Status, strings.TrimSpace(string(detail)))
	}
	return &ObjectStream{Body: resp.Body, ETag: resp.Header.Get("ETag"), StatusCode: resp.StatusCode, ContentLength: resp.ContentLength, ContentRange: resp.Header.Get("Content-Range"), AcceptRanges: kernel.FirstNonEmpty(resp.Header.Get("Accept-Ranges"), "bytes")}, nil
}

func SignedOSSObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	setting = NormalizeSettings(setting)
	// Keep the low-level helper compatible with historical callers that passed
	// only CDNBaseURL. The application policy remains strict and calls
	// SignedOriginObjectURL when CDN authentication is not explicitly enabled.
	if setting.CDNBaseURL != "" && (setting.Delivery.CDNAuthMode == "" || CDNEnabled(setting)) {
		if setting.Delivery.CDNAuthMode == "" {
			return OssCDNObjectURL(setting.CDNBaseURL, objectKey)
		}
		return SignCDNURL(setting, objectKey, expiresAt)
	}
	return SignedOriginObjectURL(setting, objectKey, expiresAt)
}

func SignedOriginObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	return signedOriginObjectURL(setting, objectKey, objectURLSigning{ExpiresAt: expiresAt})
}

// SignedOriginObjectDisplayURL 签发浏览器展示用的源站直连地址。
//
// 浏览器 HTTP 缓存以完整 URL 为键。调用方把签名起始时间对齐到固定时间窗后，同一对象在
// 同一窗口内得到逐字节相同的地址：刷新画布、多标签页、多个后端实例都复用浏览器已缓存的字节，
// 不再每次都从对象存储重新下载。对象键带随机 ID、内容不可变，因此同时让对象存储按签名
// 剩余有效期回写 Cache-Control，浏览器在有效期内连条件请求都不必发出。
func SignedOriginObjectDisplayURL(setting Settings, objectKey string, signedAt time.Time, expiresAt time.Time) (string, error) {
	signing := objectURLSigning{SignedAt: signedAt, ExpiresAt: expiresAt}
	if seconds := int64(expiresAt.Sub(signingTime(signedAt)) / time.Second); seconds > 0 {
		signing.CacheControl = "private, max-age=" + strconv.FormatInt(seconds, 10) + ", immutable"
	}
	return signedOriginObjectURL(setting, objectKey, signing)
}

// objectURLSigning 描述一次预签名 GET 的可变部分。
type objectURLSigning struct {
	// SignedAt 为零值表示一次性地址（下载、服务端读取），按当前时间签名。
	SignedAt           time.Time
	ExpiresAt          time.Time
	ContentDisposition string
	CacheControl       string
}

func signingTime(signedAt time.Time) time.Time {
	if signedAt.IsZero() {
		return time.Now().UTC()
	}
	return signedAt.UTC()
}

func signedOriginObjectURL(setting Settings, objectKey string, signing objectURLSigning) (string, error) {
	setting = NormalizeSettings(setting)
	if usesS3Protocol(setting.Provider) {
		return signedS3ObjectURL(setting, objectKey, signing)
	}
	if setting.Provider == qiniuKodoProvider {
		return signedQiniuS3ObjectURL(setting, objectKey, signing)
	}
	if setting.Provider == tencentCOSProvider {
		return signedCOSObjectURL(setting, objectKey, signing)
	}
	return signedAliyunOSSObjectURL(setting, objectKey, signing)
}

// SignedOriginObjectDownloadURL signs a browser-facing object-store URL whose
// response is forced to download by Content-Disposition. This is intentionally
// an origin URL: a generic CDN URL cannot guarantee that response header
// overrides are forwarded and signed correctly.
func SignedOriginObjectDownloadURL(setting Settings, objectKey string, expiresAt time.Time, fileName string) (string, error) {
	disposition := objectDownloadContentDisposition(fileName, objectKey)
	return signedOriginObjectURL(setting, objectKey, objectURLSigning{ExpiresAt: expiresAt, ContentDisposition: disposition})
}

// PublicCDNObjectDownloadURL returns a public CDN URL that asks the object
// storage origin to emit an attachment response. The query parameter keeps
// ordinary display URLs inline while allowing a browser to download this one
// without routing object bytes through the application server.
//
// Public CDN deployments must preserve response-content-disposition when
// forwarding requests to the object store.
func PublicCDNObjectDownloadURL(setting Settings, objectKey string, fileName string) (string, error) {
	value, err := OssCDNObjectURL(setting.CDNBaseURL, objectKey)
	if err != nil {
		return "", err
	}
	parsed, err := url.Parse(value)
	if err != nil {
		return "", err
	}
	query := parsed.Query()
	query.Set("response-content-disposition", objectDownloadContentDisposition(fileName, objectKey))
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func objectDownloadContentDisposition(fileName string, objectKey string) string {
	name := strings.TrimSpace(fileName)
	name = strings.ReplaceAll(name, "\\", "_")
	name = strings.ReplaceAll(name, "/", "_")
	name = strings.Map(func(char rune) rune {
		if char < 0x20 || char == 0x7f {
			return -1
		}
		return char
	}, name)
	if name == "" || name == "." {
		name = path.Base(strings.TrimSpace(objectKey))
	}
	if name == "" || name == "." || name == "/" {
		name = "download"
	}
	value := mime.FormatMediaType("attachment", map[string]string{"filename": name})
	if value == "" {
		return `attachment; filename="download"`
	}
	return value
}

func SignedAliyunOSSObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	return signedAliyunOSSObjectURL(setting, objectKey, objectURLSigning{ExpiresAt: expiresAt})
}

func signedAliyunOSSObjectURL(setting Settings, objectKey string, signing objectURLSigning) (string, error) {
	expiresAt := signing.ExpiresAt
	baseURL, err := OssBucketBaseURL(setting)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(setting.AccessKeyID) == "" || strings.TrimSpace(setting.AccessKeySecret) == "" {
		return "", errors.New("OSS 访问密钥不可用")
	}
	objectKey = strings.TrimLeft(strings.TrimSpace(objectKey), "/")
	if objectKey == "" {
		return "", errors.New("OSS 对象路径为空")
	}
	baseURL.Path = strings.TrimRight(baseURL.Path, "/") + "/" + strings.TrimLeft(objectKey, "/")
	// SDK 的查询签名固定使用当前时间。展示链接需跨实例对齐签发时间，
	// 因此只对无请求头的 GET 按 OSS V4 规范生成预签名。
	start := signingTime(signing.SignedAt)
	seconds := expiresAt.Unix() - start.Unix()
	if seconds <= 0 || seconds > 604800 {
		return "", errors.New("OSS V4 签名有效期须在 1 秒到 7 天之间")
	}
	date, stamp := start.Format("20060102"), start.Format("20060102T150405Z")
	parts := []string{date, aliyunRegion(setting), "oss", "aliyun_v4_request"}
	scope := strings.Join(parts, "/")
	query := baseURL.Query()
	if signing.CacheControl != "" {
		query.Set("response-cache-control", signing.CacheControl)
	}
	if signing.ContentDisposition != "" {
		query.Set("response-content-disposition", signing.ContentDisposition)
	}
	query.Set("x-oss-signature-version", "OSS4-HMAC-SHA256")
	query.Set("x-oss-credential", setting.AccessKeyID+"/"+scope)
	query.Set("x-oss-date", stamp)
	query.Set("x-oss-expires", strconv.FormatInt(seconds, 10))
	baseURL.RawQuery = strings.ReplaceAll(query.Encode(), "+", "%20")
	uri := strings.NewReplacer("+", "%20", "%2F", "/").Replace(url.QueryEscape("/" + setting.Bucket + "/" + objectKey))
	canonical := "GET\n" + uri + "\n" + baseURL.RawQuery + "\n\n\nUNSIGNED-PAYLOAD"
	digest := sha256.Sum256([]byte(canonical))
	toSign := "OSS4-HMAC-SHA256\n" + stamp + "\n" + scope + "\n" + hex.EncodeToString(digest[:])
	key := []byte("aliyun_v4" + setting.AccessKeySecret)
	for _, part := range append(parts, toSign) {
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte(part))
		key = mac.Sum(nil)
	}
	baseURL.RawQuery += "&x-oss-signature=" + hex.EncodeToString(key)
	return baseURL.String(), nil
}

func PutCOSObject(setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	return putCOSObject(context.Background(), setting, objectKey, mimeType, size, body)
}

func putCOSObject(ctx context.Context, setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	setting = NormalizeSettings(setting)
	client, err := NewCOSClient(setting, transferTimeout(setting))
	if err != nil {
		return "", err
	}
	if mimeType == "" {
		mimeType = "application/octet-stream"
	}
	options := &cos.ObjectPutOptions{ObjectPutHeaderOptions: &cos.ObjectPutHeaderOptions{ContentType: mimeType, ContentLength: size}}
	resp, err := client.Object.Put(ctx, objectKey, body, options)
	if err != nil {
		return "", fmt.Errorf("COS 上传失败：%w", err)
	}
	return strings.Trim(resp.Header.Get("ETag"), `"`), nil
}

func PutQiniuObject(setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	return putQiniuObject(context.Background(), setting, objectKey, mimeType, size, body)
}

func putQiniuObject(ctx context.Context, setting Settings, objectKey string, mimeType string, size int64, body io.Reader) (string, error) {
	setting = NormalizeSettings(setting)
	if setting.AccessKeyID == "" || setting.AccessKeySecret == "" {
		return "", errors.New("七牛云 Kodo 访问密钥不可用")
	}
	if setting.Bucket == "" || objectKey == "" {
		return "", errors.New("七牛云 Kodo Bucket 或对象路径为空")
	}
	config := qiniuStorage.NewConfig()
	config.Region = QiniuRegion(setting.Region)
	config.UpHost = strings.TrimRight(setting.Endpoint, "/")
	uploader := qiniuStorage.NewFormUploader(config)
	policy := qiniuStorage.PutPolicy{Scope: setting.Bucket + ":" + strings.TrimLeft(objectKey, "/"), Expires: 3600}
	token := policy.UploadToken(qiniuAuth.New(setting.AccessKeyID, setting.AccessKeySecret))
	ret := qiniuStorage.PutRet{}
	extra := &qiniuStorage.PutExtra{MimeType: mimeType}
	if size < 0 {
		size = 0
	}
	if err := uploader.Put(ctx, &ret, token, strings.TrimLeft(objectKey, "/"), body, size, extra); err != nil {
		return "", fmt.Errorf("七牛云 Kodo 上传失败：%w", err)
	}
	return ret.Hash, nil
}

func GetCOSObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	return getCOSObjectRange(context.Background(), setting, objectKey, rangeHeader)
}

func getCOSObjectRange(ctx context.Context, setting Settings, objectKey, rangeHeader string) (*ObjectStream, error) {
	setting = NormalizeSettings(setting)
	client, err := NewCOSClient(setting, transferTimeout(setting))
	if err != nil {
		return nil, err
	}
	options := &cos.ObjectGetOptions{Range: rangeHeader}
	resp, err := client.Object.Get(ctx, objectKey, options)
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusRequestedRangeNotSatisfiable {
			return &ObjectStream{Body: io.NopCloser(bytes.NewReader(nil)), StatusCode: resp.StatusCode, ContentRange: resp.Header.Get("Content-Range"), AcceptRanges: kernel.FirstNonEmpty(resp.Header.Get("Accept-Ranges"), "bytes")}, nil
		}
		return nil, fmt.Errorf("COS 读取失败：%w", err)
	}
	return &ObjectStream{Body: resp.Body, ETag: resp.Header.Get("ETag"), StatusCode: resp.StatusCode, ContentLength: resp.ContentLength, ContentRange: resp.Header.Get("Content-Range"), AcceptRanges: kernel.FirstNonEmpty(resp.Header.Get("Accept-Ranges"), "bytes")}, nil
}

func GetQiniuObjectRange(setting Settings, objectKey string, rangeHeader string) (*ObjectStream, error) {
	return getQiniuObjectRange(context.Background(), setting, objectKey, rangeHeader)
}

func getQiniuObjectRange(ctx context.Context, setting Settings, objectKey, rangeHeader string) (*ObjectStream, error) {
	setting = NormalizeSettings(setting)
	signedURL, err := SignedQiniuS3ObjectURL(setting, objectKey, time.Now().Add(accessURLTTL(setting)))
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, signedURL, nil)
	if err != nil {
		return nil, err
	}
	if rangeHeader != "" {
		req.Header.Set("Range", rangeHeader)
	}
	outbound.ApplyDefaultOutboundHeaders(req)
	resp, err := outbound.OutboundHTTPClient(transferTimeout(setting)).Do(req)
	if err != nil {
		return nil, fmt.Errorf("七牛云 Kodo 读取失败：%w", err)
	}
	if (resp.StatusCode < 200 || resp.StatusCode >= 300) && resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
		defer resp.Body.Close()
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, errorBodyLimit(setting)))
		return nil, fmt.Errorf("七牛云 Kodo 读取失败：%s %s", resp.Status, strings.TrimSpace(string(detail)))
	}
	return &ObjectStream{Body: resp.Body, ETag: resp.Header.Get("ETag"), StatusCode: resp.StatusCode, ContentLength: resp.ContentLength, ContentRange: resp.Header.Get("Content-Range"), AcceptRanges: kernel.FirstNonEmpty(resp.Header.Get("Accept-Ranges"), "bytes")}, nil
}

func SignedCOSObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	return signedCOSObjectURL(setting, objectKey, objectURLSigning{ExpiresAt: expiresAt})
}

func signedCOSObjectURL(setting Settings, objectKey string, signing objectURLSigning) (string, error) {
	expiresAt := signing.ExpiresAt
	setting = NormalizeSettings(setting)
	if strings.TrimSpace(setting.AccessKeyID) == "" || strings.TrimSpace(setting.AccessKeySecret) == "" {
		return "", errors.New("COS 访问密钥不可用")
	}
	objectKey = strings.TrimLeft(strings.TrimSpace(objectKey), "/")
	if objectKey == "" {
		return "", errors.New("COS 对象路径为空")
	}
	if !expiresAt.After(time.Now()) {
		return "", errors.New("COS 签名有效期必须晚于当前时间")
	}
	client, err := NewCOSClient(setting, transferTimeout(setting))
	if err != nil {
		return "", err
	}
	signedAt := signingTime(signing.SignedAt)
	query := url.Values{}
	if signing.CacheControl != "" {
		query.Set("response-cache-control", signing.CacheControl)
	}
	if signing.ContentDisposition != "" {
		query.Set("response-content-disposition", signing.ContentDisposition)
	}
	// COS 默认用 time.Now 生成 q-sign-time；显式传入对齐后的时间窗，保证同一窗口内地址稳定。
	options := &cos.PresignedURLOptions{Query: &query, AuthTime: &cos.AuthTime{SignStartTime: signedAt, SignEndTime: expiresAt, KeyStartTime: signedAt, KeyEndTime: expiresAt}}
	signedURL, err := client.Object.GetPresignedURL(context.Background(), http.MethodGet, objectKey, setting.AccessKeyID, setting.AccessKeySecret, expiresAt.Sub(signedAt), options)
	if err != nil {
		return "", err
	}
	return signedURL.String(), nil
}

func SignedQiniuObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	if setting.AccessKeyID == "" || setting.AccessKeySecret == "" {
		return "", errors.New("七牛云 Kodo 访问密钥不可用")
	}
	objectKey = strings.TrimLeft(strings.TrimSpace(objectKey), "/")
	if objectKey == "" {
		return "", errors.New("七牛云 Kodo 对象路径为空")
	}
	deadline := expiresAt.Unix()
	if deadline <= time.Now().Unix() {
		return "", errors.New("七牛云 Kodo 签名有效期必须晚于当前时间")
	}
	if setting.CDNBaseURL == "" {
		return SignedQiniuS3ObjectURL(setting, objectKey, expiresAt)
	}
	mac := qiniuAuth.New(setting.AccessKeyID, setting.AccessKeySecret)
	return qiniuStorage.MakePrivateURLv2(mac, strings.TrimRight(setting.CDNBaseURL, "/"), objectKey, deadline), nil
}

const maxSigV4PresignTTL = 7 * 24 * time.Hour

func sigV4PresignTTL(signedAt, expiresAt time.Time) time.Duration {
	ttl := expiresAt.Sub(signedAt)
	if ttl > maxSigV4PresignTTL {
		return maxSigV4PresignTTL
	}
	return ttl
}

// SignedQiniuS3ObjectURL 用七牛兼容 S3 的 AWS Signature V4 访问私有空间。
// 没有绑定域名时，浏览器不直接访问该地址，而是由后端代理读取并返回文件。
func SignedQiniuS3ObjectURL(setting Settings, objectKey string, expiresAt time.Time) (string, error) {
	return signedQiniuS3ObjectURL(setting, objectKey, objectURLSigning{ExpiresAt: expiresAt})
}

func signedQiniuS3ObjectURL(setting Settings, objectKey string, signing objectURLSigning) (string, error) {
	setting = NormalizeSettings(setting)
	region := QiniuS3Region(setting)
	if region == "" {
		return "", errors.New("七牛云 Kodo S3 Region 不可用")
	}
	baseURL := &url.URL{Scheme: "https", Host: setting.Bucket + ".s3." + region + ".qiniucs.com"}
	// 保留对象键的原始路径，让 url.URL 和 AWS signer 只做一次 RFC 3986 转义。
	baseURL.Path = "/" + objectKey
	if !signing.ExpiresAt.After(time.Now()) {
		return "", errors.New("七牛云 Kodo S3 签名有效期必须晚于当前时间")
	}
	query := baseURL.Query()
	if signing.CacheControl != "" {
		query.Set("response-cache-control", signing.CacheControl)
	}
	if signing.ContentDisposition != "" {
		query.Set("response-content-disposition", signing.ContentDisposition)
	}
	baseURL.RawQuery = query.Encode()
	req, err := http.NewRequest(http.MethodGet, baseURL.String(), nil)
	if err != nil {
		return "", err
	}
	credentialsValue := credentials.NewStaticCredentials(setting.AccessKeyID, setting.AccessKeySecret, "")
	signer := awsv4.NewSigner(credentialsValue)
	signedAt := signingTime(signing.SignedAt)
	if _, err := signer.Presign(req, nil, "s3", region, sigV4PresignTTL(signedAt, signing.ExpiresAt), signedAt); err != nil {
		return "", fmt.Errorf("七牛云 Kodo S3 签名失败：%w", err)
	}
	return req.URL.String(), nil
}

func QiniuS3Region(setting Settings) string {
	region := strings.ToLower(strings.TrimSpace(setting.Region))
	if region == "" {
		endpoint := strings.ToLower(setting.Endpoint)
		for _, candidate := range []string{"z0", "z1", "z2", "na0", "as0", "cn-east-1", "cn-north-1", "cn-south-1", "us-north-1", "ap-southeast-1", "cn-east-2"} {
			if strings.Contains(endpoint, candidate) {
				region = candidate
				break
			}
		}
	}
	switch region {
	case "", "z0", "cn-east-1":
		return "cn-east-1"
	case "z1", "cn-north-1":
		return "cn-north-1"
	case "z2", "cn-south-1":
		return "cn-south-1"
	case "na0", "us-north-1":
		return "us-north-1"
	case "as0", "ap-southeast-1":
		return "ap-southeast-1"
	case "cn-east-2", "zhejiang2":
		return "cn-east-2"
	default:
		return ""
	}
}

func QiniuRegion(region string) *qiniuStorage.Region {
	switch strings.ToLower(strings.TrimSpace(region)) {
	case "z1", "cn-north-1":
		return &qiniuStorage.ZoneHuabei
	case "z2", "cn-south-1":
		return &qiniuStorage.ZoneHuanan
	case "na0", "us-north-1":
		return &qiniuStorage.ZoneBeimei
	case "as0", "ap-southeast-1":
		return &qiniuStorage.ZoneXinjiapo
	case "cn-east-2", "zhejiang2":
		return &qiniuStorage.ZoneHuadongZheJiang2
	default:
		return &qiniuStorage.ZoneHuadong
	}
}

func NewCOSClient(setting Settings, timeout time.Duration) (*cos.Client, error) {
	bucketURL, err := CosBucketBaseURL(setting)
	if err != nil {
		return nil, err
	}
	httpClient := outbound.OutboundHTTPClient(timeout)
	httpClient.Transport = &cos.AuthorizationTransport{SecretID: setting.AccessKeyID, SecretKey: setting.AccessKeySecret, Transport: httpClient.Transport}
	return cos.NewClient(&cos.BaseURL{BucketURL: bucketURL}, httpClient), nil
}

func CosBucketBaseURL(setting Settings) (*url.URL, error) {
	setting = NormalizeSettings(setting)
	endpoint := strings.TrimRight(setting.Endpoint, "/")
	if endpoint == "" {
		return nil, errors.New("COS Endpoint 为空")
	}
	if !strings.Contains(endpoint, "://") {
		endpoint = "https://" + endpoint
	}
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return nil, err
	}
	if parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || strings.Trim(parsed.Path, "/") != "" {
		return nil, errors.New("COS Endpoint 格式不正确")
	}
	if setting.Bucket == "" {
		return nil, errors.New("COS Bucket 为空")
	}
	host := strings.ToLower(parsed.Hostname())
	if strings.HasSuffix(host, ".myqcloud.com") || strings.HasSuffix(host, ".tencentcos.cn") {
		if strings.HasPrefix(host, "cos.") || strings.HasPrefix(host, "cos-internal.") || strings.HasPrefix(host, "cos-website.") {
			parsed.Host = setting.Bucket + "." + parsed.Host
		} else if !strings.HasPrefix(host, strings.ToLower(setting.Bucket)+".") {
			return nil, errors.New("COS Endpoint 中的 Bucket 与配置不一致")
		}
	}
	return parsed, nil
}

func OssCDNBaseURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Hostname() == "" {
		return nil, errors.New("对象存储 CDN 加速域名格式不正确")
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return nil, errors.New("对象存储 CDN 加速域名只支持 http/https")
	}
	if parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" || strings.Trim(parsed.Path, "/") != "" {
		return nil, errors.New("对象存储 CDN 加速域名不能包含认证信息、路径、查询参数或片段")
	}
	parsed.Path = ""
	return parsed, nil
}

func OssCDNObjectURL(raw string, objectKey string) (string, error) {
	baseURL, err := OssCDNBaseURL(raw)
	if err != nil {
		return "", err
	}
	objectKey = strings.TrimLeft(strings.TrimSpace(objectKey), "/")
	if objectKey == "" {
		return "", errors.New("对象存储对象路径为空")
	}
	// CDN 使用自己的访问鉴权与私有桶回源鉴权，不能携带 OSS/COS 的预签名参数。
	// url.URL.String 会负责转义 Path；这里保留未转义值，避免把 %20 再编码为 %2520。
	baseURL.Path = "/" + objectKey
	return baseURL.String(), nil
}

func NewOSSRequest(method string, setting Settings, objectKey string, contentType string, body io.Reader) (*http.Request, error) {
	baseURL, err := OssBucketBaseURL(setting)
	if err != nil {
		return nil, err
	}
	baseURL.Path = strings.TrimRight(baseURL.Path, "/") + "/" + strings.TrimLeft(objectKey, "/")
	// 请求体必须用 no-op close 包装：服务端提前返回（如 OSS 签名 403）时
	// http.Transport 会关闭未发完的 Request.Body，若直接传入 *os.File 等
	// 调用方持有的文件，后续“降级本地存储”的 Seek 重读将因 file already
	// closed 失败。NopCloser 让 Transport 的关闭成为空操作，底层文件保持可用。
	// GET/HEAD/DELETE 等无请求体的调用传入 nil body；NopCloser(nil) 会产生非 nil 的
	// Body 包装 nil reader，Go 1.26 发送前 body 探测会直接 nil 解引用崩溃。
	var reqBody io.Reader
	if body != nil {
		reqBody = io.NopCloser(body)
	}
	req, err := http.NewRequest(method, baseURL.String(), reqBody)
	if err != nil {
		return nil, err
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	region, product := aliyunRegion(setting), "oss"
	objectKey = strings.TrimLeft(objectKey, "/")
	err = (&signer.SignerV4{}).Sign(req.Context(), &signer.SigningContext{
		Request: req, Region: &region, Product: &product, Bucket: &setting.Bucket, Key: &objectKey,
		Credentials: &osscredentials.Credentials{AccessKeyID: setting.AccessKeyID, AccessKeySecret: setting.AccessKeySecret},
	})
	if err != nil {
		return nil, err
	}
	return req, nil
}

func aliyunRegion(setting Settings) string {
	// 旧资源保留自己的 Endpoint，即使平台已换区也应按原地域签名。
	if endpoint, err := url.Parse(setting.Endpoint); err == nil {
		host := strings.TrimPrefix(endpoint.Hostname(), setting.Bucket+".")
		if strings.HasPrefix(host, "oss-") && strings.HasSuffix(host, ".aliyuncs.com") && !strings.HasPrefix(host, "oss-accelerate.") {
			return strings.TrimSuffix(strings.TrimSuffix(strings.TrimPrefix(host, "oss-"), ".aliyuncs.com"), "-internal")
		}
	}
	return strings.TrimPrefix(setting.Region, "oss-")
}

func OssBucketBaseURL(setting Settings) (*url.URL, error) {
	endpoint := strings.TrimRight(setting.Endpoint, "/")
	if endpoint == "" {
		return nil, errors.New("OSS Endpoint 为空")
	}
	if !strings.Contains(endpoint, "://") {
		endpoint = "https://" + endpoint
	}
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return nil, err
	}
	if parsed.Host == "" {
		return nil, errors.New("OSS Endpoint 格式不正确")
	}
	host := parsed.Hostname()
	// Local test/dev endpoints and explicit IP endpoints are commonly path-style
	// services. Do not turn 127.0.0.1 into test-bucket.127.0.0.1, which both
	// breaks the endpoint and makes the upload fallback impossible to exercise.
	if host != "localhost" && net.ParseIP(host) == nil && !strings.HasPrefix(strings.ToLower(host), "localhost:") && !strings.HasPrefix(parsed.Host, setting.Bucket+".") {
		parsed.Host = setting.Bucket + "." + parsed.Host
	}
	return parsed, nil
}

func EscapeObjectKey(key string) string {
	parts := strings.Split(key, "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return strings.Join(parts, "/")
}

func DeleteAliyunOSSObject(setting Settings, objectKey string) error {
	setting = NormalizeSettings(setting)
	req, err := NewOSSRequest(http.MethodDelete, setting, objectKey, "", nil)
	if err != nil {
		return err
	}
	resp, err := outbound.OutboundHTTPClient(transferTimeout(setting)).Do(req)
	if err != nil {
		return fmt.Errorf("删除阿里云 OSS 对象失败：%w", err)
	}
	defer resp.Body.Close()
	if (resp.StatusCode < 200 || resp.StatusCode >= 300) && resp.StatusCode != http.StatusNotFound {
		detail, _ := io.ReadAll(io.LimitReader(resp.Body, errorBodyLimit(setting)))
		return fmt.Errorf("删除阿里云 OSS 对象失败：%s %s", resp.Status, strings.TrimSpace(string(detail)))
	}
	return nil
}

func DeleteTencentCOSObject(setting Settings, objectKey string) error {
	setting = NormalizeSettings(setting)
	client, err := NewCOSClient(setting, transferTimeout(setting))
	if err != nil {
		return err
	}
	resp, err := client.Object.Delete(context.Background(), objectKey)
	if resp != nil && resp.Body != nil {
		defer resp.Body.Close()
	}
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusNotFound {
			return nil
		}
		return fmt.Errorf("删除腾讯云 COS 对象失败：%w", err)
	}
	return nil
}

func DeleteQiniuObject(setting Settings, objectKey string) error {
	setting = NormalizeSettings(setting)
	if setting.AccessKeyID == "" || setting.AccessKeySecret == "" {
		return errors.New("七牛云 Kodo 访问密钥不可用")
	}
	if setting.Bucket == "" || strings.TrimSpace(objectKey) == "" {
		return errors.New("七牛云 Kodo Bucket 或对象路径为空")
	}
	mac := qiniuAuth.New(setting.AccessKeyID, setting.AccessKeySecret)
	manager := qiniuStorage.NewBucketManager(mac, &qiniuStorage.Config{Region: QiniuRegion(setting.Region), UseHTTPS: true})
	if err := manager.Delete(setting.Bucket, strings.TrimLeft(objectKey, "/")); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "no such") || strings.Contains(strings.ToLower(err.Error()), "not found") {
			return nil
		}
		return fmt.Errorf("删除七牛云 Kodo 对象失败：%w", err)
	}
	return nil
}
