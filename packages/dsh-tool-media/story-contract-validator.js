/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 逐步骤输出合同校验器 + 自动返修闭环】
 * (packages/dsh-tool-media/story-contract-validator.js)
 *
 * 核心能力：
 *   1. `validateStepOutput(step, data, context)`：为 Step 1 ~ Step 8 执行独立结构与业务规则合同校验：
 *      - JSON 顶层形态、必填字段与值域校验；
 *      - Step 1 剧本情绪曲线、场景气象光影、推文三轨防复读与非台词禁代词校验；
 *      - Step 2 `music_timing` 节拍段落连续性（起于 0、零重叠、零空洞断档、末段对齐总时长）与 MV 版权边界校验；
 *      - Step 3 资产命名规范（@CHR/@SCN/@PRP/@AUD）、去重与跨时期 `identityGroupId` 一致性校验；
 *      - Step 4 定妆提示词覆盖率与结构完整性校验；
 *      - Step 5 Staging 180° 轴线防穿帮 + 并发动作时长合算复核 + 单镜时长硬上限 + 节拍段落对齐校验；
 *      - Step 6 首尾帧提示词覆盖率与 `needEndFrame` 尾帧必填校验；
 *      - Step 7 I2V 动态词禁写长篇静态外貌检测 + 既有 6 项稿件级本地机检联动；
 *      - Step 8 成片时间轴编排与音频政策结构校验。
 *   2. `runLlmWithContractRepair(...)`：模型输出违约时，自动将精准错误码、路径与修复指令发回模型返修
 *      （最多 `maxRepairs` 轮，默认 2），彻底合格才放行；超限仍不合格则抛 `StepContractValidationError`，绝不放行脏数据！
 */
import {
  buildProjectLock,
  COMIC_ADAPT_MODES,
  normalizeComicAdaptMode,
  normalizeStepKey,
  runScriptPreflightQc,
  STEP_SCHEMAS,
  STORY_PRESETS,
} from './story-prompt-templates.js'

const VALID_ASSET_KINDS = new Set(['CHR', 'SCN', 'PRP', 'AUD'])
const VALID_STAGING_POS = new Set(['left', 'center', 'right'])
const VAGUE_CAMERA_RE = /^(?:动一下|随便动|正常拍|镜头动|晃动|无|none|n\/a|-)$/i
const AMBIGUOUS_PRONOUN_RE = /(?:^|[，。；：、\s（(])(?:他|她|它|他们|她们|我|这人|那人|那个男人|那个女人)(?=[，。；：、\s）)在向对从把被将轻缓突微站走看说笑哭抬低转伸递握拔])/

// I2V 静态外貌堆砌特征词群（用于拦截把首帧已有外貌长篇重复写入 Step 7 动态词）
const I2V_STATIC_APPEARANCE_PATTERNS = [
  /(?:\d{2}岁|二十多岁|年轻英俊|容貌清丽|瓜子脸|鹅蛋脸|柳叶眉|丹凤眼|高挺鼻梁|薄唇|肤白如雪|皮肤白皙)/g,
  /(?:黑发如瀑|乌黑长发|黑色短发|一头长发|长发披肩|金发|银发|大眼睛|双眼皮|精致五官|立体五官)/g,
  /(?:身高\d{3}|修长身材|纤细腰肢|挺拔身姿|宽肩窄腰)/g,
  /(?:身穿|穿着|一袭|身着).{0,16}(?:汉服|襦裙|长袍|旗袍|风衣|西装|礼服|婚纱|劲装|披风|铠甲|裙摆)/g,
  /(?:头戴|佩戴|戴着).{0,12}(?:发冠|玉冠|步摇|珠钗|头纱|耳环|发簪|发髻|领结)/g,
  /(?:绣着|刺绣|金线|暗纹|丝绸面料|羊毛呢|手工蕾丝|缎面材质)/g,
]
const I2V_MOTION_ACTION_RE =
  /(?:推|拉|摇|移|跟|环绕|俯拍|仰拍|升|降|dolly|pan|tilt|track|orbit|crane|push|pull|抬|转|走|笑|望|眨眼|递|握|拔|挥|飘|落|流|闪烁|微风|呼吸|起伏|过渡|定格|衔接)/i

export class StepContractValidationError extends Error {
  constructor(message, info = {}) {
    super(message || '步骤输出合同校验失败，返修耗尽已拦截脏数据')
    this.name = 'StepContractValidationError'
    this.code = 'CONTRACT_VALIDATION_FAILED'
    this.status = 422
    this.step = String(info.step || '')
    this.repairAttempts = Number(info.repairAttempts || 0)
    this.errors = Array.isArray(info.errors) ? info.errors : []
    this.warnings = Array.isArray(info.warnings) ? info.warnings : []
    this.attemptsLog = Array.isArray(info.attemptsLog) ? info.attemptsLog : []
  }
}

function makeIssue(code, message, { path = '', fixHint = '', severity = 'error' } = {}) {
  return {
    code,
    severity,
    path,
    message,
    ...(fixHint ? { fixHint } : {}),
  }
}

function scanBalancedJson(text, openCh, closeCh) {
  const start = text.indexOf(openCh)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  let escape = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (inStr) {
      if (escape) escape = false
      else if (ch === '\\') escape = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === openCh) depth++
    else if (ch === closeCh) {
      depth--
      if (depth === 0) {
        const candidate = text.slice(start, i + 1)
        try {
          return JSON.parse(candidate)
        } catch {
          return null
        }
      }
    }
  }
  return null
}

/**
 * 健壮解析 LLM 返回的纯 JSON（兼容直接对象/数组、```json 代码块、前后夹带说明文字的对象或数组）。
 */
export function parseLlmJsonFlexible(rawInput) {
  if (rawInput !== null && typeof rawInput === 'object') {
    if ('json' in rawInput && rawInput.json !== undefined && rawInput.json !== null) return rawInput.json
    if (typeof rawInput.text === 'string' && !Array.isArray(rawInput)) {
      return parseLlmJsonFlexible(rawInput.text)
    }
    return rawInput
  }
  const text = String(rawInput || '').trim()
  if (!text) {
    throw new Error('模型返回内容为空，无法解析 JSON')
  }
  try {
    return JSON.parse(text)
  } catch {}

  const fenceMatches = [...text.matchAll(/```(?:json|JSON)?\s*([\s\S]*?)```/g)]
  for (const m of fenceMatches) {
    try {
      return JSON.parse(m[1].trim())
    } catch {}
  }

  const idxObj = text.indexOf('{')
  const idxArr = text.indexOf('[')
  const order =
    idxArr >= 0 && (idxObj < 0 || idxArr < idxObj)
      ? [
          ['[', ']'],
          ['{', '}'],
        ]
      : [
          ['{', '}'],
          ['[', ']'],
        ]
  for (const [o, c] of order) {
    const found = scanBalancedJson(text, o, c)
    if (found !== null) return found
  }

  throw new Error(`无法从模型回复中提取合法 JSON，开头片段：${text.slice(0, 160)}`)
}

/**
 * `music_timing` 节拍段落连续性与边界专项合同校验：
 *   - 至少 2 个段落；
 *   - 首段 startSec === 0；
 *   - 相邻段落严禁重叠、严禁存在时间空洞断档；
 *   - 末段 endSec 与总时长 durationSec 边界对齐；
 *   - energy 必须落入 [0, 1]。
 */
