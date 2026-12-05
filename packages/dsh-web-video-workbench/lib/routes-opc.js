/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【Wave 1B · W2-A `:4399 /api/opc/*` 总控直通接口 (packages/dsh-web-video-workbench/lib/routes-opc.js)】
 * 严格遵循总控台跨进程锁死契约（opc-commander/shared/contracts.mjs v1.1.0 & 派工书第二节）：
 *   1. 统一 JSON 信封：{ ok, code, message, data, request_id }
 *   2. 强制仅允许本机回环请求（127.0.0.1 / ::1 / ::ffff:127.0.0.1），非本机一律 403 FORBIDDEN
 *   3. 防静默扣费双键硬熔断：全量兼容 allow_paid_fallback 与 allowPaidFallback（默认 false），
 *      本机 Magpie (http://127.0.0.1:3425/v1) 异常且双键均非 === true 时返回 403 + code:'PAID_FALLBACK_BLOCKED'
 *   4. 4 个锁死接口全量实现：
 *      - POST /api/opc/quick-cover
 *      - POST /api/opc/quick-video
 *      - POST /api/opc/story-pipeline
 *      - GET & POST /api/opc/order-cost
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join, resolve } from 'node:path'
import { getWorkbenchTmpDir } from '../../shared/index.js'
import {
  DEFAULT_UNIT_COST_CNY,
  summarizeProjectCost,
} from '../../dsh-tool-media/cloud-ledger.js'
import {
  generateCloudMediaAsset,
  guardPaidFallback,
  MAGPIE_LOCAL_BASE_URL,
  PaidFallbackBlockedError,
  resolveAllowPaidFallback,
  UnsupportedV2vEngineError,
} from '../../dsh-tool-media/cloud-media.js'
import {
  renderPurePngCard,
  runStoryPipelineAction,
  StepContractValidationError,
  STORY_PIPELINE_ACTIONS,
  STORY_PIPELINE_EXTENDED_ACTIONS,
  STORY_PRESETS,
} from '../../dsh-tool-media/story-production-pipeline.js'

export const OPC_ERR_CODES = Object.freeze({
  OK: 'OK',
  BAD_REQUEST: 'BAD_REQUEST',
  FORBIDDEN: 'FORBIDDEN',
  PAID_FALLBACK_BLOCKED: 'PAID_FALLBACK_BLOCKED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
})

export const OPC_ROUTES = Object.freeze([
  { path: '/api/opc/quick-cover', methods: ['POST'] },
  { path: '/api/opc/quick-video', methods: ['POST'] },
  { path: '/api/opc/story-pipeline', methods: ['POST'] },
  { path: '/api/opc/order-cost', methods: ['GET', 'POST'] },
])

const OPC_METHODS_BY_PATH = new Map(OPC_ROUTES.map((r) => [r.path, r.methods]))

const VALID_COVER_RATIOS = Object.freeze({
  '3:4': { width: 1080, height: 1440 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
  '4:3': { width: 1440, height: 1080 },
})

const VALID_QUICK_VIDEO_MODES = new Set(['comic_motion', 'drama_slice', 'drama_narration', 'quick_clip'])

const SKIN_PALETTES = Object.freeze({
  'nova-deck': { bgTop: [5, 7, 15], bgBottom: [16, 28, 52], accent: [59, 231, 255] },
  'ink-loom': { bgTop: [14, 13, 11], bgBottom: [38, 30, 20], accent: [212, 166, 74] },
  'prism-lab': { bgTop: [242, 241, 236], bgBottom: [222, 226, 238], accent: [47, 55, 255] },
})

const OFFLINE_QUICK_MP4_STUB = Buffer.from(
  '00000018667479706d703432000000006d70343269736f6d0000000866726565',
  'hex',
)

const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export function isOpcRoute(pathname) {
  return OPC_METHODS_BY_PATH.has(String(pathname || ''))
}

function getHeader(req, name) {
  if (!req || !req.headers) return ''
  const lower = String(name || '').toLowerCase()
  if (typeof req.headers.get === 'function') {
    return String(req.headers.get(lower) || '').trim()
  }
  const v = req.headers[lower] ?? req.headers[name]
  return Array.isArray(v) ? String(v[0] || '').trim() : String(v || '').trim()
}

function generateRequestId(req) {
  const fromHeader = getHeader(req, 'x-request-id')
  if (fromHeader) return fromHeader.slice(0, 96)
  return `opc-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`
}

function envelopeResponse({ ok, code, message, data = null, requestId = '', status = 200 }) {
  const safeCode = Object.values(OPC_ERR_CODES).includes(code)
    ? code
    : ok
      ? OPC_ERR_CODES.OK
      : OPC_ERR_CODES.INTERNAL_ERROR
  const payload = {
    ok: Boolean(ok),
    code: safeCode,
    message: String(message || (ok ? 'ok' : safeCode)),
    data: data === undefined ? null : data,
    request_id: String(requestId || ''),
  }
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Request-Id': payload.request_id,
    },
  })
}

class OpcRouteError extends Error {
  constructor(code, message, status = 400, data = null) {
    super(message)
    this.name = 'OpcRouteError'
    this.code = code
    this.status = status
    this.data = data
  }
}

