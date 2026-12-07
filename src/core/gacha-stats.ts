import type { GachaRecord } from './client'

/** 官方唤取记录支持的卡池类型（无 7） */
export const GACHA_TYPES = [
  { type: 1, name: '角色活动唤取', short: '角色活动', pity5: 80 },
  { type: 2, name: '武器活动唤取', short: '武器活动', pity5: 80 },
  { type: 3, name: '角色常驻唤取', short: '角色常驻', pity5: 80 },
  { type: 4, name: '武器常驻唤取', short: '武器常驻', pity5: 80 },
  { type: 5, name: '新手唤取', short: '新手', pity5: 50 },
  { type: 6, name: '新手自选唤取', short: '新手自选', pity5: 80 },
  { type: 8, name: '角色新旅唤取', short: '角色新旅', pity5: 80 },
  { type: 9, name: '武器新旅唤取', short: '武器新旅', pity5: 80 },
  { type: 10, name: '角色联动唤取', short: '角色联动', pity5: 80 },
  { type: 11, name: '武器联动唤取', short: '武器联动', pity5: 80 },
  { type: 12, name: '角色忆旅唤取', short: '角色忆旅', pity5: 80 },
  { type: 13, name: '武器忆旅唤取', short: '武器忆旅', pity5: 80 },
] as const

export function gachaTypeName(type?: number | string): string {
  const t = Number(type)
  return GACHA_TYPES.find((g) => g.type === t)?.name || (type ? String(type) : '未知卡池')
}

export function pity5Threshold(type?: number): number {
  const found = GACHA_TYPES.find((g) => g.type === Number(type))
  return found ? found.pity5 : 80
}

/**
 * 增量合并：保留本地历史（含已超出官方 180 天窗口的记录），新数据覆盖同指纹旧数据。
 * 去重键含同秒序号，避免把十连中的重复抽取误删。
 */
export function mergeGachaRecords(local: GachaRecord[], incoming: GachaRecord[]): GachaRecord[] {
  // 官方返回是「新→旧」，assignRecordIds 已 reverse 成真实抽卡顺序（旧→新，含同秒内部）。
  // 本次官方数据覆盖 180 天窗口；local 里不在本次数据中的是窗口外的更早历史。
  // 合并顺序必须是：更早历史在前 + 本次官方数据在后，整体保持「旧→新」。
  // 绝不按 time 字符串重排：同秒十连的内部先后来自官方返回顺序，重排会打乱它。
  const incomingIds = new Set(incoming.map((r) => r.id).filter(Boolean))
  const historic = local.filter((r) => !r.id || !incomingIds.has(r.id))
  return [...historic, ...incoming]
}

/**
 * 为导入的一批官方记录生成稳定 id（兼容后续合并与导出）。
 * 同秒同资源按出现顺序编号，保证十连重复不被吞。
 */
export function assignRecordIds(records: GachaRecord[], type: number): GachaRecord[] {
  // 官方按「新→旧」返回，同秒十连内部也是新→旧。先整体反转为真实抽卡顺序「旧→新」，
  // 这样同秒内的先后才与游戏一致，保底/垫抽/出金花费才准确。
  const ordered = [...records].reverse()
  const counter = new Map<string, number>()
  return ordered.map((raw) => {
    const time = String(raw.time || '')
    const resourceId = String(raw.resourceId ?? '')
    const base = `${type}|${time}|${resourceId}`
    const seq = (counter.get(base) || 0) + 1
    counter.set(base, seq)
    const timeDigits = time.replace(/\D/g, '')
    // id 必须含 resourceId：同秒十连里 9 个不同资源会拿到相同 seq，
    // 若只用 ${type}-${time}-${seq} 会产生 165 组重复 id，破坏去重与导出。
    const id = `${type}-${timeDigits}-${resourceId}-${seq}`
    return {
      ...raw,
      resourceId,
      id,
      cardPoolType: type,
      // 官方返回的 cardPoolType 是中文池名（如「角色精准调谐」），保留为展示名
      cardPoolName: String((raw as { cardPoolType?: unknown }).cardPoolType || ''),
    }
  })
}

