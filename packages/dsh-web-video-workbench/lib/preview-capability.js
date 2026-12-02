/**
 * Preview Capability & Deterministic Fingerprint Security Module (Wave 1B · W1-D)
 * Implements ADU-P0-01 (deterministic contentFingerprint/outputFingerprint + protocolVersion 2 bridge)
 * and ADU-P0-02 (least-privilege previewTicket schema "dsh-preview-capability/1" + path/scope guards).
 *
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, openSync, readFileSync, readSync, realpathSync, closeSync, statSync } from 'node:fs'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export const PREVIEW_PROTOCOL_VERSION = 2
export const PREVIEW_TICKET_SCHEMA = 'dsh-preview-capability/1'
export const PREVIEW_ALLOWED_SCOPES = Object.freeze([
  'preview:html',
  'preview:assets',
  'preview:timeline',
  'preview:seek',
])
export const PREVIEW_SANDBOX_ATTR = 'allow-scripts'
export const DEFAULT_PREVIEW_TICKET_TTL_MS = 10 * 60 * 1000
export const MAX_PREVIEW_TICKET_TTL_MS = 30 * 60 * 1000

const ALLOWED_SCOPE_SET = new Set(PREVIEW_ALLOWED_SCOPES)

export const PREVIEW_SECURITY_HEADERS = Object.freeze({
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
})

// 易变/非内容字段：严禁混入确定性 contentFingerprint
const VOLATILE_CONTENT_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'lastOpenedAt',
  'lastBuildAt',
  'lastRenderedAt',
  'renderedAt',
  'checkedAt',
  'generatedAt',
  'syncedAt',
  'savedAt',
  'timestamp',
  'ts',
  'taskId',
  'runId',
  'jobId',
  'buildId',
  'previewSessionId',
  'sessionId',
  'nonce',
  'requestId',
  'request_id',
  'projectDir',
  'workspaceRoot',
  'tempDir',
  'tmpDir',
  'outputDir',
  'absPath',
  'absolutePath',
  'localPath',
  'sourcePath',
  'originalPath',
  'mtime',
  'mtimeMs',
  'ctime',
  'ctimeMs',
  'atime',
  'atimeMs',
  'birthtime',
  'birthtimeMs',
  'randomSeedId',
])

// 允许通过 preview:assets 暴露的最小目录白名单
const ALLOWED_PREVIEW_ASSET_ROOTS = new Set([
  'assets',
  'output',
  'fonts',
  'uploads',
  'audio',
  'reference',
])

// 允许通过 preview:assets 暴露的安全静态文件后缀白名单
const ALLOWED_PREVIEW_ASSET_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
  '.mp4',
  '.webm',
  '.mov',
  '.wav',
  '.mp3',
  '.m4a',
  '.aac',
  '.ogg',
  '.flac',
  '.woff2',
  '.woff',
  '.ttf',
  '.otf',
  '.css',
  '.vtt',
  '.srt',
])

// 允许通过 preview:assets 暴露的极少数只读构建 JSON（绝不含 script.json / package.json / 密钥文件）
const ALLOWED_PREVIEW_JSON_PATHS = new Set([
  'output/timing-contract.json',
])

const FORBIDDEN_BASENAME_RE = /^(?:\.env(?:\..+)?|.*\.key|.*\.pem|.*\.p12|.*\.pfx|.*secret.*|.*token.*|.*credential.*|script\.json|package\.json|package-lock\.json|pnpm-lock\.yaml)$/i

export const PREVIEW_MIME_MAP = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.vtt': 'text/vtt; charset=utf-8',
  '.srt': 'text/plain; charset=utf-8',
})

export class PreviewSecurityError extends Error {
  constructor(message, status = 403, code = 'PREVIEW_FORBIDDEN') {
    super(message)
    this.name = 'PreviewSecurityError'
    this.status = status
    this.code = code
    this.expose = true
  }
}

/* ========================================================================== *
 *  Logging Redaction (完整票据严禁写入任何日志或错误消息)
 * ========================================================================== */

const TICKET_TOKEN_RE = /\bv1\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g
const TICKET_QUERY_RE = /([?&]ticket=)[^&\s"'<>]+/gi
const BEARER_TICKET_RE = /(Bearer\s+)v1\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/gi

/**
 * 脱敏字符串中任何 previewTicket 片段，确保日志与报错绝不泄漏完整票据。
 */
export function redactPreviewTicket(input) {
  if (input === null || input === undefined) return ''
  const s = String(input)
  return s
    .replace(BEARER_TICKET_RE, '$1v1.[REDACTED]')
    .replace(TICKET_QUERY_RE, '$1[REDACTED]')
    .replace(TICKET_TOKEN_RE, 'v1.[REDACTED]')
}

const SENSITIVE_META_KEY_RE = /(?:^|_|-)(?:ticket|previewticket|token|secret|nonce|authorization|cookie|apikey|api_key|password)(?:$|_|-)/i

/**
 * 递归脱敏日志元数据对象，返回可安全打印的新对象。
 */
export function sanitizePreviewLogMeta(value, depth = 0) {
  if (depth > 8) return '[MAX_DEPTH]'
  if (value === null || value === undefined) return value
  if (typeof value === 'string') return redactPreviewTicket(value)
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.map((item) => sanitizePreviewLogMeta(item, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_META_KEY_RE.test(k)) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = sanitizePreviewLogMeta(v, depth + 1)
      }
    }
    return out
  }
  return redactPreviewTicket(String(value))
}

/* ========================================================================== *
 *  Canonical Serialization & Deterministic Fingerprints (ADU-P0-01)
 * ========================================================================== */

/**
 * 规范化为确定性 JSON 字符串（递归键排序，数字规范化，无易变顺序依赖）。
 */
export function canonicalStringify(value) {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'null'
    return Object.is(value, -0) ? '0' : JSON.stringify(value)
  }
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalStringify(item))).join(',')}]`
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`)
    return `{${parts.join(',')}}`
  }
  return 'null'
}

export function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * 分块流式读取文件完整内容计算 SHA-256（无大文件抽样盲区，绝不依赖 mtime）。
 */
