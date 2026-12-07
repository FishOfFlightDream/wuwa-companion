export interface EchoSubStat {
  name: string
  value: string
}

export interface Echo {
  id: string
  name: string
  cost: 1 | 3 | 4
  level: number
  mainStat: string
  subStats: EchoSubStat[]
  set: string
  score: number
  icon?: string
}

export interface Weapon {
  name: string
  level: number
  rarity: number
  resonance: number
  effect: string
  icon?: string
}

export interface Skill {
  name: string
  type: string
  level: number
}

export interface Character {
  id: string
  name: string
  element: string
  elementId?: number
  weaponType: string
  weaponTypeId?: number
  level: number
  chain: number
  star?: number
  breach?: number
  icon?: string
  pic?: string
  acronym?: string
  skillTotal?: number
  stats: { name: string; value: string }[]
  skills: Skill[]
  weapon: Weapon | null
  echoes: Echo[]
}

/** 玩家自定义队伍配置（库街区接口不含队伍数据，本地保存） */
export interface TeamPreset {
  id: string
  name: string
  memberIds: string[]
}

export interface DailyData {
  energy: { cur: number; total: number; fullAt?: number }
  liveness: { cur: number; total: number }
  storeEnergy: { cur: number; total: number }
  battlePass: { name: string; cur: number; total: number }[]
}

export interface AccountSnapshot {
  roleId: string
  name: string
  level: number
  worldLevel: number
  characters: Character[]
  daily: DailyData
  updatedAt: string
  meta?: {
    calabash?: Record<string, unknown>
    achievementCount?: number
    errors?: Record<string, string | null>
  }
  error?: string
}
