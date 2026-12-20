#!/usr/bin/env node
/**
 * exposure-calc.js —— COS 拍摄打光模拟器  v2.3
 *
 * 三条口径（与 references/lighting-data.md 一致）：
 *   1. 闪光走 GN 公式：GN_eff = GN × 2^(−loss/2)，功率 = [N·d ÷ GN_eff]²
 *   2. 常亮走照度模型（§9.5）：E = E1m × 透过率 ÷ d²，EV100 = log2(E × 0.4)
 *   3. 功率必须 ≥ 该灯最低档（§4.1）：算出来更低就截断，并报"还需再降几档"，
 *      绝不许输出 1/128、1/256 这种灯具上不存在的档位。
 *
 * 用法：node scripts/exposure-calc.js config.json
 *       node scripts/exposure-calc.js            （跑内置示例）
 *
 * 每盏灯可选字段：
 *   type       'flash'（默认）| 'led'
 *   role       'key' | 'fill' | 'rim' | 'bg'
 *   modifier   见 MODIFIER_LOSS / MODIFIER_TRANSMIT 的键名
 *   distance   灯到人距离（米）
 *   ratioStops 相对主光低几档（非主光用）
 *   minStop    最低功率档，写 "1/64" / "1/128" / 小数；默认取 DEFAULT_MIN
 *   watts      常亮灯的瓦数（默认 100）
 *   e1m        直接给 1m 照度（lux），给了就忽略 watts 估算
 */
const fs = require('fs');
const path = require('path');

const STOPS = [1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32, 1 / 64, 1 / 128, 1 / 256];
const LABEL = {
  1: '1/1', 0.5: '1/2', 0.25: '1/4', 0.125: '1/8', 0.0625: '1/16',
  0.03125: '1/32', 0.015625: '1/64', 0.0078125: '1/128', 0.00390625: '1/256',
};

// 600Ws 一体灯（神牛 DP 系列）最低档就是 1/64；外拍灯多为 1/256。按型号传 minStop。
const DEFAULT_MIN = 1 / 64;

// 附件损耗（EV，闪光用），与 lighting-data.md 第 3 节一致
const MODIFIER_LOSS = {
  bare: 0, 'standard-reflector': 0,
  'umbrella-silver': 0.75, 'umbrella-white': 1.25,
  'softbox-single': 1.5, 'softbox-double': 2.25, 'softbox-strip': 1.5, lantern: 1.0,
  'grid-20': 1.2, 'grid-40': 0.75, 'gel-cto': 0.5, 'softbox-grid': 0.5,
};

// 附件透过率（常亮用），与 lighting-data.md §9.5 一致
const MODIFIER_TRANSMIT = {
  bare: 1.0, 'standard-reflector': 1.0,
  'umbrella-silver': 0.45, 'umbrella-white': 0.40,
  'softbox-single': 0.30, 'softbox-double': 0.22, 'softbox-strip': 0.30, lantern: 0.40,
  'grid-20': 0.28, 'grid-40': 0.30, 'gel-cto': 0.45, 'softbox-grid': 0.28,
};

const LED_E1M_PER_100W = 10000; // 100W COB 裸灯 1m 照度中值

const parseShutter = s => {
  if (typeof s === 'number') return s;
  const [a, b] = String(s).split('/').map(Number);
  return b ? a / b : a;
};
const parseStop = s => {
  if (s == null) return null;
  if (typeof s === 'number') return s;
  const [a, b] = String(s).trim().split('/').map(Number);
  return b ? a / b : a;
};
const ev100 = (n, t) => Math.log2((n * n) / t);
const luxToEV = lux => Math.log2(lux * 0.4);
const evToLux = ev => Math.pow(2, ev) / 0.4;
const stopLabel = p => LABEL[p] || `1/${Math.round(1 / p)}`;

const nearestStop = p => {
  let best = STOPS[0], bestErr = Infinity;
  for (const s of STOPS) {
    const err = Math.abs(Math.log2(p / s));
    if (err < bestErr) { bestErr = err; best = s; }
  }
  return { stop: best, offStops: Math.log2(best / p) };
};

// 核心：按灯具最低档截断
function clampStop(p, minStop) {
  if (p < minStop) {
    return { stop: minStop, clamped: true, extraStops: Math.log2(minStop / p) };
  }
  const n = nearestStop(p);
  return { stop: n.stop, clamped: false, offStops: n.offStops };
}

function ledLux(lamp) {
  const tr = lamp.transmit != null ? lamp.transmit : (MODIFIER_TRANSMIT[lamp.modifier] ?? 1);
  const base = lamp.e1m != null ? lamp.e1m : LED_E1M_PER_100W * ((lamp.watts || 100) / 100);
  return base * tr / (lamp.distance * lamp.distance);
}