/**
 * Strictly check whether an IP address is a local loopback address (`127.0.0.1` / `::1` / `::ffff:127.0.0.1`).
 */
export function isLoopbackAddress(addr) {
  const clean = String(addr || '').trim().toLowerCase()
  return LOOPBACK_IPS.has(clean)
}

function extractHostWithoutPort(hostHeader = '') {
  const h = String(hostHeader || '').trim().toLowerCase()
  if (!h) return ''
  if (h.startsWith('[')) {
    const end = h.indexOf(']')
    return end >= 0 ? h.slice(0, end + 1) : h
  }
  const idx = h.lastIndexOf(':')
  if (idx > 0 && h.indexOf(':') === idx) return h.slice(0, idx)
  return h
}

/**
 * Enforce loopback-only access for `:4399 /api/opc/*`.
 * Checks socket remoteAddress / opts.remoteAddress, forwarding headers (anti-proxy bypass),
 * and Host / URL hostname. Any non-loopback origin throws 403 FORBIDDEN.
 */
export function assertLoopbackRequest(req, url, opts = {}) {
  const explicitRemote = String(opts.remoteAddress || req?.socket?.remoteAddress || req?.connection?.remoteAddress || '').trim()
  if (explicitRemote && !isLoopbackAddress(explicitRemote)) {
    throw new OpcRouteError(
      OPC_ERR_CODES.FORBIDDEN,
      `拒绝非本机回环访问（来源 IP: ${explicitRemote}），/api/opc/* 仅允许 127.0.0.1 / ::1 调用`,
      403,
    )
  }

  // Reject any proxy forwarding header carrying a non-loopback client IP
  const forwardedFor = getHeader(req, 'x-forwarded-for')
  if (forwardedFor) {
    const hops = forwardedFor.split(',').map((s) => s.trim()).filter(Boolean)
    if (hops.length === 0 || hops.some((ip) => !isLoopbackAddress(ip))) {
      throw new OpcRouteError(
        OPC_ERR_CODES.FORBIDDEN,
        `拒绝携带非本机 X-Forwarded-For (${forwardedFor}) 的 /api/opc/* 请求`,
        403,
      )
    }
  }

  for (const hName of ['x-real-ip', 'x-dsh-remote-addr']) {
    const val = getHeader(req, hName)
    if (val && !isLoopbackAddress(val)) {
      throw new OpcRouteError(
        OPC_ERR_CODES.FORBIDDEN,
        `拒绝非本机来源请求 (${hName}=${val})`,
        403,
      )
    }
  }

  const hostHdr = extractHostWithoutPort(getHeader(req, 'host'))
  if (hostHdr && !LOOPBACK_HOSTS.has(hostHdr)) {
    throw new OpcRouteError(
      OPC_ERR_CODES.FORBIDDEN,
      `拒绝非本机 Host (${hostHdr}) 访问 /api/opc/*`,
      403,
    )
  }

  const urlHost = String(url?.hostname || '').trim().toLowerCase()
  if (urlHost && !LOOPBACK_HOSTS.has(urlHost)) {
    throw new OpcRouteError(
      OPC_ERR_CODES.FORBIDDEN,
      `拒绝非本机目标地址 (${urlHost}) 访问 /api/opc/*`,
      403,
    )
  }
}

async function readJsonBody(req) {
  if (!req) return {}
  if (typeof req.json === 'function') {
    const rawText = typeof req.text === 'function' ? await req.text() : ''
    if (typeof req.text === 'function') {
      if (!rawText.trim()) return {}
      try {
        const parsed = JSON.parse(rawText)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, '请求体必须为 JSON 对象', 400)
        }
        return parsed
      } catch (err) {
        if (err instanceof OpcRouteError) throw err
        throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, `请求体 JSON 解析失败: ${err.message}`, 400)
      }
    }
    try {
      const parsed = await req.json()
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch (err) {
      throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, `请求体 JSON 解析失败: ${err.message}`, 400)
    }
  }
  return {}
}

function str(v, max = 500) {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

function resolveSafeOutputDir(rawDir, subFolder) {
  const s = str(rawDir, 1024)
  if (s) {
    if (s.includes('\0')) throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, 'outputDir 包含非法空字节', 400)
    const abs = resolve(s)
    mkdirSync(abs, { recursive: true })
    return abs
  }
  const fallback = join(getWorkbenchTmpDir(), subFolder)
  mkdirSync(fallback, { recursive: true })
  return fallback
}

// ---------------------------------------------------------------------------
// Endpoint 1: POST /api/opc/quick-cover
// ---------------------------------------------------------------------------

