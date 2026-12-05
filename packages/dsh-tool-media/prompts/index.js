/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V2.0.0 模块化提示词指令体系总入口 (packages/dsh-tool-media/prompts/index.js)】
 * 合规声明：本模块及全部子模块指令均为 100% 洁净室原创编写，严禁拷贝任何商业软件解包提示词；
 * 开源方法论致谢（manju-laoli-skill [MIT] / shuohao-skills [Apache-2.0] / screen-creative-skills [MIT] / awesome-manyu [CC0-1.0] 等）
 * 均已于仓库根 NOTICE 规范保留。
 *
 * V2.0.0 核心升级：
 *   - 新增双剧本工坊模式：`step0a_script_writing`（AI 剧本原创写作）与 `step0b_script_polish`（六维外科手术级多轮润色）；
 *   - 全 10 步指令均升维为极尽详尽工业级规则书（含黄金前 3 秒留人钩子 + 结尾强留存/互动钩子 + 可见性三角 + 双通道微表情 +
 *     打斗冲击动力学 + 角色分层防撞与生物歧义防雷 + 7 大视频引擎语法适配矩阵）；
 *   - 全面植入【V2.0.0 工业模型优先级路由指南】（Gemini 4 Neon > Gemini 4 Hydrogen > 其他；Skill 优化：Claude Opus 5.5/Fable 5.2 + GPT 6.2 Sol）；
 *   - 新增第 4 主赛道：`urban_suspense`（现代悬疑都市爽剧），并与 `wedding_film` / `comic_drama` / `music_mv` 完全兼容；
 *   - 本地机检门禁升级为 8+ 项硬校验（新增 I2V 静态外貌堆砌拦截、180° 越轴拦截与首尾钩子预警）；
 *   - 100% 向下兼容 V1.0 所有旧导出（`OFFICIAL_V1_TEMPLATES` 保持 8 步键结构，同时导出完整 10 步 `OFFICIAL_V2_TEMPLATES`）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import {
  buildAssetVisualDistinctionBlock,
  buildCinematographyLexiconBlock,
  buildCombatAndDynamicsBlock,
  buildComplianceAndAntiAiBlock,
  buildConcurrentDurationFormulaBlock,
  buildI2vMotionRedlineBlock,
  buildSeedanceMultiShot15sGuideBlock,
  buildSelfMediaHookRulesBlock,
  buildStaging180RuleBlock,
  buildStructuredPromptSlotBlock,
  buildVisualPhysicsLogicBlock,
  buildVoiceCastingAndDualModeRulesBlock,
  CAMERA_MOTION_LEXICON,
  LENS_FOCAL_LEXICON,
  LIGHTING_RATIO_LEXICON,
  SHOT_SCALE_LEXICON,
  VIDEO_ENGINE_PROMPT_PROFILES,
} from './common-rules.js'
import { buildModelPriorityGuideBlock, MODEL_PRIORITY_GUIDE } from './model-routing.js'
import {
  buildScriptPolishMasterRules,
  buildScriptWritingMasterRules,
  SCRIPT_CRAFT_GENRES,
  SCRIPT_CRAFT_STEP_KEYS,
  TARGET_PLATFORMS,
} from './script-craft.js'
import {
  ALL_STEP_KEYS,
  CORE_PIPELINE_STEP_KEYS,
  formatStepSchemaPromptBlock,
  STEP_KEYS,
  STEP_SCHEMAS,
} from './step-schemas.js'
import {
  buildComicDramaTrackPrompt,
  COMIC_ADAPT_MODE_META,
  COMIC_ADAPT_MODES,
  normalizeComicAdaptMode,
} from './track-comic-drama.js'
import { buildMusicMvTrackPrompt, MV_CREATION_METHODS, MV_SECTION_TAGS } from './track-music-mv.js'
import { buildUrbanSuspenseTrackPrompt, URBAN_SUSPENSE_SUBGENRES } from './track-urban-suspense.js'
import { buildWeddingTrackPrompt, WEDDING_THREE_ERAS } from './track-wedding.js'

export const PROMPT_SYSTEM_VERSION = '2.0.0-cleanroom'

export const STORY_PRESETS = Object.freeze({
  WEDDING_FILM: 'wedding_film',
  COMIC_DRAMA: 'comic_drama',
  MUSIC_MV: 'music_mv',
  URBAN_SUSPENSE: 'urban_suspense',
})

/** 三模式声画策略枚举（音画同出首推 / 高燃旁白解说 / 本机口型实验） */
export const AUDIO_VISUAL_MODES = Object.freeze({
  NATIVE_AUDIO_VIDEO: 'native_audio_video', // 模式 S（首推）· 音画同出（Seedance 2.0 / 2.5 / 可灵 2.6 Audio / Veo 3 / Sora 2，保留原生对白与环境音效 + BGM 智能闪避混音）
  NARRATION_BEATCUT: 'narration_beatcut',   // 模式 A · 高燃旁白解说（无原生音轨模型首选：纯净单一中文音色 + 闭口零张嘴 + 强拍快切）
  DIALOGUE_LIPSYNC: 'dialogue_lipsync',     // 模式 B · 本机口型实验（MuseTalk 局部口型，含动态长镜头防呆警示）
})

