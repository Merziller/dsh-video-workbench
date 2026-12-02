/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【Wave 1B · W2-A 八步制片编排引擎 (packages/dsh-tool-media/story-production-pipeline.js)】
 * 串联 story-asset-bank.js、story-prompt-templates.js、timeline-preflight.js、cloud-media.js、cloud-ledger.js，
 * 完整实现 Step 0 ~ Step 8 状态机：
 *   - Step 0 `init_lock`              五道立项与画风锁 + 婚礼三阶段锁 vs 漫剧全自动批跑双模式
 *   - Step 1 `gen_script`             剧本策划与情绪曲线自评 JSON
 *   - Step 2 `gen_music`              音乐先行、新人定制歌词、参考视频 FFmpeg 抽轨与节拍表
 *   - Step 3 `extract_assets`         三类统一资产 @CHR/@SCN/@PRP/@AUD + 三世变体入库
 *   - Step 4 `gen_asset_images`       多图参考生定妆图 + 客户微信确认九宫格 PNG + 婚礼锁 ① 硬停
 *   -        `confirm_lock`           客户确认锁解锁接口（asset_look_lock / keyframe_lock / final_delivery_lock）
 *   - Step 5 `gen_staging_storyboard` Staging 180° 轴线防穿帮站位 + 分镜时长对齐音乐节拍
 *   - Step 6 `gen_keyframes`          首尾帧出图 + 分镜关键帧九宫格确认墙 PNG + 婚礼锁 ② 硬停
 *   - Step 7 `run_preflight_qc`       6 项稿件级本地机检 + ADU-P1-03 时间线预检 + 视觉条件动态提示词推理
 *   - Step 8 `gen_videos_to_timeline` 强制过 6 项机检与双键 PAID_FALLBACK_BLOCKED 硬熔断 → 生视频 → 入素材池与初始时间轴 → 单单成本核算
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { deflateSync } from 'node:zlib'
import {
  getWorkbenchTmpDir,
  readScriptJson,
  REPO_ROOT,
  resolveBinaries,
  resolveVideoDimensions,
  runCommandRedirected,
  withWorkbenchTmpEnv,
  writeScriptJson,
} from '../shared/index.js'
import { readAssets, writeAssets } from './asset-manager.js'
import { analyzeAudioBeatStructure } from './beat-analyzer.js'
import {
  createLedgerJob,
  LEDGER_STATUS,
  summarizeProjectCost,
  updateLedgerJob,
} from './cloud-ledger.js'
import {
  buildWeddingCustomLyrics,
  extractReferenceAudioFromVideo,
  generateCloudMediaAsset,
  getVideoProviderCapability,
  guardPaidFallback,
  MAGPIE_LOCAL_BASE_URL,
  PaidFallbackBlockedError,
  probeLocalMagpie,
  resolveAllowPaidFallback,
  UnsupportedV2vEngineError,
} from './cloud-media.js'
import { readCloudMediaConfigWithDualTrack } from './cloud-config-file.js'
import { callLlmChat as callWorkbenchLlmChat, resolveLlmConfig } from './llm-client.js'
import { readJsonSafe, toPosixRel, withFileLockSync, writeJsonAtomic } from './safe-json-store.js'
import {
  importExtractedAssets,
  markOrderDeliveredForPrivacyCleanup,
  readStoryAssetBank,
  resolveStoryPromptAssets,
  upsertStoryAsset,
} from './story-asset-bank.js'
import {
  runLlmWithContractRepair,
  StepContractValidationError,
  validateStepOutput,
} from './story-contract-validator.js'
import {
  buildProjectLock,
  COMIC_ADAPT_MODES,
  getDirectorSystemPrompt,
  loadTemplatesFromFile,
  normalizeComicAdaptMode,
  OFFICIAL_V1_TEMPLATES,
  runScriptPreflightQc,
  STORY_PRESETS,
  STYLE_ANCHORS,
  VIDEO_ENGINE_CAPABILITIES,
} from './story-prompt-templates.js'
import { runTimelinePreflight } from './timeline-preflight.js'

export const STORY_PIPELINE_STATE_FILENAME = 'story-pipeline-state.json'

export const STORY_PIPELINE_ACTIONS = Object.freeze([
  'init_lock',
  'gen_script',
  'gen_music',
  'extract_assets',
  'gen_asset_images',
  'confirm_lock',
  'gen_staging_storyboard',
  'gen_keyframes',
  'run_preflight_qc',
  'gen_videos_to_timeline',
])

export const STORY_LOCK_STAGES = Object.freeze({
  ASSET_LOOK_LOCK: 'asset_look_lock',
  KEYFRAME_LOCK: 'keyframe_lock',
  FINAL_DELIVERY_LOCK: 'final_delivery_lock',
})

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
// Minimal valid ftyp+moov stub used ONLY for offline dry/mock video materialization when FFmpeg synthetic render is skipped
const OFFLINE_MP4_STUB = Buffer.from(
  '00000018667479706d703432000000006d70343269736f6d0000000866726565',
  'hex',
)

// ---------------------------------------------------------------------------
// Pure Node.js Zero-Dependency PNG Encoder & 3x3 Proof-Sheet Generator
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const payload = Buffer.isBuffer(data) ? data : Buffer.from(data || [])
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(payload.length, 0)
  const crcInput = Buffer.concat([typeBuf, payload])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, typeBuf, payload, crcBuf])
}

/**
 * Encode raw RGB24 pixel buffer (`width * height * 3`) into a strictly standards-compliant PNG Buffer.
 */
export function encodeRgbToPngBuffer(width, height, rgbBuffer) {
  const w = Math.max(1, Math.floor(Number(width) || 1))
  const h = Math.max(1, Math.floor(Number(height) || 1))
  const expected = w * h * 3
  if (!rgbBuffer || rgbBuffer.length < expected) {
    throw new Error(`RGB 像素缓冲长度不足: expected=${expected}, actual=${rgbBuffer?.length || 0}`)
  }

  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: Truecolor RGB
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = w * 3
  const scanlines = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    const rowDst = y * (stride + 1)
    scanlines[rowDst] = 0 // filter type 0 (None)
    const rowSrc = y * stride
    rgbBuffer.copy(scanlines, rowDst + 1, rowSrc, rowSrc + stride)
  }

  const compressed = deflateSync(scanlines, { level: 6 })
  return Buffer.concat([
    PNG_MAGIC,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ])
}

/** Check whether a file on disk is a real PNG (Magic Bytes 89 50 4E 47 0D 0A 1A 0A + IHDR). */
export function isValidPngFile(filePath) {
  try {
    if (!filePath || !existsSync(filePath)) return false
    const buf = readFileSync(filePath)
    if (buf.length < 33) return false
    if (!buf.subarray(0, 8).equals(PNG_MAGIC)) return false
    if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') return false
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    return width > 0 && height > 0
  } catch {
    return false
  }
}

/** Parse PNG dimensions from header (returns { width, height } or null). */
export function readPngDimensions(filePath) {
  try {
    if (!isValidPngFile(filePath)) return null
    const buf = readFileSync(filePath)
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  } catch {
    return null
  }
}

// Compact 5x7 pixel font for crisp tile numbers & stage badges in pure-JS PNG rendering
const PIXEL_FONT_5X7 = Object.freeze({
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10001', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '01010', '01010', '00100'],
  W: ['10001', '10001', '10001', '10001', '10101', '11011', '10001'],
  X: ['10001', '01010', '00100', '00100', '01010', '10001', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '#': ['01010', '11111', '01010', '01010', '11111', '01010', '00000'],
  '@': ['01110', '10001', '10111', '10101', '10111', '10000', '01110'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
})

function createRgbCanvas(width, height, bgRgb = [10, 14, 24]) {
  const buf = Buffer.alloc(width * height * 3)
  for (let i = 0; i < width * height; i++) {
    const off = i * 3
    buf[off] = bgRgb[0]
    buf[off + 1] = bgRgb[1]
    buf[off + 2] = bgRgb[2]
  }
  return { width, height, buf }
}

function fillRect(canvas, x0, y0, w, h, rgb) {
  const sx = Math.max(0, Math.floor(x0))
  const sy = Math.max(0, Math.floor(y0))
  const ex = Math.min(canvas.width, Math.floor(x0 + w))
  const ey = Math.min(canvas.height, Math.floor(y0 + h))
  for (let y = sy; y < ey; y++) {
    for (let x = sx; x < ex; x++) {
      const off = (y * canvas.width + x) * 3
      canvas.buf[off] = rgb[0]
      canvas.buf[off + 1] = rgb[1]
      canvas.buf[off + 2] = rgb[2]
    }
  }
}

function drawGradientRect(canvas, x0, y0, w, h, topRgb, bottomRgb) {
  const sx = Math.max(0, Math.floor(x0))
  const sy = Math.max(0, Math.floor(y0))
  const ex = Math.min(canvas.width, Math.floor(x0 + w))
  const ey = Math.min(canvas.height, Math.floor(y0 + h))
  const span = Math.max(1, ey - sy - 1)
  for (let y = sy; y < ey; y++) {
    const t = (y - sy) / span
    const r = Math.round(topRgb[0] + (bottomRgb[0] - topRgb[0]) * t)
    const g = Math.round(topRgb[1] + (bottomRgb[1] - topRgb[1]) * t)
    const b = Math.round(topRgb[2] + (bottomRgb[2] - topRgb[2]) * t)
    for (let x = sx; x < ex; x++) {
      const off = (y * canvas.width + x) * 3
      canvas.buf[off] = r
      canvas.buf[off + 1] = g
      canvas.buf[off + 2] = b
    }
  }
}

function strokeRect(canvas, x0, y0, w, h, rgb, thickness = 2) {
  fillRect(canvas, x0, y0, w, thickness, rgb)
  fillRect(canvas, x0, y0 + h - thickness, w, thickness, rgb)
  fillRect(canvas, x0, y0, thickness, h, rgb)
  fillRect(canvas, x0 + w - thickness, y0, thickness, h, rgb)
}

function drawPixelText(canvas, text, x0, y0, rgb, scale = 2) {
  const upper = String(text || '')
    .toUpperCase()
    .replace(/[^0-9A-Z_\-#@ ]/g, ' ')
    .slice(0, 32)
  let cx = Math.floor(x0)
  for (const ch of upper) {
    const glyph = PIXEL_FONT_5X7[ch] || PIXEL_FONT_5X7[' ']
    for (let row = 0; row < glyph.length; row++) {
      const line = glyph[row]
      for (let col = 0; col < line.length; col++) {
        if (line[col] === '1') {
          fillRect(canvas, cx + col * scale, y0 + row * scale, scale, scale, rgb)
        }
      }
    }
    cx += 6 * scale
  }
}

function hashToPalette(seed) {
  const digest = createHash('sha256').update(String(seed || 'heyang')).digest()
  const c1 = [40 + (digest[0] % 120), 48 + (digest[1] % 115), 72 + (digest[2] % 130)]
  const c2 = [24 + (digest[3] % 95), 30 + (digest[4] % 90), 50 + (digest[5] % 110)]
  const accent = [140 + (digest[6] % 110), 150 + (digest[7] % 100), 120 + (digest[8] % 120)]
  return { c1, c2, accent }
}

/**
 * Render a single valid PNG card (used for offline asset look sheets, keyframes, and quick covers).
 */
export function renderPurePngCard(outputPath, {
  width = 480,
  height = 360,
  badge = 'HEYANG',
  seed = 'card',
  bgTop = null,
  bgBottom = null,
  accent = null,
} = {}) {
  const w = Math.max(32, Math.floor(Number(width) || 480))
  const h = Math.max(32, Math.floor(Number(height) || 360))
  const pal = hashToPalette(seed)
  const top = bgTop || pal.c1
  const bottom = bgBottom || pal.c2
  const acc = accent || pal.accent

  const canvas = createRgbCanvas(w, h, bottom)
  drawGradientRect(canvas, 0, 0, w, h, top, bottom)
  // Frame & subtle composition bands
  const pad = Math.max(4, Math.floor(Math.min(w, h) * 0.04))
  strokeRect(canvas, pad, pad, w - pad * 2, h - pad * 2, acc, Math.max(2, Math.floor(pad / 4)))
  fillRect(canvas, pad + 6, Math.floor(h * 0.72), w - (pad + 6) * 2, Math.max(24, Math.floor(h * 0.18)), [14, 18, 28])
  const scale = w >= 640 ? 3 : 2
  drawPixelText(canvas, badge, pad + 14, Math.floor(h * 0.76), acc, scale)

  const pngBuf = encodeRgbToPngBuffer(w, h, canvas.buf)
  const absOut = resolve(outputPath)
  mkdirSync(dirname(absOut), { recursive: true })
  writeFileSync(absOut, pngBuf)
  return { path: absOut, width: w, height: h, sizeBytes: pngBuf.length }
}

/**
 * Render a 3x3 customer-confirmation proof-sheet PNG (pure Node.js, zero network / zero heavy deps).
 * Optional FFmpeg `tile=3x3` path runs strictly under `withWorkbenchTmpEnv` when `preferFfmpeg === true`
 * and all source images exist; automatically falls back to pure-JS PNG rendering so offline tests
 * ALWAYS receive a valid PNG (`89 50 4E 47`).
 */
export async function generateProofSheetPng({
  outputPath,
  stageLabel = 'PROOF-WALL',
  tiles = [],
  cols = 3,
  rows = 3,
  tileWidth = 240,
  tileHeight = 160,
  preferFfmpeg = false,
  projectDir = '',
} = {}) {
  const absOut = resolve(outputPath)
  mkdirSync(dirname(absOut), { recursive: true })
  const safeTiles = Array.isArray(tiles) ? tiles.slice(0, cols * rows) : []

  // Optional FFmpeg 3x3 montage (strictly isolated tmp env via withWorkbenchTmpEnv)
  if (preferFfmpeg && safeTiles.length >= 2) {
    const validPaths = safeTiles
      .map((t) => {
        const p = String(t?.imagePath || '').trim()
        if (!p) return ''
        const abs = isAbsolute(p) ? p : projectDir ? resolve(projectDir, p) : resolve(p)
        return existsSync(abs) ? abs : ''
      })
      .filter(Boolean)

    if (validPaths.length >= 2) {
      try {
        const { ffmpeg } = resolveBinaries()
        const inputs = []
        const filters = []
        const n = Math.min(cols * rows, validPaths.length)
        for (let i = 0; i < n; i++) {
          inputs.push('-i', validPaths[i])
          filters.push(
            `[${i}:v]scale=${tileWidth}:${tileHeight}:force_original_aspect_ratio=decrease,pad=${tileWidth}:${tileHeight}:(ow-iw)/2:(oh-ih)/2:color=#0E1320[v${i}]`,
          )
        }
        const stackInputs = Array.from({ length: n }, (_, i) => `[v${i}]`).join('')
        const filterComplex = `${filters.join(';')};${stackInputs}concat=n=${n}:v=1:a=0,tile=${cols}x${rows}:padding=8:margin=12:color=#070B14[out]`
        const res = await runCommandRedirected(
          ffmpeg,
          ['-y', '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', filterComplex, '-map', '[out]', '-frames:v', '1', absOut],
          { env: withWorkbenchTmpEnv(process.env), timeoutMs: 20_000 },
        )
        if (res?.code === 0 && isValidPngFile(absOut)) {
          const dims = readPngDimensions(absOut) || { width: cols * tileWidth, height: rows * tileHeight }
          writeProofManifest(absOut, stageLabel, safeTiles, dims, 'ffmpeg')
          return { path: absOut, width: dims.width, height: dims.height, engine: 'ffmpeg', tileCount: safeTiles.length }
        }
      } catch {}
    }
  }

  // Pure Node.js deterministic 3x3 proof-sheet PNG generator (100% offline & zero external deps)
  const margin = 16
  const gap = 12
  const headerH = 44
  const width = margin * 2 + cols * tileWidth + (cols - 1) * gap
  const height = headerH + margin + rows * tileHeight + (rows - 1) * gap + margin
  const canvas = createRgbCanvas(width, height, [8, 12, 22])

  // Header bar
  fillRect(canvas, 0, 0, width, headerH, [16, 24, 42])
  fillRect(canvas, 0, headerH - 2, width, 2, [59, 231, 255])
  drawPixelText(canvas, `HEYANG ${stageLabel}`, margin, 14, [59, 231, 255], 2)

  for (let idx = 0; idx < cols * rows; idx++) {
    const r = Math.floor(idx / cols)
    const c = idx % cols
    const x = margin + c * (tileWidth + gap)
    const y = headerH + margin + r * (tileHeight + gap)
    const tile = safeTiles[idx]

    if (tile) {
      const pal = hashToPalette(`${tile.id || idx}:${tile.code || tile.label || ''}:${tile.eraTag || ''}`)
      drawGradientRect(canvas, x, y, tileWidth, tileHeight, pal.c1, pal.c2)
      strokeRect(canvas, x, y, tileWidth, tileHeight, pal.accent, 2)
      // Top-left number badge
      fillRect(canvas, x + 6, y + 6, 44, 24, [10, 14, 24])
      drawPixelText(canvas, `#0${idx + 1}`, x + 10, y + 11, [255, 212, 92], 2)
      // Bottom label band
      fillRect(canvas, x + 2, y + tileHeight - 32, tileWidth - 4, 30, [10, 14, 24])
      const shortCode = String(tile.badge || tile.code || tile.id || `ITEM-${idx + 1}`).slice(0, 15)
      drawPixelText(canvas, shortCode, x + 8, y + tileHeight - 24, [232, 244, 255], 2)
    } else {
      fillRect(canvas, x, y, tileWidth, tileHeight, [14, 19, 32])
      strokeRect(canvas, x, y, tileWidth, tileHeight, [38, 48, 72], 1)
      drawPixelText(canvas, `0${idx + 1}`, x + 12, y + 12, [70, 88, 120], 2)
    }
  }

  const pngBuf = encodeRgbToPngBuffer(width, height, canvas.buf)
  writeFileSync(absOut, pngBuf)
  writeProofManifest(absOut, stageLabel, safeTiles, { width, height }, 'pure-js-png')
  return { path: absOut, width, height, sizeBytes: pngBuf.length, engine: 'pure-js-png', tileCount: safeTiles.length }
}

function writeProofManifest(pngAbsPath, stageLabel, tiles, dims, engine) {
  try {
    const manifestPath = pngAbsPath.replace(/\.png$/i, '.manifest.json')
    writeJsonAtomic(manifestPath, {
      version: 1,
      stageLabel,
      proofSheetPath: pngAbsPath,
      width: dims.width,
      height: dims.height,
      engine,
      generatedAt: new Date().toISOString(),
      tiles: (tiles || []).map((t, idx) => ({
        index: idx + 1,
        number: `#0${idx + 1}`,
        id: t.id || '',
        code: t.code || '',
        label: t.label || '',
        eraTag: t.eraTag || '',
        imagePath: t.imagePath || '',
      })),
    })
  } catch {}
}

// ---------------------------------------------------------------------------
// Pipeline State Persistence (Scoped inside projectDir — NEVER pollutes host TMP)
// ---------------------------------------------------------------------------

function safeProjectSlug(raw = '') {
  const s = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return s || `story-${Date.now().toString(36)}`
}

export function resolveStoryProjectDir({ projectId = '', projectDir = '', workspaceDir = '' } = {}) {
  if (projectDir && String(projectDir).trim()) {
    return resolve(String(projectDir).trim())
  }
  const baseWs = String(workspaceDir || process.env.DSH_VIDEO_WORKSPACE || '').trim()
  const root = baseWs ? resolve(baseWs) : join(REPO_ROOT, 'projects')
  return join(root, safeProjectSlug(projectId))
}

export function getStoryPipelineStatePath(projectDir) {
  return join(resolve(projectDir), STORY_PIPELINE_STATE_FILENAME)
}

function createEmptyPipelineState(projectId, projectDir) {
  const now = new Date().toISOString()
  return {
    version: 1,
    projectId: String(projectId || basename(resolve(projectDir))),
    projectDir: resolve(projectDir),
    stage: 'uninitialized',
    fps: 30,
    projectLock: null,
    coupleInfo: null,
    locks: {
      assetLookLocked: false,
      assetLookLockedAt: '',
      assetLookConfirmedBy: '',
      keyframeLocked: false,
      keyframeLockedAt: '',
      keyframeConfirmedBy: '',
      finalDeliveryLocked: false,
      finalDeliveryLockedAt: '',
    },
    waitingCustomerLock: false,
    lockStage: '',
    templatesVersion: OFFICIAL_V1_TEMPLATES.version,
    customTemplatesPath: '',
    scriptPlan: null,
    musicPlan: null,
    assets: [],
    assetPrompts: [],
    assetProofSheetPath: '',
    stagingPlans: [],
    shots: [],
    keyframePrompts: [],
    keyframeProofSheetPath: '',
    motionPrompts: [],
    qcReport: null,
    clips: [],
    assemblyNotes: null,
    timelineSummary: null,
    costSummary: null,
    executionMode: '',
    lastStepExecution: null,
    executionTrace: [],
    history: [],
    createdAt: now,
    updatedAt: now,
  }
}

export function readStoryPipelineState(projectDir, projectId = '') {
  const absDir = resolve(projectDir)
  const filePath = getStoryPipelineStatePath(absDir)
  const raw = readJsonSafe(filePath, null)
  const base = createEmptyPipelineState(projectId || basename(absDir), absDir)
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    ...raw,
    projectDir: absDir,
    projectId: String(raw.projectId || projectId || basename(absDir)),
    locks: { ...base.locks, ...(raw.locks || {}) },
    executionTrace: Array.isArray(raw.executionTrace) ? raw.executionTrace : [],
    history: Array.isArray(raw.history) ? raw.history : [],
  }
}

function saveStoryPipelineState(projectDir, state) {
  const absDir = resolve(projectDir)
  mkdirSync(absDir, { recursive: true })
  const filePath = getStoryPipelineStatePath(absDir)
  return withFileLockSync(`${filePath}.lock`, () => {
    state.updatedAt = new Date().toISOString()
    writeJsonAtomic(filePath, state)
    return state
  })
}

function appendHistory(state, action, detail = '') {
  state.history = [
    ...(Array.isArray(state.history) ? state.history : []).slice(-49),
    {
      action,
      stage: state.stage,
      at: new Date().toISOString(),
      ...(detail ? { detail: String(detail).slice(0, 200) } : {}),
    },
  ]
}

// ---------------------------------------------------------------------------
// Default Real LLM Engine (`createDefaultLlmChatFn` — Magpie-First + Paid Guard + Thinking 400 Fallback)
// ---------------------------------------------------------------------------

function normalizeChatEndpoint(baseUrl = '') {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (/\/chat\/completions$/i.test(clean)) return clean
  return `${clean}/chat/completions`
}

function normalizeModelsEndpoint(baseUrl = '') {
  const clean = String(baseUrl || '').trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (/\/chat\/completions$/i.test(clean)) return clean.replace(/\/chat\/completions$/i, '/models')
  if (/\/models$/i.test(clean)) return clean
  return `${clean}/models`
}

function resolvePaidLlmGateway(cloudConfig = null, llmConfigOverride = null) {
  const explicit = llmConfigOverride && typeof llmConfigOverride === 'object' ? llmConfigOverride : null
  if (explicit?.baseUrl && explicit?.apiKey) {
    return {
      source: 'explicit-paid-config',
      baseUrl: String(explicit.baseUrl).trim(),
      apiKey: String(explicit.apiKey).trim(),
      model: String(explicit.model || '').trim(),
    }
  }
  const cfg = cloudConfig || readCloudMediaConfigWithDualTrack()
  const heyang = cfg?.compute?.tracks?.heyang
  if (heyang?.baseUrl && heyang?.apiKey) {
    return {
      source: 'heyang-compute',
      baseUrl: String(heyang.baseUrl).trim(),
      apiKey: String(heyang.apiKey).trim(),
      model: String(heyang.llmModel || heyang.model || 'deepseek-chat').trim(),
    }
  }
  const third = cfg?.compute?.tracks?.thirdParty
  if (third?.baseUrl && third?.apiKey) {
    return {
      source: 'third-party-byok',
      baseUrl: String(third.baseUrl).trim(),
      apiKey: String(third.apiKey).trim(),
      model: String(third.llmModel || third.model || 'gpt-4o-mini').trim(),
    }
  }
  try {
    const wbLlm = resolveLlmConfig()
    if (wbLlm && wbLlm.mode !== 'host-agent' && wbLlm.baseUrl && wbLlm.apiKey) {
      return {
        source: `workbench-llm:${wbLlm.mode || 'custom'}`,
        baseUrl: String(wbLlm.baseUrl).trim(),
        apiKey: String(wbLlm.apiKey).trim(),
        model: String(wbLlm.model || '').trim(),
      }
    }
  } catch {}
  return null
}

function parseOpenAiChatResponseBody(rawText) {
  const trimmed = String(rawText || '').trim()
  if (!trimmed) return { text: '', model: '', finishReason: '', usage: null }
  try {
    const data = JSON.parse(trimmed)
    const choice = data?.choices?.[0]
    const content = choice?.message?.content
    const text =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((c) => c?.text || '').join('\n')
          : typeof data?.output_text === 'string'
            ? data.output_text
            : ''
    return {
      text,
      model: String(data?.model || ''),
      finishReason: String(choice?.finish_reason || data?.stop_reason || ''),
      usage: data?.usage || null,
    }
  } catch {}

  // SSE stream fallback (`data: {...}`)
  const deltas = []
  let model = ''
  let finishReason = ''
  let usage = null
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line.startsWith('data:')) continue
    const payload = line.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const ev = JSON.parse(payload)
      if (ev?.model) model = String(ev.model)
      if (ev?.usage) usage = ev.usage
      const c = ev?.choices?.[0]
      if (typeof c?.delta?.content === 'string') deltas.push(c.delta.content)
      else if (typeof c?.message?.content === 'string') deltas.push(c.message.content)
      if (c?.finish_reason) finishReason = String(c.finish_reason)
    } catch {}
  }
  return { text: deltas.join(''), model, finishReason, usage }
}