export function validateMusicTimingSegments(
  beatSegments,
  { durationSec = 0, toleranceSec = 0.05, boundaryToleranceSec = 0.5, minSegments = 2 } = {},
) {
  const errors = []
  const warnings = []

  if (!Array.isArray(beatSegments) || beatSegments.length < minSegments) {
    errors.push(
      makeIssue(
        'CONTRACT_MUSIC_TIMING_EMPTY',
        `beatSegments 必须为至少包含 ${minSegments} 个时间段的数组（当前 ${Array.isArray(beatSegments) ? beatSegments.length : 0} 段）`,
        {
          path: 'beatSegments',
          fixHint: '请提供覆盖全曲的连续 beatSegments（如 Intro/Verse/Chorus/Outro），每段含 label, startSec, endSec, energy',
        },
      ),
    )
    return { ok: false, errors, warnings }
  }

  let prevEnd = null
  for (let i = 0; i < beatSegments.length; i++) {
    const seg = beatSegments[i]
    const p = `beatSegments[${i}]`
    if (!seg || typeof seg !== 'object') {
      errors.push(makeIssue('CONTRACT_MUSIC_TIMING_INVALID_ITEM', `${p} 必须为对象`, { path: p }))
      continue
    }
    const label = String(seg.label || '').trim()
    const startSec = Number(seg.startSec)
    const endSec = Number(seg.endSec)
    const energy = seg.energy !== undefined ? Number(seg.energy) : 0.6

    if (!label) {
      errors.push(makeIssue('CONTRACT_MUSIC_TIMING_MISSING_LABEL', `${p}.label 不能为空`, { path: `${p}.label` }))
    }
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
      errors.push(
        makeIssue(
          'CONTRACT_MUSIC_TIMING_INVALID_RANGE',
          `${p} (${label || '未命名'}) 时间区间非法：startSec=${seg.startSec}, endSec=${seg.endSec}（必须满足 0 <= startSec < endSec）`,
          { path: p, fixHint: '修正 startSec 与 endSec，确保 endSec 严格大于 startSec 且非负' },
        ),
      )
      continue
    }
    if (!Number.isFinite(energy) || energy < 0 || energy > 1) {
      errors.push(
        makeIssue('CONTRACT_MUSIC_TIMING_INVALID_ENERGY', `${p}.energy=${seg.energy} 超出 [0, 1] 合法范围`, {
          path: `${p}.energy`,
          fixHint: '将 energy 设为 0.0 到 1.0 之间的数字',
        }),
      )
    }

    if (i === 0 && Math.abs(startSec) > toleranceSec) {
      errors.push(
        makeIssue(
          'CONTRACT_MUSIC_TIMING_START_NONZERO',
          `首段 ${p} (${label}) 起点 startSec=${startSec} 未从 0 秒起步`,
          { path: `${p}.startSec`, fixHint: '将 beatSegments[0].startSec 调整为 0' },
        ),
      )
    }

    if (prevEnd !== null) {
      const delta = Number((startSec - prevEnd).toFixed(4))
      if (delta < -toleranceSec) {
        errors.push(
          makeIssue(
            'CONTRACT_MUSIC_TIMING_OVERLAP',
            `${p} (${label}) 起点 ${startSec}s 早于上一段终点 ${prevEnd}s，存在 ${Math.abs(delta)}s 重叠`,
            {
              path: p,
              fixHint: `将 beatSegments[${i}].startSec 精确对齐至上一段终点 ${prevEnd}`,
            },
          ),
        )
      } else if (delta > toleranceSec) {
        errors.push(
          makeIssue(
            'CONTRACT_MUSIC_TIMING_GAP',
            `${p} (${label}) 起点 ${startSec}s 与上一段终点 ${prevEnd}s 之间存在 ${delta}s 时间空洞断档`,
            {
              path: p,
              fixHint: `消除空洞，使 beatSegments[${i}].startSec 严格等于上一段终点 ${prevEnd}`,
            },
          ),
        )
      }
    }
    prevEnd = endSec
  }

  const targetDur = Number(durationSec)
  if (Number.isFinite(targetDur) && targetDur > 0 && prevEnd !== null) {
    const diff = Number(Math.abs(prevEnd - targetDur).toFixed(4))
    if (diff > boundaryToleranceSec) {
      errors.push(
        makeIssue(
          'CONTRACT_MUSIC_TIMING_BOUNDARY',
          `末段终点 ${prevEnd}s 与声明总时长 durationSec=${targetDur}s 偏差 ${diff}s（超过容差 ${boundaryToleranceSec}s）`,
          {
            path: `beatSegments[${beatSegments.length - 1}].endSec`,
            fixHint: `对齐末段 endSec 与 durationSec（两者应一致为 ${targetDur}s）`,
          },
        ),
      )
    }
  }

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * 检测 Step 7 I2V 动态词中是否违规堆砌长篇静态外貌/衣饰描写。
 */
export function detectI2vStaticAppearanceBloat(motionPrompt = '') {
  const text = String(motionPrompt || '').trim()
  if (!text) return { bloated: false, hitCount: 0, matchedTokens: [], missingMotion: true }
  const matchedTokens = []
  for (const rx of I2V_STATIC_APPEARANCE_PATTERNS) {
    rx.lastIndex = 0
    let m
    while ((m = rx.exec(text)) !== null) {
      matchedTokens.push(m[0])
    }
  }
  const hasMotion = I2V_MOTION_ACTION_RE.test(text)
  // 命中 >= 3 类静态外貌描写，或命中 >= 2 类且缺乏动态运镜词，即判为静态外貌堆砌违规
  const bloated = matchedTokens.length >= 3 || (matchedTokens.length >= 2 && !hasMotion)
  return {
    bloated,
    hitCount: matchedTokens.length,
    matchedTokens,
    missingMotion: !hasMotion,
  }
}

