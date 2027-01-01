// 造型模块：花瓣 / 怪物 / 主角花朵 的矢量造型（florr.io 风格，非简单几何拼凑）
// 所有造型都按「面朝 -y（上）」绘制，描边深色、带高光与细节层次。
import type { Graphics } from '@seastar/liko';
import { PETALS, MONSTERS, TIER_META, tierIndex } from '../data/balance';
import type { PetalKind, MonsterKind, Tier } from '../data/balance';

export function hex(c: string): number {
  return parseInt(c.slice(1), 16);
}

/** 颜色明暗调整：f<1 变暗，f>1 变亮 */
export function shade(c: number, f: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 0xff) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 0xff) * f));
  const b = Math.min(255, Math.round((c & 0xff) * f));
  return (r << 16) | (g << 8) | b;
}

const INK = 0x141a1e;

/** 小眼睛（白底 + 瞳孔 + 高光） */
function eye(g: Graphics, x: number, y: number, rs: number, iris?: number): void {
  g.circle(x, y, rs).fill(0xf7fbfd).stroke({ color: INK, width: Math.max(1, rs * 0.22), alpha: 0.9 });
  if (iris) g.circle(x + rs * 0.12, y, rs * 0.6).fill(iris);
  g.circle(x + rs * 0.12, y, rs * 0.32).fill(INK);
  g.circle(x + rs * 0.3, y - rs * 0.38, rs * 0.22).fill(0xffffff);
}

