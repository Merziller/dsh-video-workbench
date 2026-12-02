/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 模块化提示词指令体系总入口 (packages/dsh-tool-media/prompts/index.js)】
 * 合规声明：本模块及子模块全部指令均为 100% 洁净室原创编写，严禁拷贝任何商业软件解包提示词；
 * 方法论开源参考（manju-laoli-skill [MIT] / shuohao-skills [Apache-2.0] / screen-creative-skills [MIT] / awesome-manyu [CC0-1.0]）
 * 均已在根 NOTICE 文件规范致谢。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import {
  buildAssetVisualDistinctionBlock,
  buildCinematographyLexiconBlock,
  buildConcurrentDurationFormulaBlock,
  buildI2vMotionRedlineBlock,
  buildStaging180RuleBlock,
  buildStructuredPromptSlotBlock,
  CAMERA_MOTION_LEXICON,
  LENS_FOCAL_LEXICON,
  LIGHTING_RATIO_LEXICON,
  SHOT_SCALE_LEXICON,
} from './common-rules.js'
import { formatStepSchemaPromptBlock, STEP_KEYS, STEP_SCHEMAS } from './step-schemas.js'
import {
  buildComicDramaTrackPrompt,
  COMIC_ADAPT_MODE_META,
  COMIC_ADAPT_MODES,
  normalizeComicAdaptMode,
} from './track-comic-drama.js'
import { buildMusicMvTrackPrompt, MV_CREATION_METHODS, MV_SECTION_TAGS } from './track-music-mv.js'
import { buildWeddingTrackPrompt, WEDDING_THREE_ERAS } from './track-wedding.js'

export const PROMPT_SYSTEM_VERSION = '1.0.0-cleanroom'

export const STORY_PRESETS = Object.freeze({
  WEDDING_FILM: 'wedding_film',
  COMIC_DRAMA: 'comic_drama',
  MUSIC_MV: 'music_mv',
})

export const STYLE_ANCHORS = Object.freeze({
  donghua_3d: {
    id: 'donghua_3d',
    label: '国漫 3D 电影质感',
    positiveTokens:
      'Chinese 3D donghua CGI film look, refined skin subsurface scattering, volumetric cinematic rim lighting, silky fabric physics, 8k film grain',
    negativeTokens: 'flat 2d sticker, distorted fingers, extra limbs, watermark, text overlay, plastic mannequin face',
    colorPalette: 'obsidian blue, warm champagne gold, rose mist',
  },
  xianxia_cinema: {
    id: 'xianxia_cinema',
    label: '仙侠古风电影（三生三世第一世）',
    positiveTokens:
      'epic xianxia cinema live-action aesthetics, flowing silk hanfu, misty bamboo courtyard, golden hour backlit petals, anamorphic lens flare',
    negativeTokens: 'modern clothing, neon plastic, blurry face, watermark, subtitles',
    colorPalette: 'jade mist, warm gold, ivory silk',
  },
  republic_film: {
    id: 'republic_film',
    label: '民国胶片电影（三生三世第二世）',
    positiveTokens:
      '1930s Shanghai vintage 35mm cinema film, rain-slicked cobblestone street, tailored wool coat and silk qipao, warm tungsten streetlamp glow',
    negativeTokens: 'modern cars, LED billboard, oversaturated cartoon, watermark',
    colorPalette: 'amber tungsten, deep indigo, sepia shadow',
  },
  french_wedding: {
    id: 'french_wedding',
    label: '法式高定婚礼电影（三生三世第三世）',
    positiveTokens:
      'haute couture French garden wedding cinematography, satin gown and bespoke tuxedo, soft sunlit bokeh, tender natural skin tones, editorial 50mm lens',
    negativeTokens: 'harsh flash, messy crowd, distorted face, watermark, low resolution',
    colorPalette: 'champagne ivory, blush rose, soft gold',
  },
  cel_anime: {
    id: 'cel_anime',
    label: '精品赛璐璐动态漫剧',
    positiveTokens:
      'high-budget theatrical cel-shaded anime keyframe, crisp lineart, dramatic rim highlight, expressive eyes, clean background painting',
    negativeTokens: '3d uncanny render, muddy lines, watermark, text bubble',
    colorPalette: 'cobalt sky, coral sunset, clean cream',
  },
})