function validateStep0aScriptWriting(data, context = {}) {
  const errors = []
  const warnings = []

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(
      makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 0A 原创写剧本输出必须为 JSON 对象', {
        path: '$',
        fixHint: '返回含 title, highConcept, logline, openingHook, endingHook, characters, emotionCurve, scenes, complianceCheck, selfReview 的纯 JSON 对象',
      }),
    )
    return { errors, warnings, normalizedData: data }
  }

  for (const field of ['title', 'highConcept', 'logline']) {
    if (!String(data[field] || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `缺少必填字段 ${field}`, { path: field }))
    }
  }

  const totalSec = Number(data.totalTargetSec)
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    errors.push(makeIssue('CONTRACT_INVALID_DURATION', `totalTargetSec 必须为正数（当前 ${data.totalTargetSec}）`, { path: 'totalTargetSec' }))
  }

  // 强制校验前 3 秒黄金开头钩子三重锁
  const oh = data.openingHook
  if (!oh || typeof oh !== 'object' || Array.isArray(oh)) {
    errors.push(
      makeIssue('CONTRACT_MISSING_OPENING_HOOK', '缺少前 3 秒黄金留人钩子对象 openingHook（visualShock / hookLine / curiosityGap）', {
        path: 'openingHook',
        fixHint: '补齐 openingHook: { windowSec: 3, visualShock, hookLine, curiosityGap }',
      }),
    )
  } else {
    if (!String(oh.visualShock || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', 'openingHook 缺少 visualShock（0~3s 首帧视觉冲击）', { path: 'openingHook.visualShock' }))
    }
    if (!String(oh.hookLine || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', 'openingHook 缺少 hookLine（前 3 秒强冲突/悬念爆点句）', { path: 'openingHook.hookLine' }))
    }
    if (!String(oh.curiosityGap || '').trim()) {
      warnings.push(makeIssue('CONTRACT_WEAK_OPENING_GAP', '建议补齐 openingHook.curiosityGap（核心悬念缺口问题）', { path: 'openingHook.curiosityGap', severity: 'warning' }))
    }
  }

  // 强制校验结尾强留存/追更钩子
  const eh = data.endingHook
  if (!eh || typeof eh !== 'object' || Array.isArray(eh)) {
    errors.push(
      makeIssue('CONTRACT_MISSING_ENDING_HOOK', '缺少结尾留存/追更钩子对象 endingHook（hookType / finalVisualBeat / closingLine / commentTrigger）', {
        path: 'endingHook',
        fixHint: '补齐 endingHook: { hookType, finalVisualBeat, closingLine, rewatchClue, commentTrigger }',
      }),
    )
  } else {
    if (!String(eh.finalVisualBeat || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', 'endingHook 缺少 finalVisualBeat（尾镜断点或高光定格画面）', { path: 'endingHook.finalVisualBeat' }))
    }
    if (!String(eh.closingLine || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', 'endingHook 缺少 closingLine（结尾反转或共鸣金句）', { path: 'endingHook.closingLine' }))
    }
    if (!String(eh.commentTrigger || '').trim()) {
      warnings.push(makeIssue('CONTRACT_MISSING_COMMENT_TRIGGER', '建议补齐 endingHook.commentTrigger（评论区互动提问锚点）', { path: 'endingHook.commentTrigger', severity: 'warning' }))
    }
  }

  if (!Array.isArray(data.emotionCurve) || data.emotionCurve.length < 3) {
    errors.push(
      makeIssue('CONTRACT_MISSING_EMOTION_CURVE', 'emotionCurve 至少需包含 3 个情绪张力节点（起势→转折→高潮/收束）', {
        path: 'emotionCurve',
      }),
    )
  } else {
    data.emotionCurve.forEach((pt, idx) => {
      const score = Number(pt?.intensity1to10)
      if (!Number.isFinite(score) || score < 1 || score > 10) {
        errors.push(makeIssue('CONTRACT_INVALID_EMOTION_SCORE', `emotionCurve[${idx}].intensity1to10 必须位于 1~10`, { path: `emotionCurve[${idx}].intensity1to10` }))
      }
    })
  }

  if (!Array.isArray(data.scenes) || data.scenes.length === 0) {
    errors.push(makeIssue('CONTRACT_MISSING_SCENES', '缺少非空分场剧本数组 scenes[]', { path: 'scenes' }))
  } else {
    data.scenes.forEach((sc, idx) => {
      const p = `scenes[${idx}]`
      if (!String(sc?.sceneId || '').trim()) errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 sceneId`, { path: `${p}.sceneId` }))
      if (!String(sc?.location || '').trim()) errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少具象 location`, { path: `${p}.location` }))
      if (!String(sc?.actionBeat || '').trim()) errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少可拍摄 actionBeat`, { path: `${p}.actionBeat` }))
      if (!String(sc?.weatherAndLighting || '').trim()) {
        warnings.push(makeIssue('CONTRACT_MISSING_WEATHER_LIGHTING', `${p} 建议补全 weatherAndLighting`, { path: `${p}.weatherAndLighting`, severity: 'warning' }))
      }
      const dur = Number(sc?.estDurationSec)
      if (!Number.isFinite(dur) || dur <= 0) {
        errors.push(makeIssue('CONTRACT_INVALID_DURATION', `${p}.estDurationSec 必须为正数`, { path: `${p}.estDurationSec` }))
      }
    })
  }

  if (!data.selfReview || typeof data.selfReview !== 'object') {
    errors.push(makeIssue('CONTRACT_MISSING_SELF_REVIEW', '缺少 selfReview 自评打分对象', { path: 'selfReview' }))
  }

  return { errors, warnings, normalizedData: data }
}

function validateStep0bScriptPolish(data, context = {}) {
  const errors = []
  const warnings = []

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(
      makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 0B 剧本润色输出必须为 JSON 对象', {
        path: '$',
        fixHint: '返回含 roundNumber, diagnosisSummary, polishScorecard, openingHookUpgrade, endingHookUpgrade, revisionDiffs, polishedScript, nextRoundSuggestions 的纯 JSON 对象',
      }),
    )
    return { errors, warnings, normalizedData: data }
  }

  if (!String(data.diagnosisSummary || '').trim()) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少必填字段 diagnosisSummary（原稿病灶诊断总览）', { path: 'diagnosisSummary' }))
  }

  const sc = data.polishScorecard
  if (!sc || typeof sc !== 'object' || Array.isArray(sc)) {
    errors.push(
      makeIssue('CONTRACT_MISSING_SCORECARD', '缺少六维量化评分对象 polishScorecard', {
        path: 'polishScorecard',
        fixHint: '提供 hookOpeningScore, antiAiAndDialogueScore, pacingAndArcScore, visualShootabilityScore, endingHookScore, complianceAndCraftScore, overallScore100, passThreshold90',
      }),
    )
  } else {
    const overall = Number(sc.overallScore100)
    if (!Number.isFinite(overall) || overall < 0 || overall > 100) {
      errors.push(makeIssue('CONTRACT_INVALID_SCORE', `polishScorecard.overallScore100=${sc.overallScore100} 必须在 0~100 之间`, { path: 'polishScorecard.overallScore100' }))
    }
  }

  if (!Array.isArray(data.revisionDiffs) || data.revisionDiffs.length === 0) {
    errors.push(
      makeIssue('CONTRACT_MISSING_REVISION_DIFFS', '缺少非空修改对照数组 revisionDiffs[]（至少列出原稿问题与改后精修对照）', {
        path: 'revisionDiffs',
        fixHint: '至少输出 2~3 条含 dimension, beforeExcerpt, afterExcerpt, reason 的实质修改对照',
      }),
    )
  } else {
    data.revisionDiffs.forEach((d, i) => {
      if (!String(d?.afterExcerpt || '').trim() || !String(d?.reason || '').trim()) {
        errors.push(makeIssue('CONTRACT_INCOMPLETE_DIFF', `revisionDiffs[${i}] 缺少 afterExcerpt 或 reason`, { path: `revisionDiffs[${i}]` }))
      }
    })
  }

  if (!data.openingHookUpgrade || typeof data.openingHookUpgrade !== 'object') {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少 openingHookUpgrade（前 3 秒钩子升级对照）', { path: 'openingHookUpgrade' }))
  }
  if (!data.endingHookUpgrade || typeof data.endingHookUpgrade !== 'object') {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少 endingHookUpgrade（结尾留存钩子升级对照）', { path: 'endingHookUpgrade' }))
  }

  // 校验润色后的完整剧本对象必须可直接无缝进入 Step 1~8 制片管线
  if (!data.polishedScript || typeof data.polishedScript !== 'object' || Array.isArray(data.polishedScript)) {
    errors.push(makeIssue('CONTRACT_MISSING_POLISHED_SCRIPT', '缺少润色定稿剧本对象 polishedScript', { path: 'polishedScript' }))
  } else {
    const inner = validateStep1Script(data.polishedScript, context)
    for (const err of inner.errors || []) {
      errors.push(makeIssue(err.code, `polishedScript.${err.path || ''}: ${err.message}`, { path: `polishedScript.${err.path || ''}`, fixHint: err.fixHint }))
    }
    for (const warn of inner.warnings || []) {
      warnings.push(makeIssue(warn.code, `polishedScript.${warn.path || ''}: ${warn.message}`, { path: `polishedScript.${warn.path || ''}`, severity: 'warning' }))
    }
  }

  return { errors, warnings, normalizedData: data }
}

function validateStep1Script(data, context = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(context.projectLock || {})
  const adaptMode = normalizeComicAdaptMode(context.adaptMode || lock.adaptMode)

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(
      makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 1 输出必须为 JSON 对象', {
        path: '$',
        fixHint: '返回 { title, logline, totalTargetSec, emotionCurve, scenes, selfReview } 纯 JSON 对象',
      }),
    )
    return { errors, warnings, normalizedData: data }
  }

  if (!String(data.title || '').trim()) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少必填字段 title（作品标题）', { path: 'title' }))
  }
  if (!String(data.logline || '').trim()) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少必填字段 logline（核心梗概）', { path: 'logline' }))
  }
  const totalSec = Number(data.totalTargetSec)
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    errors.push(
      makeIssue('CONTRACT_INVALID_DURATION', `totalTargetSec 必须为正数（当前 ${data.totalTargetSec}）`, {
        path: 'totalTargetSec',
      }),
    )
  }

  // emotionCurve
  if (!Array.isArray(data.emotionCurve) || data.emotionCurve.length === 0) {
    errors.push(
      makeIssue('CONTRACT_MISSING_EMOTION_CURVE', '缺少非空情绪曲线数组 emotionCurve', {
        path: 'emotionCurve',
        fixHint: '至少提供 2 个情绪节点，每项含 act, beat, intensity1to10 (1~10), summary',
      }),
    )
  } else {
    data.emotionCurve.forEach((pt, idx) => {
      const score = Number(pt?.intensity1to10)
      if (!Number.isFinite(score) || score < 1 || score > 10) {
        errors.push(
          makeIssue(
            'CONTRACT_INVALID_EMOTION_SCORE',
            `emotionCurve[${idx}].intensity1to10=${pt?.intensity1to10} 必须位于 1~10 之间`,
            { path: `emotionCurve[${idx}].intensity1to10` },
          ),
        )
      }
      if (!String(pt?.beat || pt?.summary || '').trim()) {
        errors.push(makeIssue('CONTRACT_MISSING_FIELD', `emotionCurve[${idx}] 缺少 beat 或 summary`, { path: `emotionCurve[${idx}]` }))
      }
    })
  }

  // scenes
  if (!Array.isArray(data.scenes) || data.scenes.length === 0) {
    errors.push(
      makeIssue('CONTRACT_MISSING_SCENES', '缺少非空场景数组 scenes', {
        path: 'scenes',
        fixHint: '每场必须包含 sceneId, era, location, weatherAndLighting, mood, dialogueLines, actionBeat, estDurationSec',
      }),
    )
  } else {
    const seenSceneIds = new Set()
    data.scenes.forEach((sc, idx) => {
      const p = `scenes[${idx}]`
      const sid = String(sc?.sceneId || '').trim()
      if (!sid) {
        errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 sceneId`, { path: `${p}.sceneId` }))
      } else if (seenSceneIds.has(sid)) {
        errors.push(makeIssue('CONTRACT_DUPLICATE_SCENE_ID', `场景编号 ${sid} 重复`, { path: `${p}.sceneId` }))
      } else {
        seenSceneIds.add(sid)
      }
      if (!String(sc?.location || '').trim()) {
        errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${sid}) 缺少 location`, { path: `${p}.location` }))
      }
      if (!String(sc?.actionBeat || '').trim()) {
        errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${sid}) 缺少可拍摄动作节拍 actionBeat`, { path: `${p}.actionBeat` }))
      }
      const dur = Number(sc?.estDurationSec)
      if (!Number.isFinite(dur) || dur <= 0) {
        errors.push(
          makeIssue('CONTRACT_INVALID_DURATION', `${p}.estDurationSec 必须为正数（当前 ${sc?.estDurationSec}）`, {
            path: `${p}.estDurationSec`,
          }),
        )
      }

      // 漫剧赛道检查天气光影；推文解说档检查台词外代词与旁白复读
      if (lock.preset === STORY_PRESETS.COMIC_DRAMA && !String(sc?.weatherAndLighting || '').trim()) {
        warnings.push(
          makeIssue('CONTRACT_MISSING_WEATHER_LIGHTING', `${p} (${sid}) 建议补全每场开头的 weatherAndLighting（天气与光影）`, {
            path: `${p}.weatherAndLighting`,
            severity: 'warning',
          }),
        )
      }
      if (lock.preset === STORY_PRESETS.COMIC_DRAMA && adaptMode === COMIC_ADAPT_MODES.NARRATION_PROMO) {
        const actionText = String(sc?.actionBeat || '')
        if (AMBIGUOUS_PRONOUN_RE.test(actionText)) {
          errors.push(
            makeIssue(
              'CONTRACT_AMBIGUOUS_PRONOUN_OUTSIDE_DIALOGUE',
              `${p}.actionBeat 出现非台词区模糊代词（他/她/我），违背推文解说转剧“台词外禁代词+第一人称归一”红线`,
              {
                path: `${p}.actionBeat`,
                fixHint: '将画面/动作描述中的“他/她/我”全部替换为具体角色全名或 @CHR_* 编码',
              },
            ),
          )
        }
        const dlgs = Array.isArray(sc?.dialogueLines) ? sc.dialogueLines.map((x) => String(x || '').trim()).filter(Boolean) : []
        const narrs = Array.isArray(sc?.narrationLines) ? sc.narrationLines.map((x) => String(x || '').trim()).filter(Boolean) : []
        if (dlgs.length > 0 && narrs.length > 0) {
          for (const nl of narrs) {
            const cleanN = nl.replace(/^旁白[:：]\s*/, '')
            if (cleanN.length >= 6 && dlgs.some((d) => d.includes(cleanN) || cleanN.includes(d.replace(/^[^:：]+[:：]\s*/, '')))) {
              errors.push(
                makeIssue(
                  'CONTRACT_NARRATION_DUPLICATES_DRAMA',
                  `${p} (${sid}) 正剧段旁白与角色台词内容重复，违背推文三轨防复读闸门`,
                  {
                    path: `${p}.narrationLines`,
                    fixHint: '删除与现场台词/动作重复的旁白，正剧段仅留不重复的克制内心戏或信息推进',
                  },
                ),
              )
              break
            }
          }
        }
      }
    })
  }

  // 婚礼赛道专项检查：三世与新人姓名/地标
  if (lock.preset === STORY_PRESETS.WEDDING_FILM) {
    const ci = context.coupleInfo || {}
    const fullText = JSON.stringify(data)
    if (ci.groomName && !fullText.includes(ci.groomName)) {
      warnings.push(
        makeIssue('CONTRACT_WEDDING_MISSING_GROOM', `婚礼剧本未体现新郎姓名「${ci.groomName}」`, {
          path: 'title',
          severity: 'warning',
        }),
      )
    }
    if (ci.brideName && !fullText.includes(ci.brideName)) {
      warnings.push(
        makeIssue('CONTRACT_WEDDING_MISSING_BRIDE', `婚礼剧本未体现新娘姓名「${ci.brideName}」`, {
          path: 'title',
          severity: 'warning',
        }),
      )
    }
  }

  // selfReview
  if (!data.selfReview || typeof data.selfReview !== 'object') {
    errors.push(
      makeIssue('CONTRACT_MISSING_SELF_REVIEW', '缺少 selfReview 导演开拍自评对象', {
        path: 'selfReview',
        fixHint: '提供 { hookScore, pacingScore, visualFeasibilityScore, revisions }',
      }),
    )
  } else {
    for (const k of ['hookScore', 'pacingScore', 'visualFeasibilityScore']) {
      const v = Number(data.selfReview[k])
      if (!Number.isFinite(v) || v < 1 || v > 10) {
        errors.push(makeIssue('CONTRACT_INVALID_REVIEW_SCORE', `selfReview.${k}=${data.selfReview[k]} 必须为 1~10 数值`, { path: `selfReview.${k}` }))
      }
    }
  }

  return { errors, warnings, normalizedData: data }
}