// =====================================================================
// 花瓣：每种独立造型，绘制在原点附近、朝上（-y 为瓣尖），s 为基准尺寸
// =====================================================================
export function drawPetal(g: Graphics, kind: PetalKind, tier: Tier, s: number): void {
  g.clear();
  const c = hex(PETALS[kind].color);
  const tierC = hex(TIER_META[tier].color);
  const dark = shade(c, 0.5);
  const deep = shade(c, 0.32);
  const lite = shade(c, 1.32);

  switch (kind) {
    case 'tooth': {
      // 白牙：根部圆钝、尖端收细，带牙脊
      g.poly([-0.58 * s, 0.5 * s, -0.5 * s, -1.5 * s, -0.16 * s, -2.28 * s, 0.12 * s, -2.62 * s, 0.42 * s, -1.8 * s, 0.6 * s, 0.5 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.poly([-0.28 * s, 0.28 * s, -0.24 * s, -1.35 * s, 0.03 * s, -2.05 * s, 0.26 * s, -1.4 * s, 0.3 * s, 0.28 * s]).fill({ color: 0xffffff, alpha: 0.28 });
      g.moveTo(0.05 * s, -2.3 * s).lineTo(0.12 * s, 0.32 * s).stroke({ color: deep, width: 1.3, alpha: 0.55 });
      break;
    }
    case 'fang': {
      // 尖牙：弯月犬齿
      g.poly([-0.68 * s, 0.55 * s, -0.6 * s, -1.1 * s, -0.28 * s, -2.15 * s, 0.06 * s, -2.72 * s, 0.4 * s, -1.5 * s, 0.56 * s, 0.45 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.poly([-0.34 * s, 0.2 * s, -0.3 * s, -1.2 * s, -0.02 * s, -2.2 * s, 0.2 * s, -1.35 * s, 0.22 * s, 0.15 * s]).fill({ color: 0xffffff, alpha: 0.3 });
      g.moveTo(0.02 * s, -2.35 * s).lineTo(0.1 * s, 0.3 * s).stroke({ color: deep, width: 1.2, alpha: 0.6 });
      break;
    }
    case 'tire': {
      // 轮胎：胎面 + 胎纹 + 轮毂
      g.circle(0, -1.02 * s, 0.95 * s).fill(c).stroke({ color: deep, width: 2.5 });
      g.circle(0, -1.02 * s, 0.62 * s).fill(0x1a2126);
      g.circle(0, -1.02 * s, 0.68 * s).stroke({ color: lite, width: 2, alpha: 0.8 });
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI * 2) / 10;
        g.circle(Math.cos(a) * 0.8 * s, -1.02 * s + Math.sin(a) * 0.8 * s, 0.085 * s).fill(deep);
      }
      g.circle(0, -1.02 * s, 0.24 * s).fill(lite).stroke({ color: deep, width: 1.4 });
      break;
    }
    case 'rotor': {
      // 旋翼：四片桨叶 + 桨毂
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        const bx = Math.cos(a);
        const by = Math.sin(a);
        const px = -by;
        const py = bx;
        g.poly([
          -0.5 * s * bx + 0.3 * s * px, -0.92 * s - 0.5 * s * by + 0.3 * s * py,
          -0.5 * s * bx - 0.3 * s * px, -0.92 * s - 0.5 * s * by - 0.3 * s * py,
          -2.05 * s * bx - 0.14 * s * px, -0.92 * s - 2.05 * s * by - 0.14 * s * py,
          -2.05 * s * bx + 0.14 * s * px, -0.92 * s - 2.05 * s * by + 0.14 * s * py,
        ]).fill(c).stroke({ color: dark, width: 1.4 });
        g.circle(-1.85 * s * bx, -0.92 * s - 1.85 * s * by, 0.06 * s).fill(dark);
      }
      g.circle(0, -0.92 * s, 0.4 * s).fill(lite).stroke({ color: dark, width: 2 });
      g.circle(0, -0.92 * s, 0.15 * s).fill(deep);
      break;
    }
    case 'trash': {
      // 垃圾袋：扎口 + 褶皱 + 高光
      g.ellipse(0, -1.02 * s, 0.72 * s, 0.86 * s).fill(c).stroke({ color: deep, width: 2.2 });
      g.poly([-0.16 * s, -1.72 * s, 0.1 * s, -2.02 * s, 0.26 * s, -1.8 * s, 0.08 * s, -1.62 * s]).fill(deep);
      g.circle(0.08 * s, -1.86 * s, 0.1 * s).fill(deep);
      g.moveTo(-0.3 * s, -0.55 * s).quadraticCurveTo(-0.5 * s, -1.05 * s, -0.16 * s, -1.5 * s).stroke({ color: deep, width: 1.4, alpha: 0.6 });
      g.moveTo(0.36 * s, -0.5 * s).quadraticCurveTo(0.52 * s, -0.95 * s, 0.2 * s, -1.42 * s).stroke({ color: deep, width: 1.4, alpha: 0.6 });
      g.ellipse(-0.2 * s, -0.9 * s, 0.15 * s, 0.3 * s).fill({ color: 0xffffff, alpha: 0.2 });
      break;
    }
    case 'mandible': {
      // 大颚：带齿钩爪
      g.poly([-0.62 * s, 0.5 * s, -0.5 * s, -1.25 * s, -0.02 * s, -2.55 * s, 0.52 * s, -1.35 * s, 0.6 * s, 0.4 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.poly([-0.3 * s, -0.2 * s, -0.24 * s, -1.4 * s, 0.1 * s, -2.1 * s, 0.3 * s, -1.3 * s, 0.28 * s, -0.1 * s]).fill(deep);
      for (const [ty, tw] of [[-1.9 * s, 0.16 * s], [-1.55 * s, 0.14 * s], [-1.2 * s, 0.12 * s]] as const) {
        g.poly([-0.18 * s, ty, -0.34 * s, ty + tw, -0.12 * s, ty + tw * 0.7]).fill(c);
      }
      g.ellipse(-0.24 * s, -0.75 * s, 0.1 * s, 0.4 * s).fill({ color: 0xffffff, alpha: 0.25 });
      break;
    }
    case 'battery': {
      // 电池：电芯 + 电量条 + 闪电
      g.roundRect(-0.5 * s, -2.3 * s, 1.0 * s, 2.62 * s, 0.35 * s).fill(c).stroke({ color: deep, width: 2.2 });
      g.rect(-0.18 * s, -2.62 * s, 0.36 * s, 0.4 * s).fill(deep);
      g.rect(-0.32 * s, -1.95 * s, 0.64 * s, 1.7 * s).fill({ color: lite, alpha: 0.6 });
      g.rect(-0.36 * s, -1.4 * s, 0.72 * s, 0.22 * s).fill(deep);
      g.rect(-0.36 * s, -0.85 * s, 0.72 * s, 0.22 * s).fill(deep);
      g.poly([0.12 * s, -2.05 * s, -0.16 * s, -1.2 * s, 0.02 * s, -1.2 * s, -0.1 * s, -0.55 * s, 0.28 * s, -1.3 * s, 0.1 * s, -1.3 * s]).fill(0xffe27a).stroke({ color: 0x8a6a1a, width: 1 });
      break;
    }
    case 'meat': {
      // 肉：鸡腿 + 骨棒
      g.ellipse(0, -1.15 * s, 0.72 * s, 0.98 * s).fill(c).stroke({ color: dark, width: 2.2 });
      g.ellipse(-0.24 * s, -1.38 * s, 0.18 * s, 0.42 * s).fill({ color: 0xffffff, alpha: 0.3 });
      g.ellipse(0.18 * s, -0.85 * s, 0.14 * s, 0.26 * s).fill({ color: dark, alpha: 0.5 });
      g.roundRect(0.05 * s, -0.15 * s, 0.22 * s, 0.78 * s, 0.11 * s).fill(0xf7f2e6).stroke({ color: 0x8a8a7a, width: 1.2 });
      g.circle(-0.04 * s, -0.14 * s, 0.17 * s).fill(0xf7f2e6).stroke({ color: 0x8a8a7a, width: 1.2 });
      g.circle(0.02 * s, 0.58 * s, 0.14 * s).fill(0xf7f2e6).stroke({ color: 0x8a8a7a, width: 1.2 });
      break;
    }
    case 'leaf': {
      // 叶子：叶脉 + 半叶深浅
      g.poly([-0.62 * s, 0.52 * s, -0.38 * s, -1.55 * s, 0, -2.52 * s, 0.46 * s, -1.65 * s, 0.64 * s, 0.52 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.poly([0, -2.52 * s, 0.46 * s, -1.65 * s, 0.64 * s, 0.52 * s, 0.12 * s, 0.42 * s, 0.02 * s, -1.2 * s]).fill({ color: lite, alpha: 0.5 });
      g.moveTo(0.05 * s, 0.4 * s).lineTo(0.01 * s, -2.3 * s).stroke({ color: deep, width: 1.4 });
      for (let k = 0; k < 4; k++) {
        const y = -0.45 * s - k * 0.5 * s;
        g.moveTo(0.02 * s, y).lineTo(-0.26 * s, y - 0.16 * s).stroke({ color: deep, width: 1.1, alpha: 0.8 });
        g.moveTo(0.02 * s, y).lineTo(0.3 * s, y - 0.16 * s).stroke({ color: deep, width: 1.1, alpha: 0.8 });
      }
      break;
    }
    case 'flower': {
      // 花朵：五瓣小花 + 花心
      for (let k = 0; k < 5; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 5;
        g.circle(Math.cos(a) * 0.58 * s, -0.85 * s + Math.sin(a) * 0.58 * s, 0.44 * s).fill(c).stroke({ color: dark, width: 1.8 });
        g.circle(Math.cos(a) * 0.28 * s, -0.85 * s + Math.sin(a) * 0.28 * s, 0.16 * s).fill({ color: lite, alpha: 0.7 });
      }
      g.circle(0, -0.85 * s, 0.42 * s).fill(tierC).stroke({ color: deep, width: 1.6 });
      g.circle(0, -0.85 * s, 0.14 * s).fill(deep);
      break;
    }
    case 'honey': {
      // 蜜：六角蜜滴 + 切面
      g.poly([0, -2.2 * s, 0.72 * s, -1.68 * s, 0.78 * s, -0.58 * s, 0, 0.5 * s, -0.78 * s, -0.58 * s, -0.72 * s, -1.68 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.moveTo(0.72 * s, -1.68 * s).lineTo(0.02 * s, 0.05 * s).stroke({ color: deep, width: 1.2, alpha: 0.6 });
      g.moveTo(-0.72 * s, -1.68 * s).lineTo(0.02 * s, 0.05 * s).stroke({ color: deep, width: 1.2, alpha: 0.6 });
      g.moveTo(0.7 * s, -1.3 * s).lineTo(-0.7 * s, -1.3 * s).stroke({ color: deep, width: 1.2, alpha: 0.6 });
      g.ellipse(-0.18 * s, -1.55 * s, 0.12 * s, 0.28 * s).fill({ color: 0xffffff, alpha: 0.45 });
      break;
    }
    case 'eye': {
      // 眼：眼球 + 虹膜 + 血丝
      g.circle(0, -0.95 * s, 0.98 * s).fill(0xf2f8ff).stroke({ color: 0x8aa0b4, width: 2.2 });
      g.circle(0, -0.9 * s, 0.52 * s).fill(tierC).stroke({ color: deep, width: 1.6 });
      g.circle(0, -0.9 * s, 0.26 * s).fill(0x101418);
      g.circle(0.14 * s, -1.08 * s, 0.11 * s).fill(0xffffff);
      g.moveTo(0.28 * s, -1.72 * s).lineTo(0.14 * s, -1.3 * s).stroke({ color: 0xff8b8b, width: 1.1, alpha: 0.7 });
      g.moveTo(-0.3 * s, -1.66 * s).lineTo(-0.16 * s, -1.24 * s).stroke({ color: 0xff8b8b, width: 1.1, alpha: 0.7 });
      g.moveTo(0.62 * s, -1.4 * s).lineTo(0.4 * s, -1.05 * s).stroke({ color: 0xff8b8b, width: 1.1, alpha: 0.6 });
      break;
    }
    case 'leg': {
      // 腿：股节 + 胫节 + 关节 + 爪
      g.poly([-0.34 * s, -0.1 * s, -0.12 * s, -1.6 * s, 0.16 * s, -1.72 * s, 0.2 * s, -0.22 * s]).fill(c).stroke({ color: dark, width: 1.4 });
      g.poly([-0.12 * s, -1.6 * s, -0.5 * s, -2.62 * s, -0.2 * s, -2.72 * s, 0.1 * s, -1.78 * s]).fill(c).stroke({ color: dark, width: 1.4 });
      g.circle(-0.04 * s, -1.62 * s, 0.16 * s).fill(lite).stroke({ color: dark, width: 1.2 });
      g.poly([-0.5 * s, -2.62 * s, -0.62 * s, -2.85 * s, -0.46 * s, -2.72 * s]).fill(deep);
      g.poly([-0.34 * s, -2.66 * s, -0.44 * s, -2.92 * s, -0.28 * s, -2.74 * s]).fill(deep);
      break;
    }
    case 'shell': {
      // 甲壳：螺壳螺旋
      g.circle(0.12 * s, -0.92 * s, 0.84 * s).fill(c).stroke({ color: deep, width: 2.4 });
      g.circle(-0.32 * s, -0.78 * s, 0.52 * s).fill(c).stroke({ color: deep, width: 2 });
      g.circle(-0.42 * s, -1.12 * s, 0.28 * s).fill(lite).stroke({ color: deep, width: 1.8 });
      g.circle(-0.14 * s, -1.38 * s, 0.12 * s).fill(c);
      g.ellipse(0.42 * s, -0.55 * s, 0.28 * s, 0.42 * s).fill(deep);
      g.moveTo(0.2 * s, -1.5 * s).quadraticCurveTo(0.5 * s, -1.1 * s, 0.35 * s, -0.7 * s).stroke({ color: deep, width: 1.3, alpha: 0.7 });
      break;
    }
    case 'shock': {
      // 电流弹：闪电 + 白色内核
      g.poly([0.16 * s, 0.62 * s, -0.6 * s, -0.5 * s, -0.02 * s, -0.5 * s, -0.3 * s, -2.2 * s, 0.5 * s, -0.82 * s, -0.08 * s, -0.82 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.poly([0.06 * s, 0.32 * s, -0.34 * s, -0.5 * s, 0, -0.5 * s, -0.13 * s, -1.55 * s, 0.3 * s, -0.82 * s, -0.02 * s, -0.82 * s]).fill({ color: 0xffffff, alpha: 0.85 });
      g.circle(0, -0.9 * s, 1.7 * s).stroke({ color: tierC, width: 2, alpha: 0.3 });
      break;
    }
    case 'pollen': {
      // 花粉：刺球 + 颗粒
      for (let k = 0; k < 10; k++) {
        const a = (k * Math.PI * 2) / 10;
        const bx = Math.cos(a);
        const by = Math.sin(a);
        const px = -by;
        const py = bx;
        g.poly([
          0.55 * s * bx - 0.12 * s * px, -1.0 * s + 0.55 * s * by - 0.12 * s * py,
          1.08 * s * bx, -1.0 * s + 1.08 * s * by,
          0.55 * s * bx + 0.12 * s * px, -1.0 * s + 0.55 * s * by + 0.12 * s * py,
        ]).fill(c).stroke({ color: dark, width: 1 });
      }
      g.circle(0, -1.0 * s, 0.78 * s).fill(c).stroke({ color: dark, width: 2 });
      g.circle(-0.22 * s, -1.22 * s, 0.09 * s).fill(dark);
      g.circle(0.2 * s, -0.78 * s, 0.08 * s).fill(dark);
      g.circle(0.05 * s, -1.05 * s, 0.06 * s).fill(dark);
      g.circle(-0.24 * s, -0.95 * s, 0.1 * s).fill({ color: 0xffffff, alpha: 0.35 });
      break;
    }
    case 'venom': {
      // 毒腺：腺囊 + 气泡 + 毒滴
      g.ellipse(0, -1.05 * s, 0.74 * s, 1.02 * s).fill(c).stroke({ color: dark, width: 2.2 });
      g.circle(-0.24 * s, -1.5 * s, 0.15 * s).fill(lite);
      g.circle(0.22 * s, -1.28 * s, 0.11 * s).fill(lite);
      g.circle(0.06 * s, -1.78 * s, 0.08 * s).fill(lite);
      g.circle(-0.2 * s, -0.95 * s, 0.12 * s).fill({ color: deep, alpha: 0.7 });
      g.circle(0.22 * s, -0.75 * s, 0.1 * s).fill({ color: deep, alpha: 0.7 });
      g.circle(0.02 * s, -0.55 * s, 0.08 * s).fill({ color: deep, alpha: 0.7 });
      g.poly([0.18 * s, 0.02 * s, 0.34 * s, -0.12 * s, 0.2 * s, 0.42 * s, 0.08 * s, -0.02 * s]).fill(c).stroke({ color: dark, width: 1.2 });
      break;
    }
    case 'algae': {
      // 水藻：三片波状叶
      g.poly([0, 0.42 * s, -0.2 * s, -0.9 * s, -0.5 * s, -1.7 * s, -0.56 * s, -2.28 * s, -0.26 * s, -1.9 * s, -0.04 * s, -1.05 * s, 0.1 * s, 0.2 * s]).fill(c).stroke({ color: dark, width: 1.6 });
      g.poly([0.02 * s, 0.42 * s, 0.24 * s, -0.75 * s, 0.4 * s, -1.8 * s, 0.18 * s, -2.6 * s, -0.06 * s, -1.8 * s, -0.12 * s, -0.6 * s, -0.12 * s, 0.3 * s]).fill(lite).stroke({ color: dark, width: 1.6 });
      g.poly([0.12 * s, 0.42 * s, 0.48 * s, -0.6 * s, 0.72 * s, -1.45 * s, 0.62 * s, -2.15 * s, 0.4 * s, -1.6 * s, 0.18 * s, -0.35 * s, 0.08 * s, 0.25 * s]).fill(c).stroke({ color: dark, width: 1.6 });
      g.circle(-0.4 * s, -2.0 * s, 0.05 * s).fill({ color: 0xffffff, alpha: 0.5 });
      break;
    }
    case 'dew': {
      // 净化露珠：水滴 + 星光
      g.poly([0, -2.3 * s, 0.68 * s, -1.05 * s, 0.55 * s, -0.25 * s, 0, 0.52 * s, -0.55 * s, -0.25 * s, -0.68 * s, -1.05 * s]).fill(c).stroke({ color: dark, width: 2 });
      g.ellipse(-0.2 * s, -1.35 * s, 0.13 * s, 0.42 * s).fill({ color: 0xffffff, alpha: 0.65 });
      g.rect(-0.42 * s, -1.78 * s, 0.84 * s, 0.1 * s).fill({ color: 0xffffff, alpha: 0.9 });
      g.rect(-0.05 * s, -2.17 * s, 0.1 * s, 0.88 * s).fill({ color: 0xffffff, alpha: 0.9 });
      break;
    }
    case 'coil': {
      // 电磁花：线圈 + 磁场弧 + 电火花
      g.circle(0, -1.02 * s, 0.74 * s).fill(c).stroke({ color: dark, width: 2.4 });
      g.circle(0, -1.02 * s, 0.44 * s).fill(deep);
      g.circle(0, -1.6 * s, 0.5 * s).stroke({ color: lite, width: 2.4, alpha: 0.9 });
      g.circle(0, -0.44 * s, 0.5 * s).stroke({ color: lite, width: 2.4, alpha: 0.6 });
      g.circle(-0.6 * s, -1.85 * s, 0.07 * s).fill(0xffd23f);
      g.circle(0.62 * s, -1.4 * s, 0.06 * s).fill(0xffd23f);
      g.circle(0.5 * s, -0.3 * s, 0.05 * s).fill(0xffd23f);
      break;
    }
    case 'iris': {
      // 鸢尾：三垂瓣 + 三旗瓣 + 髯
      g.ellipse(0, -0.5 * s, 0.46 * s, 0.66 * s).fill(c).stroke({ color: dark, width: 1.8 });
      g.ellipse(-0.58 * s, -1.05 * s, 0.44 * s, 0.6 * s).fill(dark).stroke({ color: deep, width: 1.8 });
      g.ellipse(0.58 * s, -1.05 * s, 0.44 * s, 0.6 * s).fill(dark).stroke({ color: deep, width: 1.8 });
      g.ellipse(-0.3 * s, -1.85 * s, 0.3 * s, 0.44 * s).fill(c).stroke({ color: dark, width: 1.6 });
      g.ellipse(0.3 * s, -1.85 * s, 0.3 * s, 0.44 * s).fill(c).stroke({ color: dark, width: 1.6 });
      g.ellipse(0, -2.12 * s, 0.3 * s, 0.42 * s).fill(lite).stroke({ color: dark, width: 1.6 });
      g.moveTo(0, -0.85 * s).lineTo(0, -1.5 * s).stroke({ color: 0xffd23f, width: 2.2 });
      g.rect(-0.06 * s, 0.12 * s, 0.12 * s, 0.42 * s).fill(0x6fbf5a);
      break;
    }
  }

  // 通用收尾：高光 + 等级色花心 + 高阶微光
  g.ellipse(-0.2 * s, -1.25 * s, 0.13 * s, 0.52 * s).fill({ color: 0xffffff, alpha: 0.3 });
  g.circle(0, 0.2 * s, 0.3 * s).fill(tierC).stroke({ color: 0xffffff, width: 1.2, alpha: 0.8 });
  g.circle(-0.09 * s, 0.13 * s, 0.09 * s).fill({ color: 0xffffff, alpha: 0.6 });
  if (tierIndex(tier) >= 4) {
    g.circle(0, -0.9 * s, 1.95 * s).stroke({ color: tierC, width: 2, alpha: 0.3 });
  }
}

// =====================================================================
// 怪物：每种独立造型，面朝 -y（上），r = 显示半径
// =====================================================================
export function drawMob(g: Graphics, kind: MonsterKind, tier: Tier, r: number): void {
  g.clear();
  const c = hex(MONSTERS[kind].color);
  const tierC = hex(TIER_META[tier].color);
  const dark = shade(c, 0.5);
  const deep = shade(c, 0.3);
  const lite = shade(c, 1.32);

  if (kind === 'trainingdummy') {
    g.ellipse(0, r * 1.02, r * 0.72, r * 0.18).fill({ color: 0x0b1a24, alpha: 0.24 });
    g.roundRect(-r * 0.13, r * 0.22, r * 0.26, r * 0.86, r * 0.08).fill(0x9a6738).stroke({ color: 0x4a2f1c, width: 3 });
    g.circle(0, -r * 0.18, r * 0.76).fill(0xfff1cf).stroke({ color: 0x5b3a1e, width: 4 });
    g.circle(0, -r * 0.18, r * 0.58).fill(0xe85d5d);
    g.circle(0, -r * 0.18, r * 0.4).fill(0xfff1cf);
    g.circle(0, -r * 0.18, r * 0.22).fill(0xe85d5d);
    g.circle(-r * 0.09, -r * 0.22, r * 0.055).fill(0x3a2414);
    g.circle(r * 0.09, -r * 0.22, r * 0.055).fill(0x3a2414);
    g.moveTo(-r * 0.08, -r * 0.1).quadraticCurveTo(0, r * 0.01, r * 0.08, -r * 0.1).stroke({ color: 0x3a2414, width: 2.5, cap: 'round' });
    return;
  }

  switch (kind) {
    case 'rat': {
      g.moveTo(-r * 0.1, r * 0.5).quadraticCurveTo(-r * 0.9, r * 0.9, -r * 0.6, r * 1.3).stroke({ color: 0xd9b3a0, width: r * 0.09, cap: 'round' });
      g.ellipse(-r * 0.42, r * 0.42, r * 0.3, r * 0.2).fill(dark);
      g.ellipse(r * 0.42, r * 0.42, r * 0.3, r * 0.2).fill(dark);
      g.ellipse(0, -r * 0.05, r * 0.6, r * 0.8).fill(c).stroke({ color: dark, width: 2 });
      g.ellipse(0, r * 0.28, r * 0.4, r * 0.45).fill({ color: lite, alpha: 0.9 });
      g.circle(0, -r * 0.95, r * 0.52).fill(c).stroke({ color: dark, width: 2 });
      g.circle(-r * 0.38, -r * 1.32, r * 0.2).fill(c).stroke({ color: dark, width: 1.6 });
      g.circle(r * 0.38, -r * 1.32, r * 0.2).fill(c).stroke({ color: dark, width: 1.6 });
      g.circle(-r * 0.38, -r * 1.32, r * 0.1).fill(0xe8a8a0);
      g.circle(r * 0.38, -r * 1.32, r * 0.1).fill(0xe8a8a0);
      g.ellipse(-r * 0.22, -r * 0.98, r * 0.09, r * 0.12).fill(INK);
      g.ellipse(r * 0.22, -r * 0.98, r * 0.09, r * 0.12).fill(INK);
      g.circle(-r * 0.25, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(r * 0.19, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(0, -r * 1.4, r * 0.08).fill(0xff7a7a);
      g.moveTo(-r * 0.2, -r * 1.36).lineTo(-r * 0.85, -r * 1.52).stroke({ color: 0xffffff, width: 1, alpha: 0.55 });
      g.moveTo(-r * 0.2, -r * 1.4).lineTo(-r * 0.85, -r * 1.28).stroke({ color: 0xffffff, width: 1, alpha: 0.55 });
      g.moveTo(r * 0.2, -r * 1.36).lineTo(r * 0.85, -r * 1.52).stroke({ color: 0xffffff, width: 1, alpha: 0.55 });
      g.moveTo(r * 0.2, -r * 1.4).lineTo(r * 0.85, -r * 1.28).stroke({ color: 0xffffff, width: 1, alpha: 0.55 });
      g.ellipse(-r * 0.22, r * 0.55, r * 0.12, r * 0.09).fill(0xe8a8a0);
      g.ellipse(r * 0.22, r * 0.55, r * 0.12, r * 0.09).fill(0xe8a8a0);
      break;
    }
    case 'dog': {
      g.moveTo(-r * 0.15, r * 0.6).quadraticCurveTo(-r * 0.8, r * 0.25, -r * 0.85, -r * 0.3).stroke({ color: c, width: r * 0.13, cap: 'round' });
      g.circle(-r * 0.85, -r * 0.34, r * 0.1).fill(lite);
      g.ellipse(-r * 0.5, r * 0.5, r * 0.22, r * 0.3).fill(dark);
      g.ellipse(r * 0.5, r * 0.5, r * 0.22, r * 0.3).fill(dark);
      g.ellipse(-r * 0.48, -r * 0.25, r * 0.16, r * 0.3).fill(deep);
      g.ellipse(r * 0.48, -r * 0.25, r * 0.16, r * 0.3).fill(deep);
      g.ellipse(0, -r * 0.15, r * 0.78, r * 0.9).fill(c).stroke({ color: dark, width: 2 });
      g.ellipse(r * 0.3, r * 0.25, r * 0.14, r * 0.1).fill(deep);
      g.circle(0, -r * 1.05, r * 0.5).fill(c).stroke({ color: dark, width: 2 });
      g.ellipse(-r * 0.42, -r * 1.35, r * 0.16, r * 0.34).fill(deep);
      g.ellipse(r * 0.42, -r * 1.35, r * 0.16, r * 0.34).fill(deep);
      g.circle(0, -r * 1.18, r * 0.2).fill(lite);
      g.circle(0, -r * 1.3, r * 0.09).fill(INK);
      g.ellipse(-r * 0.22, -r * 1.05, r * 0.09, r * 0.11).fill(INK);
      g.ellipse(r * 0.22, -r * 1.05, r * 0.09, r * 0.11).fill(INK);
      g.rect(-r * 0.3, -r * 0.62, r * 0.6, r * 0.1).fill(0xd84a4a);
      g.circle(0, -r * 0.5, r * 0.07).fill(0xffd23f);
      break;
    }
    case 'cat': {
      g.moveTo(r * 0.2, r * 0.5).quadraticCurveTo(r * 0.95, r * 0.7, r * 0.75, -r * 0.1).stroke({ color: c, width: r * 0.12, cap: 'round' });
      g.circle(r * 0.76, -r * 0.12, r * 0.07).fill(lite);
      g.ellipse(0, -r * 0.1, r * 0.62, r * 0.85).fill(c).stroke({ color: dark, width: 2 });
      g.moveTo(-r * 0.4, r * 0.08).lineTo(-r * 0.56, r * 0.45).stroke({ color: deep, width: r * 0.08, cap: 'round' });
      g.moveTo(r * 0.4, r * 0.08).lineTo(r * 0.56, r * 0.45).stroke({ color: deep, width: r * 0.08, cap: 'round' });
      g.circle(0, -r * 1.0, r * 0.5).fill(c).stroke({ color: dark, width: 2 });
      g.poly([-r * 0.5, -r * 1.32, -r * 0.3, -r * 1.78, -r * 0.06, -r * 1.4]).fill(c).stroke({ color: dark, width: 1.8 });
      g.poly([r * 0.5, -r * 1.32, r * 0.3, -r * 1.78, r * 0.06, -r * 1.4]).fill(c).stroke({ color: dark, width: 1.8 });
      g.poly([-r * 0.4, -r * 1.38, -r * 0.3, -r * 1.62, -r * 0.18, -r * 1.4]).fill(0xe8a8a0);
      g.poly([r * 0.4, -r * 1.38, r * 0.3, -r * 1.62, r * 0.18, -r * 1.4]).fill(0xe8a8a0);
      g.ellipse(-r * 0.2, -r * 1.02, r * 0.1, r * 0.13).fill(0x9ad84a).stroke({ color: dark, width: 1 });
      g.ellipse(r * 0.2, -r * 1.02, r * 0.1, r * 0.13).fill(0x9ad84a).stroke({ color: dark, width: 1 });
      g.ellipse(-r * 0.2, -r * 1.02, r * 0.03, r * 0.09).fill(INK);
      g.ellipse(r * 0.2, -r * 1.02, r * 0.03, r * 0.09).fill(INK);
      g.poly([-r * 0.07, -r * 1.3, r * 0.07, -r * 1.3, 0, -r * 1.23]).fill(0xff7a7a);
      g.moveTo(0, -r * 1.23).lineTo(0, -r * 1.14).stroke({ color: dark, width: 1.2 });
      g.moveTo(0, -r * 1.14).quadraticCurveTo(-r * 0.09, -r * 1.08, -r * 0.18, -r * 1.1).stroke({ color: dark, width: 1.2 });
      g.moveTo(0, -r * 1.14).quadraticCurveTo(r * 0.09, -r * 1.08, r * 0.18, -r * 1.1).stroke({ color: dark, width: 1.2 });
      g.moveTo(-r * 0.3, -r * 1.26).lineTo(-r * 0.82, -r * 1.42).stroke({ color: 0xffffff, width: 1, alpha: 0.6 });
      g.moveTo(-r * 0.3, -r * 1.32).lineTo(-r * 0.82, -r * 1.16).stroke({ color: 0xffffff, width: 1, alpha: 0.6 });
      g.moveTo(r * 0.3, -r * 1.26).lineTo(r * 0.82, -r * 1.42).stroke({ color: 0xffffff, width: 1, alpha: 0.6 });
      g.moveTo(r * 0.3, -r * 1.32).lineTo(r * 0.82, -r * 1.16).stroke({ color: 0xffffff, width: 1, alpha: 0.6 });
      g.ellipse(-r * 0.2, r * 0.6, r * 0.11, r * 0.08).fill(lite);
      g.ellipse(r * 0.2, r * 0.6, r * 0.11, r * 0.08).fill(lite);
      break;
    }
    case 'roach': {
      g.moveTo(-r * 0.15, -r * 0.95).quadraticCurveTo(-r * 0.7, -r * 1.4, -r * 0.9, -r * 1.2).stroke({ color: deep, width: r * 0.07, cap: 'round' });
      g.moveTo(r * 0.15, -r * 0.95).quadraticCurveTo(r * 0.7, -r * 1.4, r * 0.9, -r * 1.2).stroke({ color: deep, width: r * 0.07, cap: 'round' });
      for (let i = 0; i < 3; i++) {
        const y0 = -r * 0.5 + i * r * 0.5;
        g.moveTo(-r * 0.4, y0).lineTo(-r * 1.05, y0 - r * 0.25).stroke({ color: deep, width: r * 0.06, cap: 'round' });
        g.moveTo(r * 0.4, y0).lineTo(r * 1.05, y0 - r * 0.25).stroke({ color: deep, width: r * 0.06, cap: 'round' });
      }
      g.ellipse(0, 0, r * 0.55, r * 0.95).fill(c).stroke({ color: 0x1c100a, width: 2 });
      g.moveTo(0, -r * 0.55).lineTo(0, r * 0.6).stroke({ color: 0x1c100a, width: 1.4, alpha: 0.8 });
      g.circle(0, -r * 1.0, r * 0.2).fill(c).stroke({ color: 0x1c100a, width: 1.6 });
      g.circle(-r * 0.09, -r * 1.03, r * 0.03).fill(0xff8b8b);
      g.circle(r * 0.09, -r * 1.03, r * 0.03).fill(0xff8b8b);
      g.ellipse(-r * 0.18, -r * 0.2, r * 0.16, r * 0.3).fill({ color: 0xffffff, alpha: 0.14 });
      break;
    }
    case 'drone': {
      for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
        const x = Math.cos(a) * r * 0.85;
        const y = -Math.sin(a) * r * 0.85;
        g.circle(x, y, r * 0.3).stroke({ color: dark, width: r * 0.09, alpha: 0.9 });
        g.circle(x, y, r * 0.09).fill(dark);
      }
      g.moveTo(-r * 0.7, -r * 0.7).lineTo(r * 0.7, r * 0.7).stroke({ color: c, width: r * 0.28, cap: 'round' });
      g.moveTo(-r * 0.7, r * 0.7).lineTo(r * 0.7, -r * 0.7).stroke({ color: c, width: r * 0.28, cap: 'round' });
      g.roundRect(-r * 0.38, -r * 0.38, r * 0.76, r * 0.76, r * 0.16).fill(lite).stroke({ color: dark, width: 2 });
      g.circle(0, -r * 0.1, r * 0.24).fill(0x141a1e).stroke({ color: 0x7fd6ff, width: 1.5 });
      g.circle(0, -r * 0.1, r * 0.12).fill(0x7fd6ff);
      g.circle(-r * 0.03, -r * 0.15, r * 0.04).fill(0xffffff);
      g.circle(-r * 0.3, r * 0.3, r * 0.05).fill(0xff4d4d);
      g.circle(r * 0.3, r * 0.3, r * 0.05).fill(0x7ed957);
      break;
    }
    case 'watertruck': {
      for (const [wx, wy] of [[-r * 0.62, -r * 0.5], [r * 0.62, -r * 0.5], [-r * 0.62, r * 0.5], [r * 0.62, r * 0.5]] as const) {
        g.circle(wx, wy, r * 0.18).fill(0x141a1e).stroke({ color: 0x3a4650, width: 2 });
        g.circle(wx, wy, r * 0.07).fill(0x7a8a94);
      }
      g.roundRect(-r * 0.9, -r * 0.62, r * 1.8, r * 1.24, r * 0.14).fill(c).stroke({ color: dark, width: 3 });
      g.ellipse(-r * 0.1, 0, r * 0.55, r * 0.5).fill(lite).stroke({ color: dark, width: 2 });
      g.ellipse(-r * 0.1, 0, r * 0.34, r * 0.3).fill({ color: 0xcfe8ff, alpha: 0.7 });
      g.roundRect(-r * 0.3, -r * 0.85, r * 0.62, r * 0.5, r * 0.08).fill(dark);
      g.rect(-r * 0.24, -r * 0.78, r * 0.5, r * 0.26).fill(0xcfe8ff);
      g.rect(-r * 0.9, r * 0.35, r * 1.8, r * 0.09).fill(0xffd23f);
      g.rect(-r * 0.9, r * 0.44, r * 1.8, r * 0.05).fill(0x141a1e);
      g.rect(r * 0.2, -r * 1.0, r * 0.14, r * 0.42).fill(dark);
      g.circle(r * 0.27, -r * 1.05, r * 0.09).fill(0x7fd6ff);
      g.circle(-r * 0.4, -r * 0.62, r * 0.07).fill(0xfff3c9);
      g.circle(r * 0.4, -r * 0.62, r * 0.07).fill(0xfff3c9);
      break;
    }
    case 'toycar': {
      g.circle(-r * 0.5, -r * 0.7, r * 0.26).fill(0x141a1e);
      g.circle(r * 0.5, -r * 0.7, r * 0.26).fill(0x141a1e);
      g.circle(-r * 0.5, r * 0.7, r * 0.26).fill(0x141a1e);
      g.circle(r * 0.5, r * 0.7, r * 0.26).fill(0x141a1e);
      g.roundRect(-r * 0.72, -r * 0.75, r * 1.44, r * 1.5, r * 0.22).fill(c).stroke({ color: 0x7a1f1f, width: 2.5 });
      g.rect(-r * 0.09, -r * 0.72, r * 0.18, r * 1.44).fill({ color: 0xffffff, alpha: 0.55 });
      g.roundRect(-r * 0.38, -r * 0.5, r * 0.76, r * 0.66, r * 0.14).fill(0xf07a6a).stroke({ color: 0x7a1f1f, width: 2 });
      g.roundRect(-r * 0.3, -r * 0.85, r * 0.6, r * 0.3, r * 0.1).fill(0xbfe8ff);
      g.circle(-r * 0.4, -r * 0.72, r * 0.09).fill(0xfff3c9);
      g.circle(r * 0.4, -r * 0.72, r * 0.09).fill(0xfff3c9);
      g.rect(-r * 0.5, r * 0.6, r, r * 0.12).fill(0x7a1f1f);
      break;
    }
    case 'antnest': {
      g.ellipse(-r * 0.75, r * 0.55, r * 0.18, r * 0.08).fill(0x6fbf5a);
      g.ellipse(r * 0.75, r * 0.55, r * 0.18, r * 0.08).fill(0x6fbf5a);
      g.ellipse(0, r * 0.62, r * 0.2, r * 0.09).fill(0x8fcf7a);
      g.ellipse(0, r * 0.1, r * 0.95, r * 0.72).fill(c).stroke({ color: 0x5a3a1e, width: 3 });
      g.ellipse(-r * 0.4, r * 0.3, r * 0.16, r * 0.09).fill({ color: 0x8a5a30, alpha: 0.8 });
      g.ellipse(r * 0.35, r * 0.45, r * 0.14, r * 0.08).fill({ color: 0x8a5a30, alpha: 0.8 });
      g.ellipse(0, -r * 0.25, r * 0.18, r * 0.1).fill({ color: 0x8a5a30, alpha: 0.6 });
      g.circle(0, r * 0.12, r * 0.38).stroke({ color: 0xc99a6a, width: 2, alpha: 0.7 });
      g.circle(0, r * 0.12, r * 0.34).fill(0x2f2018).stroke({ color: 0x5a3a1e, width: 2 });
      g.circle(0, r * 0.12, r * 0.2).fill(0x14100a);
      g.circle(r * 0.55, -r * 0.5, r * 0.08).fill(0x2f2018);
      g.circle(-r * 0.6, -r * 0.62, r * 0.07).fill(0x2f2018);
      break;
    }
    case 'ant': {
      g.moveTo(-r * 0.12, -r * 1.05).quadraticCurveTo(-r * 0.4, -r * 1.4, -r * 0.55, -r * 1.2).stroke({ color: c, width: r * 0.07, cap: 'round' });
      g.moveTo(r * 0.12, -r * 1.05).quadraticCurveTo(r * 0.4, -r * 1.4, r * 0.55, -r * 1.2).stroke({ color: c, width: r * 0.07, cap: 'round' });
      for (let i = -1; i <= 1; i++) {
        const y0 = i * r * 0.35;
        g.moveTo(-r * 0.3, y0).lineTo(-r * 0.95, y0 + r * 0.25).stroke({ color: deep, width: r * 0.06, cap: 'round' });
        g.moveTo(r * 0.3, y0).lineTo(r * 0.95, y0 + r * 0.25).stroke({ color: deep, width: r * 0.06, cap: 'round' });
      }
      g.circle(0, r * 0.45, r * 0.42).fill(c).stroke({ color: deep, width: 1.6 });
      g.circle(0, r * 0.45, r * 0.2).fill({ color: lite, alpha: 0.7 });
      g.circle(0, -r * 0.15, r * 0.3).fill(c).stroke({ color: deep, width: 1.6 });
      g.circle(0, -r * 0.9, r * 0.3).fill(c).stroke({ color: deep, width: 1.6 });
      g.circle(-r * 0.13, -r * 0.95, r * 0.06).fill(0xffffff);
      g.circle(r * 0.13, -r * 0.95, r * 0.06).fill(0xffffff);
      g.circle(-r * 0.15, -r * 0.97, r * 0.025).fill(INK);
      g.circle(r * 0.11, -r * 0.97, r * 0.025).fill(INK);
      g.poly([-r * 0.2, -r * 1.16, -r * 0.4, -r * 1.45, -r * 0.1, -r * 1.3]).fill(deep);
      g.poly([r * 0.2, -r * 1.16, r * 0.4, -r * 1.45, r * 0.1, -r * 1.3]).fill(deep);
      break;
    }
    case 'patrol': {
      for (const a of [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4]) {
        const x = Math.cos(a) * r * 0.9;
        const y = -Math.sin(a) * r * 0.9;
        g.circle(x, y, r * 0.3).stroke({ color: dark, width: r * 0.1, alpha: 0.95 });
        g.circle(x, y, r * 0.08).fill(dark);
      }
      g.roundRect(-r * 0.55, -r * 0.55, r * 1.1, r * 1.1, r * 0.2).fill(c).stroke({ color: dark, width: 3 });
      g.circle(0, 0, r * 0.34).fill(0xf0c060).stroke({ color: dark, width: 2 });
      g.circle(0, 0, r * 0.16).fill(0xfff3c9);
      g.rect(-r * 0.3, -r * 0.62, r * 0.28, r * 0.1).fill(0xff4d4d);
      g.rect(r * 0.02, -r * 0.62, r * 0.28, r * 0.1).fill(0x4da0ff);
      g.poly([-r * 0.5, -r * 0.5, r * 0.5, -r * 0.5, 0, -r * 1.05]).fill({ color: 0xfff3c9, alpha: 0.25 });
      g.circle(0, -r * 0.38, r * 0.16).fill(0xfff3c9).stroke({ color: dark, width: 1.5 });
      g.circle(0, r * 0.1, r * 0.14).fill(0x141a1e);
      g.circle(0, r * 0.1, r * 0.07).fill(0xff4d4d);
      break;
    }
    case 'sewerrat': {
      g.moveTo(-r * 0.1, r * 0.5).quadraticCurveTo(-r * 0.9, r * 0.9, -r * 0.6, r * 1.3).stroke({ color: 0xa8b8a0, width: r * 0.09, cap: 'round' });
      g.ellipse(-r * 0.42, r * 0.42, r * 0.3, r * 0.2).fill(dark);
      g.ellipse(r * 0.42, r * 0.42, r * 0.3, r * 0.2).fill(dark);
      g.ellipse(0, -r * 0.05, r * 0.6, r * 0.8).fill(c).stroke({ color: dark, width: 2 });
      g.ellipse(0, r * 0.28, r * 0.4, r * 0.45).fill({ color: lite, alpha: 0.9 });
      g.ellipse(-r * 0.2, -r * 0.45, r * 0.14, r * 0.24).fill({ color: 0xffffff, alpha: 0.16 });
      g.circle(0, -r * 0.95, r * 0.52).fill(c).stroke({ color: dark, width: 2 });
      g.circle(-r * 0.38, -r * 1.32, r * 0.2).fill(c).stroke({ color: dark, width: 1.6 });
      g.circle(r * 0.38, -r * 1.32, r * 0.2).fill(c).stroke({ color: dark, width: 1.6 });
      g.circle(-r * 0.38, -r * 1.32, r * 0.1).fill(0x8fa88a);
      g.circle(r * 0.38, -r * 1.32, r * 0.1).fill(0x8fa88a);
      g.ellipse(-r * 0.22, -r * 0.98, r * 0.09, r * 0.12).fill(0xff4d4d);
      g.ellipse(r * 0.22, -r * 0.98, r * 0.09, r * 0.12).fill(0xff4d4d);
      g.circle(-r * 0.25, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(r * 0.19, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(0, -r * 1.4, r * 0.08).fill(0xff8b8b);
      g.moveTo(-r * 0.2, -r * 1.36).lineTo(-r * 0.85, -r * 1.52).stroke({ color: 0xffffff, width: 1, alpha: 0.5 });
      g.moveTo(r * 0.2, -r * 1.36).lineTo(r * 0.85, -r * 1.52).stroke({ color: 0xffffff, width: 1, alpha: 0.5 });
      break;
    }
    case 'toxisnail': {
      g.ellipse(0, r * 0.55, r * 0.9, r * 0.26).fill({ color: 0x9fdf9f, alpha: 0.55 });
      g.ellipse(0, r * 0.32, r * 0.85, r * 0.3).fill(0x9fdf9f).stroke({ color: 0x2f4a2f, width: 2 });
      g.ellipse(0, -r * 0.1, r * 0.45, r * 0.5).fill(c).stroke({ color: 0x2f4a2f, width: 2 });
      g.moveTo(-r * 0.18, -r * 0.5).lineTo(-r * 0.3, -r * 0.95).stroke({ color: c, width: r * 0.08, cap: 'round' });
      g.moveTo(r * 0.18, -r * 0.5).lineTo(r * 0.3, -r * 0.95).stroke({ color: c, width: r * 0.08, cap: 'round' });
      g.circle(-r * 0.3, -r * 1.0, r * 0.09).fill(0x2f4a2f);
      g.circle(r * 0.3, -r * 1.0, r * 0.09).fill(0x2f4a2f);
      g.circle(-r * 0.31, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(r * 0.29, -r * 1.03, r * 0.03).fill(0xffffff);
      g.circle(-r * 0.15, -r * 0.45, r * 0.58).fill(c).stroke({ color: 0x2f4a2f, width: 2.5 });
      g.circle(-r * 0.3, -r * 0.55, r * 0.32).fill(0x5a9a5a).stroke({ color: 0x2f4a2f, width: 2 });
      g.circle(-r * 0.32, -r * 0.62, r * 0.14).fill(0x8fcf7a);
      g.circle(r * 0.18, -r * 0.62, r * 0.09).fill(0x5a2a5a);
      g.circle(-r * 0.05, -r * 0.88, r * 0.07).fill(0x5a2a5a);
      g.circle(r * 0.1, -r * 0.2, r * 0.06).fill(0x5a2a5a);
      g.poly([r * 0.3, r * 0.15, r * 0.44, r * 0.05, r * 0.34, r * 0.42, r * 0.26, r * 0.12]).fill(0x9dff57);
      break;
    }
    case 'leech': {
      g.ellipse(0, 0, r * 0.42, r * 1.0).fill(c).stroke({ color: 0x2a0f14, width: 2 });
      for (const [yy, cc] of [[-0.5, 0], [0, 0.1], [0.45, 0.1]] as const) {
        g.moveTo(-r * 0.4, r * yy).quadraticCurveTo(0, r * (yy + cc), r * 0.4, r * yy).stroke({ color: 0x2a0f14, width: 1.4, alpha: 0.55 });
      }
      g.circle(0, -r * 0.95, r * 0.18).fill(0x5a1f28).stroke({ color: 0x2a0f14, width: 1.6 });
      g.circle(0, -r * 0.95, r * 0.07).fill(0xff6a6a);
      g.circle(0, r * 0.95, r * 0.16).fill(0x5a1f28);
      g.ellipse(-r * 0.16, -r * 0.3, r * 0.1, r * 0.4).fill({ color: 0xffffff, alpha: 0.2 });
      break;
    }
    case 'crab': {
      for (let i = -1; i <= 1; i++) {
        const y0 = i * r * 0.35 + r * 0.05;
        g.moveTo(-r * 0.6, y0).lineTo(-r * 1.15, y0 - r * 0.2).stroke({ color: dark, width: r * 0.09, cap: 'round' });
        g.moveTo(r * 0.6, y0).lineTo(r * 1.15, y0 - r * 0.2).stroke({ color: dark, width: r * 0.09, cap: 'round' });
      }
      g.ellipse(0, 0, r * 0.85, r * 0.6).fill(c).stroke({ color: 0x3a2014, width: 2.5 });
      g.moveTo(-r * 0.6, -r * 0.12).quadraticCurveTo(0, -r * 0.38, r * 0.6, -r * 0.12).stroke({ color: 0x3a2014, width: 1.6, alpha: 0.7 });
      g.moveTo(-r * 0.45, r * 0.22).quadraticCurveTo(0, r * 0.05, r * 0.45, r * 0.22).stroke({ color: 0x3a2014, width: 1.6, alpha: 0.7 });
      g.circle(-r * 0.95, -r * 0.25, r * 0.34).fill(0xe08a5a).stroke({ color: 0x3a2014, width: 2.2 });
      g.circle(r * 0.95, -r * 0.25, r * 0.34).fill(0xe08a5a).stroke({ color: 0x3a2014, width: 2.2 });
      g.poly([-r * 1.22, -r * 0.4, -r * 0.95, -r * 0.08, -r * 0.82, -r * 0.48]).fill(0x3a2014);
      g.poly([r * 1.22, -r * 0.4, r * 0.95, -r * 0.08, r * 0.82, -r * 0.48]).fill(0x3a2014);
      g.moveTo(-r * 0.2, -r * 0.35).lineTo(-r * 0.22, -r * 0.62).stroke({ color: c, width: r * 0.08, cap: 'round' });
      g.moveTo(r * 0.2, -r * 0.35).lineTo(r * 0.22, -r * 0.62).stroke({ color: c, width: r * 0.08, cap: 'round' });
      g.circle(-r * 0.22, -r * 0.68, r * 0.1).fill(INK);
      g.circle(r * 0.22, -r * 0.68, r * 0.1).fill(INK);
      g.circle(-r * 0.24, -r * 0.72, r * 0.035).fill(0xffffff);
      g.circle(r * 0.2, -r * 0.72, r * 0.035).fill(0xffffff);
      g.circle(-r * 0.3, -r * 0.9, r * 0.05).fill({ color: 0xffffff, alpha: 0.5 });
      g.circle(r * 0.35, -r * 1.0, r * 0.04).fill({ color: 0xffffff, alpha: 0.5 });
      break;
    }
    case 'frog': {
      g.ellipse(-r * 0.6, r * 0.35, r * 0.34, r * 0.44).fill(dark).stroke({ color: 0x2a4a22, width: 2 });
      g.ellipse(r * 0.6, r * 0.35, r * 0.34, r * 0.44).fill(dark).stroke({ color: 0x2a4a22, width: 2 });
      g.ellipse(-r * 0.85, r * 0.62, r * 0.2, r * 0.1).fill(0x8fcf7a);
      g.ellipse(r * 0.85, r * 0.62, r * 0.2, r * 0.1).fill(0x8fcf7a);
      g.ellipse(0, -r * 0.12, r * 0.75, r * 0.78).fill(c).stroke({ color: 0x2a4a22, width: 2.5 });
      g.ellipse(0, r * 0.12, r * 0.45, r * 0.5).fill(0x8fcf7a);
      g.circle(-r * 0.25, -r * 0.45, r * 0.1).fill(0x2a4a22);
      g.circle(r * 0.28, -r * 0.5, r * 0.08).fill(0x2a4a22);
      g.circle(0, -r * 0.3, r * 0.06).fill(0x2a4a22);
      g.circle(-r * 0.3, -r * 0.82, r * 0.26).fill(c).stroke({ color: 0x2a4a22, width: 2 });
      g.circle(r * 0.3, -r * 0.82, r * 0.26).fill(c).stroke({ color: 0x2a4a22, width: 2 });
      g.circle(-r * 0.3, -r * 0.82, r * 0.13).fill(0x2a3a08).stroke({ color: INK, width: 1 });
      g.circle(r * 0.3, -r * 0.82, r * 0.13).fill(0x2a3a08).stroke({ color: INK, width: 1 });
      g.circle(-r * 0.34, -r * 0.87, r * 0.045).fill(0xffffff);
      g.circle(r * 0.26, -r * 0.87, r * 0.045).fill(0xffffff);
      g.moveTo(-r * 0.3, -r * 0.5).quadraticCurveTo(0, -r * 0.28, r * 0.3, -r * 0.5).stroke({ color: 0x2a4a22, width: 1.6 });
      break;
    }
    case 'turtle': {
      g.ellipse(-r * 0.85, -r * 0.2, r * 0.3, r * 0.16).fill(c).stroke({ color: 0x22381f, width: 1.8 });
      g.ellipse(r * 0.85, -r * 0.2, r * 0.3, r * 0.16).fill(c).stroke({ color: 0x22381f, width: 1.8 });
      g.ellipse(-r * 0.85, r * 0.45, r * 0.26, r * 0.14).fill(c).stroke({ color: 0x22381f, width: 1.8 });
      g.ellipse(r * 0.85, r * 0.45, r * 0.26, r * 0.14).fill(c).stroke({ color: 0x22381f, width: 1.8 });
      g.poly([-r * 0.08, r * 0.55, r * 0.08, r * 0.55, 0, r * 0.95]).fill(c);
      g.ellipse(0, -r * 0.1, r * 0.88, r * 0.68).fill(0x3a5a30).stroke({ color: 0x22381f, width: 3 });
      g.poly([0, -r * 0.72, r * 0.48, -r * 0.3, r * 0.36, r * 0.14, 0, r * 0.5, -r * 0.36, r * 0.14, -r * 0.48, -r * 0.3]).stroke({ color: 0x22381f, width: 2 });
      g.moveTo(0, -r * 0.72).lineTo(0, r * 0.5).stroke({ color: 0x22381f, width: 1.8 });
      g.moveTo(-r * 0.48, -r * 0.3).lineTo(r * 0.36, r * 0.14).stroke({ color: 0x22381f, width: 1.8 });
      g.moveTo(r * 0.48, -r * 0.3).lineTo(-r * 0.36, r * 0.14).stroke({ color: 0x22381f, width: 1.8 });
      g.circle(0, -r * 0.95, r * 0.34).fill(c).stroke({ color: 0x22381f, width: 2 });
      g.poly([-r * 0.12, -r * 1.16, r * 0.12, -r * 1.16, 0, -r * 1.38]).fill(0xffd23f).stroke({ color: 0x22381f, width: 1.2 });
      g.circle(-r * 0.14, -r * 1.02, r * 0.08).fill(0xff4d4d);
      g.circle(r * 0.14, -r * 1.02, r * 0.08).fill(0xff4d4d);
      break;
    }
    case 'jelly': {
      for (let k = -2; k <= 2; k++) {
        const x0 = k * r * 0.3;
        g.moveTo(x0, r * 0.2).quadraticCurveTo(x0 - r * 0.25, r * 0.7, x0 + r * 0.15, r * (1.0 + Math.abs(k) * 0.12)).stroke({ color: c, width: r * 0.07, cap: 'round', alpha: 0.9 });
      }
      g.ellipse(0, -r * 0.2, r * 0.82, r * 0.6).fill(c).stroke({ color: 0x4a2f56, width: 2.5 });
      g.ellipse(0, -r * 0.35, r * 0.45, r * 0.3).fill({ color: 0xffd9ff, alpha: 0.45 });
      g.moveTo(-r * 0.78, -r * 0.05).quadraticCurveTo(-r * 0.4, r * 0.12, 0, -r * 0.05).quadraticCurveTo(r * 0.4, r * 0.12, r * 0.78, -r * 0.05).stroke({ color: 0x4a2f56, width: 1.6, alpha: 0.7 });
      g.circle(-r * 0.25, -r * 0.5, r * 0.05).fill(0xffffff);
      g.circle(r * 0.2, -r * 0.55, r * 0.04).fill(0xffffff);
      break;
    }
    case 'aphid': {
      for (let i = -1; i <= 1; i++) {
        const y0 = i * r * 0.35;
        g.moveTo(-r * 0.4, y0).lineTo(-r * 0.9, y0 + r * 0.15).stroke({ color: dark, width: r * 0.07, cap: 'round' });
        g.moveTo(r * 0.4, y0).lineTo(r * 0.9, y0 + r * 0.15).stroke({ color: dark, width: r * 0.07, cap: 'round' });
      }
      g.circle(0, r * 0.85, r * 0.12).fill({ color: 0xffc14d, alpha: 0.9 });
      g.ellipse(0, 0, r * 0.6, r * 0.85).fill(c).stroke({ color: 0x3a5a1e, width: 2 });
      g.circle(0, -r * 0.85, r * 0.28).fill(c).stroke({ color: 0x3a5a1e, width: 1.6 });
      g.moveTo(-r * 0.1, -r * 1.1).lineTo(-r * 0.35, -r * 1.5).stroke({ color: dark, width: r * 0.06, cap: 'round' });
      g.moveTo(r * 0.1, -r * 1.1).lineTo(r * 0.35, -r * 1.5).stroke({ color: dark, width: r * 0.06, cap: 'round' });
      g.circle(-r * 0.14, -r * 0.9, r * 0.08).fill(0x1e2a0a);
      g.circle(r * 0.14, -r * 0.9, r * 0.08).fill(0x1e2a0a);
      g.circle(-r * 0.16, -r * 0.93, r * 0.025).fill(0xffffff);
      g.circle(r * 0.12, -r * 0.93, r * 0.025).fill(0xffffff);
      break;
    }
    case 'spider': {
      for (let side = -1; side <= 1; side += 2) {
        for (let i = 0; i < 4; i++) {
          const a = Math.PI * (0.2 + i * 0.2);
          const y1 = -r * 0.2 + (i - 1.5) * r * 0.3;
          g.moveTo(side * r * 0.35, y1)
            .lineTo(side * r * 0.95 * Math.sin(a), y1 - r * 0.5 * Math.cos(a))
            .lineTo(side * r * 1.32 * Math.sin(a), y1 - r * 1.05 * Math.cos(a))
            .stroke({ color: c, width: r * 0.07, cap: 'round' });
        }
      }
      g.circle(0, r * 0.25, r * 0.6).fill(c).stroke({ color: 0x0f0a12, width: 2.2 });
      g.poly([-r * 0.14, r * 0.05, r * 0.14, r * 0.05, 0, r * 0.42]).stroke({ color: 0xff4d4d, width: r * 0.05, alpha: 0.9 });
      g.circle(0, -r * 0.3, r * 0.38).fill(c).stroke({ color: 0x0f0a12, width: 2 });
      g.circle(-r * 0.16, -r * 0.42, r * 0.05).fill(0xff4d4d);
      g.circle(r * 0.16, -r * 0.42, r * 0.05).fill(0xff4d4d);
      g.circle(-r * 0.1, -r * 0.52, r * 0.045).fill(0xff4d4d);
      g.circle(r * 0.1, -r * 0.52, r * 0.045).fill(0xff4d4d);
      g.poly([-r * 0.2, -r * 0.62, -r * 0.1, -r * 0.85, -r * 0.02, -r * 0.65]).fill(0x0f0a12);
      g.poly([r * 0.2, -r * 0.62, r * 0.1, -r * 0.85, r * 0.02, -r * 0.65]).fill(0x0f0a12);
      break;
    }
    case 'ladybug': {
      for (let i = -1; i <= 1; i++) {
        const y0 = i * r * 0.35;
        g.moveTo(-r * 0.5, y0).lineTo(-r * 0.95, y0 + r * 0.2).stroke({ color: 0x2a0f0a, width: r * 0.07, cap: 'round' });
        g.moveTo(r * 0.5, y0).lineTo(r * 0.95, y0 + r * 0.2).stroke({ color: 0x2a0f0a, width: r * 0.07, cap: 'round' });
      }
      g.ellipse(0, 0, r * 0.82, r * 0.9).fill(c).stroke({ color: 0x2a0f0a, width: 2.5 });
      g.moveTo(0, -r * 0.85).lineTo(0, r * 0.85).stroke({ color: 0x2a0f0a, width: 2 });
      g.circle(-r * 0.3, -r * 0.35, r * 0.14).fill(0x2a0f0a);
      g.circle(r * 0.3, -r * 0.35, r * 0.14).fill(0x2a0f0a);
      g.circle(-r * 0.32, r * 0.25, r * 0.11).fill(0x2a0f0a);
      g.circle(r * 0.32, r * 0.25, r * 0.11).fill(0x2a0f0a);
      g.ellipse(-r * 0.3, -r * 0.55, r * 0.14, r * 0.2).fill({ color: 0xffffff, alpha: 0.25 });
      g.circle(0, -r * 0.95, r * 0.3).fill(0x2a0f0a);
      g.moveTo(-r * 0.15, -r * 1.15).quadraticCurveTo(-r * 0.4, -r * 1.5, -r * 0.6, -r * 1.3).stroke({ color: 0x2a0f0a, width: r * 0.06, cap: 'round' });
      g.moveTo(r * 0.15, -r * 1.15).quadraticCurveTo(r * 0.4, -r * 1.5, r * 0.6, -r * 1.3).stroke({ color: 0x2a0f0a, width: r * 0.06, cap: 'round' });
      g.circle(-r * 0.13, -r * 0.98, r * 0.06).fill(0xffffff);
      g.circle(r * 0.13, -r * 0.98, r * 0.06).fill(0xffffff);
      break;
    }
    case 'bee': {
      g.ellipse(-r * 0.5, -r * 0.7, r * 0.3, r * 0.52).fill({ color: 0xffffff, alpha: 0.55 }).stroke({ color: 0x9ab8c9, width: 1.2 });
      g.ellipse(r * 0.5, -r * 0.7, r * 0.3, r * 0.52).fill({ color: 0xffffff, alpha: 0.55 }).stroke({ color: 0x9ab8c9, width: 1.2 });
      g.ellipse(0, -r * 0.05, r * 0.55, r * 0.95).fill(c).stroke({ color: 0x2a1f06, width: 2.2 });
      g.ellipse(0, -r * 0.35, r * 0.57, r * 0.16).fill(0x2a1f06);
      g.ellipse(0, r * 0.25, r * 0.55, r * 0.14).fill(0x2a1f06);
      g.circle(0, -r * 1.0, r * 0.3).fill(0x2a1f06);
      g.moveTo(-r * 0.12, -r * 1.28).lineTo(-r * 0.35, -r * 1.55).stroke({ color: 0x2a1f06, width: r * 0.06, cap: 'round' });
      g.moveTo(r * 0.12, -r * 1.28).lineTo(r * 0.35, -r * 1.55).stroke({ color: 0x2a1f06, width: r * 0.06, cap: 'round' });
      g.circle(-r * 0.15, -r * 1.03, r * 0.08).fill(0xffffff);
      g.circle(r * 0.15, -r * 1.03, r * 0.08).fill(0xffffff);
      g.circle(-r * 0.16, -r * 1.05, r * 0.035).fill(INK);
      g.circle(r * 0.14, -r * 1.05, r * 0.035).fill(INK);
      g.poly([-r * 0.07, r * 0.88, r * 0.07, r * 0.88, 0, r * 1.15]).fill(0x2a1f06);
      break;
    }
    case 'wasp': {
      g.ellipse(-r * 0.45, -r * 0.55, r * 0.28, r * 0.5).fill({ color: 0xfff3d9, alpha: 0.5 }).stroke({ color: 0x9ab8c9, width: 1.2 });
      g.ellipse(r * 0.45, -r * 0.55, r * 0.28, r * 0.5).fill({ color: 0xfff3d9, alpha: 0.5 }).stroke({ color: 0x9ab8c9, width: 1.2 });
      g.ellipse(0, r * 0.35, r * 0.4, r * 0.7).fill(c).stroke({ color: 0x3a2a06, width: 2.2 });
      g.ellipse(0, r * 0.12, r * 0.41, r * 0.15).fill(0x3a2a06);
      g.ellipse(0, r * 0.6, r * 0.38, r * 0.13).fill(0x3a2a06);
      g.circle(0, -r * 0.3, r * 0.17).fill(c).stroke({ color: 0x3a2a06, width: 1.6 });
      g.circle(0, -r * 0.72, r * 0.3).fill(c).stroke({ color: 0x3a2a06, width: 2 });
      g.circle(0, -r * 1.12, r * 0.26).fill(c).stroke({ color: 0x3a2a06, width: 1.8 });
      g.circle(-r * 0.13, -r * 1.16, r * 0.07).fill(INK);
      g.circle(r * 0.13, -r * 1.16, r * 0.07).fill(INK);
      g.moveTo(-r * 0.1, -r * 1.36).lineTo(-r * 0.32, -r * 1.6).stroke({ color: 0x3a2a06, width: r * 0.05, cap: 'round' });
      g.moveTo(r * 0.1, -r * 1.36).lineTo(r * 0.32, -r * 1.6).stroke({ color: 0x3a2a06, width: r * 0.05, cap: 'round' });
      g.poly([-r * 0.06, r * 1.0, r * 0.06, r * 1.0, 0, r * 1.3]).fill(0x3a2a06);
      for (let i = -1; i <= 1; i++) {
        const y0 = -r * 0.5 + i * r * 0.35;
        g.moveTo(-r * 0.25, y0).lineTo(-r * 0.7, y0 + r * 0.15).stroke({ color: 0x3a2a06, width: r * 0.05, cap: 'round' });
        g.moveTo(r * 0.25, y0).lineTo(r * 0.7, y0 + r * 0.15).stroke({ color: 0x3a2a06, width: r * 0.05, cap: 'round' });
      }
      break;
    }
    case 'worm': {
      for (let i = 0; i < 4; i++) {
        g.circle(0, -r * 0.75 + i * r * 0.5, r * 0.42).fill(c).stroke({ color: 0x5a3038, width: 2 });
      }
      for (const [yy, cc] of [[-0.5, -0.08], [0, 0.08], [0.5, 0.08]] as const) {
        g.moveTo(-r * 0.4, r * yy).quadraticCurveTo(0, r * (yy + cc), r * 0.4, r * yy).stroke({ color: 0x5a3038, width: 1.4, alpha: 0.6 });
      }
      g.circle(0, -r * 0.75, r * 0.42).fill(0xd9989a).stroke({ color: 0x5a3038, width: 2 });
      g.circle(-r * 0.13, -r * 0.85, r * 0.07).fill(INK);
      g.circle(r * 0.13, -r * 0.87, r * 0.07).fill(INK);
      g.circle(-r * 0.15, -r * 0.88, r * 0.025).fill(0xffffff);
      g.circle(r * 0.11, -r * 0.9, r * 0.025).fill(0xffffff);
      g.moveTo(-r * 0.12, -r * 0.62).quadraticCurveTo(0, -r * 0.52, r * 0.12, -r * 0.62).stroke({ color: INK, width: 1.2 });
      break;
    }
    case 'mantis': {
      for (const [sx, sy] of [[-r * 0.45, -r * 0.1], [r * 0.45, -r * 0.1], [-r * 0.42, r * 0.3], [r * 0.42, r * 0.3]] as const) {
        g.moveTo(sx, sy).lineTo(sx * 2.2, sy + r * 0.5).stroke({ color: 0x2f5a1e, width: r * 0.06, cap: 'round' });
      }
      g.ellipse(0, r * 0.35, r * 0.28, r * 0.8).fill(c).stroke({ color: 0x2f5a1e, width: 2 });
      g.moveTo(-r * 0.26, r * 0.2).quadraticCurveTo(0, r * 0.28, r * 0.26, r * 0.2).stroke({ color: 0x2f5a1e, width: 1.2, alpha: 0.6 });
      g.moveTo(-r * 0.28, r * 0.55).quadraticCurveTo(0, r * 0.63, r * 0.28, r * 0.55).stroke({ color: 0x2f5a1e, width: 1.2, alpha: 0.6 });
      g.ellipse(0, -r * 0.55, r * 0.26, r * 0.5).fill(c).stroke({ color: 0x2f5a1e, width: 2 });
      g.moveTo(-r * 0.3, -r * 0.85).lineTo(-r * 0.65, -r * 1.15).lineTo(-r * 0.85, -r * 0.75).stroke({ color: 0x5aa83a, width: r * 0.1, cap: 'round' });
      g.moveTo(r * 0.3, -r * 0.85).lineTo(r * 0.65, -r * 1.15).lineTo(r * 0.85, -r * 0.75).stroke({ color: 0x5aa83a, width: r * 0.1, cap: 'round' });
      g.circle(-r * 0.62, -r * 1.12, r * 0.035).fill(0x2f5a1e);
      g.circle(-r * 0.8, -r * 0.9, r * 0.035).fill(0x2f5a1e);
      g.circle(r * 0.62, -r * 1.12, r * 0.035).fill(0x2f5a1e);
      g.circle(r * 0.8, -r * 0.9, r * 0.035).fill(0x2f5a1e);
      g.poly([0, -r * 1.5, -r * 0.32, -r * 1.0, r * 0.32, -r * 1.0]).fill(c).stroke({ color: 0x2f5a1e, width: 2 });
      g.circle(-r * 0.18, -r * 1.14, r * 0.13).fill(0x8fcf6a).stroke({ color: 0x2f5a1e, width: 1.4 });
      g.circle(r * 0.18, -r * 1.14, r * 0.13).fill(0x8fcf6a).stroke({ color: 0x2f5a1e, width: 1.4 });
      g.circle(-r * 0.18, -r * 1.14, r * 0.05).fill(INK);
      g.circle(r * 0.18, -r * 1.14, r * 0.05).fill(INK);
      g.moveTo(-r * 0.1, -r * 1.42).lineTo(-r * 0.28, -r * 1.75).stroke({ color: 0x2f5a1e, width: r * 0.05, cap: 'round' });
      g.moveTo(r * 0.1, -r * 1.42).lineTo(r * 0.28, -r * 1.75).stroke({ color: 0x2f5a1e, width: r * 0.05, cap: 'round' });
      break;
    }
    case 'hive': {
      const hexPts = (cx: number, cy: number, R: number) => [
        cx, cy - R, cx + R * 0.87, cy - R * 0.5, cx + R * 0.87, cy + R * 0.5,
        cx, cy + R, cx - R * 0.87, cy + R * 0.5, cx - R * 0.87, cy - R * 0.5,
      ];
      g.poly(hexPts(-r * 0.55, -r * 0.45, r * 0.4)).fill(c).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly(hexPts(r * 0.55, -r * 0.45, r * 0.4)).fill(c).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly(hexPts(0, -r * 0.1, r * 0.45)).fill(0xd9a25a).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly(hexPts(-r * 0.55, r * 0.3, r * 0.4)).fill(c).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly(hexPts(r * 0.55, r * 0.3, r * 0.4)).fill(c).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly(hexPts(0, r * 0.68, r * 0.4)).fill(0xd9a25a).stroke({ color: 0x4a3010, width: 2.5 });
      g.poly([-r * 0.3, r * 0.75, -r * 0.16, r * 0.75, -r * 0.23, r * 1.15]).fill(0xffc14d);
      g.poly([r * 0.25, r * 0.95, r * 0.39, r * 0.95, r * 0.32, r * 1.3]).fill(0xffc14d);
      g.ellipse(-r * 0.75, -r * 1.1, r * 0.12, r * 0.16).fill(0xffd23f).stroke({ color: 0x2a1f06, width: 1 });
      g.ellipse(-r * 0.75, -r * 1.1, r * 0.12, r * 0.05).fill(0x2a1f06);
      g.ellipse(-r * 0.9, -r * 1.2, r * 0.09, r * 0.13).fill({ color: 0xffffff, alpha: 0.5 });
      g.ellipse(r * 0.75, -r * 1.2, r * 0.11, r * 0.15).fill(0xffd23f).stroke({ color: 0x2a1f06, width: 1 });
      g.ellipse(r * 0.75, -r * 1.2, r * 0.11, r * 0.04).fill(0x2a1f06);
      g.ellipse(r * 0.9, -r * 1.28, r * 0.08, r * 0.12).fill({ color: 0xffffff, alpha: 0.5 });
      break;
    }
  }

  if (tier !== 'common') {
    g.circle(0, 0, r + 5).stroke({ color: tierC, width: 3, alpha: 0.9 });
    g.circle(0, 0, r + 9).stroke({ color: tierC, width: 1.5, alpha: 0.35 });
  }
}

// =====================================================================
// 主角花朵：florr.io 风格笑脸花（r = 花朵半径）
// =====================================================================
export function drawHero(g: Graphics, r: number): void {
  g.clear();
  const c = 0xffd94a;
  const dark = 0xc99a22;
  // 外圈花瓣
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    g.circle(Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74, r * 0.46).fill(c).stroke({ color: dark, width: 2.5 });
  }
  // 内圈花瓣（交错）
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    g.circle(Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66, r * 0.4).fill(0xffe273).stroke({ color: dark, width: 2 });
  }
  // 花盘
  g.circle(0, 0, r * 0.62).fill(c).stroke({ color: dark, width: 2.5 });
  // 眼睛
  g.ellipse(-r * 0.22, -r * 0.08, r * 0.11, r * 0.16).fill(0x2a2210);
  g.ellipse(r * 0.22, -r * 0.08, r * 0.11, r * 0.16).fill(0x2a2210);
  g.circle(-r * 0.26, -r * 0.13, r * 0.035).fill(0xffffff);
  g.circle(r * 0.18, -r * 0.13, r * 0.035).fill(0xffffff);
  // 微笑
  g.poly([-r * 0.24, r * 0.14, -r * 0.12, r * 0.24, r * 0.12, r * 0.24, r * 0.24, r * 0.14, r * 0.14, r * 0.3, 0, r * 0.38, -r * 0.14, r * 0.3]).fill(0x2a2210);
  // 腮红
  g.circle(-r * 0.42, r * 0.12, r * 0.1).fill({ color: 0xff8fa3, alpha: 0.55 });
  g.circle(r * 0.42, r * 0.12, r * 0.1).fill({ color: 0xff8fa3, alpha: 0.55 });
}
