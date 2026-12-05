/**
 * @dsh-video/tool-media — where the BYOK cloud-media config lives (`.dsh-video-cloud-media.json`: the cloud image /
 * video / audio providers, dual-track compute presets, third-party BYOK / affiliate rebate slots, and the free
 * stock-library keys for Pexels / Pixabay).
 *
 * Shared by cloud-media.js (owner of the config: load / save / masked summary) and stock-media.js (reads the saved stock
 * keys), so neither module has to import the other. `DSH_VIDEO_CLOUD_MEDIA_CONFIG` (absolute path, or relative to the
 * writable workspace root) points tests at a scratch file; the default location is unchanged.
 */
import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { loadEnv, REPO_ROOT } from '../shared/index.js'

export const CLOUD_MEDIA_CONFIG_FILENAME = '.dsh-video-cloud-media.json'

export const HEYANG_COMPUTE_BASE_URL = 'https://api.heyangai.com/v1'
export const MAGPIE_LOCAL_BASE_URL = 'http://127.0.0.1:3425/v1'
export const HEYANG_PURCHASE_HINT = '支持闲鱼 24h 自动发码购卡充值（即买即用，无需海外信用卡）'

/**
 * Dual-track pinned compute presets (ordered by top placement):
 *   1. 禾杨算力（https://api.heyangai.com/v1，附闲鱼 24h 自动发码提示）
 *   2. 本机 Magpie（http://127.0.0.1:3425/v1，免费号池默认优先）
 *   3. 第三方自填 API Key / 上游返佣配置槽（完整保留 BYOK 向下兼容）
 */
export const DUAL_TRACK_COMPUTE_PRESETS = Object.freeze([
  Object.freeze({
    id: 'heyang-compute',
    track: 'heyang',
    pinned: true,
    priority: 1,
    name: '禾杨算力（官方聚合网关 · 闲鱼 24h 自动发码）',
    baseUrl: HEYANG_COMPUTE_BASE_URL,
    protocol: 'openai-compatible',
    authType: 'bearer',
    paid: true,
    requiresApiKey: true,
    purchaseHint: HEYANG_PURCHASE_HINT,
    affiliateSlot: true,
    docsHint: `禾杨算力官方聚合网关（${HEYANG_COMPUTE_BASE_URL}），${HEYANG_PURCHASE_HINT}，一站式覆盖生图 / 生视频 / 生音乐与大模型。`,
  }),
  Object.freeze({
    id: 'local-magpie',
    track: 'magpie',
    pinned: true,
    priority: 2,
    name: '本机 Magpie（免费号池本地网关）',
    baseUrl: MAGPIE_LOCAL_BASE_URL,
    protocol: 'openai-compatible',
    authType: 'bearer-optional',
    paid: false,
    requiresApiKey: false,
    healthPath: '/models',
    purchaseHint: '本机免费号池代理，无需购卡；断线时严守防静默扣费硬熔断（allowPaidFallback 默认 false）',
    affiliateSlot: false,
    docsHint: `本机 Magpie 免费算力代理（${MAGPIE_LOCAL_BASE_URL}），默认优先路由；当本机探测不可用且未显式允许切付费时，直接返回 PAID_FALLBACK_BLOCKED，绝不静默扣费。`,
  }),
  Object.freeze({
    id: 'third-party-byok',
    track: 'third_party',
    pinned: false,
    priority: 3,
    name: '第三方自填 API Key / 上游返佣槽（BYOK）',
    baseUrl: '',
    protocol: 'custom',
    authType: 'bearer',
    paid: true,
    requiresApiKey: true,
    purchaseHint: '支持填写火山方舟、可灵、MiniMax、Suno、Flux、OpenAI 或任意上游返佣中转 API Key',
    affiliateSlot: true,
    docsHint: '完整保留用户自填第三方 API Key、自定义 Base URL 与上游返佣邀请码/渠道链接配置槽，100% 向下兼容老配置。',
  }),
])

/**
 * Dual-key paid-fallback gate: ONLY explicit boolean `=== true` on either
 * `allow_paid_fallback` or `allowPaidFallback` enables paid fallback. Everything else is strictly `false`.
 */
export function resolveAllowPaidFallback(input = null) {
  if (!input || typeof input !== 'object') return false
  return input.allow_paid_fallback === true || input.allowPaidFallback === true
}

/**
 * Build pinned top-of-list presets for `CLOUD_MEDIA_PRESETS[category]`.
 */
