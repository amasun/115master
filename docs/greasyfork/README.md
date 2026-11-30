# Greasy Fork 发布清单（115 master fusion+）

> 结论：Greasy Fork 上传仅支持网页人工操作（登录 → 发起编写/上传脚本），无公开 API，
> 需账号持有人本人完成。本目录已备齐全部发布材料。

## 一、上传文件（二选一路径）

1. 登录 https://greasyfork.org/zh-CN → 「发布你编写的脚本」→「上传脚本文件」
2. 上传脚本代码：`apps/monkey/dist/115master-fusion.greasyfork.user.js`
   （GF 专用变体：已自动剥离 `@downloadURL` / `@updateURL`，GF 会托管更新通道；
   主构建 `115master-fusion.user.js` 不受影响，仍走自建域名更新）
3. 后续更新：`pnpm --filter @115master/monkey build` 会同时产出两个变体，
   到 GF「编辑脚本 → 上传新版本」上传 `greasyfork.user.js` 即可

## 二、发布前必须核对的 meta（重要）

Greasy Fork 与自建托管规则不同，当前 meta 有以下注意点：

| 项目 | 现状 | 建议 |
|---|---|---|
| `@license MIT` | ✅ 已有 | 保持 |
| `@updateURL` / `@downloadURL` | 主构建指向自建域名 | GF 变体已自动剥离（`pnpm build:greasyfork`），无需手工删除 |
| `@include https://www.javlibrary.com/*` | 有 | ⚠️ 高风险项：GF 政策禁止「发布目的为导航/推广成人网站」的脚本；为刮削取数一般可过审，但描述里不得出现色情站链接/推广语 |
| `@description` | 中文，含「番号专线」等词 | 措辞保持功能性描述（现有版本即可），不要加刮削站点名称 |
| 代码可读性 | Vite 构建产物（未混淆） | GF 要求代码不得混淆压缩到不可审；当前产物可读，符合要求 |
| `@antifeature` | 无 | 本脚本无广告/挖矿，无需声明 |

## 三、发布材料

- **简介页文案**：`docs/greasyfork/description.md`（复制到 GF 的「附加信息」/简介框）
- **首次发布版本说明**：`docs/greasyfork/changelog-v2.7.99.md`
- **日常发版流程**：`pnpm push` 推 v2 → CI 出 Release → 手动到 GF 上传新 `.user.js` 并粘贴对应版本 changelog（GF 无 API，此步无法自动化；如嫌繁琐可只把 GF 作为低频同步渠道）

## 四、双通道策略（推荐）

- **GitHub Release + 自建 Worker 代理**：主发版渠道（已有自动化）
- **Greasy Fork**：发现流量 + 反馈区渠道，手动同步（每个 stable 版本上传一次即可，不必逐 patch 跟）
- 两边版本号保持一致（`@version` 相同），避免用户侧更新混乱
