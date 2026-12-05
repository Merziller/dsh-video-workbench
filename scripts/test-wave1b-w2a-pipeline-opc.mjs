/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【Wave 1B · W2-A 专项端到端自动化单测】
 * 全面覆盖：
 *   1. Step 0 ~ Step 8 婚礼三阶段确认锁硬停与 confirm_lock 解锁闭环 + 九宫格 PNG Magic Bytes 验真 + 宿主 TMP 零污染
 *   2. 6 项稿件级本地机检 + ADU-P1-03 时间线预检硬阻断（0 扣费、0 生视频）
 *   3. 漫剧 auto_batch 全自动批跑模式 + 工坊素材池/初始时间轴登记 + 单单成本核算
 *   4. 真实 HTTP 服务器挂载 `/api/opc/*`：本机回环放行 vs 非本机 403 FORBIDDEN + 统一 JSON 信封 + registerOpcRoutes 兼容
 *   5. `/api/opc/quick-cover` & `/api/opc/quick-video`：双键 PAID_FALLBACK_BLOCKED 硬熔断 + 派工书与总控台 T18 双字段兼容
 *   6. `/api/opc/story-pipeline` & `GET/POST /api/opc/order-cost` 真实 HTTP 闭环与多项目成本隔离聚合（含 T36/T37 兼容）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { getWorkbenchTmpDir, readScriptJson, resolveBinaries, runCommandRedirected } from '../packages/shared/index.js'
import { readAssets } from '../packages/dsh-tool-media/asset-manager.js'
import {
  LEDGER_STATUS,
  createLedgerJob,
  updateLedgerJob,
} from '../packages/dsh-tool-media/cloud-ledger.js'
import { readStoryAssetBank } from '../packages/dsh-tool-media/story-asset-bank.js'
import {
  STORY_LOCK_STAGES,
  STORY_PIPELINE_ACTIONS,
  STORY_PRESETS,
  confirmLock,
  confirmStoryPipelineLock,
  getStoryPipelineState,
  isValidPngFile,
  readPngDimensions,
  runStoryPipelineAction,
} from '../packages/dsh-tool-media/story-production-pipeline.js'
import {
  OPC_ERR_CODES,
  OPC_ROUTES,
  createOpcNodeListener,
  handleOpcApiRequest,
  isLoopbackAddress,
  isOpcRoute,
  registerOpcRoutes,
} from '../packages/dsh-web-video-workbench/lib/routes-opc.js'

const PNG_MAGIC_HEX = '89504e470d0a1a0a'

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix))
}

function assertPngMagic(filePath, label = 'PNG') {
  assert.ok(filePath && existsSync(filePath), `${label} 文件必须真实存在: ${filePath}`)
  const buf = readFileSync(filePath)
  assert.ok(buf.length >= 64, `${label} 文件体积必须合法`)
  assert.equal(buf.subarray(0, 8).toString('hex'), PNG_MAGIC_HEX, `${label} Magic Bytes 必须为 89 50 4E 47 0D 0A 1A 0A`)
  assert.equal(isValidPngFile(filePath), true, `${label} 必须通过 PNG 结构校验`)
  const dims = readPngDimensions(filePath)
  assert.ok(dims && dims.width > 0 && dims.height > 0, `${label} IHDR 宽高必须为正整数`)
  return dims
}

function assertUnifiedEnvelope(body, expectedOk) {
  assert.equal(typeof body, 'object')
  assert.ok(body !== null)
  assert.equal(typeof body.ok, 'boolean')
  if (expectedOk !== undefined) assert.equal(body.ok, expectedOk)
  assert.equal(typeof body.code, 'string')
  assert.ok(body.code.length > 0)
  assert.equal(typeof body.message, 'string')
  assert.ok('data' in body)
  assert.equal(typeof body.request_id, 'string')
  assert.ok(body.request_id.length > 0)
}

async function startHttpServer(listener) {
  const server = createServer(listener)
  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  const addr = server.address()
  return {
    server,
    port: addr.port,
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  }
}