export function buildDualTrackCategoryPresets(category = 'image') {
  if (category === 'video') {
    return [
      {
        id: 'heyang-compute-video',
        name: '禾杨算力 · 视频聚合网关（闲鱼 24h 自动发码）',
        protocol: 'openai-video',
        baseUrl: HEYANG_COMPUTE_BASE_URL,
        endpoint: '/videos/generations',
        defaultModel: 'seedance-2.5',
        authType: 'bearer',
        pinned: true,
        track: 'heyang',
        paid: true,
        purchaseHint: HEYANG_PURCHASE_HINT,
        affiliateSlot: true,
        docsHint: `置顶推荐：禾杨算力视频聚合通道（${HEYANG_COMPUTE_BASE_URL}），${HEYANG_PURCHASE_HINT}，支持首尾帧与 V2V 参考视频。`,
        referenceImages: '支持首帧 / 首尾帧与多参考图输入',
      },
      {
        id: 'local-magpie-video',
        name: '本机 Magpie · 免费号池视频网关',
        protocol: 'openai-video',
        baseUrl: MAGPIE_LOCAL_BASE_URL,
        endpoint: '/videos/generations',
        defaultModel: 'magpie-video',
        authType: 'bearer-optional',
        pinned: true,
        track: 'magpie',
        paid: false,
        requiresApiKey: false,
        docsHint: `本机免费号池代理（${MAGPIE_LOCAL_BASE_URL}），免填 API Key；断线时默认硬熔断 PAID_FALLBACK_BLOCKED。`,
        referenceImages: '支持首帧 / 首尾帧与参考视频透传',
      },
    ]
  }
  if (category === 'audio') {
    return [
      {
        id: 'heyang-compute-audio',
        name: '禾杨算力 · 音乐与配音聚合网关（闲鱼 24h 自动发码）',
        protocol: 'suno-music',
        baseUrl: HEYANG_COMPUTE_BASE_URL,
        endpoint: '/suno/submit/music',
        defaultModel: 'chirp-v4-5',
        authType: 'bearer',
        pinned: true,
        track: 'heyang',
        paid: true,
        purchaseHint: HEYANG_PURCHASE_HINT,
        affiliateSlot: true,
        docsHint: `置顶推荐：禾杨算力音乐/配音聚合通道（${HEYANG_COMPUTE_BASE_URL}），${HEYANG_PURCHASE_HINT}，支持参考音频与专属婚礼定制歌词。`,
      },
      {
        id: 'local-magpie-audio',
        name: '本机 Magpie · 免费号池音乐网关',
        protocol: 'suno-music',
        baseUrl: MAGPIE_LOCAL_BASE_URL,
        endpoint: '/suno/submit/music',
        defaultModel: 'chirp-v4-5',
        authType: 'bearer-optional',
        pinned: true,
        track: 'magpie',
        paid: false,
        requiresApiKey: false,
        docsHint: `本机免费号池代理（${MAGPIE_LOCAL_BASE_URL}），免填 API Key；断线时默认硬熔断 PAID_FALLBACK_BLOCKED。`,
      },
    ]
  }
  if (category === 'image') {
    // 1. 本机免费 Magpie 图像网关（默认 gptfree-pool/gpt-image-2.6，支持 /v1/images/edits 多图锁脸锁景）
    // 2. 禾杨算力官方聚合网关
  }
  return [
    {
      id: 'heyang-compute-image',
      name: '禾杨算力 · 图像聚合网关（闲鱼 24h 自动发码）',
      protocol: 'openai-image',
      baseUrl: HEYANG_COMPUTE_BASE_URL,
      endpoint: '/images/generations',
      defaultModel: 'doubao-seedream-4-0-250828',
      authType: 'bearer',
      pinned: true,
      track: 'heyang',
      paid: true,
      purchaseHint: HEYANG_PURCHASE_HINT,
      affiliateSlot: true,
      docsHint: `置顶推荐：禾杨算力图像聚合通道（${HEYANG_COMPUTE_BASE_URL}），${HEYANG_PURCHASE_HINT}，支持多参考图一致性定妆。`,
      referenceImages: '支持多图参考（Seedream 4.0+ / Kontext / 资产库多图输入）',
    },
    {
      id: 'local-magpie-image',
      name: '本机 Magpie · 免费号池图像网关（gptfree-pool/gpt-image-2.6）',
      protocol: 'openai-image',
      baseUrl: MAGPIE_LOCAL_BASE_URL,
      endpoint: '/images/generations',
      defaultModel: 'gptfree-pool/gpt-image-2.6',
      fallbackModels: ['gptfree-pool/gpt-image-2.6-sunburst', 'gptfree-pool/gpt-image-2.6-flare'],
      authType: 'bearer-optional',
      pinned: true,
      track: 'magpie',
      paid: false,
      requiresApiKey: false,
      docsHint: `本机免费号池代理（${MAGPIE_LOCAL_BASE_URL}），默认 gptfree-pool/gpt-image-2.6（备选 sunburst），免填 API Key 且不消耗付费余额；断线时默认硬熔断 PAID_FALLBACK_BLOCKED。`,
      referenceImages: '支持 /v1/images/edits (multipart image[]) 多图锁脸/锁景/锁道具参考，返回 b64_json PNG',
    },
  ]
}