function validateStep2Music(data, context = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(context.projectLock || {})

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 2 输出必须为 JSON 对象', { path: '$' }))
    return { errors, warnings, normalizedData: data }
  }

  if (!String(data.styleTags || '').trim()) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少必填字段 styleTags（曲风标签）', { path: 'styleTags' }))
  }
  const bpm = Number(data.bpmHint)
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 220) {
    errors.push(
      makeIssue('CONTRACT_INVALID_BPM', `bpmHint=${data.bpmHint} 超出合理音乐速度范围 [40, 220]`, {
        path: 'bpmHint',
        fixHint: '将 bpmHint 设为 60~180 之间的整数',
      }),
    )
  }
  const dur = Number(data.durationSec || context.totalTargetSec || 0)
  if (!Number.isFinite(dur) || dur <= 0) {
    errors.push(makeIssue('CONTRACT_INVALID_DURATION', '缺少正数 durationSec（全曲目标时长）', { path: 'durationSec' }))
  }
  const lyrics = String(data.lyricsWithSections || '').trim()
  if (!lyrics) {
    errors.push(makeIssue('CONTRACT_MISSING_LYRICS', '缺少 lyricsWithSections（带段落标记歌词或 [Instrumental]）', { path: 'lyricsWithSections' }))
  } else if (!/\[(?:Intro|Verse|Pre-Chorus|Chorus|Bridge|Drop|Outro|Instrumental)[^\]]*\]/i.test(lyrics)) {
    errors.push(
      makeIssue('CONTRACT_LYRICS_MISSING_SECTIONS', 'lyricsWithSections 必须包含标准段落标记（如 [Verse] / [Chorus] / [Instrumental]）', {
        path: 'lyricsWithSections',
        fixHint: '使用 [Intro] [Verse] [Chorus] [Outro] 或 [Instrumental] 标记歌词段落',
      }),
    )
  }

  // 核心：music_timing 节拍段落连续性与边界校验
  const timingRes = validateMusicTimingSegments(data.beatSegments, { durationSec: dur })
  errors.push(...timingRes.errors)
  warnings.push(...timingRes.warnings)

  // MV 赛道专项校验 musicBrief 与 rightsNote
  if (lock.preset === STORY_PRESETS.MUSIC_MV) {
    if (!data.musicBrief || typeof data.musicBrief !== 'object') {
      errors.push(
        makeIssue('CONTRACT_MISSING_MUSIC_BRIEF', '音乐 MV 赛道必须包含 musicBrief（创作简报：method/genre/mood/vocalStyle/instruments）', {
          path: 'musicBrief',
          fixHint: '补齐 musicBrief 对象（含 method, genre, mood, vocalStyle, instruments, targetDurationSec）',
        }),
      )
    }
    if (!String(data.rightsNote || '').trim()) {
      errors.push(
        makeIssue('CONTRACT_MISSING_RIGHTS_NOTE', '音乐 MV 赛道必须包含 rightsNote（原创与版权边界声明）', {
          path: 'rightsNote',
          fixHint: '声明 100% 原创词曲提示，不克隆受版权保护歌手原声、不抄袭商用旋律',
        }),
      )
    }
  }

  const normalizedData = {
    ...data,
    bpmHint: Number.isFinite(bpm) ? bpm : 96,
    durationSec: Number.isFinite(dur) && dur > 0 ? dur : (Array.isArray(data.beatSegments) && data.beatSegments.length ? Number(data.beatSegments[data.beatSegments.length - 1]?.endSec || 30) : 30),
  }
  return { errors, warnings, normalizedData }
}

