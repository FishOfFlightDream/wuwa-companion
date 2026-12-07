import type { AccountSnapshot, Character } from './types'

const changli: Character = {
  id: 'changli',
  name: '长离',
  element: '热熔',
  weaponType: '迅刀',
  level: 90,
  chain: 2,
  stats: [
    { name: '生命', value: '13,812' },
    { name: '攻击', value: '2,104' },
    { name: '暴击率', value: '71.8%' },
    { name: '暴击伤害', value: '268.4%' },
    { name: '共鸣效率', value: '112.0%' },
  ],
  skills: [
    { name: '普攻 · 焱燚', type: '常态攻击', level: 10 },
    { name: '共鸣技能 · 炽羽', type: '共鸣技能', level: 10 },
    { name: '共鸣解放 · 燎原', type: '共鸣解放', level: 10 },
    { name: '变奏技能 · 离火', type: '变奏技能', level: 10 },
  ],
  weapon: {
    name: '死与舞',
    level: 90,
    rarity: 5,
    resonance: 3,
    effect: '攻击提升 18%，施放共鸣技能后共鸣技能伤害加成提升',
  },
  echoes: [
    {
      id: 'e1',
      name: '凌冽决断之心',
      cost: 4,
      level: 25,
      mainStat: '暴击率 22.0%',
      subStats: [
        { name: '暴击伤害', value: '14.4%' },
        { name: '攻击', value: '9.0%' },
      ],
      set: '凝夜白霜',
      score: 92,
    },
    {
      id: 'e2',
      name: '凝夜白霜',
      cost: 3,
      level: 25,
      mainStat: '热熔伤害加成 30.0%',
      subStats: [{ name: '暴击率', value: '10.5%' }],
      set: '凝夜白霜',
      score: 88,
    },
    {
      id: 'e3',
      name: '凝夜白霜',
      cost: 3,
      level: 25,
      mainStat: '热熔伤害加成 30.0%',
      subStats: [{ name: '共鸣效率', value: '12.4%' }],
      set: '凝夜白霜',
      score: 81,
    },
    {
      id: 'e4',
      name: '轻云出月',
      cost: 1,
      level: 25,
      mainStat: '攻击 18.0%',
      subStats: [{ name: '暴击率', value: '7.8%' }],
      set: '轻云出月',
      score: 79,
    },
    {
      id: 'e5',
      name: '轻云出月',
      cost: 1,
      level: 25,
      mainStat: '攻击 18.0%',
      subStats: [{ name: '暴击伤害', value: '15.6%' }],
      set: '轻云出月',
      score: 84,
    },
  ],
}

const verina: Character = {
  id: 'verina',
  name: '维里奈',
  element: '草',
  weaponType: '法器',
  level: 90,
  chain: 0,
  stats: [
    { name: '生命', value: '19,420' },
    { name: '攻击', value: '1,588' },
    { name: '暴击率', value: '42.0%' },
    { name: '共鸣效率', value: '168.0%' },
  ],
  skills: [
    { name: '普攻 · 光缕', type: '常态攻击', level: 6 },
    { name: '共鸣技能 · 春生', type: '共鸣技能', level: 10 },
    { name: '共鸣解放 · 万木', type: '共鸣解放', level: 10 },
  ],
  weapon: {
    name: 'Varuna',
    level: 70,
    rarity: 4,
    resonance: 5,
    effect: '共鸣效率提升，施放共鸣技能时回复协奏能量',
  },
  echoes: [
    {
      id: 'v1',
      name: '鸣钟之龟',
      cost: 4,
      level: 21,
      mainStat: '治疗加成 20.0%',
      subStats: [{ name: '共鸣效率', value: '11.0%' }],
      set: '轻云出月',
      score: 76,
    },
  ],
}

const jinhsi: Character = {
  id: 'jinhsi',
  name: '今汐',
  element: '衍射',
  weaponType: '长刃',
  level: 80,
  chain: 1,
  stats: [
    { name: '攻击', value: '2,340' },
    { name: '暴击率', value: '68.0%' },
    { name: '暴击伤害', value: '242.0%' },
  ],
  skills: [
    { name: '普攻 · 岁月', type: '常态攻击', level: 8 },
    { name: '共鸣技能 · 时序', type: '共鸣技能', level: 8 },
    { name: '共鸣解放 · 天工', type: '共鸣解放', level: 8 },
  ],
  weapon: {
    name: '时和岁丰',
    level: 80,
    rarity: 5,
    resonance: 1,
    effect: '共鸣技能伤害加成提升',
  },
  echoes: [],
}

export const mockSnapshot: AccountSnapshot = {
  roleId: '10xxxxxxxx',
  name: '漂泊者',
  level: 61,
  worldLevel: 8,
  characters: [changli, verina, jinhsi],
  daily: {
    energy: { cur: 186, total: 240 },
    liveness: { cur: 100, total: 100 },
    storeEnergy: { cur: 2, total: 480 },
    battlePass: [
      { name: '电台等级', cur: 52, total: 0 },
      { name: '本周经验', cur: 10000, total: 10000 },
    ],
  },
  updatedAt: new Date().toISOString(),
}
