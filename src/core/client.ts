export interface PublicAccount {
  id: string
  name: string
  phone: string
  userId: string
  roleId: string
  serverId: string
  createdAt: number
}

interface ApiResult<T> {
  ok: boolean
  data?: T
  error?: string
  tokenExpired?: boolean
}

/** 后端识别到库街区 token 失效时返回 401 + tokenExpired 标记 */
export class TokenExpiredError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TokenExpiredError'
  }
}

export const TOKEN_EXPIRED_EVENT = 'wuwa:token-expired'

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })
  const payload = (await response.json()) as ApiResult<T> & T
  if (payload?.tokenExpired === true) {
    const message = payload.error || '登录状态已失效，请重新登录'
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(TOKEN_EXPIRED_EVENT, { detail: { message } }))
    }
    throw new TokenExpiredError(message)
  }
  if (!response.ok) {
    throw new Error(payload.error || `请求失败 ${response.status}`)
  }
  return payload as T
}

export interface SmsResult {
  code: number
  msg?: string
  needCaptcha?: boolean
  sent?: boolean
  captchaId?: string
}

export function getCaptchaId() {
  return request<{ captchaId: string }>('/api/captcha/id')
}

export function sendSmsCode(phone: string, geeTestData?: string) {
  return request<SmsResult>('/api/login/sms', {
    method: 'POST',
    body: JSON.stringify({ phone, geeTestData }),
  })
}

export function login(phone: string, code: string) {
  return request<{ code: number; account?: PublicAccount; msg?: string }>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ phone, code }),
  })
}

export function listAccounts() {
  return request<{ accounts: PublicAccount[]; activeId: string | null }>('/api/accounts')
}

export function setActiveAccount(id: string) {
  return request<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(id)}/active`, {
    method: 'POST',
  })
}

export function removeAccount(id: string) {
  return request<{ ok: boolean }>(`/api/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

import type { AccountSnapshot } from './types'

export function getSnapshot() {
  return request<AccountSnapshot>('/api/snapshot')
}

/** 强制同步：通知库洛刷新游戏数据后全量重拉（较慢，约十几秒） */
export function syncSnapshot() {
  return request<AccountSnapshot>('/api/sync', { method: 'POST' })
}

/** 单个签到的结果（社区签到 / 游戏签到通用） */
export interface SignInPart {
  ok: boolean
  message: string
  signed?: boolean
  reward?: string
  days?: number
  makeUp?: number
  period?: string
  todayReward?: { name: string; quantity: number } | null
}

/** 合并签到结果：bbs=库街区社区签到，game=鸣潮游戏签到活动 */
export interface SignInResult {
  ok: boolean
  message: string
  bbs?: SignInPart
  game?: SignInPart
  // 兼容旧单签到结构的字段
  signed?: boolean
  days?: number
  makeUp?: number
  period?: string
  todayReward?: { name: string; quantity: number } | null
  reward?: string
}

export function getSignInInfo() {
  return request<SignInResult>('/api/signin/info')
}

export function doSignIn() {
  return request<SignInResult>('/api/signin', { method: 'POST' })
}

/** 自动签到设置 */
export interface AutoSignSettings {
  enabled: boolean
  time: string
  lastRun: string | null
  lastRunDate: string | null
  lastResult: string | null
}
export function getAutoSignSettings() {
  return request<AutoSignSettings>('/api/settings/auto-sign')
}
export function setAutoSignSettings(patch: { enabled?: boolean; time?: string }) {
  return request<AutoSignSettings>('/api/settings/auto-sign', {
    method: 'POST',
    body: JSON.stringify(patch),
  })
}

export function getGuideRoles() {
  return request<{ code: number; data: GuideRole[] }>('/api/guide/role/avatar/list')
}

/** 武器图标映射（从角色详情缓存聚合）：weaponId -> { name, icon } */
export function getWeaponIcons() {
  return request<{ code: number; icons: Record<string, { name: string; icon: string }> }>('/api/gacha/weapon-icons')
}

