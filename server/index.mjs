import express from 'express'
import cors from 'cors'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DATA_DIR = path.join(__dirname, '..', 'data')
fs.mkdirSync(DATA_DIR, { recursive: true })

const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json')
const GACHA_DIR = path.join(DATA_DIR, 'gacha')
fs.mkdirSync(GACHA_DIR, { recursive: true })

const KURO = 'https://api.kurobbs.com'
const GUIDE = 'https://guide-server.aki-game.com'
const GACHA = 'https://gmserver-api.aki-game2.com'
// 库街区官网 H5 登录使用的极验 v4 captchaId（从其前端资源提取）
const CAPTCHA_ID = 'ec4aa4174277d822d73f2442a165a2cd'

const MOBILE_HEADERS = {
  'User-Agent': 'okhttp/3.11.0',
  source: 'android',
  'Content-Type': 'application/x-www-form-urlencoded',
  devCode: '073A9EFAC18FC50616DD15808DAE719DBCB904B7',
  distinct_id: '96b1567b-b5e6-422f-a1dd-7cb1e58c5db7',
  countryCode: 'CN',
  lang: 'zh-Hans',
  version: '2.4.4',
}

// H5 端短信接口必须用 h5 请求头 + 本地生成的 32 位 devCode，
// 与极验 captchaId 所属的 H5 应用匹配，否则验证数据会被判无效。
const H5_DEV_CODE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
const H5_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
  source: 'h5',
  'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8',
  devCode: H5_DEV_CODE,
  distinct_id: H5_DEV_CODE,
  countryCode: 'CN',
  lang: 'zh-Hans',
  version: '2.4.4',
}

function readAccounts() {
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'))
  } catch {
    return { accounts: [], activeId: null }
  }
}

function writeAccounts(data) {
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(data, null, 2), { mode: 0o600 })
}

function mask(value) {
  if (!value) return ''
  const text = String(value)
  if (text.length <= 8) return text.slice(0, 2) + '****'
  return text.slice(0, 4) + '****' + text.slice(-4)
}

function publicAccount(account) {
  return {
    id: account.id,
    name: account.name,
    phone: account.phone ? mask(account.phone) : '',
    userId: account.userId,
    roleId: account.roleId,
    serverId: account.serverId,
    createdAt: account.createdAt,
  }
}

function activeAccount() {
  const store = readAccounts()
  return store.accounts.find((a) => a.id === store.activeId) || store.accounts[0] || null
}

// ===== token 失效识别：库街区凭据过期/被挤下线时统一抛此错误 =====
class TokenExpiredError extends Error {
  constructor(message = '登录状态已失效，请重新登录') {
    super(message)
    this.name = 'TokenExpiredError'
  }
}

function isTokenExpired(result) {
  if (!result || typeof result !== 'object') return false
  if (Number(result.code) === 220) return true
  const msg = String(result.msg || result.message || '')
  return /token.{0,6}(失效|过期|无效)|登录状态.{0,6}失效|登录已失效/.test(msg)
}

function sendError(res, error) {
  if (error instanceof TokenExpiredError) {
    return res.status(401).json({ error: error.message, tokenExpired: true })
  }
  return res.status(500).json({ error: String(error instanceof Error ? error.message : error) })
}

// 签到接口常见返回码 → 友好中文提示
const SIGNIN_CODE_MESSAGES = {
  1511: '今天已经签到过了，明天再来吧',
  15001: '未查询到签到活动配置，请稍后重试或检查账号',
  220: '登录状态已失效，请重新登录',
}
function signinMessage(code, msg) {
  return SIGNIN_CODE_MESSAGES[Number(code)] || msg || `签到请求失败（${code}）`
}

const BBS_SIGN_REMARK = '用户签到'

/** 查询库街区社区签到状态：任务接口里 remark=用户签到 的完成次数决定今日是否已签 */
async function getBbsSignStatus(account) {
  const result = await kuroRequest('/encourage/level/getTaskProcess', {
    account,
    autoParams: false,
    body: { gameId: 0 },
  })
  if (result?.code !== 200) {
    return { ok: false, signed: false, message: signinMessage(result?.code, result?.msg) }
  }
  const tasks = parseData(result.data)?.dailyTask || []
  const task = (Array.isArray(tasks) ? tasks : []).find(
    (t) => String(t?.remark || '').includes('签到'),
  )
  const signed = task ? Number(task.completeTimes || 0) >= Number(task.needActionTimes || 1) : false
  const gold = Number(task?.gainGold || 0)
  return {
    ok: true,
    signed,
    message: signed ? '今日已签到' : '今日尚未签到，可以签到',
    reward: gold ? `${gold} 库币` : '',
  }
}