/** 支持 V2V（参考视频运镜/动作）能力的云端视频引擎白名单 */
export const VIDEO_ENGINE_CAPABILITIES = Object.freeze({
  seedance: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true },
  kling: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true },
  runway: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true },
  hailuo: { maxSec: 6, firstLastFrame: true, v2vRefVideo: false },
  sora: { maxSec: 10, firstLastFrame: false, v2vRefVideo: false },
  custom_http: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true },
})

const STEP_ALIASES = Object.freeze({
  1: 'step1_script',
  step1: 'step1_script',
  step1_script: 'step1_script',
  gen_script: 'step1_script',
  script: 'step1_script',

  2: 'step2_music',
  step2: 'step2_music',
  step2_music: 'step2_music',
  gen_music: 'step2_music',
  music: 'step2_music',

  3: 'step3_assets',
  step3: 'step3_assets',
  step3_assets: 'step3_assets',
  extract_assets: 'step3_assets',
  assets: 'step3_assets',

  4: 'step4_asset_prompts',
  step4: 'step4_asset_prompts',
  step4_asset_prompts: 'step4_asset_prompts',
  gen_asset_images: 'step4_asset_prompts',
  asset_prompts: 'step4_asset_prompts',

  5: 'step5_staging_storyboard',
  step5: 'step5_staging_storyboard',
  step5_staging_storyboard: 'step5_staging_storyboard',
  gen_staging_storyboard: 'step5_staging_storyboard',
  storyboard: 'step5_staging_storyboard',

  6: 'step6_keyframe_prompts',
  step6: 'step6_keyframe_prompts',
  step6_keyframe_prompts: 'step6_keyframe_prompts',
  gen_keyframes: 'step6_keyframe_prompts',
  keyframes: 'step6_keyframe_prompts',

  7: 'step7_motion_prompts',
  step7: 'step7_motion_prompts',
  step7_motion_prompts: 'step7_motion_prompts',
  run_preflight_qc: 'step7_motion_prompts',
  motion: 'step7_motion_prompts',

  8: 'step8_assembly_notes',
  step8: 'step8_assembly_notes',
  step8_assembly_notes: 'step8_assembly_notes',
  gen_videos_to_timeline: 'step8_assembly_notes',
  assembly: 'step8_assembly_notes',
})

export function normalizeStepKey(step) {
  if (typeof step === 'number') return STEP_ALIASES[step] || ''
  const s = String(step || '').trim().toLowerCase()
  return STEP_ALIASES[s] || ''
}

const STEP_ROLE_HEADERS = Object.freeze({
  step1_script: {
    role: '首席电影与短剧编剧导演',
    mission:
      '依据五道前置立项锁、赛道专属规范与原始故事/问卷素材，输出高完成度、强视觉画面感、情绪曲线清晰且可直接投入制片的分幕剧本 JSON。',
  },
  step2_music: {
    role: '影视主题曲制作人与音乐节奏总监',
    mission:
      '贯彻“音乐先行”工业管线：确立音乐创作 Brief 与原创版权边界，谱写结构完整且贴合剧情的段落歌词，并输出无缝连续的 `beatSegments` 供全片分镜严格踩点。',
  },
  step3_assets: {
    role: '影视美术统筹与角色资产架构师',
    mission:
      '通读全剧本提取去重后的角色(CHR)/场景(SCN)/道具(PRP)/音色(AUD)统一台账，构建跨时期共享 `identityGroupId` 身份锚点与跨角色防撞色配色体系。',
  },
  step4_asset_prompts: {
    role: '首席影视概念美术指导（定妆锁图 ① 负责人）',
    mission:
      '为每项视觉资产编写 6 格结构化高精定妆生图提示词，严格锁死全局画风锚点、材质工艺、五官保真与雷区过滤，产出可直接交给客户/导演拍板的定妆主图指令。',
  },
  step5_staging_storyboard: {
    role: '电影分镜导演与摄影指导 (DP)',
    mission:
      '先立 180° 空间站位蓝图 (Staging) 防跳轴穿帮，再按“中文 4 字/秒 + 并发动作计 0”精准合算单镜时长，将所有分镜严丝合缝对齐音乐节拍段落并挂齐 @资产编码。',
  },
  step6_keyframe_prompts: {
    role: '电影分镜概念画师（关键帧九宫格锁图 ② 负责人）',
    mission:
      '严格继承已锁定资产主图与本场 Staging 站位，为每条分镜输出高精度首帧（及必要转场尾帧）静态构图提示词，把 80% 返工截停在低成本生图阶段。',
  },
  step7_motion_prompts: {
    role: 'AI 图生视频 (I2V) 动态导演',
    mission:
      '基于已锁定高清首帧图编写纯净的视觉条件动态指令：彻底禁止堆砌长篇静态外貌描写，专注刻画主体微表情与动作轨迹、专业运镜、物理环境动态与尾帧过渡衔接。',
  },
  step8_assembly_notes: {
    role: '电影后期剪辑与声画母带指导',
    mission:
      '汇总全片分镜、音乐节拍点、静音策略与转场节奏，输出可直接驱动时间轴合成与音频母带出片的工业级编排指导 JSON。',
  },
})

