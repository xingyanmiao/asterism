# 星汇 Constella 第一阶段隔离记录

本记录针对本仓库离线构建的 macOS 桌面 App。基线为 `eb76f56b`。星汇沿用开源 HUD、统计和只读日志索引，第一阶段未接入群聊。

## 路径与标识

| 项目 | 上游路径或标识 | 星汇行为 |
| --- | --- | --- |
| 应用、可执行文件、bundle | `Agent HUD.app`、`Agent HUD`、`app.agenthud.mac` | `星汇 Constella.app`、`Constella`、`local.constella.desktop`。使用选定的 ICNS、1024 PNG 和三环星形菜单栏 template 图。SVG 随源代码保留，App 使用从该 SVG 渲染的 36×36 PNG。 |
| 设置、展示偏好、账本及其他落盘数据 | `~/Library/Application Support/app.agenthud.mac`、旧版 `app.agenthud.next`、`AGENTHUD_DATA_DIR` | macOS 固定为 `~/Library/Application Support/Constella`。星汇启动不迁移数据，也不使用环境变量重定向该路径。 |
| 官方版旧偏好与配额账本 | `app.agenthud.mac`、`app.agenthud.open` 的 NSUserDefaults 域；`Agent HUD Open/usage-ledger.sqlite` 或通过官方 App 的 `AgentHUDDataDirectory` 查找 | 星汇不读取偏好、官方 bundle 或账本，也不导入。 |
| WebView 配置与缓存 | 原 bundle ID 下的 macOS 偏好及 WebKit 数据域，页面内 `agenthud.*` / `agenthud.next.*` | 新 bundle ID，页面键为 `constella.*`。代码中的兼容处理只识别 `constella.next.*`。WebKit 在不同 macOS 版本上的实际目录待实测。 |
| 日志与临时文件 | 上游的 hook 转录、插件通道、`~/.agenthud/tmp` 剪贴板图片和 `~/.agenthud/sessions` 发送任务 | 星汇不启动这些生产者。应用诊断沿用 stderr，无文件日志器。只读采集见下文。 |
| 单实例锁与唤回 IPC | `~/Library/Caches/app.agenthud/instance.lock` 共享 hook 所有权锁；上游数据目录下的 `instance.lock` / `instance.sock` | 星汇不争抢共享 hook 锁。实际活跃的锁和 Unix socket 位于 `~/Library/Application Support/Constella`。共享锁的备用命名也改为 `~/Library/Caches/local.constella.desktop`。 |
| URL scheme 和开发端口 | 桌面 Tauri 配置未发现入站 URL scheme，部分上游代码用外部客户端 scheme 打开会话；Vite 默认 `1420`、`/__bridge` | 星汇未注册入站 scheme。会话点击仅定位本地转录文件。Vite 使用 `127.0.0.1:1421`，关闭开发引擎 bridge。发布 App 不启动 Vite。 |
| Windows / Linux 配置 | `app.agenthud.windows`、`app.agenthud.linux`、`~/.agenthud/data`、Windows NSIS installer hooks | 构建配置继承星汇 ID，Windows WebView 改用 `~/.constella/data` 并解除上游安装钩子。第一阶段未在这两个平台构建或运行。 |

## 注册与联网

