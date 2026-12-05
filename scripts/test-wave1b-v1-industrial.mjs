/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 真实验收端到端单测 (scripts/test-wave1b-v1-industrial.mjs)】
 * 零内部核心 mock：真实起本地 Mock OpenAI HTTP Server（/v1/models + /v1/chat/completions），
 * 端到端实测：
 *   1. 模块化 V1.0.0 提示词指令体系（三大赛道 + 漫剧 3 档改编模式厚度、红线、JSON 导出与热替换）
 *   2. 并发动作时长合算公式 + 逐步骤输出合同校验器（music_timing 连续性、identityGroupId、180°轴线、I2V 静态外貌检测）
 *   3. 真实 HTTP Mock OpenAI 走 createDefaultLlmChatFn + 全 8 步自动返修闭环（首轮故意返回脏 JSON → 带错误码打回 → 第 2 轮通过，验证 repairAttempts === 1）
 *   4. 返修耗尽必抛 StepContractValidationError 拒放脏数据 + thinking 参数 HTTP 400 自动降级重试
 *   5. 双键 allow_paid_fallback / allowPaidFallback 默认 false 硬熔断 (PAID_FALLBACK_BLOCKED) + 显式允许切付费 + 离线诚实标 offline_fallback
 *   6. MCP 工具注册清单（story_director_pipeline + story_prompt_templates）实调 + /api/video-workbench/story-prompts 与 /api/opc/story-pipeline 联调
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { getWorkbenchTmpDir } from '../packages/shared/index.js'
import {
  buildProjectLock,
  COMIC_ADAPT_MODES,
  exportTemplatesJson,
  getDirectorSystemPrompt,
  listDirectorPromptCatalog,
  loadTemplatesFromFile,
  MODEL_PRIORITY_GUIDE,
  OFFICIAL_V1_TEMPLATES,
  OFFICIAL_V2_TEMPLATES,
  PROMPT_SYSTEM_VERSION,
  runScriptPreflightQc,
  saveTemplatesToFile,
  STEP_KEYS,
  STORY_PRESETS,
} from '../packages/dsh-tool-media/story-prompt-templates.js'
import {
  detectI2vStaticAppearanceBloat,
  StepContractValidationError,
  validateMusicTimingSegments,
  validateStepOutput,
} from '../packages/dsh-tool-media/story-contract-validator.js'
import {
  createDefaultLlmChatFn,
  estimateShotDurationSec,
  isValidPngFile,
  PaidFallbackBlockedError,
  pickPreferredMagpieTextModel,
  runStoryPipelineAction,
  STORY_LOCK_STAGES,
} from '../packages/dsh-tool-media/story-production-pipeline.js'
import { createUniversalToolRegistry } from '../bin/dsh-video-mcp.mjs'
import { handleWorkbenchApiRequest } from '../packages/dsh-web-video-workbench/lib/index.js'

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix))
}

async function startMockServer(handler) {
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const rawBody = Buffer.concat(chunks).toString('utf8')
    let jsonBody = null
    if (rawBody.trim()) {
      try {
        jsonBody = JSON.parse(rawBody)
      } catch {}
    }
    await handler(req, res, { rawBody, jsonBody })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port
  return {
    server,
    port,
    baseUrl: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise((r) => server.close(r)),
  }
}

function sendOpenAiJson(res, contentObjOrStr, { model = 'magpie-director-v1', finishReason = 'stop' } = {}) {
  const content = typeof contentObjOrStr === 'string' ? contentObjOrStr : JSON.stringify(contentObjOrStr)
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(
    JSON.stringify({
      id: `chatcmpl-${Date.now().toString(36)}`,
      object: 'chat.completion',
      model,
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finishReason }],
      usage: { prompt_tokens: 1200, completion_tokens: 480, total_tokens: 1680 },
    }),
  )
}

