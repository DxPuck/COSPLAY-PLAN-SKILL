#!/usr/bin/env node
/**
 * fetch-images.js —— 批量下载 + 校验 + 去重 + 登记来源清单
 * 用法：node scripts/fetch-images.js urls.json ./素材/raw
 *
 * urls.json: [{ "url": "...", "group": "G1", "file": "g1_a", "site": "小红书", "note": "原皮 白天" }]
 * 输出：<dir>/<file>.jpg + <dir>/来源清单.json
 *
 * 规则见 references/capture-images.md：三关校验（能解码/尺寸有效/体积合理）、webp 转 jpg、sha256 去重。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// sharp 可能在 skill 目录没装，回退到当前工作目录的 node_modules
let sharp = null;
for (const p of ['sharp', path.join(process.cwd(), 'node_modules', 'sharp')]) {
  try { sharp = require(p); break; } catch { /* 继续尝试 */ }
}

const [, , listPath, outDir] = process.argv;
if (!listPath || !outDir) {
  console.error('用法：node scripts/fetch-images.js urls.json ./素材/raw');
  process.exit(1);
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';
const MIN_W = 400, MIN_BYTES = 30 * 1024, MAX_BYTES = 8 * 1024 * 1024;

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function download(url, referer) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, ...(referer ? { Referer: referer } : {}) },
        redirect: 'follow',
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const type = res.headers.get('content-type') || '';
      if (!/image|octet-stream/.test(type)) throw new Error('非图片响应：' + type);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(3000 * attempt); // 429/超时退避
    }
  }
}

(async () => {
  const list = JSON.parse(fs.readFileSync(path.resolve(listPath), 'utf8'));
  fs.mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, '来源清单.json');
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : [];
  const seen = new Set(manifest.map(m => m.sha256).filter(Boolean));

  let ok = 0, fail = 0;
  for (const item of list) {
    const name = (item.file || path.basename(item.url).replace(/\.[^.]+$/, '')) + '.jpg';
    const out = path.join(outDir, name);
    try {
      const buf = await download(item.url, item.referer);
      if (buf.length < MIN_BYTES) throw new Error(`体积过小 ${buf.length}B（疑似占位图）`);
      if (buf.length > MAX_BYTES) throw new Error(`体积过大 ${buf.length}B`);

      let width = 0, height = 0, data = buf;
      if (sharp) {
        const meta = await sharp(buf).metadata();
        width = meta.width; height = meta.height;
        if (!width || !height) throw new Error('无法解码');
        if (width < MIN_W) throw new Error(`宽度过小 ${width}px`);
        if (width === height) throw new Error('1:1 方图（多为头像/立绘）');
        // 统一转 jpg，长边超 3000 缩小
        let pipe = sharp(buf).rotate();
        if (Math.max(width, height) > 3000) {
          pipe = pipe.resize({
            width: width >= height ? 3000 : null,
            height: height > width ? 3000 : null,
            fit: 'inside',
          });
        }
        data = await pipe.jpeg({ quality: 92 }).toBuffer();
      } else {
        console.warn('未安装 sharp，跳过尺寸校验与转码（建议 npm i sharp）');
      }

      const sha = crypto.createHash('sha256').update(data).digest('hex');
      if (seen.has(sha)) throw new Error('重复图（sha256 命中）');
      seen.add(sha);
      fs.writeFileSync(out, data);

      manifest.push({
        file: name, group: item.group || '', url: item.url, page: item.page || '',
        site: item.site || '', title: item.title || '', author: item.author || '',
        width, height, sha256: sha,
        fetchedAt: new Date().toISOString(),
        keep: true, note: item.note || '',
      });
      ok++;
      console.log(`OK   ${name}  ${width}x${height}  ${(data.length / 1024).toFixed(0)}KB`);
    } catch (e) {
      fail++;
      console.log(`FAIL ${name}  ${e.message}`);
      manifest.push({
        file: name, group: item.group || '', url: item.url, site: item.site || '',
        keep: false, note: '抓取失败：' + e.message,
        fetchedAt: new Date().toISOString(),
      });
    }
  }

  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`\n完成：成功 ${ok}，失败 ${fail}，清单 ${manifestPath}`);
})();
