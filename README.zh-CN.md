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

## 从一段剧本做出三个镜头

1. 在文本节点写下场景，把清晨街景、店铺开门、第一位顾客的特写拆成三个分镜。
2. 将同一组角色和场景参考图连接到不同生图节点，在画布上并排比较结果。
3. 选择支持图生视频的模型，核对时长、分辨率和预计费用后提交生成。
4. 将满意的结果保存到素材库，供下个场景复用。也可以从灵感大厅选择模板开始创作。

## 让 AI 助手操作 FrameIsle

按照 [MCP 接入指南](https://frameisle.xprismai.com/docs/mcp) 配置客户端并妥善保管密钥。先尝试“列出我能使用的图片模型和价格”，再决定是否发起收费任务。开发者可查看 [HTTP API](docs/content/docs/backend/http-api.mdx) 和 [MCP 工具说明](docs/content/docs/backend/agent-mcp.mdx)。

## 本地启动

准备 Git 和 Docker Compose。在可信开发机器上执行以下命令，确保 3000 端口可用，初始化期间请勿向公网开放。

```sh
git clone https://github.com/walkershadow/open-ai-canvas.git
cd open-ai-canvas
docker compose -f docker-compose.local.yml up -d --build
```

访问 [localhost:3000](http://localhost:3000)，完成管理员初始化，再[配置模型渠道](docs/content/docs/backend/channel-configuration.mdx)。自部署需要自行配置供应商凭据并承担调用费用。停止服务可执行 `docker compose -f docker-compose.local.yml down`。

本地源码构建不受 Host Updater 管理。生产部署请核对 [FrameIsle Release](https://github.com/walkershadow/open-ai-canvas/releases)、同版本镜像与[在线更新流程](docs/content/docs/backend/system-update.mdx)，并显式确认安装脚本中的仓库和镜像来源。

## 参与开发

日常开发和 PR 以 `dev` 为目标，`main` 用于稳定版本与正式发布，`upstream-main` 保留官方源码快照。详见[贡献指南](CONTRIBUTING.md)、[发布流程](docs/content/docs/backend/frameisle-ci-scope.mdx)和[安全报告](SECURITY.md)。

## 来源与许可

FrameIsle 基于 [影策 Open AI Canvas](https://github.com/ddcat-ai/open-ai-canvas) 独立开发，扩展了公开模型目录、价格页、灵感大厅与外部 Agent 接入。感谢 ddcat、[上游贡献者和赞助者](README.md#贡献者与团队)及世界引擎团队。

项目采用 [MIT 许可](LICENSE)，保留[第三方版权声明](NOTICE)。模型服务与第三方素材可能另有授权条件。