export const AUDIO_VISUAL_MODE_META = Object.freeze({
  [AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO]: Object.freeze({
    id: AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO,
    label: '音画同出（Seedance 2.0 推荐）',
    badge: '首推 · 4~15s 原生声画',
    recommendedEngines: ['seedance', 'kling', 'veo', 'sora'],
    skipsTtsAndLipsync: true,
    summary: '保留视频原生人物嘶吼对白、自然口型与刀剑/炮火/警报/快门物理音效，跳过外部 TTS 与 MuseTalk，只与高燃 BGM 副歌做智能侧链闪避混音。',
    advisoryWarning: '',
  }),
  [AUDIO_VISUAL_MODES.NARRATION_BEATCUT]: Object.freeze({
    id: AUDIO_VISUAL_MODES.NARRATION_BEATCUT,
    label: '高燃旁白解说',
    badge: '无原生音轨首选',
    recommendedEngines: ['hailuo', 'vidu', 'runway', 'grok_video', 'seedance'],
    skipsTtsAndLipsync: false,
    summary: '锁定单一纯净高质量中文旁白音色（默认阻断跨人/英文 emoRefAudio 串音，语速锁在 0.94x~1.08x），画面全程闭口聚焦微表情与 1.5s–3.5s 强拍快切。',
    advisoryWarning: '',
  }),
  [AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC]: Object.freeze({
    id: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC,
    label: '本机口型实验（MuseTalk）',
    badge: '实验性 · 仅限静态近景正脸',
    recommendedEngines: ['kling', 'seedance', 'hailuo'],
    skipsTtsAndLipsync: false,
    summary: '多角色独立锁声纹 + 本机 MuseTalk 局部唇形同步（严限正脸/半侧脸近景特写镜头）。',
    advisoryWarning: '⚠️ 防呆警示：MuseTalk 局部口型对动态长镜头易出现机械连续动嘴或不自然穿帮，强对白大片请优先切换「音画同出（Seedance 2.0 推荐）」模式！',
  }),
})

export function normalizeAudioVisualMode(raw = '') {
  const s = String(raw || '').trim().toLowerCase()
  if (
    s === AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO ||
    s === 'native' ||
    s === 'native_av' ||
    s === 'native-audio-video' ||
    s === 'seedance_native' ||
    s === 'mode_s' ||
    s === 's'
  ) {
    return AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO
  }
  if (s === AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC || s === 'dialogue' || s === 'lipsync' || s === 'mode_b' || s === 'b') {
    return AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC
  }
  return AUDIO_VISUAL_MODES.NARRATION_BEATCUT
}

export const STYLE_ANCHORS = Object.freeze({
  donghua_3d: {
    id: 'donghua_3d',
    label: '国漫 3D 玄幻仙侠电影质感',
    positiveTokens:
      'Chinese 3D donghua CGI cinema look, refined skin subsurface scattering, volumetric cinematic rim lighting, silky fabric physics, 8k film grain',
    negativeTokens: 'flat 2d sticker, distorted fingers, extra limbs, watermark, text overlay, plastic mannequin face, overexposed light orbs',
    colorPalette: 'obsidian blue, warm champagne gold, jade cyan',
  },
  xianxia_cinema: {
    id: 'xianxia_cinema',
    label: '仙侠古风电影（三生三世第一世）',
    positiveTokens:
      'epic xianxia cinema live-action aesthetics, flowing silk hanfu, misty bamboo courtyard, golden hour backlit petals, anamorphic lens flare',
    negativeTokens: 'modern clothing, neon plastic, blurry face, watermark, subtitles, deformed hands',
    colorPalette: 'jade mist, warm gold, ivory silk',
  },
  republic_film: {
    id: 'republic_film',
    label: '民国胶片电影（三生三世第二世）',
    positiveTokens:
      '1930s Shanghai vintage 35mm cinema film, rain-slicked cobblestone street, tailored wool coat and silk qipao, warm tungsten streetlamp glow',
    negativeTokens: 'modern cars, LED billboard, oversaturated cartoon, watermark, deformed fingers',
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
  urban_noir_cinema: {
    id: 'urban_noir_cinema',
    label: '现代都市悬疑冷暖电影质感',
    positiveTokens:
      'modern neo-noir urban cinema photography, 35mm anamorphic film grain, rain-streaked glass reflections, teal-and-amber dramatic Rembrandt lighting, crisp tailored fashion textures',
    negativeTokens: 'cartoon anime, cheap flat lighting, plastic skin, watermark, text overlay, deformed fingers',
    colorPalette: 'midnight slate teal, warm amber tungsten, obsidian charcoal',
  },
  cel_anime: {
    id: 'cel_anime',
    label: '精品赛璐璐动态漫剧',
    positiveTokens:
      'high-budget theatrical cel-shaded anime keyframe, crisp lineart, dramatic rim highlight, expressive gradient eyes, clean layered background painting',
    negativeTokens: '3d uncanny render, muddy lines, watermark, text bubble, overexposed bokeh orbs',
    colorPalette: 'cobalt sky, coral sunset, clean cream',
  },
})

/** 支持多模态 / 首尾帧 / V2V / 原生音画同出能力的云端视频引擎能力矩阵 */
export const VIDEO_ENGINE_CAPABILITIES = Object.freeze({
  seedance: { maxSec: 15, firstLastFrame: true, v2vRefVideo: true, nativeAudio: true },
  kling: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true, nativeAudio: true },
  runway: { maxSec: 10, firstLastFrame: true, v2vRefVideo: true, nativeAudio: false },
  vidu: { maxSec: 8, firstLastFrame: true, v2vRefVideo: false, nativeAudio: false },
  veo: { maxSec: 8, firstLastFrame: true, v2vRefVideo: false, nativeAudio: true },
  hailuo: { maxSec: 6, firstLastFrame: true, v2vRefVideo: false, nativeAudio: false },
  sora: { maxSec: 15, firstLastFrame: false, v2vRefVideo: false, nativeAudio: true },
  grok_video: { maxSec: 6, firstLastFrame: false, v2vRefVideo: false, nativeAudio: false },
  custom_http: { maxSec: 15, firstLastFrame: true, v2vRefVideo: true, nativeAudio: true },
})

