const GITHUB_RELEASE_BASE = 'https://github.com/amasun/115master/releases/latest/download'
const HASH_SALT = '115master-fusion-update-v1'

const RELEASE_ASSETS = {
  '/releases/115master-fusion.meta.js': {
    kind: 'meta',
    filename: '115master-fusion.meta.js',
  },
  '/releases/115master-fusion.user.js': {
    kind: 'user',
    filename: '115master-fusion.user.js',
  },
}

function getShanghaiDay(now = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(now)
}

async function computeAnonHash(request) {
  const ip = request.headers.get('cf-connecting-ip')
    || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || '0.0.0.0'
  const ua = request.headers.get('user-agent') || 'unknown'
  const raw = new TextEncoder().encode(`${HASH_SALT}:${ip}|${ua}`)
  const digest = await crypto.subtle.digest('SHA-256', raw)
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16)
}

function resolveCountry(request) {
  const code = request.cf?.country
  if (typeof code === 'string' && code.trim())
    return code.trim().toUpperCase()
  return 'UNKNOWN'
}

async function recordUpdateEvent(env, kind, request) {
  if (!env.DB)
    return
  try {
    const day = getShanghaiDay()
    const anonHash = await computeAnonHash(request)
    const country = resolveCountry(request)
    await env.DB.prepare(
      `INSERT INTO update_events (day, kind, anon_hash, hits, country)
       VALUES (?1, ?2, ?3, 1, ?4)
       ON CONFLICT (day, kind, anon_hash)
       DO UPDATE SET hits = hits + 1, country = excluded.country`,
    )
      .bind(day, kind, anonHash, country)
      .run()
  }
  catch {
    // 统计写入失败不影响正常更新分发
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  })
}

function formatCountryLabel(code) {
  if (!code || code === 'UNKNOWN')
    return '未知 (UNKNOWN)'
  try {
    const display = new Intl.DisplayNames(['zh-CN'], { type: 'region' }).of(code)
    return display ? `${display} (${code})` : code
  }
  catch {
    return code
  }
}

