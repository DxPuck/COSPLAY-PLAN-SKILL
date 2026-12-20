#!/usr/bin/env node
/**
 * exposure-calc.js —— COS 拍摄打光模拟器
 * 输入场景环境亮度与器材，输出每盏灯的功率档、相机参数、压暗档数与警告。
 *
 * 用法：node scripts/exposure-calc.js config.json
 * 也可直接 node scripts/exposure-calc.js  （用内置示例跑一遍）
 *
 * 数据口径见 references/lighting-data.md：EV = log2(N²/t)，GN = N×d，
 * 有效 GN 随附件损耗按 2^(-loss/2) 衰减，功率按 1/1…1/128 取最近档。
 */
const fs = require('fs');
const path = require('path');

const STOPS = [1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32, 1 / 64, 1 / 128];
const LABEL = { 1: '1/1', 0.5: '1/2', 0.25: '1/4', 0.125: '1/8', 0.0625: '1/16', 0.03125: '1/32', 0.015625: '1/64', 0.0078125: '1/128' };

// 附件损耗（EV），与 references/lighting-data.md 第 3 节一致
const LOSS = {
  bare: 0, 'standard-reflector': 0,
  'umbrella-silver': 0.75, 'umbrella-white': 1.25,
  'softbox-single': 1.5, 'softbox-double': 2.25, 'lantern': 1.0,
  'grid-20': 1.2, 'grid-40': 0.75, 'gel-cto': 0.5, 'softbox-grid': 0.5,
};

const parseShutter = s => {
  if (typeof s === 'number') return s;
  const [a, b] = String(s).split('/').map(Number);
  return b ? a / b : a;
};
const ev100 = (n, t) => Math.log2((n * n) / t);
const nearestStop = p => {
  let best = STOPS[0], bestErr = Infinity;
  for (const s of STOPS) {
    const err = Math.abs(Math.log2(p / s));
    if (err < bestErr) { bestErr = err; best = s; }
  }
  return { stop: best, offStops: Math.log2(best / p) }; // offStops>0 表示实际功率高于所需
};

function calc(cfg) {
  const cam = cfg.camera;
  const iso = cam.iso || 100;
  const t = parseShutter(cam.shutter);
  const nd = cam.nd || 0;
  const evCam = ev100(cam.aperture, t);
  const evAmb = cfg.ambientEV;
  // ISO 不为 100 时环境等效 EV 需修正：灵敏度提高 1 档 → 环境相对更亮 1 档
  const plunge = evCam + nd - evAmb - Math.log2(iso / 100);
  const target = cfg.targetPlunge;
  const syncT = parseShutter(cam.syncSpeed || '1/200');
  const lines = [];
  const warn = [];

  lines.push(`环境　EV_cam ${evCam.toFixed(2)} + ND${nd} − 环境 ${evAmb} = 压暗 ${plunge.toFixed(2)} 档` +
    (target != null ? `（目标 ${target} 档，差 ${(plunge - target).toFixed(2)}）` : ''));

  // 主光：按 GN 公式反解（仅室内）
  const key = (cfg.flashes || []).find(f => f.role === 'key') || (cfg.flashes || [])[0];
  let keyPower = null;
  const outdoor = (cfg.scene || 'indoor') === 'outdoor';

  if (outdoor) {
    // 室外：不给绝对功率，只给分工与相对档差
    (cfg.flashes || []).forEach(f => {
      const roleName = f.role === 'rim' ? '轮廓' : f.role === 'fill' ? '辅光' : '灯光';
      const rel = f.ratioStops != null && f.role !== 'key'
        ? `比主光低 ${f.ratioStops} 档（相对）`
        : (f.role === 'key' ? '基准光（相对 0）' : '与主光同档（相对）');
      lines.push(`${roleName}　${f.name}：${rel}｜绝对功率不预设，到场定档`);
    });
    warn.push('室外场景不预设 1/n 功率：先把相机参数与环境压档定死，再 TTL 试拍转手动记档（见 lighting-data.md §11）');
  } else if (key) {
    const loss = LOSS[key.modifier] ?? 0;
    const gnEff = key.gn * Math.pow(2, -loss / 2);
    const need = cam.aperture * key.distance;
    keyPower = Math.pow(need / gnEff, 2);
    const n = nearestStop(keyPower);
    lines.push(`主光　${key.name}：附件 −${loss}EV → 有效 GN ${gnEff.toFixed(1)} → ${key.distance}m 处照亮 f/${cam.aperture} 需 ${LABEL[n.stop]}（理论 ${keyPower.toFixed(3)}，实拍偏差 ${n.offStops >= 0 ? '+' : ''}${n.offStops.toFixed(2)} 档，正=实际更亮）`);
    if (keyPower > 1) warn.push('主光功率不足：拉近灯距、换更大 GN 灯、或开大光圈/降 ND');
    if (keyPower < 1 / 128) warn.push('主光功率过剩：加双层柔光、拉远、或降 ISO');
  }

  // 其余灯：按与主光的档差推，或独立按 GN 算（仅室内）
  if (!outdoor) (cfg.flashes || []).filter(f => f !== key).forEach(f => {
    const loss = LOSS[f.modifier] ?? 0;
    let p;
    if (f.ratioStops != null && keyPower != null) {
      p = keyPower * Math.pow(2, -f.ratioStops);
    } else {
      const gnEff = f.gn * Math.pow(2, -loss / 2);
      p = Math.pow((cam.aperture * f.distance) / gnEff, 2);
    }
    const n = nearestStop(p);
    const ratio = keyPower ? `，比主光低 ${(-Math.log2(p / keyPower)).toFixed(1)} 档` : '';
    lines.push(`${f.role === 'rim' ? '轮廓' : f.role === 'fill' ? '辅光' : '灯光'}　${f.name}：附件 −${loss}EV${ratio} → ${LABEL[n.stop]}`);
  });

  // 同步与 HSS
  if (t < syncT) {
    const overshoot = Math.log2(syncT / t);
    warn.push(`快门 ${cam.shutter} 快于同步 ${cam.syncSpeed}：进入 HSS，额外损失约 ${(1.5 + overshoot * 0.5).toFixed(1)} 档，功率需上调约 2 档，或改用 ND 压环境`);
  }
  if (target != null && Math.abs(plunge - target) > 0.34) {
    warn.push(`压暗 ${plunge.toFixed(2)} 档与目标 ${target} 档不符：调光圈 ±1/3~2/3 档，或换 ND 档位`);
  }

  lines.push(`相机　ISO${iso} · f/${cam.aperture} · ${cam.shutter}s${nd ? ` · ND${nd}档` : ''}`);
  if (warn.length) lines.push('提示　' + warn.map((w, i) => `${i + 1}) ${w}`).join('　'));
  return lines.join('\n');
}

const file = process.argv[2];
const cfg = file
  ? JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
  : {
      ambientEV: 15,
      targetPlunge: 2,
      camera: { aperture: 8, shutter: '1/200', iso: 100, nd: 3, syncSpeed: '1/200' },
      flashes: [
        { name: '主光', gn: 60, distance: 2.5, modifier: 'softbox-single', role: 'key' },
        { name: '轮廓', gn: 60, distance: 2.2, modifier: 'grid-20', role: 'rim', ratioStops: 2 },
      ],
    };

console.log(calc(cfg));