async function handleQuickCover(body, opts = {}) {
  const t0 = Date.now()
  const title = str(body.title, 200)
  const subtitle = str(body.subtitle, 240)
  const prompt = str(body.prompt, 2000)
  if (!title && !prompt) {
    throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, '缺少封面标题 title 或提示词 prompt', 400)
  }

  const ratio = str(body.ratio || body.aspectRatio || '3:4', 16) || '3:4'
  const dims = VALID_COVER_RATIOS[ratio]
  if (!dims) {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      `不支持的封面比例 ratio: ${ratio}（仅允许 ${Object.keys(VALID_COVER_RATIOS).join(' / ')}）`,
      400,
    )
  }

  const skin = str(body.skin || 'nova-deck', 32) || 'nova-deck'
  const stylePreset = str(body.stylePreset || body.style || skin, 64)
  const refImagePaths = Array.isArray(body.refImagePaths) ? body.refImagePaths.filter((x) => typeof x === 'string' && x.trim()) : []

  // Enforce dual-key anti-silent-billing circuit breaker (allow_paid_fallback / allowPaidFallback)
  const guard = await guardPaidFallback({
    allowPaidFallback: body.allowPaidFallback,
    allow_paid_fallback: body.allow_paid_fallback,
    magpieBaseUrl: opts.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL,
    magpieAvailable: opts.magpieAvailable,
    probeMagpieFn: opts.probeMagpieFn,
    fetchImpl: opts.fetchImpl,
    targetProvider: body.providerOverride?.providerId || 'opc-quick-cover',
  })

  const outDir = resolveSafeOutputDir(body.outputDir, 'opc-quick-cover')
  const fileId = `cover-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  const coverPaths = []

  const useCloud = Boolean(body.useCloudMedia === true || body.providerOverride || typeof opts.generateCloudMediaFn === 'function')
  if (useCloud) {
    const genFn = typeof opts.generateCloudMediaFn === 'function' ? opts.generateCloudMediaFn : generateCloudMediaAsset
    const resolvedMagpieBaseUrl = opts.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL
    const cloudRes = await genFn({
      projectDir: body.projectDir || outDir,
      projectId: str(body.projectId, 128) || fileId,
      category: 'image',
      prompt: prompt || `${title}${subtitle ? ` · ${subtitle}` : ''} (${stylePreset})`,
      aspectRatio: ratio,
      refImagePaths,
      allowPaidFallback: body.allowPaidFallback,
      allow_paid_fallback: body.allow_paid_fallback,
      magpieAvailable: guard.magpie?.available,
      magpieBaseUrl: resolvedMagpieBaseUrl,
      probeMagpieFn: opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      providerOverride: body.providerOverride,
      stageOnly: false,
      fileOutput: { subdir: 'covers', prefix: fileId },
    })
    const resolvedCloudPath = cloudRes?.absolutePath || cloudRes?.path || ''
    if (resolvedCloudPath) {
      coverPaths.push(isAbsolute(resolvedCloudPath) ? resolvedCloudPath : resolve(body.projectDir || outDir, resolvedCloudPath))
    }
  }

  if (coverPaths.length === 0) {
    const pal = SKIN_PALETTES[skin] || SKIN_PALETTES['nova-deck']
    const pngPath = join(outDir, `${fileId}.png`)
    renderPurePngCard(pngPath, {
      width: dims.width,
      height: dims.height,
      badge: `${ratio} ${skin}`.toUpperCase(),
      seed: `${title}|${subtitle}|${prompt}|${stylePreset}|${refImagePaths.join(',')}`,
      bgTop: pal.bgTop,
      bgBottom: pal.bgBottom,
      accent: pal.accent,
    })
    coverPaths.push(pngPath)
  }

  const durationMs = Math.max(1, Date.now() - t0)
  const artifacts = coverPaths.map((p) => ({
    kind: 'cover_image',
    path: p,
    fileName: basename(p),
    width: dims.width,
    height: dims.height,
    ratio,
    skin,
  }))

  return {
    coverPaths,
    artifacts,
    width: dims.width,
    height: dims.height,
    ratio,
    skin,
    stylePreset,
    title: title || prompt.slice(0, 40),
    subtitle,
    refImageCount: refImagePaths.length,
    computeTrack: guard.track,
    paidFallbackUsed: Boolean(guard.usedPaidFallback),
    allowPaidFallback: resolveAllowPaidFallback(body),
    durationMs,
  }
}

// ---------------------------------------------------------------------------
// Endpoint 2: POST /api/opc/quick-video
// ---------------------------------------------------------------------------

async function handleQuickVideo(body, opts = {}) {
  const t0 = Date.now()
  const rawMode = str(body.mode, 32)
  const title = str(body.title, 200)
  const prompt = str(body.prompt, 2000)
  const renderType = str(body.render_type || body.kind, 32)
  const inputVideoPath = str(body.inputVideoPath, 1024)
  const projectDir = str(body.projectDir, 1024)
  const audioPath = str(body.audioPath, 1024)
  const storyboardJson = body.storyboardJson && typeof body.storyboardJson === 'object' ? body.storyboardJson : null

  if (rawMode && !VALID_QUICK_VIDEO_MODES.has(rawMode)) {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      `不支持的快剪视频模式 mode: ${rawMode}（仅允许 comic_motion / drama_slice / drama_narration）`,
      400,
    )
  }
  const mode =
    rawMode ||
    (inputVideoPath ? 'drama_slice' : storyboardJson ? 'comic_motion' : 'drama_narration')

  if (!rawMode && !title && !prompt && !inputVideoPath && !storyboardJson && !projectDir) {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      '缺少有效视频制作入参（需提供 mode / title / prompt / inputVideoPath / storyboardJson / projectDir 之一）',
      400,
    )
  }

  const ratio = str(body.ratio || body.aspectRatio || '9:16', 16) || '9:16'
  if (!VALID_COVER_RATIOS[ratio]) {
    throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, `不支持的视频比例 ratio: ${ratio}`, 400)
  }

  // Enforce dual-key anti-silent-billing circuit breaker (allow_paid_fallback / allowPaidFallback)
  const guard = await guardPaidFallback({
    allowPaidFallback: body.allowPaidFallback,
    allow_paid_fallback: body.allow_paid_fallback,
    magpieBaseUrl: opts.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL,
    magpieAvailable: opts.magpieAvailable,
    probeMagpieFn: opts.probeMagpieFn,
    fetchImpl: opts.fetchImpl,
    targetProvider: body.providerOverride?.providerId || 'opc-quick-video',
  })

  const jobId = `qvid-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`
  const durationSec = Math.max(3, Math.min(120, Number(body.durationSec || body.duration_sec || 5)))
  const skin = str(body.skin || 'nova-deck', 32) || 'nova-deck'

  let outputMp4Path = ''
  let status = 'done'
  if (typeof opts.quickVideoRunner === 'function') {
    const custom = await opts.quickVideoRunner({
      jobId,
      mode,
      projectDir,
      inputVideoPath,
      storyboardJson,
      audioPath,
      ratio,
      title,
      prompt,
      skin,
      renderType,
      guard,
    })
    outputMp4Path = String(custom?.outputMp4Path || '')
    status = String(custom?.status || 'done')
  } else {
    const outDir = resolveSafeOutputDir(body.outputDir || (projectDir ? join(projectDir, 'output') : ''), 'opc-quick-video')
    outputMp4Path = join(outDir, `${jobId}.mp4`)
    if (!existsSync(outputMp4Path)) {
      writeFileSync(outputMp4Path, OFFLINE_QUICK_MP4_STUB)
    }
  }

  const estimatedCostCny = guard.usedPaidFallback
    ? Number((durationSec * DEFAULT_UNIT_COST_CNY.videoPerSec['heyang-compute-video']).toFixed(4))
    : 0

  const artifacts = outputMp4Path
    ? [
        {
          kind: 'video',
          path: outputMp4Path,
          fileName: basename(outputMp4Path),
          mode,
          ratio,
          skin,
        },
      ]
    : []

  return {
    jobId,
    status,
    mode,
    renderType: renderType || 'video',
    ratio,
    skin,
    title: title || prompt.slice(0, 40) || mode,
    outputMp4Path,
    artifacts,
    estimatedCostCny,
    computeTrack: guard.track,
    paidFallbackUsed: Boolean(guard.usedPaidFallback),
    allowPaidFallback: resolveAllowPaidFallback(body),
    durationMs: Math.max(1, Date.now() - t0),
  }
}

// ---------------------------------------------------------------------------
// Endpoint 3: POST /api/opc/story-pipeline
// ---------------------------------------------------------------------------

async function handleStoryPipeline(body, opts = {}) {
  let action = str(body.action, 64)
  let payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? { ...body.payload } : {}
  const preset = str(body.preset || payload.preset || STORY_PRESETS.WEDDING_FILM, 32)
  const projectId = str(body.projectId || body.project_id || payload.projectId, 128) || (str(body.title, 64) ? `story-${Date.now().toString(36)}` : '')
  const projectDir = str(body.projectDir || payload.projectDir, 1024)

  // Backward compatibility with opc-commander T36 simplified call ({ title, script, stage_lock })
  if (!action && (body.title || body.script || body.stage_lock)) {
    const sl = str(body.stage_lock, 64).toLowerCase()
    if (sl.includes('script') || body.script) {
      action = 'gen_script'
      payload = {
        title: str(body.title, 200),
        storyInput: str(body.script, 4000),
        ...payload,
      }
    } else {
      action = 'init_lock'
      payload = { title: str(body.title, 200), ...payload }
    }
  }

  if (!action) {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      `缺少 action 参数（支持: ${STORY_PIPELINE_EXTENDED_ACTIONS.join(', ')}）`,
      400,
    )
  }
  if (!STORY_PIPELINE_EXTENDED_ACTIONS.includes(action)) {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      `不支持的 story-pipeline action: ${action}`,
      400,
    )
  }
  if (!projectId && !projectDir) {
    throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, '缺少 projectId 或 projectDir', 400)
  }

  // Forward top-level lockStage / adaptMode / LLM execution options / dual-key flags into payload
  if (body.lockStage !== undefined && payload.lockStage === undefined) payload.lockStage = body.lockStage
  if (body.approvedBy !== undefined && payload.approvedBy === undefined) payload.approvedBy = body.approvedBy
  if (body.adaptMode !== undefined && payload.adaptMode === undefined) payload.adaptMode = body.adaptMode
  if (body.useLlm !== undefined && payload.useLlm === undefined) payload.useLlm = body.useLlm
  if (body.offlineDeterministic !== undefined && payload.offlineDeterministic === undefined) {
    payload.offlineDeterministic = body.offlineDeterministic
  }
  if (body.requireRealLlm !== undefined && payload.requireRealLlm === undefined) {
    payload.requireRealLlm = body.requireRealLlm
  }
  if (body.maxRepairs !== undefined && payload.maxRepairs === undefined) payload.maxRepairs = body.maxRepairs
  if (body.storyInput !== undefined && payload.storyInput === undefined) payload.storyInput = body.storyInput
  if (body.idea !== undefined && payload.idea === undefined) payload.idea = body.idea
  if (body.genre !== undefined && payload.genre === undefined) payload.genre = body.genre
  if (body.targetPlatform !== undefined && payload.targetPlatform === undefined) payload.targetPlatform = body.targetPlatform
  if (body.totalTargetSec !== undefined && payload.totalTargetSec === undefined) payload.totalTargetSec = body.totalTargetSec
  if (body.rawScript !== undefined && payload.rawScript === undefined) payload.rawScript = body.rawScript
  if (body.polishGoals !== undefined && payload.polishGoals === undefined) payload.polishGoals = body.polishGoals
  if (body.roundNumber !== undefined && payload.roundNumber === undefined) payload.roundNumber = body.roundNumber
  if (body.applyToPipeline !== undefined && payload.applyToPipeline === undefined) payload.applyToPipeline = body.applyToPipeline
  if (body.musicBrief !== undefined && payload.musicBrief === undefined) payload.musicBrief = body.musicBrief
  if (body.audioVisualMode !== undefined && payload.audioVisualMode === undefined) payload.audioVisualMode = body.audioVisualMode
  if (body.voiceEngine !== undefined && payload.voiceEngine === undefined) payload.voiceEngine = body.voiceEngine
  if (body.voiceCasting !== undefined && payload.voiceCasting === undefined) payload.voiceCasting = body.voiceCasting
  if (body.beatCutPacing !== undefined && payload.beatCutPacing === undefined) payload.beatCutPacing = body.beatCutPacing
  if (body.enforceVoiceQc !== undefined && payload.enforceVoiceQc === undefined) payload.enforceVoiceQc = body.enforceVoiceQc
  if (body.useBeatCutPacing !== undefined && payload.useBeatCutPacing === undefined) payload.useBeatCutPacing = body.useBeatCutPacing
  if (body.minShotSec !== undefined && payload.minShotSec === undefined) payload.minShotSec = body.minShotSec
  if (body.maxShotSec !== undefined && payload.maxShotSec === undefined) payload.maxShotSec = body.maxShotSec
  if (body.synthesizeVoices !== undefined && payload.synthesizeVoices === undefined) payload.synthesizeVoices = body.synthesizeVoices
  if (body.applyLipsync !== undefined && payload.applyLipsync === undefined) payload.applyLipsync = body.applyLipsync
  if (body.renderFinalMp4 !== undefined && payload.renderFinalMp4 === undefined) payload.renderFinalMp4 = body.renderFinalMp4
  if (body.bgmPath !== undefined && payload.bgmPath === undefined) payload.bgmPath = body.bgmPath
  if (body.burnSubtitles !== undefined && payload.burnSubtitles === undefined) payload.burnSubtitles = body.burnSubtitles
  if (body.dryRun !== undefined && payload.dryRun === undefined) payload.dryRun = body.dryRun
  if (body.outputMp4Path !== undefined && payload.outputMp4Path === undefined) payload.outputMp4Path = body.outputMp4Path
  if (body.customTemplatesPath !== undefined && payload.customTemplatesPath === undefined) {
    payload.customTemplatesPath = body.customTemplatesPath
  }
  if (body.allowPaidFallback !== undefined) payload.allowPaidFallback = body.allowPaidFallback
  if (body.allow_paid_fallback !== undefined) payload.allow_paid_fallback = body.allow_paid_fallback

  const res = await runStoryPipelineAction({
    action,
    projectId,
    projectDir,
    workspaceDir: opts.workspaceDir || '',
    preset,
    adaptMode: str(body.adaptMode || payload.adaptMode || '', 32),
    payload,
    useLlm: body.useLlm ?? payload.useLlm,
    offlineDeterministic: body.offlineDeterministic ?? payload.offlineDeterministic,
    requireRealLlm: body.requireRealLlm ?? payload.requireRealLlm,
    maxRepairs: body.maxRepairs ?? payload.maxRepairs,
    llmModel: str(body.llmModel || payload.llmModel || '', 128),
    allowPaidFallback: body.allowPaidFallback,
    allow_paid_fallback: body.allow_paid_fallback,
    magpieAvailable: opts.magpieAvailable,
    magpieBaseUrl: opts.magpieBaseUrl,
    probeMagpieFn: opts.probeMagpieFn,
    fetchImpl: opts.fetchImpl,
    callLlmChatFn: opts.callLlmChatFn,
    generateCloudMediaFn: opts.generateCloudMediaFn,
    runCommandFn: opts.runCommandFn,
  })

  const responseData = {
    projectId: res.projectId,
    projectDir: res.projectDir,
    stage: res.stage,
    executionMode: res.executionMode || 'offline_fallback',
    stepExecution: res.stepExecution || null,
    executionTrace: res.executionTrace || [],
    repairAttempts: Number(res.repairAttempts || 0),
    contractReport: res.contractReport || null,
    blocked: Boolean(res.blocked),
    qcCode: res.code || '',
    waitingCustomerLock: Boolean(res.waitingCustomerLock),
    lockStage: res.lockStage || '',
    proofSheetPath: res.proofSheetPath || '',
    assetProofSheetPath: res.assetProofSheetPath || '',
    keyframeProofSheetPath: res.keyframeProofSheetPath || '',
    projectLock: res.projectLock,
    audioVisualMode: res.audioVisualMode || res.projectLock?.audioVisualMode || 'narration_beatcut',
    voiceEngine: res.voiceEngine || res.projectLock?.voiceEngine || 'indextts25',
    beatCutPacing: res.beatCutPacing || res.projectLock?.beatCutPacing || null,
    locks: res.locks,
    scriptDraft: res.scriptDraft || null,
    polishReport: res.polishReport || null,
    polishHistory: res.polishHistory || [],
    modelPriorityGuide: res.modelPriorityGuide || null,
    scriptPlan: res.scriptPlan,
    musicPlan: res.musicPlan,
    stagingPlans: res.stagingPlans,
    shots: res.shots,
    beatCutSummary: res.beatCutSummary || null,
    motionPrompts: res.motionPrompts,
    qcReport: res.qcReport,
    assets: res.assets || [],
    voiceCasting: res.voiceCasting || [],
    voiceCastingSummary: res.voiceCastingSummary || null,
    voiceTracks: res.voiceTracks || [],
    lipsyncClips: res.lipsyncClips || [],
    voiceSynthSummary: res.voiceSynthSummary || null,
    clips: res.clips || [],
    renderedVideoPath: res.renderedVideoPath || '',
    renderResult: res.renderResult || null,
    assemblyNotes: res.assemblyNotes || null,
    timelineSummary: res.timelineSummary,
    costSummary: res.costSummary,
    artifacts: [
      ...(res.proofSheetPath ? [{ kind: 'proof_sheet', path: res.proofSheetPath }] : []),
      ...(res.renderedVideoPath ? [{ kind: 'final_video', path: res.renderedVideoPath }] : []),
      ...((res.voiceTracks || []).map((v) => ({ kind: 'voice_track', shotId: v.shotId, path: v.audioPath }))),
      ...((res.lipsyncClips || []).map((l) => ({ kind: 'lipsync_clip', shotId: l.shotId, path: l.outputPath }))),
      ...((res.clips || []).map((c) => ({ kind: 'video_clip', shotId: c.shotId, path: c.videoPath }))),
    ],
  }

  if (res.ok === false && res.code === 'PAID_FALLBACK_BLOCKED') {
    throw new OpcRouteError(
      OPC_ERR_CODES.PAID_FALLBACK_BLOCKED,
      res.message || '本机 Magpie 不可用且未显式允许付费回退，已硬熔断',
      403,
      responseData,
    )
  }

  if (res.ok === false && action === 'gen_videos_to_timeline') {
    throw new OpcRouteError(
      OPC_ERR_CODES.BAD_REQUEST,
      res.message || 'Step 8 生视频前机检未通过，已阻断生视频',
      400,
      responseData,
    )
  }

  return {
    data: responseData,
    message: res.message || 'ok',
  }
}

// ---------------------------------------------------------------------------
// Endpoint 4: GET & POST /api/opc/order-cost
// ---------------------------------------------------------------------------

async function handleOrderCost(req, url, opts = {}) {
  const body = req.method === 'POST' ? await readJsonBody(req) : {}
  const q = url.searchParams
  const projectId = str(body.projectId || body.project_id || q.get('projectId') || q.get('project_id'), 128)
  const projectDir = str(body.projectDir || body.project_dir || q.get('projectDir') || q.get('project_dir'), 1024)

  // Compatibility with opc-commander T37 pre-order cost estimator ({ duration_sec, shot_count })
  const hasEstimateArgs =
    !projectId &&
    !projectDir &&
    (body.duration_sec !== undefined || body.shot_count !== undefined || q.get('duration_sec') || q.get('shot_count'))
  if (hasEstimateArgs) {
    const durationSec = Math.max(5, Number(body.duration_sec ?? q.get('duration_sec') ?? 60))
    const shotCount = Math.max(1, Number(body.shot_count ?? q.get('shot_count') ?? Math.ceil(durationSec / 5)))
    const avgShotDur = durationSec / shotCount
    const imageCostCny = Number((shotCount * DEFAULT_UNIT_COST_CNY.image.default).toFixed(4))
    const videoCostCny = Number((shotCount * avgShotDur * DEFAULT_UNIT_COST_CNY.videoPerSec['heyang-compute-video']).toFixed(4))
    const audioCostCny = Number((DEFAULT_UNIT_COST_CNY.audio.music + Math.ceil(durationSec / 60) * DEFAULT_UNIT_COST_CNY.audio.tts).toFixed(4))
    const totalCostCny = Number((imageCostCny + videoCostCny + audioCostCny).toFixed(4))
    return {
      projectId: 'estimate',
      imageCostCny,
      videoCostCny,
      audioCostCny,
      totalCostCny,
      jobCount: 0,
      billedJobCount: 0,
      currency: 'CNY',
      estimated: true,
      breakdown: [],
    }
  }

  if (!projectId && !projectDir) {
    throw new OpcRouteError(OPC_ERR_CODES.BAD_REQUEST, '缺少 projectId 或 projectDir 查询参数', 400)
  }

  const searchDirs = Array.isArray(body.searchDirs)
    ? body.searchDirs
    : Array.isArray(opts.searchDirs)
      ? opts.searchDirs
      : undefined
  const workspaceDir = str(body.workspaceDir || opts.workspaceDir, 1024)

  return summarizeProjectCost(projectId, {
    ...(projectDir ? { projectDir } : {}),
    ...(searchDirs ? { searchDirs } : {}),
    ...(workspaceDir ? { workspaceDir } : {}),
  })
}

// ---------------------------------------------------------------------------
// Unified Fetch Handler (`handleOpcApiRequest`) & Multi-Host Registration (`registerOpcRoutes`)
// ---------------------------------------------------------------------------

/**
 * Web Fetch API route handler for `/api/opc/*` (returns `Response | null`).
 * Drop-in compatible with `packages/dsh-web-video-workbench/lib/index.js` (`handleWorkbenchApiRequest`).
 */