const STEP_ALIASES = Object.freeze({
  '0a': 'step0a_script_writing',
  step0a: 'step0a_script_writing',
  step0a_script_writing: 'step0a_script_writing',
  write_script: 'step0a_script_writing',
  script_writing: 'step0a_script_writing',
  writing: 'step0a_script_writing',

  '0b': 'step0b_script_polish',
  step0b: 'step0b_script_polish',
  step0b_script_polish: 'step0b_script_polish',
  polish_script: 'step0b_script_polish',
  script_polish: 'step0b_script_polish',
  polish: 'step0b_script_polish',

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
  step0a_script_writing: {
    role: '首席爆款短剧总编剧 & 自媒体完播率导演',
    mission:
      '将用户的一句话灵感或简单需求，按电影级剧作工业框架完整创作成包含“前 3 秒三重黄金留人钩子 + 三幕四转折情绪波浪 + 可拍摄精确时间轴分场剧本（含双通道微表情与声音设计）+ 结尾强留存/二刷/评论互动钩子”的高完成度原创剧本 JSON。',
  },
  step0b_script_polish: {
    role: '顶级爆款短剧主编审 & 电影剧本医生 (Script Doctor)',
    mission:
      '对已有初稿、用户粗稿或拆书改写稿执行六维外科手术级诊断与重写打磨（前3秒钩子升级、去AI味与Show Don\'t Tell精炼、节拍去水与曲线校准、视听可拍性与物理逻辑改造、结尾钩子强化、合规排雷与量化 Diff 复核），支持多轮循环打磨直至综合得分 ≥ 90/100 分。',
  },
  step1_script: {
    role: '首席电影与短剧编剧导演',
    mission:
      '依据五道前置立项锁、赛道专属规范与自媒体首尾双钩子铁律，将原始故事/问卷/已润色定稿拆解为高视觉可执行性、情绪曲线波浪分明且可直接驱动后续全管线的分幕剧本 JSON。',
  },
  step2_music: {
    role: '影视主题曲制作人、声音设计师与节奏总监',
    mission:
      '贯彻“音乐与声景先行”工业管线：确立原创音乐 Brief 与版权边界、设计环境氛围层与关键接触音效切点、谱写贴合剧情与钩子爆点的段落歌词，并输出严格零重叠零断档的 `beatSegments` 节拍合同。',
  },
  step3_assets: {
    role: '影视首席美术统筹与全域角色资产架构师',
    mission:
      '通读全剧本零遗漏提取 L1/L2/L3 角色(@CHR)、空间场景(@SCN)、核心道具(@PRP)与音色(@AUD)统一台账，构建跨时期共享 `identityGroupId` 身份 DNA、五维防撞色体系、完整穿搭秩序与正反面材质拓扑。',
  },
  step4_asset_prompts: {
    role: '首席影视概念美术指导（定妆锁图 ① 负责人）',
    mission:
      '为每项视觉资产编写 6 格结构化三视图/多角度高精定妆出图提示词（中英双语），严格锁死全局画风、光学焦段柔光、微距材质工艺、五官保真与 AI/生物歧义防雷词，产出可直接交付客户/导演拍板的定妆锁图指令。',
  },
  step5_staging_storyboard: {
    role: '电影分镜导演与摄影指导 (DP)',
    mission:
      '先立 180° 空间站位蓝图 (Staging) 与信息型道具可见性三角防穿帮，再按“中文 4 字/秒 + 并发动作计 0”精准合算单镜时长，将所有分镜严丝合缝对齐音乐节拍、打斗物理因果链与首尾黄金钩子并挂齐 @资产编码。',
  },
  step6_keyframe_prompts: {
    role: '电影分镜概念画师（关键帧九宫格锁图 ② 负责人）',
    mission:
      '严格继承已锁定资产主图、本场 Staging 站位与相邻镜色温连贯性，为每条分镜输出具备前中后三层景深、精准焦段光比与强制 @资产锚点的首帧（及必要转场尾帧）高精静态构图提示词，把 80% 返工截停在低成本生图阶段。',
  },
  step7_motion_prompts: {
    role: 'AI 图生视频 (I2V / 首尾帧 / V2V) 动态导演',
    mission:
      '基于已锁定高清首帧图编写纯净视觉条件动态提示词：彻底禁止堆砌长篇静态外貌防漂移，极尽精细刻画双通道微表情演变、躯体与打斗冲击物理动力学、单一精准摄影机运镜轨迹、粒子衣袂惯性、声画节拍与多视频引擎专项语法适配。',
  },
  step8_assembly_notes: {
    role: '电影后期剪辑指导、混音母带师与制片成本官',
    mission:
      '汇总全片分镜、音乐节拍踩点、J/L-Cut 声画错位策略、原生静音母带、自媒体安全区字幕节奏与单单成本核算，输出可直接驱动时间轴合成与高完播交付的工业级编排指导 JSON。',
  },
})