function renderStatsHtml(stats) {
  const rows = stats.daily
    .map(
      row => `<tr>
        <td>${row.day}</td>
        <td>${row.activeDevices}</td>
        <td>${row.newDevices}</td>
        <td>${row.metaUnique} (${row.metaHits})</td>
        <td>${row.userUnique} (${row.userHits})</td>
      </tr>`,
    )
    .join('')

  const countryRows = stats.countries
    .map(
      row => `<tr>
        <td>${formatCountryLabel(row.country)}</td>
        <td>${row.activeDevices}</td>
        <td>${row.hits}</td>
      </tr>`,
    )
    .join('')

  const chartPayload = JSON.stringify({
    today: stats.today.day,
    daily: stats.daily,
    countries: stats.countries.map(row => ({
      code: row.country,
      label: formatCountryLabel(row.country),
      activeDevices: row.activeDevices,
      hits: row.hits,
    })),
  }).replace(/</g, '\\u003c')

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>115master fusion+ 安装与更新统计</title>
  <script src="https://cdn.jsdelivr.net/npm/echarts@5.6.0/dist/echarts.min.js" defer></script>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #09090b; color: #f4f4f5; margin: 0; padding: 32px 20px; }
    .wrap { max-width: 880px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    h2 { font-size: 15px; margin: 24px 0 12px; color: #e4e4e7; }
    p.sub { color: #a1a1aa; font-size: 13px; margin: 0 0 24px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 12px; margin-bottom: 24px; }
    .card { background: #18181b; border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 14px 16px; }
    .card .label { color: #a1a1aa; font-size: 12px; }
    .card .val { font-size: 24px; font-weight: 700; color: #b6f508; margin-top: 6px; font-variant-numeric: tabular-nums; }
    .card .val.sky { color: #38bdf8; }
    .card .hint { color: #71717a; font-size: 11px; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .chart-card { background: #18181b; border: 1px solid rgba(255,255,255,0.08); border-radius: 12px; padding: 16px 18px; margin-bottom: 24px; }
    .chart-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
    .chart-title-wrap h2 { margin: 0; font-size: 15px; color: #f4f4f5; }
    .chart-summary { color: #a1a1aa; font-size: 12px; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .chart-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
    .legend { display: flex; align-items: center; gap: 8px; }
    .legend-btn { display: inline-flex; align-items: center; gap: 6px; background: #121215; color: #e4e4e7; border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 5px 10px; font-size: 12px; cursor: pointer; transition: opacity .15s, border-color .15s; }
    .legend-btn.off { opacity: 0.42; }
    .dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; }
    .dot.active { background: #b6f508; }
    .dot.new { background: #38bdf8; }
    .range-tabs { display: inline-flex; background: #121215; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 2px; }
    .range-btn { background: transparent; color: #a1a1aa; border: 0; border-radius: 6px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
    .range-btn.active { background: #27272a; color: #f4f4f5; font-weight: 600; }
    .chart-stage { position: relative; width: 100%; }
    .chart-stage svg { width: 100%; height: auto; display: block; overflow: visible; touch-action: pan-y; }
    .chart-tooltip { position: absolute; pointer-events: none; background: rgba(18, 18, 21, 0.96); border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; padding: 9px 11px; font-size: 12px; color: #f4f4f5; box-shadow: 0 10px 28px rgba(0,0,0,0.45); min-width: 168px; z-index: 10; display: none; font-variant-numeric: tabular-nums; }
    .chart-tooltip .tt-date { font-weight: 600; margin-bottom: 6px; color: #ffffff; }
    .chart-tooltip .tt-row { display: flex; justify-content: space-between; gap: 14px; line-height: 1.55; color: #d4d4d8; }
    .chart-tooltip .tt-val { font-weight: 600; color: #f4f4f5; }
    .chart-tooltip .tt-val.green { color: #b6f508; }
    .chart-tooltip .tt-val.sky { color: #38bdf8; }
    .map-stage { position: relative; width: 100%; height: 420px; background: radial-gradient(circle at 50% 45%, rgba(56, 189, 248, 0.06), rgba(9, 9, 11, 0.45) 72%); border: 1px solid rgba(255,255,255,0.05); border-radius: 10px; overflow: hidden; }
    .map-canvas { width: 100%; height: 100%; }
    .map-stage svg { width: 100%; height: 100%; display: block; }
    .map-land { fill: #202026; stroke: rgba(255,255,255,0.12); stroke-width: 0.7; stroke-linejoin: round; }
    .map-grid { stroke: rgba(255,255,255,0.05); stroke-width: 0.6; stroke-dasharray: 3 4; fill: none; }
    .map-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-top: 10px; font-size: 11px; color: #a1a1aa; }
    .map-scale { display: flex; align-items: center; gap: 6px; }
    .map-scale-bar { width: 96px; height: 6px; border-radius: 999px; background: linear-gradient(90deg, rgba(56,189,248,0.45), #b6f508); }
    .map-top-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .map-pill { background: #121215; border: 1px solid rgba(255,255,255,0.08); border-radius: 999px; padding: 2px 8px; color: #d4d4d8; font-variant-numeric: tabular-nums; }
    .map-pill strong { color: #b6f508; font-weight: 600; }
    table { width: 100%; border-collapse: collapse; background: #18181b; border-radius: 12px; overflow: hidden; border: 1px solid rgba(255,255,255,0.08); font-size: 13px; }
    th, td { padding: 10px 14px; text-align: left; border-bottom: 1px solid rgba(255,255,255,0.06); font-variant-numeric: tabular-nums; }
    th { color: #a1a1aa; font-weight: 600; background: #121215; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>115master fusion+ 更新源统计</h1>
    <p class="sub">仅统计匿名去重设备哈希与国家/地区聚合（不存储 IP 或任何个人/网盘信息）· 统计日：${stats.today.day}（Asia/Shanghai）</p>
    <div class="cards">
      <div class="card"><div class="label">今日活跃设备</div><div class="val">${stats.today.activeDevices}</div><div class="hint">新增 ${stats.today.newDevices} · meta ${stats.today.metaUnique} · user ${stats.today.userUnique}</div></div>
      <div class="card"><div class="label">近 7 日活跃设备</div><div class="val">${stats.last7Days.activeDevices}</div><div class="hint">新增 ${stats.last7Days.newDevices} · meta ${stats.last7Days.metaUnique} · user ${stats.last7Days.userUnique}</div></div>
      <div class="card"><div class="label">近 30 日活跃设备</div><div class="val">${stats.last30Days.activeDevices}</div><div class="hint">新增 ${stats.last30Days.newDevices} · meta ${stats.last30Days.metaUnique} · user ${stats.last30Days.userUnique}</div></div>
      <div class="card"><div class="label">累计激活设备</div><div class="val sky">${stats.totalDevices}</div><div class="hint">历史去重设备总计</div></div>
    </div>
    <div class="chart-card">
      <div class="chart-head">
        <div class="chart-title-wrap">
          <h2>用户日激活量趋势</h2>
          <div id="chart-summary" class="chart-summary">加载中…</div>
        </div>
        <div class="chart-controls">
          <div class="legend">
            <button type="button" class="legend-btn" data-series="active"><span class="dot active"></span>日活跃设备</button>
            <button type="button" class="legend-btn" data-series="new"><span class="dot new"></span>新增激活</button>
          </div>
          <div class="range-tabs">
            <button type="button" class="range-btn" data-days="7">近 7 日</button>
            <button type="button" class="range-btn" data-days="30">近 30 日</button>
          </div>
        </div>
      </div>
      <div class="chart-stage" id="chart-stage">
        <svg id="daily-chart" viewBox="0 0 820 260" role="img" aria-label="用户日激活量趋势图"></svg>
        <div id="chart-tooltip" class="chart-tooltip"></div>
      </div>
    </div>
    <h2>每日活跃明细</h2>
    <table>
      <thead><tr><th>日期</th><th>去重设备</th><th>新增激活</th><th>检查更新 meta (次数)</th><th>下载/升级 user (次数)</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5">暂无数据</td></tr>'}</tbody>
    </table>
    <h2>近 30 日地区分布（含代理出口节点）</h2>
    <div class="chart-card">
      <div class="chart-head">
        <div class="chart-title-wrap">
          <h2>全球活跃区域分布图</h2>
          <div id="map-summary" class="chart-summary">加载中…</div>
        </div>
        <div class="chart-controls">
          <div class="range-tabs" id="map-mode-tabs">
            <button type="button" class="range-btn active" data-map-mode="heat">热力涟漪</button>
            <button type="button" class="range-btn" data-map-mode="dots">点密度</button>
          </div>
          <div class="range-tabs" id="map-metric-tabs">
            <button type="button" class="range-btn active" data-map-metric="activeDevices">活跃设备</button>
            <button type="button" class="range-btn" data-map-metric="hits">请求次数</button>
          </div>
          <button type="button" class="legend-btn" id="map-reset-btn" title="重置地图缩放与视角">重置视角</button>
        </div>
      </div>
      <div class="map-stage" id="map-stage">
        <div id="world-echarts" class="map-canvas"></div>
        <svg id="world-map" viewBox="0 0 820 400" role="img" aria-label="全球用户活跃区域分布图" style="display:none"></svg>
        <div id="map-tooltip" class="chart-tooltip"></div>
      </div>
      <div class="map-footer">
        <div class="map-scale">
          <span>低活跃</span>
          <span class="map-scale-bar"></span>
          <span>高活跃</span>
        </div>
        <div id="map-top-pills" class="map-top-pills"></div>
      </div>
    </div>
    <table>
      <thead><tr><th>国家 / 地区</th><th>去重设备</th><th>总请求次数</th></tr></thead>
      <tbody>${countryRows || '<tr><td colspan="3">暂无数据</td></tr>'}</tbody>
    </table>
  </div>
  <script>
    (() => {
      const payload = ${chartPayload};
      const svg = document.getElementById('daily-chart');
      const stage = document.getElementById('chart-stage');
      const tooltip = document.getElementById('chart-tooltip');
      const summaryEl = document.getElementById('chart-summary');
      const byDay = new Map((payload.daily || []).map(item => [item.day, item]));
      const showSeries = { active: true, new: true };

      function shiftDay(baseDay, deltaDays) {
        const ms = Date.parse(baseDay + 'T00:00:00Z') + deltaDays * 86400000;
        return new Date(ms).toISOString().slice(0, 10);
      }

      function buildSeries(days) {
        const list = [];
        for (let offset = days - 1; offset >= 0; offset -= 1) {
          const day = shiftDay(payload.today, -offset);
          const found = byDay.get(day);
          list.push({
            day,
            activeDevices: found ? found.activeDevices : 0,
            newDevices: found ? found.newDevices : 0,
            metaUnique: found ? found.metaUnique : 0,
            metaHits: found ? found.metaHits : 0,
            userUnique: found ? found.userUnique : 0,
            userHits: found ? found.userHits : 0,
          });
        }
        return list;
      }

      function getNiceMax(rawMax) {
        if (rawMax <= 5) return 5;
        const step = Math.pow(10, Math.floor(Math.log10(rawMax)));
        const norm = rawMax / step;
        if (norm <= 1.2) return Math.ceil(1.2 * step);
        if (norm <= 2) return 2 * step;
        if (norm <= 3) return 3 * step;
        if (norm <= 5) return 5 * step;
        return 10 * step;
      }

      function svgEl(tag, attrs = {}) {
        const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [k, v] of Object.entries(attrs)) {
          el.setAttribute(k, String(v));
        }
        return el;
      }

      const earliest = payload.daily && payload.daily.length
        ? payload.daily[payload.daily.length - 1].day
        : payload.today;
      const spanDays = Math.round((Date.parse(payload.today + 'T00:00:00Z') - Date.parse(earliest + 'T00:00:00Z')) / 86400000) + 1;
      let currentDays = spanDays > 7 ? 30 : 7;

      function syncButtons() {
        document.querySelectorAll('.range-btn').forEach(btn => {
          btn.classList.toggle('active', Number(btn.dataset.days) === currentDays);
        });
        document.querySelectorAll('.legend-btn').forEach(btn => {
          const key = btn.dataset.series;
          btn.classList.toggle('off', !showSeries[key]);
        });
      }

      function renderChart() {
        syncButtons();
        const data = buildSeries(currentDays);
        const totalActive = data.reduce((sum, d) => sum + d.activeDevices, 0);
        const totalNew = data.reduce((sum, d) => sum + d.newDevices, 0);
        const avgActive = (totalActive / data.length).toFixed(1);
        let peak = data[0];
        for (const item of data) {
          if (item.activeDevices > peak.activeDevices) peak = item;
        }
        summaryEl.textContent = '区间日均活跃 ' + avgActive + ' · 峰值 ' + peak.activeDevices + ' (' + peak.day.slice(5) + ') · 区间新增激活 ' + totalNew;

        const W = 820;
        const H = 260;
        const pad = { top: 18, right: 16, bottom: 32, left: 44 };
        const plotW = W - pad.left - pad.right;
        const plotH = H - pad.top - pad.bottom;

        const maxVal = Math.max(
          1,
          ...data.map(d => Math.max(showSeries.active ? d.activeDevices : 0, showSeries.new ? d.newDevices : 0)),
        );
        const yMax = getNiceMax(maxVal);
        const stepX = plotW / data.length;
        const xCenter = i => pad.left + stepX * (i + 0.5);
        const yPos = v => pad.top + plotH - (v / yMax) * plotH;

        svg.innerHTML = '';

        const defs = svgEl('defs');
        const grad = svgEl('linearGradient', { id: 'activeAreaGrad', x1: '0', y1: '0', x2: '0', y2: '1' });
        grad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#b6f508', 'stop-opacity': '0.28' }));
        grad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#b6f508', 'stop-opacity': '0.02' }));
        defs.appendChild(grad);
        svg.appendChild(defs);

        const ticks = 4;
        for (let t = 0; t <= ticks; t += 1) {
          const val = Math.round((yMax / ticks) * t);
          const y = yPos(val);
          svg.appendChild(svgEl('line', {
            x1: pad.left,
            y1: y,
            x2: W - pad.right,
            y2: y,
            stroke: t === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)',
            'stroke-dasharray': t === 0 ? '' : '3 3',
          }));
          const label = svgEl('text', {
            x: pad.left - 8,
            y: y + 4,
            'text-anchor': 'end',
            fill: '#71717a',
            'font-size': '11',
          });
          label.textContent = String(val);
          svg.appendChild(label);
        }

        const labelEvery = currentDays <= 7 ? 1 : 5;
        data.forEach((d, i) => {
          if (i === 0 || i === data.length - 1 || i % labelEvery === 0) {
            const tx = svgEl('text', {
              x: xCenter(i),
              y: H - 10,
              'text-anchor': 'middle',
              fill: '#71717a',
              'font-size': '11',
            });
            tx.textContent = d.day.slice(5);
            svg.appendChild(tx);
          }
        });

        if (showSeries.new) {
          const barW = Math.max(4, Math.min(22, stepX * 0.48));
          data.forEach((d, i) => {
            if (d.newDevices <= 0) return;
            const barH = Math.max(2, (d.newDevices / yMax) * plotH);
            svg.appendChild(svgEl('rect', {
              x: xCenter(i) - barW / 2,
              y: pad.top + plotH - barH,
              width: barW,
              height: barH,
              rx: 3,
              fill: 'rgba(56, 189, 248, 0.55)',
            }));
          });
        }

        if (showSeries.active) {
          const points = data.map((d, i) => [xCenter(i), yPos(d.activeDevices)]);
          const linePath = points.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' ');
          const areaPath = linePath + ' L' + points[points.length - 1][0].toFixed(2) + ' ' + (pad.top + plotH).toFixed(2) + ' L' + points[0][0].toFixed(2) + ' ' + (pad.top + plotH).toFixed(2) + ' Z';
          svg.appendChild(svgEl('path', { d: areaPath, fill: 'url(#activeAreaGrad)' }));
          svg.appendChild(svgEl('path', {
            d: linePath,
            fill: 'none',
            stroke: '#b6f508',
            'stroke-width': '2.2',
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          }));
          points.forEach((p, i) => {
            svg.appendChild(svgEl('circle', {
              cx: p[0],
              cy: p[1],
              r: currentDays <= 10 ? 3.5 : 2.6,
              fill: data[i].activeDevices > 0 ? '#b6f508' : '#27272a',
              stroke: '#18181b',
              'stroke-width': '1.5',
            }));
          });
        }

        const guide = svgEl('line', {
          x1: 0,
          y1: pad.top,
          x2: 0,
          y2: pad.top + plotH,
          stroke: 'rgba(255,255,255,0.28)',
          'stroke-dasharray': '3 3',
          visibility: 'hidden',
        });
        svg.appendChild(guide);

        const activeDot = svgEl('circle', {
          r: 5,
          fill: '#b6f508',
          stroke: '#09090b',
          'stroke-width': '2',
          visibility: 'hidden',
        });
        svg.appendChild(activeDot);

        const overlay = svgEl('rect', {
          x: pad.left,
          y: pad.top,
          width: plotW,
          height: plotH,
          fill: 'transparent',
          style: 'cursor: crosshair;',
        });
        svg.appendChild(overlay);

        function showAtClientX(clientX) {
          const rect = svg.getBoundingClientRect();
          if (!rect.width) return;
          const svgX = ((clientX - rect.left) / rect.width) * W;
          const rawIdx = Math.floor((svgX - pad.left) / stepX);
          const idx = Math.max(0, Math.min(data.length - 1, rawIdx));
          const item = data[idx];
          const cx = xCenter(idx);

          guide.setAttribute('x1', String(cx));
          guide.setAttribute('x2', String(cx));
          guide.setAttribute('visibility', 'visible');

          if (showSeries.active) {
            activeDot.setAttribute('cx', String(cx));
            activeDot.setAttribute('cy', String(yPos(item.activeDevices)));
            activeDot.setAttribute('visibility', 'visible');
          } else {
            activeDot.setAttribute('visibility', 'hidden');
          }

          tooltip.innerHTML = ''
            + '<div class="tt-date">' + item.day + '</div>'
            + '<div class="tt-row"><span>日活跃设备</span><span class="tt-val green">' + item.activeDevices + '</span></div>'
            + '<div class="tt-row"><span>新增激活</span><span class="tt-val sky">' + item.newDevices + '</span></div>'
            + '<div class="tt-row"><span>检查更新 meta</span><span class="tt-val">' + item.metaUnique + ' (' + item.metaHits + ')</span></div>'
            + '<div class="tt-row"><span>下载/升级 user</span><span class="tt-val">' + item.userUnique + ' (' + item.userHits + ')</span></div>';
          tooltip.style.display = 'block';

          const stageRect = stage.getBoundingClientRect();
          const tipW = tooltip.offsetWidth || 180;
          const px = (cx / W) * stageRect.width;
          const left = px + tipW + 18 > stageRect.width ? Math.max(4, px - tipW - 12) : px + 12;
          tooltip.style.left = left + 'px';
          tooltip.style.top = '10px';
        }

        function hideTip() {
          guide.setAttribute('visibility', 'hidden');
          activeDot.setAttribute('visibility', 'hidden');
          tooltip.style.display = 'none';
        }

        overlay.addEventListener('mousemove', e => showAtClientX(e.clientX));
        overlay.addEventListener('touchstart', e => {
          if (e.touches[0]) showAtClientX(e.touches[0].clientX);
        }, { passive: true });
        overlay.addEventListener('touchmove', e => {
          if (e.touches[0]) showAtClientX(e.touches[0].clientX);
        }, { passive: true });
        overlay.addEventListener('mouseleave', hideTip);
      }

      document.querySelectorAll('.range-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          currentDays = Number(btn.dataset.days);
          renderChart();

      // --- 全球活跃区域分布图 ---
      const mapSvg = document.getElementById('world-map');
      const mapStage = document.getElementById('map-stage');
      const mapTooltip = document.getElementById('map-tooltip');
      const mapSummaryEl = document.getElementById('map-summary');
      const mapTopPillsEl = document.getElementById('map-top-pills');
      const MAP_W = 820;
      const MAP_H = 400;
      let mapMode = 'heat';
      let mapMetric = 'activeDevices';

      function projectLonLat(lon, lat) {
        return [
          ((lon + 180) / 360) * MAP_W,
          ((90 - lat) / 180) * MAP_H,
        ];
      }

      // 简化世界陆地轮廓（经纬度多边形，Equirectangular 投影与标注点严格对齐）
      const LAND_POLYGONS = [
        // 北美
        [[-168,66],[-162,70],[-140,70],[-125,71],[-110,73],[-95,74],[-82,70],[-64,63],[-55,52],[-60,46],[-67,45],[-70,41],[-75,38],[-81,31],[-80,25],[-83,29],[-88,30],[-97,26],[-96,19],[-88,21],[-84,11],[-78,8],[-85,10],[-93,15],[-105,20],[-110,24],[-117,32],[-124,41],[-124,49],[-135,57],[-152,60],[-165,61]],
        // 格陵兰
        [[-52,60],[-42,60],[-34,68],[-18,76],[-22,82],[-48,83],[-65,78],[-56,69]],
        // 南美
        [[-78,9],[-72,12],[-62,10],[-50,1],[-35,-6],[-38,-14],[-41,-22],[-48,-28],[-54,-34],[-62,-40],[-67,-50],[-69,-55],[-74,-52],[-73,-41],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-79,2]],
        // 欧洲（含伊比利亚、亚平宁、巴尔干、斯堪的纳维亚）
        [[-9,37],[-9,43],[-2,43],[-4,48],[2,51],[8,54],[8,57],[10,58],[5,61],[12,66],[20,70],[29,71],[32,69],[28,60],[22,60],[18,55],[21,55],[28,59],[30,50],[28,45],[29,41],[24,38],[22,37],[19,40],[14,45],[16,40],[15,38],[12,41],[8,44],[3,43],[-5,36]],
        // 不列颠与爱尔兰
        [[-6,50],[-5,55],[-3,58],[0,53],[1,51],[-3,51]],
        [[-10,52],[-8,55],[-6,54],[-7,52]],
        // 非洲
        [[-17,15],[-13,28],[-6,36],[10,37],[12,33],[25,32],[33,31],[39,21],[43,12],[51,12],[49,4],[41,-2],[40,-11],[35,-24],[28,-33],[18,-35],[14,-22],[12,-6],[9,4],[2,6],[-8,5],[-15,11]],
        // 马达加斯加
        [[44,-25],[47,-25],[50,-15],[49,-12],[44,-17]],
        // 亚洲大陆（含西亚、南亚、东南亚、东亚、西伯利亚）
        [[29,41],[36,37],[35,31],[43,13],[53,16],[59,22],[56,26],[50,29],[57,26],[67,24],[73,19],[77,8],[80,13],[88,22],[92,21],[98,15],[100,13],[104,2],[105,9],[109,13],[108,21],[114,22],[120,25],[122,31],[119,35],[122,37],[118,39],[124,40],[126,35],[129,35],[129,40],[135,44],[141,53],[139,59],[151,60],[162,60],[165,64],[178,66],[168,70],[140,73],[105,77],[82,73],[68,70],[58,69],[42,67],[33,69],[40,56],[45,45],[39,46],[32,46]],
        // 日本列岛
        [[130,31],[131,34],[136,35],[141,38],[141,41],[145,43],[142,45],[140,42],[137,37],[132,34],[130,33]],
        // 台湾与菲律宾
        [[120.2,22],[121.9,25.1],[121.5,22.8]],
        [[120,18],[122,18],[126,8],[123,6],[120,13]],
        // 印尼/苏门答腊/爪哇/加里曼丹/新几内亚
        [[95,5],[104,-2],[106,-6],[102,-4]],
        [[105,-6],[114,-8],[114,-7],[106,-6]],
        [[109,2],[118,6],[117,-3],[111,-3]],
        [[131,-2],[141,-3],[150,-10],[143,-9],[135,-5]],
        // 澳大利亚与新西兰
        [[114,-22],[122,-17],[131,-12],[137,-12],[142,-11],[146,-18],[153,-28],[150,-37],[141,-38],[135,-34],[129,-32],[121,-34],[115,-34],[113,-26]],
        [[172,-34],[178,-38],[175,-41],[167,-46],[171,-43],[174,-39]],
      ];

      // 国家/地区代码 -> [经度, 纬度, ECharts world.json 区域名]
      const COUNTRY_COORDS = {
        CN: [104.2, 35.9, 'China'], HK: [114.2, 22.3, ''], MO: [113.5, 22.2, ''], TW: [121.0, 23.7, ''],
        JP: [138.3, 36.2, 'Japan'], KR: [127.8, 35.9, 'Korea'], KP: [127.5, 40.3, 'Dem. Rep. Korea'], SG: [103.8, 1.35, 'Singapore'],
        MY: [101.9, 4.2, 'Malaysia'], TH: [100.9, 15.9, 'Thailand'], VN: [108.3, 14.1, 'Vietnam'], PH: [121.8, 12.9, 'Philippines'],
        ID: [113.9, -0.8, 'Indonesia'], IN: [78.9, 20.6, 'India'], PK: [69.3, 30.4, 'Pakistan'], BD: [90.4, 23.7, 'Bangladesh'],
        LK: [80.7, 7.9, 'Sri Lanka'], NP: [84.1, 28.4, 'Nepal'], MM: [95.9, 21.9, 'Myanmar'], KH: [104.9, 12.6, 'Cambodia'],
        LA: [102.5, 19.9, 'Lao PDR'], MN: [103.8, 46.9, 'Mongolia'], KZ: [66.9, 48.0, 'Kazakhstan'], UZ: [64.6, 41.4, 'Uzbekistan'],
        AE: [53.8, 23.4, 'United Arab Emirates'], SA: [45.1, 23.9, 'Saudi Arabia'], IL: [34.9, 31.0, 'Israel'], TR: [35.2, 38.9, 'Turkey'],
        IR: [53.7, 32.4, 'Iran'], IQ: [43.7, 33.2, 'Iraq'], QA: [51.2, 25.3, 'Qatar'], KW: [47.5, 29.3, 'Kuwait'],
        US: [-97.0, 38.0, 'United States'], CA: [-106.3, 56.1, 'Canada'], MX: [-102.6, 23.6, 'Mexico'], BR: [-51.9, -14.2, 'Brazil'],
        AR: [-63.6, -38.4, 'Argentina'], CL: [-71.5, -35.7, 'Chile'], CO: [-74.3, 4.6, 'Colombia'], PE: [-75.0, -9.2, 'Peru'],
        VE: [-66.6, 6.4, 'Venezuela'], EC: [-78.2, -1.8, 'Ecuador'], UY: [-55.8, -32.5, 'Uruguay'], PA: [-80.8, 8.5, 'Panama'],
        GB: [-2.0, 54.0, 'United Kingdom'], IE: [-8.2, 53.4, 'Ireland'], FR: [2.2, 46.2, 'France'], DE: [10.4, 51.2, 'Germany'],
        NL: [5.3, 52.1, 'Netherlands'], BE: [4.5, 50.5, 'Belgium'], LU: [6.1, 49.8, 'Luxembourg'], CH: [8.2, 46.8, 'Switzerland'],
        AT: [14.6, 47.5, 'Austria'], IT: [12.6, 41.9, 'Italy'], ES: [-3.7, 40.5, 'Spain'], PT: [-8.2, 39.4, 'Portugal'],
        SE: [18.6, 60.1, 'Sweden'], NO: [8.5, 60.5, 'Norway'], FI: [25.7, 61.9, 'Finland'], DK: [9.5, 56.3, 'Denmark'],
        IS: [-19.0, 64.9, 'Iceland'], PL: [19.1, 51.9, 'Poland'], CZ: [15.5, 49.8, 'Czech Rep.'], SK: [19.7, 48.7, 'Slovakia'],
        HU: [19.5, 47.2, 'Hungary'], RO: [24.9, 45.9, 'Romania'], BG: [25.5, 42.7, 'Bulgaria'], GR: [21.8, 39.1, 'Greece'],
        UA: [31.2, 48.4, 'Ukraine'], BY: [27.9, 53.7, 'Belarus'], RU: [95.0, 61.5, 'Russia'], EE: [25.0, 58.6, 'Estonia'],
        LV: [24.6, 56.9, 'Latvia'], LT: [23.9, 55.2, 'Lithuania'], RS: [21.0, 44.0, 'Serbia'], HR: [15.2, 45.1, 'Croatia'],
        AU: [133.8, -25.3, 'Australia'], NZ: [174.9, -40.9, 'New Zealand'], ZA: [22.9, -30.6, 'South Africa'], EG: [30.8, 26.8, 'Egypt'],
        NG: [8.7, 9.1, 'Nigeria'], KE: [37.9, -0.02, 'Kenya'], MA: [-7.1, 31.8, 'Morocco'], DZ: [1.7, 28.0, 'Algeria'],
      };

      // 确定性伪随机偏移（为点密度模式生成稳定分布点）
      function seededOffset(seed, index) {
        let h = 2166136261 ^ index;
        for (let i = 0; i < seed.length; i += 1) {
          h ^= seed.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        const a = ((h >>> 0) % 1000) / 1000;
        const b = (((h >>> 10) ^ h) >>> 0) % 1000 / 1000;
        const angle = a * Math.PI * 2;
        const dist = Math.sqrt(b);
        return [Math.cos(angle) * dist, Math.sin(angle) * dist];
      }

      function syncMapButtons() {
        document.querySelectorAll('[data-map-mode]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMode === mapMode);
        });
        document.querySelectorAll('[data-map-metric]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMetric === mapMetric);
        });
      }

      function hideMapTip() {
        mapTooltip.style.display = 'none';
      }

      function showMapTip(item, totalMetric, cx, cy) {
        const val = item[mapMetric];
        const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
        mapTooltip.innerHTML =
          '<div class="tt-date">' + item.label + '</div>' +
          '<div class="tt-row"><span>去重设备</span><span class="tt-val green">' + item.activeDevices + '</span></div>' +
          '<div class="tt-row"><span>总请求次数</span><span class="tt-val sky">' + item.hits + '</span></div>' +
          '<div class="tt-row"><span>占比</span><span class="tt-val">' + share + '%</span></div>';
        mapTooltip.style.display = 'block';
        const rect = mapStage.getBoundingClientRect();
        const tipW = mapTooltip.offsetWidth || 170;
        const px = (cx / MAP_W) * rect.width;
        const py = (cy / MAP_H) * rect.height;
        const left = px + tipW + 18 > rect.width ? Math.max(6, px - tipW - 12) : px + 12;
        const top = Math.max(6, Math.min(rect.height - 96, py - 24));
        mapTooltip.style.left = left + 'px';
        mapTooltip.style.top = top + 'px';
      }

      function renderWorldMap() {
        syncMapButtons();
        while (mapSvg.firstChild) mapSvg.removeChild(mapSvg.firstChild);

        const defs = svgEl('defs');
        const heatGrad = svgEl('radialGradient', { id: 'heat-glow' });
        heatGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#b6f508', 'stop-opacity': '0.68' }));
        heatGrad.appendChild(svgEl('stop', { offset: '45%', 'stop-color': '#38bdf8', 'stop-opacity': '0.26' }));
        heatGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#38bdf8', 'stop-opacity': '0' }));
        defs.appendChild(heatGrad);
        mapSvg.appendChild(defs);

        // 经纬网格（赤道、南北纬30/60、本初子午线）
        for (const lat of [-60, -30, 0, 30, 60]) {
          const [, y] = projectLonLat(0, lat);
          mapSvg.appendChild(svgEl('line', {
            x1: 0, y1: y.toFixed(1), x2: MAP_W, y2: y.toFixed(1),
            class: 'map-grid',
            ...(lat === 0 ? { 'stroke-opacity': '0.12' } : {}),
          }));
        }
        for (const lon of [-120, -60, 0, 60, 120]) {
          const [x] = projectLonLat(lon, 0);
          mapSvg.appendChild(svgEl('line', {
            x1: x.toFixed(1), y1: 0, x2: x.toFixed(1), y2: MAP_H,
            class: 'map-grid',
          }));
        }

        // 世界大陆底图
        for (const poly of LAND_POLYGONS) {
          const d = poly.map(([lon, lat], idx) => {
            const [x, y] = projectLonLat(lon, lat);
            return (idx === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
          }).join(' ') + ' Z';
          mapSvg.appendChild(svgEl('path', { d, class: 'map-land' }));
        }

        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions
          .filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code])
          .map(r => {
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const [cx, cy] = projectLonLat(lon, lat);
            return { ...r, cx, cy };
          });

        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';

        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '');

        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');

        // 按数值从小到大绘制，确保高活跃点在最上层
        const sortedForDraw = [...mapped].sort((a, b) => a[mapMetric] - b[mapMetric]);

        for (const item of sortedForDraw) {
          const val = item[mapMetric] || 0;
          if (val <= 0) continue;
          const ratio = Math.sqrt(val / maxVal);
          const group = svgEl('g', { style: 'cursor:pointer' });

          if (mapMode === 'heat') {
            const glowR = 14 + ratio * 38;
            const coreR = 3.2 + ratio * 11.5;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: glowR.toFixed(1),
              fill: 'url(#heat-glow)',
            }));
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: coreR.toFixed(1),
              fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
              'fill-opacity': (0.55 + ratio * 0.4).toFixed(2),
              stroke: '#09090b',
              'stroke-width': '1',
            }));
          } else {
            // 点密度模式：按活跃度在区域周边生成成比例散点（最多 42 个点）
            const dotCount = Math.max(1, Math.min(42, Math.round(1 + ratio * 41)));
            const spread = 6 + ratio * 16;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: (spread + 4).toFixed(1),
              fill: 'transparent',
            }));
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(item.code, i);
              const px = item.cx + ox * spread;
              const py = item.cy + oy * spread * 0.72;
              group.appendChild(svgEl('circle', {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: i === 0 ? '2.4' : '1.7',
                fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
                'fill-opacity': i === 0 ? '0.95' : '0.78',
              }));
            }
          }

          if (ratio >= 0.35 || sortedForDraw.length <= 8) {
            const label = svgEl('text', {
              x: item.cx.toFixed(1),
              y: (item.cy - (mapMode === 'heat' ? (6 + ratio * 11.5) : 9)).toFixed(1),
              'text-anchor': 'middle',
              fill: '#e4e4e7',
              'font-size': '10',
              'font-weight': '600',
              'paint-order': 'stroke',
              stroke: '#09090b',
              'stroke-width': '2.5',
            });
            label.textContent = item.code;
            group.appendChild(label);
          }

          group.addEventListener('mouseenter', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('mousemove', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('touchstart', () => showMapTip(item, totalMetric, item.cx, item.cy), { passive: true });
          group.addEventListener('mouseleave', hideMapTip);
          mapSvg.appendChild(group);
        }

        mapSvg.addEventListener('mouseleave', hideMapTip);
      }

      let echartsMapInstance = null;
      let echartsReady = false;
      const echartsContainer = document.getElementById('world-echarts');
      const mapResetBtn = document.getElementById('map-reset-btn');

      function updateMapHeaderStats() {
        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions.filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code]);
        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';
        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '') +
          (echartsReady ? ' · 支持滚轮缩放与拖拽' : '');
        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');
        return { allRegions, mapped, totalMetric };
      }

      function renderEChartsMap() {
        if (!echartsMapInstance || !echartsReady) return;
        syncMapButtons();
        const { mapped, totalMetric } = updateMapHeaderStats();
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));

        const polygonData = mapped
          .filter(r => COUNTRY_COORDS[r.code]?.[2])
          .map(r => ({
            name: COUNTRY_COORDS[r.code][2],
            value: r[mapMetric] || 0,
            meta: r,
          }));

        const scatterPoints = [];
        if (mapMode === 'heat') {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            scatterPoints.push({
              name: r.label,
              value: [lon, lat, val],
              meta: r,
            });
          }
        } else {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const ratio = Math.sqrt(val / maxVal);
            const dotCount = Math.max(1, Math.min(45, Math.round(1 + ratio * 44)));
            const spread = 2.2 + ratio * 6.5;
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(r.code, i);
              scatterPoints.push({
                name: r.label,
                value: [lon + ox * spread, lat + oy * spread * 0.65, val],
                meta: r,
                symbolSize: i === 0 ? 7 : 4.5,
              });
            }
          }
        }

        const formatTooltip = params => {
          const meta = params?.data?.meta;
          if (!meta) return '';
          const val = meta[mapMetric] || 0;
          const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
          return (
            '<div style="font-weight:600;margin-bottom:4px;color:#fff">' + meta.label + '</div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>去重设备</span><strong style="color:#b6f508">' + meta.activeDevices + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>总请求次数</span><strong style="color:#38bdf8">' + meta.hits + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>占比</span><strong>' + share + '%</strong></div>'
          );
        };

        const option = {
          backgroundColor: 'transparent',
          tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(18, 18, 21, 0.96)',
            borderColor: 'rgba(255,255,255,0.14)',
            borderWidth: 1,
            padding: [9, 12],
            textStyle: { color: '#e4e4e7', fontSize: 12 },
            formatter: formatTooltip,
          },
          visualMap: {
            show: true,
            min: 0,
            max: maxVal,
            left: 12,
            bottom: 12,
            itemWidth: 10,
            itemHeight: 84,
            text: ['高', '低'],
            textStyle: { color: '#a1a1aa', fontSize: 11 },
            inRange: {
              color: ['#1f2937', '#0284c7', '#38bdf8', '#b6f508'],
            },
            seriesIndex: mapMode === 'heat' ? [0] : [1],
            calculable: false,
          },
          geo: {
            map: 'world',
            roam: true,
            zoom: 1.18,
            center: [15, 18],
            scaleLimit: { min: 1, max: 8 },
            itemStyle: {
              areaColor: '#202026',
              borderColor: 'rgba(255,255,255,0.14)',
              borderWidth: 0.7,
            },
            emphasis: {
              label: { show: false },
              itemStyle: {
                areaColor: '#2e3340',
                borderColor: 'rgba(182, 245, 8, 0.65)',
              },
            },
          },
          series: [
            {
              name: '区域热力',
              type: 'map',
              geoIndex: 0,
              data: mapMode === 'heat' ? polygonData : [],
              tooltip: { show: mapMode === 'heat' },
            },
            mapMode === 'heat'
              ? {
                  name: '活跃节点',
                  type: 'effectScatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  rippleEffect: { brushType: 'stroke', scale: 3.4, period: 4 },
                  symbolSize: val => 6 + Math.sqrt((val[2] || 0) / maxVal) * 16,
                  itemStyle: {
                    color: '#b6f508',
                    shadowBlur: 10,
                    shadowColor: 'rgba(182, 245, 8, 0.55)',
                  },
                  label: {
                    show: true,
                    position: 'top',
                    distance: 4,
                    formatter: p => (p.value[2] / maxVal >= 0.18 || mapped.length <= 8 ? p.data.meta.code : ''),
                    color: '#f4f4f5',
                    fontSize: 10,
                    fontWeight: 600,
                    textBorderColor: '#09090b',
                    textBorderWidth: 2,
                  },
                  data: scatterPoints,
                }
              : {
                  name: '点密度',
                  type: 'scatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  itemStyle: {
                    color: p => (p.value[2] / maxVal > 0.35 ? '#b6f508' : '#38bdf8'),
                    opacity: 0.82,
                  },
                  data: scatterPoints,
                },
          ],
        };

        echartsMapInstance.setOption(option, true);
      }

      function renderActiveMap() {
        if (echartsReady) {
          renderEChartsMap();
        } else {
          mapSvg.style.display = 'block';
          echartsContainer.style.display = 'none';
          renderWorldMap();
        }
      }

      async function initEChartsWorldMap() {
        try {
          if (!window.echarts) {
            throw new Error('ECharts not loaded');
          }
          const res = await fetch('https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json');
          if (!res.ok) throw new Error('GeoJSON fetch failed');
          const geoJson = await res.json();
          window.echarts.registerMap('world', geoJson);
          echartsMapInstance = window.echarts.init(echartsContainer);
          echartsReady = true;
          mapSvg.style.display = 'none';
          echartsContainer.style.display = 'block';
          renderEChartsMap();
          window.addEventListener('resize', () => echartsMapInstance?.resize());
        } catch {
          echartsReady = false;
          renderActiveMap();
        }
      }

      document.querySelectorAll('[data-map-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMode = btn.dataset.mapMode;
          renderActiveMap();
        });
      });

      document.querySelectorAll('[data-map-metric]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMetric = btn.dataset.mapMetric;
          renderActiveMap();
        });
      });

      if (mapResetBtn) {
        mapResetBtn.addEventListener('click', () => {
          if (echartsReady && echartsMapInstance) {
            echartsMapInstance.setOption({ geo: { zoom: 1.18, center: [15, 18] } });
          }
        });
      }

      updateMapHeaderStats();
      if (document.readyState === 'complete') {
        initEChartsWorldMap();
      } else {
        window.addEventListener('load', initEChartsWorldMap, { once: true });
      }
        });
      });

      document.querySelectorAll('.legend-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const key = btn.dataset.series;
          showSeries[key] = !showSeries[key];
          renderChart();

      // --- 全球活跃区域分布图 ---
      const mapSvg = document.getElementById('world-map');
      const mapStage = document.getElementById('map-stage');
      const mapTooltip = document.getElementById('map-tooltip');
      const mapSummaryEl = document.getElementById('map-summary');
      const mapTopPillsEl = document.getElementById('map-top-pills');
      const MAP_W = 820;
      const MAP_H = 400;
      let mapMode = 'heat';
      let mapMetric = 'activeDevices';

      function projectLonLat(lon, lat) {
        return [
          ((lon + 180) / 360) * MAP_W,
          ((90 - lat) / 180) * MAP_H,
        ];
      }

      // 简化世界陆地轮廓（经纬度多边形，Equirectangular 投影与标注点严格对齐）
      const LAND_POLYGONS = [
        // 北美
        [[-168,66],[-162,70],[-140,70],[-125,71],[-110,73],[-95,74],[-82,70],[-64,63],[-55,52],[-60,46],[-67,45],[-70,41],[-75,38],[-81,31],[-80,25],[-83,29],[-88,30],[-97,26],[-96,19],[-88,21],[-84,11],[-78,8],[-85,10],[-93,15],[-105,20],[-110,24],[-117,32],[-124,41],[-124,49],[-135,57],[-152,60],[-165,61]],
        // 格陵兰
        [[-52,60],[-42,60],[-34,68],[-18,76],[-22,82],[-48,83],[-65,78],[-56,69]],
        // 南美
        [[-78,9],[-72,12],[-62,10],[-50,1],[-35,-6],[-38,-14],[-41,-22],[-48,-28],[-54,-34],[-62,-40],[-67,-50],[-69,-55],[-74,-52],[-73,-41],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-79,2]],
        // 欧洲（含伊比利亚、亚平宁、巴尔干、斯堪的纳维亚）
        [[-9,37],[-9,43],[-2,43],[-4,48],[2,51],[8,54],[8,57],[10,58],[5,61],[12,66],[20,70],[29,71],[32,69],[28,60],[22,60],[18,55],[21,55],[28,59],[30,50],[28,45],[29,41],[24,38],[22,37],[19,40],[14,45],[16,40],[15,38],[12,41],[8,44],[3,43],[-5,36]],
        // 不列颠与爱尔兰
        [[-6,50],[-5,55],[-3,58],[0,53],[1,51],[-3,51]],
        [[-10,52],[-8,55],[-6,54],[-7,52]],
        // 非洲
        [[-17,15],[-13,28],[-6,36],[10,37],[12,33],[25,32],[33,31],[39,21],[43,12],[51,12],[49,4],[41,-2],[40,-11],[35,-24],[28,-33],[18,-35],[14,-22],[12,-6],[9,4],[2,6],[-8,5],[-15,11]],
        // 马达加斯加
        [[44,-25],[47,-25],[50,-15],[49,-12],[44,-17]],
        // 亚洲大陆（含西亚、南亚、东南亚、东亚、西伯利亚）
        [[29,41],[36,37],[35,31],[43,13],[53,16],[59,22],[56,26],[50,29],[57,26],[67,24],[73,19],[77,8],[80,13],[88,22],[92,21],[98,15],[100,13],[104,2],[105,9],[109,13],[108,21],[114,22],[120,25],[122,31],[119,35],[122,37],[118,39],[124,40],[126,35],[129,35],[129,40],[135,44],[141,53],[139,59],[151,60],[162,60],[165,64],[178,66],[168,70],[140,73],[105,77],[82,73],[68,70],[58,69],[42,67],[33,69],[40,56],[45,45],[39,46],[32,46]],
        // 日本列岛
        [[130,31],[131,34],[136,35],[141,38],[141,41],[145,43],[142,45],[140,42],[137,37],[132,34],[130,33]],
        // 台湾与菲律宾
        [[120.2,22],[121.9,25.1],[121.5,22.8]],
        [[120,18],[122,18],[126,8],[123,6],[120,13]],
        // 印尼/苏门答腊/爪哇/加里曼丹/新几内亚
        [[95,5],[104,-2],[106,-6],[102,-4]],
        [[105,-6],[114,-8],[114,-7],[106,-6]],
        [[109,2],[118,6],[117,-3],[111,-3]],
        [[131,-2],[141,-3],[150,-10],[143,-9],[135,-5]],
        // 澳大利亚与新西兰
        [[114,-22],[122,-17],[131,-12],[137,-12],[142,-11],[146,-18],[153,-28],[150,-37],[141,-38],[135,-34],[129,-32],[121,-34],[115,-34],[113,-26]],
        [[172,-34],[178,-38],[175,-41],[167,-46],[171,-43],[174,-39]],
      ];

      // 国家/地区代码 -> [经度, 纬度, ECharts world.json 区域名]
      const COUNTRY_COORDS = {
        CN: [104.2, 35.9, 'China'], HK: [114.2, 22.3, ''], MO: [113.5, 22.2, ''], TW: [121.0, 23.7, ''],
        JP: [138.3, 36.2, 'Japan'], KR: [127.8, 35.9, 'Korea'], KP: [127.5, 40.3, 'Dem. Rep. Korea'], SG: [103.8, 1.35, 'Singapore'],
        MY: [101.9, 4.2, 'Malaysia'], TH: [100.9, 15.9, 'Thailand'], VN: [108.3, 14.1, 'Vietnam'], PH: [121.8, 12.9, 'Philippines'],
        ID: [113.9, -0.8, 'Indonesia'], IN: [78.9, 20.6, 'India'], PK: [69.3, 30.4, 'Pakistan'], BD: [90.4, 23.7, 'Bangladesh'],
        LK: [80.7, 7.9, 'Sri Lanka'], NP: [84.1, 28.4, 'Nepal'], MM: [95.9, 21.9, 'Myanmar'], KH: [104.9, 12.6, 'Cambodia'],
        LA: [102.5, 19.9, 'Lao PDR'], MN: [103.8, 46.9, 'Mongolia'], KZ: [66.9, 48.0, 'Kazakhstan'], UZ: [64.6, 41.4, 'Uzbekistan'],
        AE: [53.8, 23.4, 'United Arab Emirates'], SA: [45.1, 23.9, 'Saudi Arabia'], IL: [34.9, 31.0, 'Israel'], TR: [35.2, 38.9, 'Turkey'],
        IR: [53.7, 32.4, 'Iran'], IQ: [43.7, 33.2, 'Iraq'], QA: [51.2, 25.3, 'Qatar'], KW: [47.5, 29.3, 'Kuwait'],
        US: [-97.0, 38.0, 'United States'], CA: [-106.3, 56.1, 'Canada'], MX: [-102.6, 23.6, 'Mexico'], BR: [-51.9, -14.2, 'Brazil'],
        AR: [-63.6, -38.4, 'Argentina'], CL: [-71.5, -35.7, 'Chile'], CO: [-74.3, 4.6, 'Colombia'], PE: [-75.0, -9.2, 'Peru'],
        VE: [-66.6, 6.4, 'Venezuela'], EC: [-78.2, -1.8, 'Ecuador'], UY: [-55.8, -32.5, 'Uruguay'], PA: [-80.8, 8.5, 'Panama'],
        GB: [-2.0, 54.0, 'United Kingdom'], IE: [-8.2, 53.4, 'Ireland'], FR: [2.2, 46.2, 'France'], DE: [10.4, 51.2, 'Germany'],
        NL: [5.3, 52.1, 'Netherlands'], BE: [4.5, 50.5, 'Belgium'], LU: [6.1, 49.8, 'Luxembourg'], CH: [8.2, 46.8, 'Switzerland'],
        AT: [14.6, 47.5, 'Austria'], IT: [12.6, 41.9, 'Italy'], ES: [-3.7, 40.5, 'Spain'], PT: [-8.2, 39.4, 'Portugal'],
        SE: [18.6, 60.1, 'Sweden'], NO: [8.5, 60.5, 'Norway'], FI: [25.7, 61.9, 'Finland'], DK: [9.5, 56.3, 'Denmark'],
        IS: [-19.0, 64.9, 'Iceland'], PL: [19.1, 51.9, 'Poland'], CZ: [15.5, 49.8, 'Czech Rep.'], SK: [19.7, 48.7, 'Slovakia'],
        HU: [19.5, 47.2, 'Hungary'], RO: [24.9, 45.9, 'Romania'], BG: [25.5, 42.7, 'Bulgaria'], GR: [21.8, 39.1, 'Greece'],
        UA: [31.2, 48.4, 'Ukraine'], BY: [27.9, 53.7, 'Belarus'], RU: [95.0, 61.5, 'Russia'], EE: [25.0, 58.6, 'Estonia'],
        LV: [24.6, 56.9, 'Latvia'], LT: [23.9, 55.2, 'Lithuania'], RS: [21.0, 44.0, 'Serbia'], HR: [15.2, 45.1, 'Croatia'],
        AU: [133.8, -25.3, 'Australia'], NZ: [174.9, -40.9, 'New Zealand'], ZA: [22.9, -30.6, 'South Africa'], EG: [30.8, 26.8, 'Egypt'],
        NG: [8.7, 9.1, 'Nigeria'], KE: [37.9, -0.02, 'Kenya'], MA: [-7.1, 31.8, 'Morocco'], DZ: [1.7, 28.0, 'Algeria'],
      };

      // 确定性伪随机偏移（为点密度模式生成稳定分布点）
      function seededOffset(seed, index) {
        let h = 2166136261 ^ index;
        for (let i = 0; i < seed.length; i += 1) {
          h ^= seed.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        const a = ((h >>> 0) % 1000) / 1000;
        const b = (((h >>> 10) ^ h) >>> 0) % 1000 / 1000;
        const angle = a * Math.PI * 2;
        const dist = Math.sqrt(b);
        return [Math.cos(angle) * dist, Math.sin(angle) * dist];
      }

      function syncMapButtons() {
        document.querySelectorAll('[data-map-mode]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMode === mapMode);
        });
        document.querySelectorAll('[data-map-metric]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMetric === mapMetric);
        });
      }

      function hideMapTip() {
        mapTooltip.style.display = 'none';
      }

      function showMapTip(item, totalMetric, cx, cy) {
        const val = item[mapMetric];
        const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
        mapTooltip.innerHTML =
          '<div class="tt-date">' + item.label + '</div>' +
          '<div class="tt-row"><span>去重设备</span><span class="tt-val green">' + item.activeDevices + '</span></div>' +
          '<div class="tt-row"><span>总请求次数</span><span class="tt-val sky">' + item.hits + '</span></div>' +
          '<div class="tt-row"><span>占比</span><span class="tt-val">' + share + '%</span></div>';
        mapTooltip.style.display = 'block';
        const rect = mapStage.getBoundingClientRect();
        const tipW = mapTooltip.offsetWidth || 170;
        const px = (cx / MAP_W) * rect.width;
        const py = (cy / MAP_H) * rect.height;
        const left = px + tipW + 18 > rect.width ? Math.max(6, px - tipW - 12) : px + 12;
        const top = Math.max(6, Math.min(rect.height - 96, py - 24));
        mapTooltip.style.left = left + 'px';
        mapTooltip.style.top = top + 'px';
      }

      function renderWorldMap() {
        syncMapButtons();
        while (mapSvg.firstChild) mapSvg.removeChild(mapSvg.firstChild);

        const defs = svgEl('defs');
        const heatGrad = svgEl('radialGradient', { id: 'heat-glow' });
        heatGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#b6f508', 'stop-opacity': '0.68' }));
        heatGrad.appendChild(svgEl('stop', { offset: '45%', 'stop-color': '#38bdf8', 'stop-opacity': '0.26' }));
        heatGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#38bdf8', 'stop-opacity': '0' }));
        defs.appendChild(heatGrad);
        mapSvg.appendChild(defs);

        // 经纬网格（赤道、南北纬30/60、本初子午线）
        for (const lat of [-60, -30, 0, 30, 60]) {
          const [, y] = projectLonLat(0, lat);
          mapSvg.appendChild(svgEl('line', {
            x1: 0, y1: y.toFixed(1), x2: MAP_W, y2: y.toFixed(1),
            class: 'map-grid',
            ...(lat === 0 ? { 'stroke-opacity': '0.12' } : {}),
          }));
        }
        for (const lon of [-120, -60, 0, 60, 120]) {
          const [x] = projectLonLat(lon, 0);
          mapSvg.appendChild(svgEl('line', {
            x1: x.toFixed(1), y1: 0, x2: x.toFixed(1), y2: MAP_H,
            class: 'map-grid',
          }));
        }

        // 世界大陆底图
        for (const poly of LAND_POLYGONS) {
          const d = poly.map(([lon, lat], idx) => {
            const [x, y] = projectLonLat(lon, lat);
            return (idx === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
          }).join(' ') + ' Z';
          mapSvg.appendChild(svgEl('path', { d, class: 'map-land' }));
        }

        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions
          .filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code])
          .map(r => {
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const [cx, cy] = projectLonLat(lon, lat);
            return { ...r, cx, cy };
          });

        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';

        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '');

        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');

        // 按数值从小到大绘制，确保高活跃点在最上层
        const sortedForDraw = [...mapped].sort((a, b) => a[mapMetric] - b[mapMetric]);

        for (const item of sortedForDraw) {
          const val = item[mapMetric] || 0;
          if (val <= 0) continue;
          const ratio = Math.sqrt(val / maxVal);
          const group = svgEl('g', { style: 'cursor:pointer' });

          if (mapMode === 'heat') {
            const glowR = 14 + ratio * 38;
            const coreR = 3.2 + ratio * 11.5;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: glowR.toFixed(1),
              fill: 'url(#heat-glow)',
            }));
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: coreR.toFixed(1),
              fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
              'fill-opacity': (0.55 + ratio * 0.4).toFixed(2),
              stroke: '#09090b',
              'stroke-width': '1',
            }));
          } else {
            // 点密度模式：按活跃度在区域周边生成成比例散点（最多 42 个点）
            const dotCount = Math.max(1, Math.min(42, Math.round(1 + ratio * 41)));
            const spread = 6 + ratio * 16;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: (spread + 4).toFixed(1),
              fill: 'transparent',
            }));
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(item.code, i);
              const px = item.cx + ox * spread;
              const py = item.cy + oy * spread * 0.72;
              group.appendChild(svgEl('circle', {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: i === 0 ? '2.4' : '1.7',
                fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
                'fill-opacity': i === 0 ? '0.95' : '0.78',
              }));
            }
          }

          if (ratio >= 0.35 || sortedForDraw.length <= 8) {
            const label = svgEl('text', {
              x: item.cx.toFixed(1),
              y: (item.cy - (mapMode === 'heat' ? (6 + ratio * 11.5) : 9)).toFixed(1),
              'text-anchor': 'middle',
              fill: '#e4e4e7',
              'font-size': '10',
              'font-weight': '600',
              'paint-order': 'stroke',
              stroke: '#09090b',
              'stroke-width': '2.5',
            });
            label.textContent = item.code;
            group.appendChild(label);
          }

          group.addEventListener('mouseenter', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('mousemove', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('touchstart', () => showMapTip(item, totalMetric, item.cx, item.cy), { passive: true });
          group.addEventListener('mouseleave', hideMapTip);
          mapSvg.appendChild(group);
        }

        mapSvg.addEventListener('mouseleave', hideMapTip);
      }

      let echartsMapInstance = null;
      let echartsReady = false;
      const echartsContainer = document.getElementById('world-echarts');
      const mapResetBtn = document.getElementById('map-reset-btn');

      function updateMapHeaderStats() {
        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions.filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code]);
        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';
        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '') +
          (echartsReady ? ' · 支持滚轮缩放与拖拽' : '');
        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');
        return { allRegions, mapped, totalMetric };
      }

      function renderEChartsMap() {
        if (!echartsMapInstance || !echartsReady) return;
        syncMapButtons();
        const { mapped, totalMetric } = updateMapHeaderStats();
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));

        const polygonData = mapped
          .filter(r => COUNTRY_COORDS[r.code]?.[2])
          .map(r => ({
            name: COUNTRY_COORDS[r.code][2],
            value: r[mapMetric] || 0,
            meta: r,
          }));

        const scatterPoints = [];
        if (mapMode === 'heat') {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            scatterPoints.push({
              name: r.label,
              value: [lon, lat, val],
              meta: r,
            });
          }
        } else {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const ratio = Math.sqrt(val / maxVal);
            const dotCount = Math.max(1, Math.min(45, Math.round(1 + ratio * 44)));
            const spread = 2.2 + ratio * 6.5;
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(r.code, i);
              scatterPoints.push({
                name: r.label,
                value: [lon + ox * spread, lat + oy * spread * 0.65, val],
                meta: r,
                symbolSize: i === 0 ? 7 : 4.5,
              });
            }
          }
        }

        const formatTooltip = params => {
          const meta = params?.data?.meta;
          if (!meta) return '';
          const val = meta[mapMetric] || 0;
          const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
          return (
            '<div style="font-weight:600;margin-bottom:4px;color:#fff">' + meta.label + '</div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>去重设备</span><strong style="color:#b6f508">' + meta.activeDevices + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>总请求次数</span><strong style="color:#38bdf8">' + meta.hits + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>占比</span><strong>' + share + '%</strong></div>'
          );
        };

        const option = {
          backgroundColor: 'transparent',
          tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(18, 18, 21, 0.96)',
            borderColor: 'rgba(255,255,255,0.14)',
            borderWidth: 1,
            padding: [9, 12],
            textStyle: { color: '#e4e4e7', fontSize: 12 },
            formatter: formatTooltip,
          },
          visualMap: {
            show: true,
            min: 0,
            max: maxVal,
            left: 12,
            bottom: 12,
            itemWidth: 10,
            itemHeight: 84,
            text: ['高', '低'],
            textStyle: { color: '#a1a1aa', fontSize: 11 },
            inRange: {
              color: ['#1f2937', '#0284c7', '#38bdf8', '#b6f508'],
            },
            seriesIndex: mapMode === 'heat' ? [0] : [1],
            calculable: false,
          },
          geo: {
            map: 'world',
            roam: true,
            zoom: 1.18,
            center: [15, 18],
            scaleLimit: { min: 1, max: 8 },
            itemStyle: {
              areaColor: '#202026',
              borderColor: 'rgba(255,255,255,0.14)',
              borderWidth: 0.7,
            },
            emphasis: {
              label: { show: false },
              itemStyle: {
                areaColor: '#2e3340',
                borderColor: 'rgba(182, 245, 8, 0.65)',
              },
            },
          },
          series: [
            {
              name: '区域热力',
              type: 'map',
              geoIndex: 0,
              data: mapMode === 'heat' ? polygonData : [],
              tooltip: { show: mapMode === 'heat' },
            },
            mapMode === 'heat'
              ? {
                  name: '活跃节点',
                  type: 'effectScatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  rippleEffect: { brushType: 'stroke', scale: 3.4, period: 4 },
                  symbolSize: val => 6 + Math.sqrt((val[2] || 0) / maxVal) * 16,
                  itemStyle: {
                    color: '#b6f508',
                    shadowBlur: 10,
                    shadowColor: 'rgba(182, 245, 8, 0.55)',
                  },
                  label: {
                    show: true,
                    position: 'top',
                    distance: 4,
                    formatter: p => (p.value[2] / maxVal >= 0.18 || mapped.length <= 8 ? p.data.meta.code : ''),
                    color: '#f4f4f5',
                    fontSize: 10,
                    fontWeight: 600,
                    textBorderColor: '#09090b',
                    textBorderWidth: 2,
                  },
                  data: scatterPoints,
                }
              : {
                  name: '点密度',
                  type: 'scatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  itemStyle: {
                    color: p => (p.value[2] / maxVal > 0.35 ? '#b6f508' : '#38bdf8'),
                    opacity: 0.82,
                  },
                  data: scatterPoints,
                },
          ],
        };

        echartsMapInstance.setOption(option, true);
      }

      function renderActiveMap() {
        if (echartsReady) {
          renderEChartsMap();
        } else {
          mapSvg.style.display = 'block';
          echartsContainer.style.display = 'none';
          renderWorldMap();
        }
      }

      async function initEChartsWorldMap() {
        try {
          if (!window.echarts) {
            throw new Error('ECharts not loaded');
          }
          const res = await fetch('https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json');
          if (!res.ok) throw new Error('GeoJSON fetch failed');
          const geoJson = await res.json();
          window.echarts.registerMap('world', geoJson);
          echartsMapInstance = window.echarts.init(echartsContainer);
          echartsReady = true;
          mapSvg.style.display = 'none';
          echartsContainer.style.display = 'block';
          renderEChartsMap();
          window.addEventListener('resize', () => echartsMapInstance?.resize());
        } catch {
          echartsReady = false;
          renderActiveMap();
        }
      }

      document.querySelectorAll('[data-map-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMode = btn.dataset.mapMode;
          renderActiveMap();
        });
      });

      document.querySelectorAll('[data-map-metric]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMetric = btn.dataset.mapMetric;
          renderActiveMap();
        });
      });

      if (mapResetBtn) {
        mapResetBtn.addEventListener('click', () => {
          if (echartsReady && echartsMapInstance) {
            echartsMapInstance.setOption({ geo: { zoom: 1.18, center: [15, 18] } });
          }
        });
      }

      updateMapHeaderStats();
      if (document.readyState === 'complete') {
        initEChartsWorldMap();
      } else {
        window.addEventListener('load', initEChartsWorldMap, { once: true });
      }
        });
      });

      renderChart();

      // --- 全球活跃区域分布图 ---
      const mapSvg = document.getElementById('world-map');
      const mapStage = document.getElementById('map-stage');
      const mapTooltip = document.getElementById('map-tooltip');
      const mapSummaryEl = document.getElementById('map-summary');
      const mapTopPillsEl = document.getElementById('map-top-pills');
      const MAP_W = 820;
      const MAP_H = 400;
      let mapMode = 'heat';
      let mapMetric = 'activeDevices';

      function projectLonLat(lon, lat) {
        return [
          ((lon + 180) / 360) * MAP_W,
          ((90 - lat) / 180) * MAP_H,
        ];
      }

      // 简化世界陆地轮廓（经纬度多边形，Equirectangular 投影与标注点严格对齐）
      const LAND_POLYGONS = [
        // 北美
        [[-168,66],[-162,70],[-140,70],[-125,71],[-110,73],[-95,74],[-82,70],[-64,63],[-55,52],[-60,46],[-67,45],[-70,41],[-75,38],[-81,31],[-80,25],[-83,29],[-88,30],[-97,26],[-96,19],[-88,21],[-84,11],[-78,8],[-85,10],[-93,15],[-105,20],[-110,24],[-117,32],[-124,41],[-124,49],[-135,57],[-152,60],[-165,61]],
        // 格陵兰
        [[-52,60],[-42,60],[-34,68],[-18,76],[-22,82],[-48,83],[-65,78],[-56,69]],
        // 南美
        [[-78,9],[-72,12],[-62,10],[-50,1],[-35,-6],[-38,-14],[-41,-22],[-48,-28],[-54,-34],[-62,-40],[-67,-50],[-69,-55],[-74,-52],[-73,-41],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-79,2]],
        // 欧洲（含伊比利亚、亚平宁、巴尔干、斯堪的纳维亚）
        [[-9,37],[-9,43],[-2,43],[-4,48],[2,51],[8,54],[8,57],[10,58],[5,61],[12,66],[20,70],[29,71],[32,69],[28,60],[22,60],[18,55],[21,55],[28,59],[30,50],[28,45],[29,41],[24,38],[22,37],[19,40],[14,45],[16,40],[15,38],[12,41],[8,44],[3,43],[-5,36]],
        // 不列颠与爱尔兰
        [[-6,50],[-5,55],[-3,58],[0,53],[1,51],[-3,51]],
        [[-10,52],[-8,55],[-6,54],[-7,52]],
        // 非洲
        [[-17,15],[-13,28],[-6,36],[10,37],[12,33],[25,32],[33,31],[39,21],[43,12],[51,12],[49,4],[41,-2],[40,-11],[35,-24],[28,-33],[18,-35],[14,-22],[12,-6],[9,4],[2,6],[-8,5],[-15,11]],
        // 马达加斯加
        [[44,-25],[47,-25],[50,-15],[49,-12],[44,-17]],
        // 亚洲大陆（含西亚、南亚、东南亚、东亚、西伯利亚）
        [[29,41],[36,37],[35,31],[43,13],[53,16],[59,22],[56,26],[50,29],[57,26],[67,24],[73,19],[77,8],[80,13],[88,22],[92,21],[98,15],[100,13],[104,2],[105,9],[109,13],[108,21],[114,22],[120,25],[122,31],[119,35],[122,37],[118,39],[124,40],[126,35],[129,35],[129,40],[135,44],[141,53],[139,59],[151,60],[162,60],[165,64],[178,66],[168,70],[140,73],[105,77],[82,73],[68,70],[58,69],[42,67],[33,69],[40,56],[45,45],[39,46],[32,46]],
        // 日本列岛
        [[130,31],[131,34],[136,35],[141,38],[141,41],[145,43],[142,45],[140,42],[137,37],[132,34],[130,33]],
        // 台湾与菲律宾
        [[120.2,22],[121.9,25.1],[121.5,22.8]],
        [[120,18],[122,18],[126,8],[123,6],[120,13]],
        // 印尼/苏门答腊/爪哇/加里曼丹/新几内亚
        [[95,5],[104,-2],[106,-6],[102,-4]],
        [[105,-6],[114,-8],[114,-7],[106,-6]],
        [[109,2],[118,6],[117,-3],[111,-3]],
        [[131,-2],[141,-3],[150,-10],[143,-9],[135,-5]],
        // 澳大利亚与新西兰
        [[114,-22],[122,-17],[131,-12],[137,-12],[142,-11],[146,-18],[153,-28],[150,-37],[141,-38],[135,-34],[129,-32],[121,-34],[115,-34],[113,-26]],
        [[172,-34],[178,-38],[175,-41],[167,-46],[171,-43],[174,-39]],
      ];

      // 国家/地区代码 -> [经度, 纬度, ECharts world.json 区域名]
      const COUNTRY_COORDS = {
        CN: [104.2, 35.9, 'China'], HK: [114.2, 22.3, ''], MO: [113.5, 22.2, ''], TW: [121.0, 23.7, ''],
        JP: [138.3, 36.2, 'Japan'], KR: [127.8, 35.9, 'Korea'], KP: [127.5, 40.3, 'Dem. Rep. Korea'], SG: [103.8, 1.35, 'Singapore'],
        MY: [101.9, 4.2, 'Malaysia'], TH: [100.9, 15.9, 'Thailand'], VN: [108.3, 14.1, 'Vietnam'], PH: [121.8, 12.9, 'Philippines'],
        ID: [113.9, -0.8, 'Indonesia'], IN: [78.9, 20.6, 'India'], PK: [69.3, 30.4, 'Pakistan'], BD: [90.4, 23.7, 'Bangladesh'],
        LK: [80.7, 7.9, 'Sri Lanka'], NP: [84.1, 28.4, 'Nepal'], MM: [95.9, 21.9, 'Myanmar'], KH: [104.9, 12.6, 'Cambodia'],
        LA: [102.5, 19.9, 'Lao PDR'], MN: [103.8, 46.9, 'Mongolia'], KZ: [66.9, 48.0, 'Kazakhstan'], UZ: [64.6, 41.4, 'Uzbekistan'],
        AE: [53.8, 23.4, 'United Arab Emirates'], SA: [45.1, 23.9, 'Saudi Arabia'], IL: [34.9, 31.0, 'Israel'], TR: [35.2, 38.9, 'Turkey'],
        IR: [53.7, 32.4, 'Iran'], IQ: [43.7, 33.2, 'Iraq'], QA: [51.2, 25.3, 'Qatar'], KW: [47.5, 29.3, 'Kuwait'],
        US: [-97.0, 38.0, 'United States'], CA: [-106.3, 56.1, 'Canada'], MX: [-102.6, 23.6, 'Mexico'], BR: [-51.9, -14.2, 'Brazil'],
        AR: [-63.6, -38.4, 'Argentina'], CL: [-71.5, -35.7, 'Chile'], CO: [-74.3, 4.6, 'Colombia'], PE: [-75.0, -9.2, 'Peru'],
        VE: [-66.6, 6.4, 'Venezuela'], EC: [-78.2, -1.8, 'Ecuador'], UY: [-55.8, -32.5, 'Uruguay'], PA: [-80.8, 8.5, 'Panama'],
        GB: [-2.0, 54.0, 'United Kingdom'], IE: [-8.2, 53.4, 'Ireland'], FR: [2.2, 46.2, 'France'], DE: [10.4, 51.2, 'Germany'],
        NL: [5.3, 52.1, 'Netherlands'], BE: [4.5, 50.5, 'Belgium'], LU: [6.1, 49.8, 'Luxembourg'], CH: [8.2, 46.8, 'Switzerland'],
        AT: [14.6, 47.5, 'Austria'], IT: [12.6, 41.9, 'Italy'], ES: [-3.7, 40.5, 'Spain'], PT: [-8.2, 39.4, 'Portugal'],
        SE: [18.6, 60.1, 'Sweden'], NO: [8.5, 60.5, 'Norway'], FI: [25.7, 61.9, 'Finland'], DK: [9.5, 56.3, 'Denmark'],
        IS: [-19.0, 64.9, 'Iceland'], PL: [19.1, 51.9, 'Poland'], CZ: [15.5, 49.8, 'Czech Rep.'], SK: [19.7, 48.7, 'Slovakia'],
        HU: [19.5, 47.2, 'Hungary'], RO: [24.9, 45.9, 'Romania'], BG: [25.5, 42.7, 'Bulgaria'], GR: [21.8, 39.1, 'Greece'],
        UA: [31.2, 48.4, 'Ukraine'], BY: [27.9, 53.7, 'Belarus'], RU: [95.0, 61.5, 'Russia'], EE: [25.0, 58.6, 'Estonia'],
        LV: [24.6, 56.9, 'Latvia'], LT: [23.9, 55.2, 'Lithuania'], RS: [21.0, 44.0, 'Serbia'], HR: [15.2, 45.1, 'Croatia'],
        AU: [133.8, -25.3, 'Australia'], NZ: [174.9, -40.9, 'New Zealand'], ZA: [22.9, -30.6, 'South Africa'], EG: [30.8, 26.8, 'Egypt'],
        NG: [8.7, 9.1, 'Nigeria'], KE: [37.9, -0.02, 'Kenya'], MA: [-7.1, 31.8, 'Morocco'], DZ: [1.7, 28.0, 'Algeria'],
      };

      // 确定性伪随机偏移（为点密度模式生成稳定分布点）
      function seededOffset(seed, index) {
        let h = 2166136261 ^ index;
        for (let i = 0; i < seed.length; i += 1) {
          h ^= seed.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        const a = ((h >>> 0) % 1000) / 1000;
        const b = (((h >>> 10) ^ h) >>> 0) % 1000 / 1000;
        const angle = a * Math.PI * 2;
        const dist = Math.sqrt(b);
        return [Math.cos(angle) * dist, Math.sin(angle) * dist];
      }

      function syncMapButtons() {
        document.querySelectorAll('[data-map-mode]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMode === mapMode);
        });
        document.querySelectorAll('[data-map-metric]').forEach(btn => {
          btn.classList.toggle('active', btn.dataset.mapMetric === mapMetric);
        });
      }

      function hideMapTip() {
        mapTooltip.style.display = 'none';
      }

      function showMapTip(item, totalMetric, cx, cy) {
        const val = item[mapMetric];
        const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
        mapTooltip.innerHTML =
          '<div class="tt-date">' + item.label + '</div>' +
          '<div class="tt-row"><span>去重设备</span><span class="tt-val green">' + item.activeDevices + '</span></div>' +
          '<div class="tt-row"><span>总请求次数</span><span class="tt-val sky">' + item.hits + '</span></div>' +
          '<div class="tt-row"><span>占比</span><span class="tt-val">' + share + '%</span></div>';
        mapTooltip.style.display = 'block';
        const rect = mapStage.getBoundingClientRect();
        const tipW = mapTooltip.offsetWidth || 170;
        const px = (cx / MAP_W) * rect.width;
        const py = (cy / MAP_H) * rect.height;
        const left = px + tipW + 18 > rect.width ? Math.max(6, px - tipW - 12) : px + 12;
        const top = Math.max(6, Math.min(rect.height - 96, py - 24));
        mapTooltip.style.left = left + 'px';
        mapTooltip.style.top = top + 'px';
      }

      function renderWorldMap() {
        syncMapButtons();
        while (mapSvg.firstChild) mapSvg.removeChild(mapSvg.firstChild);

        const defs = svgEl('defs');
        const heatGrad = svgEl('radialGradient', { id: 'heat-glow' });
        heatGrad.appendChild(svgEl('stop', { offset: '0%', 'stop-color': '#b6f508', 'stop-opacity': '0.68' }));
        heatGrad.appendChild(svgEl('stop', { offset: '45%', 'stop-color': '#38bdf8', 'stop-opacity': '0.26' }));
        heatGrad.appendChild(svgEl('stop', { offset: '100%', 'stop-color': '#38bdf8', 'stop-opacity': '0' }));
        defs.appendChild(heatGrad);
        mapSvg.appendChild(defs);

        // 经纬网格（赤道、南北纬30/60、本初子午线）
        for (const lat of [-60, -30, 0, 30, 60]) {
          const [, y] = projectLonLat(0, lat);
          mapSvg.appendChild(svgEl('line', {
            x1: 0, y1: y.toFixed(1), x2: MAP_W, y2: y.toFixed(1),
            class: 'map-grid',
            ...(lat === 0 ? { 'stroke-opacity': '0.12' } : {}),
          }));
        }
        for (const lon of [-120, -60, 0, 60, 120]) {
          const [x] = projectLonLat(lon, 0);
          mapSvg.appendChild(svgEl('line', {
            x1: x.toFixed(1), y1: 0, x2: x.toFixed(1), y2: MAP_H,
            class: 'map-grid',
          }));
        }

        // 世界大陆底图
        for (const poly of LAND_POLYGONS) {
          const d = poly.map(([lon, lat], idx) => {
            const [x, y] = projectLonLat(lon, lat);
            return (idx === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
          }).join(' ') + ' Z';
          mapSvg.appendChild(svgEl('path', { d, class: 'map-land' }));
        }

        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions
          .filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code])
          .map(r => {
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const [cx, cy] = projectLonLat(lon, lat);
            return { ...r, cx, cy };
          });

        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';

        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '');

        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');

        // 按数值从小到大绘制，确保高活跃点在最上层
        const sortedForDraw = [...mapped].sort((a, b) => a[mapMetric] - b[mapMetric]);

        for (const item of sortedForDraw) {
          const val = item[mapMetric] || 0;
          if (val <= 0) continue;
          const ratio = Math.sqrt(val / maxVal);
          const group = svgEl('g', { style: 'cursor:pointer' });

          if (mapMode === 'heat') {
            const glowR = 14 + ratio * 38;
            const coreR = 3.2 + ratio * 11.5;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: glowR.toFixed(1),
              fill: 'url(#heat-glow)',
            }));
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: coreR.toFixed(1),
              fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
              'fill-opacity': (0.55 + ratio * 0.4).toFixed(2),
              stroke: '#09090b',
              'stroke-width': '1',
            }));
          } else {
            // 点密度模式：按活跃度在区域周边生成成比例散点（最多 42 个点）
            const dotCount = Math.max(1, Math.min(42, Math.round(1 + ratio * 41)));
            const spread = 6 + ratio * 16;
            group.appendChild(svgEl('circle', {
              cx: item.cx.toFixed(1),
              cy: item.cy.toFixed(1),
              r: (spread + 4).toFixed(1),
              fill: 'transparent',
            }));
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(item.code, i);
              const px = item.cx + ox * spread;
              const py = item.cy + oy * spread * 0.72;
              group.appendChild(svgEl('circle', {
                cx: px.toFixed(1),
                cy: py.toFixed(1),
                r: i === 0 ? '2.4' : '1.7',
                fill: ratio > 0.45 ? '#b6f508' : '#38bdf8',
                'fill-opacity': i === 0 ? '0.95' : '0.78',
              }));
            }
          }

          if (ratio >= 0.35 || sortedForDraw.length <= 8) {
            const label = svgEl('text', {
              x: item.cx.toFixed(1),
              y: (item.cy - (mapMode === 'heat' ? (6 + ratio * 11.5) : 9)).toFixed(1),
              'text-anchor': 'middle',
              fill: '#e4e4e7',
              'font-size': '10',
              'font-weight': '600',
              'paint-order': 'stroke',
              stroke: '#09090b',
              'stroke-width': '2.5',
            });
            label.textContent = item.code;
            group.appendChild(label);
          }

          group.addEventListener('mouseenter', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('mousemove', () => showMapTip(item, totalMetric, item.cx, item.cy));
          group.addEventListener('touchstart', () => showMapTip(item, totalMetric, item.cx, item.cy), { passive: true });
          group.addEventListener('mouseleave', hideMapTip);
          mapSvg.appendChild(group);
        }

        mapSvg.addEventListener('mouseleave', hideMapTip);
      }

      let echartsMapInstance = null;
      let echartsReady = false;
      const echartsContainer = document.getElementById('world-echarts');
      const mapResetBtn = document.getElementById('map-reset-btn');

      function updateMapHeaderStats() {
        const allRegions = payload.countries || [];
        const unknownItem = allRegions.find(r => r.code === 'UNKNOWN');
        const mapped = allRegions.filter(r => r.code !== 'UNKNOWN' && COUNTRY_COORDS[r.code]);
        const totalMetric = allRegions.reduce((sum, r) => sum + (r[mapMetric] || 0), 0);
        const metricLabel = mapMetric === 'activeDevices' ? '活跃设备' : '请求次数';
        mapSummaryEl.textContent =
          '共覆盖 ' + mapped.length + ' 个国家/地区 · 总' + metricLabel + ' ' + totalMetric +
          (unknownItem ? '（含未知节点 ' + unknownItem[mapMetric] + '）' : '') +
          (echartsReady ? ' · 支持滚轮缩放与拖拽' : '');
        mapTopPillsEl.innerHTML = mapped.slice(0, 5).map(item =>
          '<span class="map-pill">' + item.code + ' <strong>' + item[mapMetric] + '</strong></span>'
        ).join('');
        return { allRegions, mapped, totalMetric };
      }

      function renderEChartsMap() {
        if (!echartsMapInstance || !echartsReady) return;
        syncMapButtons();
        const { mapped, totalMetric } = updateMapHeaderStats();
        const maxVal = Math.max(1, ...mapped.map(r => r[mapMetric] || 0));

        const polygonData = mapped
          .filter(r => COUNTRY_COORDS[r.code]?.[2])
          .map(r => ({
            name: COUNTRY_COORDS[r.code][2],
            value: r[mapMetric] || 0,
            meta: r,
          }));

        const scatterPoints = [];
        if (mapMode === 'heat') {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            scatterPoints.push({
              name: r.label,
              value: [lon, lat, val],
              meta: r,
            });
          }
        } else {
          for (const r of mapped) {
            const val = r[mapMetric] || 0;
            if (val <= 0) continue;
            const [lon, lat] = COUNTRY_COORDS[r.code];
            const ratio = Math.sqrt(val / maxVal);
            const dotCount = Math.max(1, Math.min(45, Math.round(1 + ratio * 44)));
            const spread = 2.2 + ratio * 6.5;
            for (let i = 0; i < dotCount; i += 1) {
              const [ox, oy] = i === 0 ? [0, 0] : seededOffset(r.code, i);
              scatterPoints.push({
                name: r.label,
                value: [lon + ox * spread, lat + oy * spread * 0.65, val],
                meta: r,
                symbolSize: i === 0 ? 7 : 4.5,
              });
            }
          }
        }

        const formatTooltip = params => {
          const meta = params?.data?.meta;
          if (!meta) return '';
          const val = meta[mapMetric] || 0;
          const share = totalMetric > 0 ? ((val / totalMetric) * 100).toFixed(1) : '0.0';
          return (
            '<div style="font-weight:600;margin-bottom:4px;color:#fff">' + meta.label + '</div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>去重设备</span><strong style="color:#b6f508">' + meta.activeDevices + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>总请求次数</span><strong style="color:#38bdf8">' + meta.hits + '</strong></div>' +
            '<div style="display:flex;justify-content:space-between;gap:14px"><span>占比</span><strong>' + share + '%</strong></div>'
          );
        };

        const option = {
          backgroundColor: 'transparent',
          tooltip: {
            trigger: 'item',
            backgroundColor: 'rgba(18, 18, 21, 0.96)',
            borderColor: 'rgba(255,255,255,0.14)',
            borderWidth: 1,
            padding: [9, 12],
            textStyle: { color: '#e4e4e7', fontSize: 12 },
            formatter: formatTooltip,
          },
          visualMap: {
            show: true,
            min: 0,
            max: maxVal,
            left: 12,
            bottom: 12,
            itemWidth: 10,
            itemHeight: 84,
            text: ['高', '低'],
            textStyle: { color: '#a1a1aa', fontSize: 11 },
            inRange: {
              color: ['#1f2937', '#0284c7', '#38bdf8', '#b6f508'],
            },
            seriesIndex: mapMode === 'heat' ? [0] : [1],
            calculable: false,
          },
          geo: {
            map: 'world',
            roam: true,
            zoom: 1.18,
            center: [15, 18],
            scaleLimit: { min: 1, max: 8 },
            itemStyle: {
              areaColor: '#202026',
              borderColor: 'rgba(255,255,255,0.14)',
              borderWidth: 0.7,
            },
            emphasis: {
              label: { show: false },
              itemStyle: {
                areaColor: '#2e3340',
                borderColor: 'rgba(182, 245, 8, 0.65)',
              },
            },
          },
          series: [
            {
              name: '区域热力',
              type: 'map',
              geoIndex: 0,
              data: mapMode === 'heat' ? polygonData : [],
              tooltip: { show: mapMode === 'heat' },
            },
            mapMode === 'heat'
              ? {
                  name: '活跃节点',
                  type: 'effectScatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  rippleEffect: { brushType: 'stroke', scale: 3.4, period: 4 },
                  symbolSize: val => 6 + Math.sqrt((val[2] || 0) / maxVal) * 16,
                  itemStyle: {
                    color: '#b6f508',
                    shadowBlur: 10,
                    shadowColor: 'rgba(182, 245, 8, 0.55)',
                  },
                  label: {
                    show: true,
                    position: 'top',
                    distance: 4,
                    formatter: p => (p.value[2] / maxVal >= 0.18 || mapped.length <= 8 ? p.data.meta.code : ''),
                    color: '#f4f4f5',
                    fontSize: 10,
                    fontWeight: 600,
                    textBorderColor: '#09090b',
                    textBorderWidth: 2,
                  },
                  data: scatterPoints,
                }
              : {
                  name: '点密度',
                  type: 'scatter',
                  coordinateSystem: 'geo',
                  zlevel: 2,
                  itemStyle: {
                    color: p => (p.value[2] / maxVal > 0.35 ? '#b6f508' : '#38bdf8'),
                    opacity: 0.82,
                  },
                  data: scatterPoints,
                },
          ],
        };

        echartsMapInstance.setOption(option, true);
      }

      function renderActiveMap() {
        if (echartsReady) {
          renderEChartsMap();
        } else {
          mapSvg.style.display = 'block';
          echartsContainer.style.display = 'none';
          renderWorldMap();
        }
      }

      async function initEChartsWorldMap() {
        try {
          if (!window.echarts) {
            throw new Error('ECharts not loaded');
          }
          const res = await fetch('https://cdn.jsdelivr.net/npm/echarts@4.9.0/map/json/world.json');
          if (!res.ok) throw new Error('GeoJSON fetch failed');
          const geoJson = await res.json();
          window.echarts.registerMap('world', geoJson);
          echartsMapInstance = window.echarts.init(echartsContainer);
          echartsReady = true;
          mapSvg.style.display = 'none';
          echartsContainer.style.display = 'block';
          renderEChartsMap();
          window.addEventListener('resize', () => echartsMapInstance?.resize());
        } catch {
          echartsReady = false;
          renderActiveMap();
        }
      }

      document.querySelectorAll('[data-map-mode]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMode = btn.dataset.mapMode;
          renderActiveMap();
        });
      });

      document.querySelectorAll('[data-map-metric]').forEach(btn => {
        btn.addEventListener('click', () => {
          mapMetric = btn.dataset.mapMetric;
          renderActiveMap();
        });
      });

      if (mapResetBtn) {
        mapResetBtn.addEventListener('click', () => {
          if (echartsReady && echartsMapInstance) {
            echartsMapInstance.setOption({ geo: { zoom: 1.18, center: [15, 18] } });
          }
        });
      }

      updateMapHeaderStats();
      if (document.readyState === 'complete') {
        initEChartsWorldMap();
      } else {
        window.addEventListener('load', initEChartsWorldMap, { once: true });
      }
    })();
  </script>