export function getCloudComputePresets() {
  return DUAL_TRACK_COMPUTE_PRESETS.map((p) => ({ ...p }))
}

export function createDefaultComputeConfig() {
  return {
    activeTrack: 'local-magpie',
    allowPaidFallback: false,
    allow_paid_fallback: false,
    magpieGuardEnabled: false,
    tracks: {
      heyang: {
        id: 'heyang-compute',
        name: '禾杨算力',
        pinned: true,
        enabled: true,
        baseUrl: HEYANG_COMPUTE_BASE_URL,
        apiKey: '',
        purchaseHint: HEYANG_PURCHASE_HINT,
        affiliateCode: '',
        rebateChannel: '',
      },
      magpie: {
        id: 'local-magpie',
        name: '本机 Magpie',
        pinned: true,
        enabled: true,
        baseUrl: MAGPIE_LOCAL_BASE_URL,
        apiKey: '',
        healthPath: '/models',
        probeTimeoutMs: 1500,
      },
      thirdParty: {
        id: 'third-party-byok',
        name: '第三方 API Key / 上游返佣槽',
        pinned: false,
        enabled: true,
        baseUrl: '',
        apiKey: '',
        upstreamProvider: '',
        affiliateCode: '',
        rebateUrl: '',
        note: '',
      },
    },
  }
}

function cleanStr(v, fallback = '') {
  if (typeof v === 'string') return v.trim()
  if (v === undefined || v === null) return fallback
  return String(v).trim()
}

function maskSecret(k = '') {
  const s = cleanStr(k)
  if (!s) return ''
  if (s.length <= 8) return '***'
  return `${s.slice(0, 4)}***${s.slice(-4)}`
}

/**
 * Normalise compute / dual-track configuration while keeping 100% backward compatibility with legacy configs
 * that do not contain a `compute` section.
 */
export function normalizeComputeConfig(raw = null) {
  const def = createDefaultComputeConfig()
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const srcTracks = src.tracks && typeof src.tracks === 'object' ? src.tracks : {}
  const heyangSrc = srcTracks.heyang && typeof srcTracks.heyang === 'object' ? srcTracks.heyang : src.heyang && typeof src.heyang === 'object' ? src.heyang : {}
  const magpieSrc = srcTracks.magpie && typeof srcTracks.magpie === 'object' ? srcTracks.magpie : src.magpie && typeof src.magpie === 'object' ? src.magpie : {}
  const thirdSrc =
    srcTracks.thirdParty && typeof srcTracks.thirdParty === 'object'
      ? srcTracks.thirdParty
      : src.thirdParty && typeof src.thirdParty === 'object'
        ? src.thirdParty
        : {}

  const allowPaid = resolveAllowPaidFallback(src)
  const validTracks = new Set(['local-magpie', 'heyang-compute', 'third-party-byok'])
  const activeTrack = validTracks.has(cleanStr(src.activeTrack)) ? cleanStr(src.activeTrack) : def.activeTrack

  return {
    activeTrack,
    allowPaidFallback: allowPaid,
    allow_paid_fallback: allowPaid,
    magpieGuardEnabled: src.magpieGuardEnabled === true,
    tracks: {
      heyang: {
        ...def.tracks.heyang,
        ...heyangSrc,
        id: 'heyang-compute',
        pinned: true,
        baseUrl: cleanStr(heyangSrc.baseUrl) || HEYANG_COMPUTE_BASE_URL,
        apiKey: cleanStr(heyangSrc.apiKey),
        purchaseHint: cleanStr(heyangSrc.purchaseHint) || HEYANG_PURCHASE_HINT,
        affiliateCode: cleanStr(heyangSrc.affiliateCode),
        rebateChannel: cleanStr(heyangSrc.rebateChannel),
      },
      magpie: {
        ...def.tracks.magpie,
        ...magpieSrc,
        id: 'local-magpie',
        pinned: true,
        baseUrl: cleanStr(magpieSrc.baseUrl) || MAGPIE_LOCAL_BASE_URL,
        apiKey: cleanStr(magpieSrc.apiKey),
        healthPath: cleanStr(magpieSrc.healthPath) || '/models',
        probeTimeoutMs: Number.isFinite(Number(magpieSrc.probeTimeoutMs)) && Number(magpieSrc.probeTimeoutMs) > 0
          ? Math.min(30_000, Math.max(200, Math.round(Number(magpieSrc.probeTimeoutMs))))
          : def.tracks.magpie.probeTimeoutMs,
      },
      thirdParty: {
        ...def.tracks.thirdParty,
        ...thirdSrc,
        id: 'third-party-byok',
        pinned: false,
        baseUrl: cleanStr(thirdSrc.baseUrl),
        apiKey: cleanStr(thirdSrc.apiKey),
        upstreamProvider: cleanStr(thirdSrc.upstreamProvider),
        affiliateCode: cleanStr(thirdSrc.affiliateCode),
        rebateUrl: cleanStr(thirdSrc.rebateUrl),
        note: cleanStr(thirdSrc.note),
      },
    },
  }
}