/** 构造标准 Step 0 五道前置立项与画风锁对象（100% 向下兼容旧字段，升级 V2.0 与 4 大主赛道） */
export function buildProjectLock(input = {}) {
  const preset = Object.values(STORY_PRESETS).includes(input.preset) ? input.preset : STORY_PRESETS.WEDDING_FILM
  const targetVideoEngine = VIDEO_ENGINE_CAPABILITIES[input.targetVideoEngine] ? input.targetVideoEngine : 'seedance'
  const engineCap = VIDEO_ENGINE_CAPABILITIES[targetVideoEngine]
  const defaultAnchorId =
    preset === STORY_PRESETS.COMIC_DRAMA
      ? 'donghua_3d'
      : preset === STORY_PRESETS.MUSIC_MV
        ? 'cel_anime'
        : preset === STORY_PRESETS.URBAN_SUSPENSE
          ? 'urban_noir_cinema'
          : 'xianxia_cinema'
  const anchorBase = STYLE_ANCHORS[input.styleAnchorId] || STYLE_ANCHORS[defaultAnchorId] || STYLE_ANCHORS.xianxia_cinema
  const rawStorySource = String(
    input.storySource ||
      (preset === STORY_PRESETS.WEDDING_FILM
        ? 'couple_questionnaire'
        : preset === STORY_PRESETS.MUSIC_MV
          ? 'lyrics_theme'
          : preset === STORY_PRESETS.URBAN_SUSPENSE
            ? 'original_idea'
            : 'novel_adapt'),
  )
  const inferredAdaptMode =
    input.adaptMode || (rawStorySource === 'narration_script' ? COMIC_ADAPT_MODES.NARRATION_PROMO : COMIC_ADAPT_MODES.MODERATE)

  const audioVisualMode = normalizeAudioVisualMode(input.audioVisualMode)
  const isNativeAv = audioVisualMode === AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO
  const voiceEngine = String(input.voiceEngine || 'indextts25').trim() || 'indextts25'
  const rawBeatCut = input.beatCutPacing && typeof input.beatCutPacing === 'object' ? input.beatCutPacing : {}
  const beatCutMinSec = Math.max(1.0, Math.min(3.0, Number(rawBeatCut.minShotSec || 1.5)))
  const beatCutMaxSec = Math.max(beatCutMinSec + 0.5, Math.min(engineCap.maxSec, Number(rawBeatCut.maxShotSec || 3.5)))
  const defaultSingleShotMax = isNativeAv ? engineCap.maxSec : 5

  return {
    version: '2.0',
    preset,
    adaptMode: normalizeComicAdaptMode(inferredAdaptMode),
    storySource: rawStorySource,
    targetVideoEngine,
    audioVisualMode,
    voiceEngine,
    beatCutPacing: {
      enabled: rawBeatCut.enabled !== undefined ? Boolean(rawBeatCut.enabled) : !isNativeAv,
      minShotSec: Number(beatCutMinSec.toFixed(2)),
      maxShotSec: Number(beatCutMaxSec.toFixed(2)),
    },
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
    singleShotMaxSec: Math.min(engineCap.maxSec, Math.max(3, Number(input.singleShotMaxSec || defaultSingleShotMax))),
  }
}

