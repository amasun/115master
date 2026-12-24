# Cloudflare Workers

归档管理 `115master` 线上使用的 3 个 Cloudflare Workers 代理与分发服务源码。

## 目录结构

| 目录 | 负责路由 | 说明 |
| :--- | :--- | :--- |
| `115master-update-worker/` | `115masterfusion-tmdb-img.xyzpark.com/releases/*` | 脚本更新分发（`user.js` / `meta.js`）与 D1 安装/更新统计面板 |
| `tmdb-api-worker/` | `115masterfusion-tmdb-img.xyzpark.com/3/*` | TMDB API v3 代理（支持 Edge 缓存与 Bearer / `api_key` 鉴权） |
| `tmdb-image-worker/` | `115masterfusion-tmdb-img.xyzpark.com/*` | TMDB 海报/头像与 YouTube 封面图片代理（Cloudflare Cache） |

## 部署与密钥配置

1. **配置 Secrets**：
   ```sh
   # 115master-update-worker（统计面板鉴权 Token）
   cd tools/cloudflare-workers/115master-update-worker
   npx --yes wrangler secret put STATS_TOKEN

   # tmdb-api-worker（TMDB API Key / Bearer Token）
   cd tools/cloudflare-workers/tmdb-api-worker
   npx --yes wrangler secret put TMDB_API_KEY
   ```
2. **初始化 D1 表结构**（仅首次部署 `115master-update-worker` 需要）：
   ```sh
   cd tools/cloudflare-workers/115master-update-worker
   npx --yes wrangler d1 execute 115master-update-stats --remote --file=schema.sql
   ```
3. **部署 Worker**：
   ```sh
   cd tools/cloudflare-workers/115master-update-worker && npx --yes wrangler deploy
   cd tools/cloudflare-workers/tmdb-api-worker && npx --yes wrangler deploy
   cd tools/cloudflare-workers/tmdb-image-worker && npx --yes wrangler deploy
   ```
4. **运行图片 Worker 单测**：
   ```sh
   node --test tools/cloudflare-workers/tmdb-image-worker/worker.test.mjs
   ```