export function hashFileSha256(absPath) {
  const hash = createHash('sha256')
  const fd = openSync(absPath, 'r')
  const chunkSize = 64 * 1024
  const buf = Buffer.allocUnsafe(chunkSize)
  let totalBytes = 0
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, chunkSize, null)
      if (n <= 0) break
      totalBytes += n
      hash.update(n === chunkSize ? buf : buf.subarray(0, n))
    }
  } finally {
    closeSync(fd)
  }
  return { sha256: hash.digest('hex'), size: totalBytes }
}

function normalizePosixRel(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw.trim().replace(/\\/g, '/')
  while (s.startsWith('./')) s = s.slice(2)
  s = s.replace(/^\/+/, '')
  return s
}

/**
 * 校验并解析位于 rootDir 内部的真实文件路径（realpathSync + path.relative，防兄弟前缀目录与符号链接逃逸）。
 */
export function resolvePathInsideRoot(rootDir, relPath) {
  if (!rootDir || typeof rootDir !== 'string') {
    throw new PreviewSecurityError('无效的工程根目录', 400, 'INVALID_PROJECT_ROOT')
  }
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw new PreviewSecurityError('资源路径不能为空', 400, 'INVALID_ASSET_PATH')
  }
  if (relPath.includes('\0') || /[\r\n]/.test(relPath)) {
    throw new PreviewSecurityError('资源路径包含非法控制字符', 403, 'ASSET_PATH_FORBIDDEN')
  }
  const normalizedInput = relPath.trim()
  if (isAbsolute(normalizedInput) || /^[a-zA-Z]:/.test(normalizedInput) || normalizedInput.startsWith('\\\\')) {
    throw new PreviewSecurityError('禁止使用绝对路径访问预览资源', 403, 'ASSET_PATH_FORBIDDEN')
  }
  const posixRel = normalizePosixRel(normalizedInput)
  const segments = posixRel.split('/').filter(Boolean)
  if (segments.length === 0 || segments.some((seg) => seg === '..' || seg === '.')) {
    throw new PreviewSecurityError('检测到路径穿越企图，已拒绝访问', 403, 'ASSET_PATH_FORBIDDEN')
  }

  let realRoot
  try {
    realRoot = realpathSync(resolve(rootDir))
  } catch {
    throw new PreviewSecurityError('工程目录不存在', 404, 'PROJECT_NOT_FOUND')
  }

  const candidate = resolve(realRoot, posixRel)
  const preRel = relative(realRoot, candidate)
  if (!preRel || preRel.startsWith('..') || isAbsolute(preRel)) {
    throw new PreviewSecurityError('目标路径超出工程目录边界', 403, 'ASSET_PATH_FORBIDDEN')
  }

  if (!existsSync(candidate)) {
    return { exists: false, realRoot, realTarget: candidate, relPath: posixRel }
  }

  let realTarget
  try {
    realTarget = realpathSync(candidate)
  } catch {
    throw new PreviewSecurityError('无法解析目标资源路径', 403, 'ASSET_PATH_FORBIDDEN')
  }

  const postRel = relative(realRoot, realTarget)
  if (!postRel || postRel.startsWith('..') || isAbsolute(postRel)) {
    throw new PreviewSecurityError('检测到符号链接或跨目录逃逸，已拒绝访问', 403, 'ASSET_PATH_FORBIDDEN')
  }

  return {
    exists: true,
    realRoot,
    realTarget,
    relPath: postRel.split(sep).join('/'),
  }
}

/**
 * 规范化值，剔除时间/随机任务 ID/临时绝对路径字段，确保仅保留确定性业务内容。
 */
function stripVolatileAndNormalize(value, realRoot = '', depth = 0) {
  if (depth > 20) return null
  if (value === null || value === undefined) return null
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : null
  if (typeof value === 'string') {
    // 若字符串恰好是工程内绝对路径，转为稳定 POSIX 相对路径；绝不保留临时目录绝对前缀
    if (realRoot && (isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value))) {
      try {
        const candidate = resolve(value)
        const rel = relative(realRoot, candidate)
        if (rel && !rel.startsWith('..') && !isAbsolute(rel)) {
          return rel.split(sep).join('/')
        }
      } catch {}
    }
    return value
  }
  if (Array.isArray(value)) {
    return value.map((item) => stripVolatileAndNormalize(item, realRoot, depth + 1))
  }
  if (typeof value === 'object') {
    const out = {}
    const keys = Object.keys(value).sort()
    for (const k of keys) {
      if (VOLATILE_CONTENT_KEYS.has(k)) continue
      const v = value[k]
      if (v === undefined) continue
      out[k] = stripVolatileAndNormalize(v, realRoot, depth + 1)
    }
    return out
  }
  return null
}

/**
 * 从工程脚本和目录收集所有输入资源的文件哈希（仅相对路径 + 字节数 + 完整 SHA-256，绝不含 mtime 或临时路径）。
 */
export function collectProjectAssetDigests(projectDir, script = null) {
  const realRoot = realpathSync(resolve(projectDir))
  const relSet = new Set()

  const addCandidate = (rawPath) => {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return
    let rel = ''
    if (isAbsolute(rawPath) || /^[a-zA-Z]:[\\/]/.test(rawPath)) {
      const r = relative(realRoot, resolve(rawPath))
      if (r && !r.startsWith('..') && !isAbsolute(r)) rel = r.split(sep).join('/')
    } else {
      rel = normalizePosixRel(rawPath)
    }
    if (!rel || rel.startsWith('..') || rel.startsWith('output/')) return
    relSet.add(rel)
  }

  // 1. assets/manifest.json 登记的工程素材
  const manifestPath = join(realRoot, 'assets', 'manifest.json')
  if (existsSync(manifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
      for (const item of Array.isArray(manifest?.items) ? manifest.items : []) {
        if (item?.path) addCandidate(item.path)
        if (item?.editedPath) addCandidate(item.editedPath)
        if (item?.webPath) addCandidate(item.webPath)
      }
    } catch {}
  }

  // 2. script.json 中显式引用的素材 / 配音 / BGM / 数字人 / 参考视频
  if (script && typeof script === 'object') {
    if (script.bgm?.uploadedPath) addCandidate(script.bgm.uploadedPath)
    if (script.bgm?.path) addCandidate(script.bgm.path)
    if (script.avatarClip?.path) addCandidate(script.avatarClip.path)
    if (script.referenceStyle?.sourceRelPath) addCandidate(script.referenceStyle.sourceRelPath)
    if (script.referenceStyle?.sourceRel) addCandidate(script.referenceStyle.sourceRel)
    for (const sc of Array.isArray(script.scenes) ? script.scenes : []) {
      if (!sc || typeof sc !== 'object') continue
      if (sc.audioFile) addCandidate(sc.audioFile)
      if (sc.masteredAudioFile) addCandidate(sc.masteredAudioFile)
      for (const m of Array.isArray(sc.media) ? sc.media : []) {
        if (m?.path) addCandidate(m.path)
        if (m?.webPath) addCandidate(m.webPath)
      }
      for (const cue of Array.isArray(sc.sfxCues) ? sc.sfxCues : []) {
        if (cue?.path) addCandidate(cue.path)
      }
    }
  }

  // 3. 工程级结构蓝图（若存在）
  for (const extraRel of ['plan.json', 'brand-kit.json']) {
    if (existsSync(join(realRoot, extraRel))) addCandidate(extraRel)
  }

  const digests = []
  for (const rel of [...relSet].sort()) {
    try {
      const resolved = resolvePathInsideRoot(realRoot, rel)
      if (!resolved.exists) continue
      const st = statSync(resolved.realTarget)
      if (!st.isFile()) continue
      const { sha256, size } = hashFileSha256(resolved.realTarget)
      digests.push({ relPath: resolved.relPath, size, sha256 })
    } catch {
      // 跳过越界或不可读路径，不泄露宿主路径
    }
  }
  digests.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
  return digests
}

