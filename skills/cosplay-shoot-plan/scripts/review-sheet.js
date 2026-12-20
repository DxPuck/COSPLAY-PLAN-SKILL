#!/usr/bin/env node
/**
 * review-sheet.js — 例图「人机交接」清单生成器（B 层入口）
 *
 * 用法：
 *   node scripts/review-sheet.js <素材目录> [--out review] [--cols 6] [--per-sheet 60] [--thumb 420]
 *
 * 输入目录结构（抓图脚本产出的仓库）：
 *   <素材目录>/<作者>_<noteId8>/01_xxx.jpg
 *
 * 产出（默认写进 <素材目录> 同级的 review/）：
 *   index.csv          编号 ↔ 作者 ↔ 文件 ↔ 尺寸 ↔ A层结论 ↔ 理由
 *   contact_1.jpg ...  全量总览（每张带 ASCII 编号）
 *   thumbs/A001.jpg    勾选页用的缩略图
 *   sheet.html         点击勾选：保留 / 去掉 / 存疑 → 导出 user-picks.json
 *
 * 权责：本脚本**只做 A 层基础筛**（技术不合格 / 重复 / 非成片 / 随手拍；语义关由 agent-screen.json 注入）。
 *       水印与角标不作为淘汰理由（内部参考不商用），只在水印遮挡判读区时由智能体标记。
 *       内容好不好、要不要用，一律留给使用者在 sheet.html 里点。脚本不写 keep 判断。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function loadSharp() {
  const cands = ['sharp'];
  if (process.env.NODE_PATH) {
    for (const p of process.env.NODE_PATH.split(path.delimiter)) {
      if (p) cands.push(path.join(p, 'sharp'));
    }
  }
  cands.push(path.join(process.cwd(), 'node_modules', 'sharp'));
  cands.push(path.join(__dirname, '..', 'node_modules', 'sharp'));
  for (const c of cands) {
    try { return require(c); } catch (e) { /* next */ }
  }
  throw new Error('找不到 sharp。请在含 node_modules 的目录运行，或 npm i sharp');
}

function parseArgs(argv) {
  const args = { dir: null, out: null, cols: 6, perSheet: 60, thumb: 420 };
  const rest = [];
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') args.out = argv[++i];
    else if (a === '--extra') args.extra = argv[++i];
    else if (a === '--cols') args.cols = parseInt(argv[++i], 10);
    else if (a === '--per-sheet') args.perSheet = parseInt(argv[++i], 10);
    else if (a === '--thumb') args.thumb = parseInt(argv[++i], 10);
    else rest.push(a);
  }
  args.dir = rest[0];
  return args;
}

