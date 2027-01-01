// 跨文件共享的视听常量（Canvas/VFX/反馈实际消费处）
// L2 UI 色板由 src/ui/base.css 的 :root 维护；L4 高危信号色跨场景锁死。

export const STYLE = {
  // L1 城市地面 / 道路
  ground: '#5a6670',
  road: '#474d56',
  roadLine: '#e8c33c',
  crosswalk: '#dfe3e6',
  sidewalk: '#6d7882',
  building: '#3d4650',
  buildingEdge: '#2c343c',
  safeZone: '#3fa8d8',
  safeZoneEdge: '#9fe0ff',
  // L3 主体
  heroBody: '#f4f7f9',
  heroCore: '#ffd23f',
  heroLeaf: '#6fbf5a',
  // L4 预警
  danger: '#ff3b3b',
  dangerDim: 'rgba(255,59,59,0.35)',
  warn: '#ffd23f',
  // 其它
  dropGlow: '#ffffff',
} as const;
