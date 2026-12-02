/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 【Wave 1B W1-A 核心渲染与 QA 引擎 9 项排雷全覆盖单测：A-01~A-04 / B-01 / B-02 / B-04 / C-01 / D-06】
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { REPO_ROOT, resolveBinaries, runCommandRedirected } from '../packages/shared/index.js'
import {
  assertSnapshotUsableForVisualReview,
  executeVideoSnapshot,
  isSnapshotUsableForVisualReview,
} from '../packages/dsh-tool-video-suite/index.js'
import { QA_STATUS, runPostRenderQa, summarizeQaChecks } from '../packages/dsh-tool-video-suite/qa-checker.js'
import { buildDeterminismCheck } from '../packages/dsh-tool-video-suite/determinism-check.js'
import {
  clearFingerprintCache,
  computeRemotionBundleHash,
  quickFingerprint,
  resolveSafeStaticFile,
  startStaticProjectServer,
} from '../packages/dsh-tool-video-suite/frame-renderer.js'
import {
  computeSceneSegmentKey,
  renderHtmlSegmentsWithCache,
  verifyCachedSegmentMp4,
} from '../packages/dsh-tool-video-suite/segment-cache.js'
import {
  ALPHA_STATUS,
  classifyAlphaSamples,
  extractAudioRmsEnvelope,
  inspectVideoAlphaChannel,
  probeVideoStream,
} from '../packages/dsh-tool-avatar/avatar-engine.js'

const { ffmpeg, ffprobe } = resolveBinaries()

async function runFf(args) {
  const res = await runCommandRedirected(ffmpeg, ['-y', '-hide_banner', '-v', 'error', ...args], { timeoutMs: 60_000 })
  assert.equal(res.code, 0, `ffmpeg failed: ${res.stderr}`)
  return res
}

function rawHttpGet(port, rawPath) {
  return new Promise((resolvePromise, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: rawPath, method: 'GET' },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          resolvePromise({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          })
        })
      },
    )
    req.on('error', reject)
    req.end()
  })
}