/** 构造标准 Step 0 五道前置立项与画风锁对象（100% 向下兼容旧字段，新增 adaptMode） */
export function buildProjectLock(input = {}) {
  const preset = Object.values(STORY_PRESETS).includes(input.preset) ? input.preset : STORY_PRESETS.WEDDING_FILM
  const targetVideoEngine = VIDEO_ENGINE_CAPABILITIES[input.targetVideoEngine] ? input.targetVideoEngine : 'seedance'
  const engineCap = VIDEO_ENGINE_CAPABILITIES[targetVideoEngine]
  const defaultAnchorId =
    preset === STORY_PRESETS.COMIC_DRAMA
      ? 'donghua_3d'
      : preset === STORY_PRESETS.MUSIC_MV
        ? 'cel_anime'
        : 'xianxia_cinema'
  const anchorBase = STYLE_ANCHORS[input.styleAnchorId] || STYLE_ANCHORS[defaultAnchorId] || STYLE_ANCHORS.xianxia_cinema
  const rawStorySource = String(
    input.storySource ||
      (preset === STORY_PRESETS.WEDDING_FILM
        ? 'couple_questionnaire'
        : preset === STORY_PRESETS.MUSIC_MV
          ? 'lyrics_theme'
          : 'novel_adapt'),
  )
  const inferredAdaptMode =
    input.adaptMode || (rawStorySource === 'narration_script' ? COMIC_ADAPT_MODES.NARRATION_PROMO : COMIC_ADAPT_MODES.MODERATE)

  return {
    version: '1.0',
    preset,
    adaptMode: normalizeComicAdaptMode(inferredAdaptMode),
    storySource: rawStorySource,
    targetVideoEngine,
    aspectRatio: ['16:9', '9:16', '3:4'].includes(input.aspectRatio)
      ? input.aspectRatio
      : preset === STORY_PRESETS.WEDDING_FILM
        ? '16:9'
        : '9:16',
    styleAnchor: {
      ...anchorBase,
      ...(input.customStyleAnchor || {}),
    },
    approvalMode:
      input.approvalMode === 'auto_batch'
        ? 'auto_batch'
        : input.approvalMode === 'three_stage_customer_lock'
          ? 'three_stage_customer_lock'
          : preset === STORY_PRESETS.WEDDING_FILM
            ? 'three_stage_customer_lock'
            : 'auto_batch',
    singleShotMaxSec: Math.min(engineCap.maxSec, Math.max(3, Number(input.singleShotMaxSec || 5))),
  }
}