/**
 * 收集工程构建输出产物指纹（与输入 contentFingerprint 严格分离）。
 */
export function collectOutputArtifactDigests(projectDir, extraOutputRels = []) {
  const realRoot = realpathSync(resolve(projectDir))
  const defaultOutputs = [
    'index.html',
    'output/final.mp4',
    'output/master-audio.wav',
    'output/snapshot-3x3.png',
    'output/timing-contract.json',
  ]
  const targets = [...new Set([...defaultOutputs, ...(Array.isArray(extraOutputRels) ? extraOutputRels : []).map(normalizePosixRel).filter(Boolean)])].sort()

  const digests = []
  for (const rel of targets) {
    try {
      const resolved = resolvePathInsideRoot(realRoot, rel)
      if (!resolved.exists) {
        digests.push({ relPath: rel, exists: false, size: 0, sha256: null })
        continue
      }
      const st = statSync(resolved.realTarget)
      if (!st.isFile()) {
        digests.push({ relPath: rel, exists: false, size: 0, sha256: null })
        continue
      }
      const { sha256, size } = hashFileSha256(resolved.realTarget)
      digests.push({ relPath: resolved.relPath, exists: true, size, sha256 })
    } catch {
      digests.push({ relPath: rel, exists: false, size: 0, sha256: null })
    }
  }
  return digests
}

export function extractCanvasMeta(script = {}) {
  const width = Math.max(1, Math.round(Number(script?.width) || 1920))
  const height = Math.max(1, Math.round(Number(script?.height) || 1080))
  const fpsRaw = Number(script?.fps)
  const fps = Number.isFinite(fpsRaw) && fpsRaw > 0 ? Math.round(fpsRaw * 1000) / 1000 : 30
  const scenes = Array.isArray(script?.scenes) ? script.scenes : []
  const summedSec = scenes.reduce((acc, sc) => acc + Math.max(0, Number(sc?.durationSec) || 0), 0)
  const totalDurationSec = Number(script?.totalDurationSec) > 0 ? Number(script.totalDurationSec) : summedSec
  const explicitFrames = Math.round(Number(script?.totalDurationInFrames) || 0)
  const totalFrames = explicitFrames > 0 ? explicitFrames : Math.max(1, Math.round(totalDurationSec * fps))
  return {
    width,
    height,
    fps,
    totalDurationSec: Math.round(totalDurationSec * 1000) / 1000,
    totalFrames,
  }
}

/**
 * 纯函数计算确定性 contentFingerprint（SHA-256 hex）。
 * 输入覆盖：规范化工程内容 + 引擎/版本 + 模板/配置 + 资源清单哈希 + 画布/fps。
 * 严禁混入当前时间、随机任务 ID、文件 mtime 或临时绝对路径！
 */
export function computeContentFingerprint({
  script = {},
  engine,
  engineVersion,
  templateConfig = null,
  canvas = null,
  assetDigests = [],
  realRoot = '',
} = {}) {
  const normalizedScript = stripVolatileAndNormalize(script || {}, realRoot)
  const resolvedCanvas = canvas
    ? {
        width: Math.max(1, Math.round(Number(canvas.width) || 1920)),
        height: Math.max(1, Math.round(Number(canvas.height) || 1080)),
        fps: Number(canvas.fps) > 0 ? Math.round(Number(canvas.fps) * 1000) / 1000 : 30,
        totalFrames: Math.max(1, Math.round(Number(canvas.totalFrames) || 1)),
        totalDurationSec: Math.round((Number(canvas.totalDurationSec) || 0) * 1000) / 1000,
      }
    : extractCanvasMeta(script)

  const normalizedEngine = {
    name: String(engine || script?.engine || 'html').trim().toLowerCase(),
    version: String(engineVersion || script?.engineVersion || 'v2').trim(),
    authoringMode: String(script?.authoringMode || '').trim(),
    creationMode: String(script?.creationMode || '').trim(),
  }

  const normalizedTemplate = stripVolatileAndNormalize(
    templateConfig || {
      templateId: script?.templateId || '',
      style: script?.style || 'tech',
      styleMode: script?.styleMode || '',
      styleProfile: script?.styleProfile || null,
      theme: script?.theme || null,
      narrationMode: script?.narrationMode || 'tts',
      pacingMode: script?.pacingMode || 'auto',
      bgmMode: script?.bgmMode || 'auto',
      targetPlatform: script?.targetPlatform || 'universal',
      aspectRatio: script?.aspectRatio || '16:9',
      quality: script?.quality || '1080p',
      visual3dMode: script?.visual3dMode || 'auto',
      figureStyleChoice: script?.figureStyleChoice || 'auto',
      aiBadgeEnabled: Boolean(script?.aiBadgeEnabled ?? script?.aiBadge ?? false),
      aiBadgePosition: script?.aiBadgePosition || '',
      aiBadgeText: script?.aiBadgeText || '',
      endNotice: Boolean(script?.endNotice),
      endNoticeCredit: Boolean(script?.endNoticeCredit),
      audioSpec: script?.audioSpec || null,
    },
    realRoot,
  )

  const normalizedAssets = (Array.isArray(assetDigests) ? assetDigests : [])
    .filter((item) => item && typeof item.relPath === 'string' && typeof item.sha256 === 'string')
    .map((item) => ({
      relPath: normalizePosixRel(item.relPath),
      size: Math.max(0, Math.round(Number(item.size) || 0)),
      sha256: String(item.sha256).toLowerCase(),
    }))
    .sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))

  const payload = {
    fingerprintSchema: 'dsh-preview-content-fp/1',
    engine: normalizedEngine,
    canvas: resolvedCanvas,
    templateConfig: normalizedTemplate,
    content: normalizedScript,
    assets: normalizedAssets,
  }
  return sha256Hex(canonicalStringify(payload))
}

