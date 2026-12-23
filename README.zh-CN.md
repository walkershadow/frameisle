<p align="center"><img src="web/public/frameisle-logo.png" width="88" alt="FrameIsle"></p>

<h1 align="center">FrameIsle</h1>

<p align="center"><strong>面向分镜、图片与视频生成的开源 AI 无限画布</strong></p>

<p align="center">
  <a href="https://frameisle.xprismai.com/">在线体验</a> ·
  <a href="https://frameisle.xprismai.com/models">模型目录</a> ·
  <a href="https://frameisle.xprismai.com/pricing">使用价格</a> ·
  <a href="https://frameisle.xprismai.com/docs/mcp">MCP 接入</a> ·
  <a href="README.md">English</a>
</p>

FrameIsle 把剧本、角色参考图、分镜草稿和生成结果放在同一张画布上。你可以从一个镜头分出多个版本，比较不同模型的画面，再选一张作为视频的起始参考。

![FrameIsle 画布实录，从蓝色水瓶参考图、六视图到两个场景首帧与视频预览](docs/media/frameisle-canvas.gif)

[下载可编辑的画布样例 · ZIP，6 MB](https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docs/media/blue-bottle.zip) · [查看静态大图](docs/media/frameisle-canvas.jpg)

## 跟着演示拆解两个镜头

进入**画布列表 → 导入**，直接选择 ZIP，无需解压。打开 *Blue Bottle / Two shots*，从缩放菜单选择适配画布，查看整个项目。

1. 选中 **Ref**，沿连线查看同一人物的六个角度。
2. 对比 **A** 和 **B** 两张首帧。第一张交代厨房环境，第二张把水瓶送到镜头前。
3. 鼠标悬停在 **Shot A** 和 **Shot B** 上预览视频。拖动节点，再次打开画布查看保存的布局。

样例包含 11 个可编辑节点、14 条连线及 AI 生成的媒体文件。导入和播放无需模型密钥。重新生成需要配置模型渠道，可能产生费用。

## 让 AI 助手操作 FrameIsle

按照 [MCP 接入指南](https://frameisle.xprismai.com/docs/mcp) 配置客户端并妥善保管密钥。先尝试“列出我能使用的图片模型和价格”，再决定是否发起收费任务。开发者可查看 [HTTP API](docs/content/docs/backend/http-api.mdx) 和 [MCP 工具说明](docs/content/docs/backend/agent-mcp.mdx)。

## 本地启动

准备 Docker Compose v2 和 curl，在空目录运行下面两条命令。[体验版配置](docker-compose.quickstart.yml)会拉取固定版本的 AMD64 或 ARM64 镜像，无需克隆仓库或本地编译。

```sh
curl -fLO https://raw.githubusercontent.com/walkershadow/open-ai-canvas/main/docker-compose.quickstart.yml
docker compose -f docker-compose.quickstart.yml up -d --wait
```

打开[首次注册](http://127.0.0.1:3000/register)，用用户名和密码创建管理员，然后到[画布列表](http://127.0.0.1:3000/canvas)导入演示包。新装工作区可能显示上游名称“影策”，可在后台外观设置中修改。

执行 `docker compose -f docker-compose.quickstart.yml down` 停止服务，数据保留在本机卷中。端口调整、故障排查和源码构建见[本地体验指南](docs/quickstart.md#中文指南)。

体验版仅监听本机，使用独立 SQLite 数据卷，不接入在线更新。生产部署请使用配套的 [FrameIsle Release](https://github.com/walkershadow/open-ai-canvas/releases) 和 [Host Updater](docs/content/docs/backend/system-update.mdx)。

## 参与开发

日常开发和 PR 以 `dev` 为目标，`main` 用于稳定版本与正式发布，`upstream-main` 保留官方源码快照。详见[贡献指南](CONTRIBUTING.md)、[发布流程](docs/content/docs/backend/frameisle-ci-scope.mdx)和[安全报告](SECURITY.md)。

## 来源与许可

FrameIsle 基于 [影策 Open AI Canvas](https://github.com/ddcat-ai/open-ai-canvas) 独立开发，扩展了公开模型目录、价格页、灵感大厅与外部 Agent 接入。感谢 ddcat、[上游贡献者和赞助者](README.md#贡献者与团队)及世界引擎团队。

项目采用 [MIT 许可](LICENSE)，保留[第三方版权声明](NOTICE)。模型服务与第三方素材可能另有授权条件。