function buildProjectLockContextBlock(lock) {
  return [
    '## 【当前工程五道立项与画风锁（实时注入 · 全片不可违背）】',
    `- 指令体系版本：\`${PROMPT_SYSTEM_VERSION}\``,
    `- 制片赛道 (\`preset\`)：\`${lock.preset}\`${lock.preset === STORY_PRESETS.COMIC_DRAMA ? ` · 漫剧改编档位 (\`adaptMode\`)：\`${lock.adaptMode}\`` : ''}`,
    `- 故事来源 (\`storySource\`)：\`${lock.storySource}\``,
    `- 目标视频引擎 (\`targetVideoEngine\`)：\`${lock.targetVideoEngine}\` · 单镜时长硬上限：\`${lock.singleShotMaxSec}s\``,
    `- 画幅比例 (\`aspectRatio\`)：\`${lock.aspectRatio}\` · 审批门禁 (\`approvalMode\`)：\`${lock.approvalMode}\``,
    `- 全局不可覆盖画风锚点 (\`styleAnchor.id=${lock.styleAnchor?.id || 'custom'}\`)：`,
    `  * 正向画风词：${lock.styleAnchor?.positiveTokens || ''}`,
    `  * 负向防雷词：${lock.styleAnchor?.negativeTokens || ''}`,
    `  * 全局主色调：${lock.styleAnchor?.colorPalette || ''}`,
  ].join('\n')
}

function buildCommonRulesForStep(stepKey, lock) {
  const blocks = []
  if (stepKey === 'step1_script') {
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
  } else if (stepKey === 'step2_music') {
    blocks.push(
      [
        '## 一、音乐先行与时间轴对齐通用原则',
        '1. 音乐不是最后随便铺的贴片，而是全片剪辑与分镜节奏的骨架。',
        '2. `beatSegments` 必须构成从 `0` 秒到 `durationSec` 的严格连续时间分区，零重叠、零空洞。',
        '3. 每段 `energy`（0.0~1.0）决定下游 Step 5 分镜切镜密度与运镜力度。',
      ].join('\n'),
    )
  } else if (stepKey === 'step3_assets') {
    blocks.push(buildAssetVisualDistinctionBlock())
  } else if (stepKey === 'step4_asset_prompts') {
    blocks.push(buildAssetVisualDistinctionBlock())
    blocks.push(buildStructuredPromptSlotBlock())
  } else if (stepKey === 'step5_staging_storyboard') {
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildStaging180RuleBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
  } else if (stepKey === 'step6_keyframe_prompts') {
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildStaging180RuleBlock())
    blocks.push(buildStructuredPromptSlotBlock())
  } else if (stepKey === 'step7_motion_prompts') {
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildI2vMotionRedlineBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
  } else if (stepKey === 'step8_assembly_notes') {
    blocks.push(buildCinematographyLexiconBlock())
  }
  return blocks.join('\n\n')
}

function buildTrackRulesForStep(stepKey, preset, adaptMode, lock) {
  if (preset === STORY_PRESETS.WEDDING_FILM) {
    return buildWeddingTrackPrompt(stepKey, lock)
  }
  if (preset === STORY_PRESETS.MUSIC_MV) {
    return buildMusicMvTrackPrompt(stepKey, lock)
  }
  return buildComicDramaTrackPrompt(stepKey, adaptMode, lock)
}

/**
 * 动态装配工业级 V1.0.0 完整系统提示词。
 * 按赛道（wedding_film / comic_drama / music_mv）+ 漫剧 3 档改编模式（faithful / moderate / narration_promo）
 * + 五道立项锁 + 通用影视工业法则 + 当步 JSON Schema & 自查表 + 自定义覆盖，实时装配输出。
 */