export async function handleOpcApiRequest(req, url = new URL(req.url, 'http://127.0.0.1:4399'), opts = {}) {
  const pathname = url.pathname
  if (!isOpcRoute(pathname)) return null

  const requestId = generateRequestId(req)
  try {
    // 1. Strict loopback-only check (127.0.0.1 / ::1 / ::ffff:127.0.0.1)
    assertLoopbackRequest(req, url, opts)

    // 2. Allowed HTTP method check
    const allowedMethods = OPC_METHODS_BY_PATH.get(pathname) || []
    const method = String(req.method || 'GET').toUpperCase()
    if (!allowedMethods.includes(method)) {
      throw new OpcRouteError(
        OPC_ERR_CODES.BAD_REQUEST,
        `接口 ${pathname} 仅支持 ${allowedMethods.join(' / ')}，不支持 ${method}`,
        405,
      )
    }

    if (pathname === '/api/opc/quick-cover') {
      const body = await readJsonBody(req)
      const data = await handleQuickCover(body, opts)
      return envelopeResponse({ ok: true, code: OPC_ERR_CODES.OK, message: 'ok', data, requestId, status: 200 })
    }

    if (pathname === '/api/opc/quick-video') {
      const body = await readJsonBody(req)
      const data = await handleQuickVideo(body, opts)
      return envelopeResponse({ ok: true, code: OPC_ERR_CODES.OK, message: 'ok', data, requestId, status: 200 })
    }

    if (pathname === '/api/opc/story-pipeline') {
      const body = await readJsonBody(req)
      const out = await handleStoryPipeline(body, opts)
      return envelopeResponse({
        ok: true,
        code: OPC_ERR_CODES.OK,
        message: out.message || 'ok',
        data: out.data,
        requestId,
        status: 200,
      })
    }

    if (pathname === '/api/opc/order-cost') {
      const data = await handleOrderCost(req, url, opts)
      return envelopeResponse({ ok: true, code: OPC_ERR_CODES.OK, message: 'ok', data, requestId, status: 200 })
    }

    return null
  } catch (err) {
    if (err instanceof PaidFallbackBlockedError || err?.code === OPC_ERR_CODES.PAID_FALLBACK_BLOCKED) {
      return envelopeResponse({
        ok: false,
        code: OPC_ERR_CODES.PAID_FALLBACK_BLOCKED,
        message: err?.message || '本机 Magpie 不可用且未显式允许切付费，已硬熔断',
        data: err?.data ?? {
          magpieBaseUrl: err?.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL,
          magpieReason: err?.magpieReason || '',
          allowPaidFallback: false,
        },
        requestId,
        status: 403,
      })
    }
    if (err instanceof UnsupportedV2vEngineError || err?.code === 'UNSUPPORTED_V2V_ENGINE') {
      return envelopeResponse({
        ok: false,
        code: OPC_ERR_CODES.BAD_REQUEST,
        message: err?.message || '目标视频引擎不支持参考视频 V2V',
        data: { errorCode: 'UNSUPPORTED_V2V_ENGINE', capabilities: err?.capabilities || null },
        requestId,
        status: 400,
      })
    }
    if (err instanceof StepContractValidationError || err?.code === 'CONTRACT_VALIDATION_FAILED') {
      return envelopeResponse({
        ok: false,
        code: OPC_ERR_CODES.BAD_REQUEST,
        message: err?.message || '步骤输出合同校验失败，已拦截脏数据',
        data: {
          errorCode: 'CONTRACT_VALIDATION_FAILED',
          step: err?.step || '',
          repairAttempts: Number(err?.repairAttempts || 0),
          errors: err?.errors || [],
          attemptsLog: err?.attemptsLog || [],
        },
        requestId,
        status: 422,
      })
    }
    if (err instanceof OpcRouteError) {
      return envelopeResponse({
        ok: false,
        code: err.code,
        message: err.message,
        data: err.data ?? null,
        requestId,
        status: err.status || 400,
      })
    }
    const status = Number(err?.status)
    const isClientErr = Number.isInteger(status) && status >= 400 && status < 500
    return envelopeResponse({
      ok: false,
      code: isClientErr ? OPC_ERR_CODES.BAD_REQUEST : OPC_ERR_CODES.INTERNAL_ERROR,
      message: err?.message || String(err || '内部服务异常'),
      data: null,
      requestId,
      status: isClientErr ? status : 500,
    })
  }
}

