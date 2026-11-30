# 播放器自动播放被静音时缺少用户提示

Status: needs-triage
Priority: low

## 背景

播放器默认偏好为 `muted: true` + `autoPlay: true`（配合浏览器 autoplay 政策的设计取舍）。
当用户偏好已是「有声」时，不同入口表现不一致：

| 入口 | 打开方式 | 结果 |
| --- | --- | --- |
| 影视库浮窗 | 当前页面内 overlay，点击有 user activation | 有声自动播放 ✅ |
| 115 原生界面快捷播放 | `goToPlayer(..., true)` → `GM_openInTab` 新标签页 | 新页面无手势 → `NotAllowedError` → 代码兜底自动转静音重播 🔇 |

兜底逻辑位置：

- Native/Hls：`src/components/XPlayer/hooks/playerCore/useNativePlayerCore.ts` `play()` 的
  `NotAllowedError` 分支（置 `isSuspended` + `videoElement.muted = true` 后重播）
- AvPlayer：`src/components/XPlayer/hooks/playerCore/useAvPlayerCore.ts`
  （`isSuspended` 标记音频挂起，`resumeSuspended` 可恢复）

## 问题

被兜底静音时**用户无感知**：画面正常播放但没有声音，也不知道如何快速恢复
（需要自己注意到右下角静音按钮）。

## 建议方案（待评估，暂不实现）

在 `isSuspended === true` 时显示一次性 HUD 提示（如左下角
「已自动静音：浏览器要求首次交互后才能出声，点此恢复」），点击即 `resumeSuspended` /
取消静音；canplay 后自动淡出或用户交互后消失。Native/Hls 与 AvPlayer 两个内核行为需统一。

## 决策

2026-11-30：与用户确认暂不修改，仅记录待办。