| 上游行为 | 星汇处理 |
| --- | --- |
| 启动修复 MCP、Claude Code 和 DeepSeek Harness 的注册；MCP server 名 `agent-hud`、Claude 插件 `agent-hud@agent-hud`、DeepSeek patch 标记 `agent-hud-plugin` | 启动不初始化注册器、不修复已有注册，原生 IPC 拒绝相应命令。桌面构建不打包 engine、MCP relay 或 ACP helper，也不执行 `--mcp`、hooks 或浏览器宿主 CLI 入口。 |
| 客户端 hooks、审批钩子、statusline 或观察器；可能触及 `~/.claude`、`~/.codex`、`~/.cursor`、`~/.gemini`、Copilot、OpenCode、DeepSeek 等配置；本地 `hook-channel`、`hooks/callback.sock` 等 | 不委托 hook 所有权、不安装或卸载 hook、不启动回调或观察器。复用的禁用 inbox 仅以星汇的数据目录为根。禁止从设置打开 hook、审批、Antigravity CLI 配置和 HUD 工具。 |
| 浏览器自动写 `app.agenthud.inspect.json` 到 Chromium `NativeMessagingHosts`，并监听浏览器 IPC；全局剪贴板快捷键与 macOS Carbon `⌘⌥H` | 不启动 Inspect、剪贴板监视、浏览器注册或 IPC，不注册全局快捷键。通过菜单栏操作 HUD。 |
| macOS `SMAppService.mainAppService` 自动注册登录项；其他系统另有 XDG autostart 或 Windows Run | 启动和手动配置入口均禁用。仓库打包配置未发现单独的 macOS LaunchAgent 注册。 |
| 手机局域网 / Remote / 产品扩展；LAN 使用 TCP，并使用 Keychain / TLS 标签 `app.agenthud.local-network.<device>` | 桌面模式不启动分享、LAN、消息服务或产品扩展。没有对应的 TCP 监听、付费服务调用、配对状态或 Keychain 项。 |
| Claude OAuth、桌面客户端的 `<App> Safe Storage`、客户端认证文件、cookies、网页登录、Relay 账户读取 | 不构造账户服务，不加载供应商凭据或浏览器登录；原生登录和凭据操作被拦截。星汇不建立替代钥匙串项。使用量和支持的本地配额记录来自转录，依赖订阅登录态的实时配额不可用。 |
| 更新通知、版本页面、上游发布和下载工作流 | 星汇桌面无产品更新源，禁用更新命令和设置页，本次产物只打 macOS `.app`。上游安装器、更新记录和发布脚本保留在仓库供溯源，构建命令不执行它们。 |
| 遥测 | 在星汇桌面启动路径和构建配置中未发现上报客户端。没有启动账户轮询、网页登录、Remote 或网络共享。出站行为待实测。 |

星汇 Runtime 只配置 `~/.claude/projects`、`~/.codex/sessions` 和 `~/.codex/archived_sessions` 三个只读会话根。读取的是会话记录和用量字段。Codex 额度另外通过官方 CLI 的 `codex app-server` 只读查询（`account/rateLimits/read`，不发送任何提示词），因为星汇以 `--ephemeral` 唤醒 Codex，不留会话记录；查询失败时退回会话记录。用户可能把敏感内容主动写进会话，日志本身仍应视为私人数据。原有上游 engine、installer、浏览器扩展等独立入口仍在源码中，此阶段交付物仅为上述 App。

## 构建和交接

使用 macOS、仓库已安装的 pnpm 依赖和已缓存的 Rust 依赖。在仓库根目录运行：

```sh
COREPACK_ENABLE_NETWORK=0 CARGO_NET_OFFLINE=true pnpm run build:macos
```

默认产物为 `target/release/bundle/macos/星汇 Constella.app`。离线构建通过，Info.plist、arm64 可执行文件、图标、LICENSE 和归属声明已核对。ad hoc 签名通过严格验证。249 项 TypeScript 测试及类型检查通过。Rust 平台定向测试因离线缓存缺少 errno v0.3.14 未执行。构建验证只检查产物文件，没有启动 App。运行验证由主管执行。首先确认与官方版同时打开时各自的进程、锁和唤回行为，再检查登录项、原生宿主、Agent 配置与网络连接是否发生变动。还需实测不同 macOS 版本的 WebKit 数据域、菜单栏浅深色模板渲染，以及过长主目录路径下 Unix socket 的唤回表现。本阶段使用本地 ad hoc 签名，未做发布签名或公证，也未在 Windows/Linux 实测。

当前工作环境禁止写入仓库的 `.git`，创建 `constella` 分支时无法创建 `refs/heads/constella.lock`。改动暂留在原有 `main` 工作区，Git 分支、提交和远端均未变动。

## 第二阶段群聊

星汇菜单栏的「群聊…」打开独立单例。关闭后卸载聊天页面并停止轮询，菜单栏和 HUD 继续运行。窗口尺寸和位置保存在星汇自己的 `~/Library/Application Support/Constella/chat-window.json`。

只有星汇自己的群聊 WebView 可以调用群聊快照命令。每次读取由绝对路径 `/bin/bash` 调用已安装的 agmsg `api.sh get teams`、`get teams <team> members` 和 `get teams <team> messages --limit 200`，使用固定系统 PATH 和清理后的环境。每轮完成约三秒后重试。当前群显示最近 200 条，未读固定为零。群聊页面没有发送入口，也没有应用内 agmsg 持久化、账号或凭据集成。