test('1. V2.0.0 模块化极尽详尽工业级指令体系：4赛道 + 漫剧3档 + 10步(含写剧本/润色) + 模型优先级 + 热替换', () => {
  const dir = makeTempDir('dsh-v2-prompts-')
  try {
    const catalog = listDirectorPromptCatalog()
    assert.equal(PROMPT_SYSTEM_VERSION, '2.0.0-cleanroom')
    assert.equal(catalog.version, '2.0.0-cleanroom')
    assert.equal(catalog.tracks.length, 4)
    assert.equal(catalog.comicAdaptModes.length, 3)
    assert.equal(catalog.steps.length, 10)
    assert.equal(Object.keys(OFFICIAL_V2_TEMPLATES.steps).length, 10)
    assert.equal(Object.keys(OFFICIAL_V1_TEMPLATES.steps).length, 8, 'V1 兼容导出必须保持 8 步键结构零破坏')

    // 模型优先级元数据严格完整
    assert.ok(catalog.modelPriorityGuide && MODEL_PRIORITY_GUIDE)
    assert.match(catalog.modelPriorityGuide.scriptAndPromptGeneration.summaryLine, /Gemini 4 Neon/)
    assert.match(catalog.modelPriorityGuide.scriptAndPromptGeneration.summaryLine, /Gemini 4 Hydrogen/)
    assert.match(catalog.modelPriorityGuide.skillOptimizationAndCrafting.summaryLine, /Opus 5\.5/)
    assert.match(catalog.modelPriorityGuide.skillOptimizationAndCrafting.summaryLine, /Fable 5\.2/)
    assert.match(catalog.modelPriorityGuide.skillOptimizationAndCrafting.summaryLine, /GPT 6\.2 Sol/)

    // 1.1 验证四大赛道与漫剧 3 档在 Step 1 及 Step 0A/0B 装配出明显差异且厚度扎实
    const pWrite = getDirectorSystemPrompt({ step: 'step0a_script_writing', preset: STORY_PRESETS.URBAN_SUSPENSE })
    const pPolish = getDirectorSystemPrompt({ step: 'step0b_script_polish', preset: STORY_PRESETS.COMIC_DRAMA })
    const pWedding = getDirectorSystemPrompt({ step: 'step1_script', preset: STORY_PRESETS.WEDDING_FILM })
    const pComicFaithful = getDirectorSystemPrompt({
      step: 'step1_script',
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.FAITHFUL,
    })
    const pComicModerate = getDirectorSystemPrompt({
      step: 'step1_script',
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.MODERATE,
    })
    const pComicPromo = getDirectorSystemPrompt({
      step: 'step1_script',
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
    })
    const pUrban = getDirectorSystemPrompt({ step: 'step1_script', preset: STORY_PRESETS.URBAN_SUSPENSE })
    const pMv = getDirectorSystemPrompt({ step: 'step2_music', preset: STORY_PRESETS.MUSIC_MV })

    assert.notEqual(pWedding, pComicPromo)
    assert.notEqual(pWedding, pUrban)
    assert.notEqual(pComicFaithful, pComicModerate)
    assert.notEqual(pComicModerate, pComicPromo)

    // V2.0 极尽详尽厚度与模型优先级指南 + 输出自查表检验
    for (const stepKey of STEP_KEYS) {
      const prompt = getDirectorSystemPrompt({ step: stepKey, preset: STORY_PRESETS.WEDDING_FILM })
      assert.ok(prompt.length >= 4500, `${stepKey} V2.0 工业级系统指令厚度不得低于 4500 字符（实得 ${prompt.length}）`)
      assert.match(prompt, /输出前逐条强制自查表/)
      assert.match(prompt, /Gemini 4 Neon/)
      assert.match(prompt, /Opus 5\.5/)
      assert.match(prompt, /GPT 6\.2 Sol/)
    }

    assert.match(pWrite, /开头前 3 秒黄金留人钩子|黄金开头 3 秒/)
    assert.match(pWrite, /结尾强留存/)
    assert.match(pWrite, /openingHook/)
    assert.match(pWrite, /endingHook/)
    assert.match(pPolish, /六维外科手术级/)
    assert.match(pPolish, /revisionDiffs/)
    assert.match(pPolish, /polishScorecard/)
    assert.match(pPolish, /≥ 90/)

    assert.match(pWedding, /三生三世/)
    assert.match(pWedding, /V1_ANCIENT/)
    assert.match(pComicFaithful, /忠于原文/)
    assert.match(pComicModerate, /适度改编/)
    assert.match(pComicPromo, /推文解说转剧/)
    assert.match(pComicPromo, /dramatized_act/)
    assert.match(pComicPromo, /voiceover_narration/)
    assert.match(pComicPromo, /第一人称/)
    assert.match(pComicPromo, /weatherAndLighting/)
    assert.match(pUrban, /现代悬疑都市爽剧/)
    assert.match(pUrban, /可见性三角/)
    assert.match(pMv, /musicBrief/)
    assert.match(pMv, /rightsNote/)
    assert.match(pMv, /beatSegments/)

    // Step 5 必含景别/焦段/光比/运镜词典、180° Staging、可见性三角、并发动作计 0 公式
    const pStep5 = getDirectorSystemPrompt({ step: 5, preset: STORY_PRESETS.COMIC_DRAMA, adaptMode: 'narration_promo' })
    assert.match(pStep5, /180°/)
    assert.match(pStep5, /并发动作计 0/)
    assert.match(pStep5, /4\.0 字\/秒/)
    assert.match(pStep5, /85mm/)
    assert.match(pStep5, /可见性三角/)

    // Step 7 必含 I2V 禁写静态外貌正反例 + 7 大视频引擎语法适配矩阵
    const pStep7 = getDirectorSystemPrompt({ step: 7, preset: STORY_PRESETS.WEDDING_FILM })
    assert.match(pStep7, /反例 1/)
    assert.match(pStep7, /正例 1/)
    assert.match(pStep7, /绝对禁止/)
    assert.match(pStep7, /Seedance/)
    assert.match(pStep7, /Kling/)
    assert.match(pStep7, /Hailuo/)
    assert.match(pStep7, /Vidu/)
    assert.match(pStep7, /Sora/)
    assert.match(pStep7, /Veo/)

    // JSON 导出 + 自定义热替换
    const tplPath = path.join(dir, 'v2-custom.json')
    saveTemplatesToFile(
      tplPath,
      { steps: { step1_script: { appendPrompt: '【主理人定制追加】所有台词须保持诗意押韵。' } } },
      { preset: STORY_PRESETS.COMIC_DRAMA, adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO },
    )
    const loaded = loadTemplatesFromFile(tplPath)
    const customPrompt = getDirectorSystemPrompt({
      step: 'step1_script',
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
      customOverrides: loaded,
    })
    assert.match(customPrompt, /主理人定制追加/)
    const exportedJson = JSON.parse(exportTemplatesJson(null, { preset: STORY_PRESETS.MUSIC_MV }))
    assert.equal(exportedJson.preset, STORY_PRESETS.MUSIC_MV)
    assert.equal(Object.keys(exportedJson.steps).length, 10)
    assert.ok(exportedJson.steps.step0a_script_writing)
    assert.ok(exportedJson.steps.step0b_script_polish)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('2. 并发动作计 0 时长公式 + 逐步骤输出合同校验器（music_timing / identityGroupId / I2V 静态外貌）', () => {
  // 2.1 并发动作计 0：12 字台词（3.0s）+ 并发动作（2.2s）→ max(3.0, 2.2) + 0.2 = 3.2s，绝不虚胖叠加到 5.0s！
  const concurrentDur = estimateShotDurationSec('这一眼仿佛越过了千年云海', '人物缓缓抬头微笑递出玉佩', 5, {
    concurrentAction: true,
  })
  assert.equal(concurrentDur, 3.2, `12字台词+并发动作计0应精确合算为 3.2s，实得 ${concurrentDur}s`)
  const serialDur = estimateShotDurationSec('这一眼仿佛越过了千年云海', '人物缓缓抬头微笑递出玉佩', 6, {
    concurrentAction: false,
  })
  assert.ok(serialDur > concurrentDur + 1.5, `串联模式 (${serialDur}s) 应显著长于并发计 0 模式 (${concurrentDur}s)`)

  // 2.2 music_timing 连续性校验：拦截空洞、重叠、非 0 起点与边界不齐
  const gapRes = validateMusicTimingSegments(
    [
      { label: 'Intro', startSec: 0, endSec: 8, energy: 0.4 },
      { label: 'Chorus', startSec: 12, endSec: 30, energy: 0.9 },
    ],
    { durationSec: 30 },
  )
  assert.equal(gapRes.ok, false)
  assert.ok(gapRes.errors.some((e) => e.code === 'CONTRACT_MUSIC_TIMING_GAP'))

  const overlapRes = validateMusicTimingSegments(
    [
      { label: 'Intro', startSec: 1, endSec: 12, energy: 0.4 },
      { label: 'Chorus', startSec: 10, endSec: 25, energy: 0.9 },
    ],
    { durationSec: 30 },
  )
  assert.equal(overlapRes.ok, false)
  const overlapCodes = new Set(overlapRes.errors.map((e) => e.code))
  assert.ok(overlapCodes.has('CONTRACT_MUSIC_TIMING_START_NONZERO'))
  assert.ok(overlapCodes.has('CONTRACT_MUSIC_TIMING_OVERLAP'))
  assert.ok(overlapCodes.has('CONTRACT_MUSIC_TIMING_BOUNDARY'))

  // 2.3 Step 3 三世角色 identityGroupId 不一致拦截
  const badAssets = validateStepOutput('step3_assets', [
    { kind: 'CHR', code: '@CHR_GROOM_V1_ANCIENT', name: '第一世新郎', identityGroupId: 'groom_a', description: '月白汉服' },
    { kind: 'CHR', code: '@CHR_GROOM_V2_REPUBLIC', name: '第二世新郎', identityGroupId: 'groom_b', description: '驼色风衣' },
  ])
  assert.equal(badAssets.ok, false)
  assert.ok(badAssets.errors.some((e) => e.code === 'CONTRACT_IDENTITY_GROUP_MISMATCH'))

  // 2.4 Step 7 I2V 静态外貌堆砌检测
  const bloated = detectI2vStaticAppearanceBloat(
    '一位25岁黑发大眼睛鹅蛋脸的俊美新郎身穿月白色绣金线汉服头戴白玉发冠站在古亭里。',
  )
  assert.equal(bloated.bloated, true)
  const cleanMotion = detectI2vStaticAppearanceBloat(
    '左侧人物眉眼柔和微扬缓缓抬手递出玉佩，镜头 85mm 浅景深匀速缓推（slow dolly-in），逆光花瓣与发丝随微风轻柔飘落。',
  )
  assert.equal(cleanMotion.bloated, false)
  assert.equal(cleanMotion.missingMotion, false)
})

test('3. 真实本地 Mock OpenAI HTTP Server 全 8 步自动返修闭环（脏 JSON → 错误码打回 → 第 2 轮合格，repairAttempts === 1）', async () => {
  const projDir = makeTempDir('dsh-v1-e2e-repair-')
  const origTmp = process.env.TMP
  const origTemp = process.env.TEMP
  const origTmpdir = process.env.TMPDIR

  const stepCallCounts = new Map()
  const repairFeedbackSeen = new Map()

  const detectStepFromSystem = (sysText = '') => {
    const s = String(sysText)
    if (s.includes('Step 1 ·')) return 'step1_script'
    if (s.includes('Step 2 ·')) return 'step2_music'
    if (s.includes('Step 3 ·')) return 'step3_assets'
    if (s.includes('Step 4 ·')) return 'step4_asset_prompts'
    if (s.includes('Step 5 ·')) return 'step5_staging_storyboard'
    if (s.includes('Step 6 ·')) return 'step6_keyframe_prompts'
    if (s.includes('Step 7 ·')) return 'step7_motion_prompts'
    if (s.includes('Step 8 ·')) return 'step8_assembly_notes'
    return 'unknown'
  }

  const mockOpenAi = await startMockServer(async (req, res, { jsonBody }) => {
    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'magpie-director-v1' }] }))
      return
    }
    if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
      const msgs = Array.isArray(jsonBody?.messages) ? jsonBody.messages : []
      const sysMsg = msgs.find((m) => m.role === 'system')?.content || ''
      const lastUser = [...msgs].reverse().find((m) => m.role === 'user')?.content || ''
      const stepKey = detectStepFromSystem(sysMsg)
      const count = (stepCallCounts.get(stepKey) || 0) + 1
      stepCallCounts.set(stepKey, count)
      if (count >= 2) repairFeedbackSeen.set(stepKey, lastUser)

      // Step 1：首轮故意返回缺 scenes & emotionCurve 的脏 JSON → 触发第 2 轮返修通过
      if (stepKey === 'step1_script') {
        if (count === 1) {
          return sendOpenAiJson(res, { title: '缺字段脏剧本', logline: '故意缺少场景与情绪曲线' })
        }
        return sendOpenAiJson(res, {
          title: '三生烟火·林川与苏晚的时空誓约',
          logline: '林川与苏晚从青竹古亭初遇、民国雨巷重逢到西湖断桥现代誓言完成三生闭环。',
          totalTargetSec: 30,
          emotionCurve: [
            { act: 1, beat: '第一世·古风初遇', intensity1to10: 6, summary: '青竹古亭玉佩结缘' },
            { act: 2, beat: '第二世·民国重逢', intensity1to10: 8, summary: '雨巷纸伞回眸相认' },
            { act: 3, beat: '第三世·现代定情', intensity1to10: 10, summary: '西湖断桥法式庄园戴戒誓言' },
          ],
          scenes: [
            {
              sceneId: 'SC01',
              era: 'V1_ANCIENT',
              location: '青竹烟雨古亭',
              weatherAndLighting: '清晨薄雾微光，黄金时刻逆光穿过竹叶',
              mood: '清雅诗意',
              dialogueLines: ['林川：这一眼，仿佛越过千年云海。'],
              actionBeat: '林川轻托羊脂玉佩递给苏晚，竹叶与花瓣随风掠过',
              estDurationSec: 10,
            },
            {
              sceneId: 'SC02',
              era: 'V2_REPUBLIC',
              location: '民国梧桐雨巷',
              weatherAndLighting: '细雨夜色，暖黄钨丝路灯在水洼泛起涟漪',
              mood: '复古深情',
              dialogueLines: ['苏晚：原来灯火尽头，等的人一直是你。'],
              actionBeat: '林川撑油纸伞转身，与旗袍苏晚四目相对',
              estDurationSec: 10,
            },
            {
              sceneId: 'SC03',
              era: 'V3_MODERN',
              location: '西湖断桥法式庄园',
              weatherAndLighting: '午后暖金柔光，浅景深花海散景',
              mood: '高光幸福',
              dialogueLines: ['合：跨越三生烟火，执手共赴今生。'],
              actionBeat: '林川为苏晚戴上婚戒并温柔相拥',
              estDurationSec: 10,
            },
          ],
          selfReview: {
            hookScore: 9.3,
            pacingScore: 9.1,
            visualFeasibilityScore: 9.5,
            revisions: ['三世信物闭环完整，情绪递增流畅'],
          },
        })
      }

      // Step 2：首轮故意返回有 6 秒时间空洞的错节拍 JSON → 触发 CONTRACT_MUSIC_TIMING_GAP 返修通过
      if (stepKey === 'step2_music') {
        if (count === 1) {
          return sendOpenAiJson(res, {
            styleTags: 'cinematic orchestral ballad, warm duet',
            bpmHint: 86,
            durationSec: 30,
            moodArc: '渐进高潮',
            lyricsWithSections: '[Verse]\n青竹古亭初见\n[Chorus]\n林川苏晚相约西湖断桥',
            beatSegments: [
              { label: 'Intro', startSec: 0, endSec: 8, energy: 0.45, bpm: 86 },
              { label: 'Chorus', startSec: 14, endSec: 30, energy: 0.95, bpm: 86 },
            ],
          })
        }
        return sendOpenAiJson(res, {
          styleTags: 'cinematic orchestral ballad, warm piano, strings, duet',
          bpmHint: 86,
          durationSec: 30,
          moodArc: '古风铺陈 → 民国深情 → 现代副歌高光 → 温暖收束',
          musicBrief: {
            method: 'original_song',
            genre: 'cinematic orchestral ballad',
            mood: 'romantic and timeless',
            vocalStyle: 'warm male and female duet',
            instruments: ['piano', 'guzheng', 'strings'],
            targetDurationSec: 30,
          },
          rightsNote: '100% 原创婚礼主题词曲，不克隆任何受版权保护艺人原声。',
          lyricsWithSections:
            '[Intro]\n雾起青竹亭，微风拂轻纱\n[Verse]\n石板雨巷油纸伞，回眸又见旧时人\n[Chorus]\n林川执手苏晚，西湖断桥誓言映流年\n[Outro]\n三生烟火终成今朝永恒',
          beatSegments: [
            { label: 'Intro', startSec: 0, endSec: 6, energy: 0.45, bpm: 86 },
            { label: 'Verse', startSec: 6, endSec: 15, energy: 0.68, bpm: 86 },
            { label: 'Chorus', startSec: 15, endSec: 25, energy: 0.95, bpm: 86 },
            { label: 'Outro', startSec: 25, endSec: 30, energy: 0.55, bpm: 86 },
          ],
        })
      }

      // Step 3：资产提取（三世共享 identityGroupId）
      if (stepKey === 'step3_assets') {
        return sendOpenAiJson(res, [
          { kind: 'CHR', code: '@CHR_GROOM_V1_ANCIENT', name: '林川·第一世仙侠', identityGroupId: 'groom_real_face', eraTag: 'V1_ANCIENT', description: '月白暗纹汉服玉冠' },
          { kind: 'CHR', code: '@CHR_GROOM_V2_REPUBLIC', name: '林川·第二世民国', identityGroupId: 'groom_real_face', eraTag: 'V2_REPUBLIC', description: '驼色毛呢风衣三件套' },
          { kind: 'CHR', code: '@CHR_GROOM_V3_MODERN', name: '林川·第三世现代', identityGroupId: 'groom_real_face', eraTag: 'V3_MODERN', description: '黑色高定法式礼服' },
          { kind: 'CHR', code: '@CHR_BRIDE_V1_ANCIENT', name: '苏晚·第一世仙侠', identityGroupId: 'bride_real_face', eraTag: 'V1_ANCIENT', description: '烟霞素纱齐胸汉服' },
          { kind: 'SCN', code: '@SCN_BAMBOO_PAVILION', name: '青竹烟雨古亭', eraTag: 'V1_ANCIENT', description: '晨雾青竹古亭' },
          { kind: 'PRP', code: '@PRP_JADE_PENDANT', name: '三生羊脂玉佩', eraTag: 'ALL', description: '雕花羊脂玉佩' },
          { kind: 'AUD', code: '@AUD_WEDDING_DUET', name: '婚礼男女对唱音色', description: '温暖电影感男女对唱' },
        ])
      }

      // Step 4：全视觉资产定妆提示词
      if (stepKey === 'step4_asset_prompts') {
        const codes = [
          '@CHR_GROOM_V1_ANCIENT',
          '@CHR_GROOM_V2_REPUBLIC',
          '@CHR_GROOM_V3_MODERN',
          '@CHR_BRIDE_V1_ANCIENT',
          '@SCN_BAMBOO_PAVILION',
          '@PRP_JADE_PENDANT',
        ]
        return sendOpenAiJson(
          res,
          codes.map((code) => ({
            code,
            positivePrompt: `epic xianxia cinema aesthetics, 85mm studio portrait lighting, clean neutral studio backdrop, refined fabric texture and authentic facial identity for ${code}`,
            negativePrompt: 'deformed fingers, extra limbs, plastic face, watermark, text overlay',
            aspectRatio: '16:9',
            attachIdentityRefPhotos: code.startsWith('@CHR_'),
          })),
        )
      }

      // Step 5：首轮故意返回超单镜时长 (12s > 5s) + 180° 越轴跳变 → 合同拦截并返修第 2 轮通过
      if (stepKey === 'step5_staging_storyboard') {
        if (count === 1) {
          return sendOpenAiJson(res, {
            stagingPlans: [
              {
                sceneId: 'SC01',
                lightingDirection: '右后侧45度黄金逆光',
                cameraAxisDeg: 30,
                placements: [
                  { assetRef: '@CHR_GROOM_V1_ANCIENT', pos: 'left', facing: 'right', propRefs: ['@PRP_JADE_PENDANT'] },
                  { assetRef: '@CHR_BRIDE_V1_ANCIENT', pos: 'right', facing: 'left', propRefs: [] },
                ],
              },
            ],
            shots: [
              {
                shotId: 'SH01',
                sceneId: 'SC01',
                durationSec: 12,
                musicSegment: 'Intro',
                cameraAxisDeg: 30,
                assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@SCN_BAMBOO_PAVILION'],
                cameraMotion: '缓推中景 (slow dolly in)',
                actionSummary: '林川递玉佩',
              },
              {
                shotId: 'SH02',
                sceneId: 'SC01',
                durationSec: 4,
                musicSegment: 'Verse',
                cameraAxisDeg: 210,
                assetRefs: ['@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION'],
                cameraMotion: '过肩反打 (OTS)',
                actionSummary: '苏晚抬头微笑',
              },
            ],
          })
        }
        return sendOpenAiJson(res, {
          stagingPlans: [
            {
              sceneId: 'SC01',
              lightingDirection: '右后侧45度黄金逆光',
              cameraAxisDeg: 30,
              placements: [
                { assetRef: '@CHR_GROOM_V1_ANCIENT', pos: 'left', facing: 'right', propRefs: ['@PRP_JADE_PENDANT'] },
                { assetRef: '@CHR_BRIDE_V1_ANCIENT', pos: 'right', facing: 'left', propRefs: [] },
              ],
            },
          ],
          shots: [
            {
              shotId: 'SH01',
              sceneId: 'SC01',
              durationSec: 4.5,
              startSec: 0,
              endSec: 4.5,
              musicSegment: 'Intro',
              cameraAxisDeg: 30,
              assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION', '@PRP_JADE_PENDANT'],
              cameraMotion: '缓推中景 (slow cinematic dolly-in)',
              composition: '50mm 双人中全景三分法构图，竹叶前景虚化',
              dialogue: '林川：这一眼，仿佛越过千年云海。',
              actionSummary: '林川在左侧轻托羊脂玉佩递向右侧苏晚',
              needEndFrame: false,
            },
            {
              shotId: 'SH02',
              sceneId: 'SC01',
              durationSec: 4.2,
              startSec: 4.5,
              endSec: 8.7,
              musicSegment: 'Chorus',
              cameraAxisDeg: 55,
              assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION'],
              cameraMotion: '同侧轻弧环绕 (gentle arc orbit)',
              composition: '85mm 浅景深双人近景，黄金逆光勾勒发丝',
              dialogue: '苏晚：跨越三生烟火，执手共赴今生。',
              actionSummary: '苏晚抬眸微笑轻接玉佩，二人目光交汇',
              needEndFrame: true,
            },
          ],
        })
      }

      // Step 6：首尾帧提示词
      if (stepKey === 'step6_keyframe_prompts') {
        return sendOpenAiJson(res, [
          {
            shotId: 'SH01',
            firstFramePrompt: 'epic xianxia cinema, 50mm MLS two-shot, groom on left facing right holding jade pendant, bride on right facing left, misty bamboo pavilion golden rim light',
            lastFramePrompt: '',
            negativePrompt: 'watermark, deformed fingers',
            assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION', '@PRP_JADE_PENDANT'],
          },
          {
            shotId: 'SH02',
            firstFramePrompt: 'epic xianxia cinema, 85mm MCU romantic exchange, groom left bride right in misty bamboo courtyard, warm sunlit bokeh',
            lastFramePrompt: 'epic xianxia cinema, 85mm CU hands holding jade pendant together, warm golden backlit petals drifting across frame',
            negativePrompt: 'watermark, deformed fingers',
            assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION'],
          },
        ])
      }

      // Step 7：首轮故意返回堆砌静态外貌的 I2V 脏 JSON → 合同拦截 CONTRACT_I2V_STATIC_APPEARANCE_BLOAT 返修第 2 轮通过
      if (stepKey === 'step7_motion_prompts') {
        if (count === 1) {
          return sendOpenAiJson(res, [
            {
              shotId: 'SH01',
              motionPrompt: '一位25岁黑发大眼睛鹅蛋脸的新郎身穿月白色绣金线汉服头戴白玉发冠站在古亭里面。',
              cameraMotion: '缓推中景 (slow dolly-in)',
              durationSec: 4.5,
              useLastFrame: false,
            },
            {
              shotId: 'SH02',
              motionPrompt: '一位年轻英俊身穿汉服戴玉冠的新郎和穿汉服戴珠钗的新娘站在一起。',
              cameraMotion: '同侧轻弧环绕',
              durationSec: 4.2,
              useLastFrame: true,
            },
          ])
        }
        return sendOpenAiJson(res, [
          {
            shotId: 'SH01',
            motionPrompt: '左侧人物眉眼柔和微扬，缓缓抬手将掌中玉佩向前轻递；镜头保持 50mm 匀速缓推（slow dolly-in）；竹叶与发丝随微风轻柔摆动，逆光花瓣自右向左掠过前景。',
            cameraMotion: '缓推中景 (slow cinematic dolly-in)',
            durationSec: 4.5,
            useLastFrame: false,
            useV2vRef: false,
          },
          {
            shotId: 'SH02',
            motionPrompt: '右侧人物缓缓抬眸露出温柔笑意并轻接玉佩，双人目光自然交汇；镜头沿 180° 同侧轻微弧形环绕（gentle arc orbit），薄纱与花瓣随光斑缓缓飘动并平滑衔接至尾帧构图。',
            cameraMotion: '同侧轻弧环绕 (gentle arc orbit)',
            durationSec: 4.2,
            useLastFrame: true,
            useV2vRef: false,
          },
        ])
      }

      // Step 8：时间轴粗剪编排建议
      if (stepKey === 'step8_assembly_notes') {
        return sendOpenAiJson(res, {
          pacingSummary: '前奏缓推入镜 → 副歌同侧环绕落点定格，首尾严丝合缝零黑帧。',
          audioPolicy: {
            nativeVideoAudio: 'drop_native_audio',
            masterLoudnessLufs: -14.0,
            bgmDuckingDb: -6,
            musicSyncNotes: 'SH02 切点严格对齐 Chorus 强拍点',
          },
          transitions: [{ fromShotId: 'SH01', toShotId: 'SH02', type: 'cross_dissolve', durationSec: 0.4, beatAligned: true }],
          editNotes: ['开启原生视频静音防 AI 杂音污染主题曲', '终镜保留 0.8s 暖光余韵淡出'],
        })
      }

      res.writeHead(400, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: `unexpected step: ${stepKey}` }))
      return
    }
    res.writeHead(404)
    res.end('not found')
  })

  try {
    process.env.TMP = 'C:\\HostSentinelV1Tmp'
    process.env.TEMP = 'C:\\HostSentinelV1Temp'
    process.env.TMPDIR = 'C:\\HostSentinelV1Tmpdir'

    const common = {
      projectId: 'v1-wedding-e2e',
      projectDir: projDir,
      preset: STORY_PRESETS.WEDDING_FILM,
      magpieBaseUrl: mockOpenAi.baseUrl, // 真实指向本地 Mock OpenAI Server，不 mock 任何内部函数！
    }

    // Step 0
    const s0 = await runStoryPipelineAction({
      ...common,
      action: 'init_lock',
      payload: {
        targetVideoEngine: 'seedance',
        singleShotMaxSec: 5,
        coupleInfo: { groomName: '林川', brideName: '苏晚', landmark: '西湖断桥', vow: '跨越三生烟火，执手共赴今生' },
      },
    })
    assert.equal(s0.ok, true)

    // Step 1（自动走真实 HTTP → 1 轮脏 JSON 拦截 → 2 轮返修通过）
    const s1 = await runStoryPipelineAction({ ...common, action: 'gen_script' })
    assert.equal(s1.ok, true)
    assert.equal(s1.executionMode, 'real_llm')
    assert.equal(s1.repairAttempts, 1, 'Step 1 应精确触发 1 轮合同自动返修')
    assert.match(repairFeedbackSeen.get('step1_script') || '', /CONTRACT_MISSING_SCENES/)
    assert.equal(s1.scriptPlan.scenes.length, 3)

    // Step 2（自动走真实 HTTP → music_timing 空洞拦截 → 2 轮返修通过）
    const s2 = await runStoryPipelineAction({ ...common, action: 'gen_music' })
    assert.equal(s2.ok, true)
    assert.equal(s2.executionMode, 'real_llm')
    assert.equal(s2.repairAttempts, 1, 'Step 2 应精确触发 1 轮 music_timing 自动返修')
    assert.match(repairFeedbackSeen.get('step2_music') || '', /CONTRACT_MUSIC_TIMING_GAP/)
    assert.equal(s2.musicPlan.beatSegments.length, 4)

    // Step 3（真实 LLM 提取资产）
    const s3 = await runStoryPipelineAction({ ...common, action: 'extract_assets' })
    assert.equal(s3.ok, true)
    assert.equal(s3.executionMode, 'real_llm')
    assert.equal(s3.repairAttempts, 0)
    assert.ok(s3.assets.length >= 7)

    // Step 4（真实 LLM 推理定妆词 + 拼图 PNG + 婚礼锁 ① 硬停）
    const s4 = await runStoryPipelineAction({ ...common, action: 'gen_asset_images' })
    assert.equal(s4.ok, true)
    assert.equal(s4.executionMode, 'real_llm')
    assert.equal(s4.waitingCustomerLock, true)
    assert.equal(s4.lockStage, STORY_LOCK_STAGES.ASSET_LOOK_LOCK)
    assert.equal(isValidPngFile(s4.proofSheetPath), true)
    await runStoryPipelineAction({ ...common, action: 'confirm_lock', payload: { lockStage: STORY_LOCK_STAGES.ASSET_LOOK_LOCK } })

    // Step 5（首轮超 5s 时长 + 180° 越轴拦截 → 2 轮返修通过）
    const s5 = await runStoryPipelineAction({ ...common, action: 'gen_staging_storyboard' })
    assert.equal(s5.ok, true)
    assert.equal(s5.executionMode, 'real_llm')
    assert.equal(s5.repairAttempts, 1, 'Step 5 应精确拦截超时长与 180° 越轴并自动返修 1 轮')
    assert.match(repairFeedbackSeen.get('step5_staging_storyboard') || '', /CONTRACT_SHOT_DURATION_EXCEEDS_MAX/)
    assert.match(repairFeedbackSeen.get('step5_staging_storyboard') || '', /CONTRACT_STAGING_AXIS_VIOLATION/)
    assert.equal(s5.shots.length, 2)

    // Step 6（真实 LLM 首尾帧提示词 + 九宫格 PNG + 锁 ② 硬停）
    const s6 = await runStoryPipelineAction({ ...common, action: 'gen_keyframes' })
    assert.equal(s6.ok, true)
    assert.equal(s6.executionMode, 'real_llm')
    assert.equal(s6.waitingCustomerLock, true)
    assert.equal(s6.lockStage, STORY_LOCK_STAGES.KEYFRAME_LOCK)
    assert.equal(isValidPngFile(s6.proofSheetPath), true)
    await runStoryPipelineAction({ ...common, action: 'confirm_lock', payload: { lockStage: STORY_LOCK_STAGES.KEYFRAME_LOCK } })

    // Step 7（首轮静态外貌堆砌拦截 → 2 轮纯净动态词返修通过 + 6 项本地机检全绿）
    const s7 = await runStoryPipelineAction({ ...common, action: 'run_preflight_qc' })
    assert.equal(s7.ok, true)
    assert.equal(s7.executionMode, 'real_llm')
    assert.equal(s7.repairAttempts, 1, 'Step 7 应精确拦截静态外貌堆砌并自动返修 1 轮')
    assert.match(repairFeedbackSeen.get('step7_motion_prompts') || '', /CONTRACT_I2V_STATIC_APPEARANCE_BLOAT/)
    assert.equal(s7.qcReport.ok, true)

    // Step 8（真实 LLM 生成 assemblyNotes + 入轴 + 成本账本）
    const s8 = await runStoryPipelineAction({ ...common, action: 'gen_videos_to_timeline' })
    assert.equal(s8.ok, true)
    assert.equal(s8.executionMode, 'real_llm')
    assert.ok(s8.assemblyNotes && s8.assemblyNotes.audioPolicy?.nativeVideoAudio === 'drop_native_audio')
    assert.equal(s8.clips.length, 2)
    assert.ok(s8.executionTrace.length >= 8)

    // 确认宿主机 TMP 环境变量纹丝不动
    assert.equal(process.env.TMP, 'C:\\HostSentinelV1Tmp')
    assert.equal(process.env.TEMP, 'C:\\HostSentinelV1Temp')
    assert.equal(process.env.TMPDIR, 'C:\\HostSentinelV1Tmpdir')
    assert.ok(getWorkbenchTmpDir().endsWith('.tmp'))
  } finally {
    if (origTmp === undefined) delete process.env.TMP
    else process.env.TMP = origTmp
    if (origTemp === undefined) delete process.env.TEMP
    else process.env.TEMP = origTemp
    if (origTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = origTmpdir
    await mockOpenAi.close()
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('4. 返修耗尽绝不放行脏数据 + thinking 参数 HTTP 400 自动降级兼容', async () => {
  const projDir = makeTempDir('dsh-v1-exhaust-thinking-')
  let thinkingRejectCount = 0
  let dirtyCalls = 0
  let mode = 'thinking_downgrade'

  const srv = await startMockServer(async (req, res, { jsonBody }) => {
    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'compat-model-v1' }] }))
      return
    }
    if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
      if (mode === 'thinking_downgrade') {
        if (jsonBody?.thinking !== undefined) {
          thinkingRejectCount++
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: { message: 'unknown parameter: thinking' } }))
          return
        }
        return sendOpenAiJson(res, { ok: true, downgraded: true }, { model: 'compat-model-v1' })
      }
      // 始终返回缺字段的脏 JSON
      dirtyCalls++
      return sendOpenAiJson(res, { title: '永远残缺的剧本' })
    }
    res.writeHead(404)
    res.end()
  })

  try {
    // 4.1 thinking 参数 400 自动降级重试成功
    const llmFn = createDefaultLlmChatFn({ magpieBaseUrl: srv.baseUrl, enableThinking: true })
    const res1 = await llmFn({ systemPrompt: 'test', userPrompt: 'hello' })
    assert.equal(res1.ok, true)
    assert.equal(thinkingRejectCount, 1, '首次携带 thinking 收到 HTTP 400')
    assert.equal(res1.thinkingDowngraded, true, '应自动剔除 thinking 参数降级重发并成功')
    assert.equal(res1.model, 'compat-model-v1')

    // 4.2 返修耗尽（maxRepairs = 2 → 共调用 3 轮仍违约）→ 抛 StepContractValidationError 绝不放行脏数据！
    mode = 'always_dirty'
    await assert.rejects(
      () =>
        runStoryPipelineAction({
          action: 'gen_script',
          projectId: 'exhaust-test',
          projectDir: projDir,
          preset: STORY_PRESETS.COMIC_DRAMA,
          magpieBaseUrl: srv.baseUrl,
          maxRepairs: 2,
        }),
      (err) =>
        err instanceof StepContractValidationError &&
        err.code === 'CONTRACT_VALIDATION_FAILED' &&
        err.repairAttempts === 2 &&
        err.errors.length > 0,
    )
    assert.equal(dirtyCalls, 3, '0 轮初试 + 2 轮返修 = 精确 3 次模型调用后硬拦截')
  } finally {
    await srv.close()
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('5. 双键硬熔断 (PAID_FALLBACK_BLOCKED) + 显式 allow_paid_fallback 切付费 + 离线诚实标注 offline_fallback', async () => {
  const projDir = makeTempDir('dsh-v1-paid-guard-')
  let paidHits = 0
  const paidSrv = await startMockServer(async (req, res) => {
    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'heyang-paid-v1' }] }))
      return
    }
    if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
      paidHits++
      return sendOpenAiJson(res, { paidReply: true }, { model: 'heyang-paid-v1' })
    }
    res.writeHead(404)
    res.end()
  })

  try {
    const fakeCloudConfig = {
      compute: {
        tracks: {
          magpie: { baseUrl: 'http://127.0.0.1:1/v1', apiKey: '' },
          heyang: { baseUrl: paidSrv.baseUrl, apiKey: 'hy-test-secret-001', llmModel: 'heyang-paid-v1' },
        },
      },
    }

    // 5.1 Magpie 离线 + 双键未开 → createDefaultLlmChatFn 与 useLlm:true 均必抛 PAID_FALLBACK_BLOCKED，0 付费请求！
    const blockedLlm = createDefaultLlmChatFn({
      magpieBaseUrl: 'http://127.0.0.1:1/v1',
      cloudConfig: fakeCloudConfig,
      allowPaidFallback: false,
      allow_paid_fallback: false,
    })
    await assert.rejects(
      () => blockedLlm({ systemPrompt: 'sys', userPrompt: 'hi' }),
      (err) => err instanceof PaidFallbackBlockedError && err.code === 'PAID_FALLBACK_BLOCKED',
    )
    await assert.rejects(
      () =>
        runStoryPipelineAction({
          action: 'gen_script',
          projectId: 'blocked-llm',
          projectDir: projDir,
          magpieBaseUrl: 'http://127.0.0.1:1/v1',
          cloudConfig: fakeCloudConfig,
          useLlm: true,
          allowPaidFallback: false,
        }),
      (err) => err instanceof PaidFallbackBlockedError && err.code === 'PAID_FALLBACK_BLOCKED',
    )
    assert.equal(paidHits, 0, '未允许付费回退时绝不允许向付费网关发任何请求')

    // 5.2 显式 allow_paid_fallback: true → 合法切换至测试付费网关
    const allowedLlm = createDefaultLlmChatFn({
      magpieBaseUrl: 'http://127.0.0.1:1/v1',
      cloudConfig: fakeCloudConfig,
      allow_paid_fallback: true,
    })
    const paidRes = await allowedLlm({ systemPrompt: 'sys', userPrompt: 'hi' })
    assert.equal(paidRes.ok, true)
    assert.equal(paidRes.paidFallbackUsed, true)
    assert.equal(paidRes.model, 'heyang-paid-v1')
    assert.equal(paidHits, 1)

    // 5.3 显式 offlineDeterministic: true → 诚实返回 executionMode === 'offline_fallback'
    const offlineRes = await runStoryPipelineAction({
      action: 'gen_script',
      projectId: 'offline-honest',
      projectDir: projDir,
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
      offlineDeterministic: true,
    })
    assert.equal(offlineRes.ok, true)
    assert.equal(offlineRes.executionMode, 'offline_fallback')
    assert.equal(offlineRes.stepExecution.executionMode, 'offline_fallback')
    assert.equal(offlineRes.stepExecution.fallbackReason, 'explicit_offline_mode')
  } finally {
    await paidSrv.close()
    rmSync(projDir, { recursive: true, force: true })
  }
})