</body>
</html>`
}

function timingSafeEqual(a, b) {
  const bytesA = new TextEncoder().encode(a)
  const bytesB = new TextEncoder().encode(b)
  if (bytesA.length !== bytesB.length)
    return false
  let diff = 0
  for (let i = 0; i < bytesA.length; i += 1)
    diff |= bytesA[i] ^ bytesB[i]
  return diff === 0
}

function getProvidedStatsToken(request, url) {
  const queryToken = url.searchParams.get('token')?.trim()
  if (queryToken)
    return queryToken
  const auth = request.headers.get('authorization')?.trim() ?? ''
  if (auth.toLowerCase().startsWith('bearer '))
    return auth.slice(7).trim()
  return ''
}

async function handleStats(request, env, url) {
  const expected = env.STATS_TOKEN?.trim()
  const provided = getProvidedStatsToken(request, url)
  if (!expected || !provided || !timingSafeEqual(provided, expected))
    return jsonResponse({ error: 'Not Found' }, 404)

  if (!env.DB)
    return jsonResponse({ error: 'D1 database binding missing' }, 500)

  const today = getShanghaiDay()
  const [todayRow, sevenRow, thirtyRow, dailyRows, countryRows, newDailyRows, totalRow] = await Promise.all([
    env.DB.prepare(
      `SELECT
         COUNT(DISTINCT anon_hash) AS active_devices,
         COUNT(DISTINCT CASE WHEN kind = 'meta' THEN anon_hash END) AS meta_unique,
         COALESCE(SUM(CASE WHEN kind = 'meta' THEN hits ELSE 0 END), 0) AS meta_hits,
         COUNT(DISTINCT CASE WHEN kind = 'user' THEN anon_hash END) AS user_unique,
         COALESCE(SUM(CASE WHEN kind = 'user' THEN hits ELSE 0 END), 0) AS user_hits
       FROM update_events
       WHERE day = ?1`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT
         COUNT(DISTINCT anon_hash) AS active_devices,
         COUNT(DISTINCT CASE WHEN kind = 'meta' THEN anon_hash END) AS meta_unique,
         COUNT(DISTINCT CASE WHEN kind = 'user' THEN anon_hash END) AS user_unique
       FROM update_events
       WHERE day >= date(?1, '-6 days')`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT
         COUNT(DISTINCT anon_hash) AS active_devices,
         COUNT(DISTINCT CASE WHEN kind = 'meta' THEN anon_hash END) AS meta_unique,
         COUNT(DISTINCT CASE WHEN kind = 'user' THEN anon_hash END) AS user_unique
       FROM update_events
       WHERE day >= date(?1, '-29 days')`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT
         day,
         COUNT(DISTINCT anon_hash) AS active_devices,
         COUNT(DISTINCT CASE WHEN kind = 'meta' THEN anon_hash END) AS meta_unique,
         COALESCE(SUM(CASE WHEN kind = 'meta' THEN hits ELSE 0 END), 0) AS meta_hits,
         COUNT(DISTINCT CASE WHEN kind = 'user' THEN anon_hash END) AS user_unique,
         COALESCE(SUM(CASE WHEN kind = 'user' THEN hits ELSE 0 END), 0) AS user_hits
       FROM update_events
       WHERE day >= date(?1, '-29 days')
       GROUP BY day
       ORDER BY day DESC`,
    )
      .bind(today)
      .all(),
    env.DB.prepare(
      `SELECT
         country,
         COUNT(DISTINCT anon_hash) AS active_devices,
         COALESCE(SUM(hits), 0) AS hits
       FROM update_events
       WHERE day >= date(?1, '-29 days')
       GROUP BY country
       ORDER BY active_devices DESC, hits DESC`,
    )
      .bind(today)
      .all(),
    env.DB.prepare(
      `SELECT first_day AS day, COUNT(*) AS new_devices
       FROM (
         SELECT anon_hash, MIN(day) AS first_day
         FROM update_events
         GROUP BY anon_hash
       )
       WHERE first_day >= date(?1, '-29 days')
       GROUP BY first_day
       ORDER BY first_day DESC`,
    )
      .bind(today)
      .all(),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS total_devices
       FROM update_events`,
    )
      .first(),
  ])

  const newDevicesByDay = new Map(
    (newDailyRows?.results ?? []).map(row => [row.day, Number(row.new_devices ?? 0)]),
  )
  const sevenDaysAgo = new Date(Date.parse(`${today}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10)
  let last7NewDevices = 0
  let last30NewDevices = 0
  for (const [day, count] of newDevicesByDay.entries()) {
    last30NewDevices += count
    if (day >= sevenDaysAgo)
      last7NewDevices += count
  }

  const stats = {
    totalDevices: Number(totalRow?.total_devices ?? 0),
    today: {
      day: today,
      activeDevices: Number(todayRow?.active_devices ?? 0),
      newDevices: newDevicesByDay.get(today) ?? 0,
      metaUnique: Number(todayRow?.meta_unique ?? 0),
      metaHits: Number(todayRow?.meta_hits ?? 0),
      userUnique: Number(todayRow?.user_unique ?? 0),
      userHits: Number(todayRow?.user_hits ?? 0),
    },
    last7Days: {
      activeDevices: Number(sevenRow?.active_devices ?? 0),
      newDevices: last7NewDevices,
      metaUnique: Number(sevenRow?.meta_unique ?? 0),
      userUnique: Number(sevenRow?.user_unique ?? 0),
    },
    last30Days: {
      activeDevices: Number(thirtyRow?.active_devices ?? 0),
      newDevices: last30NewDevices,
      metaUnique: Number(thirtyRow?.meta_unique ?? 0),
      userUnique: Number(thirtyRow?.user_unique ?? 0),
    },
    daily: (dailyRows?.results ?? []).map(row => ({
      day: row.day,
      activeDevices: Number(row.active_devices ?? 0),
      newDevices: newDevicesByDay.get(row.day) ?? 0,
      metaUnique: Number(row.meta_unique ?? 0),
      metaHits: Number(row.meta_hits ?? 0),
      userUnique: Number(row.user_unique ?? 0),
      userHits: Number(row.user_hits ?? 0),
    })),
    countries: (countryRows?.results ?? []).map(row => ({
      country: row.country || 'UNKNOWN',
      activeDevices: Number(row.active_devices ?? 0),
      hits: Number(row.hits ?? 0),
    })),
  }

  if (url.searchParams.get('format') === 'html') {
    return new Response(renderStatsHtml(stats), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex, nofollow',
      },
    })
  }

  return new Response(JSON.stringify(stats, null, 2), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
    },
  })
}

