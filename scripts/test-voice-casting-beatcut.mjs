#!/usr/bin/env node
/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【多角色情感配音与声纹锁 + 本机免费 Magpie 生图多图参考 + 双模式 A/B + 强拍快切剪辑闭环单测】
 * 100% 离线/本地 Mock HTTP 与内置 FFmpeg 验证，0 外部付费调用，严守宿主 TMP 与开源路径卫生红线。
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { probeAudioDuration, resolveBinaries, runCommandRedirected, withWorkbenchTmpEnv } from '../packages/shared/index.js'
import {
  BUILTIN_TTS_ENGINES,
  normalizeVoiceEmotion,
  resolveTtsEngineWithGuard,
  STORY_VOICE_EMOTIONS,
  VOICE_ENGINE_TIERS,
} from '../packages/dsh-tool-local-tts/index.js'
import { generateSfxWav } from '../packages/dsh-tool-media/audio-synth.js'
import { buildDualTrackCategoryPresets } from '../packages/dsh-tool-media/cloud-config-file.js'
import { generateCloudMediaAsset, resolveReferenceImageCapability } from '../packages/dsh-tool-media/cloud-media.js'
import {
  AUDIO_VISUAL_MODES,
  buildCompositeReferenceBoardPng,
  buildVisualConditionedMotionPrompt,
  generateBeatCutStoryboardShots,
  isValidPngFile,
  renderBeatCutMasterVideo,
  renderPurePngCard,
  resolveVoiceCastingMap,
  runStoryPipelineAction,
  STORY_LOCK_STAGES,
  STORY_PIPELINE_EXTENDED_ACTIONS,
  upsertVoiceCasting,
} from '../packages/dsh-tool-media/story-production-pipeline.js'
import { resolveStoryPromptAssets, upsertStoryAsset } from '../packages/dsh-tool-media/story-asset-bank.js'
import { MODEL_PRIORITY_GUIDE, runScriptPreflightQc } from '../packages/dsh-tool-media/story-prompt-templates.js'
import { handleOpcApiRequest } from '../packages/dsh-web-video-workbench/lib/routes-opc.js'

const TMP_ROOT = join(process.cwd(), '.tmp', 'test-voice-beatcut')
mkdirSync(TMP_ROOT, { recursive: true })

function makeTempProj(prefix) {
  return mkdtempSync(join(TMP_ROOT, `${prefix}-`))
}

test('1. 配音引擎分级协议 + 6维情绪规范化 + 本机 IndexTTS-2.5 可用时严禁静默降级 Edge-TTS', () => {
  assert.ok(VOICE_ENGINE_TIERS.local_zero_cost.includes('indextts25'))
  assert.ok(VOICE_ENGINE_TIERS.local_zero_cost.includes('cosyvoice2'))
  assert.ok(VOICE_ENGINE_TIERS.local_zero_cost.includes('gptvoice'))
  assert.ok(VOICE_ENGINE_TIERS.commercial_drama_api.includes('doubao-tts'))
  assert.ok(VOICE_ENGINE_TIERS.commercial_drama_api.includes('minimax-tts'))
  assert.ok(VOICE_ENGINE_TIERS.commercial_drama_api.includes('fish-audio'))
  assert.ok(VOICE_ENGINE_TIERS.offline_fallback_only.includes('edge-tts'))

  const builtinIds = new Set(BUILTIN_TTS_ENGINES.map((e) => e.id))
  assert.ok(builtinIds.has('indextts25') && builtinIds.has('cosyvoice2') && builtinIds.has('fish-audio') && builtinIds.has('edge-tts'))
  assert.ok(MODEL_PRIORITY_GUIDE.voiceSynthesisAndCasting?.localZeroCost?.length >= 3)

  for (const key of ['neutral', 'tender', 'sorrow', 'joy', 'intense', 'whisper']) {
    assert.equal(normalizeVoiceEmotion(key).key, key)
    assert.ok(Array.isArray(STORY_VOICE_EMOTIONS[key].emoVector) && STORY_VOICE_EMOTIONS[key].emoVector.length === 8)
  }
  assert.equal(normalizeVoiceEmotion('温柔').key, 'tender')
  assert.equal(normalizeVoiceEmotion('愤怒').key, 'intense')
  assert.equal(normalizeVoiceEmotion('伤心').key, 'sorrow')

  // 本机 IndexTTS-2.5 可用时请求 edge-tts 且未显式 allowFallbackDowngrade 必须硬拦截
  assert.throws(
    () => resolveTtsEngineWithGuard('edge-tts', { installedOverride: true, allowFallbackDowngrade: false }),
    (err) => err?.code === 'TTS_SILENT_DOWNGRADE_BLOCKED',
  )
  // 显式允许降级或本机未安装时才放行
  const okExplicit = resolveTtsEngineWithGuard('edge-tts', { installedOverride: true, allowFallbackDowngrade: true })
  assert.equal(okExplicit.engineId, 'edge-tts')
  const okPrimary = resolveTtsEngineWithGuard('indextts25', { installedOverride: true })
  assert.equal(okPrimary.engineId, 'indextts25')
})