function buildProjectLockContextBlock(lock) {
  const modeDesc =
    lock.audioVisualMode === AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO
      ? '模式 S（推荐）：Seedance 2.0 / 可灵 2.6 原生音画同出 + BGM 智能闪避混音（跳过 TTS/MuseTalk）'
      : lock.audioVisualMode === AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC
        ? '模式 B（实验性）：多角色对白 + 本机 MuseTalk 口型（注意动态长镜头易机械动嘴，强对白大片优先切换音画同出）'
        : '模式 A：高燃旁白解说（纯净单一中文音色 + 闭口零张嘴 + 强拍快切）'
  return [
    '## 【当前工程五道立项与画风锁（实时注入 · 全片不可违背）】',
    `- 指令体系版本：\`${PROMPT_SYSTEM_VERSION}\`（V2.0.0 极尽详尽工业级洁净室体系）`,
    `- 制片赛道 (\`preset\`)：\`${lock.preset}\`${lock.preset === STORY_PRESETS.COMIC_DRAMA ? ` · 漫剧改编档位 (\`adaptMode\`)：\`${lock.adaptMode}\`` : ''}`,
    `- 故事来源 (\`storySource\`)：\`${lock.storySource}\``,
    `- 声画模式 (\`audioVisualMode\`)：\`${lock.audioVisualMode}\`（${modeDesc}） · 主配音引擎 (\`voiceEngine\`)：\`${lock.voiceEngine}\``,
    `- 强拍快切窗口 (\`beatCutPacing\`)：${lock.beatCutPacing?.enabled !== false ? `开启（${lock.beatCutPacing?.minShotSec || 1.5}s–${lock.beatCutPacing?.maxShotSec || 3.5}s 快速切片）` : '标准叙事节奏'}`,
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
  if (stepKey === 'step0a_script_writing') {
    blocks.push(buildScriptWritingMasterRules(lock))
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(buildSeedanceMultiShot15sGuideBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
    blocks.push(buildComplianceAndAntiAiBlock())
  } else if (stepKey === 'step0b_script_polish') {
    blocks.push(buildScriptPolishMasterRules(lock))
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
    blocks.push(buildComplianceAndAntiAiBlock())
  } else if (stepKey === 'step1_script') {
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(buildSeedanceMultiShot15sGuideBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
    blocks.push(buildComplianceAndAntiAiBlock())
  } else if (stepKey === 'step2_music') {
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(
      [
        '## 一、音乐先行、声景分层与时间轴对齐通用工业原则',
        '1. **音乐是剪辑骨架，不是事后贴片**：先定情绪弧线、BPM、配器与精准段落时间点，再让全片分镜严丝合缝踩点推进。',
        '2. **三层声景设计**：在 `soundscapeLayers` 明确「环境氛围底声 + 关键物理接触音效 Foley + BGM 强弱拍/骤停留白点」，前 3 秒必须有听觉抓耳锚点。',
        '3. **`beatSegments` 零误差连续分区**：必须从 `0` 秒起严丝合缝覆盖至 `durationSec`，零重叠、零空洞断档；每段 `energy`（0.0~1.0）直接决定 Step 5 分镜切镜密度与运镜力度。',
        '4. **100% 原创版权边界**：严禁克隆受版权保护歌手原声或抄袭商用旋律，全部用客观音乐声学特征描述。',
      ].join('\n'),
    )
  } else if (stepKey === 'step3_assets') {
    blocks.push(buildAssetVisualDistinctionBlock())
    blocks.push(buildVoiceCastingAndDualModeRulesBlock(lock))
    blocks.push(buildComplianceAndAntiAiBlock())
  } else if (stepKey === 'step4_asset_prompts') {
    blocks.push(buildAssetVisualDistinctionBlock())
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildStructuredPromptSlotBlock())
  } else if (stepKey === 'step5_staging_storyboard') {
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildStaging180RuleBlock())
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
    blocks.push(buildVoiceCastingAndDualModeRulesBlock(lock))
    blocks.push(buildSeedanceMultiShot15sGuideBlock())
    blocks.push(buildCombatAndDynamicsBlock())
  } else if (stepKey === 'step6_keyframe_prompts') {
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildStaging180RuleBlock())
    blocks.push(buildStructuredPromptSlotBlock())
  } else if (stepKey === 'step7_motion_prompts') {
    blocks.push(buildCinematographyLexiconBlock())
    blocks.push(buildVisualPhysicsLogicBlock())
    blocks.push(buildCombatAndDynamicsBlock())
    blocks.push(buildVoiceCastingAndDualModeRulesBlock(lock))
    blocks.push(buildSeedanceMultiShot15sGuideBlock())
    blocks.push(buildI2vMotionRedlineBlock(lock.targetVideoEngine))
    blocks.push(buildConcurrentDurationFormulaBlock(lock.singleShotMaxSec))
  } else if (stepKey === 'step8_assembly_notes') {
    blocks.push(buildSelfMediaHookRulesBlock())
    blocks.push(buildVoiceCastingAndDualModeRulesBlock(lock))
    blocks.push(buildSeedanceMultiShot15sGuideBlock())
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
  if (preset === STORY_PRESETS.URBAN_SUSPENSE) {
    return buildUrbanSuspenseTrackPrompt(stepKey, lock)
  }
  return buildComicDramaTrackPrompt(stepKey, adaptMode, lock)
}

/**
 * 动态装配工业级 V2.0.0 完整系统提示词。
 * 按 4 大赛道（wedding_film / comic_drama / urban_suspense / music_mv）+ 漫剧 3 档改编模式
 * + 五道立项锁 + 模型优先级路由指南 + 通用影视工业与钩子法则 + 当步 JSON Schema & 自查表 + 自定义覆盖，实时装配输出。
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
    throw new Error(`未知导演步骤 step: ${step}（支持 ${STEP_KEYS.join(', ')} 或 0a/0b/1..8）`)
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
    `# 【禾杨视频工坊 · 工业级导演指令 V2.0.0】${schema.title}`,
    `你是**${roleInfo.role}**。你的核心职责：${roleInfo.mission}`,
    buildModelPriorityGuideBlock(),
    buildProjectLockContextBlock(lock),
    buildTrackRulesForStep(stepKey, lock.preset, effectiveAdaptMode, lock),
    buildCommonRulesForStep(stepKey, lock),
    formatStepSchemaPromptBlock(stepKey),
  ]

  const baseOfficialPrompt =
    OFFICIAL_V2_TEMPLATES?.steps?.[stepKey]?.systemPrompt || OFFICIAL_V1_TEMPLATES?.steps?.[stepKey]?.systemPrompt || ''
  const extraNote =
    typeof stepOverride === 'string'
      ? stepOverride
      : stepOverride?.appendPrompt ||
        (stepOverride?.systemPrompt && stepOverride.systemPrompt !== baseOfficialPrompt ? stepOverride.systemPrompt : '')
  if (String(extraNote || '').trim()) {
    sections.push(`## 【主理人热加载自定义追加指令】\n${String(extraNote).trim()}`)
  }

  return sections.filter(Boolean).join('\n\n')
}

function buildStepTemplateObject(key, lock) {
  const schema = STEP_SCHEMAS[key]
  const roleInfo = STEP_ROLE_HEADERS[key]
  return Object.freeze({
    id: key,
    code: schema.code,
    category: schema.category,
    stepNumber: schema.stepNumber,
    title: schema.title,
    outputKind: schema.outputKind,
    requiredFields: schema.requiredFields,
    systemPrompt: [
      `# 【禾杨视频工坊 · 工业级导演指令 V2.0.0】${schema.title}`,
      `你是**${roleInfo.role}**。你的核心职责：${roleInfo.mission}`,
      buildModelPriorityGuideBlock(),
      buildProjectLockContextBlock(lock),
      buildTrackRulesForStep(key, lock.preset, lock.adaptMode, lock),
      buildCommonRulesForStep(key, lock),
      formatStepSchemaPromptBlock(key),
    ]
      .filter(Boolean)
      .join('\n\n'),
  })
}

/**
 * 官方 V2.0.0 100% 洁净室原创 10 步完整工业指令模板对象（含 AI 写剧本 0A + 剧本润色 0B + Step 1~8）。
 */
function buildOfficialV2Templates() {
  const steps = {}
  const defaultLock = buildProjectLock({ preset: STORY_PRESETS.WEDDING_FILM })
  for (const key of STEP_KEYS) {
    steps[key] = buildStepTemplateObject(key, defaultLock)
  }
  return Object.freeze({
    version: PROMPT_SYSTEM_VERSION,
    modelPriorityGuide: MODEL_PRIORITY_GUIDE,
    presets: STORY_PRESETS,
    comicAdaptModes: COMIC_ADAPT_MODES,
    steps: Object.freeze(steps),
  })
}

export const OFFICIAL_V2_TEMPLATES = buildOfficialV2Templates()

/**
 * 向下兼容导出 `OFFICIAL_V1_TEMPLATES`（保留原 8 步键结构 `step1_script`~`step8_assembly_notes`，
 * 同时每步均享受 V2.0.0 极尽详尽工业级提示词深度升级，保证老代码与老单测 100% 零破坏！）。
 */
export const OFFICIAL_V1_TEMPLATES = Object.freeze({
  version: PROMPT_SYSTEM_VERSION,
  modelPriorityGuide: MODEL_PRIORITY_GUIDE,
  presets: STORY_PRESETS,
  comicAdaptModes: COMIC_ADAPT_MODES,
  steps: Object.freeze(
    Object.fromEntries(CORE_PIPELINE_STEP_KEYS.map((key) => [key, OFFICIAL_V2_TEMPLATES.steps[key]])),
  ),
})

/** 列出 V2.0.0 全部 4 大赛道、漫剧 3 档模式、全 10 步目录、模型优先级路由指南与字符厚度统计 */
export function listDirectorPromptCatalog() {
  const tracks = [
    {
      preset: STORY_PRESETS.WEDDING_FILM,
      label: 'AI 婚礼微电影（三生三世锚点 · 三阶段客户确认锁）',
      eras: WEDDING_THREE_ERAS,
    },
    {
      preset: STORY_PRESETS.COMIC_DRAMA,
      label: '3D 玄幻仙侠 / 推文漫剧（3 档完整导演模式）',
      adaptModes: Object.values(COMIC_ADAPT_MODE_META),
    },
    {
      preset: STORY_PRESETS.URBAN_SUSPENSE,
      label: '现代悬疑都市爽剧（冷暖电影张力 · 智斗反转 · 信息可见性三角）',
      subgenres: URBAN_SUSPENSE_SUBGENRES,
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
    const urbanLen = getDirectorSystemPrompt({ step: key, preset: STORY_PRESETS.URBAN_SUSPENSE }).length
    const mvLen = getDirectorSystemPrompt({ step: key, preset: STORY_PRESETS.MUSIC_MV }).length
    return {
      id: key,
      code: sc.code,
      category: sc.category,
      stepNumber: sc.stepNumber,
      title: sc.title,
      outputKind: sc.outputKind,
      requiredFields: sc.requiredFields,
      checklistCount: (sc.selfCheckChecklist || []).length,
      promptChars: {
        wedding_film: weddingLen,
        comic_drama_narration_promo: comicNarrationLen,
        urban_suspense: urbanLen,
        music_mv: mvLen,
      },
    }
  })

  return {
    version: PROMPT_SYSTEM_VERSION,
    modelPriorityGuide: MODEL_PRIORITY_GUIDE,
    tracks,
    scriptCraftGenres: SCRIPT_CRAFT_GENRES,
    targetPlatforms: TARGET_PLATFORMS,
    comicAdaptModes: Object.values(COMIC_ADAPT_MODE_META),
    audioVisualModes: Object.values(AUDIO_VISUAL_MODE_META),
    styleAnchors: Object.values(STYLE_ANCHORS).map((a) => ({ id: a.id, label: a.label, colorPalette: a.colorPalette })),
    videoEngines: Object.entries(VIDEO_ENGINE_CAPABILITIES).map(([id, cap]) => ({
      id,
      ...cap,
      label: VIDEO_ENGINE_PROMPT_PROFILES[id]?.name || id,
    })),
    steps,
  }
}

const PREFLIGHT_STATIC_APPEARANCE_RE =
  /(?:\d{2}岁|鹅蛋脸|瓜子脸|大眼睛|黑发如瀑|身穿.{0,12}(?:汉服|长袍|旗袍|礼服|婚纱|风衣)|头戴.{0,8}(?:玉冠|发冠|步摇|头纱))/g

/**
 * 稿件级 V2.0.0 9 项本地机检门禁（在发起任何收费云端生视频请求前强制执行，零费用拦截 85%+ 返工！）：
 *   1. QC_MISSING_ASSET_REF / QC_UNKNOWN_ASSET_REF（漏挂 @资产 或引用未建档资产）
 *   2. QC_DURATION_EXCEEDS_ENGINE（单镜时长超引擎硬上限）
 *   3. QC_MISSING_CAMERA_MOTION（缺少明确专业运镜指令）
 *   4. QC_LOCK_BYPASSED（三阶段客户确认锁 ①/② 严禁越过）
 *   5. QC_UNSUPPORTED_V2V_ENGINE（引擎不支持参考视频 V2V 硬拦截）
 *   6. QC_PAID_FALLBACK_BLOCKED（防静默扣费硬熔断）
 *   7. QC_I2V_STATIC_APPEARANCE_BLOAT（V2 新增：拦截动态词违规堆砌静态外貌防脸崩）
 *   8. QC_STAGING_AXIS_VIOLATION（V2 新增：拦截同场景相邻镜头 >= 180° 越轴跳变）
 *   9. QC_WEAK_HOOK_WARNING（V2 新增：提示核查开头 3 秒与结尾钩子，仅作 warning 不误杀旧流程）
 */
export function runScriptPreflightQc({
  projectLock,
  shots = [],
  knownAssetCodes = [],
  locksConfirmed = { assetLookLocked: false, keyframeLocked: false },
  allowPaidFallback = false,
  magpieAvailable = true,
  scriptPlan = null,
  voiceCasting = null,
  enforceVoiceQc = false,
} = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(projectLock)
  const engineCap = VIDEO_ENGINE_CAPABILITIES[lock.targetVideoEngine] || VIDEO_ENGINE_CAPABILITIES.seedance
  const knownSet = new Set((knownAssetCodes || []).map((c) => String(c).toUpperCase()))

  const hasExplicitVoiceCasting = Array.isArray(voiceCasting) && voiceCasting.length > 0
  const isNativeAudioVideo = lock.audioVisualMode === AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO
  const isDialogueLipsync = lock.audioVisualMode === AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC
  const anyShotHasVoiceMeta = (shots || []).some(
    (s) => s?.lipSyncMode === 'musetalk_lipsync' || s?.requiresLipsync === true,
  )
  // Native audio-video mode (Seedance 2.0 / Kling 2.6 Audio / Veo 3 / Sora 2) skips external TTS & MuseTalk!
  const voiceQcActive = !isNativeAudioVideo && Boolean(enforceVoiceQc || hasExplicitVoiceCasting || isDialogueLipsync || anyShotHasVoiceMeta)

  if (isNativeAudioVideo && !engineCap.nativeAudio) {
    warnings.push({
      code: 'QC_NATIVE_AUDIO_ENGINE_WARNING',
      message: `当前为音画同出模式 (native_audio_video)，但目标视频引擎「${lock.targetVideoEngine}」不原生支持音画同出，建议切换 Seedance 2.0/2.5、可灵 2.6 Audio、Veo 3 或 Sora 2`,
    })
  }
  if (isDialogueLipsync) {
    warnings.push({
      code: 'QC_LIPSYNC_ADVISORY',
      message: AUDIO_VISUAL_MODE_META[AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC].advisoryWarning,
    })
  }

  const castingByCode = new Map()
  const castingByRole = new Map()
  for (const vc of Array.isArray(voiceCasting) ? voiceCasting : []) {
    if (!vc || typeof vc !== 'object') continue
    const code = String(vc.code || vc.speakerAssetRef || '').trim().toUpperCase()
    const locked = Boolean(String(vc.voiceRefAudio || '').trim() || String(vc.voiceId || '').trim())
    const entry = { ...vc, code, locked }
    if (code) castingByCode.set(code, entry)
    const role = String(vc.speakerRole || '').trim().toLowerCase()
    if (role) castingByRole.set(role, entry)
  }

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

  // 规则 9（预警）：首尾钩子完整度提示
  if (scriptPlan && typeof scriptPlan === 'object') {
    if (!scriptPlan.openingHook && !String(scriptPlan.logline || '').trim()) {
      warnings.push({
        code: 'QC_MISSING_OPENING_HOOK',
        message: '剧本尚未显式配置前 3 秒黄金留人钩子 (openingHook)，建议先用 Step 0B 剧本润色强化开头',
      })
    }
    if (!scriptPlan.endingHook) {
      warnings.push({
        code: 'QC_MISSING_ENDING_HOOK',
        message: '剧本尚未显式配置结尾留存/追更钩子 (endingHook)，建议补充悬念断层或互动提问锚点',
      })
    }
  }

  const prevAxisByScene = new Map()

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

    // 规则 7（V2 新增）：动态词违规堆砌静态外貌
    const motionText = String(sh.motionPrompt || '').trim()
    if (motionText) {
      const staticHits = motionText.match(PREFLIGHT_STATIC_APPEARANCE_RE) || []
      if (staticHits.length >= 3) {
        errors.push({
          code: 'QC_I2V_STATIC_APPEARANCE_BLOAT',
          shotId: sid,
          message: `镜头 ${sid} 的动态提示词违规堆砌 ${staticHits.length} 处静态外貌描写（${staticHits.slice(0, 3).join('、')}），易诱发 I2V 换脸漂移`,
        })
      }
    }

    // 规则 8（V2 新增）：同场相邻镜头 180° 越轴检测
    const sceneKey = String(sh.sceneId || '').trim()
    if (sceneKey && Number.isFinite(Number(sh.cameraAxisDeg))) {
      const axis = Number(sh.cameraAxisDeg)
      if (prevAxisByScene.has(sceneKey)) {
        const prev = prevAxisByScene.get(sceneKey)
        const diff = Math.abs((((axis - prev) % 360) + 540) % 360 - 180)
        if (diff >= 180) {
          errors.push({
            code: 'QC_STAGING_AXIS_VIOLATION',
            shotId: sid,
            message: `镜头 ${sid}（场景 ${sceneKey}）摄影轴线偏移 ${diff}° 越过 180° 轴线，存在人物左右跳轴穿帮`,
          })
        }
      }
      prevAxisByScene.set(sceneKey, axis)
    }

    // 规则 10（V2.1 新增）：QC_VOICE_CASTING_UNBOUND（缺失角色/旁白声纹锁定拦截）
    if (voiceQcActive) {
      const spokenLine = String(sh.dialogue || sh.narration || '').trim()
      const speakerRef = String(sh.speakerAssetRef || '').trim().toUpperCase()
      const wantVoice = Boolean(spokenLine || speakerRef)
      if (wantVoice) {
        const expectedCode = speakerRef || (isDialogueLipsync ? '' : '@AUD_NARRATOR')
        const matchedCast =
          (expectedCode && castingByCode.get(expectedCode)) ||
          (sh.speakerRole && castingByRole.get(String(sh.speakerRole).toLowerCase())) ||
          (!isDialogueLipsync && castingByRole.get('narrator')) ||
          null
        if (!matchedCast || !matchedCast.locked) {
          errors.push({
            code: 'QC_VOICE_CASTING_UNBOUND',
            shotId: sid,
            message: `镜头 ${sid} 包含台词/旁白${expectedCode ? ` (${expectedCode})` : ''}，但声纹锁定合同 (voiceCasting) 中未绑定唯一 voiceRefAudio / voiceId，已拦截以防串音`,
          })
        }
      }

      // 规则 11（V2.1 新增）：QC_LIPSYNC_FACE_CHECK（模式 B 开口对白镜必须为近景/特写正脸或半侧脸）
      const needsLipsync =
        (isDialogueLipsync && Boolean(spokenLine) && sh.lipSyncMode !== 'closed_mouth_narration' && sh.lipSyncMode !== 'off') ||
        sh.lipSyncMode === 'musetalk_lipsync' ||
        sh.requiresLipsync === true
      if (needsLipsync) {
        const scale = String(sh.shotScale || '').trim().toUpperCase()
        const faceFraming = String(sh.faceFraming || '').trim().toLowerCase()
        const compText = `${sh.composition || ''} ${sh.actionSummary || ''} ${sh.cameraMotion || ''}`
        const isForbiddenScale = ['ELS', 'LS', 'FS', 'MLS', 'INSERT'].includes(scale)
        const isForbiddenVisual = /(?:大远景|远景|全景|航拍|背影|背面|后脑勺|剪影|遮脸|面纱遮面|纯空镜|道具特写)/.test(compText)
        const isAllowedScale = ['MCU', 'CU', 'ECU', 'MS'].includes(scale)
        const isAllowedFace = ['front', 'frontal', 'front_mcu', 'front_cu', 'three_quarter', 'three_quarter_cu', 'half_profile'].includes(faceFraming) ||
          /(?:正脸|正面|半侧脸|近景|中近景|特写|眉眼|四目相对|微笑)/.test(compText)
        if (isForbiddenScale || isForbiddenVisual || (!isAllowedScale && !isAllowedFace)) {
          errors.push({
            code: 'QC_LIPSYNC_FACE_CHECK',
            shotId: sid,
            message: `镜头 ${sid} 处于模式 B（MuseTalk 口型同步），但景别/构图 (${scale || '未标注'} / ${faceFraming || compText.slice(0, 24)}) 非近景/特写正脸或半侧脸，易导致口型检测失败或畸变`,
          })
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    status: errors.length > 0 ? 'fail' : warnings.length > 0 ? 'pass_with_warnings' : 'pass',
    checkedRuleCount: voiceQcActive ? 11 : 9,
    totalRuleCount: 11,
    voiceQcActive,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  }
}

/** 导出/导入本地自定义模板 JSON（允许主理人无代码微调任何步骤提示词，支持全 10 步与 4 赛道展开导出） */
export function exportTemplatesJson(customOverrides = null, { preset = '', adaptMode = '', projectLock = null } = {}) {
  const assembledSteps = {}
  for (const key of STEP_KEYS) {
    const baseStep = OFFICIAL_V2_TEMPLATES.steps[key]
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
    version: customOverrides?.version || OFFICIAL_V2_TEMPLATES.version,
    modelPriorityGuide: MODEL_PRIORITY_GUIDE,
    preset: preset || projectLock?.preset || STORY_PRESETS.WEDDING_FILM,
    adaptMode: normalizeComicAdaptMode(adaptMode || projectLock?.adaptMode || COMIC_ADAPT_MODES.MODERATE),
    steps: assembledSteps,
  }
  return JSON.stringify(merged, null, 2)
}

export function loadTemplatesFromFile(filePath) {
  if (!filePath || !existsSync(filePath)) return OFFICIAL_V2_TEMPLATES
  const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
  const mergedSteps = {}
  for (const key of STEP_KEYS) {
    mergedSteps[key] = {
      ...OFFICIAL_V2_TEMPLATES.steps[key],
      ...(parsed.steps?.[key] || {}),
    }
  }
  return {
    version: parsed.version || OFFICIAL_V2_TEMPLATES.version,
    modelPriorityGuide: MODEL_PRIORITY_GUIDE,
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
  ALL_STEP_KEYS,
  buildAssetVisualDistinctionBlock,
  buildCinematographyLexiconBlock,
  buildCombatAndDynamicsBlock,
  buildComicDramaTrackPrompt,
  buildComplianceAndAntiAiBlock,
  buildConcurrentDurationFormulaBlock,
  buildI2vMotionRedlineBlock,
  buildModelPriorityGuideBlock,
  buildMusicMvTrackPrompt,
  buildScriptPolishMasterRules,
  buildScriptWritingMasterRules,
  buildSeedanceMultiShot15sGuideBlock,
  buildSelfMediaHookRulesBlock,
  buildStaging180RuleBlock,
  buildStructuredPromptSlotBlock,
  buildUrbanSuspenseTrackPrompt,
  buildVisualPhysicsLogicBlock,
  buildWeddingTrackPrompt,
  CAMERA_MOTION_LEXICON,
  COMIC_ADAPT_MODE_META,
  COMIC_ADAPT_MODES,
  CORE_PIPELINE_STEP_KEYS,
  formatStepSchemaPromptBlock,
  LENS_FOCAL_LEXICON,
  LIGHTING_RATIO_LEXICON,
  MODEL_PRIORITY_GUIDE,
  MV_CREATION_METHODS,
  MV_SECTION_TAGS,
  normalizeComicAdaptMode,
  SCRIPT_CRAFT_GENRES,
  SCRIPT_CRAFT_STEP_KEYS,
  SHOT_SCALE_LEXICON,
  STEP_KEYS,
  STEP_SCHEMAS,
  TARGET_PLATFORMS,
  URBAN_SUSPENSE_SUBGENRES,
  VIDEO_ENGINE_PROMPT_PROFILES,
  WEDDING_THREE_ERAS,
}