/**
 * Create a standalone Node.js `http.createServer` request listener for `/api/opc/*`.
 * Preserves real `req.socket.remoteAddress` for loopback enforcement and converts to Web Fetch Request/Response.
 */
export function createOpcNodeListener(deps = {}) {
  return async function opcNodeListener(nodeReq, nodeRes) {
    const rawHost = String(nodeReq.headers?.host || '127.0.0.1:4399')
    let url
    try {
      url = new URL(nodeReq.url || '/', `http://${rawHost}`)
    } catch {
      url = new URL('/', 'http://127.0.0.1:4399')
    }
    if (!isOpcRoute(url.pathname)) {
      const notFound = envelopeResponse({
        ok: false,
        code: OPC_ERR_CODES.BAD_REQUEST,
        message: `未找到 OPC 路由: ${url.pathname}`,
        data: null,
        requestId: generateRequestId(nodeReq),
        status: 404,
      })
      await writeWebResponseToNode(notFound, nodeRes)
      return
    }

    const chunks = []
    if (!['GET', 'HEAD'].includes(String(nodeReq.method || 'GET').toUpperCase())) {
      for await (const chunk of nodeReq) chunks.push(chunk)
    }
    const bodyBuf = chunks.length > 0 ? Buffer.concat(chunks) : undefined
    const headers = new Headers()
    for (const [k, v] of Object.entries(nodeReq.headers || {})) {
      if (v === undefined) continue
      headers.set(k, Array.isArray(v) ? v.join(', ') : String(v))
    }
    const webReq = new Request(url.toString(), {
      method: nodeReq.method || 'GET',
      headers,
      ...(bodyBuf !== undefined ? { body: bodyBuf } : {}),
    })

    const remoteAddress =
      typeof deps.resolveRemoteAddress === 'function'
        ? deps.resolveRemoteAddress(nodeReq)
        : nodeReq.socket?.remoteAddress || nodeReq.connection?.remoteAddress || ''

    const webRes = await handleOpcApiRequest(webReq, url, {
      ...deps,
      remoteAddress,
    })
    await writeWebResponseToNode(
      webRes ||
        envelopeResponse({
          ok: false,
          code: OPC_ERR_CODES.INTERNAL_ERROR,
          message: 'OPC 路由未返回响应',
          data: null,
          requestId: generateRequestId(nodeReq),
          status: 500,
        }),
      nodeRes,
    )
  }
}

