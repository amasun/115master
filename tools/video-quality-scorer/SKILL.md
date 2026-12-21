---
name: 115-video-quality-scorer
description: Sample-frame no-reference quality scoring for 115 Cloud Drive videos. Extracts 3–5 frames per video via HTTP Range (no full download), scores 0–100 with a zero-dependency CPU heuristic or an optional GPU TOPIQ-NR engine, grades S/A/B/C, keeps a resumable ledger, and can losslessly write the score into the 115 file note (`[115M:VIDEO:v1]` q field) so the 115master media library can filter/sort by quality. Use when asked to rate, audit, rank or find blurry / fake-4K / low-quality videos, or to decide which videos deserve Level 1 vs Level 2 compression.
---

# 115 视频画质抽样打分（自包含分发包）

本目录是**完全自包含**的分发单元：复制整个文件夹即可使用，不依赖仓库内任何其它文件、不需要 `npm install`（内置 115 客户端 `vendor/drive115.bundle.mjs`）。运行时只需要 **Node ≥ 20** 与 **ffmpeg / ffprobe**；深度学习引擎（Python + pyiqa）为可选增强。

## 1. 交互与回复原则

1. **先自检**：首次使用先运行 `node scripts/cli.mjs doctor`，确认 Node、ffmpeg/ffprobe、内置客户端、凭据就绪，再继续。
2. **默认只出分、不写云端**：`scan` 默认仅在本地账本出分；只有用户**明确同意**后才加 `--write-desc` 写入 115 文件备注。写入前先展示分布与最低/最高分样本，让用户确认。
3. **参数不明先建议再执行**：用户只说「打个分 / 找糊片」而没给范围时，主动询问并给出建议：
   - **范围**：建议从体积最大的目录或 `--min-size-gb 5` 的大文件开始（高体积更值得评估是否「假 4K」）；
   - **引擎**：有 NVIDIA GPU 且装好 pyiqa → 推荐 `--engine topiq`（更准，能识别 AI 涂抹/块效应）；否则用默认 `cpu` 并明确告知它是**启发式、未经大样本校准**；
   - **数量**：首次建议 `--limit 20` 小样试跑，核对分数与肉眼观感，再放量。
4. **先校准再批量**：批量写入前，建议挑 10 部不同画质样片（真 4K、伪 4K、优质 1080P、老糊片）跑 `score`，确认分数排序与观感吻合；不吻合则调整 `config/scoring.json` 的 `cpuHeuristic` 或改用 `topiq`。
5. **引擎不混用**：同一片库尽量固定一个引擎，不同引擎的分数尺度不可直接比较。
6. **收尾汇报**：用 `report` 的分布与最低/最高分样本汇报（S/A/B/C 数量、失败数、是否已写入备注）；**严禁**在任何输出里打印 Cookie 明文。

## 2. 命令速查

```bash
node scripts/cli.mjs doctor
node scripts/cli.mjs score --file ./sample.mp4
node scripts/cli.mjs score --pickcode <pickCode>                      # 取临时直链 + HTTP Range 抽帧
node scripts/cli.mjs scan --cid <目录ID> --min-size-gb 5 --limit 20  # 只出分，写本地账本
node scripts/cli.mjs scan --cid <目录ID> --limit 200 --write-desc    # 用户确认后：写入 115 备注
node scripts/cli.mjs report --ledger ./quality-ledger.jsonl
node scripts/cli.mjs export --ledger ./quality-ledger.jsonl --out ./quality-scores.json
```

凭据优先级：`--cookie-file` > 环境变量 `COOKIE_115` > `~/.115-mcp/config.json`（便利兜底）。

## 3. 评分、聚合与分级

- **抽帧**：按时长 `15% / 35% / 55% / 75% / 85%` 取 5 个点（短视频 < 30s 取 `20% / 50% / 80%`），每帧取原分辨率灰度/PNG。
- **无效帧过滤**：纯黑、过曝、平坦、无细节帧直接丢弃，不参与得分。
- **稳健聚合**：有效帧 < 3 → 不给分（`insufficient_frames`）；≥ 4 帧时去掉最低 1 帧；取剩余中位数，夹到 1–100。
- **等级**（阈值在 `config/scoring.json`，与 115master 前端一致）：

| 等级 | 分数 | 含义 |
| :--- | :--- | :--- |
| **S** | ≥ 85 | 高锐度精品 / 真 4K |
| **A** | 75–84 | 优质清晰 |
| **B** | 60–74 | 普通合格 |
| **C** | < 60 | 糊片 / 涂抹 / 伪高清 |

- **引擎**：
  - `cpu`（默认，零依赖）：绝对锐度（全分辨率平均梯度，对数）+ 原生细节比（全/半分辨率梯度比，低清放大的伪高清会偏低）各占 50%。**启发式**，浅景深/暗场片可能偏低，批量前务必校准。
  - `topiq`（可选）：Python + `pyiqa` 的 TOPIQ-NR 无参考画质模型，需先 `pip install -r python/requirements.txt`；4090 上单部约 0.2 s 推理。
  - `auto`：探测到 pyiqa 用 `topiq`，否则回退 `cpu`。

## 4. 写入 115 备注的约定（与 115master 兼容）

- 只维护 `[115M:VIDEO:v1] … [/115M]` 块里的 `q`（1–100 整数）、`qAt`（评分日期）、`updatedAt` 三行；块内其它键、`[115M:MARKERS:v1]` 打点块与用户手写文字**原样保留**；重复写入幂等。
- 备注总长超过 2000 字符时**放弃写入**（账本记 `writeSkipped: desc_too_long`），绝不截断既有内容。
- 写入前后各限速（默认 URL 间隔 300 ms、写入间隔 500 ms），并发上限 3，避免触发 115 风控。
- 只读元数据操作：**本工具不删除、不移动、不重命名任何网盘文件**。

## 5. 与压片工作流的协同建议

- 体积大但分数低（尤其 4K 且 `C` 级）→ 多为假 4K / 涂抹，优先走**二级 `compact`**（4K 降 1080P）狠压；
- 分数 ≥ 85（`S`）的真锐利大片 → 优先保护，建议走**一级 `balanced`** 或保持原样；
- 带星标 / 文字标签 / 打点的影片，无论分数高低仍按压片规范的「三重保护」处理。

## 6. 故障排查

| 现象 | 处理 |
| :--- | :--- |
| `未找到 115 Cookie` | 提供 `--cookie-file` 或设置 `COOKIE_115` |
| `ffprobe/ffmpeg 未找到` | 安装 ffmpeg 并加入 `PATH`，再跑 `doctor` |
| 抽帧大量 `extract_failed` / 403 | 直链失效或 UA/Cookie 不一致：重新取链，保持单路低并发 |
| `insufficient_frames` | 影片过暗/过短/损坏；可 `--frames` 增加采样或换引擎 |
| `desc_too_long` | 该文件备注已接近 2000 字符，需用户先精简备注 |
