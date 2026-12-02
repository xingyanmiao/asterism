# 星汇 Constella · 群聊界面（cursor-ide）

实现目录：`src/chat/`。组件只吃 props、只经 `ChatCallbacks` 发动作。

## 组件清单

| 文件 | 职责 |
| --- | --- |
| `ChatLayout.tsx` | 三栏壳：群列表 / 消息+输入 / 流程图；窄窗抽屉；⌘F 搜索、⌘⇧F 切流程图 |
| `GroupList.tsx` | 左侧群列表 + 未读角标 |
| `MessageList.tsx` | 气泡、日期分隔、己方靠右、失败态、搜索高亮、定位脉冲 |
| `Composer.tsx` | 收件人胶囊 + 输入；Enter 发送 / Shift+Enter 换行 |
| `FlowPanel.tsx` | 垂直流程节点；主线/全部；hover 亮相关支路；点节点 `onOpenMessage` |
| `chat.css` | 聊天作用域 token（星耀靛蓝），深浅色 |
| `sample-data.ts` | **虚构**示例（空群、缺摘要、长消息、深色群、失败消息、多成员） |
| `format.ts` / `members.ts` / `cn.ts` | 纯工具，无新依赖 |
| `types.ts` | 数据契约（Claude 起草；界面勿改语义） |
| `index.ts` | 对外导出 |

## 主要 props

### `ChatLayoutProps`
- `groups` / `activeGroupId` / `messages` / `flowNodes` / `callbacks`
- `members?`：默认取当前群 `group.members`
- `dark?`：强制 `.constella-chat--dark`
- `defaultFlowOpen?` / `highlightMessageId?`

### `MessageListProps`
- `searchQuery` / `onSearchQueryChange` / `searchOpen` / `onSearchOpenChange`
- `highlightMessageId`：流程图点过来时滚动并 1.2s 脉冲

### `FlowPanelProps`
- `nodes` / `members` / `onOpenMessage`
- `mode`：`main` | `all`（默认主线）
- `lockLatest`：锁定滚到最新

### `ComposerProps`
- `onSend(groupId, body, to)`：`to=[]` 表示全群

## 与 Codex 接线注意

1. **数据单向**：宿主把 inbox/文件解析成 `Group[]` / `Message[]` / `FlowNode[]` 再灌入；UI 不读磁盘。
2. **`replyTo` → `FlowNode.parentId`**：只在有明确回复时建边；不要用时间邻近猜边。
3. **摘要**：解析末行 `⟦摘要：…⟧` 写入 `Message.summary` 与 `FlowNode.text`。缺摘要时 `FlowNode.text` 给 `""` 或 `"暂无摘要"`（UI 都显示「暂无摘要」）。宿主只在后端剥离尾部摘要行，气泡按契约直接渲染正文。
4. **`onSend`**：UI 只回调；发送中/失败由宿主回写 `status: "sending" | "failed"`。
5. **`onOpenMessage`**：宿主可同步 URL/选区；UI 内部也会高亮滚动。
6. **`onSearch`**：可选；⌘F 打开本地高亮，同时把 query 回传给宿主做全量检索。
7. **导入路径**：进宿主后共享组件用 `@agent-hud/ui/components/...`；本包目前自绘控件 + `lucide-react`，未强依赖 shadcn，避免桥接期缺文件。
8. **样式**：务必 `import "@agent-hud/.../chat.css"`（或本目录 `./chat.css`），token 挂在 `.constella-chat`，不改 `global.css`。
9. **收起流程图**：宽屏下面板 `display:none` 仍挂载；`mode` / `lockLatest` 由 `ChatLayout` 提升，窄屏抽屉卸载也不丢状态。
10. **主线启发式**（`selectMainline`）：保留「有子节点 / 非平凡 ACK / 活跃 state / 最新节点祖先」；接线后若 ACK 规则要改，只动这一处。

## 对 `types.ts` 的修改建议（勿静默改）

1. **`Message.body`**：星汇宿主保证正文已剥离摘要行，契约保持原义。
2. **`FlowNode.text` 空值约定**：缺摘要统一 `""`，由 UI 显示「暂无摘要」，避免有的写占位符有的写空。
3. **可选 `FlowNode.kind?: "ack" | "task"`**：比正则认 ACK 更稳，主线过滤可升级。
4. **可选 `Group.avatarColor?: string`** / `Member.color?: string`：列表头像与家族色覆盖。
5. **可选 `ChatCallbacks.onRetry?(messageId)`**：失败气泡一键重发。
6. **`MemberKind`**：若 DeepSeek 要独立色，再加 `"deepseek"`；现用 `other`。

## 示例用法（宿主）

```tsx
import {
  ChatLayout,
  sampleGroups,
  messagesForGroup,
  flowNodesForGroup,
  sampleCallbacks,
} from "./chat";

const groupId = "lab_1";
<ChatLayout
  groups={sampleGroups}
  activeGroupId={groupId}
  messages={messagesForGroup(groupId)}
  flowNodes={flowNodesForGroup(groupId)}
  callbacks={sampleCallbacks}
  dark
/>;
```

## 星汇宿主接入

`ChatWindow` 通过原生只读命令加载数据。当前群的真实席位仍在 `Group.members` 中，历史消息里已退群的参与者通过 `ChatLayout.members` 补齐显示。输入框通过 `readOnly` 禁用。

第四阶段的原生快照为群增加可选 `managed` 与 `archived` 字段。星汇创建的群使用稳定文件夹 ID 作为 `Group.id`，已有 agmsg 群继续用原有名称作为只读 ID。原生发送以批次 ID 记录每个收件人的结果，快照按批次合并关联的消息行。
