// 同图检测（跨尺寸 / 跨压缩）：8×8 均值哈希，两两汉明距离 <= 阈值（默认 8）即报，d=0 是同图。
//
// 用法：
//   node scripts/dup-scan.js <list.json> [图库根] [阈值]
//
// list.json 两种写法都吃：
//   [{ "tag": "例图", "f": "笔记3/u3_1.jpg" }, ...]   // f 相对「图库根」
//   ["笔记3/u3_1.jpg", ...]                            // 纯路径数组，tag 记为 "-"
// f 写绝对路径也认，此时「图库根」可省略。图库根默认取 list.json 所在目录。
//
// 判读：d=0 是同一张图（必须清掉，`§8.2` 的「同一张图不能出现在两处」就靠它查）；
//       d<=6 多为同人同场景连拍，可用但别当两张不同的动作；
//       d=7–8 只是构图接近，正常保留。

const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const listPath = process.argv[2];
if (!listPath) {
  console.error("usage: node dup-scan.js <list.json> [图库根] [阈值]");
  process.exit(1);
}
const ROOT = process.argv[3] ? path.resolve(process.argv[3]) : path.dirname(path.resolve(listPath));
const THRESH = Number(process.argv[4] || 8);

async function ahash(abs) {
  const { data } = await sharp(abs).greyscale().resize(8, 8, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
  const avg = data.reduce((a, b) => a + b, 0) / data.length;
  let bits = "";
  for (const v of data) bits += v > avg ? "1" : "0";
  return bits;
}
const dist = (a, b) => [...a].reduce((s, c, i) => s + (c !== b[i] ? 1 : 0), 0);

(async () => {
  const raw = JSON.parse(fs.readFileSync(listPath, "utf8"));
  const list = raw.map((it) => (typeof it === "string" ? { tag: "-", f: it } : { tag: it.tag || "-", f: it.f }));
  const hs = [];
  for (const it of list) {
    const abs = path.isAbsolute(it.f) ? it.f : path.join(ROOT, it.f);
    if (!fs.existsSync(abs)) { console.log("MISS " + it.f); continue; }
    hs.push({ ...it, h: await ahash(abs) });
  }
  let dup = 0;
  for (let i = 0; i < hs.length; i++) {
    for (let j = i + 1; j < hs.length; j++) {
      const d = dist(hs[i].h, hs[j].h);
      if (d <= THRESH) { console.log(`DUP d=${d}  [${hs[i].tag}] ${hs[i].f}  ==  [${hs[j].tag}] ${hs[j].f}`); if (d === 0) dup++; }
    }
  }
  console.log(`scanned ${hs.length}  d=0: ${dup}  threshold: ${THRESH}`);
  if (dup) { console.log("!! 存在 d=0 同图，按 §8.2 必须清掉一处"); process.exitCode = 2; }
})();