/**
 * 纯函数计算分离的 outputFingerprint（SHA-256 hex），仅反映构建输出产物。
 */
export function computeOutputFingerprint({ outputDigests = [], htmlContent = null } = {}) {
  const normalizedOutputs = (Array.isArray(outputDigests) ? outputDigests : [])
    .filter((item) => item && typeof item.relPath === 'string')
    .map((item) => ({
      relPath: normalizePosixRel(item.relPath),
      exists: Boolean(item.exists),
      size: Math.max(0, Math.round(Number(item.size) || 0)),
      sha256: item.sha256 ? String(item.sha256).toLowerCase() : null,
    }))
    .sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))

  const payload = {
    fingerprintSchema: 'dsh-preview-output-fp/1',
    outputs: normalizedOutputs,
    ...(typeof htmlContent === 'string'
      ? { inlineHtmlSha256: sha256Hex(Buffer.from(htmlContent, 'utf8')) }
      : {}),
  }
  return sha256Hex(canonicalStringify(payload))
}

/**
 * 派生稳定且不泄露宿主磁盘绝对路径的工程标识 projectId。
 * 不同物理目录的工程绝不碰撞（防止跨项目票据越权）。
 */
export function deriveProjectId(projectDir, script = null) {
  const realRoot = existsSync(resolve(projectDir)) ? realpathSync(resolve(projectDir)) : resolve(projectDir)
  const dirKey = realRoot.replace(/\\/g, '/').toLowerCase()
  const dirHash = sha256Hex(dirKey).slice(0, 12)
  const rawBase = String(script?.projectId || basename(realRoot) || 'project')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'project'
  return `${rawBase}-${dirHash}`
}

/**
 * 计算工程完整的预览构建指纹集（确定性 contentFingerprint、分离 outputFingerprint、派生 buildId 与画布参数）。
 */
export function computePreviewFingerprints(projectDir, opts = {}) {
  const realRoot = realpathSync(resolve(projectDir))
  let script = opts.script || null
  if (!script) {
    const scriptPath = join(realRoot, 'script.json')
    if (!existsSync(scriptPath)) {
      throw new PreviewSecurityError('该目录不是有效视频工程（缺少 script.json）', 404, 'PROJECT_NOT_FOUND')
    }
    script = JSON.parse(readFileSync(scriptPath, 'utf8'))
  }
  const canvas = extractCanvasMeta(script)
  const assetDigests = opts.assetDigests || collectProjectAssetDigests(realRoot, script)
  const outputDigests = opts.outputDigests || collectOutputArtifactDigests(realRoot, opts.extraOutputRels)
  const contentFingerprint = computeContentFingerprint({
    script,
    engine: opts.engine || script.engine,
    engineVersion: opts.engineVersion || script.engineVersion,
    templateConfig: opts.templateConfig || null,
    canvas,
    assetDigests,
    realRoot,
  })
  const outputFingerprint = computeOutputFingerprint({ outputDigests })
  const projectId = opts.projectId || deriveProjectId(realRoot, script)
  const buildId =
    typeof opts.buildId === 'string' && opts.buildId.trim()
      ? opts.buildId.trim().slice(0, 96)
      : `bld_${contentFingerprint.slice(0, 12)}_${outputFingerprint.slice(0, 8)}`

  return {
    projectId,
    buildId,
    contentFingerprint,
    outputFingerprint,
    canvas,
    assetDigestCount: assetDigests.length,
    outputDigestCount: outputDigests.filter((d) => d.exists).length,
  }
}

/* ========================================================================== *
 *  Preview Ticket (schema: "dsh-preview-capability/1") & Session Registry
 * ========================================================================== */

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    throw new PreviewSecurityError('预览票据编码格式无效', 401, 'TICKET_MALFORMED')
  }
  const pad = (4 - (str.length % 4)) % 4
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad)
  return Buffer.from(b64, 'base64')
}

export function validatePreviewScopes(scopes) {
  if (!Array.isArray(scopes) || scopes.length === 0) {
    throw new PreviewSecurityError('预览票据必须声明至少一个合法最小 scope', 403, 'TICKET_ILLEGAL_SCOPE')
  }
  const unique = []
  const seen = new Set()
  for (const raw of scopes) {
    if (typeof raw !== 'string' || !ALLOWED_SCOPE_SET.has(raw)) {
      throw new PreviewSecurityError('预览票据包含越权或非法 scope', 403, 'TICKET_ILLEGAL_SCOPE')
    }
    if (!seen.has(raw)) {
      seen.add(raw)
      unique.push(raw)
    }
  }
  return unique
}