已安装的 API 内部可能尝试初始化旧存储。星汇将调用放在 macOS 子进程沙箱中，禁止文件写入（`/dev/null` 除外）和联网。如果沙箱不可用或存储读取需要写入，界面提示读取失败。没有非沙箱回退。Codex 终端禁止嵌套该沙箱，带此限制的本地历史读取、Dock 启动和窗口行为由主管在运行验证中确认。

## 第三阶段 A 主窗口与本机 Agent 检测

星汇从 Dock、应用启动和单实例唤回进入主窗口的 HUD 页。三环菜单和 Window 菜单可直达 HUD、群聊、拓展。设置仍用原生独立窗口。主窗口沿用第二阶段的 `chat-window.json` 尺寸与位置记录，关闭时卸载页面，菜单栏进程继续运行。群聊离开当前页时暂停轮询，仍使用第二阶段的只读快照。群聊和 Agent 检测 IPC 只接受星汇主窗口的请求。主窗口另外开放现有统计、会话和外观所需的命令，沿用星汇的原生限制。群聊沙箱现有的可写例外为 `/dev/null` 和 Bash here-document 所需的 `/private/tmp`。

拓展页复用本地可执行文件定位器，查看 Claude Code、Codex、Cursor、Antigravity 和 OpenCode。CLI 版本探测仅传入 `--version`，使用清空的环境、空 HOME 和 macOS 子进程沙箱，禁止写入和联网，阻止访问常见 Agent 配置目录及钥匙串。仅返回路径和解析出的数字版本，探测失败时仍显示已检测到的可执行文件。只有桌面 bundle 的 Antigravity 从应用元数据取版本。检测结果和默认主管由当前发现结果计算，不落盘。

## 第三阶段 B 设置

图标栏和拓展页沿用 Neon 的图形、布局和样式。拓展页沿用 3A 的本机发现，IPC 增加稳定工具 ID，保留安装状态、路径和可读的 Antigravity 应用包版本。发现阶段停止执行 CLI 的 `--version`。已检测到表示找到可执行文件，未检查登录状态。

主窗口左下角的设置按当前页打开。HUD 复用原设置组件，群聊显示当前 agmsg 群名、成员和本群覆盖，拓展打开全局设置。菜单栏的设置入口和原 HUD 设置链接也打开主窗口内的 HUD 设置。群聊仍沿用只读快照，群管理与主管权限保留为占位。API Key 对话框可打开，密钥输入与保存禁用，显示「下一阶段开放」。

主窗口专用 IPC `constella_agent_settings` 读取或写入星汇数据目录下的 `agents.json`。写入在同目录创建独占临时文件，在 Unix 上使用 0600 权限，写完同步后用原子重命名替换。前端串行保存。文件缺失、JSON 无法解析或版本未知时返回内置默认值，读取不改文件。其他 I/O 错误会在界面提示。该 IPC 未对 Agent 暴露，设置不会作为 Agent 的运行参数下发。

文件格式示例：

```json
{
  "version": 1,
  "supervisor": { "mode": "manual", "agentId": "codex" },
  "global": { "codex": { "model": "gpt-5.2", "thinkingEffort": "medium" } },
  "groups": { "研发": { "codex": { "roleDescription": "评审变更" } } }
}
```

自动主管保存为 `{"mode":"auto"}`，展示时按 Claude Code 已安装优先、否则 Codex 解析。手动下拉只接受已发现的工具，已保存的主管后来未检测到时标注状态。工具 ID 为 `claude-code`、`codex`、`cursor`、`antigravity`、`opencode`。群键使用 agmsg 稳定群名。三个配置字段各自按本群覆盖、全局值、内置默认值的顺序解析。未设置模型显示「自动检测」，未设置分工为空，Claude Code 和 Codex 的思考强度默认显示「中」，其他工具禁用强度控件。群内可显式保存与全局当时一致的值，删除字段即恢复继承，空 Agent 与空群记录移除。全局模型恢复「自动检测」时删除该字段。模型候选是离线静态列表，并支持手填。

Neon 接线契约的改动包括 `ExtensionsPage.settingsView`（全局设置视图）、`AgentSettings.fixedGroup`（锁定当前群）和 `AddApiKeyDialog.saveDisabled`（阶段 3B）。群覆盖的回调传显式字段，包括与全局同值的字段，空对象重置本群该 Agent。原始设计交付说明随拓展组件保留，以本节为实际接线说明。