test('6. MCP 工具清单正式暴露（story_director_pipeline + story_prompt_templates）及 HTTP 提示词接口实调通过', async () => {
  const dir = makeTempDir('dsh-v1-mcp-')
  try {
    const toolsMap = createUniversalToolRegistry()
    assert.ok(toolsMap.has('story_director_pipeline'), 'MCP 工具清单必须正式暴露 story_director_pipeline')
    assert.ok(toolsMap.has('story_prompt_templates'), 'MCP 工具清单必须正式暴露 story_prompt_templates')
    assert.equal(toolsMap.size, 51, `MCP 工具总数应为 51（原 49 + 新增 2），实得 ${toolsMap.size}`)

    // 6.1 实调 story_prompt_templates (list / assemble / export_json / save_custom / load_custom)
    const tplTool = toolsMap.get('story_prompt_templates')
    const listed = await tplTool.execute({ action: 'list' })
    assert.equal(listed.ok, true)
    assert.equal(listed.steps.length, 10)
    assert.equal(listed.comicAdaptModes.length, 3)

    const assembled = await tplTool.execute({
      action: 'assemble',
      step: 'step1_script',
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
    })
    assert.equal(assembled.ok, true)
    assert.ok(assembled.charCount >= 1200)
    assert.match(assembled.systemPrompt, /推文解说转剧/)

    const savedFile = path.join(dir, 'mcp-exported-templates.json')
    const saved = await tplTool.execute({
      action: 'save_custom',
      filePath: savedFile,
      preset: STORY_PRESETS.MUSIC_MV,
    })
    assert.equal(saved.ok, true)
    assert.equal(existsSync(savedFile), true)

    // 6.2 实调 story_director_pipeline (init_lock -> gen_script offline -> get_state)
    const pipeTool = toolsMap.get('story_director_pipeline')
    const projDir = path.join(dir, 'mcp-story-proj')
    const initOut = await pipeTool.execute({
      action: 'init_lock',
      projectId: 'mcp-story-01',
      projectDir: projDir,
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
    })
    assert.equal(initOut.ok, true)
    assert.equal(initOut.projectLock.adaptMode, COMIC_ADAPT_MODES.NARRATION_PROMO)

    const scriptOut = await pipeTool.execute({
      action: 'gen_script',
      projectId: 'mcp-story-01',
      projectDir: projDir,
      offlineDeterministic: true,
    })
    assert.equal(scriptOut.ok, true)
    assert.equal(scriptOut.executionMode, 'offline_fallback')

    const stateOut = await pipeTool.execute({
      action: 'get_state',
      projectId: 'mcp-story-01',
      projectDir: projDir,
    })
    assert.equal(stateOut.ok, true)
    assert.equal(stateOut.stage, 'gen_script')
    assert.ok(Array.isArray(stateOut.executionTrace) && stateOut.executionTrace.length >= 2)

    // 6.3 实调工作台 Web API `/api/video-workbench/story-prompts`（供前端 66-story-studio.js 使用）
    const webRes = await handleWorkbenchApiRequest(
      new Request('http://127.0.0.1:4399/api/video-workbench/story-prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assemble',
          step: 'step5_staging_storyboard',
          preset: STORY_PRESETS.MUSIC_MV,
        }),
      }),
    )
    assert.equal(webRes.status, 200)
    const webJson = await webRes.json()
    assert.equal(webJson.ok, true)
    assert.ok(webJson.charCount >= 1500)
    assert.match(webJson.systemPrompt, /180°/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('7. 真机 Magpie 兼容回归：跳过生图与重型模型优选轻量文本、零冗余探测复用模型表、上游 502 清晰透传', async () => {
  const realModels = [
    'gpt-image-2',
    'gemini/gemini-3.1-pro-preview',
    'gemini/gemini-3-pro-preview',
    'gemini/gemini-3-flash-preview',
    'gemini/gemini-2.5-flash',
  ]
  assert.equal(pickPreferredMagpieTextModel(realModels), 'gemini/gemini-3-flash-preview')
  assert.equal(pickPreferredMagpieTextModel(realModels, 'gemini/gemini-2.5-flash'), 'gemini/gemini-2.5-flash')

  let modelsCalls = 0
  let lastChatModel = ''
  const srv = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      if (req.url === '/v1/models') {
        modelsCalls += 1
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: realModels.map((id) => ({ id })) }))
        return
      }
      if (req.url === '/v1/chat/completions') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        lastChatModel = body.model
        res.writeHead(502, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'Gemini CLI: This client is no longer supported' } }))
        return
      }
      res.writeHead(404)
      res.end('{}')
    })
  })
  await new Promise((r) => srv.listen(0, '127.0.0.1', r))
  const port = srv.address().port
  const baseUrl = `http://127.0.0.1:${port}/v1`
  const dir = makeTempDir('dsh-v1-magpie-live-compat-')
  try {
    await runStoryPipelineAction({
      action: 'init_lock',
      projectId: 'magpie-compat-01',
      projectDir: dir,
      preset: STORY_PRESETS.WEDDING_FILM,
    })
    await assert.rejects(
      () =>
        runStoryPipelineAction({
          action: 'gen_script',
          projectId: 'magpie-compat-01',
          projectDir: dir,
          magpieBaseUrl: baseUrl,
          allowPaidFallback: false,
        }),
      (err) => err.status === 502 && /Gemini CLI: This client is no longer supported/.test(err.message),
    )
    assert.equal(lastChatModel, 'gemini/gemini-3-flash-preview', '自动探测必须跳过生图与 Pro 选出轻量 Flash 模型')
    assert.equal(modelsCalls, 1, '已探测的 Magpie 模型表必须被复用，不应重复打 /v1/models')
  } finally {
    await new Promise((r) => srv.close(r))
    rmSync(dir, { recursive: true, force: true })
  }
})

