import { defineGameConfig } from '@seastar/liko';
import gameScene from './scenes/game.json';
import { GameDirector } from './scripts/GameDirector';
import appHtml from './ui/app.html?raw';
import { AppUi } from './ui/AppUi';

export const loadingBackground = 'radial-gradient(circle at 50% 40%, #124a63 0%, #0b2433 70%)';

export type GameData = {
  phase: string;
  username: string;
  isAdmin: boolean;
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpNext: number;
  stars: number;
  mapId: number;
  panel: string;
  toast: string;
  toastSeq: number;
};

const initialData: GameData = {
  phase: 'login',
  username: '',
  isAdmin: false,
  hp: 140,
  maxHp: 140,
  level: 1,
  xp: 0,
  xpNext: 50,
  stars: 0,
  mapId: 1,
  panel: '',
  toast: '',
  toastSeq: 0,
};

export const config = defineGameConfig({
  app: {
    width: 1920,
    height: 1088,
    backgroundColor: '#0b2433',
    scaleMode: 'contain',
    autoResize: true,
    physics: { enabled: false },
  },
  fragments: {},
  scripts: {
    'scripts/GameDirector.ts': GameDirector,
  },
  scenes: {
    game: { id: 'game', scene: gameScene },
    app: { id: 'app', html: appHtml, script: AppUi },
  },
  popups: {},
  events: {
    'loadout-changed': '装备栏变化',
    'settings-changed': '设置偏好变化',
    'account-refresh': '账号数据刷新',
  },
  data: initialData,
  dataSchema: {},
});

export const initialScenes = ['game', 'app'] as const;