/** 执行库街区社区签到：gameId=2（社区），接口 /user/signIn */
async function doBbsSign(account) {
  const result = await kuroRequest('/user/signIn', {
    account,
    autoParams: false,
    body: { gameId: 2 },
  })
  if (result?.code === 200 || result?.code === 1511) {
    return { ok: true, message: signinMessage(result.code, result.msg) }
  }
  return { ok: false, message: signinMessage(result?.code, result?.msg) }
}

/** 执行一次完整的签到（社区 + 游戏两项），供手动按钮与定时任务共用 */
async function performSignIn(account) {
  const month = String(new Date().getMonth() + 1).padStart(2, '0')
  const [bbsSettled, gameSettled] = await Promise.allSettled([
    doBbsSign(account),
    (async () => {
      const result = await kuroRequest('/encourage/signIn/v2', {
        account,
        userIdAsRoleId: true,
        body: { reqMonth: month },
      })
      if (result?.code === 1511) return { ok: true, message: signinMessage(result.code, result.msg) }
      if (result?.code !== 200) return { ok: false, message: signinMessage(result?.code, result?.msg) }
      let reward = ''
      try {
        const record = await kuroRequest('/encourage/signIn/queryRecordV2', { account, userIdAsRoleId: true })
        const list = parseData(record?.data)
        const first = Array.isArray(list) ? list[0] : null
        if (first?.goodsName) reward = `${first.goodsName} ×${first.goodsNum}`
      } catch { /* 签到成功但奖品查询失败不影响结果 */ }
      return { ok: true, message: reward ? `签到成功，获得 ${reward}` : '签到成功', reward }
    })(),
  ])
  for (const settled of [bbsSettled, gameSettled]) {
    if (settled.status === 'rejected' && settled.reason instanceof TokenExpiredError) throw settled.reason
  }
  const bbs = bbsSettled.status === 'fulfilled' ? bbsSettled.value : { ok: false, message: '社区签到失败' }
  const game = gameSettled.status === 'fulfilled' ? gameSettled.value : { ok: false, message: '游戏签到失败' }
  return { ok: bbs.ok || game.ok, message: '', bbs, game }
}

// ===== 自动签到设置存储 =====
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json')
const DEFAULT_SETTINGS = {
  autoSignIn: {
    enabled: false,
    time: '00:30',
    lastRun: null,        // 上次执行时间（ISO）
    lastRunDate: null,    // 上次执行日期 YYYY-MM-DD，防同日重复
    lastResult: null,     // 上次执行结果摘要
  },
}
function readSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'))
    return {
      autoSignIn: { ...DEFAULT_SETTINGS.autoSignIn, ...(raw.autoSignIn || {}) },
    }
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_SETTINGS))
  }
}
function writeSettings(data) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(data, null, 2), { mode: 0o600 })
}

const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) KuroGameBox/2.9.1'

function iosHeaders(account, { token = false, bat = null } = {}) {
  const headers = {
    'User-Agent': IOS_UA,
    source: 'ios',
    'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
    version: '2.9.1',
    devCode: `192.168.0.1, ${IOS_UA}`,
  }
  if (account?.did) headers.did = account.did
  if (token && account?.token) headers.token = account.token
  if (bat) headers['b-at'] = bat
  return headers
}

function parseData(value) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

async function postForm(endpoint, body, headers) {
  const form = new URLSearchParams()
  for (const [key, value] of Object.entries(body)) {
    if (value !== undefined && value !== null && value !== '') form.append(key, String(value))
  }
  const response = await fetch(`${KURO}${endpoint}`, {
    method: 'POST',
    headers,
    body: form,
  })
  const text = await response.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`库街区接口返回非 JSON（${response.status}）：${text.slice(0, 60)}`)
  }
}

// 新版数据接口需要先换取游戏访问令牌 b-at
async function requestBat(account) {
  const result = await postForm(
    '/aki/roleBox/requestToken',
    { serverId: account.serverId, roleId: account.roleId },
    iosHeaders(account, { token: true }),
  )
  if (isTokenExpired(result)) throw new TokenExpiredError()
  const data = parseData(result.data)
  const bat = data?.accessToken || data?.token || (typeof data === 'string' ? data : null)
  if (!bat) throw new Error(`获取游戏访问令牌失败（${result.code}）：${result.msg || ''}`)
  return bat
}

async function gameData(account, bat, endpoint, extra = {}) {
  const result = await postForm(
    endpoint,
    { gameId: 3, serverId: account.serverId, roleId: account.roleId, ...extra },
    iosHeaders(account, { bat }),
  )
  if (isTokenExpired(result)) throw new TokenExpiredError()
  if (result.code !== 200 && result.code !== 10902) {
    throw new Error(`${endpoint} 返回 ${result.code}：${result.msg || ''}`)
  }
  return parseData(result.data)
}