function sha256File(p) {
  const buf = fs.readFileSync(p);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** A 层基础筛：只判「这张图不成立」，返回 {verdict, reason} */
function basicScreen(w, h, bytes) {
  if (!w || !h) return { verdict: 'reject', reason: 'decode-fail/无法解码' };
  if (w < 900) return { verdict: 'reject', reason: 'thumbnail/' + w + 'px<900' };
  if (bytes < 25 * 1024) return { verdict: 'reject', reason: 'placeholder/体积过小' };
  const ar = w / h;
  if (ar > 0.95 && ar < 1.05 && Math.max(w, h) < 1000) {
    return { verdict: 'reject', reason: 'avatar/1:1头像比例' };
  }
  return { verdict: 'pass', reason: '' };
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.dir) {
    console.error('用法: node scripts/review-sheet.js <素材目录> [--out review] [--cols 6]');
    process.exit(1);
  }
  const sharp = loadSharp();

  const root = path.resolve(args.dir);
  if (!fs.existsSync(root)) throw new Error('素材目录不存在: ' + root);

  const outDir = path.resolve(args.out || path.join(path.dirname(root), 'review'));
  const thumbDir = path.join(outDir, 'thumbs');
  fs.mkdirSync(thumbDir, { recursive: true });

  // ---- 1. 枚举 ----
  const SKIP_DIRS = new Set(['官方', 'raw', 'review', 'thumbs', '.cache', 'node_modules']);
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !SKIP_DIRS.has(d.name) && !d.name.startsWith('.'))
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh'));

  const items = [];
  for (const d of dirs) {
    const files = fs
      .readdirSync(path.join(root, d))
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .sort();
    for (const f of files) items.push({ authorDir: d, file: f, full: path.join(root, d, f) });
  }
  if (!items.length) throw new Error('目录里没有图片: ' + root);

  // ---- 2. 每张：元数据 + sha + A 层结论 ----
  const seen = new Map(); // sha256 -> id
  const hashSeen = new Map(); // 粗哈希 -> id
  let idx = 0;
  for (const it of items) {
    idx++;
    const id = 'A' + String(idx).padStart(3, '0');
    let w = 0, h = 0, meta = null;
    try { meta = await sharp(it.full).metadata(); w = meta.width; h = meta.height; } catch (e) { /* 交给 basicScreen 判 */ }
    const bytes = fs.statSync(it.full).size;
    const sha = sha256File(it.full);

    let { verdict, reason } = basicScreen(w, h, bytes);

    if (verdict === 'pass') {
      if (seen.has(sha)) { verdict = 'reject'; reason = 'dup-sha/与 ' + seen.get(sha) + ' 相同'; }
      else {
        // 粗哈希（8x8 灰度）抓重压缩版本
        try {
          const raw = await sharp(it.full).resize(8, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
          const key = crypto.createHash('md5').update(raw).digest('hex');
          if (hashSeen.has(key)) { verdict = 'reject'; reason = 'dup-phash/与 ' + hashSeen.get(key) + ' 近乎同图'; }
          else hashSeen.set(key, id);
        } catch (e) { /* 粗哈希失败不阻断 */ }
      }
    }
    if (verdict === 'pass') seen.set(sha, id);

    const authorGuess = it.authorDir.replace(/_[0-9a-f]{8}$/i, '');
    it.id = id;
    it.w = w; it.h = h; it.bytes = bytes;
    it.sha16 = sha.slice(0, 16);
    it.verdict = verdict;
    it.reason = reason;
    it.author = authorGuess;
    it.noteId8 = (it.authorDir.match(/_([0-9a-f]{8})$/i) || [])[1] || '';
  }

  // ---- 2.5 合并智能体看图判定（A 层第 3–8 条，含 4b：非成片 / 拼版 / 裁半 / 过程照 / 水印 / 随手拍 / 明显非本套） ----
  // 脚本只能自动判技术关（尺寸/解码/重复）。语义关由智能体看 contact_N.jpg 后写成
  // agent-screen.json。值必须是「英文键/中文理由」，英文键只能取下列封闭集合，统计时按英文键聚合：
  //   not-final/非成片  puzzle/拼版  trim-half/裁半  variant/变体  bts/过程照
  //   watermark/商用水印  snapshot/随手拍  not-this-costume/非本套  pillow/静物非成片
  // 例：{"A068":"puzzle/拼版-多图合成","A096":"pillow/静物-配饰平铺非成片","A107":"trim-half/裁半"}
  // 非成片与裁半的图文件都保留在磁盘上（拼版可在 B 层 keep 后进 P4），别在这里删文件。
  const extraPath = args.extra || path.join(outDir, 'agent-screen.json');
  let extraMerged = 0;
  if (fs.existsSync(extraPath)) {
    const extra = JSON.parse(fs.readFileSync(extraPath, 'utf8'));
    for (const it of items) {
      const r = extra[it.id];
      if (r && it.verdict === 'pass') {
        it.verdict = 'reject';
        it.reason = 'agent/' + r;
        extraMerged++;
      }
    }
    const unknown = Object.keys(extra).filter((k) => !items.some((i) => i.id === k));
    if (unknown.length) console.error('[extra] 警告：这些编号不在清单里 → ' + unknown.join(','));
  }

  // ---- 3. 缩略图 + 编号水印 ----
  const thumbW = args.thumb;
  for (const it of items) {
    const outThumb = path.join(thumbDir, it.id + '.jpg');
    try {
      const base = await sharp(it.full)
        .resize({ width: thumbW, height: thumbW, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 86 })
        .toBuffer({ resolveWithObject: true });
      const label = Buffer.from(
        `<svg width="${base.info.width}" height="26">
           <rect x="0" y="0" width="${base.info.width}" height="26" fill="rgba(0,0,0,0.62)"/>
           <text x="7" y="18" font-family="Arial, Helvetica, sans-serif" font-size="15"
                 font-weight="700" fill="#ffffff">${it.id}</text>
         </svg>`
      );
      await sharp(base.data)
        .composite([{ input: label, top: 0, left: 0 }])
        .jpeg({ quality: 86 })
        .toFile(outThumb);
      it.thumbW = base.info.width;
      it.thumbH = base.info.height;
    } catch (e) {
      it.thumbW = 0; it.thumbH = 0;
    }
  }

  // ---- 4. index.csv ----
  const header = ['编号', 'A层结论', '理由', '作者', '目录', '文件', '宽', '高', '字节', 'sha256前16'];
  const lines = [header.join(',')];
  for (const it of items) {
    lines.push([it.id, it.verdict === 'pass' ? '通过待判定' : '淘汰', it.reason, it.author, it.authorDir, it.file, it.w, it.h, it.bytes, it.sha16].map(csvCell).join(','));
  }
  fs.writeFileSync(path.join(outDir, 'index.csv'), '\uFEFF' + lines.join('\r\n'), 'utf8');

  // ---- 5. contact sheet（分页） ----
  const cols = args.cols;
  const cell = 380;
  const pad = 10;
  const passItems = items.filter((i) => i.verdict === 'pass');
  const sheets = [];
  for (let i = 0; i < items.length; i += args.perSheet) sheets.push(items.slice(i, i + args.perSheet));
  for (let s = 0; s < sheets.length; s++) {
    const group = sheets[s];
    const rows = Math.ceil(group.length / cols);
    const W = cols * (cell + pad) + pad;
    const H = rows * (cell + pad + 26) + pad;
    const comps = [];
    for (let k = 0; k < group.length; k++) {
      const it = group[k];
      const r = Math.floor(k / cols);
      const c = k % cols;
      const left = pad + c * (cell + pad);
      const top = pad + r * (cell + pad + 26);
      if (!it.thumbW) continue;
      let buf;
      try {
        buf = await sharp(path.join(thumbDir, it.id + '.jpg'))
          .resize({ width: cell, height: cell, fit: 'contain', background: '#111111' })
          .toBuffer();
      } catch (e) { continue; }
      const meta = await sharp(buf).metadata();
      comps.push({
        input: buf,
        left: left + Math.round((cell - meta.width) / 2),
        top: top + 26 + Math.round((cell - meta.height) / 2),
      });
      const stats = `${it.w}x${it.h}  ${it.verdict === 'pass' ? 'PASS' : 'X'}`;
      const bar = Buffer.from(
        `<svg width="${cell}" height="26">
           <rect x="0" y="0" width="${cell}" height="26" fill="${it.verdict === 'pass' ? '#1b1b1b' : '#3a1010'}"/>
           <text x="5" y="18" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700"
                 fill="${it.verdict === 'pass' ? '#ffffff' : '#ff8a8a'}">${it.id}  ${stats}</text>
         </svg>`
      );
      comps.push({ input: bar, left, top });
    }
    const outJpg = path.join(outDir, 'contact_' + (s + 1) + '.jpg');
    await sharp({ create: { width: W, height: H, channels: 3, background: '#0b0b0b' } })
      .composite(comps)
      .jpeg({ quality: 84 })
      .toFile(outJpg);
  }

  // ---- 6. sheet.html ----
  const data = items.map((it) => ({
    id: it.id, author: it.author, dir: it.authorDir, file: it.file,
    w: it.w, h: it.h, bytes: it.bytes,
    verdict: it.verdict, reason: it.reason,
    thumb: 'thumbs/' + it.id + '.jpg',
  }));
  const title = path.basename(path.dirname(root)) + ' · 例图去留判定';
  const html = buildHtml(title, data, passItems.length, items.length, cols);
  fs.writeFileSync(path.join(outDir, 'sheet.html'), html, 'utf8');

  // ---- 7. 汇总 ----
  const rejected = items.filter((i) => i.verdict !== 'pass');
  console.log(JSON.stringify({
    root,
    outDir,
    total: items.length,
    pass: passItems.length,
    rejected: rejected.length,
    extraMerged,
    sheets: sheets.length,
    rejectedByReason: rejected.reduce((acc, r) => {
      const k = r.reason.split('/')[0] || 'other';
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {}),
    check: items.length === passItems.length + rejected.length ? 'coverage-ok' : 'coverage-FAIL',
  }, null, 2));
}

function buildHtml(title, data, passCount, total, cols) {
  const json = JSON.stringify(data);
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>
  :root{--bg:#101114;--card:#191b20;--line:#2a2d35;--txt:#e8e9ec;--dim:#8b909b;
        --keep:#2f9e5a;--drop:#c0392b;--doubt:#c9a227;}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--txt);font:14px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif}
  header{position:sticky;top:0;z-index:9;background:rgba(16,17,20,.96);border-bottom:1px solid var(--line);
         padding:12px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;backdrop-filter:blur(8px)}
  h1{font-size:15px;margin:0;font-weight:600;letter-spacing:.3px}
  .stat{color:var(--dim);font-size:13px}
  .stat b{color:var(--txt)}
  .spacer{flex:1}
  button{background:#23262e;color:var(--txt);border:1px solid var(--line);border-radius:7px;
         padding:7px 13px;font-size:13px;cursor:pointer;font-family:inherit}
  button:hover{background:#2c303a}
  button.primary{background:#2f6fd0;border-color:#2f6fd0}
  button.primary:hover{background:#3a7ee0}
  .hint{width:100%;color:var(--dim);font-size:12px}
  main{padding:16px 18px 80px;display:grid;gap:12px;
        grid-template-columns:repeat(auto-fill,minmax(${Math.floor(1000 / cols)}px,1fr))}
  .card{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;cursor:pointer;
        transition:border-color .12s, transform .12s;position:relative}
  .card:hover{transform:translateY(-2px)}
  .card img{display:block;width:100%;height:auto;background:#0b0b0b}
  .meta{padding:7px 9px;font-size:12px;color:var(--dim);display:flex;justify-content:space-between;gap:8px}
  .meta b{color:var(--txt);font-size:13px}
  .tag{position:absolute;top:8px;right:8px;padding:2px 7px;border-radius:5px;font-size:11px;font-weight:700;
        letter-spacing:.4px}
  .card[data-s="keep"] .tag{background:var(--keep);color:#fff}
  .card[data-s="drop"] .tag{background:var(--drop);color:#fff}
  .card[data-s="doubt"] .tag{background:var(--doubt);color:#241d00}
  .card[data-s="drop"]{opacity:.42;border-color:#5a2020}
  .card[data-s="doubt"]{border-color:#7a6220}
  .card.rejected{outline:1px dashed #6b3030}
  .reason{padding:0 9px 8px;font-size:11px;color:#e08a8a}
  footer{position:fixed;bottom:0;left:0;right:0;background:rgba(16,17,20,.96);border-top:1px solid var(--line);
          padding:9px 18px;font-size:12px;color:var(--dim);display:flex;gap:16px;align-items:center}
</style>
</head>
<body>
<header>
  <h1>${title}</h1>
  <span class="stat">共 <b id="cTotal">${total}</b> 张 · A层通过 <b id="cPass">${passCount}</b> · 保留 <b id="cKeep">0</b> · 去掉 <b id="cDrop">0</b> · 存疑 <b id="cDoubt">0</b></span>
  <span class="spacer"></span>
  <button id="btnAllKeep">全部保留</button>
  <button id="btnAllPass">通过项全保留</button>
  <button class="primary" id="btnExport">导出 user-picks.json</button>
  <span class="hint">点卡片切换：保留 → 去掉 → 存疑。默认全部保留，只需点掉不要的。A 层淘汰项标红框，点开可强制保留（会记 forced）。</span>
</header>
<main id="grid"></main>
<footer>
  <span>导出后把 user-picks.json 放回 review 目录，智能体只按它分组，不再改动。</span>
</footer>
<script>
const DATA = ${json};
const KEY = 'review:' + location.pathname;
let state = {};
try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
const ORDER = ['keep', 'drop', 'doubt'];
const LABEL = { keep: '保留', drop: '去掉', doubt: '存疑' };

const grid = document.getElementById('grid');
const frag = document.createDocumentFragment();
DATA.forEach(d => {
  const card = document.createElement('div');
  card.className = 'card' + (d.verdict !== 'pass' ? ' rejected' : '');
  card.dataset.id = d.id;
  const init = d.verdict === 'pass' ? 'keep' : 'drop';
  card.dataset.s = state[d.id] || init;
  card.innerHTML =
    '<img loading="lazy" src="' + d.thumb + '" alt="' + d.id + '">' +
    '<span class="tag"></span>' +
    '<div class="meta"><span><b>' + d.id + '</b> ' + d.author + '</span><span>' + d.w + '×' + d.h + '</span></div>' +
    (d.reason ? '<div class="reason">A层：' + d.reason + '</div>' : '');
  card.addEventListener('click', () => {
    const cur = card.dataset.s;
    const next = ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length];
    card.dataset.s = next;
    state[d.id] = next;
    localStorage.setItem(KEY, JSON.stringify(state));
    render();
  });
  frag.appendChild(card);
});
grid.appendChild(frag);

function render() {
  let keep = 0, drop = 0, doubt = 0;
  document.querySelectorAll('.card').forEach(c => {
    const s = c.dataset.s;
    c.querySelector('.tag').textContent = LABEL[s];
    if (s === 'keep') keep++; else if (s === 'drop') drop++; else doubt++;
  });
  document.getElementById('cKeep').textContent = keep;
  document.getElementById('cDrop').textContent = drop;
  document.getElementById('cDoubt').textContent = doubt;
}
document.getElementById('btnAllKeep').onclick = () => {
  document.querySelectorAll('.card').forEach(c => { c.dataset.s = 'keep'; state[c.dataset.id] = 'keep'; });
  localStorage.setItem(KEY, JSON.stringify(state)); render();
};
document.getElementById('btnAllPass').onclick = () => {
  document.querySelectorAll('.card').forEach(c => {
    const d = DATA.find(x => x.id === c.dataset.id);
    const s = d.verdict === 'pass' ? 'keep' : 'drop';
    c.dataset.s = s; state[c.dataset.id] = s;
  });
  localStorage.setItem(KEY, JSON.stringify(state)); render();
};
document.getElementById('btnExport').onclick = () => {
  const out = {};
  const now = new Date().toISOString();
  document.querySelectorAll('.card').forEach(c => {
    const id = c.dataset.id;
    const d = DATA.find(x => x.id === id);
    const s = c.dataset.s;
    const rec = { keep: s === 'keep', state: s, by: 'user', at: now };
    if (s === 'keep' && d.verdict !== 'pass') rec.forced = true;
    out[id] = rec;
  });
  const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'user-picks.json';
  a.click();
};
render();
</script>
</body>
</html>`;
}

main().catch((e) => {
  console.error('ERROR:', e.message);
  process.exit(1);
});