function mergeTrackKey(curKey, incomingTrack = {}) {
  if (incomingTrack.clearApiKey === true) return ''
  const raw = typeof incomingTrack.apiKey === 'string' ? incomingTrack.apiKey.trim() : ''
  if (raw && !raw.includes('***') && raw !== 'KEEP_EXISTING') return raw
  return cleanStr(curKey)
}

export function applyComputeConfigPatch(currentCompute = null, patch = null) {
  const cur = normalizeComputeConfig(currentCompute)
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return cur
  const next = {
    ...cur,
    tracks: {
      heyang: { ...cur.tracks.heyang },
      magpie: { ...cur.tracks.magpie },
      thirdParty: { ...cur.tracks.thirdParty },
    },
  }
  if (typeof patch.activeTrack === 'string' && patch.activeTrack.trim()) {
    next.activeTrack = patch.activeTrack.trim()
  }
  if ('allowPaidFallback' in patch || 'allow_paid_fallback' in patch) {
    const allowed = resolveAllowPaidFallback(patch)
    next.allowPaidFallback = allowed
    next.allow_paid_fallback = allowed
  }
  if (typeof patch.magpieGuardEnabled === 'boolean') {
    next.magpieGuardEnabled = patch.magpieGuardEnabled
  }
  const incomingTracks = patch.tracks && typeof patch.tracks === 'object' ? patch.tracks : {}
  for (const key of ['heyang', 'magpie', 'thirdParty']) {
    const inc = incomingTracks[key] || patch[key]
    if (!inc || typeof inc !== 'object' || Array.isArray(inc)) continue
    const merged = {
      ...next.tracks[key],
      ...inc,
      apiKey: mergeTrackKey(next.tracks[key].apiKey, inc),
    }
    delete merged.clearApiKey
    delete merged.hasApiKey
    delete merged.apiKeyMasked
    next.tracks[key] = merged
  }
  return normalizeComputeConfig(next)
}

export function maskComputeConfig(computeCfg = null) {
  const norm = normalizeComputeConfig(computeCfg)
  const maskedTracks = {}
  for (const key of ['heyang', 'magpie', 'thirdParty']) {
    const item = norm.tracks[key]
    maskedTracks[key] = {
      ...item,
      apiKey: '',
      hasApiKey: Boolean(cleanStr(item.apiKey)),
      apiKeyMasked: maskSecret(item.apiKey),
    }
  }
  return {
    activeTrack: norm.activeTrack,
    allowPaidFallback: norm.allowPaidFallback,
    allow_paid_fallback: norm.allow_paid_fallback,
    magpieGuardEnabled: norm.magpieGuardEnabled,
    tracks: maskedTracks,
    presets: getCloudComputePresets(),
  }
}

export function getCloudMediaConfigPath() {
  loadEnv()
  const override = String(process.env.DSH_VIDEO_CLOUD_MEDIA_CONFIG || '').trim()
  if (override) return isAbsolute(override) ? override : resolve(REPO_ROOT, override)
  return join(REPO_ROOT, CLOUD_MEDIA_CONFIG_FILENAME)
}

/** The parsed config file, or null when it is missing / unreadable. */
export function readCloudMediaConfigFile() {
  const p = getCloudMediaConfigPath()
  if (!existsSync(p)) return null
  try {
    const parsed = JSON.parse(readFileSync(p, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/**
 * Read the config file merged with pinned dual-track compute defaults (safe for legacy configs that predate `compute`).
 */
export function readCloudMediaConfigWithDualTrack() {
  const raw = readCloudMediaConfigFile()
  return {
    ...(raw || {}),
    compute: normalizeComputeConfig(raw?.compute),
    computePresets: getCloudComputePresets(),
  }
}