export interface PityInfo {
  /** 距上次出金（>= rank）的抽数 */
  current: number
  threshold: number
  /** 距离保底还剩几抽 */
  distance: number
  /** 0 - 1 */
  progress: number
  /** 平均几抽出一星（仅统计 == rank） */
  average: number | null
  /** 刚好 rank 星的次数 */
  count: number
}

/** 保底进度：current 以 >= rank 重置，average 以 == rank 命中（与第三方工具一致） */
export function computePity(records: GachaRecord[], threshold: number, rank: number): PityInfo {
  let current = 0
  let pure = 0
  let hits = 0
  let found = false
  let pureLocked = false

  for (let i = records.length - 1; i >= 0; i -= 1) {
    const quality = Number(records[i].qualityLevel) || 0
    if (quality >= rank) {
      found = true
    } else if (!found) {
      current += 1
    }
    if (quality === rank) {
      hits += 1
      pureLocked = true
    } else if (!pureLocked) {
      pure += 1
    }
  }

  const completed = records.length - pure
  return {
    current,
    threshold,
    distance: Math.max(0, threshold - current),
    progress: threshold > 0 ? Math.min(1, current / threshold) : 0,
    average: hits > 0 ? completed / hits : null,
    count: hits,
  }
}

export interface PoolStats {
  type: number
  name: string
  total: number
  count5: number
  count4: number
  count3: number
  rate5: number
  rate4: number
  rate3: number
  pity5: PityInfo
  pity4: PityInfo
}

/** 计算统计；type 省略时统计传入的全部记录 */
export function computePoolStats(records: GachaRecord[], type?: number): PoolStats {
  const pool = type === undefined ? records : records.filter((r) => Number(r.cardPoolType) === type)
  let count5 = 0
  let count4 = 0
  let count3 = 0
  for (const r of pool) {
    const q = Number(r.qualityLevel) || 0
    if (q === 5) count5 += 1
    else if (q === 4) count4 += 1
    else if (q === 3) count3 += 1
  }
  const total = pool.length
  const rate = (n: number) => (total > 0 ? n / total : 0)
  return {
    type: type ?? 0,
    name: type === undefined ? '全部卡池' : gachaTypeName(type),
    total,
    count5,
    count4,
    count3,
    rate5: rate(count5),
    rate4: rate(count4),
    rate3: rate(count3),
    pity5: computePity(pool, pity5Threshold(type), 5),
    pity4: computePity(pool, 10, 4),
  }
}

export interface FiveStarEntry {
  resourceId: string
  name: string
  resourceType: string
  count: number
}