export function getDirectorSystemPrompt({
  step,
  preset = '',
  adaptMode = '',
  projectLock = null,
  customOverrides = null,
} = {}) {
  const stepKey = normalizeStepKey(step)
  if (!stepKey || !STEP_SCHEMAS[stepKey]) {
    throw new Error(`未知导演步骤 step: ${step}（支持 ${STEP_KEYS.join(', ')} 或 1..8）`)
  }

  const effectivePreset = preset || projectLock?.preset || STORY_PRESETS.WEDDING_FILM
  const lock = buildProjectLock({
    ...(projectLock || {}),
    preset: effectivePreset,
    ...(adaptMode ? { adaptMode } : {}),
  })
  const effectiveAdaptMode = normalizeComicAdaptMode(adaptMode || lock.adaptMode)
  const roleInfo = STEP_ROLE_HEADERS[stepKey]
  const schema = STEP_SCHEMAS[stepKey]

  // 支持按 stepKey 整段覆盖（replaceSystemPrompt）或追加定制说明（appendPrompt / systemPrompt）
  const stepOverride = customOverrides?.steps?.[stepKey] || customOverrides?.[stepKey] || null
  if (stepOverride && typeof stepOverride === 'object' && stepOverride.replaceSystemPrompt) {
    return String(stepOverride.replaceSystemPrompt)
  }

  const sections = [
    `# 【禾杨视频工坊 · 工业级导演指令 V1.0.0】${schema.title}`,
    `你是**${roleInfo.role}**。你的核心职责：${roleInfo.mission}`,
    buildProjectLockContextBlock(lock),
    buildTrackRulesForStep(stepKey, lock.preset, effectiveAdaptMode, lock),
    buildCommonRulesForStep(stepKey, lock),
    formatStepSchemaPromptBlock(stepKey),
  ]

  const extraNote =
    typeof stepOverride === 'string'
      ? stepOverride
      : stepOverride?.appendPrompt ||
        (stepOverride?.systemPrompt && stepOverride.systemPrompt !== OFFICIAL_V1_TEMPLATES.steps?.[stepKey]?.systemPrompt
          ? stepOverride.systemPrompt
          : '')
  if (String(extraNote || '').trim()) {
    sections.push(`## 【主理人热加载自定义追加指令】\n${String(extraNote).trim()}`)
  }

  return sections.filter(Boolean).join('\n\n')
}

/**
 * 官方 V1.0.0 100% 洁净室原创 8 步制片指令模板对象（支持本地 JSON 热替换与向下兼容）。
 * 每个步骤的 `systemPrompt` 均为完整工业级厚度指令，而非精简骨架。
 */
function buildOfficialV1Templates() {
  const steps = {}
  const defaultLock = buildProjectLock({ preset: STORY_PRESETS.WEDDING_FILM })
  for (const key of STEP_KEYS) {
    const schema = STEP_SCHEMAS[key]
    const lock = defaultLock
    const roleInfo = STEP_ROLE_HEADERS[key]
    steps[key] = Object.freeze({
      id: key,
      stepNumber: schema.stepNumber,
      title: schema.title,
      outputKind: schema.outputKind,
      requiredFields: schema.requiredFields,
      systemPrompt: [
        `# 【禾杨视频工坊 · 工业级导演指令 V1.0.0】${schema.title}`,
        `你是**${roleInfo.role}**。你的核心职责：${roleInfo.mission}`,
        buildProjectLockContextBlock(lock),
        buildTrackRulesForStep(key, lock.preset, lock.adaptMode, lock),
        buildCommonRulesForStep(key, lock),
        formatStepSchemaPromptBlock(key),
      ]
        .filter(Boolean)
        .join('\n\n'),
    })
  }
  return Object.freeze({
    version: PROMPT_SYSTEM_VERSION,
    presets: STORY_PRESETS,
    comicAdaptModes: COMIC_ADAPT_MODES,
    steps: Object.freeze(steps),
  })
}

export const OFFICIAL_V1_TEMPLATES = buildOfficialV1Templates()