export function getGuideIntroductions(roleGbId: string) {
  return request<{ code: number; data: GuideIntro[] }>(
    `/api/guide/introduction/list?roleGbId=${encodeURIComponent(roleGbId)}`,
  )
}

export function getGuideDetail(id: number | string) {
  return request<{ code: number; data: GuideDetail }>(
    `/api/guide/introduction/info?id=${encodeURIComponent(String(id))}`,
  )
}

export interface GuideRole {
  roleGbId: string
  cardPictureUrl?: string
  star: number
  texts: { language: string; name: string }[]
}

export interface GuideIntro {
  id: number
  role: GuideRole
  baseTexts?: { language: string; introductionName: string; introductionSource: string }[]
}

export interface GuideDetail {
  id: number
  role: GuideRole
  baseTexts?: { language: string; introductionName: string; introductionSource: string; introductionDescription?: string }[]
  teammate?: {
    items: {
      main?: GuideRole
      spares?: GuideRole[]
      texts?: { language: string; description?: string }[]
    }[]
  }
  weapon?: {
    items: { star: number; texts: { language: string; name: string; effectDescription?: string }[] }[]
  }
  echo?: Record<string, unknown>
  roleSkill?: Record<string, unknown>
  roleResonance?: Record<string, unknown>
  roleAttribute?: Record<string, unknown>
}

export interface GachaCredentials {
  recordId: string
  playerId: string
  serverId: string
  cardPoolId: string
  cardPoolType: number
  languageCode: string
}

export function parseGachaLink(input: string): GachaCredentials {
  const trimmed = input.trim()
  if (trimmed.startsWith('{')) {
    const obj = JSON.parse(trimmed) as Record<string, unknown>
    return {
      recordId: String(obj.recordId || ''),
      playerId: String(obj.playerId || ''),
      serverId: String(obj.serverId || ''),
      cardPoolId: String(obj.cardPoolId || ''),
      cardPoolType: Number(obj.cardPoolType || 1),
      languageCode: String(obj.languageCode || 'zh-Hans'),
    }
  }
  const withProtocol = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`
  const url = new URL(withProtocol)
  const hash = url.hash.replace(/^#\/?/, '')
  const params = new URLSearchParams(hash.includes('?') ? hash.split('?')[1] : hash)
  return {
    recordId: params.get('record_id') || '',
    playerId: params.get('player_id') || '',
    serverId: params.get('svr_id') || '',
    cardPoolId: params.get('resources_id') || '',
    cardPoolType: Number(params.get('gacha_type') || 1),
    languageCode: params.get('lang') || 'zh-Hans',
  }
}

export async function queryGacha(credentials: GachaCredentials) {
  return request<{
    code?: number
    message?: string
    data?: GachaRecord[] | { list?: GachaRecord[] }
  }>('/api/gacha/query', {
    method: 'POST',
    body: JSON.stringify(credentials),
  })
}

/** 从本机鸣潮客户端日志中读取当前唤取记录链接 */
export function getClientGachaLink() {
  return request<{ ok: boolean; url?: string; source?: string; error?: string }>('/api/gacha/client-link', {
    method: 'POST',
  })
}

export interface GachaRecord {
  resourceId?: string | number
  name?: string
  qualityLevel?: number
  resourceType?: string
  time?: string
  id?: string
  count?: number
  cardPoolType?: number
  cardPoolName?: string
}

export function saveGachaRecords(uid: string, data: unknown) {
  return request<{ ok: boolean }>('/api/gacha/records', {
    method: 'POST',
    body: JSON.stringify({ uid, data }),
  })
}

export function loadGachaRecords(uid: string) {
  return request<{ list: GachaRecord[] }>(`/api/gacha/records?uid=${encodeURIComponent(uid)}`)
}
