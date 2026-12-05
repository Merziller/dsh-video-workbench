/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · V2.0.0 模型优先级与工业路由指南 (packages/dsh-tool-media/prompts/model-routing.js)】
 * 统一沉淀创作管线的模型推荐优先级，同步注入：
 *   1. V2.0.0 全 10 步工业指令系统提示词元数据；
 *   2. `/api/video-workbench/story-prompts` 与 MCP `story_prompt_templates` 目录返回；
 *   3. 制片导演舱前端「AI 模型优先级推荐卡片」与智能选模提示。
 */

export const MODEL_PRIORITY_GUIDE = Object.freeze({
  version: '2.0.0',
  scriptAndPromptGeneration: Object.freeze({
    title: '生剧本 / 分镜 / 出图提示词 / 视频动态提示词',
    family: 'Gemini-4 家族系列优先',
    ranking: Object.freeze([
      {
        rank: 1,
        model: 'Gemini 4 Neon',
        family: 'Gemini-4',
        badge: '首选主力',
        reason: '长上下文叙事连贯性、视觉镜头想象力、情绪节奏感与多模态构图/动态推理表现顶尖，强烈优先用于原创写剧本、剧本润色、分镜与 I2V 提示词推理。',
      },
      {
        rank: 2,
        model: 'Gemini 4 Hydrogen',
        family: 'Gemini-4',
        badge: '次选高性价比',
        reason: '响应敏捷且延续 Gemini-4 家族视听理解优势，适合多集批量漫剧分镜、资产提取与快速多轮润色迭代。',
      },
      {
        rank: 3,
        model: '其他兼容大模型（如 Gemini 3.x / DeepSeek / GPT 等）',
        family: 'Fallback',
        badge: '兜底备选',
        reason: '当 Gemini 4 系列配额或网关暂不可用时作为备选，需配合本工坊合同校验器自动返修闭环保证输出质量。',
      },
    ]),
    summaryLine: 'Gemini-4 家族系列优先：Gemini 4 Neon > Gemini 4 Hydrogen > 其他',
  }),
  skillOptimizationAndCrafting: Object.freeze({
    title: 'Skill 规则优化 / 工业指令打磨 / 结构化框架精修',
    tracks: Object.freeze([
      {
        family: 'Claude 家族',
        models: Object.freeze(['Opus 5.5', 'Fable 5.2']),
        trait: '贵但文风极度细腻、审美与剧作架构深度顶尖',
        bestFor: '打磨长篇复杂 Skill 规则书、精修去 AI 味文风、构建高阶编剧方法论与细腻微表情表演指令。',
      },
      {
        family: 'GPT 家族',
        models: Object.freeze(['GPT 6.2 Sol']),
        trait: '速度快、极其严格遵守结构化 Schema 与逻辑框架',
        bestFor: '批量校对 JSON 契约、高强度多步骤规则压测、快速迭代结构化校验逻辑与确定性流水线指令。',
      },
    ]),
    summaryLine: 'Claude 家族（Opus 5.5、Fable 5.2：细腻高深度） + GPT 家族（GPT 6.2 Sol：极速严守结构化框架）',
  }),
  voiceSynthesisAndCasting: Object.freeze({
    title: '多角色情感配音与音色一致锁定（Voice Casting & Emotion Lock）',
    localZeroCost: Object.freeze([
      {
        rank: 1,
        engine: 'indextts25',
        name: 'IndexTTS-2.5（本机零元主推）',
        strength: '音色情感解耦 + 情感参考音频 + 8 维 emo_vector + emo_alpha + duration_factor 精准时长控，严禁在本机可用时静默降级至 Edge-TTS',
      },
      {
        rank: 2,
        engine: 'cosyvoice2',
        name: 'CosyVoice 2（本机零元次选）',
        strength: '自然中文韵律 + 细粒度语气情感指令标签，适合细腻情绪对白',
      },
      {
        rank: 3,
        engine: 'gptvoice',
        name: 'GPT-SoVITS（低显存轻量克隆）',
        strength: '4GB+ 显存友好，快速零样本声纹克隆',
      },
    ]),
    commercialDramaApi: Object.freeze([
      { rank: 1, engine: 'doubao-tts', name: '豆包语音 / 火山引擎', strength: '商用短剧爆款情绪音色丰富、极速并发稳定' },
      { rank: 2, engine: 'minimax-tts', name: 'MiniMax Speech-02-HD', strength: '影视级呼吸感与戏剧张力表现力顶尖' },
      { rank: 3, engine: 'fish-audio', name: 'Fish Audio', strength: '多语种与情感表现自然、支持参考声纹 ID' },
    ]),
    offlineFallbackOnly: Object.freeze([
      { engine: 'edge-tts', name: 'Edge-TTS（仅兜底）', rule: '仅在无本地 GPU 且无商用 API 时降级兜底，本机 IndexTTS-2.5 可用时严禁静默降级！' },
    ]),
    summaryLine: '本机 0 元首选：IndexTTS-2.5（主推）> CosyVoice 2 > GPT-SoVITS ｜ 商用短剧顶流：豆包语音 / MiniMax Speech-02-HD / Fish Audio ｜ 兜底：Edge-TTS（禁静默降级）',
  }),
})

/**
 * 构建嵌入 V2.0.0 工业指令顶部的精炼模型路由指南块。
 */
export function buildModelPriorityGuideBlock() {
  const sp = MODEL_PRIORITY_GUIDE.scriptAndPromptGeneration
  const sk = MODEL_PRIORITY_GUIDE.skillOptimizationAndCrafting
  const vc = MODEL_PRIORITY_GUIDE.voiceSynthesisAndCasting
  return [
    '## 【V2.0.0 工业模型优先级路由指南】',
    `- **生剧本与分镜 / 出图 / 视频提示词推理**：${sp.summaryLine}`,
    `- **Skill 规则优化与指令打磨**：${sk.summaryLine}`,
    `- **多角色情感配音选型与防降级铁律**：${vc.summaryLine}`,
    '- **生图 / 生视频成本路由铁律**：生图优先走本机免费 Magpie 号池（`gptfree-pool/gpt-image-2.6`，支持 `/v1/images/edits` 多图参考锁脸锁景），付费中转余额专留生视频通道；`allowPaidFallback` 恒定默认 `false`。',
    '- **执行铁律**：无论当前由哪款大模型承接推理，均必须 100% 严格遵守本指令的业务规则、视听物理红线、黄金钩子结构与纯 JSON 输出合同，未通过本地合同校验器将被自动带错误码打回返修。',
  ].join('\n')
}