/** 列出 V1.0.0 全部赛道、漫剧 3 档模式、8 步目录与字符厚度统计（供 MCP 与 Web 前端使用） */
export function listDirectorPromptCatalog() {
  const tracks = [
    {
      preset: STORY_PRESETS.WEDDING_FILM,
      label: 'AI 婚礼微电影（三生三世锚点 · 三阶段客户确认锁）',
      eras: WEDDING_THREE_ERAS,
    },
    {
      preset: STORY_PRESETS.COMIC_DRAMA,
      label: '小说 / 推文漫剧（3 档完整导演模式）',
      adaptModes: Object.values(COMIC_ADAPT_MODE_META),
    },
    {
      preset: STORY_PRESETS.MUSIC_MV,
      label: '定制音乐 MV（音乐 Brief + 版权边界 + music_timing 节拍合同）',
      methods: MV_CREATION_METHODS,
      sectionTags: MV_SECTION_TAGS,
    },
  ]

  const steps = STEP_KEYS.map((key) => {
    const sc = STEP_SCHEMAS[key]
    const weddingLen = getDirectorSystemPrompt({ step: key, preset: STORY_PRESETS.WEDDING_FILM }).length
    const comicNarrationLen = getDirectorSystemPrompt({
      step: key,
      preset: STORY_PRESETS.COMIC_DRAMA,
      adaptMode: COMIC_ADAPT_MODES.NARRATION_PROMO,
    }).length
    const mvLen = getDirectorSystemPrompt({ step: key, preset: STORY_PRESETS.MUSIC_MV }).length
    return {
      id: key,
      stepNumber: sc.stepNumber,
      title: sc.title,
      outputKind: sc.outputKind,
      requiredFields: sc.requiredFields,
      checklistCount: (sc.selfCheckChecklist || []).length,
      promptChars: {
        wedding_film: weddingLen,
        comic_drama_narration_promo: comicNarrationLen,
        music_mv: mvLen,
      },
    }
  })

  return {
    version: PROMPT_SYSTEM_VERSION,
    tracks,
    comicAdaptModes: Object.values(COMIC_ADAPT_MODE_META),
    styleAnchors: Object.values(STYLE_ANCHORS).map((a) => ({ id: a.id, label: a.label, colorPalette: a.colorPalette })),
    steps,
  }
}

/**
 * 稿件级 6 项本地机检门禁（在发起任何收费云端生视频请求前强制执行，零费用拦截 80% 返工！）。
 */
export function runScriptPreflightQc({
  projectLock,
  shots = [],
  knownAssetCodes = [],
  locksConfirmed = { assetLookLocked: false, keyframeLocked: false },
  allowPaidFallback = false,
  magpieAvailable = true,
} = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(projectLock)
  const engineCap = VIDEO_ENGINE_CAPABILITIES[lock.targetVideoEngine] || VIDEO_ENGINE_CAPABILITIES.seedance
  const knownSet = new Set((knownAssetCodes || []).map((c) => String(c).toUpperCase()))

  // 规则 4：婚礼三阶段确认锁严禁越过
  if (lock.approvalMode === 'three_stage_customer_lock') {
    if (!locksConfirmed.assetLookLocked) {
      errors.push({
        code: 'QC_LOCK_BYPASSED',
        message: '婚礼模式尚未完成【客户确认锁 ①：三世定妆照锁图】，已拦截收费生视频',
      })
    }
    if (!locksConfirmed.keyframeLocked) {
      errors.push({
        code: 'QC_LOCK_BYPASSED',
        message: '婚礼模式尚未完成【客户确认锁 ②：分镜关键帧九宫格锁图】，已拦截收费生视频',
      })
    }
  }

  // 规则 6：防静默扣费硬熔断
  if (!magpieAvailable && allowPaidFallback !== true) {
    errors.push({
      code: 'QC_PAID_FALLBACK_BLOCKED',
      message: '本机免费号池不可用且未显式允许付费回退 (allowPaidFallback=false)，已硬熔断',
    })
  }

  for (const sh of shots || []) {
    const sid = sh.shotId || 'unknown-shot'
    const refs = Array.isArray(sh.assetRefs) ? sh.assetRefs.map((r) => String(r).toUpperCase()) : []

    // 规则 1：漏挂 @资产 或引用未建档资产
    if (refs.length === 0) {
      errors.push({ code: 'QC_MISSING_ASSET_REF', shotId: sid, message: `镜头 ${sid} 未绑定任何 @CHR/@SCN/@PRP 资产引用` })
    } else if (knownSet.size > 0) {
      const unknown = refs.filter((r) => !knownSet.has(r))
      if (unknown.length > 0) {
        warnings.push({
          code: 'QC_UNKNOWN_ASSET_REF',
          shotId: sid,
          message: `镜头 ${sid} 引用了未建档资产: ${unknown.join(', ')}`,
        })
      }
    }

    // 规则 2：单镜时长超引擎上限
    const dur = Number(sh.durationSec || 0)
    if (!Number.isFinite(dur) || dur <= 0 || dur > lock.singleShotMaxSec) {
      errors.push({
        code: 'QC_DURATION_EXCEEDS_ENGINE',
        shotId: sid,
        message: `镜头 ${sid} 时长 ${dur}s 超出上限 ${lock.singleShotMaxSec}s（${lock.targetVideoEngine}）`,
      })
    }

    // 规则 3：缺少运镜或动作描述
    if (!String(sh.cameraMotion || '').trim()) {
      errors.push({ code: 'QC_MISSING_CAMERA_MOTION', shotId: sid, message: `镜头 ${sid} 缺少运镜指令 (cameraMotion)` })
    }

    // 规则 5：配置了参考视频但目标引擎不支持 V2V
    if (sh.useV2vRef && !engineCap.v2vRefVideo) {
      errors.push({
        code: 'QC_UNSUPPORTED_V2V_ENGINE',
        shotId: sid,
        message: `镜头 ${sid} 启用了参考视频 V2V，但目标引擎 ${lock.targetVideoEngine} 不支持参考视频，已拦错省费`,
      })
    }
  }

  return {
    ok: errors.length === 0,
    status: errors.length > 0 ? 'fail' : warnings.length > 0 ? 'pass_with_warnings' : 'pass',
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  }
}

