import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { createAbortError, resolveBinaries, runCommandRedirected } from '../shared/index.js'

const DIGEST_CHUNK_BYTES = 1024 * 1024

const NON_VISUAL_SCRIPT_KEYS = new Set([
  'scenes',
  'updatedAt',
  'createdAt',
  'history',
  'qa',
  'qaReport',
  'lastRender',
  'tasks',
  'cost',
  'billing',
  'voiceCatalog',
  'bgm',
  '__meta',
])

const NON_VISUAL_SCENE_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'audioFile',
  'masteredAudioFile',
  'voiceId',
  'voiceName',
  'voiceLeadSec',
  'voiceSpeed',
  'ttsMeta',
  'asr',
  '_cache',
])

export function sha256Hex(input) {
  return createHash('sha256').update(input).digest('hex')
}

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value === undefined ? null : value)
}

/**
 * Streaming full-content SHA-256 digest (16-hex prefix) safe for arbitrarily large media assets.
 */
export function computeFileDigest(absPath) {
  if (!absPath || !existsSync(absPath)) return 'missing'
  let st
  try {
    st = statSync(absPath)
  } catch {
    return 'missing'
  }
  if (st.isDirectory()) return 'missing'
  const h = createHash('sha256')
  h.update(`${st.size}:`)
  const fd = openSync(absPath, 'r')
  try {
    const buf = Buffer.allocUnsafe(Math.min(DIGEST_CHUNK_BYTES, Math.max(65536, st.size || 65536)))
    let bytesRead = 0
    while ((bytesRead = readSync(fd, buf, 0, buf.length, null)) > 0) {
      h.update(buf.subarray(0, bytesRead))
    }
  } finally {
    closeSync(fd)
  }
  return h.digest('hex').slice(0, 16)
}

/**
 * Hash HTML presentation code stripping volatile script JSON metadata (`updatedAt`, timestamps)
 * so unchanged visual/JS code + unchanged scene inputs produce identical cache keys across saves.
 */