/** 5★ 总览：按资源去重并统计次数 */
export function computeFiveStarOverview(records: GachaRecord[]): FiveStarEntry[] {
  const map = new Map<string, FiveStarEntry>()
  for (const r of records) {
    if (Number(r.qualityLevel) !== 5) continue
    const key = String(r.resourceId ?? r.name ?? '')
    const entry = map.get(key) || {
      resourceId: key,
      name: r.name || '未知',
      resourceType: r.resourceType || '',
      count: 0,
    }
    entry.count += 1
    map.set(key, entry)
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

/** 常驻五星角色（活动池抽到这些 = 歪） */
const STANDARD_FIVE_STAR_CHARACTERS = new Set(['维里奈', '安可', '卡卡罗', '鉴心', '凌阳'])
/**
 * 存在「歪 / 不歪」概念的角色活动池。
 * 鸣潮武器活动池 5★ 必定为当期 UP 武器（官方规则，无 50/50），不存在歪，
 * 因此不能纳入判定，否则会把武器池的 UP 混进角色池歪率、拉低真实歪率。
 */
const OFF_BANNER_POOL_TYPES = new Set([1, 8, 10, 12])
/** 常驻池类型（用于数据驱动地收集常驻五星资源） */
const STANDARD_POOL_TYPES = new Set([3, 4])

export type OffBannerResult = 'off' | 'up' | null

/**
 * 判断一次五星是否「歪」。
 * - 仅角色活动池(1/8/10/12)判定；武器活动池 5★ 必 UP、常驻池与新手池均无歪概念；
 * - 常驻五星角色按名单判断；
 * - 若活动池里出现常驻池(type 3/4)五星 resourceId 也记为歪（数据驱动兜底）。
 */
export function judgeOffBanner(
  record: GachaRecord,
  standardResourceIds: Set<string> = new Set(),
): OffBannerResult {
  if (Number(record.qualityLevel) !== 5) return null
  const type = Number(record.cardPoolType)
  if (!OFF_BANNER_POOL_TYPES.has(type)) return null
  const name = String(record.name || '')
  const isStandardChar = STANDARD_FIVE_STAR_CHARACTERS.has(name)
  const isStandardRes = standardResourceIds.has(String(record.resourceId ?? ''))
  return isStandardChar || isStandardRes ? 'off' : 'up'
}

/** 从全部记录中收集常驻池出现过的五星资源 ID（数据驱动，自动适配版本新增） */
export function collectStandardFiveStarIds(records: GachaRecord[]): Set<string> {
  const set = new Set<string>()
  for (const r of records) {
    if (Number(r.qualityLevel) !== 5) continue
    if (STANDARD_POOL_TYPES.has(Number(r.cardPoolType))) {
      set.add(String(r.resourceId ?? ''))
    }
  }
  return set
}

export interface FiveStarTimelineEntry {
  time: string
  name: string
  resourceId: string
  resourceType: string
  /** 这个金花了多少抽（所属卡池内，距上一次五星的抽数） */
  cost: number
  type: number
  poolName: string
  /** 'off' 歪 / 'up' 不歪 / null 常驻池不适用 */
  offBanner: OffBannerResult
}

/**
 * 全部五星出金顺序（由新到旧）。
 * 每个金的花费抽数在其所属卡池内独立计算，避免综合视图跨池串计数。
 */
export function computeFiveStarTimeline(records: GachaRecord[]): FiveStarTimelineEntry[] {
  const standardIds = collectStandardFiveStarIds(records)
  // 按卡池分组，各自从新到旧统计每次出金花费
  const byPool = new Map<number, GachaRecord[]>()
  for (const r of records) {
    const type = Number(r.cardPoolType) || 0
    if (!byPool.has(type)) byPool.set(type, [])
    byPool.get(type)!.push(r)
  }

  const result: FiveStarTimelineEntry[] = []
  for (const [type, pool] of byPool) {
    // 关键：records 已是真实抽卡顺序「旧→新」（assignRecordIds 里反转过，含同秒内部先后）。
    // "这个金花了多少抽" = 距上一次五星的抽数，直接顺序累计即可。
    // 不要按 time 字符串 sort：同秒十连的先后会被打乱，且整体 reverse 会把第一条金算成垫抽。
    let since = 0
    for (const r of pool) {
      if (Number(r.qualityLevel) === 5) {
        result.push({
          time: r.time || '',
          name: r.name || '未知',
          resourceId: String(r.resourceId ?? ''),
          resourceType: r.resourceType || '',
          cost: since + 1,
          type,
          poolName: gachaTypeName(type),
          offBanner: judgeOffBanner(r, standardIds),
        })
        since = 0
      } else {
        since += 1
      }
    }
  }
  // 汇总后按时间由新到旧展示
  return result.sort((a, b) => b.time.localeCompare(a.time))
}

/** 活动池歪/不歪汇总 */
export interface OffBannerSummary {
  total: number
  up: number
  off: number
  rate: number
}

export function computeOffBannerSummary(timeline: FiveStarTimelineEntry[]): OffBannerSummary {
  const judged = timeline.filter((e) => e.offBanner !== null)
  const up = judged.filter((e) => e.offBanner === 'up').length
  const off = judged.length - up
  return {
    total: judged.length,
    up,
    off,
    rate: judged.length ? off / judged.length : 0,
  }
}

export interface TypeDistribution {
  name: string
  count: number
}

/** 物品类型分布（角色 / 武器 / 道具） */
export function computeTypeDistribution(records: GachaRecord[]): TypeDistribution[] {
  const map = new Map<string, number>()
  for (const r of records) {
    const name = r.resourceType || '其他'
    map.set(name, (map.get(name) || 0) + 1)
  }
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
}