/** 导出/导入本地自定义模板 JSON（允许主理人无代码微调任何步骤提示词，支持赛道与 3 档模式展开导出） */
export function exportTemplatesJson(customOverrides = null, { preset = '', adaptMode = '', projectLock = null } = {}) {
  const assembledSteps = {}
  for (const key of STEP_KEYS) {
    const baseStep = OFFICIAL_V1_TEMPLATES.steps[key]
    const dynamicPrompt =
      preset || adaptMode || projectLock
        ? getDirectorSystemPrompt({ step: key, preset, adaptMode, projectLock, customOverrides })
        : baseStep.systemPrompt
    assembledSteps[key] = {
      ...baseStep,
      systemPrompt: dynamicPrompt,
      ...(customOverrides?.steps?.[key] || {}),
    }
  }
  const merged = {
    version: customOverrides?.version || OFFICIAL_V1_TEMPLATES.version,
    preset: preset || projectLock?.preset || STORY_PRESETS.WEDDING_FILM,
    adaptMode: normalizeComicAdaptMode(adaptMode || projectLock?.adaptMode || COMIC_ADAPT_MODES.MODERATE),
    steps: assembledSteps,
  }
  return JSON.stringify(merged, null, 2)
}

export function loadTemplatesFromFile(filePath) {
  if (!filePath || !existsSync(filePath)) return OFFICIAL_V1_TEMPLATES
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
  const mergedSteps = {}
  for (const key of STEP_KEYS) {
    mergedSteps[key] = {
      ...OFFICIAL_V1_TEMPLATES.steps[key],
      ...(parsed.steps?.[key] || {}),
    }
  }
  return {
    version: parsed.version || OFFICIAL_V1_TEMPLATES.version,
    preset: parsed.preset || STORY_PRESETS.WEDDING_FILM,
    adaptMode: normalizeComicAdaptMode(parsed.adaptMode || COMIC_ADAPT_MODES.MODERATE),
    steps: mergedSteps,
  }
}

export function saveTemplatesToFile(filePath, templatesObj, options = {}) {
  writeFileSync(filePath, exportTemplatesJson(templatesObj, options), 'utf8')
  return filePath
}

export {
  buildAssetVisualDistinctionBlock,
  buildCinematographyLexiconBlock,
  buildComicDramaTrackPrompt,
  buildConcurrentDurationFormulaBlock,
  buildI2vMotionRedlineBlock,
  buildMusicMvTrackPrompt,
  buildStaging180RuleBlock,
  buildStructuredPromptSlotBlock,
  buildWeddingTrackPrompt,
  CAMERA_MOTION_LEXICON,
  COMIC_ADAPT_MODE_META,
  COMIC_ADAPT_MODES,
  formatStepSchemaPromptBlock,
  LENS_FOCAL_LEXICON,
  LIGHTING_RATIO_LEXICON,
  MV_CREATION_METHODS,
  MV_SECTION_TAGS,
  normalizeComicAdaptMode,
  SHOT_SCALE_LEXICON,
  STEP_KEYS,
  STEP_SCHEMAS,
  WEDDING_THREE_ERAS,
}