export function createPreviewCapabilityManager({
  secret = null,
  now = () => Date.now(),
  defaultTtlMs = DEFAULT_PREVIEW_TICKET_TTL_MS,
  maxTtlMs = MAX_PREVIEW_TICKET_TTL_MS,
  maxSessions = 256,
} = {}) {
  const hmacSecret = secret ? Buffer.from(secret) : randomBytes(32)
  const sessions = new Map() // previewSessionId -> sessionRecord
  const revokedSessions = new Map() // previewSessionId -> revokedAt

  function pruneExpired(currentMs = now()) {
    for (const [sid, rec] of sessions.entries()) {
      if (rec.expiresAt <= currentMs || rec.revoked) {
        if (rec.revoked) revokedSessions.set(sid, rec.revokedAt || currentMs)
        sessions.delete(sid)
      }
    }
    if (sessions.size > maxSessions) {
      const overflow = sessions.size - maxSessions
      let removed = 0
      for (const sid of sessions.keys()) {
        sessions.delete(sid)
        removed += 1
        if (removed >= overflow) break
      }
    }
    for (const [sid, at] of revokedSessions.entries()) {
      if (currentMs - at > maxTtlMs * 2) revokedSessions.delete(sid)
    }
  }

  function signPayloadSegment(payloadB64) {
    const signingInput = `v1.${payloadB64}`
    return base64UrlEncode(createHmac('sha256', hmacSecret).update(signingInput).digest())
  }

  function issueTicket({
    projectId,
    buildId,
    contentFingerprint,
    outputFingerprint = '',
    previewSessionId,
    scopes = PREVIEW_ALLOWED_SCOPES,
    ttlMs = defaultTtlMs,
    issuedAt: explicitIssuedAt,
    expiresAt: explicitExpiresAt,
  }) {
    if (!projectId || typeof projectId !== 'string') {
      throw new PreviewSecurityError('缺少 projectId', 400, 'INVALID_TICKET_CLAIMS')
    }
    if (!buildId || typeof buildId !== 'string') {
      throw new PreviewSecurityError('缺少 buildId', 400, 'INVALID_TICKET_CLAIMS')
    }
    if (!contentFingerprint || typeof contentFingerprint !== 'string') {
      throw new PreviewSecurityError('缺少 contentFingerprint', 400, 'INVALID_TICKET_CLAIMS')
    }
    if (!previewSessionId || typeof previewSessionId !== 'string') {
      throw new PreviewSecurityError('缺少 previewSessionId', 400, 'INVALID_TICKET_CLAIMS')
    }

    const validScopes = validatePreviewScopes(scopes)
    const currentMs = Math.floor(Number(now()))
    const issuedAt = explicitIssuedAt !== undefined ? Math.floor(Number(explicitIssuedAt)) : currentMs
    const safeTtl = Math.min(maxTtlMs, Math.max(1, Math.floor(Number(ttlMs) || defaultTtlMs)))
    const expiresAt = explicitExpiresAt !== undefined ? Math.floor(Number(explicitExpiresAt)) : issuedAt + safeTtl
    if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt <= issuedAt) {
      throw new PreviewSecurityError('预览票据有效期无效', 400, 'INVALID_TICKET_TTL')
    }
    if (expiresAt - issuedAt > maxTtlMs) {
      throw new PreviewSecurityError('预览票据有效期超过安全上限', 400, 'TICKET_TTL_TOO_LONG')
    }

    const payload = {
      schema: PREVIEW_TICKET_SCHEMA,
      jti: randomBytes(12).toString('hex'),
      projectId: projectId.trim(),
      buildId: buildId.trim(),
      contentFingerprint: contentFingerprint.trim(),
      outputFingerprint: String(outputFingerprint || '').trim(),
      previewSessionId: previewSessionId.trim(),
      scopes: validScopes,
      issuedAt,
      expiresAt,
    }

    const payloadB64 = base64UrlEncode(JSON.stringify(payload))
    const sigB64 = signPayloadSegment(payloadB64)
    return {
      ticket: `v1.${payloadB64}.${sigB64}`,
      payload,
    }
  }

  function createSession({
    projectDir,
    script = null,
    scopes = PREVIEW_ALLOWED_SCOPES,
    ttlMs = defaultTtlMs,
    buildId = '',
    expectedOrigin = 'null',
  }) {
    pruneExpired()
    const realProjectDir = realpathSync(resolve(projectDir))
    const fp = computePreviewFingerprints(realProjectDir, { script, buildId })
    const previewSessionId = `ps_${randomBytes(16).toString('hex')}`
    const nonce = randomBytes(24).toString('hex')
    const { ticket, payload } = issueTicket({
      projectId: fp.projectId,
      buildId: fp.buildId,
      contentFingerprint: fp.contentFingerprint,
      outputFingerprint: fp.outputFingerprint,
      previewSessionId,
      scopes,
      ttlMs,
    })

    const record = {
      previewSessionId,
      nonce,
      projectId: fp.projectId,
      projectDir: realProjectDir,
      buildId: fp.buildId,
      contentFingerprint: fp.contentFingerprint,
      outputFingerprint: fp.outputFingerprint,
      scopes: [...payload.scopes],
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      canvas: fp.canvas,
      expectedOrigin: String(expectedOrigin || 'null'),
      revoked: false,
      revokedAt: 0,
    }
    sessions.set(previewSessionId, record)

    const encodedTicket = encodeURIComponent(ticket)
    return {
      protocolVersion: PREVIEW_PROTOCOL_VERSION,
      ticketSchema: PREVIEW_TICKET_SCHEMA,
      projectId: fp.projectId,
      buildId: fp.buildId,
      contentFingerprint: fp.contentFingerprint,
      outputFingerprint: fp.outputFingerprint,
      previewSessionId,
      nonce,
      scopes: [...payload.scopes],
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      previewTicket: ticket,
      sandbox: PREVIEW_SANDBOX_ATTR,
      expectedOrigin: record.expectedOrigin,
      canvas: fp.canvas,
      urls: {
        html: `/api/video-workbench/project/preview/html?ticket=${encodedTicket}`,
        assetBase: `/api/video-workbench/project/preview/asset?ticket=${encodedTicket}&rel=`,
        timeline: `/api/video-workbench/project/preview/timeline?ticket=${encodedTicket}`,
      },
    }
  }

  function revokeSession(previewSessionId) {
    const sid = String(previewSessionId || '').trim()
    if (!sid) return false
    const currentMs = now()
    revokedSessions.set(sid, currentMs)
    const rec = sessions.get(sid)
    if (rec) {
      rec.revoked = true
      rec.revokedAt = currentMs
      sessions.delete(sid)
      return true
    }
    return false
  }

  function revokeProjectSessions(projectId) {
    const pid = String(projectId || '').trim()
    if (!pid) return 0
    const currentMs = now()
    let count = 0
    for (const [sid, rec] of sessions.entries()) {
      if (rec.projectId === pid) {
        rec.revoked = true
        rec.revokedAt = currentMs
        revokedSessions.set(sid, currentMs)
        sessions.delete(sid)
        count += 1
      }
    }
    return count
  }

  function verifyTicket(token, requirements = {}) {
    if (typeof token !== 'string' || !token.trim()) {
      throw new PreviewSecurityError('缺少有效的 previewTicket 预览票据', 401, 'TICKET_MISSING')
    }
    const trimmed = token.trim()
    const parts = trimmed.split('.')
    if (parts.length !== 3 || parts[0] !== 'v1' || !parts[1] || !parts[2]) {
      throw new PreviewSecurityError('预览票据格式非法', 401, 'TICKET_MALFORMED')
    }
    const [, payloadB64, sigB64] = parts
    const expectedSig = signPayloadSegment(payloadB64)
    const gotBuf = Buffer.from(sigB64, 'utf8')
    const expBuf = Buffer.from(expectedSig, 'utf8')
    if (gotBuf.length !== expBuf.length || !timingSafeEqual(gotBuf, expBuf)) {
      throw new PreviewSecurityError('预览票据签名校验失败', 401, 'TICKET_INVALID_SIGNATURE')
    }

    let payload
    try {
      payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8'))
    } catch {
      throw new PreviewSecurityError('预览票据载荷损坏', 401, 'TICKET_MALFORMED')
    }

    if (!payload || typeof payload !== 'object' || payload.schema !== PREVIEW_TICKET_SCHEMA) {
      throw new PreviewSecurityError('预览票据 schema 版本不受支持', 401, 'TICKET_INVALID_SCHEMA')
    }

    for (const field of ['projectId', 'buildId', 'contentFingerprint', 'previewSessionId']) {
      if (typeof payload[field] !== 'string' || !payload[field].trim()) {
        throw new PreviewSecurityError(`预览票据缺少必要绑定字段: ${field}`, 401, 'TICKET_MALFORMED')
      }
    }

    const currentMs = requirements.now !== undefined ? Number(requirements.now) : now()
    if (!Number.isInteger(payload.issuedAt) || !Number.isInteger(payload.expiresAt) || payload.expiresAt <= payload.issuedAt) {
      throw new PreviewSecurityError('预览票据时间戳非法', 401, 'TICKET_MALFORMED')
    }
    if (payload.expiresAt - payload.issuedAt > maxTtlMs) {
      throw new PreviewSecurityError('预览票据有效期超出安全限制', 401, 'TICKET_TTL_TOO_LONG')
    }
    if (currentMs >= payload.expiresAt) {
      throw new PreviewSecurityError('预览票据已过期，请刷新预览会话', 401, 'TICKET_EXPIRED')
    }
    if (payload.issuedAt > currentMs + 5000) {
      throw new PreviewSecurityError('预览票据签发时间尚未生效', 401, 'TICKET_NOT_YET_VALID')
    }

    if (revokedSessions.has(payload.previewSessionId)) {
      throw new PreviewSecurityError('预览会话已失效或已撤销', 401, 'TICKET_REVOKED')
    }

    // 校验全部 scope 必须在最小 4 scope 白名单内
    const validScopes = validatePreviewScopes(payload.scopes)

    if (requirements.requiredScope) {
      if (!ALLOWED_SCOPE_SET.has(requirements.requiredScope)) {
        throw new PreviewSecurityError('请求了未授权的预览权限范围', 403, 'TICKET_ILLEGAL_SCOPE')
      }
      if (!validScopes.includes(requirements.requiredScope)) {
        throw new PreviewSecurityError(`预览票据缺少必需权限: ${requirements.requiredScope}`, 403, 'TICKET_SCOPE_DENIED')
      }
    }

    if (requirements.expectedProjectId && payload.projectId !== requirements.expectedProjectId) {
      throw new PreviewSecurityError('跨项目访问被拒绝：projectId 与票据不匹配', 403, 'TICKET_PROJECT_MISMATCH')
    }
    if (requirements.expectedBuildId && payload.buildId !== requirements.expectedBuildId) {
      throw new PreviewSecurityError('预览构建版本不匹配，旧构建票据已拒绝', 403, 'TICKET_BUILD_MISMATCH')
    }
    if (requirements.expectedContentFingerprint && payload.contentFingerprint !== requirements.expectedContentFingerprint) {
      throw new PreviewSecurityError('预览内容指纹不匹配，已拒绝访问', 403, 'TICKET_FINGERPRINT_MISMATCH')
    }
    if (requirements.expectedSessionId && payload.previewSessionId !== requirements.expectedSessionId) {
      throw new PreviewSecurityError('预览会话 ID 不匹配，已拒绝访问', 403, 'TICKET_SESSION_MISMATCH')
    }

    const session = sessions.get(payload.previewSessionId) || null
    if (requirements.requireRegisteredSession) {
      if (!session || session.revoked) {
        throw new PreviewSecurityError('预览会话不存在或已失效，请重新签发', 401, 'TICKET_SESSION_UNKNOWN')
      }
      if (
        session.projectId !== payload.projectId ||
        session.buildId !== payload.buildId ||
        session.contentFingerprint !== payload.contentFingerprint
      ) {
        throw new PreviewSecurityError('预览票据与服务端会话绑定不一致', 403, 'TICKET_SESSION_MISMATCH')
      }
      if (requirements.expectedProjectDir) {
        let reqRealDir = ''
        try {
          reqRealDir = realpathSync(resolve(requirements.expectedProjectDir))
        } catch {
          throw new PreviewSecurityError('跨项目访问被拒绝：目标工程目录无效', 403, 'TICKET_PROJECT_MISMATCH')
        }
        if (reqRealDir !== session.projectDir) {
          throw new PreviewSecurityError('跨项目访问被拒绝：工程目录与票据绑定不一致', 403, 'TICKET_PROJECT_MISMATCH')
        }
      }
    }

    return {
      ok: true,
      payload,
      session,
    }
  }

  function getSession(previewSessionId) {
    pruneExpired()
    return sessions.get(String(previewSessionId || '').trim()) || null
  }

  return {
    issueTicket,
    createSession,
    verifyTicket,
    revokeSession,
    revokeProjectSessions,
    getSession,
    pruneExpired,
  }
}