test('1. Step 0 ~ Step 8 婚礼三阶段确认锁硬停与解锁闭环 + 九宫格 PNG Magic Bytes 验真 + 宿主 TMP 零污染', async () => {
  const projDir = makeTempDir('dsh-w2a-wedding-')
  const origTmp = process.env.TMP
  const origTemp = process.env.TEMP
  const origTmpdir = process.env.TMPDIR
  try {
    process.env.TMP = 'C:\\HostSentinelW2ATmp'
    process.env.TEMP = 'C:\\HostSentinelW2ATemp'
    process.env.TMPDIR = 'C:\\HostSentinelW2ATmpdir'

    const projectId = 'order-wedding-2026-01'

    // Step 0: init_lock（婚礼模式默认 three_stage_customer_lock）
    const s0 = await runStoryPipelineAction({
      action: 'init_lock',
      projectId,
      projectDir: projDir,
      preset: STORY_PRESETS.WEDDING_FILM,
      payload: {
        targetVideoEngine: 'seedance',
        aspectRatio: '16:9',
        styleAnchorId: 'xianxia_cinema',
        singleShotMaxSec: 5,
        coupleInfo: {
          groomName: '子墨',
          brideName: '小霞',
          landmark: '柯桥古镇石桥',
          vow: '三生烟火，执子之手共赴余生',
        },
      },
    })
    assert.equal(s0.ok, true)
    assert.equal(s0.stage, 'init_lock')
    assert.equal(s0.projectLock.approvalMode, 'three_stage_customer_lock')
    assert.equal(s0.projectLock.singleShotMaxSec, 5)
    assert.equal(s0.waitingCustomerLock, false)

    // Step 1: gen_script
    const s1 = await runStoryPipelineAction({ action: 'gen_script', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s1.ok, true)
    assert.equal(s1.stage, 'gen_script')
    assert.equal(s1.scriptPlan.scenes.length, 3)
    assert.equal(s1.scriptPlan.emotionCurve.length, 3)
    assert.match(s1.scriptPlan.title, /子墨/)
    assert.match(s1.scriptPlan.logline, /柯桥古镇石桥/)
    assert.ok(s1.scriptPlan.selfReview.hookScore >= 8)

    // Step 2: gen_music
    const s2 = await runStoryPipelineAction({ action: 'gen_music', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s2.ok, true)
    assert.equal(s2.stage, 'gen_music')
    assert.match(s2.musicPlan.lyricsWithSections, /子墨/)
    assert.match(s2.musicPlan.lyricsWithSections, /柯桥古镇石桥/)
    assert.ok(s2.musicPlan.beatSegments.length >= 4)
    assert.ok(s2.musicPlan.beats.length >= 10)

    // Step 3: extract_assets
    const s3 = await runStoryPipelineAction({ action: 'extract_assets', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s3.ok, true)
    assert.equal(s3.stage, 'extract_assets')
    const bank = readStoryAssetBank(projDir)
    const codes = new Set(bank.assets.map((a) => a.code))
    assert.ok(codes.has('@CHR_GROOM_V1_ANCIENT'))
    assert.ok(codes.has('@CHR_GROOM_V2_REPUBLIC'))
    assert.ok(codes.has('@CHR_GROOM_V3_MODERN'))
    assert.ok(codes.has('@CHR_BRIDE_V1_ANCIENT'))
    assert.ok(codes.has('@SCN_BAMBOO_PAVILION'))
    assert.ok(codes.has('@PRP_JADE_PENDANT'))
    assert.ok(codes.has('@AUD_WEDDING_THEME_VOCAL'))
    // 验证三世新郎共享同一 identityGroupId
    const groomVariants = bank.assets.filter((a) => a.code.startsWith('@CHR_GROOM_'))
    assert.equal(new Set(groomVariants.map((a) => a.identityGroupId)).size, 1)

    // Step 4: gen_asset_images → 婚礼模式强制硬停在 asset_look_lock + 输出合法 PNG 九宫格
    const s4 = await runStoryPipelineAction({ action: 'gen_asset_images', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s4.ok, true)
    assert.equal(s4.stage, 'gen_asset_images')
    assert.equal(s4.waitingCustomerLock, true, '婚礼模式 Step 4 必须硬停等待客户确认锁 ①')
    assert.equal(s4.lockStage, STORY_LOCK_STAGES.ASSET_LOOK_LOCK)
    const assetSheetDims = assertPngMagic(s4.proofSheetPath, '资产定妆九宫格')
    assert.ok(assetSheetDims.width >= 600 && assetSheetDims.height >= 400)

    // 用内置真实 ffprobe 验证纯 JS 编码生成的九宫格 PNG 可完整解码（CRC/zlib 100% 合规，且宿主 TMP 不变）
    const { ffprobe } = resolveBinaries()
    const probePng = await runCommandRedirected(ffprobe, [
      '-v', 'error',
      '-select_streams', 'v:0',
      '-show_entries', 'stream=codec_name,width,height',
      '-of', 'json',
      s4.proofSheetPath,
    ])
    assert.equal(probePng.code, 0, `ffprobe 必须成功解码纯 JS PNG: ${probePng.stderr}`)
    const probedStream = JSON.parse(probePng.stdout || '{}')?.streams?.[0]
    assert.equal(probedStream?.codec_name, 'png')
    assert.equal(Number(probedStream?.width), assetSheetDims.width)
    assert.equal(Number(probedStream?.height), assetSheetDims.height)

    // 锁 ① 未确认时，尝试直接进入 Step 5 必须被阻断
    const blockedStep5 = await runStoryPipelineAction({ action: 'gen_staging_storyboard', projectId, projectDir: projDir })
    assert.equal(blockedStep5.ok, false)
    assert.equal(blockedStep5.blocked, true)
    assert.equal(blockedStep5.code, 'QC_LOCK_BYPASSED')
    assert.equal(blockedStep5.waitingCustomerLock, true)
    assert.equal(blockedStep5.lockStage, STORY_LOCK_STAGES.ASSET_LOOK_LOCK)

    // 调用 confirmLock（别名与 confirmStoryPipelineLock 一致）解锁资产锁 ①
    assert.equal(confirmLock, confirmStoryPipelineLock)
    const unlock1 = confirmLock({
      projectDir: projDir,
      projectId,
      lockStage: STORY_LOCK_STAGES.ASSET_LOOK_LOCK,
      approvedBy: 'wechat_bride',
    })
    assert.equal(unlock1.ok, true)
    assert.equal(unlock1.waitingCustomerLock, false)
    assert.equal(unlock1.locks.assetLookLocked, true)

    // Step 5: gen_staging_storyboard（180° 轴线防穿帮 + 节拍对齐）
    const s5 = await runStoryPipelineAction({ action: 'gen_staging_storyboard', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s5.ok, true)
    assert.equal(s5.stage, 'gen_staging_storyboard')
    assert.equal(s5.axisValidation.ok, true)
    assert.equal(s5.stagingPlans.length, 3)
    assert.ok(s5.shots.length >= 6)
    for (const sh of s5.shots) {
      assert.ok(sh.durationSec > 0 && sh.durationSec <= 5, `镜头 ${sh.shotId} 时长不得超 5s`)
      assert.ok(sh.assetRefs.length >= 2, `镜头 ${sh.shotId} 必须挂齐 @资产`)
      assert.ok(sh.cameraMotion.length > 0)
    }

    // Step 6: gen_keyframes → 婚礼模式强制硬停在 keyframe_lock + 输出关键帧九宫格 PNG
    const s6 = await runStoryPipelineAction({ action: 'gen_keyframes', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s6.ok, true)
    assert.equal(s6.stage, 'gen_keyframes')
    assert.equal(s6.waitingCustomerLock, true, '婚礼模式 Step 6 必须硬停等待客户确认锁 ②')
    assert.equal(s6.lockStage, STORY_LOCK_STAGES.KEYFRAME_LOCK)
    assertPngMagic(s6.proofSheetPath, '分镜关键帧九宫格确认墙')
    assert.ok(s6.shots.every((sh) => sh.firstFramePath && existsSync(path.join(projDir, sh.firstFramePath))))

    // 锁 ② 未确认时，尝试直接跳 Step 8 生视频必须被 QC_LOCK_BYPASSED 硬拦截（0 视频、0 扣费）
    const blockedStep8 = await runStoryPipelineAction({
      action: 'gen_videos_to_timeline',
      projectId,
      projectDir: projDir,
      magpieAvailable: true,
    })
    assert.equal(blockedStep8.ok, false)
    assert.equal(blockedStep8.blocked, true)
    assert.equal(blockedStep8.code, 'QC_LOCK_BYPASSED')
    assert.equal(blockedStep8.clips.length, 0)

    // 通过 action:'confirm_lock' 解锁关键帧锁 ②
    const unlock2 = await runStoryPipelineAction({
      action: 'confirm_lock',
      projectId,
      projectDir: projDir,
      payload: { lockStage: STORY_LOCK_STAGES.KEYFRAME_LOCK, approvedBy: 'wechat_groom' },
    })
    assert.equal(unlock2.ok, true)
    assert.equal(unlock2.waitingCustomerLock, false)
    assert.equal(unlock2.locks.keyframeLocked, true)

    // Step 7: run_preflight_qc（Magpie 在线 → 全绿放行）
    const s7 = await runStoryPipelineAction({
      action: 'run_preflight_qc',
      projectId,
      projectDir: projDir,
      magpieAvailable: true,
      offlineDeterministic: true,
    })
    assert.equal(s7.ok, true)
    assert.equal(s7.qcReport.ok, true)
    assert.equal(s7.qcReport.errorCount, 0)
    assert.equal(s7.qcReport.timelinePreflight.ok, true)
    assert.equal(s7.motionPrompts.length, s6.shots.length)
    assert.match(s7.motionPrompts[0].motionPrompt, /I2V 动态指令/)

    // Step 8: gen_videos_to_timeline → 生成视频 + 入工坊 assets.json 素材池与 script.json 初始时间轴 + 返回单单成本
    const s8 = await runStoryPipelineAction({
      action: 'gen_videos_to_timeline',
      projectId,
      projectDir: projDir,
      magpieAvailable: true,
      offlineDeterministic: true,
    })
    assert.equal(s8.ok, true)
    assert.equal(s8.stage, 'gen_videos_to_timeline')
    assert.equal(s8.clips.length, s6.shots.length)
    assert.ok(s8.clips.every((c) => existsSync(c.videoPath) && statSync(c.videoPath).size > 0))
    assert.equal(s8.costSummary.projectId, projectId)
    assert.equal(s8.costSummary.totalCostCny, 0, '本机免费 Magpie 轨道成本应为 0')
    assert.equal(s8.costSummary.jobCount, s6.shots.length)

    // 校验工坊工程素材池 assets.json 与初始时间轴 script.json 真实写入
    const assetsManifest = readAssets(projDir)
    assert.ok(assetsManifest.items.filter((i) => i.type === 'video').length >= s6.shots.length)
    const scriptData = readScriptJson(projDir).data
    assert.equal(scriptData.scenes.length, s6.shots.length)
    assert.equal(scriptData.fps, 30)
    assert.ok(scriptData.totalDurationInFrames > 0)
    assert.ok(scriptData.scenes.every((sc) => sc.mediaType === 'video' && sc.mediaPath))

    // 状态持久化回读核验
    const persisted = getStoryPipelineState({ projectId, projectDir: projDir })
    assert.equal(persisted.stage, 'gen_videos_to_timeline')
    assert.equal(persisted.clips.length, s6.shots.length)

    // 宿主 TMP 哨兵纹丝不动！
    assert.equal(process.env.TMP, 'C:\\HostSentinelW2ATmp')
    assert.equal(process.env.TEMP, 'C:\\HostSentinelW2ATemp')
    assert.equal(process.env.TMPDIR, 'C:\\HostSentinelW2ATmpdir')
    assert.ok(getWorkbenchTmpDir().endsWith('.tmp'))
  } finally {
    if (origTmp === undefined) delete process.env.TMP
    else process.env.TMP = origTmp
    if (origTemp === undefined) delete process.env.TEMP
    else process.env.TEMP = origTemp
    if (origTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = origTmpdir
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('2. 6 项稿件级本地机检 + 时间线预检硬阻断生视频（0 扣费、0 付费调用）', async () => {
  const projDir = makeTempDir('dsh-w2a-qc-')
  try {
    const projectId = 'order-qc-guard-01'
    // 刻意选 hailuo（不支持 V2V）+ 婚礼模式（未解锁锁 ①/②）
    await runStoryPipelineAction({
      action: 'init_lock',
      projectId,
      projectDir: projDir,
      preset: STORY_PRESETS.WEDDING_FILM,
      payload: { targetVideoEngine: 'hailuo', singleShotMaxSec: 5 },
    })
    await runStoryPipelineAction({ action: 'extract_assets', projectId, projectDir: projDir, offlineDeterministic: true })
    await runStoryPipelineAction({
      action: 'gen_staging_storyboard',
      projectId,
      projectDir: projDir,
      offlineDeterministic: true,
      payload: {
        allowDraftBeforeLock: true,
        shots: [
          {
            shotId: 'SH_BAD_01',
            sceneId: 'SC01',
            durationSec: 9, // 超 5s 上限 -> QC_DURATION_EXCEEDS_ENGINE
            assetRefs: [], // 漏 @资产 -> QC_MISSING_ASSET_REF
            cameraMotion: '', // 漏运镜 -> QC_MISSING_CAMERA_MOTION
            useV2vRef: true, // hailuo 不支持 V2V -> QC_UNSUPPORTED_V2V_ENGINE
            startFrame: 0,
            endFrame: 270,
          },
          {
            shotId: 'SH_BAD_02',
            sceneId: 'SC01',
            durationSec: 4,
            assetRefs: ['@CHR_GROOM_V1_ANCIENT'],
            cameraMotion: 'slow pan',
            startFrame: 200, // 与上一镜重叠 -> TIMELINE_TRACK_OVERLAP
            endFrame: 320,
          },
        ],
      },
    })

    // 执行 Step 7 机检（同时模拟 Magpie 不可用且未开付费回退）
    const qcRes = await runStoryPipelineAction({
      action: 'run_preflight_qc',
      projectId,
      projectDir: projDir,
      magpieAvailable: false,
      allowPaidFallback: false,
      offlineDeterministic: true,
    })
    assert.equal(qcRes.ok, false)
    assert.equal(qcRes.blocked, true)
    const errCodes = new Set(qcRes.qcReport.errors.map((e) => e.code))
    assert.ok(errCodes.has('QC_LOCK_BYPASSED'))
    assert.ok(errCodes.has('QC_PAID_FALLBACK_BLOCKED'))
    assert.ok(errCodes.has('QC_MISSING_ASSET_REF'))
    assert.ok(errCodes.has('QC_DURATION_EXCEEDS_ENGINE'))
    assert.ok(errCodes.has('QC_MISSING_CAMERA_MOTION'))
    assert.ok(errCodes.has('QC_UNSUPPORTED_V2V_ENGINE'))
    assert.ok(errCodes.has('TIMELINE_TRACK_OVERLAP'))

    // 执行 Step 8：必须被机检强阻断，绝不触发任何生视频调用
    let cloudCalls = 0
    const step8Blocked = await runStoryPipelineAction({
      action: 'gen_videos_to_timeline',
      projectId,
      projectDir: projDir,
      magpieAvailable: false,
      allowPaidFallback: false,
      generateCloudMediaFn: async () => {
        cloudCalls++
        throw new Error('should never invoke cloud video generator when QC fails')
      },
    })
    assert.equal(step8Blocked.ok, false)
    assert.equal(step8Blocked.blocked, true)
    assert.equal(step8Blocked.code, 'PAID_FALLBACK_BLOCKED')
    assert.equal(cloudCalls, 0)
  } finally {
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('3. 漫剧 auto_batch 全自动批跑模式（无人工锁硬停 + 显式 allow_paid_fallback 计费汇总）', async () => {
  const projDir = makeTempDir('dsh-w2a-comic-')
  try {
    const projectId = 'comic-ep01-auto'
    const s0 = await runStoryPipelineAction({
      action: 'init_lock',
      projectId,
      projectDir: projDir,
      preset: STORY_PRESETS.COMIC_DRAMA,
      payload: { targetVideoEngine: 'kling', styleAnchorId: 'donghua_3d', singleShotMaxSec: 5 },
    })
    assert.equal(s0.projectLock.approvalMode, 'auto_batch')

    await runStoryPipelineAction({ action: 'gen_script', projectId, projectDir: projDir, offlineDeterministic: true })
    await runStoryPipelineAction({ action: 'gen_music', projectId, projectDir: projDir, offlineDeterministic: true })
    await runStoryPipelineAction({ action: 'extract_assets', projectId, projectDir: projDir, offlineDeterministic: true })

    const s4 = await runStoryPipelineAction({ action: 'gen_asset_images', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s4.ok, true)
    assert.equal(s4.waitingCustomerLock, false, '漫剧 auto_batch 模式 Step 4 不得硬停')
    assert.equal(s4.locks.assetLookLocked, true)
    assertPngMagic(s4.proofSheetPath, '漫剧资产拼图')

    await runStoryPipelineAction({ action: 'gen_staging_storyboard', projectId, projectDir: projDir, offlineDeterministic: true })

    const s6 = await runStoryPipelineAction({ action: 'gen_keyframes', projectId, projectDir: projDir, offlineDeterministic: true })
    assert.equal(s6.ok, true)
    assert.equal(s6.waitingCustomerLock, false, '漫剧 auto_batch 模式 Step 6 不得硬停')
    assert.equal(s6.locks.keyframeLocked, true)
    assertPngMagic(s6.proofSheetPath, '漫剧关键帧拼图')

    // 显式 allow_paid_fallback: true 且 Magpie 离线 → 允许切付费轨道并正确核算单单成本
    const s7 = await runStoryPipelineAction({
      action: 'run_preflight_qc',
      projectId,
      projectDir: projDir,
      magpieAvailable: false,
      allow_paid_fallback: true,
      offlineDeterministic: true,
    })
    assert.equal(s7.ok, true)

    const s8 = await runStoryPipelineAction({
      action: 'gen_videos_to_timeline',
      projectId,
      projectDir: projDir,
      magpieAvailable: false,
      allow_paid_fallback: true,
      offlineDeterministic: true,
    })
    assert.equal(s8.ok, true)
    assert.ok(s8.clips.length >= 4)
    assert.ok(s8.costSummary.videoCostCny > 0, '付费回退轨道应产生大于 0 的单单视频成本')
    assert.equal(s8.costSummary.totalCostCny, s8.costSummary.videoCostCny)
    assert.equal(s8.costSummary.billedJobCount, s8.clips.length)
  } finally {
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('4. `/api/opc/*` 真实 HTTP 路由注册 + 本机回环放行 vs 非本机 403 FORBIDDEN + 统一信封', async () => {
  assert.equal(OPC_ROUTES.length, 4)
  assert.equal(isOpcRoute('/api/opc/quick-cover'), true)
  assert.equal(isOpcRoute('/api/opc/quick-video'), true)
  assert.equal(isOpcRoute('/api/opc/story-pipeline'), true)
  assert.equal(isOpcRoute('/api/opc/order-cost'), true)
  assert.equal(isOpcRoute('/api/video-workbench/state'), false)

  assert.equal(isLoopbackAddress('127.0.0.1'), true)
  assert.equal(isLoopbackAddress('::1'), true)
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true)
  assert.equal(isLoopbackAddress('192.168.1.50'), false)
  assert.equal(isLoopbackAddress('8.8.8.8'), false)

  // registerOpcRoutes 兼容函数回调、Cordis ctx 与独立 Node http.Server
  const registeredByFn = []
  registerOpcRoutes((entry) => registeredByFn.push(entry))
  assert.equal(registeredByFn.length, 4)
  const registeredByCordis = []
  registerOpcRoutes({ connection: { fetch: { register: (entry) => registeredByCordis.push(entry) } } })
  assert.equal(registeredByCordis.length, 4)

  const standaloneServer = createServer()
  registerOpcRoutes(standaloneServer, { magpieAvailable: true })
  await new Promise((r) => standaloneServer.listen(0, '127.0.0.1', r))
  try {
    const port = standaloneServer.address().port
    const okRes = await fetch(`http://127.0.0.1:${port}/api/opc/order-cost?projectId=standalone-srv`)
    assert.equal(okRes.status, 200)
    assertUnifiedEnvelope(await okRes.json(), true)

    const badJsonRes = await fetch(`http://127.0.0.1:${port}/api/opc/quick-cover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    })
    assert.equal(badJsonRes.status, 400)
    const badJsonBody = await badJsonRes.json()
    assertUnifiedEnvelope(badJsonBody, false)
    assert.equal(badJsonBody.code, OPC_ERR_CODES.BAD_REQUEST)

    const badMethodRes = await fetch(`http://127.0.0.1:${port}/api/opc/order-cost`, { method: 'DELETE' })
    assert.equal(badMethodRes.status, 405)
    assertUnifiedEnvelope(await badMethodRes.json(), false)
  } finally {
    await new Promise((r) => standaloneServer.close(r))
  }

  // 非本机 remoteAddress / X-Forwarded-For / Host 必须一律返回 403 FORBIDDEN + 统一信封
  for (const scenario of [
    {
      name: '非本机 remoteAddress (192.168.1.88)',
      req: new Request('http://127.0.0.1:4399/api/opc/order-cost?projectId=demo'),
      opts: { remoteAddress: '192.168.1.88' },
    },
    {
      name: '公网 X-Forwarded-For 代理穿透',
      req: new Request('http://127.0.0.1:4399/api/opc/order-cost?projectId=demo', {
        headers: { 'x-forwarded-for': '203.0.113.42, 127.0.0.1' },
      }),
      opts: { remoteAddress: '127.0.0.1' },
    },
    {
      name: '非本机 Host 头部',
      req: new Request('http://127.0.0.1:4399/api/opc/order-cost?projectId=demo', {
        headers: { host: 'evil.example.com:4399' },
      }),
      opts: { remoteAddress: '127.0.0.1' },
    },
  ]) {
    const res = await handleOpcApiRequest(scenario.req, new URL(scenario.req.url), scenario.opts)
    assert.equal(res.status, 403, `${scenario.name} 必须返回 HTTP 403`)
    const json = await res.json()
    assertUnifiedEnvelope(json, false)
    assert.equal(json.code, OPC_ERR_CODES.FORBIDDEN)
  }

  // 本机回环 IPv4 / IPv6 / IPv4-mapped 放行
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    const req = new Request('http://127.0.0.1:4399/api/opc/order-cost?projectId=loopback-ok', {
      headers: { 'x-request-id': `req-${ip.replace(/[:.]/g, '-')}` },
    })
    const res = await handleOpcApiRequest(req, new URL(req.url), { remoteAddress: ip })
    assert.equal(res.status, 200, `回环地址 ${ip} 必须放行`)
    const json = await res.json()
    assertUnifiedEnvelope(json, true)
    assert.equal(json.code, OPC_ERR_CODES.OK)
    assert.equal(json.data.projectId, 'loopback-ok')
  }
})

test('5. 真实 HTTP 测试 `/api/opc/quick-cover` & `/api/opc/quick-video`：双键硬熔断 + 派工书 & T18 字段兼容', async () => {
  const outDir = makeTempDir('dsh-w2a-opc-quick-')
  let magpieOnline = false

  // 本地 Mock Magpie 健康探针服务器
  const magpieSrv = await startHttpServer((req, res) => {
    if (magpieOnline && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'magpie-free' }] }))
      return
    }
    res.writeHead(503, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'magpie_down' }))
  })

  const opcSrv = await startHttpServer(
    createOpcNodeListener({
      magpieBaseUrl: `${magpieSrv.baseUrl}/v1`,
    }),
  )

  try {
    const postJson = async (pathname, payload) => {
      const r = await fetch(`${opcSrv.baseUrl}${pathname}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Request-Id': 't18-smoke-req' },
        body: JSON.stringify(payload),
      })
      return { status: r.status, body: await r.json() }
    }

    // 5.1 Magpie 离线 + 未显式允许切付费（省略 / false / 字符串 'true'）→ 一律 403 PAID_FALLBACK_BLOCKED
    for (const flags of [{}, { allowPaidFallback: false }, { allow_paid_fallback: false }, { allowPaidFallback: 'true' }]) {
      const coverBlocked = await postJson('/api/opc/quick-cover', {
        title: '高燃封面测试',
        ratio: '3:4',
        outputDir: outDir,
        ...flags,
      })
      assert.equal(coverBlocked.status, 403)
      assertUnifiedEnvelope(coverBlocked.body, false)
      assert.equal(coverBlocked.body.code, OPC_ERR_CODES.PAID_FALLBACK_BLOCKED)

      const vidBlocked = await postJson('/api/opc/quick-video', {
        mode: 'comic_motion',
        ratio: '9:16',
        outputDir: outDir,
        ...flags,
      })
      assert.equal(vidBlocked.status, 403)
      assertUnifiedEnvelope(vidBlocked.body, false)
      assert.equal(vidBlocked.body.code, OPC_ERR_CODES.PAID_FALLBACK_BLOCKED)
    }

    // 5.2 Magpie 离线 + 双键任一显式 === true → 放行切付费
    const coverPaidSnake = await postJson('/api/opc/quick-cover', {
      title: '显式 snake_case 封面',
      subtitle: '副标题测试',
      ratio: '3:4',
      stylePreset: 'french_wedding',
      outputDir: outDir,
      allow_paid_fallback: true,
    })
    assert.equal(coverPaidSnake.status, 200)
    assertUnifiedEnvelope(coverPaidSnake.body, true)
    assert.equal(coverPaidSnake.body.data.paidFallbackUsed, true)
    assert.equal(coverPaidSnake.body.data.width, 1080)
    assert.equal(coverPaidSnake.body.data.height, 1440)
    assert.equal(coverPaidSnake.body.data.coverPaths.length, 1)
    assert.equal(coverPaidSnake.body.data.artifacts.length, 1)
    assertPngMagic(coverPaidSnake.body.data.coverPaths[0], 'quick-cover 3:4 PNG')

    const vidPaidCamel = await postJson('/api/opc/quick-video', {
      mode: 'drama_narration',
      ratio: '9:16',
      outputDir: outDir,
      allowPaidFallback: true,
    })
    assert.equal(vidPaidCamel.status, 200)
    assertUnifiedEnvelope(vidPaidCamel.body, true)
    assert.equal(vidPaidCamel.body.data.paidFallbackUsed, true)
    assert.ok(vidPaidCamel.body.data.jobId.startsWith('qvid-'))
    assert.equal(vidPaidCamel.body.data.status, 'done')
    assert.ok(existsSync(vidPaidCamel.body.data.outputMp4Path))
    assert.ok(vidPaidCamel.body.data.estimatedCostCny > 0)

    // 5.3 Magpie 恢复在线 → 默认 allowPaidFallback=false 自动走免费号池 + 完美兼容总控台 T18 字段
    magpieOnline = true

    const t18Cover = await postJson('/api/opc/quick-cover', {
      title: '总控台 T18 封面',
      prompt: '暗金墨韵国潮封面',
      skin: 'ink-loom',
      outputDir: outDir,
      allow_paid_fallback: false,
      allowPaidFallback: false,
    })
    assert.equal(t18Cover.status, 200)
    assertUnifiedEnvelope(t18Cover.body, true)
    assert.equal(t18Cover.body.data.computeTrack, 'local-magpie')
    assert.equal(t18Cover.body.data.paidFallbackUsed, false)
    assert.equal(t18Cover.body.data.skin, 'ink-loom')
    assert.equal(t18Cover.body.data.artifacts.length, 1)
    assertPngMagic(t18Cover.body.data.coverPaths[0], 'T18 ink-loom cover')

    const t18Video = await postJson('/api/opc/quick-video', {
      title: '总控台 T18 快剪',
      prompt: '赛博朋克短剧片头',
      skin: 'nova-deck',
      render_type: 'video',
      outputDir: outDir,
      allow_paid_fallback: false,
      allowPaidFallback: false,
    })
    assert.equal(t18Video.status, 200)
    assertUnifiedEnvelope(t18Video.body, true)
    assert.equal(t18Video.body.data.computeTrack, 'local-magpie')
    assert.equal(t18Video.body.data.estimatedCostCny, 0)
    assert.equal(t18Video.body.data.artifacts.length, 1)
    assert.ok(existsSync(t18Video.body.data.outputMp4Path))
  } finally {
    await opcSrv.close()
    await magpieSrv.close()
    rmSync(outDir, { recursive: true, force: true })
  }
})

test('6. 真实 HTTP 端到端 `/api/opc/story-pipeline` & `GET/POST /api/opc/order-cost`（含 T36/T37 与多单隔离聚合）', async () => {
  const wsDir = makeTempDir('dsh-w2a-opc-ws-')
  let magpieOnline = false

  const opcSrv = await startHttpServer(
    createOpcNodeListener({
      workspaceDir: wsDir,
      probeMagpieFn: async () => ({ available: magpieOnline, baseUrl: 'http://127.0.0.1:3425/v1', error: magpieOnline ? '' : 'offline' }),
    }),
  )

  try {
    const callPipeline = async (payload) => {
      const r = await fetch(`${opcSrv.baseUrl}/api/opc/story-pipeline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      return { status: r.status, body: await r.json() }
    }

    const projectId = 'http-wedding-order-99'
    const projectDir = path.join(wsDir, projectId)

    // 跑通全部 V2.0 动作（含 write_script / polish_script + Step 0~8 + confirm_lock，验证 HTTP 契约字段）
    assert.equal(STORY_PIPELINE_ACTIONS.length, 12)
    assert.ok(STORY_PIPELINE_ACTIONS.includes('write_script'))
    assert.ok(STORY_PIPELINE_ACTIONS.includes('polish_script'))
    const r0 = await callPipeline({ action: 'init_lock', projectId, projectDir, preset: 'wedding_film', payload: { singleShotMaxSec: 5 } })
    assert.equal(r0.status, 200)
    assertUnifiedEnvelope(r0.body, true)

    assert.equal((await callPipeline({ action: 'gen_script', projectId, projectDir, offlineDeterministic: true })).status, 200)
    assert.equal((await callPipeline({ action: 'gen_music', projectId, projectDir, offlineDeterministic: true })).status, 200)
    assert.equal((await callPipeline({ action: 'extract_assets', projectId, projectDir, offlineDeterministic: true })).status, 200)

    const r4 = await callPipeline({ action: 'gen_asset_images', projectId, projectDir, offlineDeterministic: true })
    assert.equal(r4.status, 200)
    assert.equal(r4.body.data.waitingCustomerLock, true)
    assert.equal(r4.body.data.lockStage, 'asset_look_lock')
    assertPngMagic(r4.body.data.proofSheetPath, 'HTTP Step4 九宫格')

    const c1 = await callPipeline({ action: 'confirm_lock', projectId, projectDir, payload: { lockStage: 'asset_look_lock' } })
    assert.equal(c1.status, 200)
    assert.equal(c1.body.data.waitingCustomerLock, false)

    assert.equal((await callPipeline({ action: 'gen_staging_storyboard', projectId, projectDir, offlineDeterministic: true })).status, 200)

    const r6 = await callPipeline({ action: 'gen_keyframes', projectId, projectDir, offlineDeterministic: true })
    assert.equal(r6.status, 200)
    assert.equal(r6.body.data.waitingCustomerLock, true)
    assert.equal(r6.body.data.lockStage, 'keyframe_lock')
    assertPngMagic(r6.body.data.proofSheetPath, 'HTTP Step6 关键帧确认墙')

    const c2 = await callPipeline({ action: 'confirm_lock', projectId, projectDir, payload: { lockStage: 'keyframe_lock' } })
    assert.equal(c2.status, 200)
    assert.equal(c2.body.data.waitingCustomerLock, false)

    // Magpie 离线且未传 allowPaidFallback → Step 8 必须返回 HTTP 403 PAID_FALLBACK_BLOCKED
    const r8Blocked = await callPipeline({ action: 'gen_videos_to_timeline', projectId, projectDir, offlineDeterministic: true })
    assert.equal(r8Blocked.status, 403)
    assertUnifiedEnvelope(r8Blocked.body, false)
    assert.equal(r8Blocked.body.code, OPC_ERR_CODES.PAID_FALLBACK_BLOCKED)

    // 显式 allow_paid_fallback: true → Step 8 顺利跑通并计费入账
    const r8Paid = await callPipeline({
      action: 'gen_videos_to_timeline',
      projectId,
      projectDir,
      allow_paid_fallback: true,
      offlineDeterministic: true,
    })
    assert.equal(r8Paid.status, 200)
    assertUnifiedEnvelope(r8Paid.body, true)
    assert.ok(r8Paid.body.data.clips.length >= 6)
    assert.ok(r8Paid.body.data.costSummary.videoCostCny > 0)

    // 额外写入同项目的图像/音频付费任务 + 另一个项目的干扰任务，核验 GET & POST /api/opc/order-cost 精确聚合
    const imgJob = createLedgerJob(projectDir, {
      projectId,
      category: 'image',
      kind: 'image',
      provider: 'heyang-compute-image',
      costCny: 0.6,
      paid: true,
    })
    updateLedgerJob(projectDir, imgJob.id, { status: LEDGER_STATUS.COMPLETED })

    const audJob = createLedgerJob(projectDir, {
      projectId,
      category: 'audio',
      kind: 'music',
      provider: 'minimax-music',
      costCny: 0.5,
      paid: true,
    })
    updateLedgerJob(projectDir, audJob.id, { status: LEDGER_STATUS.COMPLETED })

    // 干扰项目（不得计入当前 projectId！）
    const otherJob = createLedgerJob(projectDir, {
      projectId: 'other-order-999',
      category: 'video',
      kind: 'video',
      provider: 'runway-video',
      costCny: 99.9,
      paid: true,
    })
    updateLedgerJob(projectDir, otherJob.id, { status: LEDGER_STATUS.COMPLETED })

    const expectedVideoCost = r8Paid.body.data.costSummary.videoCostCny
    const expectedTotal = Number((expectedVideoCost + 0.6 + 0.5).toFixed(4))

    const getCostRes = await fetch(
      `${opcSrv.baseUrl}/api/opc/order-cost?projectId=${encodeURIComponent(projectId)}&projectDir=${encodeURIComponent(projectDir)}`,
    )
    assert.equal(getCostRes.status, 200)
    const getCostJson = await getCostRes.json()
    assertUnifiedEnvelope(getCostJson, true)
    assert.equal(getCostJson.data.projectId, projectId)
    assert.equal(getCostJson.data.imageCostCny, 0.6)
    assert.equal(getCostJson.data.audioCostCny, 0.5)
    assert.equal(getCostJson.data.videoCostCny, expectedVideoCost)
    assert.equal(getCostJson.data.totalCostCny, expectedTotal)
    assert.ok(Array.isArray(getCostJson.data.breakdown) && getCostJson.data.breakdown.length >= 8)

    const postCostRes = await fetch(`${opcSrv.baseUrl}/api/opc/order-cost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, projectDir }),
    })
    assert.equal(postCostRes.status, 200)
    const postCostJson = await postCostRes.json()
    assertUnifiedEnvelope(postCostJson, true)
    assert.equal(postCostJson.data.totalCostCny, expectedTotal)

    // 兼容总控台 T36 简化调用（无 action）& T37 估算调用（无 projectId）
    magpieOnline = true
    const t36Res = await callPipeline({
      title: 'T36 直调微电影测试',
      script: '一段关于春天的故事',
      stage_lock: 'stage1_script',
      projectDir: path.join(wsDir, 't36-demo'),
      offlineDeterministic: true,
    })
    assert.equal(t36Res.status, 200)
    assertUnifiedEnvelope(t36Res.body, true)
    assert.equal(t36Res.body.data.stage, 'gen_script')

    const t37Res = await fetch(`${opcSrv.baseUrl}/api/opc/order-cost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ duration_sec: 120, shot_count: 24, tier: 'standard' }),
    })
    assert.equal(t37Res.status, 200)
    const t37Json = await t37Res.json()
    assertUnifiedEnvelope(t37Json, true)
    assert.equal(t37Json.data.estimated, true)
    assert.ok(t37Json.data.totalCostCny > 0)
  } finally {
    await opcSrv.close()
    rmSync(wsDir, { recursive: true, force: true })
  }
})

test('7. [P1 回归] quick-cover 云端 fileOutput 契约 + Step 2 gen_music 双键硬熔断 + Step 2/4/6 自定义 magpieBaseUrl 透传', async () => {
  const dir = makeTempDir('dsh-w2a-p1-reg-')
  const customMagpieUrl = 'http://127.0.0.1:59999/v1'
  const png1pxBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

  try {
    // 7.1 quick-cover 云端调用：断言传 fileOutput（非 fileOut）、subdir !== '.'，并真实走通 generateCloudMediaAsset
    const spyCalls = []
    const spyCoverReq = new Request('http://127.0.0.1:4399/api/opc/quick-cover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '云端封面契约校验',
        ratio: '3:4',
        outputDir: dir,
        useCloudMedia: true,
        allowPaidFallback: false,
      }),
    })
    const spyCoverRes = await handleOpcApiRequest(spyCoverReq, new URL(spyCoverReq.url), {
      remoteAddress: '127.0.0.1',
      magpieAvailable: true,
      magpieBaseUrl: customMagpieUrl,
      generateCloudMediaFn: async (args) => {
        spyCalls.push(args)
        const absOut = path.join(dir, args.fileOutput.subdir, `${args.fileOutput.prefix}.png`)
        return { ok: true, path: `${args.fileOutput.subdir}/${args.fileOutput.prefix}.png`, absolutePath: absOut }
      },
    })
    assert.equal(spyCoverRes.status, 200)
    const spyCoverJson = await spyCoverRes.json()
    assertUnifiedEnvelope(spyCoverJson, true)
    assert.equal(spyCalls.length, 1)
    assert.ok(spyCalls[0].fileOutput && typeof spyCalls[0].fileOutput === 'object', '必须传入 fileOutput 而非 fileOut')
    assert.equal(spyCalls[0].fileOut, undefined, '严禁再使用失效参数 fileOut')
    assert.notEqual(spyCalls[0].fileOutput.subdir, '.', 'fileOutput.subdir 绝不可为 "."')
    assert.equal(spyCalls[0].fileOutput.subdir, 'covers')
    assert.equal(spyCalls[0].magpieBaseUrl, customMagpieUrl)
    assert.ok(spyCoverJson.data.coverPaths[0].includes(`${path.sep}covers${path.sep}`))

    // 7.1b 真实对接 cloud-media.js `generateCloudMediaAsset`（mock fetchImpl，0 外网），验真不抛出 subdir 校验错且文件真实落盘在 covers/
    const realFetchUrls = []
    const realCoverReq = new Request('http://127.0.0.1:4399/api/opc/quick-cover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '真实 cloud-media fileOutput 落盘校验',
        ratio: '3:4',
        outputDir: dir,
        useCloudMedia: true,
        providerOverride: {
          providerId: 'local-magpie-image',
          protocol: 'openai-image',
          baseUrl: customMagpieUrl,
          endpoint: '/images/generations',
          model: 'magpie-image-v1',
          apiKey: '',
        },
      }),
    })
    const realCoverRes = await handleOpcApiRequest(realCoverReq, new URL(realCoverReq.url), {
      remoteAddress: '127.0.0.1',
      magpieBaseUrl: customMagpieUrl,
      fetchImpl: async (url) => {
        const u = String(url)
        realFetchUrls.push(u)
        if (u.startsWith(`${customMagpieUrl}/models`)) {
          return new Response(JSON.stringify({ object: 'list', data: [{ id: 'magpie-image-v1' }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        if (u.startsWith(`${customMagpieUrl}/images/generations`)) {
          return new Response(JSON.stringify({ data: [{ b64_json: png1pxBase64 }] }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          })
        }
        throw new Error(`unexpected fetch url: ${u}`)
      },
    })
    assert.equal(realCoverRes.status, 200, '真实对接 generateCloudMediaAsset 必须成功')
    const realCoverJson = await realCoverRes.json()
    assertUnifiedEnvelope(realCoverJson, true)
    assert.ok(realFetchUrls.some((u) => u.startsWith(`${customMagpieUrl}/models`)), '探针必须命中自定义 magpieBaseUrl')
    assert.ok(existsSync(realCoverJson.data.coverPaths[0]), '云端生图封面必须真实落盘')
    assert.ok(realCoverJson.data.coverPaths[0].includes(`${path.sep}covers${path.sep}`))

    // 7.2 Step 2 gen_music 双键熔断：Magpie 不可用且 allowPaidFallback=false 时必须抛 PAID_FALLBACK_BLOCKED 且 0 调用 generateCloudMediaFn
    const projMusic = path.join(dir, 'music-guard-proj')
    let musicCloudCalls = 0
    await assert.rejects(
      () =>
        runStoryPipelineAction({
          action: 'gen_music',
          projectId: 'music-guard-01',
          projectDir: projMusic,
          magpieAvailable: false,
          allowPaidFallback: false,
          magpieBaseUrl: customMagpieUrl,
          generateCloudMediaFn: async () => {
            musicCloudCalls++
            return { ok: true, path: 'assets/audio/should-not-run.mp3' }
          },
        }),
      (err) => err?.code === 'PAID_FALLBACK_BLOCKED',
    )
    assert.equal(musicCloudCalls, 0, 'Step 2 被双键熔断后绝不可调用 generateCloudMediaFn')

    // 7.3 Step 2 / Step 4 / Step 6 自定义 magpieBaseUrl 透传验证（绝不静默回退默认 3425）
    const projBaseUrl = path.join(dir, 'baseurl-proj')
    const seenProbeBaseUrls = []
    const seenGenBaseUrls = []
    const probeSpy = async ({ baseUrl }) => {
      seenProbeBaseUrls.push(baseUrl)
      return { available: true, baseUrl }
    }
    const genSpy = async (args) => {
      seenGenBaseUrls.push({ category: args.category, magpieBaseUrl: args.magpieBaseUrl })
      return { ok: true, path: '' }
    }

    await runStoryPipelineAction({
      action: 'init_lock',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      preset: STORY_PRESETS.COMIC_DRAMA,
    })
    await runStoryPipelineAction({
      action: 'gen_music',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      magpieBaseUrl: customMagpieUrl,
      probeMagpieFn: probeSpy,
      generateCloudMediaFn: genSpy,
      offlineDeterministic: true,
    })
    await runStoryPipelineAction({
      action: 'extract_assets',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      offlineDeterministic: true,
    })
    await runStoryPipelineAction({
      action: 'gen_asset_images',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      magpieBaseUrl: customMagpieUrl,
      probeMagpieFn: probeSpy,
      generateCloudMediaFn: genSpy,
      offlineDeterministic: true,
    })
    await runStoryPipelineAction({
      action: 'gen_staging_storyboard',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      offlineDeterministic: true,
    })
    await runStoryPipelineAction({
      action: 'gen_keyframes',
      projectId: 'baseurl-test',
      projectDir: projBaseUrl,
      magpieBaseUrl: customMagpieUrl,
      probeMagpieFn: probeSpy,
      generateCloudMediaFn: genSpy,
      offlineDeterministic: true,
    })

    assert.ok(seenProbeBaseUrls.length >= 3, 'Step 2 / 4 / 6 均应触发 Magpie 探针')
    assert.ok(seenProbeBaseUrls.every((u) => u === customMagpieUrl), `所有探针必须命中 ${customMagpieUrl}，实得: ${seenProbeBaseUrls.join(', ')}`)
    assert.ok(seenGenBaseUrls.length >= 3, 'Step 2 / 4 / 6 均应调用 genFn')
    assert.ok(seenGenBaseUrls.every((x) => x.magpieBaseUrl === customMagpieUrl), '所有 genFn 调用均必须收到自定义 magpieBaseUrl')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