test('1. [A-01 P0] executeVideoSnapshot 占位图不得伪装 ok:true，且必须阻断视觉自检误用', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-a01-'))
  try {
    writeFileSync(
      path.join(dir, 'script.json'),
      JSON.stringify({
        title: 'A01 Snapshot Test',
        engine: 'html',
        fps: 30,
        width: 1280,
        height: 720,
        totalDurationInFrames: 180,
        scenes: [
          { id: 'scene-01', title: '开场', startFrame: 0, durationInFrames: 90 },
          { id: 'scene-02', title: '收尾', startFrame: 90, durationInFrames: 90 },
        ],
      }),
      'utf8',
    )

    // 默认（allowPlaceholder 未开）且无法真实抓帧 → 绝不伪装 ok:true，也不写伪造占位图
    const denied = await executeVideoSnapshot({ projectDir: dir, disableBrowser: true })
    assert.equal(denied.ok, false)
    assert.equal(denied.degraded, true)
    assert.equal(denied.isPlaceholder, true)
    assert.equal(denied.realCaptureOk, false)
    assert.equal(denied.placeholderGenerated, false)
    assert.equal(denied.captureMethod, 'placeholder')
    assert.equal(denied.visualReviewEligible, false)
    assert.equal(denied.snapshotPath, '')
    assert.ok(denied.degradedReason.length > 0)
    assert.equal(existsSync(path.join(dir, 'output', 'snapshot-3x3.png')), false)
    assert.equal(isSnapshotUsableForVisualReview(denied), false)
    assert.throws(
      () => assertSnapshotUsableForVisualReview(denied),
      (err) => err?.code === 'VISUAL_REVIEW_PLACEHOLDER_BLOCKED',
    )

    // 显式 allowPlaceholder: true → 生成占位图用于排查，但 realCaptureOk 恒为 false 且仍阻断视觉自检
    const allowed = await executeVideoSnapshot({
      projectDir: dir,
      disableBrowser: true,
      allowPlaceholder: true,
    })
    assert.equal(allowed.ok, false)
    assert.equal(allowed.degraded, true)
    assert.equal(allowed.isPlaceholder, true)
    assert.equal(allowed.placeholderGenerated, true)
    assert.equal(allowed.realCaptureOk, false)
    assert.equal(allowed.captureMethod, 'placeholder')
    assert.equal(allowed.visualReviewEligible, false)
    assert.ok(allowed.snapshotPath && existsSync(allowed.snapshotPath))
    assert.equal(isSnapshotUsableForVisualReview(allowed), false)
    assert.throws(
      () => assertSnapshotUsableForVisualReview(allowed),
      (err) => err?.code === 'VISUAL_REVIEW_PLACEHOLDER_BLOCKED',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('2. [A-02 P0] extractAudioRmsEnvelope 正常音频返回 audio_rms，失败回退显式标 synthetic_fallback，strict:true 直接抛错', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-a02-'))
  try {
    const validWav = path.join(dir, 'voice.wav')
    await runFf(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.0', '-af', 'volume=4.0', '-ac', '1', validWav])

    const real = await extractAudioRmsEnvelope(validWav, 30, 1.0)
    assert.equal(real.drivingSource, 'audio_rms')
    assert.equal(real.degraded, false)
    assert.equal(real.degradedReason, '')
    assert.equal(real.envelope.length, 30)
    assert.ok(real.peakRms > 0.2, `expected real.peakRms > 0.2, got ${real.peakRms}`)

    const missingWav = path.join(dir, 'does-not-exist.wav')
    const fallbackMissing = await extractAudioRmsEnvelope(missingWav, 30, 1.0)
    assert.equal(fallbackMissing.drivingSource, 'synthetic_fallback')
    assert.equal(fallbackMissing.degraded, true)
    assert.ok(fallbackMissing.degradedReason.length > 0)
    assert.equal(fallbackMissing.envelope.length, 30)

    const corruptWav = path.join(dir, 'corrupt.wav')
    writeFileSync(corruptWav, Buffer.from('NOT_A_REAL_WAV_FILE_CONTENT'))
    const fallbackCorrupt = await extractAudioRmsEnvelope(corruptWav, 30, 1.0)
    assert.equal(fallbackCorrupt.drivingSource, 'synthetic_fallback')
    assert.equal(fallbackCorrupt.degraded, true)
    assert.ok(fallbackCorrupt.degradedReason.length > 0)

    await assert.rejects(
      () => extractAudioRmsEnvelope(missingWav, 30, 1.0, { strict: true }),
      (err) => err?.code === 'AUDIO_RMS_DEGRADED' && err?.drivingSource === 'synthetic_fallback' && err?.degraded === true,
    )
    await assert.rejects(
      () => extractAudioRmsEnvelope(corruptWav, 30, 1.0, undefined, { strict: true }),
      (err) => err?.code === 'AUDIO_RMS_DEGRADED',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('3. [A-03 P0] qa-checker & determinism-check 四态语义：跳过绝不冒充 passed:true，且 renderSucceeded 与 qaPassed 分离', async () => {
  // 3a. determinism-check 跳过绝不标 passed:true
  const skippedDet = buildDeterminismCheck({ ok: false, error: 'headless browser unavailable' })
  assert.notEqual(skippedDet.passed, true)
  assert.equal(skippedDet.skipped, true)
  assert.equal(skippedDet.severity, 'skipped')
  assert.equal(skippedDet.status, 'skipped')

  const warnDet = buildDeterminismCheck({
    ok: true,
    method: 'chromium-cdp×2',
    severity: 'warning',
    frames: [{ frame: 10, pixelIdentical: false, maxChannelDiff: 2, diffPixelPct: 0.2 }],
  })
  assert.equal(warnDet.passed, true)
  assert.equal(warnDet.status, 'pass_with_warnings')

  const failDet = buildDeterminismCheck({
    ok: true,
    method: 'chromium-cdp×2',
    severity: 'fail',
    frames: [{ frame: 10, pixelIdentical: false, maxChannelDiff: 80, diffPixelPct: 12.5 }],
  })
  assert.equal(failDet.passed, false)
  assert.equal(failDet.status, 'fail')

  // 3b. summarizeQaChecks 四态矩阵
  const sPass = summarizeQaChecks([{ name: 'A', passed: true, value: 'ok' }], { renderSucceeded: true })
  assert.equal(sPass.status, QA_STATUS.PASS)
  assert.equal(sPass.qaPassed, true)
  assert.equal(sPass.renderSucceeded, true)

  const sWarn = summarizeQaChecks(
    [
      { name: 'A', passed: true, value: 'ok' },
      { name: 'B', passed: true, severity: 'warning', value: '提示' },
    ],
    { renderSucceeded: true },
  )
  assert.equal(sWarn.status, QA_STATUS.PASS_WITH_WARNINGS)
  assert.equal(sWarn.qaPassed, true)
  assert.equal(sWarn.renderSucceeded, true)

  const sSkip = summarizeQaChecks(
    [
      { name: 'A', passed: true, value: 'ok' },
      skippedDet,
    ],
    { renderSucceeded: true },
  )
  assert.equal(sSkip.status, QA_STATUS.PARTIAL_SKIPPED)
  assert.equal(sSkip.qaPassed, false)
  assert.equal(sSkip.passed, false)
  assert.equal(sSkip.renderSucceeded, true)
  assert.equal(sSkip.skipped.length, 1)

  const sFail = summarizeQaChecks(
    [
      { name: 'A', passed: false, value: 'bad' },
      skippedDet,
    ],
    { renderSucceeded: true },
  )
  assert.equal(sFail.status, QA_STATUS.FAIL)
  assert.equal(sFail.qaPassed, false)
  assert.equal(sFail.renderSucceeded, true)

  // 3c. runPostRenderQa 真实 FFmpeg 端到端验证：成片存在(renderSucceeded=true)但 deep 跳过 → partial_skipped & qaPassed=false
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-a03-'))
  try {
    mkdirSync(path.join(dir, 'fonts'), { recursive: true })
    mkdirSync(path.join(dir, 'output'), { recursive: true })
    writeFileSync(path.join(dir, 'fonts', 'NotoSansSC-VF.woff2'), Buffer.from('stub-font'))
    const mp4 = path.join(dir, 'output', 'final.mp4')
    await runFf([
      '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=2',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
      '-map', '0:v:0', '-map', '1:a:0',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
      mp4,
    ])
    const script = {
      engine: 'html',
      fps: 30,
      width: 640,
      height: 360,
      totalDurationSec: 2,
      totalDurationInFrames: 60,
      scenes: [{ id: 'scene-01', startFrame: 0, durationInFrames: 60, durationSec: 2 }],
    }

    const cleanReport = await runPostRenderQa({
      projectDir: dir,
      mp4Path: mp4,
      script,
      expectedWidth: 640,
      expectedHeight: 360,
      temporal: false,
      heldPicture: false,
      deep: false,
    })
    assert.equal(cleanReport.renderSucceeded, true)
    assert.equal(cleanReport.qaPassed, true, `unexpected failures: ${JSON.stringify(cleanReport.failures)}`)
    assert.ok(cleanReport.status === QA_STATUS.PASS || cleanReport.status === QA_STATUS.PASS_WITH_WARNINGS)

    // 真实成片存在(renderSucceeded=true)但期望宽高不匹配导致 QA fail → renderSucceeded 与 qaPassed 严格分离
    const failQaReport = await runPostRenderQa({
      projectDir: dir,
      mp4Path: mp4,
      script: { ...script, width: 1080, height: 1920 },
      expectedWidth: 1080,
      expectedHeight: 1920,
      temporal: false,
      heldPicture: false,
      deep: false,
    })
    assert.equal(failQaReport.renderSucceeded, true)
    assert.equal(failQaReport.qaPassed, false)
    assert.equal(failQaReport.status, QA_STATUS.FAIL)

    // 开启 deep: true，目录无 index.html / Remotion → 确定性检查降级跳过 → 必须报 partial_skipped 且 qaPassed=false
    const skippedReport = await runPostRenderQa({
      projectDir: dir,
      mp4Path: mp4,
      script,
      expectedWidth: 640,
      expectedHeight: 360,
      temporal: false,
      heldPicture: false,
      deep: true,
    })
    assert.equal(skippedReport.renderSucceeded, true)
    assert.equal(skippedReport.status, QA_STATUS.PARTIAL_SKIPPED)
    assert.equal(skippedReport.qaPassed, false)
    assert.equal(skippedReport.passed, false)
    assert.ok(skippedReport.skipped.length >= 1)
    const detRow = skippedReport.checks.find((c) => /确定性/.test(c.name))
    assert.ok(detRow && detRow.passed !== true && detRow.severity === 'skipped' && detRow.skipped === true)

    // 缺失 MP4 → renderSucceeded=false, qaPassed=false, status=fail
    const missingReport = await runPostRenderQa({
      projectDir: dir,
      mp4Path: path.join(dir, 'output', 'missing.mp4'),
      script,
    })
    assert.equal(missingReport.renderSucceeded, false)
    assert.equal(missingReport.qaPassed, false)
    assert.equal(missingReport.status, QA_STATUS.FAIL)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('4. [A-04 P0/P1] Alpha 实际像素抽样分级（no_alpha | all_transparent | all_opaque | valid_alpha）且不掩盖探测失败', async () => {
  // 4a. 纯分类逻辑
  assert.equal(classifyAlphaSamples(new Uint8Array(0)).alphaStatus, ALPHA_STATUS.NO_ALPHA)
  assert.equal(classifyAlphaSamples(new Uint8Array([0, 0, 2, 0])).alphaStatus, ALPHA_STATUS.ALL_TRANSPARENT)
  assert.equal(classifyAlphaSamples(new Uint8Array([255, 254, 255, 250])).alphaStatus, ALPHA_STATUS.ALL_OPAQUE)
  assert.equal(classifyAlphaSamples(new Uint8Array([0, 0, 128, 255])).alphaStatus, ALPHA_STATUS.VALID_ALPHA)

  // 4b. 真实 FFmpeg 4 种素材抽样实测
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-a04-'))
  try {
    const noAlphaMp4 = path.join(dir, 'no-alpha.mp4')
    const allTransWebm = path.join(dir, 'all-transparent.webm')
    const allOpaqueWebm = path.join(dir, 'all-opaque.webm')
    const validAlphaWebm = path.join(dir, 'valid-alpha.webm')

    await runFf([
      '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:d=0.3:r=10',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', noAlphaMp4,
    ])
    await runFf([
      '-f', 'lavfi', '-i', 'color=c=black@0.0:s=64x64:d=0.3:r=10,format=yuva420p',
      '-c:v', 'libvpx', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', allTransWebm,
    ])
    await runFf([
      '-f', 'lavfi', '-i', 'color=c=red@1.0:s=64x64:d=0.3:r=10,format=yuva420p',
      '-c:v', 'libvpx', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', allOpaqueWebm,
    ])
    await runFf([
      '-f', 'lavfi', '-i', "color=c=green:s=64x64:d=0.3:r=10,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,W/2),0,255)',format=yuva420p",
      '-c:v', 'libvpx', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', validAlphaWebm,
    ])

    const mNoAlpha = await probeVideoStream(noAlphaMp4)
    assert.equal(mNoAlpha.alphaStatus, ALPHA_STATUS.NO_ALPHA)
    assert.equal(mNoAlpha.hasAlpha, false)

    const mTrans = await probeVideoStream(allTransWebm)
    assert.equal(mTrans.alphaStatus, ALPHA_STATUS.ALL_TRANSPARENT)
    assert.equal(mTrans.hasAlpha, false)

    const mOpaque = await probeVideoStream(allOpaqueWebm)
    assert.equal(mOpaque.alphaStatus, ALPHA_STATUS.ALL_OPAQUE)
    assert.equal(mOpaque.hasAlpha, false)

    const mValid = await probeVideoStream(validAlphaWebm)
    assert.equal(mValid.alphaStatus, ALPHA_STATUS.VALID_ALPHA)
    assert.equal(mValid.hasAlpha, true)
    assert.equal(mValid.pixFmt, 'yuva420p')
    assert.ok(mValid.alphaInspection.transparentRatio > 0.3 && mValid.alphaInspection.opaqueRatio > 0.3)

    // 探测不存在文件时 inspectVideoAlphaChannel 绝不伪装 yuva420p
    const badInspect = await inspectVideoAlphaChannel(path.join(dir, 'missing.webm'))
    assert.equal(badInspect.alphaStatus, ALPHA_STATUS.NO_ALPHA)
    assert.equal(badInspect.verified, false)
    assert.equal(badInspect.pixFmt, '')

    // 确认源码不再用 `streamMeta.pixFmt || 'yuva420p'` 掩盖探测失败
    const avatarSrc = readFileSync(path.join(REPO_ROOT, 'packages', 'dsh-tool-avatar', 'avatar-engine.js'), 'utf8')
    assert.equal(avatarSrc.includes("streamMeta.pixFmt || 'yuva420p'"), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('5. [B-01 P1] quickFingerprint 与 computeRemotionBundleHash 对 >4 MiB 大素材执行完整流式 SHA-256（零采样盲区）', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-b01-'))
  try {
    mkdirSync(path.join(dir, 'src'), { recursive: true })
    mkdirSync(path.join(dir, 'public'), { recursive: true })
    writeFileSync(path.join(dir, 'script.json'), JSON.stringify({ title: 'B01', fps: 30 }), 'utf8')
    writeFileSync(path.join(dir, 'src', 'Root.tsx'), 'export const RemotionRoot = () => null\n', 'utf8')

    // 构造 5 MiB 大文件（超过旧 4 MiB 三点采样阈值）
    const size = 5 * 1024 * 1024
    const bigFile = path.join(dir, 'public', 'big-footage.bin')
    const buf = Buffer.alloc(size, 0x2a)
    writeFileSync(bigFile, buf)

    clearFingerprintCache()
    const fp0 = quickFingerprint(bigFile, size)
    const bundle0 = computeRemotionBundleHash(dir).hash

    // 修改旧三点采样 [0, size/2, size-64KB] 完全看不到的盲区：1.25 MiB 偏移处仅翻转 1 字节，文件大小不变
    const blindOffset1 = Math.floor(1.25 * 1024 * 1024)
    const fd1 = openSync(bigFile, 'r+')
    try {
      writeSync(fd1, Buffer.from([0x7f]), 0, 1, blindOffset1)
    } finally {
      closeSync(fd1)
    }

    const fp1 = quickFingerprint(bigFile, size)
    const bundle1 = computeRemotionBundleHash(dir).hash
    assert.notEqual(fp1, fp0, '1.25 MiB 盲区单字节变动必须触发 quickFingerprint 重算')
    assert.notEqual(bundle1, bundle0, '1.25 MiB 盲区单字节变动必须触发 bundle hash 失效')

    // 修改另一处盲区：3.75 MiB 偏移处仅翻转 1 字节
    const blindOffset2 = Math.floor(3.75 * 1024 * 1024)
    const fd2 = openSync(bigFile, 'r+')
    try {
      writeSync(fd2, Buffer.from([0x99]), 0, 1, blindOffset2)
    } finally {
      closeSync(fd2)
    }

    const fp2 = quickFingerprint(bigFile, size)
    assert.notEqual(fp2, fp1, '3.75 MiB 盲区单字节变动必须触发 quickFingerprint 变更')
    assert.notEqual(fp2, fp0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('6. [B-02 P1] computeSceneSegmentKey 纳入完整 bgmBeats 时间数组与全部全局/场景视觉字段', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-b02-'))
  try {
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body><script id="dsh-script-data">{}</script></body></html>', 'utf8')
    const baseScene = {
      id: 'scene-01',
      startFrame: 0,
      durationInFrames: 60,
      title: '标题',
      narration: '旁白',
      cameraMotion: 'slow dolly in',
      cuts: [{ start: 0, end: 30, framing: 'wide' }, { start: 30, end: 60, framing: 'close' }],
      overlays: [{ type: 'badge', text: 'LIVE' }],
      updatedAt: '2026-01-01T00:00:00Z',
    }
    const baseScript = {
      width: 1280,
      height: 720,
      fps: 30,
      totalDurationInFrames: 120,
      endNotice: false,
      brandKit: { accent: '#3BE7FF' },
      bgm: { bpm: 120, beats: [0.5, 1.0, 1.5], downbeats: [0.5], drops: [1.5] },
      updatedAt: '2026-01-01T00:00:00Z',
      scenes: [baseScene],
    }

    const kBase = computeSceneSegmentKey({ projectDir: dir, script: baseScript, scene: baseScene, sceneIndex: 0 })

    // 仅改变等长 bgm.beats 的实际时间点（数量都是 3！）→ 缓存键必须不同
    const kBeatsShifted = computeSceneSegmentKey({
      projectDir: dir,
      script: { ...baseScript, bgm: { ...baseScript.bgm, beats: [0.5, 1.15, 1.5] } },
      scene: baseScene,
      sceneIndex: 0,
    })
    assert.notEqual(kBeatsShifted, kBase, '等长 bgm.beats 时间点变更必须失效缓存键')

    // 改变场景视觉字段（cuts / cameraMotion / overlays）→ 缓存键必须不同
    const kCutChanged = computeSceneSegmentKey({
      projectDir: dir,
      script: baseScript,
      scene: { ...baseScene, cuts: [{ start: 0, end: 20, framing: 'wide' }, { start: 20, end: 60, framing: 'detail' }] },
      sceneIndex: 0,
    })
    assert.notEqual(kCutChanged, kBase, 'scene.cuts 变更必须失效缓存键')

    const kMotionChanged = computeSceneSegmentKey({
      projectDir: dir,
      script: baseScript,
      scene: { ...baseScene, cameraMotion: 'fast whip pan' },
      sceneIndex: 0,
    })
    assert.notEqual(kMotionChanged, kBase, 'scene.cameraMotion 变更必须失效缓存键')

    // 改变全局视觉字段（endNotice / brandKit）→ 缓存键必须不同
    const kGlobalChanged = computeSceneSegmentKey({
      projectDir: dir,
      script: { ...baseScript, endNotice: true },
      scene: baseScene,
      sceneIndex: 0,
    })
    assert.notEqual(kGlobalChanged, kBase, '全局视觉字段 endNotice 变更必须失效缓存键')

    // 仅改非视觉易变元数据（updatedAt / voiceName）→ 缓存键保持完全一致
    const kVolatileOnly = computeSceneSegmentKey({
      projectDir: dir,
      script: { ...baseScript, updatedAt: '2026-12-31T23:59:59Z' },
      scene: { ...baseScene, updatedAt: '2026-12-31T23:59:59Z', voiceName: 'narrator-2' },
      sceneIndex: 0,
    })
    assert.equal(kVolatileOnly, kBase, '纯非视觉易变字段不应误杀有效缓存')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('7. [B-04 P1] 缓存片段帧数/解码完整性校验、坏缓存自动驱逐与混流总帧数/音画漂移强制校验', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-b04-'))
  try {
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><body>ok</body></html>', 'utf8')
    const script = {
      width: 320,
      height: 180,
      fps: 30,
      totalDurationInFrames: 60,
      bgm: { beats: [0.5, 1.0, 1.5] },
      scenes: [
        { id: 'scene-01', startFrame: 0, durationInFrames: 30 },
        { id: 'scene-02', startFrame: 30, durationInFrames: 30 },
      ],
    }

    const audio2s = path.join(dir, 'master-2s.wav')
    const audioShort = path.join(dir, 'master-short.wav')
    await runFf(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2.0', '-ac', '2', audio2s])
    await runFf(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=0.6', '-ac', '2', audioShort])

    const captureSegment = async ({ startFrame, endFrameExclusive, outSilentMp4 }) => {
      const frames = endFrameExclusive - startFrame
      const sec = frames / 30
      await runFf([
        '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=30:duration=${sec.toFixed(4)}`,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-g', '15', '-sc_threshold', '0', '-video_track_timescale', '90000',
        '-an', '-frames:v', String(frames), outSilentMp4,
      ])
    }

    const outMp4 = path.join(dir, 'output', 'final.mp4')
    mkdirSync(path.dirname(outMp4), { recursive: true })

    // 第 1 次：冷渲染 → 2 misses，混流校验通过（60 帧，零漂移）
    const r1 = await renderHtmlSegmentsWithCache({
      projectDir: dir,
      script,
      ffmpeg,
      ffprobe,
      outMp4,
      audioWavPath: audio2s,
      fps: 30,
      renderWidth: 320,
      renderHeight: 180,
      captureFrameRangeToSilentMp4: captureSegment,
    })
    assert.equal(r1.cacheHits, 0)
    assert.equal(r1.cacheMisses, 2)
    assert.equal(r1.corruptCacheEvictions, 0)
    assert.equal(r1.verify.ok, true)
    assert.equal(r1.verify.expectedFrames, 60)
    assert.equal(r1.verify.actualFrames, 60)
    assert.ok(r1.verify.avDriftSec <= r1.verify.maxDriftSec)

    // 第 2 次：热命中 → 2 hits，帧数与解码校验全过
    const r2 = await renderHtmlSegmentsWithCache({
      projectDir: dir,
      script,
      ffmpeg,
      ffprobe,
      outMp4,
      audioWavPath: audio2s,
      fps: 30,
      renderWidth: 320,
      renderHeight: 180,
      captureFrameRangeToSilentMp4: captureSegment,
    })
    assert.equal(r2.cacheHits, 2)
    assert.equal(r2.cacheMisses, 0)
    assert.equal(r2.corruptCacheEvictions, 0)

    // 第 3 次：蓄意破坏 2 个缓存文件（1 个大体积但缺帧仅 15 帧，1 个 >2048B 损坏垃圾字节）
    const seg1Path = path.join(r1.cacheDir, `${r1.segmentKeys[0]}.mp4`)
    const seg2Path = path.join(r1.cacheDir, `${r1.segmentKeys[1]}.mp4`)
    await runFf([
      '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=0.5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-an', '-frames:v', '15', seg1Path,
    ])
    writeFileSync(seg2Path, Buffer.alloc(4096, 0xee))

    const badCheck1 = await verifyCachedSegmentMp4({ mp4Path: seg1Path, expectedFrames: 30, ffmpeg, ffprobe })
    assert.equal(badCheck1.ok, false)
    assert.equal(badCheck1.reason, 'frame_count_mismatch')

    const badCheck2 = await verifyCachedSegmentMp4({ mp4Path: seg2Path, expectedFrames: 30, ffmpeg, ffprobe })
    assert.equal(badCheck2.ok, false)

    const r3 = await renderHtmlSegmentsWithCache({
      projectDir: dir,
      script,
      ffmpeg,
      ffprobe,
      outMp4,
      audioWavPath: audio2s,
      fps: 30,
      renderWidth: 320,
      renderHeight: 180,
      captureFrameRangeToSilentMp4: captureSegment,
    })
    assert.equal(r3.corruptCacheEvictions, 2)
    assert.equal(r3.cacheHits, 0)
    assert.equal(r3.cacheMisses, 2)
    assert.equal(r3.verify.actualFrames, 60)

    // 第 4 次：音画严重漂移（视频 2.0s vs 音频 0.6s）→ 不静默 `-shortest`，必须强制报 SEGMENT_MUX_VERIFY_FAILED
    await assert.rejects(
      () =>
        renderHtmlSegmentsWithCache({
          projectDir: dir,
          script,
          ffmpeg,
          ffprobe,
          outMp4: path.join(dir, 'output', 'drift.mp4'),
          audioWavPath: audioShort,
          fps: 30,
          renderWidth: 320,
          renderHeight: 180,
          captureFrameRangeToSilentMp4: captureSegment,
        }),
      (err) => err?.code === 'SEGMENT_MUX_VERIFY_FAILED' && err?.verify?.ok === false && err?.verify?.avDriftSec > 1.0,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('8. [C-01 P1] startStaticProjectServer 严格防兄弟前缀目录、.. 遍历、跨盘符路径与符号链接/Junction 逃逸', async () => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1a-c01-'))
  const projDir = path.join(base, 'proj')
  const siblingDir = path.join(base, 'proj-secret')
  const outsideDir = path.join(base, 'outside')
  let srv = null
  try {
    mkdirSync(path.join(projDir, 'sub'), { recursive: true })
    mkdirSync(siblingDir, { recursive: true })
    mkdirSync(outsideDir, { recursive: true })
    writeFileSync(path.join(projDir, 'index.html'), '<h1>SAFE_INDEX</h1>', 'utf8')
    writeFileSync(path.join(projDir, 'sub', 'ok.txt'), 'SAFE_SUB_FILE', 'utf8')
    writeFileSync(path.join(siblingDir, 'leak.txt'), 'SIBLING_SECRET', 'utf8')
    writeFileSync(path.join(outsideDir, 'secret.txt'), 'SYMLINK_SECRET', 'utf8')

    // 目录 Junction/Symlink 逃逸场景（Windows junction 无需管理员权限）
    const linkDir = path.join(projDir, 'linked-outside')
    symlinkSync(outsideDir, linkDir, process.platform === 'win32' ? 'junction' : 'dir')

    // 静态函数直接验证
    assert.equal(resolveSafeStaticFile(projDir, '/index.html').ok, true)
    assert.equal(resolveSafeStaticFile(projDir, '/../proj-secret/leak.txt').status, 403)
    assert.equal(resolveSafeStaticFile(projDir, '/linked-outside/secret.txt').status, 403)
    assert.equal(resolveSafeStaticFile(projDir, '/C:/Windows/win.ini').status, 403)

    // 真实 HTTP 服务器端到端验证
    srv = await startStaticProjectServer(projDir)

    const okIndex = await rawHttpGet(srv.port, '/index.html')
    assert.equal(okIndex.statusCode, 200)
    assert.equal(okIndex.body, '<h1>SAFE_INDEX</h1>')
    assert.equal(okIndex.headers['x-content-type-options'], 'nosniff')
    assert.equal(okIndex.headers['cache-control'], 'no-store')

    const okSub = await rawHttpGet(srv.port, '/sub/ok.txt')
    assert.equal(okSub.statusCode, 200)
    assert.equal(okSub.body, 'SAFE_SUB_FILE')

    const siblingTraversal = await rawHttpGet(srv.port, '/../proj-secret/leak.txt')
    assert.equal(siblingTraversal.statusCode, 403)
    assert.equal(siblingTraversal.body.includes('SIBLING_SECRET'), false)

    const encodedTraversal = await rawHttpGet(srv.port, '/%2e%2e/proj-secret/leak.txt')
    assert.equal(encodedTraversal.statusCode, 403)
    assert.equal(encodedTraversal.body.includes('SIBLING_SECRET'), false)

    const backslashTraversal = await rawHttpGet(srv.port, '/%2e%2e%5cproj-secret%5cleak.txt')
    assert.equal(backslashTraversal.statusCode, 403)

    const symlinkEscape = await rawHttpGet(srv.port, '/linked-outside/secret.txt')
    assert.equal(symlinkEscape.statusCode, 403)
    assert.equal(symlinkEscape.body.includes('SYMLINK_SECRET'), false)

    const driveEscape = await rawHttpGet(srv.port, '/C:/Windows/win.ini')
    assert.equal(driveEscape.statusCode, 403)

    const malformedUri = await rawHttpGet(srv.port, '/%E0%A4%A')
    assert.equal(malformedUri.statusCode, 400)
  } finally {
    if (srv?.server) {
      await new Promise((r) => srv.server.close(() => r()))
    }
    rmSync(base, { recursive: true, force: true })
  }
})

test('9. [D-06 P1] .github/workflows/release.yml 在打包前补入快速契约测试门禁（不再仅跑 node -c）', () => {
  const ymlPath = path.join(REPO_ROOT, '.github', 'workflows', 'release.yml')
  const yml = readFileSync(ymlPath, 'utf8')
  const foundationIdx = yml.indexOf('node --test scripts/test-wave1b-foundation.mjs')
  const w1aIdx = yml.indexOf('node --test scripts/test-wave1b-w1a-fixes.mjs')
  const packIdx = yml.indexOf('node scripts/pack-bundle.mjs')

  assert.ok(foundationIdx > 0, 'release.yml 必须执行 foundation 快速契约测试')
  assert.ok(w1aIdx > 0, 'release.yml 必须执行 W1-A 9 项排雷快速契约测试')
  assert.ok(packIdx > 0, 'release.yml 必须保留 pack-bundle.mjs 打包步骤')
  assert.ok(foundationIdx < packIdx && w1aIdx < packIdx, '快速契约测试门禁必须严格执行于打包之前')
})