// 保留用于角色列表（登录时）
// userIdAsRoleId: 签到类接口要求 userId 传游戏角色 ID（roleId），而非库街区账号 userId
// autoParams: 是否自动注入 gameId=3/userId/roleId 等默认参数（社区签到用 gameId=2/0，需关闭）
async function kuroRequest(endpoint, { account, body = {}, headers = {}, userIdAsRoleId = false, autoParams = true } = {}) {
  const form = new URLSearchParams()
  for (const [key, value] of Object.entries(body)) {
    if (value !== undefined && value !== null && value !== '') form.append(key, String(value))
  }
  if (account && autoParams) {
    if (!form.has('gameId')) form.append('gameId', '3')
    const userId = userIdAsRoleId ? (account.roleId || account.userId) : account.userId
    if (userId && !form.has('userId')) form.append('userId', userId)
    if (account.roleId && !form.has('roleId')) form.append('roleId', account.roleId)
    if (account.serverId && !form.has('serverId')) form.append('serverId', account.serverId)
    if (!form.has('channelId')) form.append('channelId', '19')
    if (!form.has('countryCode')) form.append('countryCode', '1')
  }
  const response = await fetch(`${KURO}${endpoint}`, {
    method: 'POST',
    headers: { ...MOBILE_HEADERS, ...(account?.token ? { token: account.token } : {}), ...headers },
    body: form,
  })
  const result = await response.json()
  if (isTokenExpired(result)) throw new TokenExpiredError()
  return result
}

async function getRoleList(account) {
  const result = await kuroRequest('/gamer/role/list', { account })
  const raw = result?.data
  const list = Array.isArray(raw) ? raw : raw?.list || []
  return list
}

const app = express()
app.use(cors({ origin: true }))
app.use(express.json({ limit: '10mb' }))

app.get('/api/health', (_req, res) => res.json({ ok: true }))
app.get('/api/captcha/id', (_req, res) => res.json({ captchaId: CAPTCHA_ID }))

