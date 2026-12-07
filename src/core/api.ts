import type { AccountSnapshot } from './types'
import { mockSnapshot } from './mock'

export interface WavesCredentials {
  token?: string
  userId?: string
  roleId?: string
  serverId?: string
  did?: string
}

export interface FetchOptions {
  includeDetails?: boolean
  forceRefresh?: boolean
}

const CREDENTIALS_KEY = 'wuwa-companion.credentials'

export function loadCredentials(): WavesCredentials {
  try {
    const raw = localStorage.getItem(CREDENTIALS_KEY)
    return raw ? (JSON.parse(raw) as WavesCredentials) : {}
  } catch {
    return {}
  }
}

export function saveCredentials(credentials: WavesCredentials): void {
  localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials))
}

export function clearCredentials(): void {
  localStorage.removeItem(CREDENTIALS_KEY)
}

export async function fetchSnapshot(
  credentials: WavesCredentials,
  options: FetchOptions = {},
): Promise<AccountSnapshot> {
  if (!credentials.token) {
    return mockSnapshot
  }

  // Phase 1: 真实接口接入点。库洛接口为非公开接口，字段可能变动，
  // 接入时需做版本容错并遵守 Kuro-API-Collection (MPL-2.0) 的署名要求。
  void options
  throw new Error('真实 API 适配器尚未接入，请清空凭据以使用演示数据')
}