const NON_TEXT_MODEL_RE =
  /(?:image|flux|dall|sdxl|sd3|jimeng|seedream|kolors|wanx|cogview|ideogram|recraft|imagen|banana|paint|sora|video|kling|seedance|hailuo|tts|whisper|audio|embed|rerank)/i
const FAST_TEXT_MODEL_RE = /(?:flash|mini|lite|chat|sonnet|haiku|turbo)/i

export function pickPreferredMagpieTextModel(models = [], preferred = '') {
  const clean = (Array.isArray(models) ? models : []).map((m) => String(m || '').trim()).filter(Boolean)
  const pref = String(preferred || '').trim()
  if (!clean.length) return pref
  if (pref && clean.includes(pref)) return pref
  const textOnly = clean.filter((m) => !NON_TEXT_MODEL_RE.test(m))
  const pool = textOnly.length > 0 ? textOnly : clean
  const gptFreePool = pool.filter((m) => /^gptfree-pool\//i.test(m))
  if (gptFreePool.length > 0) {
    return (
      gptFreePool.find((m) => /(?:gpt-6-mini|gpt-5-6-mini|gpt-6-luna|gpt-6|auto)/i.test(m)) ||
      gptFreePool[0]
    )
  }
  const fast = pool.find((m) => FAST_TEXT_MODEL_RE.test(m) && !/\b(?:pro|opus)\b/i.test(m))
  return fast || pool[0]
}

function extractUpstreamErrorMessage(rawText) {
  const s = String(rawText || '').trim()
  if (!s) return ''
  try {
    const parsed = JSON.parse(s)
    const errObj = parsed?.error
    const msg =
      (errObj && typeof errObj === 'object' ? errObj.message || errObj.code : errObj) ||
      parsed?.message ||
      parsed?.detail ||
      ''
    if (msg) return String(msg).replace(/\s+/g, ' ').trim().slice(0, 260)
  } catch {}
  return s.replace(/\s+/g, ' ').slice(0, 260)
}

async function fetchFirstModelId(baseUrl, apiKey, fetchFn, signal, timeoutMs = 2000) {
  const modelsUrl = normalizeModelsEndpoint(baseUrl)
  if (!modelsUrl || typeof fetchFn !== 'function') return ''
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), Math.max(200, Math.min(10_000, timeoutMs)))
  const onAbort = () => ctrl.abort()
  if (signal) {
    if (signal.aborted) ctrl.abort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  try {
    const headers = { Accept: 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`
    const resp = await fetchFn(modelsUrl, { method: 'GET', headers, signal: ctrl.signal })
    if (!resp?.ok) return ''
    const data = JSON.parse(await resp.text())
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : []
    const ids = list
      .map((m) => (typeof m === 'string' ? m.trim() : String(m?.id || m?.name || '').trim()))
      .filter(Boolean)
    return pickPreferredMagpieTextModel(ids)
  } catch {
    return ''
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}

/**
 * 构建工作台默认真实文本大模型调用器：
 *   1. 按工作台配置优先探测并调用本机 Magpie (`http://127.0.0.1:3425/v1/chat/completions`)，自动选取探测到的可用模型；
 *   2. 本机 Magpie 不可用时，严格校验双键 `allow_paid_fallback / allowPaidFallback === true`，
 *      否则直接抛 `PaidFallbackBlockedError` (`code: 'PAID_FALLBACK_BLOCKED'`) 绝不静默扣费；
 *   3. 兼容 `thinking` 参数 HTTP 400 自动降级重发，并内置 `max_tokens` 防截断与 `finish_reason=length` 续写保护。
 */
export function createDefaultLlmChatFn({
  magpieBaseUrl = '',
  cloudConfig = null,
  llmConfig = null,
  model = '',
  allowPaidFallback = false,
  allow_paid_fallback = false,
  magpieAvailable,
  probeMagpieFn = null,
  fetchImpl = null,
  signal = null,
  timeoutMs = 120_000,
  maxTokens = 8192,
  enableThinking = false,
} = {}) {
  const fetchFn = fetchImpl || globalThis.fetch
  const resolvedCloudCfg = cloudConfig || readCloudMediaConfigWithDualTrack()
  const resolvedMagpieBase = String(
    magpieBaseUrl || resolvedCloudCfg?.compute?.tracks?.magpie?.baseUrl || MAGPIE_LOCAL_BASE_URL,
  )
    .trim()
    .replace(/\/+$/, '')

  return async function defaultStoryLlmChat(callArgs = {}) {
    if (typeof fetchFn !== 'function') {
      throw new Error('当前运行时缺少 fetch，无法发起大模型 HTTP 请求')
    }
    const effectiveSignal = callArgs.signal || signal || null
    const paidAllowed = resolveAllowPaidFallback({
      allowPaidFallback: callArgs.allowPaidFallback ?? allowPaidFallback,
      allow_paid_fallback: callArgs.allow_paid_fallback ?? allow_paid_fallback,
    })

    // 1. 优先探测本机 Magpie 免费号池
    let magpieProbe
    if (typeof magpieAvailable === 'boolean') {
      magpieProbe = {
        available: magpieAvailable,
        baseUrl: resolvedMagpieBase,
        models: [],
        error: magpieAvailable ? '' : 'explicitly-unavailable',
      }
    } else if (typeof probeMagpieFn === 'function') {
      const p = await probeMagpieFn({ baseUrl: resolvedMagpieBase, signal: effectiveSignal })
      magpieProbe =
        typeof p === 'boolean'
          ? { available: p, baseUrl: resolvedMagpieBase, models: [] }
          : {
              available: Boolean(p?.available ?? p?.ok),
              baseUrl: String(p?.baseUrl || resolvedMagpieBase),
              models: Array.isArray(p?.models) ? p.models : [],
              error: String(p?.error || p?.reason || ''),
            }
    } else {
      magpieProbe = await probeLocalMagpie({
        baseUrl: resolvedMagpieBase,
        timeoutMs: 1500,
        fetchImpl: fetchFn,
        signal: effectiveSignal,
      })
    }

    let targetBaseUrl = ''
    let apiKey = ''
    let targetModel = String(callArgs.model || model || '').trim()
    let computeTrack = 'local-magpie'
    let paidFallbackUsed = false
    let paidGw = null

    if (magpieProbe.available) {
      targetBaseUrl = magpieProbe.baseUrl || resolvedMagpieBase
      apiKey = String(resolvedCloudCfg?.compute?.tracks?.magpie?.apiKey || '').trim()
      if (!targetModel) {
        targetModel =
          pickPreferredMagpieTextModel(magpieProbe.models) ||
          (await fetchFirstModelId(targetBaseUrl, apiKey, fetchFn, effectiveSignal)) ||
          'magpie-default'
      }
      computeTrack = 'local-magpie'
      paidFallbackUsed = false
    } else {
      // 严守双键 allow_paid_fallback / allowPaidFallback 默认 false 硬熔断！
      if (!paidAllowed) {
        throw new PaidFallbackBlockedError('', {
          magpieBaseUrl: resolvedMagpieBase,
          magpieReason: magpieProbe.error || `status=${magpieProbe.status || 0}`,
          targetProvider: `story-llm:${callArgs.step || 'chat'}`,
        })
      }
      paidGw = resolvePaidLlmGateway(resolvedCloudCfg, llmConfig)
      if (!paidGw || !paidGw.baseUrl || !paidGw.apiKey) {
        const err = new Error('已允许切付费回退，但工作台尚未配置可用的付费文本模型网关与 API Key（请在设置中填写禾杨算力或 BYOK 密钥）')
        err.code = 'PAID_GATEWAY_UNCONFIGURED'
        err.status = 400
        throw err
      }
      targetBaseUrl = paidGw.baseUrl
      apiKey = paidGw.apiKey
      if (!targetModel) {
        targetModel =
          paidGw.model ||
          (await fetchFirstModelId(targetBaseUrl, apiKey, fetchFn, effectiveSignal)) ||
          'deepseek-chat'
      }
      computeTrack = paidGw.source || 'paid-fallback'
      paidFallbackUsed = true
    }

    const endpoint = normalizeChatEndpoint(targetBaseUrl)
    const systemText = String(callArgs.systemPrompt || callArgs.system || '').trim()
    const baseMessages = []
    if (systemText) baseMessages.push({ role: 'system', content: systemText })
    if (Array.isArray(callArgs.messages) && callArgs.messages.length > 0) {
      for (const m of callArgs.messages) {
        if (m && typeof m.content === 'string') {
          baseMessages.push({ role: m.role || 'user', content: m.content })
        }
      }
    } else if (callArgs.userPrompt) {
      baseMessages.push({ role: 'user', content: String(callArgs.userPrompt) })
    }

    const effectiveMaxTokens = Math.max(1024, Math.min(32768, Number(callArgs.maxTokens || maxTokens || 8192)))
    const useThinking = Boolean(callArgs.enableThinking ?? enableThinking ?? callArgs.thinking)

    // 若付费网关来自工作台已配置的非 OpenAI-Chat 协议（如 Responses / Anthropic / Gemini），直接走工作台四协议原生客户端
    if (paidFallbackUsed && paidGw?.source?.startsWith('workbench-llm:')) {
      try {
        const wbRes = await callWorkbenchLlmChat({
          system: systemText,
          messages: baseMessages.filter((m) => m.role !== 'system'),
          temperature: callArgs.temperature !== undefined ? Number(callArgs.temperature) : 0.35,
          maxTokens: effectiveMaxTokens,
          fetchImpl: fetchFn,
          signal: effectiveSignal,
          purpose: `story-pipeline:${callArgs.step || 'step'}`,
        })
        return {
          ok: true,
          text: wbRes.text,
          model: wbRes.model || targetModel,
          endpoint: wbRes.endpoint || endpoint,
          computeTrack,
          paidFallbackUsed: true,
          finishReason: wbRes.finishReason || '',
          usage: wbRes.usage || null,
          thinkingDowngraded: false,
        }
      } catch (wbErr) {
        throw wbErr
      }
    }

    const postOnce = async (messages, includeThinking, overrideMaxTokens = effectiveMaxTokens) => {
      const headers = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`
      const reqBody = {
        model: targetModel,
        messages,
        temperature: callArgs.temperature !== undefined ? Number(callArgs.temperature) : 0.35,
        max_tokens: overrideMaxTokens,
      }
      if (includeThinking) {
        reqBody.thinking =
          typeof callArgs.thinking === 'object' && callArgs.thinking !== null
            ? callArgs.thinking
            : { type: 'enabled', budget_tokens: 2048 }
      }

      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), Math.max(5_000, Number(timeoutMs) || 120_000))
      const onAbort = () => ctrl.abort()
      if (effectiveSignal) {
        if (effectiveSignal.aborted) ctrl.abort()
        else effectiveSignal.addEventListener('abort', onAbort, { once: true })
      }
      try {
        const resp = await fetchFn(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(reqBody),
          signal: ctrl.signal,
        })
        const rawText = await resp.text()
        return { ok: resp.ok, status: resp.status, rawText }
      } finally {
        clearTimeout(timer)
        if (effectiveSignal) effectiveSignal.removeEventListener('abort', onAbort)
      }
    }

    let thinkingDowngraded = false
    let res = await postOnce(baseMessages, useThinking)
    // thinking 参数 400 自动降级重试（兼容不支持 thinking 的 OpenAI 兼容网关/中转站）
    if (!res.ok && res.status === 400 && useThinking) {
      thinkingDowngraded = true
      res = await postOnce(baseMessages, false)
    }

    if (!res.ok) {
      const detail = extractUpstreamErrorMessage(res.rawText)
      const err = new Error(`文本大模型调用失败 (HTTP ${res.status} @ ${endpoint}): ${detail}`)
      err.status = res.status
      err.endpoint = endpoint
      throw err
    }

    let parsed = parseOpenAiChatResponseBody(res.rawText)
    let fullText = parsed.text

    // max_tokens 截断保护：若 finish_reason === 'length' / 'max_tokens'，自动补发一轮续写防半截 JSON
    if (/^(?:length|max_tokens|max_output_tokens)$/i.test(parsed.finishReason) && fullText.trim()) {
      const contMessages = [
        ...baseMessages,
        { role: 'assistant', content: fullText },
        { role: 'user', content: '上一条 JSON 在输出上限处被截断，请紧接着最后一个字符继续输出剩余未闭合的 JSON 部分，严禁重复开头内容或添加说明文字。' },
      ]
      const contRes = await postOnce(contMessages, false, effectiveMaxTokens)
      if (contRes.ok) {
        const contParsed = parseOpenAiChatResponseBody(contRes.rawText)
        if (contParsed.text) {
          fullText += contParsed.text
          parsed = { ...parsed, finishReason: contParsed.finishReason || parsed.finishReason }
        }
      }
    }

    return {
      ok: true,
      text: fullText,
      model: parsed.model || targetModel,
      endpoint,
      computeTrack,
      paidFallbackUsed,
      finishReason: parsed.finishReason,
      usage: parsed.usage,
      thinkingDowngraded,
    }
  }
}

function recordStepExecution(state, info = {}) {
  const entry = {
    step: String(info.step || ''),
    action: String(info.action || state.stage || ''),
    executionMode: String(info.executionMode || 'offline_fallback'),
    model: String(info.model || ''),
    endpoint: String(info.endpoint || ''),
    computeTrack: String(info.computeTrack || ''),
    paidFallbackUsed: Boolean(info.paidFallbackUsed),
    repairAttempts: Number(info.repairAttempts || 0),
    contractOk: info.contractOk !== undefined ? Boolean(info.contractOk) : true,
    contractErrorCount: Number(info.contractErrorCount || 0),
    contractWarningCount: Number(info.contractWarningCount || 0),
    thinkingDowngraded: Boolean(info.thinkingDowngraded),
    fallbackReason: String(info.fallbackReason || ''),
    at: new Date().toISOString(),
  }
  state.executionMode = entry.executionMode
  state.lastStepExecution = entry
  state.executionTrace = [...(Array.isArray(state.executionTrace) ? state.executionTrace : []).slice(-31), entry]
  return entry
}

async function resolveStepLlmPlan(stepKey, state, payload = {}, opts = {}) {
  // 1. 显式离线确定性草稿模式（或显式关闭 LLM）→ 明确标 offline_fallback，绝不冒充真大模型
  if (
    payload.offlineDeterministic === true ||
    opts.offlineDeterministic === true ||
    payload.useLlm === false ||
    opts.useLlm === false
  ) {
    return {
      mode: 'offline_fallback',
      reason: 'explicit_offline_mode',
      callLlmChatFn: null,
    }
  }

  // 2. 外部直接注入 callLlmChatFn → 必走真 LLM + 合同校验 + 自动返修
  const injectedFn =
    typeof payload.callLlmChatFn === 'function'
      ? payload.callLlmChatFn
      : typeof opts.callLlmChatFn === 'function'
        ? opts.callLlmChatFn
        : null
  if (injectedFn) {
    return {
      mode: 'real_llm',
      reason: 'injected_llm_fn',
      callLlmChatFn: injectedFn,
    }
  }

  const allowPaid = resolveAllowPaidFallback({
    allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
    allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
  })
  const cloudCfg = payload.cloudConfig || opts.cloudConfig || readCloudMediaConfigWithDualTrack()
  const magpieBaseUrl = String(
    payload.magpieBaseUrl ?? opts.magpieBaseUrl ?? cloudCfg?.compute?.tracks?.magpie?.baseUrl ?? MAGPIE_LOCAL_BASE_URL,
  ).trim()

  const buildDefaultFn = (probed = null) =>
    createDefaultLlmChatFn({
      magpieBaseUrl,
      cloudConfig: cloudCfg,
      llmConfig: payload.llmConfig || opts.llmConfig || null,
      model: payload.llmModel || opts.llmModel || '',
      allowPaidFallback: allowPaid,
      allow_paid_fallback: allowPaid,
      magpieAvailable: probed ? undefined : payload.magpieAvailable ?? opts.magpieAvailable,
      probeMagpieFn: probed ? async () => probed : opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
      enableThinking: Boolean(payload.enableThinking ?? opts.enableThinking),
    })

  // 3. 调用方明确要求使用真实 LLM（useLlm === true / requireRealLlm === true）→ 强制走默认真 LLM（离线且未开付费将硬抛 PAID_FALLBACK_BLOCKED）
  if (
    payload.useLlm === true ||
    opts.useLlm === true ||
    payload.requireRealLlm === true ||
    opts.requireRealLlm === true
  ) {
    return {
      mode: 'real_llm',
      reason: 'explicit_use_llm',
      callLlmChatFn: buildDefaultFn(null),
    }
  }

  // 4. 默认自动探测模式：若本机 Magpie 真实返回了可用模型列表，自动无缝切入真 LLM；
  //    若 Magpie 离线但显式允许付费且存在可用付费网关，自动走付费真 LLM；
  //    否则诚实回退本地确定性草稿并标注 executionMode: 'offline_fallback'。
  const explicitMagpieBool = payload.magpieAvailable ?? opts.magpieAvailable
  if (explicitMagpieBool !== false) {
    let probed = null
    if (typeof opts.probeMagpieFn === 'function') {
      const r = await opts.probeMagpieFn({ baseUrl: magpieBaseUrl, signal: opts.signal })
      probed =
        typeof r === 'boolean'
          ? { available: r, baseUrl: magpieBaseUrl, models: [] }
          : {
              available: Boolean(r?.available ?? r?.ok),
              baseUrl: String(r?.baseUrl || magpieBaseUrl),
              models: Array.isArray(r?.models) ? r.models : [],
              supportsChat: Boolean(r?.supportsChat),
            }
    } else if (explicitMagpieBool === undefined) {
      probed = await probeLocalMagpie({
        baseUrl: magpieBaseUrl,
        timeoutMs: 600,
        fetchImpl: opts.fetchImpl,
        signal: opts.signal,
      })
    }

    if (probed?.available && ((Array.isArray(probed.models) && probed.models.length > 0) || probed.supportsChat)) {
      return {
        mode: 'real_llm',
        reason: 'auto_detected_local_magpie',
        callLlmChatFn: buildDefaultFn(probed),
      }
    }
  }

  // 仅当调用方显式传入了 llmConfig 或 cloudConfig 且开启付费回退时，才自动使用付费文本 LLM；
  // 绝不隐式读取宿主机外部付费密钥发起意外收费网络请求！
  const hasExplicitPaidConfig = Boolean(payload.llmConfig || opts.llmConfig || payload.cloudConfig || opts.cloudConfig)
  if (allowPaid && hasExplicitPaidConfig) {
    const paidGw = resolvePaidLlmGateway(cloudCfg, payload.llmConfig || opts.llmConfig || null)
    if (paidGw && paidGw.baseUrl && paidGw.apiKey) {
      return {
        mode: 'real_llm',
        reason: 'auto_detected_paid_gateway',
        callLlmChatFn: buildDefaultFn({ available: false, baseUrl: magpieBaseUrl, models: [] }),
      }
    }
  }

  return {
    mode: 'offline_fallback',
    reason: 'no_reachable_llm_endpoint',
    callLlmChatFn: null,
  }
}

function getEffectiveCustomTemplates(state, payload = {}) {
  const customPath = payload.customTemplatesPath || state.customTemplatesPath || ''
  if (payload.customOverrides && typeof payload.customOverrides === 'object') {
    return payload.customOverrides
  }
  if (customPath && existsSync(customPath)) {
    return loadTemplatesFromFile(customPath)
  }
  return null
}

// ---------------------------------------------------------------------------
// Domain Helpers: Staging 180° Rule, Shot Duration Alignment & Visual-Conditioned Motion
// ---------------------------------------------------------------------------

/**
 * 精准镜头时长合算公式（中文 4 字/秒 + 并发动作计 0 防时长虚胖）：
 *   - 含台词且动作与台词并发（concurrentAction=true）时，取 max(台词时长, 并发动作基础耗时) + 0.2s 缓冲，绝不简单相加；
 *   - 纯动作/空镜无台词时按动作节奏估算，且强制不超过 singleShotMaxSec。
 */
export function estimateShotDurationSec(
  dialogue = '',
  actionSummary = '',
  singleShotMaxSec = 5,
  { concurrentAction = true, charsPerSec = 4.0 } = {},
) {
  const rawDlg = String(dialogue || '').replace(/^[^:：]{1,12}[:：]/, '')
  const cleanDlg = rawDlg.replace(/[\s，。！？；：、""''《》()（）,.!?;:'"-]/g, '')
  const pauseCount = (rawDlg.match(/[，、；,]/g) || []).length * 0.15 + (rawDlg.match(/[。！？.!?]/g) || []).length * 0.25
  const rate = Math.max(2.5, Math.min(6.0, Number(charsPerSec) || 4.0))
  const speechSec = cleanDlg.length > 0 ? cleanDlg.length / rate + pauseCount : 0
  const hasAction = Boolean(String(actionSummary || '').trim())
  const baseActionSec = hasAction ? 2.2 : 1.5

  let raw
  if (speechSec > 0) {
    // 并发动作计 0 原则：动作被更长台词覆盖时不叠加，仅取两者较大值 + 0.2s 呼吸缓冲
    raw = concurrentAction ? Math.max(speechSec, baseActionSec) + 0.2 : speechSec + baseActionSec
  } else {
    raw = Math.max(2.0, baseActionSec + 0.6)
  }
  const cap = Math.max(3, Number(singleShotMaxSec) || 5)
  return Number(Math.min(cap, Math.max(2.0, raw)).toFixed(2))
}

/**
 * Validate 180-degree camera axis consistency per scene so adjacent shots never flip characters left↔right.
 */
export function validateStaging180Rule(stagingPlans = [], shots = []) {
  const issues = []
  const byScene = new Map()
  for (const plan of stagingPlans || []) {
    if (plan?.sceneId) byScene.set(plan.sceneId, plan)
  }
  const shotsByScene = new Map()
  for (const sh of shots || []) {
    const sid = sh.sceneId || 'SC01'
    if (!shotsByScene.has(sid)) shotsByScene.set(sid, [])
    shotsByScene.get(sid).push(sh)
  }

  for (const [sceneId, list] of shotsByScene.entries()) {
    const plan = byScene.get(sceneId)
    const baseAxis = Number(plan?.cameraAxisDeg ?? 0)
    let prevAxis = baseAxis
    for (const sh of list) {
      const axis = Number(sh.cameraAxisDeg ?? baseAxis)
      const diff = Math.abs((((axis - prevAxis) % 360) + 540) % 360 - 180)
      if (diff >= 180) {
        issues.push({
          sceneId,
          shotId: sh.shotId,
          message: `镜头 ${sh.shotId} 摄影轴线偏移 ${diff}° 越过 180° 轴线，存在人物左右跳轴穿帮风险`,
        })
      }
      prevAxis = axis
    }
  }
  return { ok: issues.length === 0, issues }
}

/**
 * Step 7 visual-conditioned I2V motion prompt builder.
 * Because the locked first-frame image already defines face, age, and costume,
 * this intentionally OMITS lengthy static appearance descriptions to prevent style drift.
 */
export function buildVisualConditionedMotionPrompt(shot = {}, projectLock = null, stagingPlan = null) {
  const camera = String(shot.cameraMotion || '缓推跟拍 (slow cinematic dolly in)').trim()
  const action = String(shot.actionSummary || shot.action || '主体自然微表情与呼吸起伏，目光温柔交流').trim()
  const lightDir = stagingPlan?.lightingDirection ? `保持${stagingPlan.lightingDirection}光影连贯` : '自然电影体积光流转'
  const physics =
    projectLock?.preset === STORY_PRESETS.WEDDING_FILM
      ? '发丝、轻纱与花瓣随微风自然飘动，电影浅景深散景柔和变化'
      : '衣袂、光斑与环境粒子自然物理运动，画面平滑无畸变'
  const endBridge = shot.needEndFrame || shot.lastFramePath ? '，后半段平滑过渡衔接至尾帧构图' : ''
  return `【I2V 动态指令·沿用锁定首帧外观】主体动态：${action}；镜头运动：${camera}；物理与光影：${lightDir}，${physics}${endBridge}。`
}

function buildDefaultCoupleInfo(payload = {}) {
  const ci = payload.coupleInfo || payload.questionnaire || {}
  const groomName = String(ci.groomName || payload.groomName || '林墨').trim()
  const brideName = String(ci.brideName || payload.brideName || '苏晚').trim()
  const landmark = String(ci.landmark || payload.landmark || '西湖断桥烟雨亭').trim()
  const vow = String(ci.vow || payload.vow || '跨越三生烟火，执手共赴今生').trim()
  return {
    groomName,
    brideName,
    coupleNames: `${groomName} & ${brideName}`,
    landmark,
    vow,
    groomRefPhotos: Array.isArray(ci.groomRefPhotos) ? ci.groomRefPhotos : Array.isArray(payload.groomRefPhotos) ? payload.groomRefPhotos : [],
    brideRefPhotos: Array.isArray(ci.brideRefPhotos) ? ci.brideRefPhotos : Array.isArray(payload.brideRefPhotos) ? payload.brideRefPhotos : [],
  }
}

function buildDefaultScriptPlan(projectLock, coupleInfo, payload = {}) {
  const preset = projectLock.preset
  const customTitle = String(payload.title || '').trim()
  const targetSec = Math.max(15, Number(payload.totalTargetSec || (preset === STORY_PRESETS.WEDDING_FILM ? 45 : 30)))

  if (preset === STORY_PRESETS.WEDDING_FILM) {
    const { groomName, brideName, landmark, vow } = coupleInfo
    return {
      title: customTitle || `三生烟火·${groomName}与${brideName}的时空誓约`,
      logline: `从青竹仙侠初遇、民国烟雨重逢到现代法式庄园誓言，${groomName}与${brideName}跨越三生在${landmark}完成命运闭环。`,
      totalTargetSec: targetSec,
      emotionCurve: [
        { act: 1, beat: '第一世·仙侠古风初遇', intensity1to10: 6, summary: `${groomName}与${brideName}于竹林古亭初见，玉佩结缘` },
        { act: 2, beat: '第二世·民国烟雨重逢', intensity1to10: 8, summary: `霓虹雨巷纸伞回眸，跨越时光再度相认` },
        { act: 3, beat: '第三世·法式婚纱定情', intensity1to10: 10, summary: `${landmark}晨光花海誓言，执手戴戒定格永恒` },
      ],
      scenes: [
        {
          sceneId: 'SC01',
          era: 'V1_ANCIENT',
          location: '青竹烟雨古亭',
          mood: '清雅诗意',
          dialogueLines: [`${groomName}：这一眼，仿佛越过千年云海。`],
          actionBeat: `${groomName}轻托玉佩递给${brideName}，竹叶与花瓣随风掠过`,
          estDurationSec: 10,
        },
        {
          sceneId: 'SC02',
          era: 'V2_REPUBLIC',
          location: '民国梧桐雨巷',
          mood: '复古深情',
          dialogueLines: [`${brideName}：原来灯火尽头，等我的人一直是你。`],
          actionBeat: `细雨夜色下${groomName}撑油纸伞转身，与旗袍${brideName}四目相对`,
          estDurationSec: 10,
        },
        {
          sceneId: 'SC03',
          era: 'V3_MODERN',
          location: `${landmark}法式庄园草坪`,
          mood: '高光幸福',
          dialogueLines: [`合：${vow}`],
          actionBeat: `暖金逆光中${groomName}为${brideName}戴上婚戒并相拥微笑`,
          estDurationSec: 10,
        },
      ],
      selfReview: {
        hookScore: 9.2,
        pacingScore: 9.0,
        visualFeasibilityScore: 9.4,
        revisions: ['每幕锚定独立时期资产编码且共享新人原脸 identityGroupId', '单镜严格控时 <= singleShotMaxSec'],
      },
    }
  }

  if (preset === STORY_PRESETS.MUSIC_MV) {
    return {
      title: customTitle || '星海回响·高燃踩点概念 MV',
      logline: '光影脉冲与节拍交织的都市霓虹概念音乐短片。',
      totalTargetSec: targetSec,
      emotionCurve: [
        { act: 1, beat: 'Intro·霓虹唤醒', intensity1to10: 5, summary: '暗蓝雨夜天台轮廓渐亮' },
        { act: 2, beat: 'Chorus·鼓点爆发', intensity1to10: 9, summary: '全息光环随重拍扩散，主唱踏步推进' },
      ],
      scenes: [
        {
          sceneId: 'SC01',
          era: 'MV_INTRO',
          location: '赛博雨夜天台',
          mood: '蓄势神秘',
          dialogueLines: ['星河落进眼底的那一刻，心跳开始同频。'],
          actionBeat: '主唱迎风抬头，城市光影在镜面地面积水倒映',
          estDurationSec: 10,
        },
        {
          sceneId: 'SC02',
          era: 'MV_CHORUS',
          location: '光束舞台中央',
          mood: '高燃炸场',
          dialogueLines: ['追着光奔赴下一场黎明。'],
          actionBeat: '镜头高速环绕，光粒子随重低音节拍爆散',
          estDurationSec: 10,
        },
      ],
      selfReview: {
        hookScore: 9.1,
        pacingScore: 9.3,
        visualFeasibilityScore: 9.2,
        revisions: ['严格对齐副歌鼓点节拍切镜'],
      },
    }
  }

  // comic_drama default (适配忠于原文 / 适度改编 / 推文解说三轨模式)
  const adaptMode = normalizeComicAdaptMode(projectLock.adaptMode)
  const isPromo = adaptMode === COMIC_ADAPT_MODES.NARRATION_PROMO
  return {
    title: customTitle || '逆光宗门·第一集：青莲剑醒',
    logline: '被贬外门的少年陆沉在试剑崖觉醒太古青莲剑意，一剑震碎宿敌质疑。',
    adaptMode,
    totalTargetSec: targetSec,
    emotionCurve: [
      { act: 1, beat: '强钩子开篇·嘲讽逼宫', intensity1to10: 7, summary: '试剑台云海翻涌，宿敌步步紧逼' },
      { act: 2, beat: '逆袭高燃·剑意觉醒', intensity1to10: 10, summary: '青莲古剑鸣啸出鞘，金色剑气撕裂乌云' },
    ],
    scenes: [
      {
        sceneId: 'SC01',
        era: 'EP01_OPEN',
        location: '青云试剑崖',
        weatherAndLighting: '黄昏铅云压顶，冷青天光与残阳金边斜切石台',
        mood: '紧绷悬念',
        trackType: isPromo ? 'mixed' : 'dramatized_act',
        dialogueLines: ['陆沉：三年前被夺走的剑意，今日如数奉还。'],
        narrationLines: isPromo ? ['三年前外门大比，陆沉经脉尽废沦为笑柄，没人料到青莲剑匣今夜会自行共鸣。'] : [],
        actionBeat: '陆沉按住古剑剑柄缓缓抬头，狂风卷起玄青衣摆与碎石尘埃',
        estDurationSec: 8,
      },
      {
        sceneId: 'SC02',
        era: 'EP01_CLIMAX',
        location: '青云试剑崖云海',
        weatherAndLighting: '雷云裂开金色天隙，青金剑光自下而上照亮陆沉侧脸',
        mood: '高燃爆发',
        trackType: 'dramatized_act',
        dialogueLines: ['陆沉：青莲，出鞘！'],
        narrationLines: [],
        actionBeat: '太古青莲古剑化作青金流光冲天而起，云海被气浪震散',
        estDurationSec: 8,
      },
    ],
    selfReview: {
      hookScore: 9.4,
      pacingScore: 9.2,
      visualFeasibilityScore: 9.1,
      revisions: [
        '前 3 秒强冲突钩子',
        '每场已标注 weatherAndLighting 且非台词区零模糊代词',
        '全自动批跑分镜均绑定统一资产编码',
      ],
    },
  }
}

function buildDefaultExtractedAssets(projectLock, scriptPlan, coupleInfo) {
  if (projectLock.preset === STORY_PRESETS.WEDDING_FILM) {
    const { groomName, brideName, landmark, groomRefPhotos, brideRefPhotos } = coupleInfo
    return [
      {
        kind: 'CHR',
        code: 'GROOM_V1_ANCIENT',
        name: `${groomName}·第一世仙侠`,
        aliases: [groomName, '第一世新郎'],
        identityGroupId: 'groom_real_face',
        eraTag: 'V1_ANCIENT',
        refPhotos: groomRefPhotos,
        description: '月白锦绣仙侠古风长袍，玉冠束发，温润如玉',
        styleNotes: STYLE_ANCHORS.xianxia_cinema.positiveTokens,
      },
      {
        kind: 'CHR',
        code: 'GROOM_V2_REPUBLIC',
        name: `${groomName}·第二世民国`,
        aliases: ['第二世新郎'],
        identityGroupId: 'groom_real_face',
        eraTag: 'V2_REPUBLIC',
        refPhotos: groomRefPhotos,
        description: '深驼色复古毛呢长风衣配三件套西装，民国文艺绅士',
        styleNotes: STYLE_ANCHORS.republic_film.positiveTokens,
      },
      {
        kind: 'CHR',
        code: 'GROOM_V3_MODERN',
        name: `${groomName}·第三世现代礼服`,
        aliases: ['第三世新郎'],
        identityGroupId: 'groom_real_face',
        eraTag: 'V3_MODERN',
        refPhotos: groomRefPhotos,
        description: '法式高定黑色修身礼服配丝缎领结与胸花',
        styleNotes: STYLE_ANCHORS.french_wedding.positiveTokens,
      },
      {
        kind: 'CHR',
        code: 'BRIDE_V1_ANCIENT',
        name: `${brideName}·第一世仙侠`,
        aliases: [brideName, '第一世新娘'],
        identityGroupId: 'bride_real_face',
        eraTag: 'V1_ANCIENT',
        refPhotos: brideRefPhotos,
        description: '烟霞素纱齐胸汉服，珠钗点缀，仙气灵动',
        styleNotes: STYLE_ANCHORS.xianxia_cinema.positiveTokens,
      },
      {
        kind: 'CHR',
        code: 'BRIDE_V2_REPUBLIC',
        name: `${brideName}·第二世民国`,
        aliases: ['第二世新娘'],
        identityGroupId: 'bride_real_face',
        eraTag: 'V2_REPUBLIC',
        refPhotos: brideRefPhotos,
        description: '珍珠白丝绸刺绣旗袍与复古手推波纹发髻',
        styleNotes: STYLE_ANCHORS.republic_film.positiveTokens,
      },
      {
        kind: 'CHR',
        code: 'BRIDE_V3_MODERN',
        name: `${brideName}·第三世现代婚纱`,
        aliases: ['第三世新娘'],
        identityGroupId: 'bride_real_face',
        eraTag: 'V3_MODERN',
        refPhotos: brideRefPhotos,
        description: '法式手工蕾丝拖尾缎面主婚纱，轻薄头纱逆光透亮',
        styleNotes: STYLE_ANCHORS.french_wedding.positiveTokens,
      },
      {
        kind: 'SCN',
        code: 'BAMBOO_PAVILION',
        name: '青竹烟雨古亭',
        eraTag: 'V1_ANCIENT',
        description: '晨雾缭绕的翠竹水榭古亭，金光花瓣飘落',
        styleNotes: STYLE_ANCHORS.xianxia_cinema.colorPalette,
      },
      {
        kind: 'SCN',
        code: 'REPUBLIC_RAIN_ALLEY',
        name: '民国梧桐雨巷',
        eraTag: 'V2_REPUBLIC',
        description: '1930年代石板雨巷，暖黄路灯倒映水洼',
        styleNotes: STYLE_ANCHORS.republic_film.colorPalette,
      },
      {
        kind: 'SCN',
        code: 'FRENCH_GARDEN',
        name: `${landmark}法式庄园`,
        eraTag: 'V3_MODERN',
        description: '阳光草坪与白玫瑰花门，法式庄园婚礼现场',
        styleNotes: STYLE_ANCHORS.french_wedding.colorPalette,
      },
      {
        kind: 'PRP',
        code: 'JADE_PENDANT',
        name: '三生玉佩与婚戒',
        eraTag: 'ALL',
        description: '雕花羊脂玉佩与香槟金钻戒，贯穿三世的定情信物',
      },
      {
        kind: 'AUD',
        code: 'WEDDING_THEME_VOCAL',
        name: '婚礼主题曲主唱音色',
        voicePreset: 'warm_duet_cinematic',
        description: '温暖细腻男女对唱电影原声音色',
      },
    ]
  }

  if (projectLock.preset === STORY_PRESETS.MUSIC_MV) {
    return [
      {
        kind: 'CHR',
        code: 'SINGER_MAIN',
        name: '概念主唱',
        identityGroupId: 'mv_singer_01',
        eraTag: 'MV_MAIN',
        description: '银黑未来感剪裁风衣，极具舞台表现力',
      },
      {
        kind: 'SCN',
        code: 'NEON_ROOFTOP',
        name: '赛博雨夜天台',
        eraTag: 'MV_INTRO',
        description: '雨后镜面天台与远景霓虹天际线',
      },
      {
        kind: 'SCN',
        code: 'LIGHT_STAGE',
        name: '光束舞台中央',
        eraTag: 'MV_CHORUS',
        description: '环形激光束与粒子波纹中央舞台',
      },
      {
        kind: 'PRP',
        code: 'HOLO_MIC',
        name: '全息悬浮麦架',
        description: '金属光泽电光青流光麦架',
      },
      {
        kind: 'AUD',
        code: 'MV_LEAD_TRACK',
        name: 'MV 主题曲音轨',
        voicePreset: 'synth_pop_lead',
        description: '高燃电子流行合成器人声',
      },
    ]
  }

  return [
    {
      kind: 'CHR',
      code: 'LUCHEN_PROTAGONIST',
      name: '陆沉',
      aliases: ['少年剑修'],
      identityGroupId: 'luchen_face_01',
      eraTag: 'EP01',
      description: '玄青色劲装少年剑修，星目凌厉，眉宇藏锋',
    },
    {
      kind: 'SCN',
      code: 'SWORD_CLIFF',
      name: '青云试剑崖',
      eraTag: 'EP01',
      description: '万丈云海之上的石刻试剑平台，雷云翻涌',
    },
    {
      kind: 'PRP',
      code: 'QINGLIAN_SWORD',
      name: '太古青莲古剑',
      description: '青玉剑鞘缠绕金纹，剑身微鸣流转青光',
    },
    {
      kind: 'AUD',
      code: 'NARRATE_EPIC',
      name: '热血漫剧旁白音色',
      voicePreset: 'epic_donghua_male',
      description: '低沉富有张力的国漫电影旁白',
    },
  ]
}

function buildBeatSegments(bpmHint = 96, totalTargetSec = 30) {
  const bpm = Math.max(60, Math.min(180, Number(bpmHint) || 96))
  const beatSec = Number((60 / bpm).toFixed(4))
  const dur = Math.max(12, Number(totalTargetSec) || 30)
  const segments = [
    { label: 'Intro', startSec: 0, endSec: Number((dur * 0.2).toFixed(2)), energy: 0.45, bpm },
    { label: 'Verse', startSec: Number((dur * 0.2).toFixed(2)), endSec: Number((dur * 0.5).toFixed(2)), energy: 0.65, bpm },
    { label: 'Chorus', startSec: Number((dur * 0.5).toFixed(2)), endSec: Number((dur * 0.85).toFixed(2)), energy: 0.95, bpm },
    { label: 'Outro', startSec: Number((dur * 0.85).toFixed(2)), endSec: Number(dur.toFixed(2)), energy: 0.55, bpm },
  ]
  const beats = []
  let idx = 0
  for (let t = 0; t <= dur + 0.001; t += beatSec) {
    beats.push({
      index: idx,
      time: Number(t.toFixed(3)),
      strong: idx % 4 === 0,
    })
    idx++
  }
  return { bpm, beatSec, durationSec: dur, beatSegments: segments, beats }
}

function normalizeLockStage(raw = '') {
  const s = String(raw || '').trim().toLowerCase()
  if (['asset_look_lock', 'asset_look', 'asset', 'stage1', 'lock1', '1'].includes(s)) return STORY_LOCK_STAGES.ASSET_LOOK_LOCK
  if (['keyframe_lock', 'keyframe', 'keyframes', 'stage2', 'lock2', '2'].includes(s)) return STORY_LOCK_STAGES.KEYFRAME_LOCK
  if (['final_delivery_lock', 'final_delivery', 'final', 'stage3', 'lock3', '3'].includes(s)) return STORY_LOCK_STAGES.FINAL_DELIVERY_LOCK
  return ''
}

async function resolveMagpieAvailability(options = {}) {
  if (typeof options.magpieAvailable === 'boolean') {
    return {
      available: options.magpieAvailable,
      baseUrl: String(options.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL),
      reason: options.magpieAvailable ? '' : String(options.magpieReason || 'explicit-unavailable'),
    }
  }
  if (typeof options.probeMagpieFn === 'function') {
    const res = await options.probeMagpieFn({
      baseUrl: String(options.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL),
      signal: options.signal,
    })
    if (typeof res === 'boolean') {
      return { available: res, baseUrl: String(options.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL), reason: res ? '' : 'probe-false' }
    }
    return {
      available: Boolean(res?.available ?? res?.ok),
      baseUrl: String(res?.baseUrl || options.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL),
      reason: String(res?.error || res?.reason || ''),
    }
  }
  const probed = await probeLocalMagpie({
    baseUrl: options.magpieBaseUrl || MAGPIE_LOCAL_BASE_URL,
    timeoutMs: Number(options.magpieTimeoutMs || 600),
    fetchImpl: options.fetchImpl,
    signal: options.signal,
  })
  return {
    available: Boolean(probed.available),
    baseUrl: probed.baseUrl,
    reason: probed.error || (probed.available ? '' : `HTTP ${probed.status}`),
  }
}

function buildPublicPipelineResult(state, extra = {}) {
  const activeProofSheet =
    extra.proofSheetPath ??
    (state.stage === 'gen_keyframes' || state.lockStage === STORY_LOCK_STAGES.KEYFRAME_LOCK
      ? state.keyframeProofSheetPath || state.assetProofSheetPath
      : state.assetProofSheetPath || state.keyframeProofSheetPath)

  const stepExecution = extra.stepExecution ?? state.lastStepExecution ?? null
  const executionMode = extra.executionMode ?? stepExecution?.executionMode ?? state.executionMode ?? 'offline_fallback'

  return {
    ok: extra.ok !== undefined ? extra.ok : true,
    ...(extra.blocked !== undefined ? { blocked: extra.blocked } : {}),
    ...(extra.code ? { code: extra.code } : {}),
    ...(extra.message ? { message: extra.message } : {}),
    projectId: state.projectId,
    projectDir: state.projectDir,
    stage: state.stage,
    executionMode,
    stepExecution,
    executionTrace: Array.isArray(state.executionTrace) ? state.executionTrace : [],
    repairAttempts: extra.repairAttempts ?? stepExecution?.repairAttempts ?? 0,
    projectLock: state.projectLock,
    locks: { ...state.locks },
    waitingCustomerLock: Boolean(state.waitingCustomerLock),
    lockStage: state.lockStage || '',
    proofSheetPath: activeProofSheet || '',
    assetProofSheetPath: state.assetProofSheetPath || '',
    keyframeProofSheetPath: state.keyframeProofSheetPath || '',
    scriptPlan: state.scriptPlan,
    musicPlan: state.musicPlan,
    stagingPlans: state.stagingPlans,
    shots: state.shots,
    motionPrompts: state.motionPrompts,
    qcReport: state.qcReport,
    assets: state.assets,
    clips: state.clips,
    assemblyNotes: state.assemblyNotes || null,
    timelineSummary: state.timelineSummary,
    costSummary: state.costSummary,
    ...extra,
  }
}

// ---------------------------------------------------------------------------
// Public Lock Confirmation API (`confirmStoryPipelineLock`)
// ---------------------------------------------------------------------------

export function confirmStoryPipelineLock({
  projectDir,
  projectId = '',
  workspaceDir = '',
  lockStage = '',
  approvedBy = 'customer_wechat',
  note = '',
  retentionDays = 14,
} = {}) {
  const absDir = resolveStoryProjectDir({ projectId, projectDir, workspaceDir })
  const state = readStoryPipelineState(absDir, projectId)
  const targetStage = normalizeLockStage(lockStage || state.lockStage)
  if (!targetStage) {
    const err = new Error(`无效的确认锁阶段 lockStage: ${lockStage || '(空)'}（仅允许 asset_look_lock / keyframe_lock / final_delivery_lock）`)
    err.code = 'BAD_REQUEST'
    err.status = 400
    throw err
  }

  const now = new Date().toISOString()
  if (targetStage === STORY_LOCK_STAGES.ASSET_LOOK_LOCK) {
    state.locks.assetLookLocked = true
    state.locks.assetLookLockedAt = now
    state.locks.assetLookConfirmedBy = String(approvedBy || 'customer_wechat')
    const bank = readStoryAssetBank(absDir)
    for (const a of bank.assets) {
      upsertStoryAsset(absDir, { ...a, customerLocked: true })
    }
    state.assets = readStoryAssetBank(absDir).assets
    if (state.lockStage === STORY_LOCK_STAGES.ASSET_LOOK_LOCK) {
      state.waitingCustomerLock = false
      state.lockStage = ''
    }
  } else if (targetStage === STORY_LOCK_STAGES.KEYFRAME_LOCK) {
    state.locks.keyframeLocked = true
    state.locks.keyframeLockedAt = now
    state.locks.keyframeConfirmedBy = String(approvedBy || 'customer_wechat')
    state.shots = (state.shots || []).map((s) => ({ ...s, keyframeLocked: true }))
    if (state.lockStage === STORY_LOCK_STAGES.KEYFRAME_LOCK) {
      state.waitingCustomerLock = false
      state.lockStage = ''
    }
  } else if (targetStage === STORY_LOCK_STAGES.FINAL_DELIVERY_LOCK) {
    state.locks.finalDeliveryLocked = true
    state.locks.finalDeliveryLockedAt = now
    markOrderDeliveredForPrivacyCleanup(absDir, { retentionDays })
    if (state.lockStage === STORY_LOCK_STAGES.FINAL_DELIVERY_LOCK) {
      state.waitingCustomerLock = false
      state.lockStage = ''
    }
  }

  appendHistory(state, 'confirm_lock', `${targetStage} by ${approvedBy}${note ? ` (${note})` : ''}`)
  saveStoryPipelineState(absDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    confirmedLockStage: targetStage,
    message: `已解锁客户确认锁：${targetStage}`,
  })
}

export function getStoryPipelineState({ projectId = '', projectDir = '', workspaceDir = '' } = {}) {
  const absDir = resolveStoryProjectDir({ projectId, projectDir, workspaceDir })
  const state = readStoryPipelineState(absDir, projectId)
  return buildPublicPipelineResult(state)
}

// ---------------------------------------------------------------------------
// Step 0 ~ Step 8 Action Implementations
// ---------------------------------------------------------------------------

async function handleInitLock(state, payload = {}, opts = {}) {
  const lockInput = {
    preset: payload.preset || opts.preset || STORY_PRESETS.WEDDING_FILM,
    adaptMode: payload.adaptMode || opts.adaptMode || '',
    storySource: payload.storySource,
    targetVideoEngine: payload.targetVideoEngine,
    aspectRatio: payload.aspectRatio || payload.ratio,
    styleAnchorId: payload.styleAnchorId || payload.stylePreset,
    customStyleAnchor: payload.customStyleAnchor || payload.styleAnchor,
    approvalMode: payload.approvalMode,
    singleShotMaxSec: payload.singleShotMaxSec,
  }
  const projectLock = buildProjectLock(lockInput)
  const templates = payload.customTemplatesPath
    ? loadTemplatesFromFile(payload.customTemplatesPath)
    : OFFICIAL_V1_TEMPLATES

  state.projectLock = projectLock
  state.fps = Math.max(12, Math.min(120, Number(payload.fps || state.fps || 30)))
  state.coupleInfo = buildDefaultCoupleInfo(payload)
  if (payload.storyInput || payload.storyBrief || payload.script || payload.topic) {
    state.storyInput = String(payload.storyInput || payload.storyBrief || payload.script || payload.topic || '').trim()
  }
  state.templatesVersion = templates.version || OFFICIAL_V1_TEMPLATES.version
  state.customTemplatesPath = String(payload.customTemplatesPath || '')
  state.locks = {
    assetLookLocked: false,
    assetLookLockedAt: '',
    assetLookConfirmedBy: '',
    keyframeLocked: false,
    keyframeLockedAt: '',
    keyframeConfirmedBy: '',
    finalDeliveryLocked: false,
    finalDeliveryLockedAt: '',
  }
  state.waitingCustomerLock = false
  state.lockStage = ''
  state.stage = 'init_lock'
  const stepExecution = recordStepExecution(state, {
    step: 'step0_init_lock',
    action: 'init_lock',
    executionMode: 'deterministic_state',
    contractOk: true,
  })
  appendHistory(
    state,
    'init_lock',
    `${projectLock.preset}/${projectLock.adaptMode}/${projectLock.approvalMode}/${projectLock.targetVideoEngine}`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    stepExecution,
    message: `已完成 Step 0 五道立项与画风锁（${projectLock.preset} · ${projectLock.adaptMode} · ${projectLock.approvalMode}）`,
  })
}

async function handleGenScript(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }
  if (payload.adaptMode || opts.adaptMode) {
    state.projectLock = buildProjectLock({
      ...state.projectLock,
      adaptMode: payload.adaptMode || opts.adaptMode,
      styleAnchorId: state.projectLock?.styleAnchor?.id,
      customStyleAnchor: state.projectLock?.styleAnchor,
    })
  }
  if (payload.coupleInfo || payload.groomName || payload.brideName || payload.landmark) {
    state.coupleInfo = { ...(state.coupleInfo || {}), ...buildDefaultCoupleInfo(payload) }
  }

  let scriptPlan = null
  let stepExecution = null
  let contractReport = null

  if (payload.scriptPlan && typeof payload.scriptPlan === 'object') {
    scriptPlan = payload.scriptPlan
    contractReport = validateStepOutput('step1_script', scriptPlan, {
      projectLock: state.projectLock,
      adaptMode: state.projectLock.adaptMode,
      coupleInfo: state.coupleInfo,
    })
    stepExecution = recordStepExecution(state, {
      step: 'step1_script',
      action: 'gen_script',
      executionMode: 'caller_supplied',
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  } else {
    const llmPlan = await resolveStepLlmPlan('step1_script', state, payload, opts)
    if (llmPlan.mode === 'real_llm') {
      const systemPrompt = getDirectorSystemPrompt({
        step: 'step1_script',
        preset: state.projectLock.preset,
        adaptMode: state.projectLock.adaptMode,
        projectLock: state.projectLock,
        customOverrides: getEffectiveCustomTemplates(state, payload),
      })
      const userPrompt = JSON.stringify(
        {
          task: '请依据立项锁与素材策划 Step 1 完整分幕剧本与情绪曲线 JSON',
          projectLock: state.projectLock,
          coupleInfo: state.projectLock.preset === STORY_PRESETS.WEDDING_FILM ? state.coupleInfo : undefined,
          titleHint: payload.title || '',
          totalTargetSec: Number(payload.totalTargetSec || (state.projectLock.preset === STORY_PRESETS.WEDDING_FILM ? 45 : 30)),
          storyInput: payload.storyInput || payload.storyBrief || payload.script || payload.topic || state.storyInput || '',
          musicBrief: payload.musicBrief || undefined,
        },
        null,
        2,
      )
      const llmRes = await runLlmWithContractRepair({
        step: 'step1_script',
        systemPrompt,
        userPrompt,
        callLlmChatFn: llmPlan.callLlmChatFn,
        validateContext: {
          projectLock: state.projectLock,
          adaptMode: state.projectLock.adaptMode,
          coupleInfo: state.coupleInfo,
        },
        maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
        signal: opts.signal,
        extraCallArgs: { projectLock: state.projectLock, coupleInfo: state.coupleInfo, payload },
      })
      scriptPlan = llmRes.normalizedData || llmRes.data
      contractReport = llmRes.validation
      stepExecution = recordStepExecution(state, {
        step: 'step1_script',
        action: 'gen_script',
        executionMode: 'real_llm',
        model: llmRes.model,
        endpoint: llmRes.endpoint,
        computeTrack: llmRes.computeTrack,
        paidFallbackUsed: llmRes.paidFallbackUsed,
        repairAttempts: llmRes.repairAttempts,
        contractOk: llmRes.validation.ok,
        contractErrorCount: llmRes.validation.errorCount,
        contractWarningCount: llmRes.validation.warningCount,
        thinkingDowngraded: llmRes.thinkingDowngraded,
      })
    } else {
      scriptPlan = buildDefaultScriptPlan(state.projectLock, state.coupleInfo || buildDefaultCoupleInfo(payload), payload)
      contractReport = validateStepOutput('step1_script', scriptPlan, {
        projectLock: state.projectLock,
        adaptMode: state.projectLock.adaptMode,
        coupleInfo: state.coupleInfo,
      })
      stepExecution = recordStepExecution(state, {
        step: 'step1_script',
        action: 'gen_script',
        executionMode: 'offline_fallback',
        fallbackReason: llmPlan.reason,
        contractOk: contractReport.ok,
        contractErrorCount: contractReport.errorCount,
        contractWarningCount: contractReport.warningCount,
      })
    }
  }

  state.scriptPlan = scriptPlan
  state.stage = 'gen_script'
  appendHistory(
    state,
    'gen_script',
    `${scriptPlan.title || ''} (${(scriptPlan.scenes || []).length} scenes, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts})`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    stepExecution,
    contractReport,
    message: `已完成 Step 1 剧本策划与情绪曲线自评（共 ${(scriptPlan.scenes || []).length} 幕 · ${stepExecution.executionMode === 'real_llm' ? `真实大模型/${stepExecution.repairAttempts}次返修` : '离线草稿'}）`,
  })
}

async function handleGenMusic(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }
  const coupleInfo = state.coupleInfo || buildDefaultCoupleInfo(payload)
  const isWedding = state.projectLock.preset === STORY_PRESETS.WEDDING_FILM

  let llmMusicData = null
  let stepExecution = null
  let contractReport = null
  const totalSec = Number(payload.totalTargetSec || state.scriptPlan?.totalTargetSec || 30)

  const llmPlan = await resolveStepLlmPlan('step2_music', state, payload, opts)
  if (llmPlan.mode === 'real_llm' && !Array.isArray(payload.beatSegments)) {
    const systemPrompt = getDirectorSystemPrompt({
      step: 'step2_music',
      preset: state.projectLock.preset,
      adaptMode: state.projectLock.adaptMode,
      projectLock: state.projectLock,
      customOverrides: getEffectiveCustomTemplates(state, payload),
    })
    const userPrompt = JSON.stringify(
      {
        task: '请规划 Step 2 主题曲曲风、定制段落歌词、音乐 Brief、版权边界与无缝连续 beatSegments 节拍合同 JSON',
        projectLock: state.projectLock,
        totalTargetSec: totalSec,
        coupleInfo: isWedding ? coupleInfo : undefined,
        scriptSummary: state.scriptPlan
          ? { title: state.scriptPlan.title, logline: state.scriptPlan.logline, emotionCurve: state.scriptPlan.emotionCurve }
          : null,
        musicPrompt: payload.musicPrompt || '',
        musicBrief: payload.musicBrief || undefined,
        instrumental: Boolean(payload.instrumental),
      },
      null,
      2,
    )
    const llmRes = await runLlmWithContractRepair({
      step: 'step2_music',
      systemPrompt,
      userPrompt,
      callLlmChatFn: llmPlan.callLlmChatFn,
      validateContext: {
        projectLock: state.projectLock,
        totalTargetSec: totalSec,
        coupleInfo,
      },
      maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
      signal: opts.signal,
      extraCallArgs: { projectLock: state.projectLock, scriptPlan: state.scriptPlan, payload },
    })
    llmMusicData = llmRes.normalizedData || llmRes.data
    contractReport = llmRes.validation
    stepExecution = recordStepExecution(state, {
      step: 'step2_music',
      action: 'gen_music',
      executionMode: 'real_llm',
      model: llmRes.model,
      endpoint: llmRes.endpoint,
      computeTrack: llmRes.computeTrack,
      paidFallbackUsed: llmRes.paidFallbackUsed,
      repairAttempts: llmRes.repairAttempts,
      contractOk: llmRes.validation.ok,
      contractErrorCount: llmRes.validation.errorCount,
      contractWarningCount: llmRes.validation.warningCount,
      thinkingDowngraded: llmRes.thinkingDowngraded,
    })
  }

  const weddingLyrics = buildWeddingCustomLyrics({
    customLyrics: payload.customLyrics || llmMusicData?.lyricsWithSections || '',
    lyrics: payload.lyrics || llmMusicData?.lyricsWithSections || '',
    coupleNames: payload.coupleNames || (isWedding ? coupleInfo.coupleNames : ''),
    landmark: payload.landmark || (isWedding ? coupleInfo.landmark : ''),
    prompt: payload.musicPrompt || state.scriptPlan?.logline || '',
    instrumental: Boolean(payload.instrumental),
  })

  let referenceAudioPath = String(payload.referenceAudioPath || '').trim()
  let extractedRefInfo = null
  if (!referenceAudioPath && payload.referenceVideoPath) {
    extractedRefInfo = await extractReferenceAudioFromVideo(payload.referenceVideoPath, {
      projectDir: state.projectDir,
      signal: opts.signal,
      ...(typeof opts.runCommandFn === 'function' ? { runCommandFn: opts.runCommandFn } : {}),
    })
    if (extractedRefInfo?.extractedAudioPath) {
      referenceAudioPath = extractedRefInfo.extractedAudioPath
    }
  }

  let audioFilePath = String(payload.audioPath || '').trim()
  let cloudAudioResult = null
  const wantCloudAudio = Boolean(payload.useCloudMedia === true || payload.providerOverride || opts.generateCloudMediaFn)
  if (wantCloudAudio) {
    const resolvedMagpieBaseUrl = payload.magpieBaseUrl ?? opts.magpieBaseUrl
    await guardPaidFallback({
      allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
      allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
      magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
      magpieBaseUrl: resolvedMagpieBaseUrl,
      probeMagpieFn: opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
      targetProvider: payload.providerOverride?.providerId || 'cloud-audio',
    })
    const genFn = typeof opts.generateCloudMediaFn === 'function' ? opts.generateCloudMediaFn : generateCloudMediaAsset
    cloudAudioResult = await genFn({
      projectDir: state.projectDir,
      projectId: state.projectId,
      category: 'audio',
      prompt: payload.musicPrompt || llmMusicData?.styleTags || `${state.projectLock.styleAnchor?.label || '电影配乐'} 主题曲`,
      lyrics: llmMusicData?.lyricsWithSections || weddingLyrics.lyrics,
      customLyrics: payload.customLyrics || '',
      coupleNames: payload.coupleNames || (isWedding ? coupleInfo.coupleNames : ''),
      landmark: payload.landmark || (isWedding ? coupleInfo.landmark : ''),
      tags: payload.styleTags || llmMusicData?.styleTags || extractedRefInfo?.styleMeta?.suggestedTags || 'cinematic, emotional strings',
      title: state.scriptPlan?.title || state.projectId,
      instrumental: Boolean(payload.instrumental),
      referenceAudioPath,
      referenceVideoPath: payload.referenceVideoPath || '',
      allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
      allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
      magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
      magpieBaseUrl: resolvedMagpieBaseUrl,
      probeMagpieFn: opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      providerOverride: payload.providerOverride,
      stageOnly: false,
      signal: opts.signal,
    })
    const audioOut = cloudAudioResult?.absolutePath || cloudAudioResult?.path || ''
    if (audioOut) {
      audioFilePath = isAbsolute(audioOut) ? audioOut : join(state.projectDir, audioOut)
    }
  }

  const effectiveBpm = Number(payload.bpmHint || llmMusicData?.bpmHint || (isWedding ? 84 : 118))
  const effectiveDur = Number(llmMusicData?.durationSec || totalSec)
  let beatGrid = buildBeatSegments(effectiveBpm, effectiveDur)
  if (Array.isArray(payload.beatSegments) && payload.beatSegments.length > 0) {
    beatGrid = { ...beatGrid, beatSegments: payload.beatSegments }
  } else if (Array.isArray(llmMusicData?.beatSegments) && llmMusicData.beatSegments.length >= 2) {
    beatGrid = { ...beatGrid, beatSegments: llmMusicData.beatSegments }
  }

  if (audioFilePath && existsSync(audioFilePath) && payload.skipBeatAnalyze !== true) {
    try {
      const analyzed = await analyzeAudioBeatStructure(audioFilePath, { signal: opts.signal })
      if (analyzed?.ok && Array.isArray(analyzed.beats) && analyzed.beats.length >= 2) {
        beatGrid = {
          bpm: analyzed.bpm,
          beatSec: analyzed.beatSec,
          durationSec: analyzed.durationSec || effectiveDur,
          beatSegments: buildBeatSegments(analyzed.bpm, analyzed.durationSec || effectiveDur).beatSegments,
          beats: analyzed.beats,
          analyzer: analyzed.analyzer,
        }
      }
    } catch {}
  }

  state.musicPlan = {
    styleTags:
      payload.styleTags ||
      llmMusicData?.styleTags ||
      extractedRefInfo?.styleMeta?.suggestedTags ||
      (isWedding ? 'cinematic orchestral ballad, piano, warm duet' : 'cinematic donghua epic, strings, percussive'),
    bpmHint: beatGrid.bpm,
    beatSec: beatGrid.beatSec,
    durationSec: beatGrid.durationSec,
    moodArc: payload.moodArc || llmMusicData?.moodArc || '温柔铺陈 → 情绪递进 → 副歌高光 → 余韵收束',
    musicBrief: llmMusicData?.musicBrief || payload.musicBrief || {
      method: payload.instrumental ? 'instrumental' : 'original_song',
      genre: isWedding ? 'cinematic orchestral ballad' : 'cinematic soundtrack',
      mood: 'emotional and dynamic',
      vocalStyle: payload.instrumental ? 'none' : isWedding ? 'warm male and female duet' : 'expressive lead vocal',
      instruments: isWedding ? ['piano', 'strings', 'guzheng'] : ['synth', 'strings', 'percussion'],
      targetDurationSec: beatGrid.durationSec,
    },
    rightsNote:
      llmMusicData?.rightsNote ||
      '100% 原创定制词曲提示，不克隆受版权保护艺人原声、不复用现成商用受版权保护旋律。',
    lyricsWithSections: llmMusicData?.lyricsWithSections || weddingLyrics.lyrics || '[Instrumental]',
    weddingLyricsInfo: weddingLyrics,
    referenceAudioPath,
    extractedFromVideo: extractedRefInfo,
    audioFilePath,
    beatSegments: beatGrid.beatSegments,
    beats: beatGrid.beats,
    cloudTrack: cloudAudioResult?.computeTrack || (stepExecution?.executionMode === 'real_llm' ? stepExecution.computeTrack : 'offline-plan'),
  }

  if (!stepExecution) {
    contractReport = validateStepOutput('step2_music', state.musicPlan, {
      projectLock: state.projectLock,
      totalTargetSec: beatGrid.durationSec,
      coupleInfo,
    })
    stepExecution = recordStepExecution(state, {
      step: 'step2_music',
      action: 'gen_music',
      executionMode: 'offline_fallback',
      fallbackReason: llmPlan.reason,
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  }

  state.stage = 'gen_music'
  appendHistory(
    state,
    'gen_music',
    `bpm=${beatGrid.bpm}, segments=${beatGrid.beatSegments.length}, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts}`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    stepExecution,
    contractReport,
    message: `已完成 Step 2 音乐与定制歌词规划（BPM ${beatGrid.bpm} · ${beatGrid.beatSegments.length} 节拍段 · ${stepExecution.executionMode === 'real_llm' ? `真实大模型/${stepExecution.repairAttempts}次返修` : '离线草稿'}）`,
  })
}

async function handleExtractAssets(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }
  if (!state.scriptPlan) {
    await handleGenScript(state, payload, opts)
  }

  let extractedList = []
  let stepExecution = null
  let contractReport = null

  if (Array.isArray(payload.assets) && payload.assets.length > 0) {
    extractedList = payload.assets
    contractReport = validateStepOutput('step3_assets', extractedList, { projectLock: state.projectLock })
    stepExecution = recordStepExecution(state, {
      step: 'step3_assets',
      action: 'extract_assets',
      executionMode: 'caller_supplied',
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  } else {
    const llmPlan = await resolveStepLlmPlan('step3_assets', state, payload, opts)
    if (llmPlan.mode === 'real_llm') {
      const systemPrompt = getDirectorSystemPrompt({
        step: 'step3_assets',
        preset: state.projectLock.preset,
        adaptMode: state.projectLock.adaptMode,
        projectLock: state.projectLock,
        customOverrides: getEffectiveCustomTemplates(state, payload),
      })
      const userPrompt = JSON.stringify(
        {
          task: '请依据剧本提取去重后的三类统一资产数组 JSON（@CHR/@SCN/@PRP/@AUD），保持同人物跨时期 identityGroupId 一致并做好角色防撞色',
          projectLock: state.projectLock,
          coupleInfo: state.projectLock.preset === STORY_PRESETS.WEDDING_FILM ? state.coupleInfo : undefined,
          scriptPlan: state.scriptPlan,
        },
        null,
        2,
      )
      const llmRes = await runLlmWithContractRepair({
        step: 'step3_assets',
        systemPrompt,
        userPrompt,
        callLlmChatFn: llmPlan.callLlmChatFn,
        validateContext: { projectLock: state.projectLock },
        maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
        signal: opts.signal,
        extraCallArgs: { projectLock: state.projectLock, scriptPlan: state.scriptPlan, coupleInfo: state.coupleInfo },
      })
      extractedList = llmRes.normalizedData || llmRes.data
      contractReport = llmRes.validation
      stepExecution = recordStepExecution(state, {
        step: 'step3_assets',
        action: 'extract_assets',
        executionMode: 'real_llm',
        model: llmRes.model,
        endpoint: llmRes.endpoint,
        computeTrack: llmRes.computeTrack,
        paidFallbackUsed: llmRes.paidFallbackUsed,
        repairAttempts: llmRes.repairAttempts,
        contractOk: llmRes.validation.ok,
        contractErrorCount: llmRes.validation.errorCount,
        contractWarningCount: llmRes.validation.warningCount,
        thinkingDowngraded: llmRes.thinkingDowngraded,
      })
    } else {
      extractedList = buildDefaultExtractedAssets(state.projectLock, state.scriptPlan, state.coupleInfo || buildDefaultCoupleInfo(payload))
      contractReport = validateStepOutput('step3_assets', extractedList, { projectLock: state.projectLock })
      stepExecution = recordStepExecution(state, {
        step: 'step3_assets',
        action: 'extract_assets',
        executionMode: 'offline_fallback',
        fallbackReason: llmPlan.reason,
        contractOk: contractReport.ok,
        contractErrorCount: contractReport.errorCount,
        contractWarningCount: contractReport.warningCount,
      })
    }
  }

  importExtractedAssets(state.projectDir, extractedList)
  const bank = readStoryAssetBank(state.projectDir)
  state.assets = bank.assets
  state.stage = 'extract_assets'
  appendHistory(state, 'extract_assets', `count=${bank.assets.length}, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts}`)
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    stepExecution,
    contractReport,
    message: `已完成 Step 3 三类统一资产提取（共 ${bank.assets.length} 条 @CHR/@SCN/@PRP/@AUD 资产 · ${stepExecution.executionMode === 'real_llm' ? `真实大模型/${stepExecution.repairAttempts}次返修` : '离线草稿'}）`,
  })
}

async function handleGenAssetImages(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, ...payload }, opts)
  }
  const bank0 = readStoryAssetBank(state.projectDir)
  if (bank0.assets.length === 0) {
    await handleExtractAssets(state, payload, opts)
  }
  const bank = readStoryAssetBank(state.projectDir)
  const visualAssets = bank.assets.filter((a) => a.kind !== 'AUD')
  const anchor = state.projectLock.styleAnchor || STYLE_ANCHORS.xianxia_cinema
  const wantCloud = Boolean(payload.useCloudMedia === true || payload.providerOverride || opts.generateCloudMediaFn)

  const resolvedMagpieBaseUrl = payload.magpieBaseUrl ?? opts.magpieBaseUrl
  if (wantCloud) {
    await guardPaidFallback({
      allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
      allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
      magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
      magpieBaseUrl: resolvedMagpieBaseUrl,
      probeMagpieFn: opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
      targetProvider: payload.providerOverride?.providerId || 'cloud-image',
    })
  }

  // Step 4 提示词推理：默认走真 LLM + 合同校验 + 自动返修，离线走结构化兜底并显式标 offline_fallback
  let llmPromptByCode = new Map()
  let stepExecution = null
  let contractReport = null

  if (Array.isArray(payload.assetPrompts) && payload.assetPrompts.length > 0) {
    contractReport = validateStepOutput('step4_asset_prompts', payload.assetPrompts, {
      projectLock: state.projectLock,
      expectedAssetCodes: visualAssets.map((a) => a.code),
    })
    for (const item of contractReport.normalizedData || payload.assetPrompts) {
      if (item?.code) llmPromptByCode.set(String(item.code).toUpperCase(), item)
    }
    stepExecution = recordStepExecution(state, {
      step: 'step4_asset_prompts',
      action: 'gen_asset_images',
      executionMode: 'caller_supplied',
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  } else if (visualAssets.length > 0) {
    const llmPlan = await resolveStepLlmPlan('step4_asset_prompts', state, payload, opts)
    if (llmPlan.mode === 'real_llm') {
      const systemPrompt = getDirectorSystemPrompt({
        step: 'step4_asset_prompts',
        preset: state.projectLock.preset,
        adaptMode: state.projectLock.adaptMode,
        projectLock: state.projectLock,
        customOverrides: getEffectiveCustomTemplates(state, payload),
      })
      const userPrompt = JSON.stringify(
        {
          task: '请为以下全部视觉资产生成 Step 4 结构化定妆生图提示词 JSON 数组（每条含 code, positivePrompt, negativePrompt, aspectRatio, attachIdentityRefPhotos）',
          projectLock: state.projectLock,
          visualAssets: visualAssets.map((a) => ({
            kind: a.kind,
            code: a.code,
            name: a.name,
            eraTag: a.eraTag,
            identityGroupId: a.identityGroupId,
            description: a.description,
            styleNotes: a.styleNotes,
          })),
        },
        null,
        2,
      )
      const llmRes = await runLlmWithContractRepair({
        step: 'step4_asset_prompts',
        systemPrompt,
        userPrompt,
        callLlmChatFn: llmPlan.callLlmChatFn,
        validateContext: {
          projectLock: state.projectLock,
          expectedAssetCodes: visualAssets.map((a) => a.code),
        },
        maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
        signal: opts.signal,
        extraCallArgs: { projectLock: state.projectLock, visualAssets },
      })
      contractReport = llmRes.validation
      for (const item of llmRes.normalizedData || []) {
        if (item?.code) llmPromptByCode.set(String(item.code).toUpperCase(), item)
      }
      stepExecution = recordStepExecution(state, {
        step: 'step4_asset_prompts',
        action: 'gen_asset_images',
        executionMode: 'real_llm',
        model: llmRes.model,
        endpoint: llmRes.endpoint,
        computeTrack: llmRes.computeTrack,
        paidFallbackUsed: llmRes.paidFallbackUsed,
        repairAttempts: llmRes.repairAttempts,
        contractOk: llmRes.validation.ok,
        contractErrorCount: llmRes.validation.errorCount,
        contractWarningCount: llmRes.validation.warningCount,
        thinkingDowngraded: llmRes.thinkingDowngraded,
      })
    } else {
      stepExecution = recordStepExecution(state, {
        step: 'step4_asset_prompts',
        action: 'gen_asset_images',
        executionMode: 'offline_fallback',
        fallbackReason: llmPlan.reason,
        contractOk: true,
      })
    }
  }

  const assetPrompts = []
  const proofTiles = []
  const outImgDir = join(state.projectDir, 'story-studio', 'assets')
  mkdirSync(outImgDir, { recursive: true })

  for (let i = 0; i < visualAssets.length; i++) {
    const asset = visualAssets[i]
    const resolvedRefs = resolveStoryPromptAssets(state.projectDir, asset.code)
    const llmPromptItem = llmPromptByCode.get(String(asset.code).toUpperCase())
    const positivePrompt =
      llmPromptItem?.positivePrompt ||
      [
        anchor.positiveTokens,
        asset.styleNotes,
        `${asset.name}（${asset.code}${asset.eraTag ? `·${asset.eraTag}` : ''}）：${asset.description}`,
        asset.kind === 'CHR'
          ? 'clean neutral studio background, front portrait look sheet, consistent facial identity'
          : 'cinematic concept art key frame',
      ]
        .filter(Boolean)
        .join(', ')
    const negativePrompt = llmPromptItem?.negativePrompt || anchor.negativeTokens || ''

    assetPrompts.push({
      code: asset.code,
      positivePrompt,
      negativePrompt,
      aspectRatio: llmPromptItem?.aspectRatio || state.projectLock.aspectRatio,
      attachIdentityRefPhotos:
        llmPromptItem?.attachIdentityRefPhotos !== undefined
          ? Boolean(llmPromptItem.attachIdentityRefPhotos)
          : asset.kind === 'CHR',
      referenceImages: resolvedRefs.referenceImages,
    })

    let imgAbsPath = ''
    if (wantCloud) {
      const genFn = typeof opts.generateCloudMediaFn === 'function' ? opts.generateCloudMediaFn : generateCloudMediaAsset
      const res = await genFn({
        projectDir: state.projectDir,
        projectId: state.projectId,
        category: 'image',
        prompt: positivePrompt,
        aspectRatio: state.projectLock.aspectRatio,
        assetRefCodes: [asset.code],
        refImagePaths: [...(payload.refImagePaths || []), ...resolvedRefs.referenceImages],
        allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
        allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
        magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
        magpieBaseUrl: resolvedMagpieBaseUrl,
        probeMagpieFn: opts.probeMagpieFn,
        fetchImpl: opts.fetchImpl,
        providerOverride: payload.providerOverride,
        stageOnly: false,
        signal: opts.signal,
      })
      const imgOut = res?.absolutePath || res?.path || ''
      if (imgOut) {
        imgAbsPath = isAbsolute(imgOut) ? imgOut : join(state.projectDir, imgOut)
      }
    }

    if (!imgAbsPath || !existsSync(imgAbsPath)) {
      const fileName = `${String(i + 1).padStart(2, '0')}-${asset.code.replace(/^@/, '').toLowerCase()}.png`
      const rendered = renderPurePngCard(join(outImgDir, fileName), {
        width: 320,
        height: 240,
        badge: asset.eraTag ? `${asset.kind}-${asset.eraTag}` : asset.code.replace(/^@/, ''),
        seed: `${state.projectId}:${asset.code}:${anchor.id}`,
      })
      imgAbsPath = rendered.path
    }

    const relPath = toPosixRel(relative(state.projectDir, imgAbsPath))
    const autoConfirm = state.projectLock.approvalMode === 'auto_batch'
    upsertStoryAsset(state.projectDir, {
      ...asset,
      lockedPrimaryImage: relPath,
      customerLocked: autoConfirm,
    })

    proofTiles.push({
      id: asset.id,
      code: asset.code,
      badge: `${asset.code.replace(/^@/, '').slice(0, 12)}`,
      label: asset.name,
      eraTag: asset.eraTag || '',
      imagePath: imgAbsPath,
    })
  }

  const proofSheetPath = join(state.projectDir, 'story-studio', 'proofs', 'asset-look-proof-sheet.png')
  await generateProofSheetPng({
    outputPath: proofSheetPath,
    stageLabel: 'LOCK1-ASSETS',
    tiles: proofTiles,
    preferFfmpeg: payload.preferFfmpegProof === true,
    projectDir: state.projectDir,
  })

  state.assetPrompts = assetPrompts
  state.assets = readStoryAssetBank(state.projectDir).assets
  state.assetProofSheetPath = proofSheetPath
  state.stage = 'gen_asset_images'

  if (state.projectLock.approvalMode === 'three_stage_customer_lock') {
    state.locks.assetLookLocked = false
    state.waitingCustomerLock = true
    state.lockStage = STORY_LOCK_STAGES.ASSET_LOOK_LOCK
  } else {
    state.locks.assetLookLocked = true
    state.locks.assetLookLockedAt = new Date().toISOString()
    state.locks.assetLookConfirmedBy = 'auto_batch'
    state.waitingCustomerLock = false
    state.lockStage = ''
  }

  appendHistory(state, 'gen_asset_images', `tiles=${proofTiles.length}, waitingLock=${state.waitingCustomerLock}`)
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    proofSheetPath,
    stepExecution,
    contractReport,
    message: state.waitingCustomerLock
      ? '已完成 Step 4 定妆照生成与微信确认九宫格导出，婚礼模式已硬停等待【客户确认锁 ①：asset_look_lock】'
      : '已完成 Step 4 定妆照与九宫格生成（auto_batch 自动放行）',
  })
}

async function handleGenStagingStoryboard(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }
  if (
    state.projectLock.approvalMode === 'three_stage_customer_lock' &&
    !state.locks.assetLookLocked &&
    payload.allowDraftBeforeLock !== true
  ) {
    state.waitingCustomerLock = true
    state.lockStage = STORY_LOCK_STAGES.ASSET_LOOK_LOCK
    saveStoryPipelineState(state.projectDir, state)
    return buildPublicPipelineResult(state, {
      ok: false,
      blocked: true,
      code: 'QC_LOCK_BYPASSED',
      message: '婚礼模式必须先完成【客户确认锁 ①：asset_look_lock】解锁后，方可进入 Step 5 Staging 与分镜调度',
    })
  }

  if (!state.scriptPlan) {
    await handleGenScript(state, payload, opts)
  }
  const bank = readStoryAssetBank(state.projectDir)
  const chars = bank.assets.filter((a) => a.kind === 'CHR')
  const scenesAssets = bank.assets.filter((a) => a.kind === 'SCN')
  const props = bank.assets.filter((a) => a.kind === 'PRP')
  const scenes = Array.isArray(state.scriptPlan?.scenes) ? state.scriptPlan.scenes : []
  const beatSegments = state.musicPlan?.beatSegments || buildBeatSegments(96, 30).beatSegments
  const maxSec = state.projectLock.singleShotMaxSec || 5

  let stagingPlans = []
  let shots = []
  let stepExecution = null
  let contractReport = null

  const hasCallerOverrides =
    (Array.isArray(payload.shots) && payload.shots.length > 0) ||
    (Array.isArray(payload.stagingPlans) && payload.stagingPlans.length > 0)

  const llmPlan = hasCallerOverrides
    ? { mode: 'offline_fallback', reason: 'caller_supplied_storyboard' }
    : await resolveStepLlmPlan('step5_staging_storyboard', state, payload, opts)

  if (!hasCallerOverrides && llmPlan.mode === 'real_llm') {
    const systemPrompt = getDirectorSystemPrompt({
      step: 'step5_staging_storyboard',
      preset: state.projectLock.preset,
      adaptMode: state.projectLock.adaptMode,
      projectLock: state.projectLock,
      customOverrides: getEffectiveCustomTemplates(state, payload),
    })
    const userPrompt = JSON.stringify(
      {
        task: '请为全部场景生成 Step 5 180° 轴线防穿帮站位蓝图 stagingPlans 与并发时长合算/节拍对齐分镜 shots JSON',
        projectLock: state.projectLock,
        scenes,
        assets: bank.assets.map((a) => ({ kind: a.kind, code: a.code, name: a.name, eraTag: a.eraTag })),
        beatSegments,
        singleShotMaxSec: maxSec,
      },
      null,
      2,
    )
    const llmRes = await runLlmWithContractRepair({
      step: 'step5_staging_storyboard',
      systemPrompt,
      userPrompt,
      callLlmChatFn: llmPlan.callLlmChatFn,
      validateContext: {
        projectLock: state.projectLock,
        adaptMode: state.projectLock.adaptMode,
        beatSegments,
      },
      maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
      signal: opts.signal,
      extraCallArgs: { projectLock: state.projectLock, scenes, beatSegments },
    })
    const out = llmRes.normalizedData || llmRes.data || {}
    stagingPlans = Array.isArray(out.stagingPlans) ? out.stagingPlans : []
    let cursorSec = 0
    shots = (Array.isArray(out.shots) ? out.shots : []).map((sh, idx) => {
      const dur = Number(sh.durationSec || 3)
      const startSec = Number.isFinite(Number(sh.startSec)) ? Number(sh.startSec) : Number(cursorSec.toFixed(3))
      const endSec = Number.isFinite(Number(sh.endSec)) ? Number(sh.endSec) : Number((startSec + dur).toFixed(3))
      cursorSec = Math.max(cursorSec, endSec)
      return {
        shotId: sh.shotId || `SH${String(idx + 1).padStart(2, '0')}`,
        sceneId: sh.sceneId || stagingPlans[0]?.sceneId || 'SC01',
        startSec,
        endSec,
        useV2vRef: Boolean(sh.useV2vRef ?? payload.useV2vRef),
        referenceVideoPath: String(sh.referenceVideoPath || payload.shotReferenceVideoPath || ''),
        ...sh,
      }
    })
    contractReport = llmRes.validation
    stepExecution = recordStepExecution(state, {
      step: 'step5_staging_storyboard',
      action: 'gen_staging_storyboard',
      executionMode: 'real_llm',
      model: llmRes.model,
      endpoint: llmRes.endpoint,
      computeTrack: llmRes.computeTrack,
      paidFallbackUsed: llmRes.paidFallbackUsed,
      repairAttempts: llmRes.repairAttempts,
      contractOk: llmRes.validation.ok,
      contractErrorCount: llmRes.validation.errorCount,
      contractWarningCount: llmRes.validation.warningCount,
      thinkingDowngraded: llmRes.thinkingDowngraded,
    })
  } else {
    // 1. Build Staging plans (180-degree axis lock per scene)
    stagingPlans = Array.isArray(payload.stagingPlans) && payload.stagingPlans.length > 0
      ? payload.stagingPlans
      : scenes.map((sc, idx) => {
          const eraChars = chars.filter((c) => !sc.era || !c.eraTag || c.eraTag === sc.era)
          const activeChars = eraChars.length > 0 ? eraChars.slice(0, 2) : chars.slice(0, 2)
          const placements = activeChars.map((c, ci) => ({
            assetRef: c.code,
            pos: activeChars.length === 1 ? 'center' : ci === 0 ? 'left' : 'right',
            facing: activeChars.length === 1 ? 'camera' : ci === 0 ? 'right' : 'left',
            propRefs: props[0] ? [props[0].code] : [],
          }))
          return {
            sceneId: sc.sceneId || `SC0${idx + 1}`,
            era: sc.era || '',
            lightingDirection: idx % 2 === 0 ? '逆光侧45度暖金主光' : '柔和侧顶轮廓光',
            cameraAxisDeg: 30, // Keep all shots within [0..150°] same hemisphere
            placements,
          }
        })

    // 2. Build shots (preserve caller-provided shots verbatim so QC tests can inject bad shots!)
    if (Array.isArray(payload.shots) && payload.shots.length > 0) {
      shots = payload.shots.map((sh, idx) => ({
        shotId: sh.shotId || `SH${String(idx + 1).padStart(2, '0')}`,
        sceneId: sh.sceneId || stagingPlans[0]?.sceneId || 'SC01',
        ...sh,
      }))
    } else {
      shots = []
      let cursorSec = 0
      const cameraSeq = [
        '缓推中景 (slow dolly in)',
        '180度同侧轻弧环绕 (gentle arc pan)',
        '微升摇镜拉远 (slow tilt-up pull back)',
        '跟拍特写推进 (tracking close-up)',
      ]
      let shotNum = 1
      for (let si = 0; si < scenes.length; si++) {
        const sc = scenes[si]
        const plan = stagingPlans.find((p) => p.sceneId === sc.sceneId) || stagingPlans[si] || null
        const scnAsset =
          scenesAssets.find((a) => sc.era && a.eraTag === sc.era) ||
          scenesAssets[si % Math.max(1, scenesAssets.length)] ||
          null
        const charRefs = (plan?.placements || []).map((p) => p.assetRef).filter(Boolean)
        const propRef = props[0]?.code ? [props[0].code] : []
        const refs = [...new Set([...charRefs, ...(scnAsset ? [scnAsset.code] : []), ...propRef])]

        const dlg = Array.isArray(sc.dialogueLines) ? sc.dialogueLines.join(' ') : String(sc.dialogueLines || '')
        // Split each scene into 2 beat-aligned shots respecting singleShotMaxSec
        for (let sub = 0; sub < 2; sub++) {
          const halfDlg = sub === 0 ? dlg.slice(0, Math.ceil(dlg.length / 2)) : dlg.slice(Math.ceil(dlg.length / 2))
          const durSec = estimateShotDurationSec(halfDlg, sc.actionBeat, maxSec)
          const seg = beatSegments[Math.min(beatSegments.length - 1, Math.floor((shotNum - 1) / 2))] || beatSegments[0]
          const startSec = Number(cursorSec.toFixed(3))
          const endSec = Number((cursorSec + durSec).toFixed(3))
          cursorSec = endSec

          shots.push({
            shotId: `SH${String(shotNum).padStart(2, '0')}`,
            sceneId: sc.sceneId || `SC0${si + 1}`,
            era: sc.era || '',
            durationSec: durSec,
            startSec,
            endSec,
            musicSegment: seg?.label || 'Verse',
            cameraAxisDeg: (plan?.cameraAxisDeg ?? 30) + sub * 25, // strictly < 180° delta
            assetRefs: refs,
            cameraMotion: cameraSeq[(shotNum - 1) % cameraSeq.length],
            composition: sub === 0 ? '建立镜头·中远景构图' : '情绪近景·双人视线对切',
            dialogue: halfDlg || sc.actionBeat || '',
            actionSummary: sc.actionBeat || '人物自然互动推进剧情',
            needEndFrame: sub === 1,
            useV2vRef: Boolean(payload.useV2vRef),
            referenceVideoPath: String(payload.shotReferenceVideoPath || ''),
          })
          shotNum++
        }
      }
    }

    contractReport = validateStepOutput('step5_staging_storyboard', { stagingPlans, shots }, {
      projectLock: state.projectLock,
      adaptMode: state.projectLock.adaptMode,
      beatSegments,
    })
    stepExecution = recordStepExecution(state, {
      step: 'step5_staging_storyboard',
      action: 'gen_staging_storyboard',
      executionMode: hasCallerOverrides ? 'caller_supplied' : 'offline_fallback',
      fallbackReason: llmPlan.reason,
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  }

  const axisValidation = validateStaging180Rule(stagingPlans, shots)
  state.stagingPlans = stagingPlans
  state.shots = shots
  state.stage = 'gen_staging_storyboard'
  appendHistory(
    state,
    'gen_staging_storyboard',
    `staging=${stagingPlans.length}, shots=${shots.length}, axisOk=${axisValidation.ok}, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts}`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    axisValidation,
    stepExecution,
    contractReport,
    message: `已完成 Step 5 Staging 180° 防穿帮站位与分镜节拍对齐（${shots.length} 镜 · ${stepExecution.executionMode === 'real_llm' ? `真实大模型/${stepExecution.repairAttempts}次返修` : '离线草稿'}）`,
  })
}

async function handleGenKeyframes(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, ...payload }, opts)
  }
  if (
    state.projectLock.approvalMode === 'three_stage_customer_lock' &&
    !state.locks.assetLookLocked &&
    payload.allowDraftBeforeLock !== true
  ) {
    state.waitingCustomerLock = true
    state.lockStage = STORY_LOCK_STAGES.ASSET_LOOK_LOCK
    saveStoryPipelineState(state.projectDir, state)
    return buildPublicPipelineResult(state, {
      ok: false,
      blocked: true,
      code: 'QC_LOCK_BYPASSED',
      message: '婚礼模式尚未完成【客户确认锁 ①：asset_look_lock】，已拦截生成分镜首尾帧',
    })
  }
  if (!Array.isArray(state.shots) || state.shots.length === 0) {
    await handleGenStagingStoryboard(state, payload, opts)
  }

  const wantCloud = Boolean(payload.useCloudMedia === true || payload.providerOverride || opts.generateCloudMediaFn)
  const resolvedMagpieBaseUrl = payload.magpieBaseUrl ?? opts.magpieBaseUrl
  if (wantCloud) {
    await guardPaidFallback({
      allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
      allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
      magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
      magpieBaseUrl: resolvedMagpieBaseUrl,
      probeMagpieFn: opts.probeMagpieFn,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
      targetProvider: payload.providerOverride?.providerId || 'cloud-image',
    })
  }

  // Step 6 首尾帧提示词推理：默认走真 LLM + 合同校验（覆盖全部 shotId 与 needEndFrame 尾帧必填）+ 自动返修
  let llmKfByShot = new Map()
  let stepExecution = null
  let contractReport = null

  if (Array.isArray(payload.keyframePrompts) && payload.keyframePrompts.length > 0) {
    contractReport = validateStepOutput('step6_keyframe_prompts', payload.keyframePrompts, {
      projectLock: state.projectLock,
      shots: state.shots,
    })
    for (const k of contractReport.normalizedData || payload.keyframePrompts) {
      if (k?.shotId) llmKfByShot.set(String(k.shotId), k)
    }
    stepExecution = recordStepExecution(state, {
      step: 'step6_keyframe_prompts',
      action: 'gen_keyframes',
      executionMode: 'caller_supplied',
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  } else if (state.shots.length > 0) {
    const llmPlan = await resolveStepLlmPlan('step6_keyframe_prompts', state, payload, opts)
    if (llmPlan.mode === 'real_llm') {
      const systemPrompt = getDirectorSystemPrompt({
        step: 'step6_keyframe_prompts',
        preset: state.projectLock.preset,
        adaptMode: state.projectLock.adaptMode,
        projectLock: state.projectLock,
        customOverrides: getEffectiveCustomTemplates(state, payload),
      })
      const userPrompt = JSON.stringify(
        {
          task: '请为全部已排期分镜生成 Step 6 结构化首帧/尾帧构图提示词 JSON 数组（每条含 shotId, firstFramePrompt, lastFramePrompt, negativePrompt, assetRefs；凡 needEndFrame=true 必填 lastFramePrompt）',
          projectLock: state.projectLock,
          stagingPlans: state.stagingPlans,
          shots: state.shots,
        },
        null,
        2,
      )
      const llmRes = await runLlmWithContractRepair({
        step: 'step6_keyframe_prompts',
        systemPrompt,
        userPrompt,
        callLlmChatFn: llmPlan.callLlmChatFn,
        validateContext: {
          projectLock: state.projectLock,
          shots: state.shots,
        },
        maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
        signal: opts.signal,
        extraCallArgs: { projectLock: state.projectLock, shots: state.shots },
      })
      contractReport = llmRes.validation
      for (const k of llmRes.normalizedData || []) {
        if (k?.shotId) llmKfByShot.set(String(k.shotId), k)
      }
      stepExecution = recordStepExecution(state, {
        step: 'step6_keyframe_prompts',
        action: 'gen_keyframes',
        executionMode: 'real_llm',
        model: llmRes.model,
        endpoint: llmRes.endpoint,
        computeTrack: llmRes.computeTrack,
        paidFallbackUsed: llmRes.paidFallbackUsed,
        repairAttempts: llmRes.repairAttempts,
        contractOk: llmRes.validation.ok,
        contractErrorCount: llmRes.validation.errorCount,
        contractWarningCount: llmRes.validation.warningCount,
        thinkingDowngraded: llmRes.thinkingDowngraded,
      })
    } else {
      stepExecution = recordStepExecution(state, {
        step: 'step6_keyframe_prompts',
        action: 'gen_keyframes',
        executionMode: 'offline_fallback',
        fallbackReason: llmPlan.reason,
        contractOk: true,
      })
    }
  }

  const anchor = state.projectLock.styleAnchor || STYLE_ANCHORS.xianxia_cinema
  const kfDir = join(state.projectDir, 'story-studio', 'keyframes')
  mkdirSync(kfDir, { recursive: true })
  const keyframePrompts = []
  const proofTiles = []
  const autoConfirm = state.projectLock.approvalMode === 'auto_batch'

  const updatedShots = []
  for (let i = 0; i < state.shots.length; i++) {
    const sh = { ...state.shots[i] }
    const staging = (state.stagingPlans || []).find((p) => p.sceneId === sh.sceneId)
    const refLookupText = (sh.assetRefs || []).join(' ')
    const resolved = resolveStoryPromptAssets(state.projectDir, refLookupText)
    const placementDesc = staging
      ? (staging.placements || []).map((p) => `${p.assetRef}@${p.pos}(facing:${p.facing})`).join('; ')
      : ''

    const llmKf = llmKfByShot.get(String(sh.shotId))
    const firstFramePrompt =
      llmKf?.firstFramePrompt ||
      [anchor.positiveTokens, sh.composition, placementDesc, sh.actionSummary, resolved.contextSummary]
        .filter(Boolean)
        .join(' | ')
    const lastFramePrompt = sh.needEndFrame
      ? llmKf?.lastFramePrompt || `${firstFramePrompt} | end-frame culmination after ${sh.cameraMotion || 'camera move'}`
      : llmKf?.lastFramePrompt || ''

    keyframePrompts.push({
      shotId: sh.shotId,
      firstFramePrompt,
      lastFramePrompt,
      negativePrompt: llmKf?.negativePrompt || anchor.negativeTokens || '',
      assetRefs: sh.assetRefs || [],
      referenceImages: resolved.referenceImages,
    })

    let firstAbs = ''
    let lastAbs = ''
    if (wantCloud) {
      const genFn = typeof opts.generateCloudMediaFn === 'function' ? opts.generateCloudMediaFn : generateCloudMediaAsset
      const r1 = await genFn({
        projectDir: state.projectDir,
        projectId: state.projectId,
        category: 'image',
        prompt: firstFramePrompt,
        aspectRatio: state.projectLock.aspectRatio,
        assetRefCodes: sh.assetRefs || [],
        refImagePaths: resolved.referenceImages,
        allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
        allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
        magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
        magpieBaseUrl: resolvedMagpieBaseUrl,
        probeMagpieFn: opts.probeMagpieFn,
        fetchImpl: opts.fetchImpl,
        providerOverride: payload.providerOverride,
        stageOnly: false,
        signal: opts.signal,
      })
      const r1Out = r1?.absolutePath || r1?.path || ''
      if (r1Out) firstAbs = isAbsolute(r1Out) ? r1Out : join(state.projectDir, r1Out)
      if (sh.needEndFrame) {
        const r2 = await genFn({
          projectDir: state.projectDir,
          projectId: state.projectId,
          category: 'image',
          prompt: lastFramePrompt,
          aspectRatio: state.projectLock.aspectRatio,
          assetRefCodes: sh.assetRefs || [],
          refImagePaths: [firstAbs, ...resolved.referenceImages].filter(Boolean),
          allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
          allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
          magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
          magpieBaseUrl: resolvedMagpieBaseUrl,
          probeMagpieFn: opts.probeMagpieFn,
          fetchImpl: opts.fetchImpl,
          providerOverride: payload.providerOverride,
          stageOnly: false,
          signal: opts.signal,
        })
        const r2Out = r2?.absolutePath || r2?.path || ''
        if (r2Out) lastAbs = isAbsolute(r2Out) ? r2Out : join(state.projectDir, r2Out)
      }
    }

    if (!firstAbs || !existsSync(firstAbs)) {
      firstAbs = renderPurePngCard(join(kfDir, `${sh.shotId.toLowerCase()}-first.png`), {
        width: 320,
        height: 180,
        badge: `${sh.shotId}-START`,
        seed: `${state.projectId}:${sh.shotId}:first`,
      }).path
    }
    if (sh.needEndFrame && (!lastAbs || !existsSync(lastAbs))) {
      lastAbs = renderPurePngCard(join(kfDir, `${sh.shotId.toLowerCase()}-last.png`), {
        width: 320,
        height: 180,
        badge: `${sh.shotId}-END`,
        seed: `${state.projectId}:${sh.shotId}:last`,
      }).path
    }

    sh.firstFramePath = toPosixRel(relative(state.projectDir, firstAbs))
    if (lastAbs) sh.lastFramePath = toPosixRel(relative(state.projectDir, lastAbs))
    sh.referenceImages = resolved.referenceImages
    sh.keyframeLocked = autoConfirm
    updatedShots.push(sh)

    proofTiles.push({
      id: sh.shotId,
      code: sh.shotId,
      badge: `${sh.shotId} ${sh.durationSec || 0}S`,
      label: `${sh.shotId} · ${sh.sceneId} · ${sh.cameraMotion || ''}`,
      eraTag: sh.era || '',
      imagePath: firstAbs,
    })
  }

  const proofSheetPath = join(state.projectDir, 'story-studio', 'proofs', 'keyframe-wall-proof-sheet.png')
  await generateProofSheetPng({
    outputPath: proofSheetPath,
    stageLabel: 'LOCK2-KEYFRAMES',
    tiles: proofTiles,
    preferFfmpeg: payload.preferFfmpegProof === true,
    projectDir: state.projectDir,
  })

  state.shots = updatedShots
  state.keyframePrompts = keyframePrompts
  state.keyframeProofSheetPath = proofSheetPath
  state.stage = 'gen_keyframes'

  if (state.projectLock.approvalMode === 'three_stage_customer_lock') {
    state.locks.keyframeLocked = false
    state.waitingCustomerLock = true
    state.lockStage = STORY_LOCK_STAGES.KEYFRAME_LOCK
  } else {
    state.locks.keyframeLocked = true
    state.locks.keyframeLockedAt = new Date().toISOString()
    state.locks.keyframeConfirmedBy = 'auto_batch'
    state.waitingCustomerLock = false
    state.lockStage = ''
  }

  appendHistory(state, 'gen_keyframes', `shots=${updatedShots.length}, waitingLock=${state.waitingCustomerLock}`)
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    proofSheetPath,
    stepExecution,
    contractReport,
    message: state.waitingCustomerLock
      ? '已完成 Step 6 首尾帧生成与九宫格确认墙导出，婚礼模式已硬停等待【客户确认锁 ②：keyframe_lock】'
      : '已完成 Step 6 首尾帧与九宫格确认墙生成（auto_batch 自动放行）',
  })
}

async function evaluatePreflightQc(state, payload = {}, opts = {}, { reuseExistingMotionPrompts = false } = {}) {
  const lock = buildProjectLock(state.projectLock || {})
  const bank = readStoryAssetBank(state.projectDir)
  const knownAssetCodes = bank.assets.map((a) => a.code)
  const shots = Array.isArray(payload.shots) && payload.shots.length > 0 ? payload.shots : state.shots || []
  const allowPaidFallback = resolveAllowPaidFallback({
    allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
    allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
  })
  const magpieStatus = await resolveMagpieAvailability({
    magpieAvailable: payload.magpieAvailable ?? opts.magpieAvailable,
    magpieReason: payload.magpieReason ?? opts.magpieReason,
    magpieBaseUrl: payload.magpieBaseUrl ?? opts.magpieBaseUrl,
    probeMagpieFn: opts.probeMagpieFn,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  })

  // 1. Run 6 mandatory script-level local QC gates
  const scriptQc = runScriptPreflightQc({
    projectLock: lock,
    shots,
    knownAssetCodes,
    locksConfirmed: {
      assetLookLocked: Boolean(state.locks?.assetLookLocked),
      keyframeLocked: Boolean(state.locks?.keyframeLocked),
    },
    allowPaidFallback,
    magpieAvailable: magpieStatus.available,
  })

  // 2. Run ADU-P1-03 pure-data timeline preflight using real project fps (NEVER hardcoded 60fps!)
  const fps = Math.max(12, Math.min(120, Number(payload.fps || state.fps || 30)))
  let timelineClips
  if (Array.isArray(payload.timelineClips) && payload.timelineClips.length > 0) {
    timelineClips = payload.timelineClips
  } else {
    let cursorFrame = 0
    timelineClips = shots.map((sh, idx) => {
      const durSec = Number(sh.durationSec)
      const durFrames = Number.isFinite(durSec) && durSec > 0 ? Math.max(1, Math.round(durSec * fps)) : 0
      const startFrame = Number.isFinite(Number(sh.startFrame)) ? Number(sh.startFrame) : cursorFrame
      const endFrame = Number.isFinite(Number(sh.endFrame)) ? Number(sh.endFrame) : startFrame + durFrames
      cursorFrame = Math.max(cursorFrame, endFrame)
      return {
        id: sh.shotId || `SH${String(idx + 1).padStart(2, '0')}`,
        trackId: sh.trackId || 'main',
        startFrame,
        endFrame,
        assetId: (sh.assetRefs || [])[0] || '',
        ...(sh.dhash !== undefined ? { dhash: sh.dhash } : {}),
      }
    })
  }
  const totalFrames = Number.isFinite(Number(payload.totalFrames))
    ? Number(payload.totalFrames)
    : timelineClips.reduce((mx, c) => Math.max(mx, Number(c.endFrame) || 0), 0) || fps

  const timelinePreflight = runTimelinePreflight(
    {
      fps,
      totalFrames,
      allowGaps: Boolean(payload.allowGaps),
      clips: timelineClips,
    },
    payload.preflightThresholds || {},
  )

  // 3. Staging 180° axis verification
  const axisValidation = validateStaging180Rule(state.stagingPlans || [], shots)

  // 4. Visual-conditioned I2V motion prompts (Step 7 接通真 LLM + 静态外貌堆砌合同拦截 + 自动返修)
  let motionPrompts = []
  let motionStepExecution = null
  let motionContractReport = null

  const existingMotionMap = new Map(
    (Array.isArray(state.motionPrompts) ? state.motionPrompts : []).map((m) => [String(m.shotId), m]),
  )
  const canReuseExisting =
    reuseExistingMotionPrompts &&
    shots.length > 0 &&
    shots.every((sh) => existingMotionMap.has(String(sh.shotId)))

  if (canReuseExisting) {
    motionPrompts = shots.map((sh) => existingMotionMap.get(String(sh.shotId)))
  } else if (shots.length > 0 && scriptQc.ok) {
    const llmPlan = await resolveStepLlmPlan('step7_motion_prompts', state, payload, opts)
    if (llmPlan.mode === 'real_llm') {
      const systemPrompt = getDirectorSystemPrompt({
        step: 'step7_motion_prompts',
        preset: lock.preset,
        adaptMode: lock.adaptMode,
        projectLock: lock,
        customOverrides: getEffectiveCustomTemplates(state, payload),
      })
      const userPrompt = JSON.stringify(
        {
          task: '请为以下全部分镜编写 Step 7 纯净的 I2V 视觉条件动态提示词 JSON 数组（严禁堆砌长篇静态外貌/衣饰描写，只写主体微表情动作轨+运镜+光影物理动态+尾帧衔接）',
          projectLock: lock,
          stagingPlans: state.stagingPlans,
          shots: shots.map((sh) => ({
            shotId: sh.shotId,
            sceneId: sh.sceneId,
            durationSec: sh.durationSec,
            cameraMotion: sh.cameraMotion,
            actionSummary: sh.actionSummary,
            dialogue: sh.dialogue,
            needEndFrame: Boolean(sh.lastFramePath || sh.needEndFrame),
            useV2vRef: Boolean(sh.useV2vRef || sh.referenceVideoPath),
          })),
        },
        null,
        2,
      )
      const llmRes = await runLlmWithContractRepair({
        step: 'step7_motion_prompts',
        systemPrompt,
        userPrompt,
        callLlmChatFn: llmPlan.callLlmChatFn,
        validateContext: {
          projectLock: lock,
          shots,
        },
        maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
        signal: opts.signal,
        extraCallArgs: { projectLock: lock, shots },
      })
      motionPrompts = llmRes.normalizedData || llmRes.data
      motionContractReport = llmRes.validation
      motionStepExecution = {
        step: 'step7_motion_prompts',
        action: 'run_preflight_qc',
        executionMode: 'real_llm',
        model: llmRes.model,
        endpoint: llmRes.endpoint,
        computeTrack: llmRes.computeTrack,
        paidFallbackUsed: llmRes.paidFallbackUsed,
        repairAttempts: llmRes.repairAttempts,
        contractOk: llmRes.validation.ok,
        contractErrorCount: llmRes.validation.errorCount,
        contractWarningCount: llmRes.validation.warningCount,
        thinkingDowngraded: llmRes.thinkingDowngraded,
      }
    } else {
      motionPrompts = shots.map((sh) => {
        const staging = (state.stagingPlans || []).find((p) => p.sceneId === sh.sceneId)
        return {
          shotId: sh.shotId,
          motionPrompt: buildVisualConditionedMotionPrompt(sh, lock, staging),
          cameraMotion: sh.cameraMotion || '',
          durationSec: Number(sh.durationSec || 0),
          useLastFrame: Boolean(sh.lastFramePath || sh.needEndFrame),
          useV2vRef: Boolean(sh.useV2vRef || sh.referenceVideoPath),
        }
      })
      motionContractReport = validateStepOutput('step7_motion_prompts', motionPrompts, { projectLock: lock, shots })
      motionStepExecution = {
        step: 'step7_motion_prompts',
        action: 'run_preflight_qc',
        executionMode: 'offline_fallback',
        fallbackReason: llmPlan.reason,
        contractOk: motionContractReport.ok,
        contractErrorCount: motionContractReport.errorCount,
        contractWarningCount: motionContractReport.warningCount,
      }
    }
  } else {
    motionPrompts = shots.map((sh) => {
      const staging = (state.stagingPlans || []).find((p) => p.sceneId === sh.sceneId)
      return {
        shotId: sh.shotId,
        motionPrompt: buildVisualConditionedMotionPrompt(sh, lock, staging),
        cameraMotion: sh.cameraMotion || '',
        durationSec: Number(sh.durationSec || 0),
        useLastFrame: Boolean(sh.lastFramePath || sh.needEndFrame),
        useV2vRef: Boolean(sh.useV2vRef || sh.referenceVideoPath),
      }
    })
    motionStepExecution = {
      step: 'step7_motion_prompts',
      action: 'run_preflight_qc',
      executionMode: 'offline_fallback',
      fallbackReason: scriptQc.ok ? 'empty_shots' : 'qc_blocked_before_llm',
      contractOk: scriptQc.ok,
    }
  }

  const timelineErrors = (timelinePreflight.issues || [])
    .filter((i) => i.severity === 'error')
    .map((i) => ({ code: `TIMELINE_${String(i.ruleId || 'ERROR').toUpperCase().replace(/-/g, '_')}`, shotId: i.clipIds?.[0] || '', message: i.message }))
  const timelineWarnings = (timelinePreflight.issues || [])
    .filter((i) => i.severity === 'warning')
    .map((i) => ({ code: `TIMELINE_${String(i.ruleId || 'WARN').toUpperCase().replace(/-/g, '_')}`, shotId: i.clipIds?.[0] || '', message: i.message }))

  const allErrors = [...scriptQc.errors, ...timelineErrors]
  const allWarnings = [
    ...scriptQc.warnings,
    ...timelineWarnings,
    ...axisValidation.issues.map((x) => ({ code: 'STAGING_AXIS_WARNING', shotId: x.shotId, message: x.message })),
  ]

  const qcReport = {
    ok: allErrors.length === 0,
    status: allErrors.length > 0 ? 'fail' : allWarnings.length > 0 ? 'pass_with_warnings' : 'pass',
    errorCount: allErrors.length,
    warningCount: allWarnings.length,
    errors: allErrors,
    warnings: allWarnings,
    scriptQc,
    timelinePreflight,
    axisValidation,
    magpieStatus,
    allowPaidFallback,
    checkedAt: new Date().toISOString(),
  }

  return { qcReport, motionPrompts, magpieStatus, allowPaidFallback, motionStepExecution, motionContractReport }
}

async function handleRunPreflightQc(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }
  const { qcReport, motionPrompts, motionStepExecution, motionContractReport } = await evaluatePreflightQc(state, payload, opts)
  const stepExecution = recordStepExecution(state, motionStepExecution || {
    step: 'step7_motion_prompts',
    action: 'run_preflight_qc',
    executionMode: 'offline_fallback',
    contractOk: qcReport.ok,
  })
  state.qcReport = qcReport
  state.motionPrompts = motionPrompts
  state.stage = 'run_preflight_qc'
  appendHistory(
    state,
    'run_preflight_qc',
    `ok=${qcReport.ok}, errors=${qcReport.errorCount}, warnings=${qcReport.warningCount}, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts}`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: qcReport.ok,
    blocked: !qcReport.ok,
    stepExecution,
    contractReport: motionContractReport,
    code: qcReport.ok
      ? 'OK'
      : qcReport.errors.some((e) => e.code === 'QC_PAID_FALLBACK_BLOCKED')
        ? 'PAID_FALLBACK_BLOCKED'
        : qcReport.errors[0]?.code || 'QC_FAILED',
    message: qcReport.ok
      ? `Step 7 本地 6 项稿件机检与时间线预检全部通过，视觉条件动态提示词已就绪（${stepExecution.executionMode === 'real_llm' ? `真实大模型/${stepExecution.repairAttempts}次返修` : '离线草稿'}）`
      : `Step 7 本地机检拦截 ${qcReport.errorCount} 项硬错误，已阻断收费生视频：${qcReport.errors.map((e) => e.code).join(', ')}`,
  })
}

function registerProducedAssetsToWorkbench(state, clips = []) {
  const projectDir = state.projectDir
  const lock = state.projectLock || buildProjectLock({})
  const fps = Math.max(12, Math.min(120, Number(state.fps || 30)))
  const dims = resolveVideoDimensions({ aspectRatio: lock.aspectRatio || '16:9', quality: '1080p' })

  // 1. Register assets into `<projectDir>/assets.json`
  const manifest = readAssets(projectDir)
  const existingByPath = new Map((manifest.items || []).map((it) => [it.path, it]))
  const pushAsset = (entry) => {
    if (!entry?.path || existingByPath.has(entry.path)) return
    manifest.items.push(entry)
    existingByPath.set(entry.path, entry)
  }

  for (const clip of clips) {
    pushAsset({
      id: `story-clip-${clip.shotId.toLowerCase()}`,
      type: 'video',
      role: 'footage',
      name: `${clip.shotId} (${clip.sceneId})`,
      originalName: basename(clip.videoPath),
      path: clip.relPath,
      durationSec: clip.durationSec,
      width: dims.width,
      height: dims.height,
      source: `story-pipeline:${clip.computeTrack}`,
      shotId: clip.shotId,
      assetRefs: clip.assetRefs || [],
      importedAt: new Date().toISOString(),
    })
  }

  for (const asset of state.assets || []) {
    if (!asset.lockedPrimaryImage) continue
    pushAsset({
      id: `story-look-${asset.id}`,
      type: 'image',
      role: 'visual',
      name: `${asset.code} ${asset.name}`,
      originalName: basename(asset.lockedPrimaryImage),
      path: asset.lockedPrimaryImage,
      source: 'story-asset-bank',
      assetCode: asset.code,
      importedAt: new Date().toISOString(),
    })
  }

  let bgmRelPath = ''
  if (state.musicPlan?.audioFilePath && existsSync(state.musicPlan.audioFilePath)) {
    const absAudio = resolve(state.musicPlan.audioFilePath)
    const rel = relative(projectDir, absAudio)
    if (!rel.startsWith('..') && !isAbsolute(rel)) {
      bgmRelPath = toPosixRel(rel)
    } else {
      const destDir = join(projectDir, 'assets', 'music')
      mkdirSync(destDir, { recursive: true })
      const destAbs = join(destDir, basename(absAudio))
      copyFileSync(absAudio, destAbs)
      bgmRelPath = toPosixRel(relative(projectDir, destAbs))
    }
    pushAsset({
      id: 'story-theme-bgm',
      type: 'audio',
      role: 'music',
      name: `${state.scriptPlan?.title || state.projectId} 主题曲`,
      originalName: basename(bgmRelPath),
      path: bgmRelPath,
      durationSec: state.musicPlan.durationSec || 30,
      source: 'story-pipeline:music',
      importedAt: new Date().toISOString(),
    })
  }
  writeAssets(projectDir, manifest)

  // 2. Write initial workbench timeline into `<projectDir>/script.json`
  let existingScript = null
  if (existsSync(join(projectDir, 'script.json'))) {
    try {
      existingScript = readScriptJson(projectDir).data
    } catch {}
  }

  let cursorFrame = 0
  const scenes = clips.map((clip, idx) => {
    const durSec = Math.max(1, Number(clip.durationSec || 4))
    const durFrames = Math.max(1, Math.round(durSec * fps))
    const startFrame = cursorFrame
    const endFrame = startFrame + durFrames
    cursorFrame = endFrame
    return {
      id: clip.shotId || `scene-${idx + 1}`,
      title: `${clip.shotId} · ${clip.sceneId}`,
      narration: clip.dialogue || clip.actionSummary || '',
      layout: 'media-split-motion',
      durationSec: durSec,
      durationInFrames: durFrames,
      startFrame,
      endFrame,
      startSec: Number((startFrame / fps).toFixed(3)),
      endSec: Number((endFrame / fps).toFixed(3)),
      cameraMotion: clip.cameraMotion || '',
      assetRefs: clip.assetRefs || [],
      motionPrompt: clip.motionPrompt || '',
      mediaType: 'video',
      mediaPath: clip.relPath,
      media: [
        {
          assetId: `story-clip-${clip.shotId.toLowerCase()}`,
          path: clip.relPath,
          type: 'video',
          source: `story-pipeline:${clip.computeTrack}`,
          width: dims.width,
          height: dims.height,
        },
      ],
    }
  })

  const totalFrames = cursorFrame
  const totalSec = Number((totalFrames / fps).toFixed(3))
  const nextScript = {
    ...(existingScript || {}),
    title: state.scriptPlan?.title || existingScript?.title || state.projectId,
    engine: existingScript?.engine || 'html',
    style: lock.styleAnchor?.id || existingScript?.style || 'cinematic',
    aspectRatio: lock.aspectRatio || '16:9',
    width: dims.width,
    height: dims.height,
    fps,
    totalDurationSec: totalSec,
    totalDurationInFrames: totalFrames,
    storyPipeline: {
      projectId: state.projectId,
      preset: lock.preset,
      adaptMode: lock.adaptMode,
      approvalMode: lock.approvalMode,
      targetVideoEngine: lock.targetVideoEngine,
      assemblyNotes: state.assemblyNotes || null,
      syncedAt: new Date().toISOString(),
    },
    ...(bgmRelPath
      ? {
          bgmMode: 'uploaded',
          bgm: {
            enabled: true,
            mode: 'uploaded',
            path: bgmRelPath,
            uploadedPath: bgmRelPath,
            bpm: state.musicPlan?.bpmHint || 96,
            beats: state.musicPlan?.beats || [],
          },
        }
      : {}),
    scenes,
  }
  writeScriptJson(projectDir, nextScript)

  return {
    scriptJsonPath: join(projectDir, 'script.json'),
    assetsJsonPath: join(projectDir, 'assets.json'),
    fps,
    width: dims.width,
    height: dims.height,
    totalDurationSec: totalSec,
    totalDurationInFrames: totalFrames,
    sceneCount: scenes.length,
    registeredAssetCount: manifest.items.length,
  }
}

async function handleGenVideosToTimeline(state, payload = {}, opts = {}) {
  if (!state.projectLock) {
    await handleInitLock(state, { preset: opts.preset || payload.preset, adaptMode: opts.adaptMode || payload.adaptMode, ...payload }, opts)
  }

  // Gate 1: Mandatory 6-rule local script QC + ADU-P1-03 timeline preflight before ANY video generation!
  const { qcReport, motionPrompts, magpieStatus } = await evaluatePreflightQc(state, payload, opts, {
    reuseExistingMotionPrompts: true,
  })
  state.qcReport = qcReport
  state.motionPrompts = motionPrompts

  if (!qcReport.ok) {
    const hasPaidBlock = qcReport.errors.some((e) => e.code === 'QC_PAID_FALLBACK_BLOCKED')
    const hasLockBypass = qcReport.errors.some((e) => e.code === 'QC_LOCK_BYPASSED')
    if (hasLockBypass && state.projectLock.approvalMode === 'three_stage_customer_lock') {
      state.waitingCustomerLock = true
      state.lockStage = !state.locks.assetLookLocked ? STORY_LOCK_STAGES.ASSET_LOOK_LOCK : STORY_LOCK_STAGES.KEYFRAME_LOCK
    }
    const costSummary = summarizeProjectCost(state.projectId, { projectDir: state.projectDir })
    state.costSummary = costSummary
    appendHistory(state, 'gen_videos_to_timeline:blocked', qcReport.errors.map((e) => e.code).join(','))
    saveStoryPipelineState(state.projectDir, state)

    return buildPublicPipelineResult(state, {
      ok: false,
      blocked: true,
      code: hasPaidBlock ? 'PAID_FALLBACK_BLOCKED' : qcReport.errors[0]?.code || 'QC_BLOCKED',
      message: hasPaidBlock
        ? '【防静默扣费硬熔断】本机 Magpie 不可用且未显式允许付费回退，已阻断 Step 8 生视频'
        : `Step 8 生视频前机检未通过（${qcReport.errorCount} 项错误），已拦截零扣费：${qcReport.errors.map((e) => `${e.code}:${e.message}`).join('；')}`,
    })
  }

  // Gate 2: Explicit dual-key circuit breaker via cloud-media.js `guardPaidFallback`
  const guard = await guardPaidFallback({
    allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
    allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
    magpieAvailable: magpieStatus.available,
    magpieBaseUrl: payload.magpieBaseUrl ?? opts.magpieBaseUrl,
    targetProvider: payload.providerOverride?.providerId || state.projectLock.targetVideoEngine,
    signal: opts.signal,
  })

  const videoCap = getVideoProviderCapability(
    payload.providerOverride || state.projectLock.targetVideoEngine,
    payload.providerOverride?.protocol || '',
    payload.providerOverride?.model || '',
  )
  const shots = Array.isArray(state.shots) ? state.shots : []
  const wantCloud = Boolean(payload.useCloudMedia === true || payload.providerOverride || opts.generateCloudMediaFn)
  const vidDir = join(state.projectDir, 'assets', 'videos')
  mkdirSync(vidDir, { recursive: true })

  const clips = []
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i]
    const motionObj = motionPrompts.find((m) => m.shotId === sh.shotId) || {
      motionPrompt: buildVisualConditionedMotionPrompt(sh, state.projectLock),
    }
    if ((sh.useV2vRef || sh.referenceVideoPath) && !videoCap.supportsReferenceVideo) {
      throw new UnsupportedV2vEngineError(
        `镜头 ${sh.shotId} 请求 V2V 参考视频，但引擎 ${state.projectLock.targetVideoEngine} 不支持 V2V，已拦截`,
        { providerId: state.projectLock.targetVideoEngine, capabilities: videoCap },
      )
    }

    let videoAbsPath = ''
    let ledgerJobId = ''
    let computeTrack = guard.track

    if (wantCloud) {
      const genFn = typeof opts.generateCloudMediaFn === 'function' ? opts.generateCloudMediaFn : generateCloudMediaAsset
      const res = await genFn({
        projectDir: state.projectDir,
        projectId: state.projectId,
        category: 'video',
        prompt: motionObj.motionPrompt,
        firstFramePath: sh.firstFramePath || '',
        lastFramePath: sh.lastFramePath || '',
        referenceVideoPath: sh.referenceVideoPath || '',
        durationSec: Number(sh.durationSec || 5),
        aspectRatio: state.projectLock.aspectRatio,
        sceneId: sh.shotId,
        allowPaidFallback: payload.allowPaidFallback ?? opts.allowPaidFallback,
        allow_paid_fallback: payload.allow_paid_fallback ?? opts.allow_paid_fallback,
        magpieAvailable: magpieStatus.available,
        magpieBaseUrl: payload.magpieBaseUrl ?? opts.magpieBaseUrl,
        probeMagpieFn: opts.probeMagpieFn,
        fetchImpl: opts.fetchImpl,
        providerOverride: payload.providerOverride,
        stageOnly: false,
        autoBindToScript: false,
        signal: opts.signal,
      })
      const vidOut = res?.absolutePath || res?.path || ''
      if (vidOut) videoAbsPath = isAbsolute(vidOut) ? vidOut : join(state.projectDir, vidOut)
      ledgerJobId = res?.ledger?.jobId || ''
      computeTrack = res?.computeTrack || guard.track
    } else {
      // Offline / local mock clip materialization + ledger recording (for cost summary consistency)
      const fileName = `story-${sh.shotId.toLowerCase()}.mp4`
      videoAbsPath = join(vidDir, fileName)
      writeFileSync(videoAbsPath, OFFLINE_MP4_STUB)
      const relPath = toPosixRel(relative(state.projectDir, videoAbsPath))
      const isPaid = guard.usedPaidFallback === true
      const job = createLedgerJob(state.projectDir, {
        projectId: state.projectId,
        provider: isPaid ? `heyang-compute-video` : `local-magpie-video`,
        protocol: 'openai-video',
        category: 'video',
        kind: 'video',
        model: state.projectLock.targetVideoEngine,
        durationSec: Number(sh.durationSec || 5),
        track: computeTrack,
        paid: isPaid,
        sceneId: sh.shotId,
        promptPreview: motionObj.motionPrompt.slice(0, 120),
      })
      if (job?.id) {
        updateLedgerJob(state.projectDir, job.id, {
          status: LEDGER_STATUS.COMPLETED,
          resultPaths: [relPath],
          delivered: true,
          completedAt: new Date().toISOString(),
        })
        ledgerJobId = job.id
      }
    }

    const relPath = toPosixRel(relative(state.projectDir, videoAbsPath))
    clips.push({
      shotId: sh.shotId,
      sceneId: sh.sceneId,
      durationSec: Number(sh.durationSec || 5),
      cameraMotion: sh.cameraMotion || '',
      dialogue: sh.dialogue || '',
      actionSummary: sh.actionSummary || '',
      assetRefs: sh.assetRefs || [],
      motionPrompt: motionObj.motionPrompt,
      firstFramePath: sh.firstFramePath || '',
      lastFramePath: sh.lastFramePath || '',
      videoPath: videoAbsPath,
      relPath,
      computeTrack,
      ledgerJobId,
    })
  }

  // Step 8 成片时间轴粗剪编排建议（接通真 LLM + 合同校验 + 自动返修，离线显式标 offline_fallback）
  let assemblyNotes = null
  let stepExecution = null
  let contractReport = null
  const llmPlan = await resolveStepLlmPlan('step8_assembly_notes', state, payload, opts)
  if (llmPlan.mode === 'real_llm') {
    const systemPrompt = getDirectorSystemPrompt({
      step: 'step8_assembly_notes',
      preset: state.projectLock.preset,
      adaptMode: state.projectLock.adaptMode,
      projectLock: state.projectLock,
      customOverrides: getEffectiveCustomTemplates(state, payload),
    })
    const userPrompt = JSON.stringify(
      {
        task: '请汇总全片片段与音乐节拍表，生成 Step 8 成片时间轴编排与音频母带指导 JSON（pacingSummary, audioPolicy, transitions, editNotes）',
        projectLock: state.projectLock,
        musicPlan: state.musicPlan
          ? { bpmHint: state.musicPlan.bpmHint, durationSec: state.musicPlan.durationSec, beatSegments: state.musicPlan.beatSegments }
          : null,
        clips: clips.map((c) => ({
          shotId: c.shotId,
          sceneId: c.sceneId,
          durationSec: c.durationSec,
          cameraMotion: c.cameraMotion,
        })),
      },
      null,
      2,
    )
    const llmRes = await runLlmWithContractRepair({
      step: 'step8_assembly_notes',
      systemPrompt,
      userPrompt,
      callLlmChatFn: llmPlan.callLlmChatFn,
      validateContext: { projectLock: state.projectLock },
      maxRepairs: payload.maxRepairs ?? opts.maxRepairs ?? 2,
      signal: opts.signal,
      extraCallArgs: { projectLock: state.projectLock, clips },
    })
    assemblyNotes = llmRes.normalizedData || llmRes.data
    contractReport = llmRes.validation
    stepExecution = recordStepExecution(state, {
      step: 'step8_assembly_notes',
      action: 'gen_videos_to_timeline',
      executionMode: 'real_llm',
      model: llmRes.model,
      endpoint: llmRes.endpoint,
      computeTrack: llmRes.computeTrack,
      paidFallbackUsed: llmRes.paidFallbackUsed,
      repairAttempts: llmRes.repairAttempts,
      contractOk: llmRes.validation.ok,
      contractErrorCount: llmRes.validation.errorCount,
      contractWarningCount: llmRes.validation.warningCount,
      thinkingDowngraded: llmRes.thinkingDowngraded,
    })
  } else {
    assemblyNotes = {
      pacingSummary: `全片共 ${clips.length} 镜，沿音乐节拍递进剪辑，首尾相接无黑帧。`,
      audioPolicy: {
        nativeVideoAudio: 'drop_native_audio',
        masterLoudnessLufs: -14.0,
        bgmDuckingDb: -6,
        musicSyncNotes: '以 Step 2 锁定主题曲作为唯一主音乐轨，静音 AI 生视频自带杂音。',
      },
      transitions: clips.slice(0, -1).map((c, idx) => ({
        fromShotId: c.shotId,
        toShotId: clips[idx + 1].shotId,
        type: state.projectLock.preset === STORY_PRESETS.WEDDING_FILM ? 'cross_dissolve' : 'hard_cut_on_beat',
        durationSec: state.projectLock.preset === STORY_PRESETS.WEDDING_FILM ? 0.35 : 0,
        beatAligned: true,
      })),
      editNotes: [
        '已完成 ADU-P1-03 渲染前时间线预检与 6 项稿件机检门禁',
        '保留片尾情绪定格与音频平滑淡出，可直接进入工坊音频母带与成片渲染',
      ],
    }
    contractReport = validateStepOutput('step8_assembly_notes', assemblyNotes, { projectLock: state.projectLock })
    stepExecution = recordStepExecution(state, {
      step: 'step8_assembly_notes',
      action: 'gen_videos_to_timeline',
      executionMode: 'offline_fallback',
      fallbackReason: llmPlan.reason,
      contractOk: contractReport.ok,
      contractErrorCount: contractReport.errorCount,
      contractWarningCount: contractReport.warningCount,
    })
  }

  state.assemblyNotes = assemblyNotes
  const timelineSummary = registerProducedAssetsToWorkbench(state, clips)
  const costSummary = summarizeProjectCost(state.projectId, { projectDir: state.projectDir })

  state.clips = clips
  state.timelineSummary = timelineSummary
  state.costSummary = costSummary
  state.waitingCustomerLock = false
  state.lockStage = ''
  state.stage = 'gen_videos_to_timeline'
  appendHistory(
    state,
    'gen_videos_to_timeline',
    `clips=${clips.length}, totalCostCny=${costSummary.totalCostCny}, mode=${stepExecution.executionMode}, repairs=${stepExecution.repairAttempts}`,
  )
  saveStoryPipelineState(state.projectDir, state)

  return buildPublicPipelineResult(state, {
    ok: true,
    stepExecution,
    contractReport,
    message: `已完成 Step 8 生视频、工坊素材池登记与初始时间轴入库（${clips.length} 镜，单单云端成本 ¥${costSummary.totalCostCny}）`,
  })
}

// ---------------------------------------------------------------------------
// Unified Pipeline Action Dispatcher (`runStoryPipelineAction`)
// ---------------------------------------------------------------------------

export async function runStoryPipelineAction({
  action,
  projectId = '',
  projectDir = '',
  workspaceDir = '',
  preset = '',
  adaptMode = '',
  payload = {},
  useLlm,
  offlineDeterministic,
  requireRealLlm,
  maxRepairs,
  llmModel = '',
  cloudConfig = null,
  llmConfig = null,
  enableThinking = false,
  allowPaidFallback,
  allow_paid_fallback,
  magpieAvailable,
  magpieBaseUrl,
  probeMagpieFn,
  fetchImpl,
  callLlmChatFn,
  generateCloudMediaFn,
  runCommandFn,
  signal,
} = {}) {
  const act = String(action || '').trim()
  if (!STORY_PIPELINE_ACTIONS.includes(act)) {
    const err = new Error(`不支持的制片编排 action: ${act || '(空)'}（支持: ${STORY_PIPELINE_ACTIONS.join(', ')}）`)
    err.code = 'BAD_REQUEST'
    err.status = 400
    throw err
  }

  const safePayload = payload && typeof payload === 'object' ? { ...payload } : {}
  if (allowPaidFallback !== undefined && safePayload.allowPaidFallback === undefined) {
    safePayload.allowPaidFallback = allowPaidFallback
  }
  if (allow_paid_fallback !== undefined && safePayload.allow_paid_fallback === undefined) {
    safePayload.allow_paid_fallback = allow_paid_fallback
  }
  if (preset && !safePayload.preset) safePayload.preset = preset
  if (adaptMode && !safePayload.adaptMode) safePayload.adaptMode = adaptMode
  if (useLlm !== undefined && safePayload.useLlm === undefined) safePayload.useLlm = useLlm
  if (offlineDeterministic !== undefined && safePayload.offlineDeterministic === undefined) {
    safePayload.offlineDeterministic = offlineDeterministic
  }
  if (requireRealLlm !== undefined && safePayload.requireRealLlm === undefined) {
    safePayload.requireRealLlm = requireRealLlm
  }
  if (maxRepairs !== undefined && safePayload.maxRepairs === undefined) safePayload.maxRepairs = maxRepairs

  const absDir = resolveStoryProjectDir({
    projectId: projectId || safePayload.projectId,
    projectDir: projectDir || safePayload.projectDir,
    workspaceDir,
  })
  const resolvedProjectId = String(projectId || safePayload.projectId || basename(absDir)).trim()
  const state = readStoryPipelineState(absDir, resolvedProjectId)
  state.projectId = resolvedProjectId

  const opts = {
    preset: preset || safePayload.preset,
    adaptMode: adaptMode || safePayload.adaptMode,
    useLlm,
    offlineDeterministic,
    requireRealLlm,
    maxRepairs,
    llmModel,
    cloudConfig,
    llmConfig,
    enableThinking,
    allowPaidFallback,
    allow_paid_fallback,
    magpieAvailable,
    magpieBaseUrl,
    probeMagpieFn,
    fetchImpl,
    callLlmChatFn,
    generateCloudMediaFn,
    runCommandFn,
    signal,
  }

  switch (act) {
    case 'init_lock':
      return await handleInitLock(state, safePayload, opts)
    case 'gen_script':
      return await handleGenScript(state, safePayload, opts)
    case 'gen_music':
      return await handleGenMusic(state, safePayload, opts)
    case 'extract_assets':
      return await handleExtractAssets(state, safePayload, opts)
    case 'gen_asset_images':
      return await handleGenAssetImages(state, safePayload, opts)
    case 'confirm_lock':
      return confirmStoryPipelineLock({
        projectDir: absDir,
        projectId: resolvedProjectId,
        lockStage: safePayload.lockStage || safePayload.stage || '',
        approvedBy: safePayload.approvedBy || 'customer_wechat',
        note: safePayload.note || '',
        retentionDays: safePayload.retentionDays || 14,
      })
    case 'gen_staging_storyboard':
      return await handleGenStagingStoryboard(state, safePayload, opts)
    case 'gen_keyframes':
      return await handleGenKeyframes(state, safePayload, opts)
    case 'run_preflight_qc':
      return await handleRunPreflightQc(state, safePayload, opts)
    case 'gen_videos_to_timeline':
      return await handleGenVideosToTimeline(state, safePayload, opts)
    default: {
      const err = new Error(`未知 action: ${act}`)
      err.code = 'BAD_REQUEST'
      err.status = 400
      throw err
    }
  }
}

export {
  COMIC_ADAPT_MODES,
  confirmStoryPipelineLock as confirmLock,
  getDirectorSystemPrompt,
  normalizeComicAdaptMode,
  PaidFallbackBlockedError,
  runLlmWithContractRepair,
  StepContractValidationError,
  STORY_PRESETS,
  STYLE_ANCHORS,
  UnsupportedV2vEngineError,
  validateStepOutput,
  VIDEO_ENGINE_CAPABILITIES,
  getWorkbenchTmpDir,
  resolveAllowPaidFallback,
  summarizeProjectCost,
  withWorkbenchTmpEnv,
}
