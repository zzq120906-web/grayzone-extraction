/** 武器、药品、容器、变卖物与难度的静态数值表。 */

export interface WeaponDef {
  id: string;
  name: string;
  damage: number;
  magSize: number;
  reserve: number;
  interval: number;
  reload: number;
  sfx: 'shoot-pistol' | 'shoot-rifle';
  barrel: number;
  metal: string;
  desc: string;
}

export interface MedDef {
  id: string;
  name: string;
  heal: number;
  count: number;
  desc: string;
}

export interface ContainerDef {
  id: string;
  name: string;
  slots: number;
  desc: string;
}

export type LootKind = 'valuable' | 'ammo' | 'med' | 'weapon';

export interface LootDef {
  id: string;
  name: string;
  value: number;
  kind: LootKind;
  color: string;
}

export interface DifficultyDef {
  id: 'normal' | 'classified' | 'secret';
  name: string;
  enemyCount: number;
  enemyHp: number;
  enemyDamage: number;
  lootMultiplier: number;
  alertRadius: number;
  desc: string;
}

export const WEAPONS: WeaponDef[] = [
  {
    id: 'pistol',
    name: 'P-9 手枪',
    damage: 25,
    magSize: 12,
    reserve: 36,
    interval: 0.28,
    reload: 1.4,
    sfx: 'shoot-pistol',
    barrel: 0.22,
    metal: '#3c434a',
    desc: '制式半自动手枪，可靠但火力有限',
  },
  {
    id: 'mp9',
    name: 'MP-9 冲锋枪',
    damage: 18,
    magSize: 30,
    reserve: 90,
    interval: 0.09,
    reload: 1.8,
    sfx: 'shoot-rifle',
    barrel: 0.26,
    metal: '#2f353b',
    desc: '高射速全自动冲锋枪，近战压制',
  },
  {
    id: 'ak74',
    name: 'AK-74 步枪',
    damage: 38,
    magSize: 30,
    reserve: 90,
    interval: 0.12,
    reload: 2.1,
    sfx: 'shoot-rifle',
    barrel: 0.34,
    metal: '#41484e',
    desc: '中口径突击步枪，单发伤害高',
  },
];

export const MEDS: MedDef[] = [
  { id: 'bandage', name: '绷带', heal: 30, count: 2, desc: '快速包扎，回复 30 生命' },
  { id: 'medkit', name: '急救包', heal: 70, count: 1, desc: '大额包扎，回复 70 生命' },
  { id: 'syringe', name: '止痛注射器', heal: 40, count: 1, desc: '瞬间回复 40 生命' },
];

export const CONTAINERS: ContainerDef[] = [
  { id: 'backpack', name: '小型背包', slots: 6, desc: '6 格拾取空间' },
  { id: 'chestrig', name: '战术弹挂', slots: 10, desc: '10 格拾取空间' },
  { id: 'securecase', name: '保险箱', slots: 6, desc: '6 格，阵亡保留一半高价值物' },
];

export const LOOT_TABLE: LootDef[] = [
  { id: 'radio', name: '军用电台', value: 1200, kind: 'valuable', color: '#6b5a3a' },
  { id: 'watch', name: '金表', value: 2600, kind: 'valuable', color: '#c8a24a' },
  { id: 'flask', name: '军用酒壶', value: 900, kind: 'valuable', color: '#5a4638' },
  { id: 'documents', name: '情报文件', value: 1800, kind: 'valuable', color: '#8a8f92' },
  { id: 'electronics', name: '电子元件', value: 700, kind: 'valuable', color: '#3f5a6b' },
  { id: 'necklace', name: '金项链', value: 3200, kind: 'valuable', color: '#d4af37' },
  { id: 'bolts', name: '螺栓套件', value: 500, kind: 'valuable', color: '#7d8285' },
  { id: 'ammo-box', name: '步枪弹药盒', value: 350, kind: 'ammo', color: '#4a5245' },
  { id: 'med-bag', name: '战地医疗包', value: 600, kind: 'med', color: '#7a3b3b' },
  { id: 'spare-weapon', name: '备用枪械', value: 1500, kind: 'weapon', color: '#3c434a' },
];

export const DIFFICULTIES: DifficultyDef[] = [
  {
    id: 'normal',
    name: '普通',
    enemyCount: 3,
    enemyHp: 100,
    enemyDamage: 8,
    lootMultiplier: 1.0,
    alertRadius: 18,
    desc: '低威胁巡逻，适合熟悉厂区',
  },
  {
    id: 'classified',
    name: '机密',
    enemyCount: 4,
    enemyHp: 140,
    enemyDamage: 12,
    lootMultiplier: 1.6,
    alertRadius: 22,
    desc: '更多警戒兵，物资价值提升',
  },
  {
    id: 'secret',
    name: '绝密',
    enemyCount: 5,
    enemyHp: 180,
    enemyDamage: 16,
    lootMultiplier: 2.3,
    alertRadius: 26,
    desc: '精锐驻守，高价值物资最多',
  },
];

export function weaponById(id: string): WeaponDef {
  return WEAPONS.find(item => item.id === id) ?? WEAPONS[0]!;
}

export function medById(id: string): MedDef {
  return MEDS.find(item => item.id === id) ?? MEDS[0]!;
}

export function containerById(id: string): ContainerDef {
  return CONTAINERS.find(item => item.id === id) ?? CONTAINERS[0]!;
}

export function difficultyById(id: string): DifficultyDef {
  return DIFFICULTIES.find(item => item.id === id) ?? DIFFICULTIES[0]!;
}