test('2. 角色声纹锁定合同 (voiceCasting) + 全片资产强一致参照板与视觉 DNA 硬约束', async () => {
  const dir = makeTempProj('voice-asset-lock')
  try {
    const faceImg = renderPurePngCard(join(dir, 'refs', 'groom-face.png'), { width: 256, height: 256, badge: 'FACE' }).path
    const lookImg = renderPurePngCard(join(dir, 'refs', 'groom-v1.png'), { width: 256, height: 256, badge: 'V1' }).path
    const scnImg = renderPurePngCard(join(dir, 'refs', 'bamboo-scn.png'), { width: 256, height: 256, badge: 'SCN' }).path
    const prpImg = renderPurePngCard(join(dir, 'refs', 'jade-prp.png'), { width: 256, height: 256, badge: 'PRP' }).path

    upsertStoryAsset(dir, {
      kind: 'CHR',
      code: '@CHR_GROOM_V1',
      name: '林墨·第一世',
      identityGroupId: 'groom_real_face',
      eraTag: 'V1_ANCIENT',
      lockedPrimaryImage: lookImg,
      refPhotos: [faceImg],
      description: '月白锦绣汉服，玉冠束发',
      visualDna: { hair: 'black topknot jade crown', outfit: 'moon-white silk hanfu' },
    })
    upsertStoryAsset(dir, {
      kind: 'SCN',
      code: '@SCN_BAMBOO',
      name: '青竹烟雨古亭',
      lockedPrimaryImage: scnImg,
      description: '晨雾翠竹古亭逆光花瓣',
    })
    upsertStoryAsset(dir, {
      kind: 'PRP',
      code: '@PRP_JADE',
      name: '雕花羊脂玉佩',
      lockedPrimaryImage: prpImg,
      description: '云纹羊脂玉佩',
    })

    // 锁定 3 组角色声纹合同
    upsertVoiceCasting(dir, { code: '@AUD_NARRATOR', role: 'narrator', engine: 'indextts25', voiceId: 'narrator_warm_01', defaultEmotion: 'tender', defaultEmoAlpha: 0.68 })
    upsertVoiceCasting(dir, { code: '@AUD_GROOM', role: 'character', characterCode: '@CHR_GROOM_V1', identityGroupId: 'groom_real_face', engine: 'indextts25', voiceRefAudio: join(dir, 'fake-groom.wav'), defaultEmotion: 'tender', defaultEmoAlpha: 0.72 })
    upsertVoiceCasting(dir, { code: '@AUD_BRIDE', role: 'character', engine: 'indextts25', voiceId: 'bride_clear_02', defaultEmotion: 'joy', defaultEmoAlpha: 0.75 })

    const castingMap = resolveVoiceCastingMap(dir)
    assert.equal(castingMap.lockedCount, 3)
    assert.equal(castingMap.unboundCodes.length, 0)
    assert.equal(castingMap.byCode.get('@AUD_GROOM').defaultEmotion, 'tender')

    // 校验多资产排序聚合：角色(含同 identityGroupId 正脸) -> 场景 -> 核心道具 + 视觉 DNA
    const resolved = resolveStoryPromptAssets(dir, '@CHR_GROOM_V1 在 @SCN_BAMBOO 轻托 @PRP_JADE')
    assert.equal(resolved.groupedReferenceImages.characters.length, 2)
    assert.equal(resolved.groupedReferenceImages.scenes.length, 1)
    assert.equal(resolved.groupedReferenceImages.props.length, 1)
    assert.equal(resolved.referenceImages.length, 4)
    assert.match(resolved.visualDnaSummary, /@CHR_GROOM_V1#groom_real_face/)
    assert.match(resolved.visualDnaSummary, /moon-white silk hanfu/)

    // 拼合统一多资产参照板 PNG
    const boardPath = join(dir, 'story-studio', 'ref-boards', 'sh01-board.png')
    const boardRes = await buildCompositeReferenceBoardPng(resolved.referenceImages, boardPath, { projectDir: dir })
    assert.equal(isValidPngFile(boardRes.path), true)
    assert.equal(boardRes.sourceCount, 4)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('3. 双模式 A/B 切换 + 11项本地机检硬拦截 QC_VOICE_CASTING_UNBOUND 与 QC_LIPSYNC_FACE_CHECK', () => {
  const lockedVoices = [
    { code: '@AUD_NARRATOR', role: 'narrator', engine: 'indextts25', voiceId: 'nar_01', locked: true },
    { code: '@AUD_GROOM', role: 'character', engine: 'indextts25', voiceRefAudio: 'voices/groom.wav', locked: true },
    { code: '@AUD_BRIDE', role: 'character', engine: 'indextts25', voiceId: 'bride_01', locked: true },
  ]

  // 3.1 模式 A 闭口零张嘴动态词验证
  const motionA = buildVisualConditionedMotionPrompt(
    { cameraMotion: '强拍缓推近景', actionSummary: '新人含笑对视', lipSyncMode: 'closed_mouth_narration' },
    { preset: 'wedding_film', audioVisualMode: AUDIO_VISUAL_MODES.NARRATION_BEATCUT },
  )
  assert.match(motionA, /闭口零张嘴/)

  // 3.2 模式 B MuseTalk 口型动态词验证
  const motionB = buildVisualConditionedMotionPrompt(
    { cameraMotion: '85mm 正脸中近景', actionSummary: '新郎深情说出誓言', lipSyncMode: 'musetalk_lipsync' },
    { preset: 'wedding_film', audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC },
  )
  assert.match(motionB, /MuseTalk/)

  // 3.3 未绑定声纹 + 远景背影开口镜 → 必须同时触发 QC_VOICE_CASTING_UNBOUND 与 QC_LIPSYNC_FACE_CHECK
  const badQc = runScriptPreflightQc({
    projectLock: {
      preset: 'wedding_film',
      approvalMode: 'auto_batch',
      audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC,
      targetVideoEngine: 'seedance',
      singleShotMaxSec: 5,
    },
    knownAssetCodes: ['@CHR_GROOM_V1', '@SCN_BAMBOO'],
    voiceCasting: [{ code: '@AUD_GROOM', role: 'character', engine: 'indextts25', voiceId: '', voiceRefAudio: '' }],
    enforceVoiceQc: true,
    shots: [
      {
        shotId: 'SH01',
        sceneId: 'SC01',
        durationSec: 2.5,
        assetRefs: ['@CHR_GROOM_V1', '@SCN_BAMBOO'],
        cameraMotion: '航拍大远景背影拉远',
        composition: '大远景背影剪影',
        shotScale: 'ELS',
        faceFraming: 'back',
        dialogue: '这一眼跨越千年。',
        speakerAssetRef: '@AUD_GROOM',
        lipSyncMode: 'musetalk_lipsync',
      },
    ],
  })
  assert.equal(badQc.ok, false)
  assert.equal(badQc.checkedRuleCount, 11)
  assert.ok(badQc.errors.some((e) => e.code === 'QC_VOICE_CASTING_UNBOUND'))
  assert.ok(badQc.errors.some((e) => e.code === 'QC_LIPSYNC_FACE_CHECK'))

  // 3.4 锁定声纹 + 近景正脸 → 11 项全部通过
  const goodQc = runScriptPreflightQc({
    projectLock: {
      preset: 'wedding_film',
      approvalMode: 'auto_batch',
      audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC,
      targetVideoEngine: 'seedance',
      singleShotMaxSec: 5,
    },
    knownAssetCodes: ['@CHR_GROOM_V1', '@SCN_BAMBOO'],
    voiceCasting: lockedVoices,
    enforceVoiceQc: true,
    shots: [
      {
        shotId: 'SH01',
        sceneId: 'SC01',
        durationSec: 2.6,
        assetRefs: ['@CHR_GROOM_V1', '@SCN_BAMBOO'],
        cameraMotion: '85mm 正脸中近景稳定缓推',
        composition: 'MCU 正脸清晰人像',
        shotScale: 'MCU',
        faceFraming: 'front_mcu',
        dialogue: '这一眼跨越千年。',
        speakerAssetRef: '@AUD_GROOM',
        lipSyncMode: 'musetalk_lipsync',
      },
    ],
  })
  assert.equal(goodQc.ok, true)
  assert.equal(goodQc.checkedRuleCount, 11)
  assert.equal(goodQc.errorCount, 0)
})

test('4. 本机免费 Magpie gpt-image-2.6 优先路由 + /v1/images/edits 多图参考 + 免费 fallbackModels 降级', async () => {
  // 4.1 校验默认本地 Magpie 图像预设已升级至 gptfree-pool/gpt-image-2.6
  const imgPresets = buildDualTrackCategoryPresets('image')
  const magpiePreset = imgPresets.find((p) => p.id === 'local-magpie-image')
  assert.ok(magpiePreset, '应存在 local-magpie-image 预置')
  assert.equal(magpiePreset.defaultModel, 'gptfree-pool/gpt-image-2.6')
  const cap = resolveReferenceImageCapability(
    { providerId: magpiePreset.id, protocol: magpiePreset.protocol, model: magpiePreset.defaultModel },
    'openai-image',
    'image',
    magpiePreset.defaultModel,
  )
  assert.equal(cap.supported, true)
  assert.equal(cap.mode, 'edits-multipart')

  // 4.2 实启本地 Mock Magpie HTTP Server：验证 multipart /images/edits + 主模型 503 自动回退免费 sunburst（绝不切付费）
  const dir = makeTempProj('magpie-edits')
  const ref1 = renderPurePngCard(join(dir, 'r1.png'), { width: 128, height: 128, badge: 'R1' }).path
  const ref2 = renderPurePngCard(join(dir, 'r2.png'), { width: 128, height: 128, badge: 'R2' }).path
  const sampleOut = renderPurePngCard(join(dir, 'sample-out.png'), { width: 128, height: 128, badge: 'OUT' }).path
  const outPngB64 = statSync(sampleOut).size > 0 ? (await import('node:fs')).readFileSync(sampleOut).toString('base64') : ''

  const seenCalls = []
  const srv = createServer(async (req, res) => {
    const chunks = []
    for await (const ch of req) chunks.push(ch)
    const bodyBuf = Buffer.concat(chunks)
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'gptfree-pool/gpt-image-2.6' }, { id: 'gptfree-pool/gpt-image-2.6-sunburst' }] }))
      return
    }
    if (req.url === '/v1/images/edits') {
      const bodyStr = bodyBuf.toString('latin1')
      const ct = String(req.headers['content-type'] || '')
      const isMultipart = ct.includes('multipart/form-data')
      const hasImageArray = bodyStr.includes('name="image[]"')
      const modelMatch = bodyStr.match(/name="model"\r\n\r\n([^\r\n]+)/)
      const reqModel = modelMatch ? modelMatch[1] : ''
      seenCalls.push({ url: req.url, isMultipart, hasImageArray, model: reqModel })
      if (reqModel === 'gptfree-pool/gpt-image-2.6') {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'pool busy, try fallback' } }))
        return
      }
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ b64_json: outPngB64 }] }))
      return
    }
    res.writeHead(404)
    res.end('not found')
  })

  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  const magpieUrl = `http://127.0.0.1:${port}/v1`

  try {
    const res = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'magpie-free-test',
      category: 'image',
      prompt: '中式三世婚礼双人古风定妆',
      aspectRatio: '16:9',
      refImagePaths: [ref1, ref2],
      allowPaidFallback: false,
      magpieBaseUrl: magpieUrl,
      providerOverride: {
        providerId: 'local-magpie-image',
        protocol: 'openai-image',
        baseUrl: magpieUrl,
        endpoint: '/images/generations',
        model: 'gptfree-pool/gpt-image-2.6',
        apiKey: '',
        extraParams: {
          fallbackModels: ['gptfree-pool/gpt-image-2.6-sunburst'],
          supportsReferenceImages: true,
          referenceEndpoint: '/images/edits',
          referenceMultipartField: 'image[]',
        },
      },
    })
    assert.equal(res.computeTrack, 'local-magpie')
    assert.equal(res.paidFallbackUsed, false)
    assert.equal(isValidPngFile(res.absolutePath), true)
    assert.equal(seenCalls.length, 2)
    assert.equal(seenCalls[0].isMultipart, true)
    assert.equal(seenCalls[0].hasImageArray, true)
    assert.equal(seenCalls[0].model, 'gptfree-pool/gpt-image-2.6')
    assert.equal(seenCalls[1].model, 'gptfree-pool/gpt-image-2.6-sunburst')
  } finally {
    srv.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('5. 56秒强拍快速切片 (1.5s–3.5s) + 模式 B 停 TTS 腾显存再调 MuseTalk + 原生 FFmpeg 混音字幕真出片 MP4', async () => {
  assert.ok(STORY_PIPELINE_EXTENDED_ACTIONS.includes('configure_voice_casting'))
  assert.ok(STORY_PIPELINE_EXTENDED_ACTIONS.includes('synth_voices_and_lipsync'))
  assert.ok(STORY_PIPELINE_EXTENDED_ACTIONS.includes('render_beatcut_video'))

  // 5.1 验证 56 秒三世婚礼强拍快速切片（模式 A 与模式 B 均严格 1.5s–3.5s 且覆盖 56s）
  for (const mode of [AUDIO_VISUAL_MODES.NARRATION_BEATCUT, AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC]) {
    const out = generateBeatCutStoryboardShots({
      scenes: [
        { sceneId: 'SC01', era: 'V1_ANCIENT', mood: '深情初遇', dialogueLines: ['第一世竹亭初见，玉佩结缘。'], actionBeat: '轻托玉佩递给新娘' },
        { sceneId: 'SC02', era: 'V2_REPUBLIC', mood: '雨夜重逢', dialogueLines: ['第二世梧桐雨巷，撑伞回眸。'], actionBeat: '细雨倾伞遮风' },
        { sceneId: 'SC03', era: 'V3_MODERN', mood: '高光幸福', dialogueLines: ['第三世庄园誓言，执手今生。'], actionBeat: '戴上婚戒深情相拥' },
      ],
      musicPlan: { bpmHint: 108, durationSec: 56 },
      projectLock: { preset: 'wedding_film', audioVisualMode: mode, singleShotMaxSec: 5, beatCutPacing: { enabled: true, minShotSec: 1.5, maxShotSec: 3.5 } },
      totalTargetSec: 56,
    })
    assert.ok(out.shots.length >= 16 && out.shots.length <= 36, `56s 强拍切片数应合理: ${out.shots.length}`)
    assert.ok(Math.abs(out.summary.totalDurationSec - 56) <= 0.2, `总时长应对齐 56s: ${out.summary.totalDurationSec}`)
    for (const sh of out.shots) {
      assert.ok(sh.durationSec >= 1.4 && sh.durationSec <= 3.6, `切片 ${sh.shotId} 时长应为 1.5-3.5s: ${sh.durationSec}`)
    }
    if (mode === AUDIO_VISUAL_MODES.NARRATION_BEATCUT) {
      assert.ok(out.shots.every((s) => s.lipSyncMode === 'closed_mouth_narration' && s.speakerAssetRef === '@AUD_NARRATOR'))
    } else {
      assert.ok(out.summary.lipsyncShotCount >= 10)
      assert.ok(out.shots.filter((s) => s.lipSyncMode === 'musetalk_lipsync').every((s) => ['MCU', 'CU'].includes(s.shotScale)))
    }
  }

  // 5.2 端到端闭环：configure_voice_casting -> Step 5 强拍切片 -> Step 6 参照板 -> synth_voices_and_lipsync (先停 TTS 再 MuseTalk) -> render_beatcut_video (真 FFmpeg 导出可播放 MP4!)
  const dir = makeTempProj('e2e-beatcut-render')
  const projectId = 'wedding-beatcut-e2e'
  try {
    await runStoryPipelineAction({
      action: 'init_lock',
      projectId,
      projectDir: dir,
      preset: 'wedding_film',
      payload: {
        approvalMode: 'auto_batch',
        audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC,
        voiceEngine: 'indextts25',
        beatCutPacing: { enabled: true, minShotSec: 1.5, maxShotSec: 2.5 },
        singleShotMaxSec: 5,
      },
    })
    await runStoryPipelineAction({ action: 'gen_script', projectId, projectDir: dir, offlineDeterministic: true, payload: { totalTargetSec: 6 } })
    await runStoryPipelineAction({ action: 'gen_music', projectId, projectDir: dir, offlineDeterministic: true, payload: { bpmHint: 120, totalTargetSec: 6 } })
    await runStoryPipelineAction({ action: 'extract_assets', projectId, projectDir: dir, offlineDeterministic: true })

    // 通过 /api/opc/story-pipeline HTTP 路由调用 configure_voice_casting 验证前端透传链路
    const cfgReq = new Request('http://127.0.0.1:4399/api/opc/story-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: '127.0.0.1:4399' },
      body: JSON.stringify({
        action: 'configure_voice_casting',
        projectId,
        projectDir: dir,
        audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC,
        voiceEngine: 'indextts25',
        voiceCasting: [
          { code: '@AUD_NARRATOR', role: 'narrator', engine: 'indextts25', voiceId: 'nar_warm', defaultEmotion: 'tender', defaultEmoAlpha: 0.68 },
          { code: '@AUD_GROOM', role: 'character', engine: 'indextts25', voiceId: 'groom_deep', defaultEmotion: 'tender', defaultEmoAlpha: 0.72 },
          { code: '@AUD_BRIDE', role: 'character', engine: 'indextts25', voiceId: 'bride_soft', defaultEmotion: 'joy', defaultEmoAlpha: 0.75 },
        ],
      }),
    })
    const cfgResp = await handleOpcApiRequest(cfgReq, new URL(cfgReq.url), { remoteAddress: '127.0.0.1' })
    assert.equal(cfgResp.status, 200)
    const cfgJson = await cfgResp.json()
    assert.equal(cfgJson.ok, true)
    assert.equal(cfgJson.data.voiceCastingSummary.lockedCount, 3)

    await runStoryPipelineAction({ action: 'gen_asset_images', projectId, projectDir: dir, offlineDeterministic: true })

    // 注入 2 个精确 2s 强拍镜头以快速实测真 FFmpeg 渲染出片
    const s5 = await runStoryPipelineAction({
      action: 'gen_staging_storyboard',
      projectId,
      projectDir: dir,
      offlineDeterministic: true,
      payload: {
        shots: [
          {
            shotId: 'SH01',
            sceneId: 'SC01',
            durationSec: 2.0,
            targetDurationSec: 2.0,
            startSec: 0,
            endSec: 2.0,
            cameraAxisDeg: 30,
            assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@SCN_BAMBOO_PAVILION', '@PRP_JADE_PENDANT'],
            cameraMotion: '85mm 正脸中近景缓推',
            composition: 'MCU 正脸清晰构图',
            shotScale: 'MCU',
            faceFraming: 'front_mcu',
            dialogue: '这一眼跨越千年。',
            actionSummary: '新郎微笑轻托玉佩',
            speakerAssetRef: '@AUD_GROOM',
            emotion: 'tender',
            emoAlpha: 0.72,
            lipSyncMode: 'musetalk_lipsync',
          },
          {
            shotId: 'SH02',
            sceneId: 'SC02',
            durationSec: 2.0,
            targetDurationSec: 2.0,
            startSec: 2.0,
            endSec: 4.0,
            cameraAxisDeg: 45,
            assetRefs: ['@CHR_BRIDE_V2_REPUBLIC', '@SCN_REPUBLIC_RAIN_ALLEY'],
            cameraMotion: '85mm 半侧脸特写对切',
            composition: 'CU 半侧脸清晰构图',
            shotScale: 'CU',
            faceFraming: 'three_quarter_cu',
            dialogue: '灯火尽头一直是你。',
            actionSummary: '新娘回眸含泪微笑',
            speakerAssetRef: '@AUD_BRIDE',
            emotion: 'joy',
            emoAlpha: 0.75,
            lipSyncMode: 'musetalk_lipsync',
          },
        ],
      },
    })
    assert.equal(s5.ok, true)

    const s6 = await runStoryPipelineAction({
      action: 'gen_keyframes',
      projectId,
      projectDir: dir,
      offlineDeterministic: true,
      payload: { forceCompositeRefBoard: true },
    })
    assert.equal(s6.ok, true)
    assert.ok(s6.shots[0].consistencyLock?.visualDnaInjected === true)
    assert.ok(s6.shots[0].consistencyLock?.compositeBoardPath)
    assert.equal(isValidPngFile(join(dir, s6.shots[0].consistencyLock.compositeBoardPath)), true)

    // 11 项机检全部通过
    const s7 = await runStoryPipelineAction({
      action: 'run_preflight_qc',
      projectId,
      projectDir: dir,
      magpieAvailable: true,
      offlineDeterministic: true,
    })
    assert.equal(s7.ok, true)
    assert.equal(s7.qcReport.scriptQc.checkedRuleCount, 11)

    // 验证 synth_voices_and_lipsync：先合成 2 条真实 WAV，再停 TTS 腾显存，再调用 MuseTalk 生成口型 MP4
    const callOrder = []
    const { ffmpeg } = resolveBinaries()
    const synthRes = await runStoryPipelineAction({
      action: 'synth_voices_and_lipsync',
      projectId,
      projectDir: dir,
      payload: {
        generateSpeechFn: async ({ outputPath, emotion, emoAlpha, voiceId, speakerAssetRef }) => {
          callOrder.push(`tts:${speakerAssetRef}:${voiceId}:${emotion}:${emoAlpha}`)
          generateSfxWav('chime', outputPath, { durationMs: 1200 })
          return { ok: true, engine: 'indextts25', voice: voiceId, emotion, emoAlpha, audioPath: outputPath, durationSec: 1.2 }
        },
        stopTtsServerFn: async ({ engineId }) => {
          callOrder.push(`stop_tts:${engineId}`)
          return { ok: true, stopped: true }
        },
        runLipsyncFn: async ({ sourcePath, audioPath, outputPath }) => {
          callOrder.push(`musetalk:${outputPath.endsWith('sh01-lipsync.mp4') ? 'SH01' : 'SH02'}`)
          const r = await runCommandRedirected(
            ffmpeg,
            [
              '-y', '-hide_banner', '-loglevel', 'error',
              '-loop', '1', '-i', sourcePath,
              '-i', audioPath,
              '-t', '2.0',
              '-vf', 'scale=320:180,format=yuv420p',
              '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest',
              outputPath,
            ],
            { env: withWorkbenchTmpEnv(process.env), timeoutMs: 30_000 },
          )
          assert.equal(r.code, 0)
          return { ok: true, engine: 'musetalk', outputPath, wallSec: 0.4, outputDurationSec: 2.0 }
        },
      },
    })
    assert.equal(synthRes.ok, true)
    assert.equal(synthRes.voiceTracks.length, 2)
    assert.equal(synthRes.lipsyncClips.length, 2)
    // 严格验证显存调度时序：所有 TTS 完成后先 stop_tts:indextts25，再执行 MuseTalk！
    assert.equal(callOrder[0], 'tts:@AUD_GROOM:groom_deep:tender:0.72')
    assert.equal(callOrder[1], 'tts:@AUD_BRIDE:bride_soft:joy:0.75')
    assert.equal(callOrder[2], 'stop_tts:indextts25')
    assert.equal(callOrder[3], 'musetalk:SH01')
    assert.equal(callOrder[4], 'musetalk:SH02')

    // 真实调用视频工坊原生强拍快切 + 混音 + ASS 字幕导出真实 MP4 成片！
    const renderRes = await runStoryPipelineAction({
      action: 'render_beatcut_video',
      projectId,
      projectDir: dir,
      payload: {
        width: 320,
        height: 180,
        fps: 24,
        burnSubtitles: true,
        dryRun: false,
      },
    })
    assert.equal(renderRes.ok, true)
    assert.ok(renderRes.renderedVideoPath && existsSync(renderRes.renderedVideoPath))
    assert.ok(statSync(renderRes.renderedVideoPath).size > 10_000, '成片 MP4 必须为有效真实视频文件')
    assert.equal(renderRes.renderResult.sliceCount, 2)
    assert.equal(renderRes.renderResult.slices[0].sourceKind, 'lipsync_video')
    assert.equal(existsSync(renderRes.renderResult.subtitlePath), true)
    const probed = await probeAudioDuration(renderRes.renderedVideoPath, 24)
    assert.ok(probed.durationSec >= 3.5 && probed.durationSec <= 4.6, `成片时长应约 4.0s，实测 ${probed.durationSec}s`)

    // 同时验证直接 import renderBeatCutMasterVideo dryRun 执行计划接口
    const dryPlan = await renderBeatCutMasterVideo({ projectDir: dir, dryRun: true, width: 1920, height: 1080 })
    assert.equal(dryPlan.ok, true)
    assert.equal(dryPlan.dryRun, true)
    assert.equal(dryPlan.sliceCount, 2)
    assert.equal(dryPlan.width, 1920)
    assert.equal(dryPlan.height, 1080)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