app.post('/api/login/sms', async (req, res) => {
  try {
    const { phone, geeTestData } = req.body
    if (!phone) return res.status(400).json({ error: '缺少手机号' })
    // 库街区短信接口：code=200 但 data.geeTest=true 时短信并未发送，
    // 必须先完成极验并把 getValidate() 结果作为 geeTestData 重试。
    const body = { mobile: phone, countryCode: 'CN' }
    if (geeTestData) body.geeTestData = geeTestData
    const result = await fetch(`${KURO}/user/getSmsCodeForH5`, {
      method: 'POST',
      headers: H5_HEADERS,
      body: new URLSearchParams(body),
    }).then((r) => r.json())
    const needCaptcha = result.code === 200 && result.data?.geeTest === true
    const sent = result.code === 200 && result.data?.geeTest === false
    console.log('[sms]', mask(phone), 'geeTestData:', geeTestData ? 'yes' : 'no',
      '=> code:', result.code, 'geeTest:', result.data?.geeTest, 'msg:', result.msg)
    res.json({ ...result, needCaptcha, sent, captchaId: CAPTCHA_ID })
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

app.post('/api/login', async (req, res) => {
  try {
    const { phone, code } = req.body
    if (!phone || !code) return res.status(400).json({ error: '缺少手机号或验证码' })
    const result = await fetch(`${KURO}/user/sdkLogin`, {
      method: 'POST',
      headers: MOBILE_HEADERS,
      body: new URLSearchParams({ mobile: phone, code, countryCode: 'CN' }),
    }).then((r) => r.json())
    if (result.code !== 200) return res.json(result)

    const data = typeof result.data === 'string' ? JSON.parse(result.data) : result.data
    const account = {
      id: crypto.randomUUID(),
      name: `漂泊者 ${phone.slice(-4)}`,
      phone,
      token: data.token || data.tokenRaw,
      userId: String(data.userId || ''),
      did: data.did || crypto.randomUUID(),
      distinct_id: data.distinct_id || crypto.randomUUID(),
      roleId: '',
      serverId: '',
      createdAt: Date.now(),
    }

    try {
      const roles = await getRoleList(account)
      const ww = roles.find((role) => String(role.gameId) === '3' || role.gameName?.includes('鸣潮'))
      if (ww) {
        account.roleId = String(ww.roleId || '')
        account.serverId = String(ww.serverId || '')
        // 顶栏/账号名使用游戏内昵称（roleName），而非「漂泊者 + 手机尾号」
        if (ww.roleName) account.name = String(ww.roleName)
      }
    } catch {
      // 角色列表获取失败不阻断登录
    }

    const store = readAccounts()
    store.accounts = store.accounts.filter((a) => a.phone !== phone)
    store.accounts.push(account)
    store.activeId = account.id
    writeAccounts(store)
    res.json({ code: 200, account: publicAccount(account) })
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

app.get('/api/accounts', (_req, res) => {
  const store = readAccounts()
  res.json({
    accounts: store.accounts.map(publicAccount),
    activeId: store.activeId,
  })
})

// 武器图标映射：从角色详情缓存里聚合已见过的武器（weaponId -> {name, icon}）。
// 抽卡记录只有 weaponId，没有图标，前端据此给武器出金格子配图。
app.get('/api/gacha/weapon-icons', (_req, res) => {
  const map = {}
  for (const entry of DETAIL_CACHE.values()) {
    const w = entry?.detail?.weaponData?.weapon
    if (w?.weaponId && w?.weaponIcon) {
      map[String(w.weaponId)] = { name: w.weaponName || '', icon: w.weaponIcon }
    }
  }
  res.json({ code: 200, icons: map })
})

app.post('/api/accounts/:id/active', (req, res) => {
  const store = readAccounts()
  if (!store.accounts.some((a) => a.id === req.params.id)) {
    return res.status(404).json({ error: '账号不存在' })
  }
  store.activeId = req.params.id
  writeAccounts(store)
  res.json({ ok: true })
})

app.delete('/api/accounts/:id', (req, res) => {
  const store = readAccounts()
  store.accounts = store.accounts.filter((a) => a.id !== req.params.id)
  if (store.activeId === req.params.id) store.activeId = store.accounts[0]?.id || null
  writeAccounts(store)
  res.json({ ok: true })
})

app.get('/api/snapshot/raw', async (_req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    const bat = await requestBat(account)
    const [base, roleData, calabash, widget] = await Promise.allSettled([
      gameData(account, bat, '/aki/roleBox/akiBox/baseData'),
      gameData(account, bat, '/aki/roleBox/akiBox/roleData'),
      gameData(account, bat, '/aki/roleBox/akiBox/calabashData'),
      postForm('/gamer/widget/game3/refresh', { type: '2', sizeType: '1' }, iosHeaders(account, { token: true, bat })),
    ])
    const unwrap = (r) => r.status === 'fulfilled' ? (parseData(r.value?.data) ?? r.value) : { error: String(r.reason) }
    res.json({
      account: publicAccount(account),
      bat: bat.slice(0, 8) + '...',
      base: unwrap(base),
      roleData: unwrap(roleData),
      calabash: unwrap(calabash),
      widget: unwrap(widget),
    })
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

app.get('/api/role/:id/detail', async (req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    const bat = await requestBat(account)
    const data = await gameData(account, bat, '/aki/roleBox/akiBox/getRoleDetail', { id: req.params.id })
    res.json(data)
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

// 角色详情缓存：roleId -> { at, detail }
const DETAIL_CACHE = new Map()
const DETAIL_TTL = 10 * 60 * 1000
const DETAIL_CACHE_FILE = path.join(DATA_DIR, 'detail-cache.json')
try {
  const cached = JSON.parse(fs.readFileSync(DETAIL_CACHE_FILE, 'utf8'))
  for (const [k, v] of Object.entries(cached)) DETAIL_CACHE.set(k, v)
} catch {}

function saveDetailCache() {
  try {
    fs.writeFileSync(DETAIL_CACHE_FILE, JSON.stringify(Object.fromEntries(DETAIL_CACHE)))
  } catch {}
}

async function getRoleDetailCached(account, bat, roleId) {
  const cached = DETAIL_CACHE.get(String(roleId))
  if (cached && Date.now() - cached.at < DETAIL_TTL) return cached.detail
  const detail = await gameData(account, bat, '/aki/roleBox/akiBox/getRoleDetail', { id: roleId })
  DETAIL_CACHE.set(String(roleId), { at: Date.now(), detail })
  saveDetailCache()
  return detail
}

// widget 实时数据缓存：refresh 接口偶发返回空数据，缓存上次成功结果兜底
const WIDGET_CACHE_FILE = path.join(DATA_DIR, 'widget-cache.json')
let widgetCache = {}
try { widgetCache = JSON.parse(fs.readFileSync(WIDGET_CACHE_FILE, 'utf8')) } catch {}
function saveWidgetCache() {
  try { fs.writeFileSync(WIDGET_CACHE_FILE, JSON.stringify(widgetCache)) } catch {}
}
function getWidgetFreshness(w) {
  // 判断 widget 是否含有有效体力字段（失败时对象存在但字段全缺/为 0）
  const e = w?.energyData
  return e && typeof e.cur === 'number' && e.total > 0
}
function cachedWidget(account) {
  const c = widgetCache[String(account.roleId)]
  return c && typeof c.at === 'number' ? c.data : null
}

function mapCharacter(role, detail) {
  const d = detail || {}
  const name = role.roleName || d.role?.roleName || '未知角色'
  const stats = (d.roleAttributeList || []).map((a) => ({
    name: a.attributeName,
    value: String(a.attributeValue ?? ''),
  }))
  const skills = (d.skillList || [])
    .filter((s) => s.skill && s.activeBranch !== true)
    .map((s) => ({ name: s.skill.name, type: s.skill.type || '', level: Number(s.level || 0) }))
  const wd = d.weaponData || {}
  const weapon = wd.weapon ? {
    name: wd.weapon.weaponName || '',
    level: Number(wd.level || 0),
    rarity: Number(wd.weapon.weaponStarLevel || 0),
    resonance: Number(wd.resonLevel || 0),
    effect: wd.weapon.weaponEffectName || wd.weapon.effectDescription || '',
    icon: wd.weapon.weaponIcon || '',
  } : null
  const echoes = (d.phantomData?.equipPhantomList || []).map((p, i) => {
    const main = (p.mainProps || []).filter((m) => m.valid)
    const mainStat = main.map((m) => `${m.attributeName} ${m.attributeValue}`).join(' / ')
    return {
      id: String(p.phantomProp?.phantomPropId || i),
      name: p.phantomProp?.name || '未知声骸',
      cost: Number(p.cost || 0),
      level: Number(p.level || 0),
      mainStat,
      subStats: [],
      set: p.fetterDetail?.name || '',
      score: 0,
      icon: p.phantomProp?.iconUrl || '',
    }
  })
  return {
    id: String(role.roleId),
    name,
    element: role.attributeName || d.role?.attributeName || '',
    elementId: Number(role.attributeId || d.role?.attributeId || 0),
    weaponType: role.weaponTypeName || d.role?.weaponTypeName || '',
    weaponTypeId: Number(role.weaponTypeId || 0),
    level: Number(role.level || 0),
    chain: Number(role.chainUnlockNum || 0),
    star: Number(role.starLevel || 0),
    breach: Number(role.breach || 0),
    icon: role.roleIconUrl || d.role?.roleIconUrl || '',
    pic: role.rolePicUrl || d.role?.rolePicUrl || '',
    acronym: role.acronym || d.role?.acronym || '',
    skillTotal: Number(role.totalSkillLevel || 0),
    stats,
    skills,
    weapon,
    echoes,
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * 构建账号快照。
 * force=true（强制同步）：先调 refreshData 让库洛服务端同步游戏数据，清本地缓存后全量重拉。
 * force=false（快速刷新）：保留详情缓存，速度更快。
 */
async function buildSnapshot(account, { force = false } = {}) {
  const bat = await requestBat(account)
  if (force) {
    try { await gameData(account, bat, '/aki/roleBox/akiBox/refreshData') } catch { /* 刷新失败仍继续拉取 */ }
    DETAIL_CACHE.clear(); saveDetailCache()
    widgetCache = {}; saveWidgetCache()
    await sleep(1500) // 等库洛服务端完成同步
  }
  const [base, roleData, calabash, widget] = await Promise.allSettled([
      gameData(account, bat, '/aki/roleBox/akiBox/baseData'),
      gameData(account, bat, '/aki/roleBox/akiBox/roleData'),
      gameData(account, bat, '/aki/roleBox/akiBox/calabashData'),
      postForm('/gamer/widget/game3/refresh', { type: '2', sizeType: '1' }, iosHeaders(account, { token: true, bat })),
    ])
    const val = (r) => r.status === 'fulfilled' ? r.value : null
    const unwrap = (r) => r.status === 'fulfilled' ? (parseData(r.value?.data) ?? r.value) : null
    const baseData = val(base) || {}
    let widgetData = unwrap(widget) || {}
    if (!getWidgetFreshness(widgetData)) {
      widgetData = cachedWidget(account) || widgetData
    } else {
      widgetCache[String(account.roleId)] = { at: Date.now(), data: widgetData }
      saveWidgetCache()
    }
    const roles = (val(roleData)?.roleList || [])

    // 并发拉取角色详情（限流 4）
    const details = new Array(roles.length).fill(null)
    let cursor = 0
    const workers = Array.from({ length: Math.min(4, roles.length) }, async () => {
      while (cursor < roles.length) {
        const i = cursor++
        try {
          details[i] = await getRoleDetailCached(account, bat, roles[i].roleId)
        } catch {
          details[i] = null
        }
      }
    })
    await Promise.all(workers)

    const characters = roles.map((r, i) => mapCharacter(r, details[i]))
    // 官方小组件用的是 widget 实时接口；baseData 里的 energy/liveness 是过期字段，
    // 会显示成 107/240、0/100 这类错误值，因此这里一律以 widget 为准。
    const we = widgetData.energyData || {}
    const wl = widgetData.livenessData || {}
    const ws = widgetData.storeEnergyData || {}
    const daily = {
      energy: {
        cur: Number(we.cur ?? 0),
        total: Number(we.total ?? 240),
        fullAt: Number(we.refreshTimeStamp || 0) || undefined,
      },
      liveness: {
        cur: Number(wl.cur ?? 0),
        total: Number(wl.total ?? 100),
      },
      storeEnergy: {
        cur: Number(ws.cur ?? 0),
        total: Number(ws.total ?? 480),
      },
      battlePass: (widgetData.battlePassData || []).map((b) => ({
        name: b.name || '',
        cur: Number(b.cur || 0),
        total: Number(b.total || 0),
      })),
    }
    // 游戏内昵称：优先用实时数据，并把变化同步回账号存储，
    // 这样顶栏下拉框（读 account.name）在游戏内改名后也能自动更新。
    const gameName = baseData.name || widgetData.roleName || account.name
    if (gameName && gameName !== account.name) {
      const store = readAccounts()
      const target = store.accounts.find((a) => a.id === account.id)
      if (target) {
        target.name = String(gameName)
        account.name = String(gameName)
        writeAccounts(store)
      }
    }
    return {
      roleId: String(account.roleId || ''),
      name: gameName,
      level: Number(baseData.level || 0),
      worldLevel: Number(baseData.worldLevel || 0),
      characters,
      daily,
      updatedAt: new Date().toISOString(),
      meta: {
        calabash: val(calabash),
        achievementCount: baseData.achievementCount,
        synced: force,
        errors: {
          roleData: roleData.status === 'rejected' ? String(roleData.reason) : null,
        },
      },
    }
}

app.get('/api/snapshot', async (_req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    res.json(await buildSnapshot(account, { force: false }))
  } catch (error) {
    sendError(res, error)
  }
})

// 强制同步：调库洛 refreshData + 清缓存 + 全量重拉角色详情
app.post('/api/sync', async (_req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    res.json(await buildSnapshot(account, { force: true }))
  } catch (error) {
    sendError(res, error)
  }
})

app.get('/api/signin/info', async (_req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    // 两块独立查询，互不影响：社区签到 + 鸣潮游戏签到活动
    const [bbsSettled, gameSettled] = await Promise.allSettled([
      getBbsSignStatus(account),
      (async () => {
        // 游戏签到接口要求 userId=roleId（游戏角色 ID）
        const result = await kuroRequest('/encourage/signIn/initSignInV2', { account, userIdAsRoleId: true })
        if (result?.code !== 200) {
          return { ok: false, message: signinMessage(result?.code, result?.msg) }
        }
        const data = parseData(result.data) || {}
        const signed = data.isSigIn === true || data.isSigIn === 1
        const goods = Array.isArray(data.signInGoodsConfigs) ? data.signInGoodsConfigs : []
        return {
          ok: true,
          signed,
          message: signed ? '今日已签到' : '今日尚未签到，可以签到',
          days: Number(data.sigInNum || 0),
          makeUp: Number(data.omissionNnm || 0),
          period: `${data.eventStartTimes || ''} ~ ${data.eventEndTimes || ''}`.trim(),
          todayReward: signed && goods.length ? {
            name: goods[Math.max(0, Number(data.sigInNum || 1) - 1) % goods.length]?.goodsName || '',
            quantity: goods[Math.max(0, Number(data.sigInNum || 1) - 1) % goods.length]?.goodsNum || 0,
          } : null,
        }
      })(),
    ])
    const bbs = bbsSettled.status === 'fulfilled' ? bbsSettled.value : { ok: false, message: '社区签到状态查询失败' }
    const game = gameSettled.status === 'fulfilled' ? gameSettled.value : { ok: false, message: '游戏签到状态查询失败' }
    // 若任一是 token 失效（query 内部抛出的 TokenExpiredError），向上抛以触发 401
    for (const settled of [bbsSettled, gameSettled]) {
      if (settled.status === 'rejected' && settled.reason instanceof TokenExpiredError) throw settled.reason
    }
    res.json({ ok: bbs.ok || game.ok, message: '', bbs, game })
  } catch (error) {
    sendError(res, error)
  }
})

app.post('/api/signin', async (_req, res) => {
  const account = activeAccount()
  if (!account) return res.status(401).json({ error: '请先登录' })
  try {
    res.json(await performSignIn(account))
  } catch (error) {
    sendError(res, error)
  }
})

// ===== 自动签到设置接口 =====
app.get('/api/settings/auto-sign', (_req, res) => {
  res.json(readSettings().autoSignIn)
})

app.post('/api/settings/auto-sign', (req, res) => {
  const settings = readSettings()
  if (typeof req.body?.enabled === 'boolean') settings.autoSignIn.enabled = req.body.enabled
  if (typeof req.body?.time === 'string' && /^\d{2}:\d{2}$/.test(req.body.time)) {
    settings.autoSignIn.time = req.body.time
  }
  writeSettings(settings)
  res.json(settings.autoSignIn)
})

app.get('/api/guide/*path', async (req, res) => {
  try {
    const endpoint = req.params.path.join('/')
    const query = new URLSearchParams(req.query)
    const url = `${GUIDE}/${endpoint}${query.toString() ? '?' + query : ''}`
    const response = await fetch(url, { headers: { 'x-language': 'zh-Hans' } })
    res.json(await response.json())
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

/* ---------- 从本机鸣潮客户端日志提取唤取记录链接 ---------- */
const GACHA_URL_MARKERS = [
  'https://aki-gm-resources.aki-game.com/aki/gacha/index.html#/record',
  'https://aki-gm-resources.aki-game.net/aki/gacha/index.html#/record',
  'https://aki-gm-resources-oversea.aki-game.com/aki/gacha/index.html#/record',
  'https://aki-gm-resources-oversea.aki-game.net/aki/gacha/index.html#/record',
]

function findGameRoots() {
  const roots = []
  if (process.platform === 'win32') {
    try {
      const output = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'Wuthering Waves.exe' } | Select-Object -ExpandProperty ExecutablePath"],
        { encoding: 'utf8', timeout: 5000 },
      )
      for (const line of output.split(/\r?\n/)) {
        const exe = line.trim()
        if (!exe) continue
        roots.push(path.dirname(exe))
        roots.push(path.dirname(path.dirname(exe)))
      }
    } catch {
      // 找不到运行中的客户端时，继续尝试常见安装目录
    }
    for (const drive of ['C', 'D', 'E', 'F', 'G', 'H']) {
      roots.push(`${drive}:\\Wuthering Waves\\Wuthering Waves Game`)
      roots.push(`${drive}:\\Wuthering Waves Game`)
      roots.push(`${drive}:\\WeGameApps\\WeGameApps\\Wuthering Waves(2002137)`)
    }
  }
  return [...new Set(roots.filter(Boolean))]
}

function readLogBuffer(file) {
  try {
    return fs.readFileSync(file)
  } catch (error) {
    if (process.platform !== 'win32') throw error
    const safePath = file.replace(/'/g, "''")
    const script = `$fs=[IO.File]::Open('${safePath}',[IO.FileMode]::Open,[IO.FileAccess]::Read,([IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete)); $ms=[IO.MemoryStream]::new(); $fs.CopyTo($ms); [Convert]::ToHexString($ms.ToArray()); $ms.Dispose(); $fs.Dispose()`
    const hex = execFileSync('powershell.exe', ['-NoProfile', '-Command', script], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      timeout: 15000,
    }).trim()
    return Buffer.from(hex, 'hex')
  }
}

function decryptClientLog(buffer) {
  const output = Buffer.from(buffer)
  for (let i = 0; i < output.length; i += 1) {
    const byte = output[i]
    output[i] = byte ^ ((byte & 1) ? 0xa5 : 0xef)
  }
  return output.toString('utf8')
}

function extractGachaUrl(text) {
  let bestIndex = -1
  for (const marker of GACHA_URL_MARKERS) {
    const index = text.lastIndexOf(marker)
    if (index > bestIndex) bestIndex = index
  }
  if (bestIndex < 0) return null
  const rest = text.slice(bestIndex)
  const end = rest.search(/[\s"'<>\\]/)
  return (end < 0 ? rest : rest.slice(0, end)).trim()
}

function collectLogCandidates() {
  const candidates = []
  for (const root of findGameRoots()) {
    const logsDir = path.join(root, 'Client', 'Saved', 'Logs')
    const clientLog = path.join(logsDir, 'Client.log')
    if (fs.existsSync(clientLog)) candidates.push(clientLog)

    if (fs.existsSync(logsDir)) {
      const backups = fs
        .readdirSync(logsDir)
        .filter((name) => /^Client.*\.log$/i.test(name) && name.toLowerCase() !== 'client.log')
        .map((name) => {
          const full = path.join(logsDir, name)
          try {
            return { full, mtime: fs.statSync(full).mtimeMs }
          } catch {
            return null
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, 10)
        .map((item) => item.full)
      candidates.push(...backups)
    }

    candidates.push(
      path.join(root, 'Client', 'Binaries', 'Win64', 'ThirdParty', 'KrPcSdk_Mainland', 'KRSDKRes', 'KRSDKWebView', 'debug.log'),
      path.join(root, 'Client', 'Binaries', 'Win64', 'ThirdParty', 'KrPcSdk_Global', 'KRSDKRes', 'KRSDKWebView', 'debug.log'),
    )
  }
  return [...new Set(candidates.filter((file) => fs.existsSync(file)))]
}

function getClientGachaLink() {
  const candidates = collectLogCandidates()
  if (!candidates.length) {
    return { ok: false, error: '未找到本机鸣潮客户端日志文件，请确认游戏已安装并至少启动过一次' }
  }
  const errors = []
  for (const file of candidates) {
    try {
      const buffer = readLogBuffer(file)
      const decrypted = decryptClientLog(buffer)
      const url = extractGachaUrl(decrypted) || extractGachaUrl(buffer.toString('utf8'))
      if (url) {
        return { ok: true, url, source: file, updatedAt: new Date().toISOString() }
      }
    } catch (error) {
      errors.push(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return {
    ok: false,
    error: '未在客户端日志中找到唤取记录链接。请先在游戏内打开「唤取 → 唤取记录」页面，多翻几页后再试。',
    searched: candidates.length,
    errors: errors.slice(0, 3),
  }
}

app.post('/api/gacha/client-link', (_req, res) => {
  try {
    const result = getClientGachaLink()
    res.status(result.ok ? 200 : 404).json(result)
  } catch (error) {
    res.status(500).json({ ok: false, error: String(error) })
  }
})

app.post('/api/gacha/query', async (req, res) => {
  try {
    const { recordId, playerId, serverId, cardPoolId, cardPoolType, languageCode = 'zh-Hans' } = req.body
    if (!recordId || !playerId || !serverId || !cardPoolId) {
      return res.status(400).json({ error: '缺少抽卡凭证参数' })
    }
    const response = await fetch(`${GACHA}/gacha/record/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        origin: 'https://aki-gm-resources.aki-game.com',
        referer: 'https://aki-gm-resources.aki-game.com/',
      },
      body: JSON.stringify({
        recordId,
        playerId,
        serverId,
        cardPoolId,
        cardPoolType,
        languageCode,
      }),
    })
    res.json(await response.json())
  } catch (error) {
    res.status(500).json({ error: String(error) })
  }
})

app.get('/api/gacha/records', (req, res) => {
  const uid = String(req.query.uid || 'default')
  const file = path.join(GACHA_DIR, `${uid.replace(/[^\w-]/g, '')}.json`)
  if (!fs.existsSync(file)) return res.json({ list: [] })
  res.json(JSON.parse(fs.readFileSync(file, 'utf8')))
})

app.post('/api/gacha/records', (req, res) => {
  const uid = String(req.body.uid || 'default')
  const safe = uid.replace(/[^\w-]/g, '')
  const file = path.join(GACHA_DIR, `${safe}.json`)
  fs.writeFileSync(file, JSON.stringify(req.body.data, null, 2))
  res.json({ ok: true })
})

// ===== 自动签到调度器 =====
// 每 30 秒检查一次：到达配置时间（默认 00:30）且当天未执行时，对所有账号签到。
// 用「当前时间 >= 配置时间」判断，若 00:30 时服务未运行，启动后会补签一次。
let autoSignRunning = false
function localDateKey(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
async function runAutoSignIfDue() {
  if (autoSignRunning) return
  const settings = readSettings()
  const cfg = settings.autoSignIn
  if (!cfg.enabled) return
  const now = new Date()
  const today = localDateKey(now)
  if (cfg.lastRunDate === today) return // 今天已执行，避免重复
  const [hh, mm] = String(cfg.time || '00:30').split(':').map(Number)
  const dueMinutes = (hh || 0) * 60 + (mm || 0)
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  if (nowMinutes < dueMinutes) return // 还没到点

  autoSignRunning = true
  const accounts = readAccounts().accounts || []
  const summaries = []
  try {
    for (const account of accounts) {
      try {
        const result = await performSignIn(account)
        const bbs = result.bbs?.ok ? '社区✓' : '社区✗'
        const game = result.game?.ok ? '游戏✓' : '游戏✗'
        summaries.push(`${account.name || account.phone || '账号'}: ${bbs} ${game}`)
      } catch (error) {
        const reason = error instanceof TokenExpiredError ? '登录失效' : (error instanceof Error ? error.message : String(error))
        summaries.push(`${account.name || account.phone || '账号'}: 失败(${reason})`)
      }
    }
    // 无论成败都标记当天已执行，避免每 30 秒重试造成接口压力
    const latest = readSettings()
    latest.autoSignIn.lastRun = new Date().toISOString()
    latest.autoSignIn.lastRunDate = today
    latest.autoSignIn.lastResult = summaries.length ? summaries.join('；') : '无账号'
    writeSettings(latest)
    console.log(`[auto-sign] ${new Date().toLocaleString('zh-CN')} ${latest.autoSignIn.lastResult}`)
  } finally {
    autoSignRunning = false
  }
}

const PORT = process.env.PORT || 3001
app.listen(PORT, () => {
  console.log(`wuwa-companion api listening on http://127.0.0.1:${PORT}`)
  // 启动后立即检查一次（支持补签），之后每 30 秒检查
  setTimeout(() => void runAutoSignIfDue(), 2000)
  setInterval(() => void runAutoSignIfDue(), 30 * 1000)
})