function computeHtmlVisualCodeDigest(htmlPath) {
  if (!existsSync(htmlPath)) return 'no-html'
  const raw = readFileSync(htmlPath, 'utf8')
  const stripped = raw.replace(
    /(<script\s+id=["']dsh-script-data["'][^>]*>)[\s\S]*?(<\/script>)/i,
    '$1/*script-data-stripped*/$2',
  )
  return sha256Hex(stripped).slice(0, 16)
}

function normalizeNumberArray(arr) {
  if (!Array.isArray(arr)) return []
  return arr.map((v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return Number(v.toFixed(6))
    if (v && typeof v === 'object') return v
    const n = Number(v)
    return Number.isFinite(n) ? Number(n.toFixed(6)) : v
  })
}

function extractVisualBgmState(script) {
  const bgm = script?.bgm && typeof script.bgm === 'object' ? script.bgm : {}
  return {
    bpm: Number.isFinite(Number(bgm.bpm)) ? Number(bgm.bpm) : null,
    tempo: bgm.tempo ?? null,
    offsetSec: Number.isFinite(Number(bgm.offsetSec)) ? Number(bgm.offsetSec) : null,
    beats: normalizeNumberArray(bgm.beats ?? script?.bgmBeats ?? script?.beats),
    downbeats: normalizeNumberArray(bgm.downbeats),
    drops: normalizeNumberArray(bgm.drops),
    beatGrid: normalizeNumberArray(bgm.beatGrid),
    sections: Array.isArray(bgm.sections) ? bgm.sections : [],
    energyCurve: normalizeNumberArray(bgm.energyCurve),
  }
}

function extractVisualObject(obj, excludedKeys) {
  if (!obj || typeof obj !== 'object') return {}
  const out = {}
  for (const key of Object.keys(obj).sort()) {
    if (excludedKeys.has(key)) continue
    out[key] = obj[key]
  }
  return out
}

/**
 * Compute deterministic SHA-256 segment fingerprint for one scene:
 * full `bgmBeats` timing arrays + all global & per-scene visual fields + referenced asset file digests + HTML digest.
 */
export function computeSceneSegmentKey({ projectDir, script, scene, sceneIndex = 0, renderWidth = 0, renderHeight = 0 }) {
  const absDir = resolve(projectDir)
  const htmlPath = join(absDir, 'index.html')
  const mediaRefs = [
    ...(Array.isArray(scene?.media) ? scene.media : []),
    ...(Array.isArray(scene?.poolMedia) ? scene.poolMedia : []),
  ]
  const mediaDigests = mediaRefs.map((m) => {
    const p = String(m?.path || '').trim()
    if (!p) return 'empty'
    const abs = isAbsolute(p) ? p : resolve(absDir, p)
    return `${p}:${computeFileDigest(abs)}`
  })
  const extraPaths = [
    scene?.backgroundImage,
    scene?.bgImage,
    scene?.posterPath,
    scene?.imagePath,
    script?.watermark?.path,
    script?.brandKit?.logoPath,
  ].filter((p) => typeof p === 'string' && p.trim())
  const extraAssetDigests = extraPaths.map((p) => {
    const clean = p.trim()
    const abs = isAbsolute(clean) ? clean : resolve(absDir, clean)
    return `${clean}:${computeFileDigest(abs)}`
  })

  const activeAvatar = scene?.avatarClip?.path ? scene.avatarClip : (script?.avatarClip?.path ? script.avatarClip : null)
  const avatarLayout = scene?.avatarLayout || activeAvatar?.layout || script?.avatarLayout || ''
  const avatarDigest = activeAvatar?.path
    ? `${activeAvatar.path}:${avatarLayout}:${computeFileDigest(isAbsolute(activeAvatar.path) ? activeAvatar.path : resolve(absDir, activeAvatar.path))}`
    : `none:${avatarLayout}`

  const bgmVisual = extractVisualBgmState(script)
  const globalVisual = extractVisualObject(script, NON_VISUAL_SCRIPT_KEYS)
  const sceneVisual = extractVisualObject(scene, NON_VISUAL_SCENE_KEYS)

  const payload = {
    schemaVersion: 2,
    canvas: {
      width: Number(renderWidth) || Number(script?.width) || 1920,
      height: Number(renderHeight) || Number(script?.height) || 1080,
      fps: Number(script?.fps) || 30,
      targetPlatform: script?.targetPlatform || 'universal',
      style: script?.style || 'tech',
      theme: script?.theme || null,
      aiBadge: script?.aiBadge ?? true,
      bgmBeats: bgmVisual.beats,
      bgmVisual,
      avatarDigest,
      globalVisual,
    },
    codeDigest: computeHtmlVisualCodeDigest(htmlPath),
    fontDigest: computeFileDigest(join(absDir, 'fonts', 'NotoSansSC-VF.woff2')),
    scene: {
      id: scene?.id || `scene-${sceneIndex + 1}`,
      index: sceneIndex,
      startFrame: Number(scene?.startFrame || 0),
      durationInFrames: Number(scene?.durationInFrames || 90),
      totalDurationInFrames: Number(script?.totalDurationInFrames || 0),
      ...sceneVisual,
    },
    mediaDigests,
    extraAssetDigests,
  }

  return `${scene?.id || `s${sceneIndex}`}_${sha256Hex(stableStringify(payload)).slice(0, 20)}`
}

/**
 * Verify a cached or newly rendered silent scene segment MP4:
 * checks file size (>2048B), ffprobe video stream presence, exact frame count, dimensions, and full decode integrity.
 */
export async function verifyCachedSegmentMp4({
  mp4Path,
  expectedFrames = 0,
  expectedWidth = 0,
  expectedHeight = 0,
  ffmpeg,
  ffprobe,
  signal,
} = {}) {
  if (!mp4Path || !existsSync(mp4Path)) {
    return { ok: false, reason: 'missing', frames: 0, width: 0, height: 0, durationSec: 0, sizeBytes: 0 }
  }
  let sizeBytes = 0
  try {
    sizeBytes = statSync(mp4Path).size
  } catch {
    return { ok: false, reason: 'stat_failed', frames: 0, width: 0, height: 0, durationSec: 0, sizeBytes: 0 }
  }
  if (sizeBytes <= 2048) {
    return { ok: false, reason: 'file_too_small', frames: 0, width: 0, height: 0, durationSec: 0, sizeBytes }
  }

  const bins = (!ffmpeg || !ffprobe) ? resolveBinaries() : {}
  const ffprobeBin = ffprobe || bins.ffprobe
  const ffmpegBin = ffmpeg || bins.ffmpeg

  const probeRes = await runCommandRedirected(
    ffprobeBin,
    [
      '-v', 'error',
      '-count_packets',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_packets,nb_frames,duration:format=duration',
      '-of', 'json',
      mp4Path,
    ],
    { timeoutMs: 30_000, signal },
  )
  if (probeRes.code !== 0) {
    return {
      ok: false,
      reason: 'ffprobe_failed',
      detail: String(probeRes.stderr || '').trim().slice(0, 240),
      frames: 0,
      width: 0,
      height: 0,
      durationSec: 0,
      sizeBytes,
    }
  }

  let parsed = {}
  try {
    parsed = JSON.parse(probeRes.stdout || '{}')
  } catch {
    return { ok: false, reason: 'ffprobe_invalid_json', frames: 0, width: 0, height: 0, durationSec: 0, sizeBytes }
  }
  const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video')
  if (!vStream || !vStream.codec_name) {
    return { ok: false, reason: 'no_video_stream', frames: 0, width: 0, height: 0, durationSec: 0, sizeBytes }
  }

  const frames = Number(vStream.nb_read_packets || vStream.nb_frames || 0)
  const width = Number(vStream.width || 0)
  const height = Number(vStream.height || 0)
  const durationSec = Number(Number(vStream.duration || parsed.format?.duration || 0).toFixed(4))

  if (!(frames > 0)) {
    return { ok: false, reason: 'zero_frames', frames, width, height, durationSec, sizeBytes }
  }
  if (expectedFrames > 0 && frames !== expectedFrames) {
    return {
      ok: false,
      reason: 'frame_count_mismatch',
      detail: `expected ${expectedFrames} frames, got ${frames}`,
      expectedFrames,
      frames,
      width,
      height,
      durationSec,
      sizeBytes,
    }
  }
  if (expectedWidth > 0 && expectedHeight > 0 && (width !== expectedWidth || height !== expectedHeight)) {
    return {
      ok: false,
      reason: 'dimension_mismatch',
      detail: `expected ${expectedWidth}x${expectedHeight}, got ${width}x${height}`,
      frames,
      width,
      height,
      durationSec,
      sizeBytes,
    }
  }

  // Decode integrity pass: fails immediately on truncated or corrupted bitstreams
  const decRes = await runCommandRedirected(
    ffmpegBin,
    ['-hide_banner', '-v', 'error', '-xerror', '-i', mp4Path, '-map', '0:v:0', '-f', 'null', '-'],
    { timeoutMs: 45_000, signal },
  )
  if (decRes.code !== 0) {
    return {
      ok: false,
      reason: 'decode_error',
      detail: String(decRes.stderr || '').trim().slice(0, 240),
      frames,
      width,
      height,
      durationSec,
      sizeBytes,
    }
  }

  return { ok: true, reason: 'ok', frames, width, height, durationSec, sizeBytes }
}

/**
 * Verify final muxed MP4 against expected total frame count, expected duration, and A/V duration drift.
 */
export async function verifyMuxedOutput({
  mp4Path,
  expectedFrames,
  fps = 30,
  maxDriftSec,
  ffprobe,
  signal,
} = {}) {
  const safeFps = Math.max(1, Number(fps) || 30)
  const expectedTotal = Math.max(0, Math.round(Number(expectedFrames) || 0))
  const expectedDurationSec = Number((expectedTotal / safeFps).toFixed(4))
  const driftLimitSec =
    Number.isFinite(Number(maxDriftSec)) && Number(maxDriftSec) > 0
      ? Number(maxDriftSec)
      : Math.max(0.15, Number((2 / safeFps).toFixed(4)))

  if (!mp4Path || !existsSync(mp4Path)) {
    return {
      ok: false,
      expectedFrames: expectedTotal,
      actualFrames: 0,
      expectedDurationSec,
      videoDurationSec: 0,
      audioDurationSec: 0,
      avDriftSec: expectedDurationSec,
      videoDurationDriftSec: expectedDurationSec,
      maxDriftSec: driftLimitSec,
      errors: ['最终混流 MP4 文件不存在'],
    }
  }

  const ffprobeBin = ffprobe || resolveBinaries().ffprobe
  const probeRes = await runCommandRedirected(
    ffprobeBin,
    [
      '-v', 'error',
      '-count_packets',
      '-show_entries', 'stream=codec_type,codec_name,width,height,nb_read_packets,nb_frames,duration,avg_frame_rate:format=duration',
      '-of', 'json',
      mp4Path,
    ],
    { timeoutMs: 45_000, signal },
  )
  if (probeRes.code !== 0) {
    return {
      ok: false,
      expectedFrames: expectedTotal,
      actualFrames: 0,
      expectedDurationSec,
      videoDurationSec: 0,
      audioDurationSec: 0,
      avDriftSec: expectedDurationSec,
      videoDurationDriftSec: expectedDurationSec,
      maxDriftSec: driftLimitSec,
      errors: [`ffprobe 校验最终成片失败: ${String(probeRes.stderr || '').trim().slice(0, 240)}`],
    }
  }

  let parsed = {}
  try {
    parsed = JSON.parse(probeRes.stdout || '{}')
  } catch {
    parsed = {}
  }
  const streams = Array.isArray(parsed.streams) ? parsed.streams : []
  const vStream = streams.find((s) => s.codec_type === 'video') || {}
  const aStream = streams.find((s) => s.codec_type === 'audio') || {}

  const actualFrames = Number(vStream.nb_read_packets || vStream.nb_frames || 0)
  const videoDurationSec = Number(Number(vStream.duration || 0).toFixed(4))
  const audioDurationSec = Number(Number(aStream.duration || 0).toFixed(4))
  const avDriftSec = Number(Math.abs(videoDurationSec - audioDurationSec).toFixed(4))
  const videoDurationDriftSec = Number(Math.abs(videoDurationSec - expectedDurationSec).toFixed(4))

  const errors = []
  if (!vStream.codec_name) errors.push('最终成片缺少视频流')
  if (!aStream.codec_name) errors.push('最终成片缺少音频流')
  if (expectedTotal > 0 && actualFrames !== expectedTotal) {
    errors.push(`总帧数不匹配：期望 ${expectedTotal} 帧，实际 ${actualFrames} 帧`)
  }
  if (!(videoDurationSec > 0)) {
    errors.push('视频流时长无效 (<= 0s)')
  }
  if (!(audioDurationSec > 0)) {
    errors.push('音频流时长无效 (<= 0s)')
  }
  if (expectedTotal > 0 && videoDurationDriftSec > driftLimitSec) {
    errors.push(`视频时长偏离预期：实测 ${videoDurationSec}s vs 预期 ${expectedDurationSec}s (Δ=${videoDurationDriftSec}s > ${driftLimitSec}s)`)
  }
  if (videoDurationSec > 0 && audioDurationSec > 0 && avDriftSec > driftLimitSec) {
    errors.push(`音画时长漂移超限：视频 ${videoDurationSec}s vs 音频 ${audioDurationSec}s (Δ=${avDriftSec}s > ${driftLimitSec}s)`)
  }

  return {
    ok: errors.length === 0,
    expectedFrames: expectedTotal,
    actualFrames,
    expectedDurationSec,
    videoDurationSec,
    audioDurationSec,
    avDriftSec,
    videoDurationDriftSec,
    maxDriftSec: driftLimitSec,
    errors,
  }
}

/**
 * Render HTML5 multi-scene timeline using per-scene SHA-256 segment cache (`cache/segments/<key>.mp4`),
 * full frame/decode integrity checks on cache hits, and FFmpeg concat + AAC master audio muxing
 * with strict post-mux frame count & A/V drift verification (no silent `-shortest` truncation).
 */
export async function renderHtmlSegmentsWithCache({
  projectDir,
  script,
  ffmpeg,
  ffprobe,
  outMp4,
  audioWavPath,
  fps,
  renderWidth = 0,
  renderHeight = 0,
  maxDriftSec,
  captureFrameRangeToSilentMp4,
  signal,
  onProgress,
}) {
  if (signal?.aborted) throw createAbortError()
  const bins = (!ffmpeg || !ffprobe) ? resolveBinaries() : {}
  const ffmpegBin = ffmpeg || bins.ffmpeg
  const ffprobeBin = ffprobe || bins.ffprobe
  const safeFps = Math.max(1, Number(fps) || Number(script?.fps) || 30)
  const expectedWidth = Number(renderWidth) || 0
  const expectedHeight = Number(renderHeight) || 0

  const absDir = resolve(projectDir)
  const cacheDir = join(absDir, 'cache', 'segments')
  mkdirSync(cacheDir, { recursive: true })

  const scenes = Array.isArray(script?.scenes) ? script.scenes : []
  const segmentPaths = []
  const segmentKeys = []
  let cacheHits = 0
  let cacheMisses = 0
  let corruptCacheEvictions = 0
  let expectedTotalFrames = 0

  for (let i = 0; i < scenes.length; i++) {
    if (signal?.aborted) throw createAbortError()
    const sc = scenes[i]
    const startFrame = Math.max(0, Number(sc.startFrame) || 0)
    const count = Math.max(1, Number(sc.durationInFrames) || Math.round((Number(sc.durationSec) || 4) * safeFps))
    const endFrameExclusive = startFrame + count
    expectedTotalFrames += count

    const key = computeSceneSegmentKey({
      projectDir: absDir,
      script,
      scene: sc,
      sceneIndex: i,
      renderWidth,
      renderHeight,
    })
    const segMp4 = join(cacheDir, `${key}.mp4`)
    segmentKeys.push(key)

    if (existsSync(segMp4)) {
      const check = await verifyCachedSegmentMp4({
        mp4Path: segMp4,
        expectedFrames: count,
        expectedWidth,
        expectedHeight,
        ffmpeg: ffmpegBin,
        ffprobe: ffprobeBin,
        signal,
      })
      if (check.ok) {
        cacheHits++
        segmentPaths.push(segMp4)
        onProgress?.({
          stage: 'render-cache',
          progress: Math.round(((i + 1) / scenes.length) * 85),
          message: `片段 ${sc.id || i + 1} 命中缓存并校验通过 (${key.slice(-8)} · ${check.frames} 帧)`,
        })
        continue
      }
      corruptCacheEvictions++
      try { unlinkSync(segMp4) } catch {}
    }

    cacheMisses++
    const tmpSeg = join(cacheDir, `.tmp-${key}.mp4`)
    try { unlinkSync(tmpSeg) } catch {}
    await captureFrameRangeToSilentMp4({
      startFrame,
      endFrameExclusive,
      outSilentMp4: tmpSeg,
      sceneIndex: i,
    })

    const renderedCheck = await verifyCachedSegmentMp4({
      mp4Path: tmpSeg,
      expectedFrames: count,
      expectedWidth,
      expectedHeight,
      ffmpeg: ffmpegBin,
      ffprobe: ffprobeBin,
      signal,
    })
    if (!renderedCheck.ok) {
      try { unlinkSync(tmpSeg) } catch {}
      const err = new Error(
        `分镜片段 ${sc.id || i + 1} 渲染完整性校验失败 (${renderedCheck.reason}${renderedCheck.detail ? `: ${renderedCheck.detail}` : ''})`,
      )
      err.code = 'SEGMENT_INTEGRITY_FAILED'
      err.segmentCheck = renderedCheck
      throw err
    }

    renameSync(tmpSeg, segMp4)
    segmentPaths.push(segMp4)
    onProgress?.({
      stage: 'render-segment',
      progress: Math.min(92, Math.round(((i + 1) / scenes.length) * 88)),
      message: `已渲染分镜片段 ${i + 1}/${scenes.length} (${sc.id || i + 1})`,
    })
  }

  // Concat silent scene segments via FFmpeg concat demuxer
  const concatListPath = join(cacheDir, 'concat-list.txt')
  const listText = segmentPaths
    .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
    .join('\n')
  writeFileSync(concatListPath, listText + '\n', 'utf8')

  const silentMerged = join(cacheDir, '.merged-video.mp4')
  const concatRes = await runCommandRedirected(
    ffmpegBin,
    ['-y', '-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', silentMerged],
    { timeoutMs: 60_000, signal },
  )
  if (concatRes.code !== 0 || !existsSync(silentMerged)) {
    throw new Error(`片段拼接失败: ${concatRes.stderr}`)
  }

  // Mux master audio track onto merged silent video WITHOUT silent `-shortest` truncation
  const expectedTotalSec = expectedTotalFrames / safeFps
  const muxArgs = ['-y', '-i', silentMerged]
  if (audioWavPath && existsSync(audioWavPath)) {
    // 320 kbit/s like the Remotion mux (192 kbit/s AAC overshoot pushed the true peak over -1 dBTP)
    muxArgs.push('-i', audioWavPath, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-ac', '2')
  } else {
    muxArgs.push(
      '-f', 'lavfi', '-t', expectedTotalSec.toFixed(6), '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k',
    )
  }
  muxArgs.push('-movflags', '+faststart', outMp4)

  const muxRes = await runCommandRedirected(ffmpegBin, muxArgs, { timeoutMs: 60_000, signal })
  if (muxRes.code !== 0 || !existsSync(outMp4)) {
    throw new Error(`片段音频混流失败: ${muxRes.stderr}`)
  }

  const verify = await verifyMuxedOutput({
    mp4Path: outMp4,
    expectedFrames: expectedTotalFrames,
    fps: safeFps,
    maxDriftSec,
    ffprobe: ffprobeBin,
    signal,
  })
  if (!verify.ok) {
    const err = new Error(`最终混流校验失败：${verify.errors.join('；')}`)
    err.code = 'SEGMENT_MUX_VERIFY_FAILED'
    err.verify = verify
    throw err
  }

  return {
    cacheHits,
    cacheMisses,
    corruptCacheEvictions,
    totalScenes: scenes.length,
    expectedTotalFrames,
    segmentKeys,
    cacheDir,
    verify,
  }
}