const BADGE_CONFIG = {
  '/releases/badge/total.json': {
    kind: 'total',
    label: '累计激活',
    color: '22c55e',
  },
  '/releases/badge/active7d.json': {
    kind: 'active7d',
    label: '7日活跃',
    color: '0ea5e9',
  },
}

async function handleBadge(badge, request, env, ctx) {
  if (!env.DB)
    return jsonResponse({ error: 'D1 database binding missing' }, 500)

  const cache = caches.default
  const cacheKey = new Request(request.url, { method: 'GET' })
  const cached = await cache.match(cacheKey)
  if (cached)
    return cached

  let count = 0
  if (badge.kind === 'total') {
    const row = await env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS count
       FROM update_events`,
    ).first()
    count = Number(row?.count ?? 0)
  }
  else {
    const today = getShanghaiDay()
    const row = await env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS count
       FROM update_events
       WHERE day >= date(?1, '-6 days')`,
    )
      .bind(today)
      .first()
    count = Number(row?.count ?? 0)
  }

  const payload = {
    schemaVersion: 1,
    label: badge.label,
    message: `${count} 台设备`,
    color: badge.color,
    cacheSeconds: 600,
  }

  const response = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=600, s-maxage=600',
      'access-control-allow-origin': '*',
    },
  })

  ctx.waitUntil(cache.put(cacheKey, response.clone()))
  return response
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function getNiceChartMax(rawMax) {
  if (rawMax <= 5)
    return 5
  const step = 10 ** Math.floor(Math.log10(rawMax))
  const norm = rawMax / step
  if (norm <= 1.2)
    return Math.ceil(1.2 * step)
  if (norm <= 2)
    return 2 * step
  if (norm <= 3)
    return 3 * step
  if (norm <= 5)
    return 5 * step
  return 10 * step
}