test('8. V2.0.0 新增 AI 剧本原创写作 (write_script) + 六维润色 (polish_script) 合同校验/自动返修 + 9项机检 + Gemini-4 优先路由', async () => {
  // 8.1 Gemini-4 优先级路由：Gemini 4 Neon > Gemini 4 Hydrogen > 其他
  assert.equal(
    pickPreferredMagpieTextModel(['gpt-image-2', 'gemini/gemini-4-hydrogen', 'gemini/gemini-4-neon', 'gemini/gemini-3-flash-preview']),
    'gemini/gemini-4-neon',
  )
  assert.equal(
    pickPreferredMagpieTextModel(['gpt-image-2', 'gemini/gemini-4-hydrogen', 'gemini/gemini-3-flash-preview']),
    'gemini/gemini-4-hydrogen',
  )

  // 8.2 升级版 9 项本地机检：拦截 I2V 静态外貌堆砌 + 同场景 180° 越轴跳变
  const qcRes = runScriptPreflightQc({
    projectLock: buildProjectLock({ preset: STORY_PRESETS.URBAN_SUSPENSE, targetVideoEngine: 'seedance', singleShotMaxSec: 5 }),
    locksConfirmed: { assetLookLocked: true, keyframeLocked: true },
    shots: [
      {
        shotId: 'SH01',
        sceneId: 'SC01',
        durationSec: 4,
        cameraAxisDeg: 20,
        assetRefs: ['@CHR_PROTAGONIST', '@SCN_OFFICE'],
        cameraMotion: '缓推中近景',
        motionPrompt: '一位25岁大眼睛鹅蛋脸主角身穿黑色长袍头戴玉冠站在大厅里。',
      },
      {
        shotId: 'SH02',
        sceneId: 'SC01',
        durationSec: 4,
        cameraAxisDeg: 200,
        assetRefs: ['@CHR_PROTAGONIST', '@SCN_OFFICE'],
        cameraMotion: '反打过肩镜',
        motionPrompt: '主角缓慢抬眸目光锁定协议背面，镜头稳态缓推。',
      },
    ],
  })
  assert.equal(qcRes.ok, false)
  assert.equal(qcRes.checkedRuleCount, 9)
  const qcCodes = new Set(qcRes.errors.map((e) => e.code))
  assert.ok(qcCodes.has('QC_I2V_STATIC_APPEARANCE_BLOAT'), '必须拦截 I2V 静态外貌堆砌')
  assert.ok(qcCodes.has('QC_STAGING_AXIS_VIOLATION'), '必须拦截同场 180° 越轴')

  // 8.3 真实 Mock OpenAI 端到端测试 write_script & polish_script（首轮故意缺钩子/缺Diff → 自动返修第2轮通过）
  const dir = makeTempDir('dsh-v2-craft-')
  let writeCalls = 0
  let polishCalls = 0
  const srv = await startMockServer(async (req, res, { jsonBody }) => {
    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ object: 'list', data: [{ id: 'gemini/gemini-4-neon' }] }))
      return
    }
    if (req.method === 'POST' && req.url?.startsWith('/v1/chat/completions')) {
      const sysMsg = (jsonBody?.messages || []).find((m) => m.role === 'system')?.content || ''
      if (sysMsg.includes('Step 0A')) {
        writeCalls++
        if (writeCalls === 1) {
          // 故意缺少 openingHook 与 endingHook 触发合同拦截返修
          return sendOpenAiJson(res, { title: '缺钩子初稿', highConcept: '测试', logline: '测试', totalTargetSec: 60 }, { model: 'gemini/gemini-4-neon' })
        }
        return sendOpenAiJson(
          res,
          {
            title: '雨夜底牌·23点47分',
            highConcept: '雨夜会议室逆转解约局并在电梯口抛出更大黑手悬念',
            logline: '沈砚凭协议背面与停表铁证反杀周明远，却在片尾收到牵出搭档的匿名照片。',
            genre: 'urban_suspense',
            targetPlatform: 'douyin_kuaishou',
            totalTargetSec: 60,
            openingHook: {
              windowSec: 3,
              visualShock: '100mm 特写拍桌解约协议骤切沈砚冷笑抬眸',
              hookLine: '签完这页你以为赢了？可你忘翻背面了。',
              curiosityGap: '协议背面藏着什么翻盘证据？',
            },
            endingHook: {
              hookType: 'cliffhanger_truth',
              finalVisualBeat: '电梯口手机亮屏弹出神秘袖扣抓拍照，重音卡黑',
              closingLine: '原来停表的人，远不止一个。',
              rewatchClue: '开头 00:04 角落闪过的银袖扣与结尾照片同款',
              commentTrigger: '你看清 00:04 的袖扣了吗？评论区留推理！',
            },
            characters: [{ name: '沈砚', tier: 'L1', role: '破局者', voiceFingerprint: '短句精准' }],
            emotionCurve: [
              { act: 1, beat: '黄金3秒危机直入', intensity1to10: 8, summary: '甩协议施压' },
              { act: 2, beat: '背面证物翻开', intensity1to10: 10, summary: '全场反转' },
              { act: 3, beat: '匿名照悬念卡黑', intensity1to10: 9, summary: '引爆追更' },
            ],
            scenes: [
              {
                sceneId: 'SC01',
                era: 'ACT1',
                location: '雨夜顶层落地窗会议室',
                weatherAndLighting: '暴雨夜青蓝冷光配台灯琥珀侧逆光',
                mood: '冷峻紧绷',
                actionBeat: '沈砚把停在 23:47 的银质怀表轻放协议边缘',
                microExpressions: '沈砚视线锁死周明远双眼，指尖轻敲怀表停顿半拍',
                dialogueLines: ['沈砚：周总，你还没看协议背面。'],
                soundDesign: '闷雷雨声 + 怀表落桌清响',
                estDurationSec: 20,
              },
            ],
            complianceCheck: { riskLevel: 'low', notes: ['完全合规'] },
            selfReview: { hookScore: 9.5, endingHookScore: 9.4, pacingScore: 9.2, visualFeasibilityScore: 9.4, revisions: ['达标'] },
          },
          { model: 'gemini/gemini-4-neon' },
        )
      }
      if (sysMsg.includes('Step 0B')) {
        polishCalls++
        if (polishCalls === 1) {
          // 故意缺少 revisionDiffs 触发合同返修
          return sendOpenAiJson(res, { roundNumber: 1, diagnosisSummary: '缺少 diff', polishScorecard: { overallScore100: 85 } }, { model: 'gemini/gemini-4-neon' })
        }
        return sendOpenAiJson(
          res,
          {
            roundNumber: 1,
            diagnosisSummary: '已升级前 3 秒钩子、去 AI 味并重构结尾悬念断点',
            polishScorecard: {
              hookOpeningScore: 19,
              antiAiAndDialogueScore: 18,
              pacingAndArcScore: 14,
              visualShootabilityScore: 14,
              endingHookScore: 15,
              complianceAndCraftScore: 14,
              overallScore100: 94,
              passThreshold90: true,
              aiFlavorLevelAfter: 'very_low',
            },
            openingHookUpgrade: {
              beforeIssue: '原稿开篇偏慢',
              afterVisualShock: '拍桌特写直入',
              afterHookLine: '你忘翻背面了。',
              whyBetter: '冲突提前至第 1 秒',
            },
            endingHookUpgrade: {
              beforeIssue: '原稿结尾泄气',
              afterFinalBeat: '匿名照片袖扣卡黑',
              afterClosingLine: '停表的人不止一个。',
              rewatchClue: '00:04 银袖扣伏笔',
              commentTrigger: '评论区猜幕后操盘手！',
            },
            revisionDiffs: [
              {
                dimension: '去AI味与微表情',
                sceneRef: 'SC01',
                beforeExcerpt: '他心里很愤怒，气氛仿佛凝固了',
                afterExcerpt: '沈砚指节攥白，怀表轻扣玻璃桌面发出一声冷响',
                reason: '删除抽象心理词与套路比喻，转为双通道物理可拍动作',
              },
            ],
            polishedScript: {
              title: '雨夜底牌·23点47分（精修定稿）',
              logline: '雨夜会议室智斗反转，尾镜匿名照片引爆悬念追更。',
              totalTargetSec: 60,
              emotionCurve: [
                { act: 1, beat: '黄金3秒直入', intensity1to10: 8, summary: '拍桌施压' },
                { act: 2, beat: '证据反转', intensity1to10: 10, summary: '时间戳封喉' },
                { act: 3, beat: '匿名照片卡黑', intensity1to10: 9, summary: '结尾强钩子' },
              ],
              scenes: [
                {
                  sceneId: 'SC01',
                  era: 'ACT1',
                  location: '雨夜落地窗会议室',
                  weatherAndLighting: '深夜暴雨冷暖伦勃朗侧逆光',
                  mood: '冷峻悬疑',
                  dialogueLines: ['沈砚：周总，翻开协议背面。'],
                  actionBeat: '沈砚指节轻压裂纹银怀表推至协议边缘',
                  estDurationSec: 20,
                },
              ],
              selfReview: { hookScore: 9.5, pacingScore: 9.3, visualFeasibilityScore: 9.5, revisions: ['六维达标 94 分'] },
            },
            nextRoundSuggestions: ['已达 94 分商业投拍标准，可直接送入 Step 1~8 制片流水线'],
          },
          { model: 'gemini/gemini-4-neon' },
        )
      }
    }
    res.writeHead(404)
    res.end()
  })

  try {
    const wOut = await runStoryPipelineAction({
      action: 'write_script',
      projectId: 'v2-craft-e2e',
      projectDir: dir,
      preset: STORY_PRESETS.URBAN_SUSPENSE,
      magpieBaseUrl: srv.baseUrl,
      payload: { idea: '雨夜会议室反杀解约协议并留结尾悬念', totalTargetSec: 60 },
    })
    assert.equal(wOut.ok, true)
    assert.equal(wOut.executionMode, 'real_llm')
    assert.equal(wOut.repairAttempts, 1, 'Step 0A 应拦截缺钩子初稿并自动返修 1 轮通过')
    assert.equal(wOut.stepExecution.model, 'gemini/gemini-4-neon')
    assert.ok(wOut.scriptDraft?.openingHook?.hookLine)
    assert.ok(wOut.scriptDraft?.endingHook?.closingLine)
    assert.ok(wOut.scriptPlan && wOut.scriptPlan.title === wOut.scriptDraft.title, '应自动同步至 scriptPlan 供后续 8 步衔接')

    const pOut = await runStoryPipelineAction({
      action: 'polish_script',
      projectId: 'v2-craft-e2e',
      projectDir: dir,
      preset: STORY_PRESETS.URBAN_SUSPENSE,
      magpieBaseUrl: srv.baseUrl,
      payload: { rawScript: '主角走进办公室他心里非常愤怒', roundNumber: 1 },
    })
    assert.equal(pOut.ok, true)
    assert.equal(pOut.executionMode, 'real_llm')
    assert.equal(pOut.repairAttempts, 1, 'Step 0B 应拦截缺 revisionDiffs 并自动返修 1 轮通过')
    assert.equal(pOut.polishReport.polishScorecard.overallScore100, 94)
    assert.equal(pOut.polishReport.polishScorecard.passThreshold90, true)
    assert.ok(pOut.polishHistory.length >= 1)
    assert.ok(pOut.modelPriorityGuide?.scriptAndPromptGeneration)

    // 离线确定性兜底同样完整可用
    const offWrite = await runStoryPipelineAction({
      action: 'write_script',
      projectId: 'v2-craft-offline',
      projectDir: path.join(dir, 'offline'),
      preset: STORY_PRESETS.WEDDING_FILM,
      offlineDeterministic: true,
      payload: { idea: '三生三世婚礼微电影', genre: 'wedding_film' },
    })
    assert.equal(offWrite.ok, true)
    assert.equal(offWrite.executionMode, 'offline_fallback')
    assert.ok(offWrite.scriptDraft.openingHook.hookLine.length > 5)
    assert.ok(offWrite.scriptDraft.endingHook.closingLine.length > 5)
  } finally {
    await srv.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
