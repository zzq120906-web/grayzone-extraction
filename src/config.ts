import { defineGameConfig, type AssetUri, type UiScript } from '@seastar/liko3d';
import assetManifest from '@seastar/game-asset-manifest/virtual';
import { HudUi } from './ui/hud';
import { BriefingUi } from './ui/briefing';
import { SettlementUi } from './ui/settlement';
import hudHtml from './ui/hud.html?raw';
import briefingHtml from './ui/briefing.html?raw';
import settlementHtml from './ui/settlement.html?raw';

export interface LootEntry {
  id: string;
  name: string;
  value: number;
  kind: string;
}

export type GamePhase = 'briefing' | 'raid' | 'extracted' | 'killed';
export type DifficultyId = 'normal' | 'classified' | 'secret';
export type WeaponId = 'pistol' | 'mp9' | 'ak74';
export type MedId = 'bandage' | 'medkit' | 'syringe';
export type ContainerId = 'backpack' | 'chestrig' | 'securecase';

export interface GameData {
  phase: GamePhase;
  difficulty: DifficultyId;
  weaponId: WeaponId;
  medId: MedId;
  containerId: ContainerId;
  hp: number;
  armor: number;
  ammo: number;
  reserve: number;
  medCount: number;
  kills: number;
  lootValue: number;
  lootCount: number;
  bagOpen: boolean;
  extractProgress: number;
  raidTime: number;
  moveSpeed: number;
  alertRadius: number;
  extractChannel: number;
  lootList: LootEntry[];
}

interface LoadingOptions {
  title?: string;
  message?: string;
  showIcon?: boolean;
  background?: string;
  backgroundImage?: AssetUri;
  textColor?: string;
  accent?: string;
}

export const loading: LoadingOptions = {
  title: '灰区撤离',
  message: '正在进入厂区…',
  showIcon: false,
  background: 'radial-gradient(ellipse at 50% 30%, #1c252c, #080b10 78%)',
  textColor: '#e8eef0',
  accent: '#7d9aa5',
};

// Keep this literal structure: the balance editor locates data/schema fields statically.
export const config = defineGameConfig<GameData>({
  app: {
    width: 1280,
    height: 720,
    resizeMode: 'fill',
  },
  manifest: assetManifest,
  ui: {
    hud: { html: hudHtml, script: HudUi as unknown as new () => UiScript },
    briefing: { html: briefingHtml, script: BriefingUi as unknown as new () => UiScript },
    settlement: { html: settlementHtml, script: SettlementUi as unknown as new () => UiScript },
  },
  initialUi: ['briefing'],
  data: {
    phase: 'briefing',
    difficulty: 'normal',
    weaponId: 'pistol',
    medId: 'bandage',
    containerId: 'backpack',
    hp: 100,
    armor: 50,
    ammo: 12,
    reserve: 36,
    medCount: 2,
    kills: 0,
    lootValue: 0,
    lootCount: 0,
    bagOpen: false,
    extractProgress: 0,
    raidTime: 0,
    moveSpeed: 4.6,
    alertRadius: 20,
    extractChannel: 3.0,
    lootList: [] as LootEntry[],
  },
  dataSchema: {
    difficulty: {
      title: '战局难度',
      group: '战备',
      options: ['normal', 'classified', 'secret'],
    },
    weaponId: {
      title: '主武器',
      group: '战备',
      options: ['pistol', 'mp9', 'ak74'],
    },
    medId: {
      title: '药品',
      group: '战备',
      options: ['bandage', 'medkit', 'syringe'],
    },
    containerId: {
      title: '容器',
      group: '战备',
      options: ['backpack', 'chestrig', 'securecase'],
    },
    hp: { title: '生命', group: '状态', min: 1, max: 100, step: 1, readonly: true },
    armor: { title: '护甲', group: '状态', min: 0, max: 100, step: 1, readonly: true },
    moveSpeed: { title: '移动速度', group: '战局', min: 2, max: 8, step: 0.1 },
    alertRadius: { title: '警戒半径', group: '战局', min: 10, max: 30, step: 1 },
    extractChannel: { title: '撤离读条(秒)', group: '战局', min: 1, max: 6, step: 0.5 },
  },
});