function unwrapArray(data, candidateKeys = []) {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    for (const k of candidateKeys) {
      if (Array.isArray(data[k])) return data[k]
    }
  }
  return null
}

function validateStep3Assets(data, context = {}) {
  const errors = []
  const warnings = []
  const list = unwrapArray(data, ['assets', 'items', 'list'])
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(
      makeIssue('CONTRACT_EMPTY_ASSETS', 'Step 3 必须返回非空资产数组（每项含 kind, code, name, description）', {
        path: '$',
        fixHint: '返回 JSON 数组，至少包含主要角色 @CHR_* 与核心场景 @SCN_*',
      }),
    )
    return { errors, warnings, normalizedData: [] }
  }

  const seenCodes = new Set()
  const baseCharToIdentity = new Map()
  const normalizedList = []

  list.forEach((item, idx) => {
    const p = `[${idx}]`
    if (!item || typeof item !== 'object') {
      errors.push(makeIssue('CONTRACT_INVALID_ITEM', `${p} 必须为资产对象`, { path: p }))
      return
    }
    const kind = String(item.kind || '').toUpperCase().trim()
    if (!VALID_ASSET_KINDS.has(kind)) {
      errors.push(
        makeIssue('CONTRACT_INVALID_ASSET_KIND', `${p}.kind=${item.kind} 非法（仅允许 CHR / SCN / PRP / AUD）`, {
          path: `${p}.kind`,
        }),
      )
    }
    const rawCode = String(item.code || '').trim().toUpperCase()
    if (!rawCode) {
      errors.push(makeIssue('CONTRACT_MISSING_ASSET_CODE', `${p} 缺少资产编码 code`, { path: `${p}.code` }))
    }
    const normalizedCode = rawCode.startsWith('@')
      ? rawCode
      : rawCode.startsWith(`${kind}_`)
        ? `@${rawCode}`
        : `@${kind}_${rawCode}`

    if (seenCodes.has(normalizedCode)) {
      errors.push(
        makeIssue('CONTRACT_DUPLICATE_ASSET_CODE', `资产编码 ${normalizedCode} 重复建档，请去重合并至 aliases`, {
          path: `${p}.code`,
        }),
      )
    } else if (rawCode) {
      seenCodes.add(normalizedCode)
    }

    if (!String(item.name || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${normalizedCode}) 缺少 name`, { path: `${p}.name` }))
    }
    if (!String(item.description || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${normalizedCode}) 缺少视觉/特征描述 description`, { path: `${p}.description` }))
    }

    if (kind === 'CHR') {
      const gid = String(item.identityGroupId || '').trim()
      if (!gid) {
        errors.push(
          makeIssue('CONTRACT_MISSING_IDENTITY_GROUP', `角色资产 ${normalizedCode} 必须填写 identityGroupId 以锁死跨镜头五官一致性`, {
            path: `${p}.identityGroupId`,
            fixHint: '为每个角色设置稳定 identityGroupId（同一人物的多时期变体必须填写完全相同的 identityGroupId）',
          }),
        )
      } else {
        // 检测多时期变体（如 @CHR_GROOM_V1_ANCIENT 与 @CHR_GROOM_V2_REPUBLIC）是否共享同一 identityGroupId
        const m = /^@CHR_([A-Z0-9]+?)_V\d+_/i.exec(normalizedCode)
        if (m) {
          const baseKey = m[1].toUpperCase()
          const prevGid = baseCharToIdentity.get(baseKey)
          if (prevGid && prevGid !== gid) {
            errors.push(
              makeIssue(
                'CONTRACT_IDENTITY_GROUP_MISMATCH',
                `同一角色 ${baseKey} 的跨时期变体 ${normalizedCode} 的 identityGroupId="${gid}" 与此前变体 "${prevGid}" 不一致`,
                {
                  path: `${p}.identityGroupId`,
                  fixHint: `将所有 ${baseKey} 的跨时期变体统一为相同的 identityGroupId="${prevGid}"`,
                },
              ),
            )
          } else {
            baseCharToIdentity.set(baseKey, gid)
          }
        }
      }
    }

    normalizedList.push({
      ...item,
      kind: VALID_ASSET_KINDS.has(kind) ? kind : 'CHR',
      code: normalizedCode,
    })
  })

  if (!normalizedList.some((a) => a.kind === 'CHR') && context.projectLock?.preset !== STORY_PRESETS.MUSIC_MV) {
    warnings.push(makeIssue('CONTRACT_NO_CHARACTER_ASSET', '资产清单未提取任何 CHR 角色资产', { path: '$', severity: 'warning' }))
  }

  return { errors, warnings, normalizedData: normalizedList }
}

function validateStep4AssetPrompts(data, context = {}) {
  const errors = []
  const warnings = []
  const list = unwrapArray(data, ['assetPrompts', 'prompts', 'items'])
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(
      makeIssue('CONTRACT_EMPTY_ASSET_PROMPTS', 'Step 4 必须返回非空资产定妆提示词数组', {
        path: '$',
        fixHint: '为每项视觉资产返回 { code, positivePrompt, negativePrompt, aspectRatio, attachIdentityRefPhotos }',
      }),
    )
    return { errors, warnings, normalizedData: [] }
  }

  const seenCodes = new Set()
  const normalized = []
  list.forEach((item, idx) => {
    const p = `[${idx}]`
    const code = String(item?.code || '').trim().toUpperCase()
    if (!code) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少资产 code`, { path: `${p}.code` }))
    } else {
      seenCodes.add(code.startsWith('@') ? code : `@${code}`)
    }
    const pos = String(item?.positivePrompt || '').trim()
    if (pos.length < 15) {
      errors.push(
        makeIssue('CONTRACT_WEAK_POSITIVE_PROMPT', `${p} (${code}) positivePrompt 过短（${pos.length} 字），未落实结构化画风与视觉细节`, {
          path: `${p}.positivePrompt`,
          fixHint: '补齐全局画风锚点、材质工艺、构图光影与中性背景定妆描述（至少 20 字）',
        }),
      )
    }
    if (!String(item?.negativePrompt || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${code}) 缺少 negativePrompt 防雷约束`, { path: `${p}.negativePrompt` }))
    }
    normalized.push({
      ...item,
      code: code ? (code.startsWith('@') ? code : `@${code}`) : '',
      positivePrompt: pos,
      negativePrompt: String(item?.negativePrompt || '').trim(),
      aspectRatio: String(item?.aspectRatio || context.projectLock?.aspectRatio || '16:9'),
      attachIdentityRefPhotos: item?.attachIdentityRefPhotos !== undefined ? Boolean(item.attachIdentityRefPhotos) : code.includes('CHR'),
    })
  })

  if (Array.isArray(context.expectedAssetCodes) && context.expectedAssetCodes.length > 0) {
    const missing = context.expectedAssetCodes
      .map((c) => String(c).toUpperCase())
      .filter((c) => !seenCodes.has(c))
    if (missing.length > 0) {
      errors.push(
        makeIssue('CONTRACT_MISSING_ASSET_PROMPT', `Step 4 遗漏了以下视觉资产的定妆提示词：${missing.join(', ')}`, {
          path: '$',
          fixHint: `补齐缺失资产的定妆提示词条目：${missing.join(', ')}`,
        }),
      )
    }
  }

  return { errors, warnings, normalizedData: normalized }
}