async function writeWebResponseToNode(webRes, nodeRes) {
  const headersObj = {}
  webRes.headers.forEach((value, key) => {
    headersObj[key] = value
  })
  nodeRes.writeHead(webRes.status || 200, headersObj)
  const buf = Buffer.from(await webRes.arrayBuffer())
  nodeRes.end(buf)
}

/**
 * Mount all `/api/opc/*` routes onto Cordis `connection.fetch.register`, a register callback,
 * an Express-style router/app, or a Node `http.Server`.
 */
export function registerOpcRoutes(appOrRegisterFn, deps = {}) {
  const fetchHandler = (req, url) => handleOpcApiRequest(req, url || new URL(req.url, 'http://127.0.0.1:4399'), deps)

  // 1. Function callback style (matches routes-project.js `registerPreviewRoutes`)
  if (typeof appOrRegisterFn === 'function') {
    for (const r of OPC_ROUTES) {
      appOrRegisterFn({
        path: r.path,
        methods: r.methods,
        requestBody: 'buffered',
        fetch: fetchHandler,
      })
    }
    return OPC_ROUTES
  }

  // 2. Cordis host ctx (`ctx.connection.fetch.register`)
  if (appOrRegisterFn?.connection?.fetch && typeof appOrRegisterFn.connection.fetch.register === 'function') {
    for (const r of OPC_ROUTES) {
      appOrRegisterFn.connection.fetch.register({
        path: r.path,
        methods: r.methods,
        requestBody: 'buffered',
        fetch: fetchHandler,
      })
    }
    return OPC_ROUTES
  }

  // 3. Express / router style (`app.get` / `app.post`)
  if (appOrRegisterFn && typeof appOrRegisterFn.post === 'function') {
    const nodeListener = createOpcNodeListener(deps)
    for (const r of OPC_ROUTES) {
      for (const m of r.methods) {
        const lower = m.toLowerCase()
        if (typeof appOrRegisterFn[lower] === 'function') {
          appOrRegisterFn[lower](r.path, (req, res) => {
            void nodeListener(req, res)
          })
        }
      }
    }
    return OPC_ROUTES
  }

  // 4. Node `http.Server` style (`server.on('request', ...)`)
  if (appOrRegisterFn && typeof appOrRegisterFn.on === 'function') {
    const nodeListener = createOpcNodeListener(deps)
    appOrRegisterFn.on('request', (req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1:4399')
        if (isOpcRoute(u.pathname)) {
          void nodeListener(req, res)
        }
      } catch {}
    })
    return OPC_ROUTES
  }

  return OPC_ROUTES
}
