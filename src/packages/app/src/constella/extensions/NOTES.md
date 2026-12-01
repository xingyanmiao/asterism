# 星汇 Constella · 图标栏与拓展页组件（Gemini 4 Neon）

本交付供第三阶段 **3B（拓展页设置与主管选择）** 与 **3C（API Key 钥匙串接入）** 直接接入，仅包含 `src/icons/` 与 `src/extensions/`，零新增依赖，严格对齐 `src/chat/` 的星耀靛蓝深浅色视觉语言。

---

## 一、组件与文件清单

### `src/icons/`（左侧竖排图标栏）

| 文件             | 职责                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------- |
| `hud.svg`        | 24×24 单色线条图标（刘海窗框 + 仪表弧线，未复用官方 HUD logo）                              |
| `chat.svg`       | 24×24 单色线条图标（三圆交汇，对齐星汇群聊标识）                                            |
| `extensions.svg` | 24×24 单色线条图标（拼图模块）                                                              |
| `settings.svg`   | 24×24 单色线条图标（六齿精密齿轮）                                                          |
| `RailIcons.tsx`  | 与上述 4 个 SVG 路径完全一致的 React 图标组件（免 `vite-plugin-svgr` 配置）                 |
| `IconRail.tsx`   | 宽 60px 竖排图标栏；选中项浅色圆角底 + 左侧 3px 亮条；悬停/聚焦气泡提示；设置项自动固定底部 |
| `icon-rail.css`  | 图标栏独立样式（作用域 `.constella-rail`）                                                  |
| `index.ts`       | 对外统一导出 `IconRail`、`createDefaultRailItems` 与 4 个图标组件                           |

### `src/extensions/`（拓展页）

| 文件                  | 职责                                                                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`            | 数据契约：`AgentSource`、`AgentProfile`、`GroupOverride`、`SupervisorConfig`、`ApiKeyEntry`、`ExtensionsCallbacks` 等                                                |
| `ExtensionsPage.tsx`  | 拓展页主容器：52px 磨砂顶栏 + 顶部「默认主管」卡片 + 本机官方工具分组 + API Key 接入分组 + 右侧设置面板（<960px 自动切抽屉）                                         |
| `AgentSettings.tsx`   | Agent 配置面板：模型下拉、思考强度 4 档分段控件（不支持自动禁用）、分工说明多行输入、全局默认 / 按群覆盖切换（未改字段显「沿用默认」）、钥匙串脱敏信息与二次确认删除 |
| `AddApiKeyDialog.tsx` | 新增 API Key 弹窗：服务商选择、显示名、模型、密码框（提交后立即清空状态与 DOM 值）、醒目费用与钥匙串安全提示                                                         |
| `helpers.ts`          | 纯逻辑工具：自动主管解析 `resolveAutoSupervisor`、稀疏覆盖压缩 `compactOverrides`、服务商预设等                                                                      |
| `sample-data.ts`      | **虚构**示例数据：Claude 已安装做主管、Codex 在 `lab_1` 覆盖思考强度为「最高」、Cursor 未安装且禁用思考强度、OpenCode 未登录、有效 DeepSeek Key、无效通义千问 Key    |
| `extensions.css`      | 拓展页独立样式（作用域 `.constella-ext` 与 `.constella-ext__dialog-layer`）                                                                                          |
| `index.ts`            | 对外统一导出                                                                                                                                                         |

---

## 二、回调契约（`ExtensionsCallbacks`）

组件完全无副作用，所有写盘、CLI 探测与钥匙串操作均经 `callbacks` 交给宿主：

| 回调                    | 参数                            | 预期行为                                                                                                                                                                                |
| ----------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onChangeSupervisor`    | `next: SupervisorConfig`        | 写入星汇自身配置文件；`mode: "auto"` 时后端按「已安装 Claude → 否则 Codex」解析，可将结果回填到 `resolvedAgentId`                                                                       |
| `onUpdateAgentGlobal`   | `(agentId, patch)`              | 合并更新该 Agent 的全局默认字段（`model` / `roleDescription` / `thinkingEffort`）                                                                                                       |
| `onUpdateGroupOverride` | `(groupId, agentId, overrides)` | 存储**稀疏差异对象**（组件已通过 `compactOverrides` 剔除与默认一致的字段）；若 `overrides` 为空对象，宿主可直接删除该 `(groupId, agentId)` 覆盖记录                                     |
| `onResetGroupOverride`  | `(groupId, agentId)`            | 清除该群对该 Agent 的全部覆盖字段                                                                                                                                                       |
| `onAddApiKey`           | `payload: AddApiKeyPayload`     | 将 `payload.apiKey` 写入 macOS 钥匙串（如 `security-framework`），生成脱敏 `ApiKeyEntry`（仅存 `lastFour`）并创建/刷新对应 `AgentProfile`；支持返回 `Promise`（失败抛错会在弹窗内展示） |
| `onDeleteApiKey`        | `keyId: string`                 | 从 macOS 钥匙串删除对应条目，同时移除关联 `AgentProfile` 与相关 `GroupOverride`                                                                                                         |
| `onRefreshDiscovery?`   | `()`                            | 可选；存在时顶栏显示「重新检测」按钮，触发本机 CLI 重新探测与密钥连通性校验                                                                                                             |