function validateStep5StagingStoryboard(data, context = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(context.projectLock || {})
  const maxSec = Number(lock.singleShotMaxSec || 5)
  const adaptMode = normalizeComicAdaptMode(context.adaptMode || lock.adaptMode)

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 5 输出必须为包含 stagingPlans 与 shots 的 JSON 对象', { path: '$' }))
    return { errors, warnings, normalizedData: data }
  }

  const stagingPlans = Array.isArray(data.stagingPlans) ? data.stagingPlans : []
  const shots = Array.isArray(data.shots) ? data.shots : []

  if (stagingPlans.length === 0) {
    errors.push(
      makeIssue('CONTRACT_MISSING_STAGING_PLANS', '缺少非空场景站位蓝图 stagingPlans[]', {
        path: 'stagingPlans',
        fixHint: '为每个出场场景提供 { sceneId, lightingDirection, cameraAxisDeg, placements: [{ assetRef, pos, facing, propRefs }] }',
      }),
    )
  }
  if (shots.length === 0) {
    errors.push(makeIssue('CONTRACT_EMPTY_SHOTS', '缺少非空分镜数组 shots[]', { path: 'shots' }))
    return { errors, warnings, normalizedData: data }
  }

  const stagingByScene = new Map()
  stagingPlans.forEach((plan, idx) => {
    const p = `stagingPlans[${idx}]`
    const sid = String(plan?.sceneId || '').trim()
    if (!sid) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 sceneId`, { path: `${p}.sceneId` }))
    } else {
      stagingByScene.set(sid, plan)
    }
    if (!String(plan?.lightingDirection || '').trim()) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${sid}) 缺少 lightingDirection`, { path: `${p}.lightingDirection` }))
    }
    if (!Number.isFinite(Number(plan?.cameraAxisDeg))) {
      errors.push(makeIssue('CONTRACT_INVALID_AXIS', `${p} (${sid}) 缺少有效数值 cameraAxisDeg`, { path: `${p}.cameraAxisDeg` }))
    }
    if (!Array.isArray(plan?.placements) || plan.placements.length === 0) {
      warnings.push(makeIssue('CONTRACT_EMPTY_PLACEMENTS', `${p} (${sid}) 未列出角色站位 placements`, { path: `${p}.placements`, severity: 'warning' }))
    } else {
      plan.placements.forEach((pl, pi) => {
        if (!VALID_STAGING_POS.has(String(pl?.pos || '').toLowerCase())) {
          errors.push(
            makeIssue('CONTRACT_INVALID_STAGING_POS', `${p}.placements[${pi}].pos=${pl?.pos} 必须为 left / center / right`, {
              path: `${p}.placements[${pi}].pos`,
            }),
          )
        }
      })
    }
  })

  const beatLabels = new Set(
    (Array.isArray(context.beatSegments) ? context.beatSegments : [])
      .map((b) => String(b?.label || '').trim().toLowerCase())
      .filter(Boolean),
  )

  const seenShotIds = new Set()
  const shotsByScene = new Map()

  shots.forEach((sh, idx) => {
    const p = `shots[${idx}]`
    const shotId = String(sh?.shotId || '').trim()
    const sceneId = String(sh?.sceneId || '').trim()
    if (!shotId) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 shotId`, { path: `${p}.shotId` }))
    } else if (seenShotIds.has(shotId)) {
      errors.push(makeIssue('CONTRACT_DUPLICATE_SHOT_ID', `分镜编号 ${shotId} 重复`, { path: `${p}.shotId` }))
    } else {
      seenShotIds.add(shotId)
    }

    if (!sceneId) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} (${shotId}) 缺少 sceneId`, { path: `${p}.sceneId` }))
    } else {
      if (!shotsByScene.has(sceneId)) shotsByScene.set(sceneId, [])
      shotsByScene.get(sceneId).push({ sh, idx, shotId })
    }

    // 单镜时长上限检查
    const dur = Number(sh?.durationSec)
    if (!Number.isFinite(dur) || dur <= 0) {
      errors.push(makeIssue('CONTRACT_INVALID_DURATION', `${p} (${shotId}) durationSec=${sh?.durationSec} 必须为正数`, { path: `${p}.durationSec` }))
    } else if (dur > maxSec) {
      errors.push(
        makeIssue(
          'CONTRACT_SHOT_DURATION_EXCEEDS_MAX',
          `分镜 ${shotId} 时长 ${dur}s 超过目标引擎上限 ${maxSec}s（${lock.targetVideoEngine}）`,
          {
            path: `${p}.durationSec`,
            fixHint: `将 ${shotId} 拆分为多个镜或压缩时长，确保 durationSec <= ${maxSec}`,
          },
        ),
      )
    } else {
      // 并发动作时长合算复核：即使并发动作计 0，台词自身按极限语速 5.2 字/秒仍明显念不完时报错要求拆镜
      const rawDlg = String(sh?.dialogue || '').replace(/^[^:：]{1,12}[:：]/, '').replace(/[\s，。！？；：、""''《》()（）]/g, '')
      if (rawDlg.length >= 16) {
        const minSpeakSec = rawDlg.length / 5.2
        if (dur + 0.35 < minSpeakSec) {
          errors.push(
            makeIssue(
              'CONTRACT_DIALOGUE_DURATION_UNDERFLOW',
              `分镜 ${shotId} 台词共 ${rawDlg.length} 字（按中文语速至少需 ${minSpeakSec.toFixed(1)}s），但仅分配了 ${dur}s，无法正常配音朗读`,
              {
                path: `${p}.durationSec`,
                fixHint: `按中文 4 字/秒公式将 ${shotId} 拆分为 2 个连续镜头（每个 <= ${maxSec}s）并遵循并发动作计 0 原则`,
              },
            ),
          )
        }
      }
    }

    // @资产绑定检查
    const refs = Array.isArray(sh?.assetRefs) ? sh.assetRefs.map((r) => String(r || '').trim()).filter(Boolean) : []
    if (refs.length === 0) {
      errors.push(
        makeIssue('CONTRACT_MISSING_ASSET_REF', `分镜 ${shotId} 未绑定任何 @CHR/@SCN/@PRP 资产引用`, {
          path: `${p}.assetRefs`,
          fixHint: '在 assetRefs 中挂齐该镜出场角色、场景与关键道具的 @编码',
        }),
      )
    } else if (refs.some((r) => !r.startsWith('@'))) {
      errors.push(
        makeIssue('CONTRACT_INVALID_ASSET_REF_FORMAT', `分镜 ${shotId} 的 assetRefs 包含非 @ 前缀编码：${refs.join(', ')}`, {
          path: `${p}.assetRefs`,
          fixHint: '所有资产引用必须以 @CHR_ / @SCN_ / @PRP_ 开头',
        }),
      )
    }

    // 运镜指令检查
    const cam = String(sh?.cameraMotion || '').trim()
    if (!cam || VAGUE_CAMERA_RE.test(cam)) {
      errors.push(
        makeIssue('CONTRACT_MISSING_CAMERA_MOTION', `分镜 ${shotId} 缺少有效专业运镜指令 cameraMotion`, {
          path: `${p}.cameraMotion`,
          fixHint: '填写具体影视运镜术语（如 缓推中景 slow dolly-in / 同侧轻弧环绕 / 平轨横移）',
        }),
      )
    }

    // 音乐段落对齐检查
    if (beatLabels.size > 0) {
      const segName = String(sh?.musicSegment || '').trim().toLowerCase()
      if (!segName || !beatLabels.has(segName)) {
        errors.push(
          makeIssue(
            'CONTRACT_UNKNOWN_MUSIC_SEGMENT',
            `分镜 ${shotId} 的 musicSegment="${sh?.musicSegment || ''}" 未命中 Step 2 已定义的 beatSegments 段落`,
            {
              path: `${p}.musicSegment`,
              fixHint: `请从已定义的音乐段落中选择：${[...beatLabels].join(', ')}`,
            },
          ),
        )
      }
    }

    // 推文解说模式台词外禁代词检查
    if (lock.preset === STORY_PRESETS.COMIC_DRAMA && adaptMode === COMIC_ADAPT_MODES.NARRATION_PROMO) {
      const visualText = `${sh?.actionSummary || ''} ${sh?.composition || ''}`
      if (AMBIGUOUS_PRONOUN_RE.test(visualText)) {
        errors.push(
          makeIssue(
            'CONTRACT_AMBIGUOUS_PRONOUN_OUTSIDE_DIALOGUE',
            `分镜 ${shotId} 的 actionSummary/composition 含模糊代词（他/她/我），请替换为具名角色或 @CHR_* 编码`,
            { path: `${p}.actionSummary` },
          ),
        )
      }
    }
  })

  // 180° 轴线防穿帮校验（同场相邻镜头角差 >= 180° 判错）
  for (const [sceneId, items] of shotsByScene.entries()) {
    const plan = stagingByScene.get(sceneId)
    const baseAxis = Number(plan?.cameraAxisDeg ?? 30)
    let prevAxis = baseAxis
    for (const item of items) {
      const axis = Number(item.sh?.cameraAxisDeg ?? baseAxis)
      if (!Number.isFinite(axis)) continue
      const diff = Math.abs((((axis - prevAxis) % 360) + 540) % 360 - 180)
      if (diff >= 180) {
        errors.push(
          makeIssue(
            'CONTRACT_STAGING_AXIS_VIOLATION',
            `场景 ${sceneId} 分镜 ${item.shotId} 摄影轴线偏移 ${diff}° 越过 180° 轴线，存在人物左右跳轴穿帮`,
            {
              path: `shots[${item.idx}].cameraAxisDeg`,
              fixHint: `将 ${item.shotId} 的 cameraAxisDeg 调整回与前一镜同侧（角差严格 < 180°，建议在 ${baseAxis}° ± 60° 内）`,
            },
          ),
        )
      }
      prevAxis = axis
    }
  }

  return { errors, warnings, normalizedData: { stagingPlans, shots } }
}

