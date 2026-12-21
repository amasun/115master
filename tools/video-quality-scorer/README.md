# 115 视频画质抽样打分工具（自包含分发包）

对 115 网盘视频做**帧抽样无参考画质评分**（0–100，S/A/B/C 分级），每部影片只通过 HTTP Range 读取约 5–15 MB，不下载整片；可选把分数无损写入 115 文件备注，让 115master 影视库按画质筛选 / 排序。

## 分发方式（文件夹即唯一分发通道）

- 复制整个 `video-quality-scorer/` 文件夹到任意机器即可使用，**不依赖仓库内任何其它文件，无需 `npm install`**。
- 内置 115 客户端：`vendor/drive115.bundle.mjs`（单文件、零外部依赖）。
- 同一个文件夹同时是 **Agent Skill**（见 [SKILL.md](./SKILL.md)）：放进 `.agents/skills/`、`~/.claude/skills/` 等技能目录即可被各类 AI 助手按规范调用。

## 运行要求

| 项目 | 要求 |
| :--- | :--- |
| Node.js | ≥ 20 |
| ffmpeg / ffprobe | 在 `PATH` 中 |
| 115 登录态 | `--cookie-file` 或环境变量 `COOKIE_115`（仅操作 115 时需要；`score --file` 本地文件不需要） |
| Python（可选） | 仅 `--engine topiq` 需要：`pip install -r python/requirements.txt` |

## 快速开始

```bash
cd video-quality-scorer
node scripts/cli.mjs doctor                                        # 环境自检
node scripts/cli.mjs score --file ./sample.mp4                     # 本地文件试打分
node scripts/cli.mjs scan --cid <目录ID> --limit 20                # 只出分（不写云端）
node scripts/cli.mjs report                                        # 看分布与最低/最高分
node scripts/cli.mjs scan --cid <目录ID> --limit 200 --write-desc  # 确认后写入 115 备注
npm test                                                           # 单元测试（node:test，无依赖）
```

## 目录结构

```text
video-quality-scorer/
├── SKILL.md                    # Agent Skill 说明（交互原则、阈值、命令）
├── README.md
├── package.json                # 零依赖
├── config/scoring.json         # 采样点 / 等级阈值 / CPU 启发式常量（唯一配置源）
├── scripts/cli.mjs             # 入口：doctor | score | scan | report | export
├── scripts/lib/                # 抽帧、评分、聚合、备注块读写、账本、115 客户端适配
├── python/                     # 可选 TOPIQ-NR 引擎
├── vendor/drive115.bundle.mjs  # 内置 115 API 客户端
└── test/                       # node:test 单测
```

## 与 115master 的关系

画质分以 `q=<1-100>` / `qAt=<日期>` 形式写入 115 文件备注的 `[115M:VIDEO:v1]` 块；115master 影视库读取同一字段后，会在**全库至少一部有分时**自动出现画质筛选（S/A/B/C/未评分）、排序（画质高→低 / 低→高，未评分恒定沉底）与卡片角标融合；从未跑过本工具的用户界面完全不变。

## 维护者备注

`vendor/drive115.bundle.mjs` 由 115master 仓库的 `packages/drive115` 打包得到（esbuild：`--bundle --format=esm --platform=node --target=node20 --minify`）。使用者无需也不应关心该步骤；仅当 115 API 变更需要升级内置客户端时，由维护者重新生成并替换此文件。