function renderStatsCardSvg(summary) {
  const width = 840
  const height = 270
  const series = summary.series
  const maxRaw = Math.max(1, ...series.map(item => Math.max(item.activeDevices, item.newDevices)))
  const yMax = getNiceChartMax(maxRaw)

  const chartLeft = 48
  const chartRight = 808
  const chartTop = 152
  const chartBottom = 236
  const chartW = chartRight - chartLeft
  const chartH = chartBottom - chartTop

  const xAt = index => (
    series.length <= 1
      ? chartLeft + chartW / 2
      : chartLeft + (index / (series.length - 1)) * chartW
  )
  const yAt = val => chartBottom - (Math.max(0, val) / yMax) * chartH

  const activePts = series.map((item, idx) => `${xAt(idx).toFixed(1)},${yAt(item.activeDevices).toFixed(1)}`)
  const newPts = series.map((item, idx) => `${xAt(idx).toFixed(1)},${yAt(item.newDevices).toFixed(1)}`)
  const areaPath = activePts.length > 0
    ? `M ${xAt(0).toFixed(1)},${chartBottom} L ${activePts.join(' L ')} L ${xAt(series.length - 1).toFixed(1)},${chartBottom} Z`
    : ''

  const gridLines = [0, 0.5, 1].map((ratio) => {
    const y = (chartBottom - ratio * chartH).toFixed(1)
    const val = Math.round(ratio * yMax)
    return `<line x1="${chartLeft}" y1="${y}" x2="${chartRight}" y2="${y}" stroke="#27272a" stroke-dasharray="3 3" stroke-width="1" />
    <text x="${chartLeft - 8}" y="${Number(y) + 3}" fill="#71717a" font-size="10" text-anchor="end" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">${val}</text>`
  }).join('\n    ')

  const xTickIndices = new Set([
    0,
    Math.floor((series.length - 1) / 3),
    Math.floor(((series.length - 1) * 2) / 3),
    series.length - 1,
  ])
  const xTicks = Array.from(xTickIndices)
    .filter(idx => idx >= 0 && idx < series.length)
    .map((idx) => {
      const x = xAt(idx).toFixed(1)
      const label = escapeXml(series[idx].day.slice(5))
      const anchor = idx === 0 ? 'start' : idx === series.length - 1 ? 'end' : 'middle'
      return `<text x="${x}" y="${chartBottom + 16}" fill="#71717a" font-size="10" text-anchor="${anchor}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">${label}</text>`
    })
    .join('\n    ')

  const activeDots = series.map((item, idx) =>
    `<circle cx="${xAt(idx).toFixed(1)}" cy="${yAt(item.activeDevices).toFixed(1)}" r="2.5" fill="#b6f508" />`,
  ).join('\n    ')

  const cards = [
    { label: '累计激活设备', value: summary.totalDevices, sub: '历史去重设备总计', color: '#38bdf8' },
    { label: '近 7 日活跃', value: summary.last7DaysActive, sub: '过去 7 天去重设备', color: '#b6f508' },
    { label: '近 30 日活跃', value: summary.last30DaysActive, sub: '过去 30 天去重设备', color: '#f4f4f5' },
    { label: '今日活跃', value: summary.today.activeDevices, sub: `今日新增 +${summary.today.newDevices}`, color: '#b6f508' },
  ]
  const cardWidth = 185
  const cardGap = 12
  const cardsSvg = cards.map((card, idx) => {
    const x = 32 + idx * (cardWidth + cardGap)
    return `<g transform="translate(${x}, 50)">
      <rect width="${cardWidth}" height="68" rx="10" fill="#18181b" stroke="#27272a" stroke-width="1" />
      <text x="14" y="21" fill="#a1a1aa" font-size="11" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">${escapeXml(card.label)}</text>
      <text x="14" y="46" fill="${card.color}" font-size="22" font-weight="700" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">${escapeXml(card.value)}</text>
      <text x="14" y="61" fill="#71717a" font-size="10" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">${escapeXml(card.sub)}</text>
    </g>`
  }).join('\n  ')

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="115master fusion+ 实时激活与活跃趋势统计">
  <defs>
    <linearGradient id="bg-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#09090b" />
      <stop offset="100%" stop-color="#111114" />
    </linearGradient>
    <linearGradient id="active-area" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#b6f508" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#b6f508" stop-opacity="0.01" />
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="14" fill="url(#bg-grad)" stroke="#27272a" />
  <circle cx="38" cy="27" r="4" fill="#22c55e" />
  <text x="50" y="31" fill="#f4f4f5" font-size="14" font-weight="600" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">115master fusion+ 实时激活统计</text>
  <text x="808" y="31" fill="#71717a" font-size="11" text-anchor="end" font-family="ui-monospace,SFMono-Regular,Menlo,monospace">统计日 ${escapeXml(summary.today.day)} (UTC+8)</text>
  ${cardsSvg}
  <text x="32" y="139" fill="#a1a1aa" font-size="11" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">近 ${series.length} 日趋势</text>
  <circle cx="708" cy="135" r="3.5" fill="#b6f508" />
  <text x="716" y="139" fill="#a1a1aa" font-size="10" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">日活跃</text>
  <circle cx="762" cy="135" r="3.5" fill="#38bdf8" />
  <text x="770" y="139" fill="#a1a1aa" font-size="10" font-family="-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif">新增激活</text>
  <g>
    ${gridLines}
    ${areaPath ? `<path d="${areaPath}" fill="url(#active-area)" />` : ''}
    ${activePts.length > 0 ? `<polyline fill="none" stroke="#b6f508" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${activePts.join(' ')}" />` : ''}
    ${newPts.length > 0 ? `<polyline fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="${newPts.join(' ')}" />` : ''}
    ${activeDots}
    ${xTicks}
  </g>
</svg>
`
}

async function handleStatsCardSvg(request, env, url, ctx) {
  if (!env.DB)
    return jsonResponse({ error: 'D1 database binding missing' }, 500)

  const cache = caches.default
  const cacheKey = new Request(request.url, { method: 'GET' })
  const cached = await cache.match(cacheKey)
  if (cached)
    return cached

  const rawDays = Number(url.searchParams.get('days') || 14)
  const days = Number.isFinite(rawDays) ? Math.min(30, Math.max(7, Math.floor(rawDays))) : 14
  const today = getShanghaiDay()
  const lookbackOffset = `-${days - 1} days`

  const [todayRow, sevenRow, thirtyRow, dailyRows, newDailyRows, totalRow] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS active_devices
       FROM update_events
       WHERE day = ?1`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS active_devices
       FROM update_events
       WHERE day >= date(?1, '-6 days')`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS active_devices
       FROM update_events
       WHERE day >= date(?1, '-29 days')`,
    )
      .bind(today)
      .first(),
    env.DB.prepare(
      `SELECT day, COUNT(DISTINCT anon_hash) AS active_devices
       FROM update_events
       WHERE day >= date(?1, ?2)
       GROUP BY day
       ORDER BY day ASC`,
    )
      .bind(today, lookbackOffset)
      .all(),
    env.DB.prepare(
      `SELECT first_day AS day, COUNT(*) AS new_devices
       FROM (
         SELECT anon_hash, MIN(day) AS first_day
         FROM update_events
         GROUP BY anon_hash
       )
       WHERE first_day >= date(?1, ?2)
       GROUP BY first_day
       ORDER BY first_day ASC`,
    )
      .bind(today, lookbackOffset)
      .all(),
    env.DB.prepare(
      `SELECT COUNT(DISTINCT anon_hash) AS total_devices
       FROM update_events`,
    ).first(),
  ])

  const activeByDay = new Map(
    (dailyRows?.results ?? []).map(row => [row.day, Number(row.active_devices ?? 0)]),
  )
  const newByDay = new Map(
    (newDailyRows?.results ?? []).map(row => [row.day, Number(row.new_devices ?? 0)]),
  )

  const series = []
  const todayMs = Date.parse(`${today}T00:00:00Z`)
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(todayMs - offset * 86400000).toISOString().slice(0, 10)
    series.push({
      day,
      activeDevices: activeByDay.get(day) ?? 0,
      newDevices: newByDay.get(day) ?? 0,
    })
  }

  const svg = renderStatsCardSvg({
    totalDevices: Number(totalRow?.total_devices ?? 0),
    last7DaysActive: Number(sevenRow?.active_devices ?? 0),
    last30DaysActive: Number(thirtyRow?.active_devices ?? 0),
    today: {
      day: today,
      activeDevices: Number(todayRow?.active_devices ?? 0),
      newDevices: newByDay.get(today) ?? 0,
    },
    series,
  })

  const response = new Response(svg, {
    status: 200,
    headers: {
      'content-type': 'image/svg+xml; charset=utf-8',
      'cache-control': 'public, max-age=600, s-maxage=600',
      'access-control-allow-origin': '*',
    },
  })

  ctx.waitUntil(cache.put(cacheKey, response.clone()))
  return response
}

