# FrameIsle local preview

[中文指南](#中文指南) · [Project overview](../README.md) · [Download sample ZIP](https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docs/media/blue-bottle.zip)

This preview uses the published **v1.8.7.2.36** web and backend images, SQLite and the embedded Agent. The [Compose file](../docker-compose.quickstart.yml) pins both multi-platform image digests. You need Docker running with Linux containers, Compose v2 with `--wait`, and access to GHCR. Only the web port is published, on IPv4 loopback.

## Start and import

1. In a **new, empty directory** run the commands below. If you already cloned this repository, run only the second command at its root. Use a separate directory from any managed installation.

```sh
curl -fLO https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docker-compose.quickstart.yml
docker compose -f docker-compose.quickstart.yml up -d --wait
```

2. Visit [registration](http://127.0.0.1:3000/register). Enter a username and a password of at least eight characters, submit, then confirm the password. The first account becomes administrator. Further sign-ups are disabled by default. Use the same host and port throughout.
3. Download [Blue Bottle / Two shots](https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docs/media/blue-bottle.zip). In the [canvas library](http://127.0.0.1:3000/canvas), click **Import** and choose the ZIP. Wait for synchronization, then open the new card. Use the library import button, not the third-party import inside an open canvas.
4. Fit the canvas from the zoom menu. Select a portrait to highlight its connections and hover over either video to play it. The ZIP includes eight images and two clips from the [bundled sample library](../web/public/inspirations/canvas/). Two nodes reuse the same image. No model requests are needed.

![Blue Bottle canvas with references and two shots](media/frameisle-canvas.jpg)

To customize the upstream name and logo, open [Appearance](http://127.0.0.1:3000/admin/settings/appearance). To generate new media, configure a [provider](../docs/content/docs/backend/channel-configuration.mdx) in [Channels](http://127.0.0.1:3000/admin/channels). Use your own account and check charges before submitting. Hosted balances and accounts are separate.

## Stop, restart and troubleshoot

```sh
docker compose -f docker-compose.quickstart.yml ps
docker compose -f docker-compose.quickstart.yml down
docker compose -f docker-compose.quickstart.yml up -d --wait
```

- **Port busy** — put `FRAMEISLE_PORT=3100` in a new `.env` beside the preview file before starting. Use `http://127.0.0.1:3100/register` and the same port for all local links. Keep production settings out of this directory.
- **Still starting** — check `docker compose -f docker-compose.quickstart.yml logs --tail 40 backend web` locally. A first run initializes the database and built-in catalogs. Check `/api/health/ready` for `data.ready=true`. Redact logs before sharing.
- **No first-user prompt** — a previous preview may already own the named volume. Sign in with the original account. The project name defaults to `frameisle-quickstart` even in another directory. Use a different `-p` name and port for a separate instance.
- **Data safety** — `down` preserves the named volume. Never append `-v` if you want to keep accounts, uploads or canvases. Export important work before removing Docker data. Do not mount a production database or expose the preview through a public proxy.

## Choose a deployment

| Use case | Entry point | Updates |
| --- | --- | --- |
| Try the example | [Preview Compose](../docker-compose.quickstart.yml) | Pinned release, no updater |
| Develop locally | [Local development](content/docs/backend/local-development.mdx) or `docker compose -f docker-compose.local.yml up -d --build` on a trusted network | Rebuild from source. The source Compose publishes port 3000 on all interfaces by default. |
| Managed production | [Release assets](https://github.com/walkershadow/open-ai-canvas/releases) and [Host Updater](content/docs/backend/system-update.mdx) | PostgreSQL, Redis, separate Agent, versioned images and signed-in administrator controls |

Keep managed installations on their existing release source. The preview does not migrate SQLite to PostgreSQL or change any updater settings.

## 中文指南

体验版使用 **v1.8.7.2.36** 的前后端镜像、SQLite 和内嵌 Agent。两个镜像都固定了多架构摘要。准备运行 Linux 容器的 Docker、支持 `--wait` 的 Compose v2 和可访问 GHCR 的网络。仅 Web 端口映射到本机回环地址。

### 启动与导入

在独立空目录运行以下命令。已克隆仓库时可在仓库根目录只运行第二条。请与生产安装目录分开。

```sh
curl -fLO https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docker-compose.quickstart.yml
docker compose -f docker-compose.quickstart.yml up -d --wait
```

1. 打开[注册页](http://127.0.0.1:3000/register)，输入用户名和至少八位密码，提交后再次确认密码。首个账号自动成为管理员，后续公开注册默认关闭。
2. 下载[蓝色水瓶双镜头样例](https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docs/media/blue-bottle.zip)，从[画布列表](http://127.0.0.1:3000/canvas)点击「导入」，直接选择 ZIP。画布编辑器内的第三方导入入口用途不同。
3. 等待同步完成，打开新卡片，从缩放菜单适配画布。选中人物节点查看连线，悬停在两个视频节点上播放。8 张图片、2 段视频来自[内置样例库](../web/public/inspirations/canvas/)，其中一张图由两个节点复用。导入与播放无需模型密钥。
4. 可在[外观设置](http://127.0.0.1:3000/admin/settings/appearance)中修改默认“影策”名称和 Logo。需要生成新内容时再到[渠道管理](http://127.0.0.1:3000/admin/channels)配置[供应商](content/docs/backend/channel-configuration.mdx)，并提前核对费用。自部署账号与官网账号、余额相互独立。

### 停止、恢复与排查

- 用 `docker compose -f docker-compose.quickstart.yml down` 停止服务。重新执行启动命令即可复用原卷。加上 `-v` 会删除卷内的账号、素材和画布。清理 Docker 数据前请先导出重要作品。
- 端口冲突时，在体验目录新建 `.env` 并写入 `FRAMEISLE_PORT=3100`。重新启动后使用 `http://127.0.0.1:3100/register`，其余链接同步替换端口。不要复制生产环境文件。
- 首次启动会初始化数据库与内置目录。运行 `docker compose -f docker-compose.quickstart.yml ps` 检查两个服务的健康状态。需要排障时在本地查看 `docker compose -f docker-compose.quickstart.yml logs --tail 40 backend web`，对外分享前先脱敏。
- 首次管理员入口消失通常是已有账号。默认项目名固定为 `frameisle-quickstart`，换目录仍可能复用原卷。需要多个独立实例时为每套命令指定不同的 `-p` 项目名和端口。
- [源码开发](content/docs/backend/local-development.mdx)可使用 `docker compose -f docker-compose.local.yml up -d --build`，默认在所有网卡发布 3000 端口，仅在可信网络使用。
- 体验版不接入 Host Updater，不会自动迁移数据库。生产环境保留[受管部署与更新流程](content/docs/backend/system-update.mdx)，不要把体验版挂载到生产数据目录或通过公网代理开放。