---

## 三、和 Codex 接线要点

1. **安全红线（密钥零滞留）**：
   - `ApiKeyEntry` 和 `AgentProfile` 永远不含明文密钥；`AddApiKeyDialog` 在触发 `onAddApiKey(payload)` 前就同步清空 React state 与 `<input>` DOM 值。
   - 宿主收到 `payload.apiKey` 后应直接写入 macOS Keychain，**不落明文 JSON、不写日志**，随后只把 `lastFour` 回传给前端状态。
   - 订阅工具（`source.kind === "local"`）继续严守合规红线：只探测和调用原版官方 CLI，绝不读取 `~/.claude` / `~/.codex` / `~/.cursor` / `~/.gemini` 的登录令牌。
2. **配置文件归星汇持有、对 Agent 只读**：
   - 全局默认、群覆盖、主管设置写入 `~/Library/Application Support/Constella/` 下的星汇配置文件（而非让 Agent 可写的群产出目录 `files/`），调度器拉起 CLI 时按「全局默认 + 当前群 `GroupOverride`」合并计算生效参数。
3. **主管自动解析一致性**：
   - 前端提供 `resolveAutoSupervisor(agents)`：优先 `source.tool === "claude-code" && status === "installed"`，否则回退 `source.tool === "codex" && status === "installed"`。
   - 若后端已在 `SupervisorConfig` 里给出 `resolvedAgentId`，界面优先展示宿主解析结果，确保展示与调度器判定完全一致。
4. **分工说明（`roleDescription`）写入节奏**：
   - `AgentSettings` 内置本地草稿态，中文输入法组合过程不会逐字打 IPC；在失焦、点击「保存改动」或按 `⌘↵` 时才触发 `onUpdateAgentGlobal` / `onUpdateGroupOverride`。
5. **IconRail 与 macOS Overlay 标题栏配合**：
   - `IconRail` 固定宽度 `60px`，支持 `topInset`（例如传 `42` 避让红绿灯）与 `topSlot`。
   - 图标栏按钮的悬停提示通过右侧浮动层渲染，请确保外层布局容器不要对 `IconRail` 自身设置 `overflow: hidden`（右侧内容区可独立 `overflow: hidden`）。
   - 如果项目未配置 `vite-plugin-svgr`，直接从 `src/icons` 导入 `HudIcon` / `ChatIcon` / `ExtensionsIcon` / `SettingsIcon` 即可；需要纯资源文件时则引用同目录的 `*.svg`。
6. **深浅色与样式隔离**：
   - 样式严格限定在 `.constella-rail`、`.constella-ext`、`.constella-ext__dialog-layer`，支持宿主 `.dark`、`[data-theme="dark"]`，也支持组件 prop `dark` 强制预览深色模式。

---

## 四、最小示例用法

```tsx
import { IconRail, createDefaultRailItems } from "../icons";
import {
  ExtensionsPage,
  sampleAgents,
  sampleApiKeys,
  sampleExtensionGroups,
  sampleExtensionsCallbacks,
  sampleGroupOverrides,
  sampleSupervisorConfig,
} from "./";

<div style={{ display: "flex", height: "100vh" }}>
  <IconRail
    items={createDefaultRailItems({ chatUnread: 3 })}
    activeId="extensions"
    onSelect={(id) => console.info("nav", id)}
    topInset={40}
  />
  <div style={{ flex: 1, minWidth: 0 }}>
    <ExtensionsPage
      agents={sampleAgents}
      apiKeys={sampleApiKeys}
      groups={sampleExtensionGroups}
      groupOverrides={sampleGroupOverrides}
      supervisor={sampleSupervisorConfig}
      callbacks={sampleExtensionsCallbacks}
    />
  </div>
</div>;
```