function validateStep6KeyframePrompts(data, context = {}) {
  const errors = []
  const warnings = []
  const list = unwrapArray(data, ['keyframePrompts', 'keyframes', 'items'])
  if (!Array.isArray(list) || list.length === 0) {
    errors.push(makeIssue('CONTRACT_EMPTY_KEYFRAMES', 'Step 6 必须返回非空分镜首尾帧提示词数组', { path: '$' }))
    return { errors, warnings, normalizedData: [] }
  }

  const shotsById = new Map((Array.isArray(context.shots) ? context.shots : []).map((s) => [String(s.shotId), s]))
  const seenShotIds = new Set()
  const normalized = []

  list.forEach((item, idx) => {
    const p = `[${idx}]`
    const sid = String(item?.shotId || '').trim()
    if (!sid) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 shotId`, { path: `${p}.shotId` }))
    } else {
      seenShotIds.add(sid)
    }
    const firstP = String(item?.firstFramePrompt || '').trim()
    if (firstP.length < 12) {
      errors.push(
        makeIssue('CONTRACT_WEAK_KEYFRAME_PROMPT', `${p} (${sid}) firstFramePrompt 过短或为空`, {
          path: `${p}.firstFramePrompt`,
          fixHint: '按 6 格结构化骨架写出完整画风、景别、站位、表情与光影构图',
        }),
      )
    }
    const refShot = shotsById.get(sid)
    const lastP = String(item?.lastFramePrompt || '').trim()
    if (refShot?.needEndFrame === true && lastP.length < 8) {
      errors.push(
        makeIssue('CONTRACT_MISSING_LAST_FRAME_PROMPT', `分镜 ${sid} 标记了 needEndFrame=true，但缺少有效 lastFramePrompt`, {
          path: `${p}.lastFramePrompt`,
          fixHint: `为 ${sid} 补齐与首帧同一场景光影衔接的尾帧静态构图提示词 lastFramePrompt`,
        }),
      )
    }
    normalized.push({
      ...item,
      shotId: sid,
      firstFramePrompt: firstP,
      lastFramePrompt: lastP,
      negativePrompt: String(item?.negativePrompt || context.projectLock?.styleAnchor?.negativeTokens || ''),
      assetRefs: Array.isArray(item?.assetRefs) ? item.assetRefs : refShot?.assetRefs || [],
    })
  })

  for (const sid of shotsById.keys()) {
    if (!seenShotIds.has(sid)) {
      errors.push(
        makeIssue('CONTRACT_MISSING_SHOT_KEYFRAME', `Step 6 遗漏了分镜 ${sid} 的首尾帧提示词`, {
          path: '$',
          fixHint: `补齐分镜 ${sid} 的首尾帧提示词对象`,
        }),
      )
    }
  }

  return { errors, warnings, normalizedData: normalized }
}

function validateStep7MotionPrompts(data, context = {}) {
  const errors = []
  const warnings = []
  const lock = buildProjectLock(context.projectLock || {})
  const maxSec = Number(lock.singleShotMaxSec || 5)
  const list = unwrapArray(data, ['motionPrompts', 'motions', 'items'])

  if (!Array.isArray(list) || list.length === 0) {
    errors.push(makeIssue('CONTRACT_EMPTY_MOTION_PROMPTS', 'Step 7 必须返回非空 I2V 动态提示词数组', { path: '$' }))
    return { errors, warnings, normalizedData: [] }
  }

  const shotsById = new Map((Array.isArray(context.shots) ? context.shots : []).map((s) => [String(s.shotId), s]))
  const seenIds = new Set()
  const normalized = []

  list.forEach((item, idx) => {
    const p = `[${idx}]`
    const sid = String(item?.shotId || '').trim()
    if (!sid) {
      errors.push(makeIssue('CONTRACT_MISSING_FIELD', `${p} 缺少 shotId`, { path: `${p}.shotId` }))
    } else {
      seenIds.add(sid)
    }
    const motion = String(item?.motionPrompt || '').trim()
    if (motion.length < 10) {
      errors.push(makeIssue('CONTRACT_EMPTY_MOTION_PROMPT', `${p} (${sid}) motionPrompt 过短或为空`, { path: `${p}.motionPrompt` }))
    } else {
      const bloatCheck = detectI2vStaticAppearanceBloat(motion)
      if (bloatCheck.bloated) {
        errors.push(
          makeIssue(
            'CONTRACT_I2V_STATIC_APPEARANCE_BLOAT',
            `分镜 ${sid} 的 I2V motionPrompt 违规堆砌静态外貌/衣饰描写（命中 ${bloatCheck.hitCount} 处：${bloatCheck.matchedTokens.slice(0, 4).join('、')}），易引发人脸崩坏与画风漂移`,
            {
              path: `${p}.motionPrompt`,
              fixHint: '删除静态年龄/五官/长篇服饰描写，只保留主体微表情与动作轨迹 + 明确运镜 + 光影发丝粒子物理动态 + 尾帧衔接',
            },
          ),
        )
      } else if (bloatCheck.missingMotion) {
        errors.push(
          makeIssue(
            'CONTRACT_I2V_MISSING_DYNAMIC_VERBS',
            `分镜 ${sid} 的 motionPrompt 缺少明确动作或运镜动词`,
            {
              path: `${p}.motionPrompt`,
              fixHint: '明确写出主体动作、推拉摇移环绕运镜与环境物理动态',
            },
          ),
        )
      }
    }

    const cam = String(item?.cameraMotion || shotsById.get(sid)?.cameraMotion || '').trim()
    if (!cam || VAGUE_CAMERA_RE.test(cam)) {
      errors.push(makeIssue('CONTRACT_MISSING_CAMERA_MOTION', `分镜 ${sid} 缺少明确 cameraMotion`, { path: `${p}.cameraMotion` }))
    }

    const dur = Number(item?.durationSec ?? shotsById.get(sid)?.durationSec ?? 0)
    if (!Number.isFinite(dur) || dur <= 0 || dur > maxSec) {
      errors.push(
        makeIssue('CONTRACT_SHOT_DURATION_EXCEEDS_MAX', `分镜 ${sid} 时长 ${dur}s 超出引擎硬上限 ${maxSec}s`, {
          path: `${p}.durationSec`,
        }),
      )
    }

    normalized.push({
      ...item,
      shotId: sid,
      motionPrompt: motion,
      cameraMotion: cam,
      durationSec: dur,
      useLastFrame: Boolean(item?.useLastFrame ?? shotsById.get(sid)?.needEndFrame),
      useV2vRef: Boolean(item?.useV2vRef ?? shotsById.get(sid)?.useV2vRef),
    })
  })

  for (const sid of shotsById.keys()) {
    if (!seenIds.has(sid)) {
      errors.push(makeIssue('CONTRACT_MISSING_SHOT_MOTION', `Step 7 遗漏了分镜 ${sid} 的动态提示词`, { path: '$' }))
    }
  }

  // 可选联动执行既有 6 项稿件级本地机检门禁
  if (context.includeScriptPreflightQc === true && Array.isArray(context.shots) && context.shots.length > 0) {
    const qc = runScriptPreflightQc({
      projectLock: lock,
      shots: context.shots,
      knownAssetCodes: context.knownAssetCodes || [],
      locksConfirmed: context.locksConfirmed || { assetLookLocked: true, keyframeLocked: true },
      allowPaidFallback: context.allowPaidFallback === true,
      magpieAvailable: context.magpieAvailable !== false,
    })
    for (const e of qc.errors || []) {
      errors.push(makeIssue(e.code, e.message, { path: e.shotId || '$' }))
    }
    for (const w of qc.warnings || []) {
      warnings.push(makeIssue(w.code, w.message, { path: w.shotId || '$', severity: 'warning' }))
    }
  }

  return { errors, warnings, normalizedData: normalized }
}

function validateStep8AssemblyNotes(data) {
  const errors = []
  const warnings = []
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push(makeIssue('CONTRACT_INVALID_ROOT_TYPE', 'Step 8 编排建议必须为 JSON 对象', { path: '$' }))
    return { errors, warnings, normalizedData: data }
  }
  if (!String(data.pacingSummary || '').trim()) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少必填字段 pacingSummary（剪辑节奏总览）', { path: 'pacingSummary' }))
  }
  if (!data.audioPolicy || typeof data.audioPolicy !== 'object') {
    errors.push(
      makeIssue('CONTRACT_MISSING_FIELD', '缺少必填对象 audioPolicy（原生静音策略与母带响度）', {
        path: 'audioPolicy',
        fixHint: '提供 { nativeVideoAudio: "drop_native_audio", masterLoudnessLufs: -14.0, bgmDuckingDb: -6, musicSyncNotes: "..." }',
      }),
    )
  }
  if (!Array.isArray(data.transitions)) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少转场数组 transitions[]', { path: 'transitions' }))
  }
  if (!Array.isArray(data.editNotes) || data.editNotes.length === 0) {
    errors.push(makeIssue('CONTRACT_MISSING_FIELD', '缺少非空后期剪辑要点数组 editNotes[]', { path: 'editNotes' }))
  }
  return { errors, warnings, normalizedData: data }
}

/**
 * 统一入口：为 Step 1 ~ Step 8 执行独立输出合同校验。
 */
export function validateStepOutput(step, data, context = {}) {
  const stepKey = normalizeStepKey(step)
  if (!stepKey || !STEP_SCHEMAS[stepKey]) {
    throw new Error(`未知校验步骤 step: ${step}`)
  }

  let res
  switch (stepKey) {
    case 'step0a_script_writing':
      res = validateStep0aScriptWriting(data, context)
      break
    case 'step0b_script_polish':
      res = validateStep0bScriptPolish(data, context)
      break
    case 'step1_script':
      res = validateStep1Script(data, context)
      break
    case 'step2_music':
      res = validateStep2Music(data, context)
      break
    case 'step3_assets':
      res = validateStep3Assets(data, context)
      break
    case 'step4_asset_prompts':
      res = validateStep4AssetPrompts(data, context)
      break
    case 'step5_staging_storyboard':
      res = validateStep5StagingStoryboard(data, context)
      break
    case 'step6_keyframe_prompts':
      res = validateStep6KeyframePrompts(data, context)
      break
    case 'step7_motion_prompts':
      res = validateStep7MotionPrompts(data, context)
      break
    case 'step8_assembly_notes':
      res = validateStep8AssemblyNotes(data, context)
      break
    default:
      res = { errors: [], warnings: [], normalizedData: data }
  }

  const errors = res.errors || []
  const warnings = res.warnings || []
  return {
    ok: errors.length === 0,
    step: stepKey,
    status: errors.length > 0 ? 'fail' : warnings.length > 0 ? 'pass_with_warnings' : 'pass',
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
    normalizedData: res.normalizedData,
  }
}

/**
 * 组装发回大模型的精准返修指令（带错误码、字段路径与具体修法）。
 */
export function buildContractRepairFeedback(stepKey, errors = [], attemptIndex = 1) {
  const schema = STEP_SCHEMAS[stepKey]
  const lines = [
    `【输出合同校验未通过 · 第 ${attemptIndex} 轮自动返修指令】`,
    `你在步骤 ${schema?.title || stepKey} 的输出违反了以下 ${errors.length} 条硬性合同规则，已自动拦截：`,
    ...errors.map(
      (e, i) =>
        `${i + 1}. [${e.code}]${e.path ? ` (${e.path})` : ''} ${e.message}${e.fixHint ? ` → 修复方法：${e.fixHint}` : ''}`,
    ),
    '',
    '请严格逐条修正上述全部问题，并重新输出完整的、100% 合法的纯 JSON（严禁任何 Markdown 以外的解释文字）！',
  ]
  return lines.join('\n')
}

/**
 * 执行「大模型推理 → 合同校验 → 自动带精准错误码打回返修」闭环。
 * 最多自动返修 `maxRepairs` 次（默认 2 次，即最多调用模型 `maxRepairs + 1` 轮）。
 * 最终仍不符合合同时抛出 `StepContractValidationError`，绝不放行脏数据到下游！
 */
export async function runLlmWithContractRepair({
  step,
  systemPrompt,
  userPrompt,
  callLlmChatFn,
  validateContext = {},
  maxRepairs = 2,
  signal = null,
  extraCallArgs = {},
} = {}) {
  const stepKey = normalizeStepKey(step)
  if (!stepKey) {
    throw new Error(`runLlmWithContractRepair 收到未知步骤 step: ${step}`)
  }
  if (typeof callLlmChatFn !== 'function') {
    throw new Error(`runLlmWithContractRepair 缺少可执行大模型函数 callLlmChatFn (${stepKey})`)
  }

  const repairCap = Math.max(0, Math.min(5, Number.isFinite(Number(maxRepairs)) ? Number(maxRepairs) : 2))
  const conversation = [{ role: 'user', content: String(userPrompt || '') }]
  const attemptsLog = []
  let lastValidation = null

  for (let attempt = 0; attempt <= repairCap; attempt++) {
    const reply = await callLlmChatFn({
      ...extraCallArgs,
      step: stepKey,
      system: systemPrompt,
      systemPrompt,
      userPrompt: conversation[conversation.length - 1].content,
      messages: conversation.map((m) => ({ ...m })),
      attempt,
      maxRepairs: repairCap,
      signal,
    })

    const rawText =
      typeof reply === 'string'
        ? reply
        : typeof reply?.text === 'string'
          ? reply.text
          : JSON.stringify(reply?.json ?? reply ?? '')

    let parsed = null
    let parseErr = null
    try {
      parsed = parseLlmJsonFlexible(reply)
    } catch (err) {
      parseErr = err
    }

    let validation
    if (parseErr) {
      validation = {
        ok: false,
        step: stepKey,
        status: 'fail',
        errorCount: 1,
        warningCount: 0,
        errors: [
          makeIssue('CONTRACT_JSON_PARSE_ERROR', parseErr.message || 'JSON 解析失败', {
            path: '$',
            fixHint: '请仅输出严格合法的纯 JSON（确保括号闭合、双引号合法、无尾随逗号或额外说明）',
          }),
        ],
        warnings: [],
        normalizedData: null,
      }
    } else {
      validation = validateStepOutput(stepKey, parsed, validateContext)
    }

    lastValidation = validation
    attemptsLog.push({
      attempt,
      ok: validation.ok,
      errorCount: validation.errorCount,
      warningCount: validation.warningCount,
      errorCodes: validation.errors.map((e) => e.code),
      model: reply?.model || '',
      endpoint: reply?.endpoint || '',
    })

    if (validation.ok) {
      return {
        ok: true,
        step: stepKey,
        data: parsed,
        normalizedData: validation.normalizedData,
        rawText,
        repairAttempts: attempt,
        validation,
        attemptsLog,
        model: reply?.model || '',
        endpoint: reply?.endpoint || '',
        computeTrack: reply?.computeTrack || '',
        paidFallbackUsed: Boolean(reply?.paidFallbackUsed),
        usage: reply?.usage || null,
        thinkingDowngraded: Boolean(reply?.thinkingDowngraded),
      }
    }

    if (attempt < repairCap) {
      const repairMsg = buildContractRepairFeedback(stepKey, validation.errors, attempt + 1)
      conversation.push({
        role: 'assistant',
        content: rawText.slice(0, 6000),
      })
      conversation.push({
        role: 'user',
        content: repairMsg,
      })
    }
  }

  throw new StepContractValidationError(
    `步骤 ${stepKey} 经过 ${repairCap} 轮自动返修后仍未通过输出合同校验（错误码：${(lastValidation?.errors || []).map((e) => e.code).join(', ')}），已拦截脏数据向下游放行`,
    {
      step: stepKey,
      repairAttempts: repairCap,
      errors: lastValidation?.errors || [],
      warnings: lastValidation?.warnings || [],
      attemptsLog,
    },
  )
}