export const defaultPreviewCapabilityManager = createPreviewCapabilityManager()

/* ========================================================================== *
 *  Preview Asset Whitelist Guard (ADU-P0-02)
 * ========================================================================== */

/**
 * 校验并解析允许通过 preview:assets / preview:html 读取的工程内部文件。
 * 严格拦截：路径穿越、符号链接逃逸、敏感配置(.env/密钥/script.json/源码/历史目录)。
 */
export function resolveSafePreviewAssetPath(projectDir, rel, { allowHtmlEntry = false } = {}) {
  const checked = resolvePathInsideRoot(projectDir, rel)
  const posixRel = checked.relPath
  const parts = posixRel.split('/')
  const base = parts[parts.length - 1] || ''

  // 严禁读取隐藏目录/文件或敏感配置/密钥/脚本
  if (parts.some((seg) => seg.startsWith('.'))) {
    throw new PreviewSecurityError('禁止预览访问隐藏文件或隐藏目录', 403, 'ASSET_PATH_FORBIDDEN')
  }
  if (FORBIDDEN_BASENAME_RE.test(base)) {
    throw new PreviewSecurityError('禁止预览读取敏感配置或工程元数据文件', 403, 'ASSET_PATH_FORBIDDEN')
  }

  if (allowHtmlEntry && posixRel === 'index.html') {
    return {
      ...checked,
      contentType: PREVIEW_MIME_MAP['.html'],
    }
  }

  const topDir = parts[0] || ''
  if (parts.length < 2 || !ALLOWED_PREVIEW_ASSET_ROOTS.has(topDir)) {
    throw new PreviewSecurityError('仅允许预览访问白名单静态素材目录', 403, 'ASSET_PATH_FORBIDDEN')
  }

  const ext = extname(base).toLowerCase()
  const isAllowedJson = ext === '.json' && ALLOWED_PREVIEW_JSON_PATHS.has(posixRel)
  if (!ALLOWED_PREVIEW_ASSET_EXTS.has(ext) && !isAllowedJson) {
    throw new PreviewSecurityError(`预览资源后缀不受允许: ${ext || '(无后缀)'}`, 403, 'ASSET_TYPE_FORBIDDEN')
  }

  return {
    ...checked,
    contentType: PREVIEW_MIME_MAP[ext] || 'application/octet-stream',
  }
}