async function handleReleaseProxy(asset, request, env, ctx) {
  ctx.waitUntil(recordUpdateEvent(env, asset.kind, request))
  const upstreamUrl = `${GITHUB_RELEASE_BASE}/${asset.filename}`

  try {
    const upstream = await fetch(upstreamUrl, {
      redirect: 'follow',
      cf: {
        cacheEverything: true,
        cacheTtl: 60,
      },
    })

    if (!upstream.ok)
      return Response.redirect(upstreamUrl, 302)

    const headers = new Headers()
    headers.set('content-type', 'text/javascript; charset=utf-8')
    headers.set('cache-control', 'public, max-age=60')
    headers.set('access-control-allow-origin', '*')
    return new Response(upstream.body, {
      status: 200,
      headers,
    })
  }
  catch {
    return Response.redirect(upstreamUrl, 302)
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET' && request.method !== 'HEAD')
      return jsonResponse({ error: 'Method Not Allowed' }, 405)

    const url = new URL(request.url)
    if (url.pathname === '/releases/health')
      return jsonResponse({ ok: true, service: '115master-update-worker' })

    if (url.pathname === '/releases/stats')
      return handleStats(request, env, url)

    const badge = BADGE_CONFIG[url.pathname]
    if (badge)
      return handleBadge(badge, request, env, ctx)

    if (url.pathname === '/releases/stats-card.svg')
      return handleStatsCardSvg(request, env, url, ctx)

    const asset = RELEASE_ASSETS[url.pathname]
    if (asset)
      return handleReleaseProxy(asset, request, env, ctx)

    return jsonResponse({ error: 'Not Found' }, 404)
  },
}
