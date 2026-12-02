/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 【Wave 1B 独立底座自动化单测：E-01 宿主TMP零污染 + ADU-P1-03 时间线预检 + 三类资产与三世变体 + 洁净室八步机检】
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { loadEnv, getWorkbenchTmpDir, withWorkbenchTmpEnv } from '../packages/shared/index.js'
import {
  computeDhash64FromGray9x8,
  hammingDistance64,
  runTimelinePreflight,
} from '../packages/dsh-tool-media/timeline-preflight.js'
import {
  upsertStoryAsset,
  resolveStoryPromptAssets,
  markOrderDeliveredForPrivacyCleanup,
  checkPortraitCleanupDue,
} from '../packages/dsh-tool-media/story-asset-bank.js'
import {
  STORY_PRESETS,
  buildProjectLock,
  runScriptPreflightQc,
  OFFICIAL_V1_TEMPLATES,
  saveTemplatesToFile,
  loadTemplatesFromFile,
} from '../packages/dsh-tool-media/story-prompt-templates.js'

test('1. [E-01 P0] loadEnv() 严禁改写宿主 process.env.TMP/TEMP/TMPDIR，且 withWorkbenchTmpEnv 仅收敛子进程', () => {
  const origTmp = process.env.TMP
  const origTemp = process.env.TEMP
  const origTmpdir = process.env.TMPDIR
  try {
    process.env.TMP = 'C:\\HostSentinelTmp'
    process.env.TEMP = 'C:\\HostSentinelTemp'
    process.env.TMPDIR = 'C:\\HostSentinelTmpdir'

    loadEnv(true)

    assert.equal(process.env.TMP, 'C:\\HostSentinelTmp', '宿主 TMP 必须纹丝不动')
    assert.equal(process.env.TEMP, 'C:\\HostSentinelTemp', '宿主 TEMP 必须纹丝不动')
    assert.equal(process.env.TMPDIR, 'C:\\HostSentinelTmpdir', '宿主 TMPDIR 必须纹丝不动')

    const childEnv = withWorkbenchTmpEnv(process.env)
    assert.equal(childEnv.TMP, getWorkbenchTmpDir())
    assert.equal(childEnv.TEMP, getWorkbenchTmpDir())
    assert.equal(childEnv.TMPDIR, getWorkbenchTmpDir())
    // 再次确认调用 withWorkbenchTmpEnv 也没污染宿主
    assert.equal(process.env.TMP, 'C:\\HostSentinelTmp')
  } finally {
    if (origTmp === undefined) delete process.env.TMP
    else process.env.TMP = origTmp
    if (origTemp === undefined) delete process.env.TEMP
    else process.env.TEMP = origTemp
    if (origTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = origTmpdir
  }
})

test('2. [ADU-P1-03] 渲染前时间线预检：首尾相接0误报、真实重叠/越界硬拦、真实fps换算与64-bit dHash聚类', () => {
  // 正常连续 30fps scenes 首尾相接 → 0 硬错误 0 误报
  const cleanReport = runTimelinePreflight({
    fps: 30,
    totalFrames: 300,
    allowGaps: false,
    clips: [
      { id: 's1', trackId: 'main', startFrame: 0, endFrame: 150 },
      { id: 's2', trackId: 'main', startFrame: 150, endFrame: 300 },
    ],
  })
  assert.equal(cleanReport.ok, true)
  assert.equal(cleanReport.status, 'pass')

  // 制造真实重叠 + 越界 + 闪帧 + 连续 4 碎剪 + 超长片段 + 近重复 dHash
  const g1 = new Uint8Array(72).map((_, i) => (i % 9) * 28)
  const g2 = new Uint8Array(g1) // 完全一致 0 汉明距
  const h1 = computeDhash64FromGray9x8(g1)
  const h2 = computeDhash64FromGray9x8(g2)
  assert.equal(hammingDistance64(h1, h2), 0)

  const dirtyReport = runTimelinePreflight({
    fps: 25,
    totalFrames: 1000,
    allowGaps: true,
    clips: [
      { id: 'c1', trackId: 'v1', startFrame: 0, endFrame: 10, dhash: h1 }, // <0.5s 闪帧
      { id: 'c2', trackId: 'v1', startFrame: 8, endFrame: 22, dhash: h2 }, // 真实重叠 + 碎剪
      { id: 'c3', trackId: 'v1', startFrame: 22, endFrame: 34 },
      { id: 'c4', trackId: 'v1', startFrame: 34, endFrame: 46 },           // 连续 4 个碎剪
      { id: 'c5', trackId: 'v1', startFrame: 120, endFrame: 600 },         // 前置长间隙 + >15s 超长
      { id: 'c6', trackId: 'v1', startFrame: 950, endFrame: 1050 },        // 越界
    ],
  })
  assert.equal(dirtyReport.ok, false)
  const ruleIds = new Set(dirtyReport.issues.map((x) => x.ruleId))
  assert.ok(ruleIds.has('track-overlap'))
  assert.ok(ruleIds.has('clip-out-of-bounds'))
  assert.ok(ruleIds.has('flash-frame'))
  assert.ok(ruleIds.has('rapid-cuts'))
  assert.ok(ruleIds.has('long-gap'))
  assert.ok(ruleIds.has('overlong-clip'))
  assert.ok(ruleIds.has('near-duplicate-shots'))
})

test('3. 三类资产库与三世变体跨时期共享新人正脸参考图 + 交付隐私清理到期检查', () => {
  const projDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-story-assets-'))
  try {
    upsertStoryAsset(projDir, {
      kind: 'CHR',
      code: 'GROOM_V1_ANCIENT',
      name: '新郎·第一世仙侠',
      identityGroupId: 'groom_real_face',
      eraTag: 'V1_ANCIENT',
      refPhotos: ['private-portraits/groom_id_front.jpg'],
      lockedPrimaryImage: 'assets/groom_v1_look.png',
      customerLocked: true,
      description: '白衣仙侠玉冠',
    })
    upsertStoryAsset(projDir, {
      kind: 'CHR',
      code: 'GROOM_V3_MODERN',
      name: '新郎·第三世现代礼服',
      identityGroupId: 'groom_real_face',
      eraTag: 'V3_MODERN',
      lockedPrimaryImage: 'assets/groom_v3_tuxedo.png',
      customerLocked: true,
      description: '法式黑色高定礼服',
    })
    upsertStoryAsset(projDir, {
      kind: 'SCN',
      code: 'BAMBOO_COURTYARD',
      name: '青竹烟雨亭',
      lockedPrimaryImage: 'assets/scn_bamboo.png',
      description: '晨雾竹林古亭',
    })

    // 仅提及第三世新郎与古亭时，应自动继承同 identityGroupId 的新人原始正脸照以保持五官一致！
    const resolved = resolveStoryPromptAssets(projDir, '@CHR_GROOM_V3_MODERN 在 @SCN_BAMBOO_COURTYARD 回眸微笑')
    assert.equal(resolved.matchedAssets.length, 2)
    assert.ok(resolved.referenceImages.includes('assets/groom_v3_tuxedo.png'))
    assert.ok(resolved.referenceImages.includes('private-portraits/groom_id_front.jpg'))
    assert.ok(resolved.referenceImages.includes('assets/scn_bamboo.png'))

    const pastIso = new Date(Date.now() - 20 * 86400 * 1000).toISOString()
    markOrderDeliveredForPrivacyCleanup(projDir, { retentionDays: 14, deliveredAt: pastIso })
    assert.equal(checkPortraitCleanupDue(projDir).due, true)
  } finally {
    fs.rmSync(projDir, { recursive: true, force: true })
  }
})

test('4. 洁净室八步模板导入导出 + 6项本地机检门禁（防越锁/超单镜时长/不兼容V2V/防静默付费）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-templates-'))
  try {
    assert.equal(Object.keys(OFFICIAL_V1_TEMPLATES.steps).length, 8)
    const tplFile = path.join(dir, 'custom-templates.json')
    saveTemplatesToFile(tplFile, { steps: { step1_script: { ...OFFICIAL_V1_TEMPLATES.steps.step1_script, title: '定制版剧本推理' } } })
    const loaded = loadTemplatesFromFile(tplFile)
    assert.equal(loaded.steps.step1_script.title, '定制版剧本推理')

    // 婚礼模式：未锁图 + 超单镜时长 + 不兼容 V2V + Magpie 断线未允许付费 → 必须全部精准拦截！
    const lock = buildProjectLock({ preset: STORY_PRESETS.WEDDING_FILM, targetVideoEngine: 'hailuo', singleShotMaxSec: 5 })
    const badQc = runScriptPreflightQc({
      projectLock: lock,
      knownAssetCodes: ['@CHR_GROOM_V1'],
      locksConfirmed: { assetLookLocked: false, keyframeLocked: false },
      allowPaidFallback: false,
      magpieAvailable: false,
      shots: [
        { shotId: 'SH01', durationSec: 8, assetRefs: [], cameraMotion: '', useV2vRef: true },
      ],
    })
    assert.equal(badQc.ok, false)
    const codes = new Set(badQc.errors.map((e) => e.code))
    assert.ok(codes.has('QC_LOCK_BYPASSED'))
    assert.ok(codes.has('QC_PAID_FALLBACK_BLOCKED'))
    assert.ok(codes.has('QC_MISSING_ASSET_REF'))
    assert.ok(codes.has('QC_DURATION_EXCEEDS_ENGINE'))
    assert.ok(codes.has('QC_MISSING_CAMERA_MOTION'))
    assert.ok(codes.has('QC_UNSUPPORTED_V2V_ENGINE'))

    // 全部达标后必须放行
    const goodQc = runScriptPreflightQc({
      projectLock: buildProjectLock({ preset: STORY_PRESETS.WEDDING_FILM, targetVideoEngine: 'seedance', singleShotMaxSec: 5 }),
      knownAssetCodes: ['@CHR_GROOM_V1', '@SCN_GARDEN'],
      locksConfirmed: { assetLookLocked: true, keyframeLocked: true },
      allowPaidFallback: false,
      magpieAvailable: true,
      shots: [
        { shotId: 'SH01', durationSec: 5, assetRefs: ['@CHR_GROOM_V1', '@SCN_GARDEN'], cameraMotion: 'slow dolly in', useV2vRef: true },
      ],
    })
    assert.equal(goodQc.ok, true)
    assert.equal(goodQc.status, 'pass')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