/* ========================================================================== *
 *  Protocol Version 2 Preview Player Bridge Script & HTML Instrumentation
 * ========================================================================== */

function safeInlineJson(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * 生成注入到预览 HTML 内部的 protocolVersion: 2 桥接脚本。
 * - 不将完整 previewTicket 写入全局作用域或控制台日志；
 * - 完成 dsh-preview-init -> dsh-preview-ready -> dsh-seek -> dsh-seek-receipt 全链路；
 * - 严格验证 event.source === window.parent、origin、projectId、buildId、previewSessionId、nonce、seekSeq、frame 边界；
 * - 通过 stopImmediatePropagation 阻止旧版无校验监听器误执行或重复 seek；
 * - 若页面不支持 window.__seekToFrame，显式降级 capabilities 且不伪造 applied 回执。
 */
export function buildPreviewPlayerBridgeScript({
  projectId,
  buildId,
  contentFingerprint,
  outputFingerprint = '',
  previewSessionId,
  canSeek = true,
  fps = 30,
  totalFrames = 1,
} = {}) {
  const cfg = {
    protocolVersion: PREVIEW_PROTOCOL_VERSION,
    projectId: String(projectId || ''),
    buildId: String(buildId || ''),
    contentFingerprint: String(contentFingerprint || ''),
    outputFingerprint: String(outputFingerprint || ''),
    previewSessionId: String(previewSessionId || ''),
    canSeek: Boolean(canSeek),
    fps: Number(fps) > 0 ? Number(fps) : 30,
    totalFrames: Math.max(1, Math.round(Number(totalFrames) || 1)),
  }
  const cfgJson = safeInlineJson(cfg)

  return `<script data-dsh-preview-bridge="v2">
;(function () {
  'use strict';
  var CFG = Object.freeze(${cfgJson});
  var initialized = false;
  var hostOrigin = '';
  var boundNonce = '';
  var lastHandledSeq = 0;
  var maxFrame = Math.max(0, CFG.totalFrames - 1);

  function hasNativeSeek() {
    return typeof window.__seekToFrame === 'function';
  }

  function currentCapabilities() {
    if (!CFG.canSeek || !hasNativeSeek()) return [];
    return ['seek', 'seek-receipt'];
  }

  function postToHost(payload) {
    if (!window.parent || window.parent === window) return;
    var target = hostOrigin && hostOrigin !== 'null' ? hostOrigin : '*';
    try {
      window.parent.postMessage(payload, target);
    } catch (_) {}
  }

  function sendReceipt(seekSeq, requestedFrame, actualFrame, status, errorCode, errorMessage) {
    postToHost({
      type: 'dsh-seek-receipt',
      protocolVersion: CFG.protocolVersion,
      projectId: CFG.projectId,
      buildId: CFG.buildId,
      contentFingerprint: CFG.contentFingerprint,
      previewSessionId: CFG.previewSessionId,
      nonce: boundNonce,
      seekSeq: seekSeq,
      requestedFrame: requestedFrame,
      actualFrame: actualFrame,
      status: status,
      errorCode: errorCode || '',
      errorMessage: errorMessage || '',
    });
  }

  function matchesSessionEnvelope(d) {
    if (!d || typeof d !== 'object') return false;
    if (d.protocolVersion !== CFG.protocolVersion) return false;
    if (d.projectId !== CFG.projectId) return false;
    if (d.buildId !== CFG.buildId) return false;
    if (d.previewSessionId !== CFG.previewSessionId) return false;
    if (d.contentFingerprint && d.contentFingerprint !== CFG.contentFingerprint) return false;
    return true;
  }

  window.addEventListener('message', function (ev) {
    var d = ev && ev.data;
    if (!d || typeof d !== 'object' || typeof d.type !== 'string') return;
    if (d.type !== 'dsh-preview-init' && d.type !== 'dsh-seek') return;

    // 永远拦截 v2 协议消息（以及未授权的外部 dsh-seek），防止旧无校验监听器越权执行
    if (typeof ev.stopImmediatePropagation === 'function') {
      ev.stopImmediatePropagation();
    }

    if (!window.parent || ev.source !== window.parent) return;

    if (d.type === 'dsh-preview-init') {
      if (!matchesSessionEnvelope(d)) return;
      if (typeof d.nonce !== 'string' || d.nonce.length < 8) return;
      if (typeof ev.origin !== 'string' || !ev.origin) return;
      // 一旦完成首次绑定，禁止被不同 nonce 劫持；同一会话重握手仅允许相同 nonce & hostOrigin
      if (initialized && (d.nonce !== boundNonce || ev.origin !== hostOrigin)) return;
      initialized = true;
      hostOrigin = ev.origin;
      boundNonce = d.nonce;
      if (Number.isInteger(d.totalFrames) && d.totalFrames > 0) {
        maxFrame = Math.max(0, d.totalFrames - 1);
      }
      postToHost({
        type: 'dsh-preview-ready',
        protocolVersion: CFG.protocolVersion,
        projectId: CFG.projectId,
        buildId: CFG.buildId,
        contentFingerprint: CFG.contentFingerprint,
        previewSessionId: CFG.previewSessionId,
        nonce: boundNonce,
        capabilities: currentCapabilities(),
        fps: CFG.fps,
        totalFrames: maxFrame + 1,
      });
      return;
    }

    if (d.type === 'dsh-seek') {
      if (!initialized) return;
      if (ev.origin !== hostOrigin) return;
      if (!matchesSessionEnvelope(d)) return;
      if (d.nonce !== boundNonce) return;

      var seq = d.seekSeq;
      var reqFrame = d.frame;
      if (!Number.isInteger(seq) || seq < 1) {
        sendReceipt(0, reqFrame, null, 'error', 'INVALID_SEQ', 'seekSeq 必须为正整数');
        return;
      }
      if (seq < lastHandledSeq) {
        sendReceipt(seq, reqFrame, null, 'error', 'STALE_SEQ', '已丢弃乱序迟到的 seek 请求');
        return;
      }
      if (!CFG.canSeek) {
        sendReceipt(seq, reqFrame, null, 'error', 'SCOPE_DENIED', '当前预览票据缺少 preview:seek 权限');
        return;
      }
      if (!hasNativeSeek()) {
        sendReceipt(seq, reqFrame, null, 'error', 'SEEK_UNSUPPORTED', '当前预演页面不支持帧跳转');
        return;
      }
      if (typeof reqFrame !== 'number' || !Number.isInteger(reqFrame)) {
        sendReceipt(seq, reqFrame, null, 'error', 'INVALID_FRAME', 'frame 必须为整数');
        return;
      }
      if (reqFrame < 0 || reqFrame > maxFrame) {
        sendReceipt(seq, reqFrame, null, 'error', 'FRAME_OUT_OF_RANGE', 'frame 超出合法帧范围');
        return;
      }

      lastHandledSeq = seq;
      Promise.resolve()
        .then(function () { return window.__seekToFrame(reqFrame); })
        .then(function (applied) {
          var actual = Number.isInteger(applied) ? applied : reqFrame;
          if (actual < 0 || actual > maxFrame) {
            sendReceipt(seq, reqFrame, null, 'error', 'FRAME_OUT_OF_RANGE', '播放器返回越界帧号');
            return;
          }
          sendReceipt(seq, reqFrame, actual, 'applied', '', '');
        })
        .catch(function (err) {
          sendReceipt(seq, reqFrame, null, 'error', 'SEEK_FAILED', String((err && err.message) || err || 'seek failed'));
        });
    }
  }, true);
})();
</script>`
}

/**
 * 重写预览 HTML 中的相对资源 URL 到带票据的受保护端点，并注入 protocolVersion 2 桥接脚本。
 * 绝不向 HTML 注入宿主机 projectDir 绝对路径！
 */
export function instrumentPreviewHtml(rawHtml, { assetBaseUrl, bridgeConfig }) {
  const safeBase = String(assetBaseUrl || '')
  let html = String(rawHtml || '')
    .replace(
      /(src|data-media-src|poster|href)=(["'])(assets|output|uploads|audio|fonts|reference)\//g,
      `$1=$2${safeBase}$3/`,
    )
    .replace(/(["'])output\/avatar\//g, `$1${safeBase}output/avatar/`)
    .replace(/fetch\((["'])(assets|output)\//g, `fetch($1${safeBase}$2/`)
    .replace(/url\((['"]?)(fonts|assets|output)\//g, `url($1${safeBase}$2/`)

  const bridgeTag = buildPreviewPlayerBridgeScript(bridgeConfig)
  if (/<head(\s[^>]*)?>/i.test(html)) {
    html = html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}\n${bridgeTag}`)
  } else if (/<html(\s[^>]*)?>/i.test(html)) {
    html = html.replace(/<html(\s[^>]*)?>/i, (m) => `${m}\n<head>${bridgeTag}</head>`)
  } else {
    html = `${bridgeTag}\n${html}`
  }
  return html
}

/**
 * 构建只读最小时间线摘要（供 preview:timeline 端点使用，不含宿主机路径、密钥或私密字段）。
 */
export function buildSafePreviewTimeline(script, fp) {
  const scenes = Array.isArray(script?.scenes) ? script.scenes : []
  const fps = fp.canvas.fps
  let cursorSec = 0
  const safeScenes = scenes.map((sc, idx) => {
    const durationSec = Math.max(0, Number(sc?.durationSec) || 0)
    const startSec = Number.isFinite(Number(sc?.startSec)) ? Number(sc.startSec) : cursorSec
    const startFrame = Number.isInteger(sc?.startFrame) ? sc.startFrame : Math.round(startSec * fps)
    const durationInFrames = Number.isInteger(sc?.durationInFrames)
      ? sc.durationInFrames
      : Math.max(1, Math.round(durationSec * fps))
    cursorSec = startSec + durationSec
    return {
      id: String(sc?.id || `scene-${String(idx + 1).padStart(2, '0')}`),
      index: idx + 1,
      title: String(sc?.title || ''),
      startSec: Math.round(startSec * 1000) / 1000,
      durationSec: Math.round(durationSec * 1000) / 1000,
      startFrame,
      durationInFrames,
    }
  })

  return {
    protocolVersion: PREVIEW_PROTOCOL_VERSION,
    projectId: fp.projectId,
    buildId: fp.buildId,
    contentFingerprint: fp.contentFingerprint,
    outputFingerprint: fp.outputFingerprint,
    canvas: fp.canvas,
    scenes: safeScenes,
  }
}

export function buildPreviewHtmlCsp() {
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline' blob:",
    "style-src 'unsafe-inline' data: http://127.0.0.1:* http://localhost:*",
    "img-src data: blob: http://127.0.0.1:* http://localhost:*",
    "media-src data: blob: http://127.0.0.1:* http://localhost:*",
    "font-src data: blob: http://127.0.0.1:* http://localhost:*",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'self'",
  ].join('; ')
}