function calc(cfg) {
  const cam = cfg.camera;
  const iso = cam.iso || 100;
  const t = parseShutter(cam.shutter);
  const nd = cam.nd || 0;
  const evCam = ev100(cam.aperture, t);
  const evAmb = cfg.ambientEV;
  const plunge = evCam + nd - evAmb - Math.log2(iso / 100);
  const target = cfg.targetPlunge;
  const syncT = parseShutter(cam.syncSpeed || '1/200');
  const lines = [];
  const warn = [];
  const outdoor = (cfg.scene || 'indoor') === 'outdoor';
  const lamps = cfg.flashes || [];

  lines.push(`环境　EV_cam ${evCam.toFixed(2)} + ND${nd} − 环境 ${evAmb} − ISO${iso}修正 ${Math.log2(iso / 100).toFixed(2)} = 压暗 ${plunge.toFixed(2)} 档` +
    (target != null ? `（目标 ${target} 档，差 ${(plunge - target).toFixed(2)}）` : ''));

  if (target != null && target > 0 && plunge < target - 0.34 && nd === 0) {
    const need = target - plunge;
    warn.push(`压暗不足 ${need.toFixed(1)} 档且未配 ND：这组的 ND 是【必需器材】，不是"压不住再加"。加 ND${need <= 1 ? '2' : need <= 2 ? '4' : '8'} 并入器材表`);
  }

  // ---- 室外：只给分工与相对档差 ----
  if (outdoor) {
    lamps.forEach(f => {
      const rel = f.ratioStops != null && f.role !== 'key'
        ? `比主光低 ${f.ratioStops} 档（相对）`
        : (f.role === 'key' ? '基准光（相对 0）' : '与主光同档（相对）');
      const pos = f.angle ? `${f.angle}｜${f.distance ? f.distance + 'm' : ''}｜` : '';
      lines.push(`${roleCN(f.role)}　${pos}${f.name}：${rel}｜绝对功率不预设，到场定档`);
    });
    warn.push('室外不预设 1/n 功率：先定相机参数与环境压档，再 TTL 试拍转手动记档（lighting-data.md §11）');
    finish();
    return lines.join('\n');
  }

  // ---- 室内 ----
  const key = lamps.find(f => f.role === 'key') || lamps[0];
  let keyPower = null;

  if (key && key.type === 'led') {
    const lux = ledLux(key);
    const evLed = luxToEV(lux);
    const needEV100 = ev100(cam.aperture, t) - Math.log2(iso / 100);
    const gap = evLed - needEV100;
    // 反过来：按这盏灯的照度，最多能收到多少光圈
    const maxN = Math.sqrt(Math.pow(2, evLed) * t * (iso / 100));
    lines.push(`主光　${key.name}（常亮 ${key.watts || 100}W｜${key.modifier || 'bare'}）→ ${key.distance}m 处 ${Math.round(lux)} lux ≈ EV100 ${evLed.toFixed(2)}；当前 ISO${iso}·${cam.shutter}s 最多支撑 f/${maxN.toFixed(1)}（你现在写 f/${cam.aperture}，差 ${gap.toFixed(1)} 档）`);
    if (gap < -0.34) {
      warn.push(`常亮主光不足 ${(-gap).toFixed(1)} 档：拉近到 ${(key.distance / Math.pow(2, -gap / 2)).toFixed(1)}m 内、开大光圈到 f/${maxN.toFixed(1)}、提 ISO 到 ${Math.round(iso * Math.pow(2, -gap))}，或换闪光主光（600Ws 在 f/5.6 无压力）`);
    } else if (gap > 1) {
      warn.push(`常亮主光富余 ${gap.toFixed(1)} 档：降功率、加双层柔光或拉远，别把脸打过`);
    }
    keyPower = null;
  } else if (key) {
    const loss = MODIFIER_LOSS[key.modifier] ?? 0;
    const gnEff = key.gn * Math.pow(2, -loss / 2);
    const need = cam.aperture * key.distance;
    keyPower = Math.pow(need / gnEff, 2);
    const n = clampStop(keyPower, parseStop(key.minStop) ?? DEFAULT_MIN);
    if (n.clamped) {
      lines.push(`主光　${key.name}：附件 −${loss}EV → 有效 GN ${gnEff.toFixed(1)} → ${key.distance}m 处照亮 f/${cam.aperture} 需低于最低档（理论 ${keyPower.toFixed(4)}）→ 取最低档 ${stopLabel(n.stop)}，仍需再降 ${n.extraStops.toFixed(1)} 档`);
      warn.push(`主光已触底 ${stopLabel(n.stop)}，还剩 ${n.extraStops.toFixed(1)} 档降不下来：加双层柔光（−1）/ 拉远到 ${(key.distance * Math.pow(2, n.extraStops / 2)).toFixed(1)}m / 灯头加 ND 胶 / 换小功率灯`);
    } else {
      lines.push(`主光　${key.name}：附件 −${loss}EV → 有效 GN ${gnEff.toFixed(1)} → ${key.distance}m 处照亮 f/${cam.aperture} 需 ${stopLabel(n.stop)}（理论 ${keyPower.toFixed(3)}，偏差 ${n.offStops >= 0 ? '+' : ''}${n.offStops.toFixed(2)} 档，正=实际更亮）`);
    }
    if (keyPower > 1) warn.push('主光功率不足（需超过 1/1）：拉近灯距、换更大 GN 灯、或开大光圈');
  }

  // 其余灯
  lamps.filter(f => f !== key).forEach(f => {
    if (f.type === 'led') {
      const lux = ledLux(f);
      const evLed = luxToEV(lux);
      const needEV100 = ev100(cam.aperture, t) - Math.log2(iso / 100);
      lines.push(`${roleCN(f.role)}　${f.name}（常亮 ${f.watts || 100}W｜${f.modifier || 'bare'}）→ ${f.distance}m 处 ${Math.round(lux)} lux ≈ EV100 ${evLed.toFixed(2)}（当前机位差 ${(evLed - needEV100).toFixed(1)} 档，常亮补光按此判强弱即可）`);
      return;
    }
    const loss = MODIFIER_LOSS[f.modifier] ?? 0;
    let p;
    if (f.ratioStops != null && keyPower != null) {
      p = keyPower * Math.pow(2, -f.ratioStops);
    } else if (f.gn) {
      const gnEff = f.gn * Math.pow(2, -loss / 2);
      p = Math.pow((cam.aperture * f.distance) / gnEff, 2);
    } else {
      lines.push(`${roleCN(f.role)}　${f.name}：缺 gn 与 ratioStops，跳过`);
      return;
    }
    const minStop = parseStop(f.minStop) ?? DEFAULT_MIN;
    const n = clampStop(p, minStop);
    const ratio = keyPower ? `，比主光低 ${(-Math.log2(p / keyPower)).toFixed(1)} 档` : '';
    if (n.clamped) {
      lines.push(`${roleCN(f.role)}　${f.name}：附件 −${loss}EV${ratio} → 理论 ${p.toFixed(4)} 低于最低档 → 取 ${stopLabel(n.stop)} + 再降 ${n.extraStops.toFixed(1)} 档（双层柔光/拉远/ND 胶）`);
      warn.push(`${f.name} 已触底 ${stopLabel(n.stop)}：写"${stopLabel(n.stop)} + 双层柔光"这类物理降光，不许写比 ${stopLabel(n.stop)} 更小的档`);
    } else {
      lines.push(`${roleCN(f.role)}　${f.name}：附件 −${loss}EV${ratio} → ${stopLabel(n.stop)}`);
    }
  });

  finish();

  function finish() {
    if (t < syncT) {
      const overshoot = Math.log2(syncT / t);
      warn.push(`快门 ${cam.shutter} 快于同步 ${cam.syncSpeed}：进入 HSS，额外损失约 ${(1.5 + overshoot * 0.5).toFixed(1)} 档，或改用 ND 压环境`);
    }
    if (target != null && Math.abs(plunge - target) > 0.34) {
      warn.push(`压暗 ${plunge.toFixed(2)} 档与目标 ${target} 档不符：调光圈 ±1/3~2/3 档，或换 ND 档位`);
    }
    lines.push(`相机　ISO${iso} · f/${cam.aperture} · ${cam.shutter}s${nd ? ` · ND${nd}档` : ''}`);
    if (warn.length) lines.push('提示　' + warn.map((w, i) => `${i + 1}) ${w}`).join('　'));
  }

  return lines.join('\n');
}

function roleCN(role) {
  return role === 'rim' ? '轮廓' : role === 'fill' ? '辅光' : role === 'bg' ? '背景' : '灯光';
}

const file = process.argv[2];
const cfg = file
  ? JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'))
  : {
      scene: 'indoor',
      ambientEV: 12,
      targetPlunge: 0,
      camera: { aperture: 5.6, shutter: '1/100', iso: 200, nd: 0, syncSpeed: '1/200' },
      flashes: [
        { name: '主光·长条箱', type: 'led', watts: 100, modifier: 'softbox-strip', distance: 3, role: 'key' },
        { name: '背景·金贝', type: 'led', watts: 150, modifier: 'standard-reflector', distance: 1.5, role: 'bg' },
        { name: '轮廓·闪', type: 'flash', gn: 106, modifier: 'grid-20', distance: 2.2, role: 'rim', ratioStops: 2, minStop: '1/64' },
      ],
    };

console.log(calc(cfg));
