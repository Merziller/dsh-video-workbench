/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 赛道一：AI 婚礼微电影导演指令模块 (packages/dsh-tool-media/prompts/track-wedding.js)】
 * 100% 洁净室原创编写：覆盖三生三世（第一世仙侠古风 → 第二世民国烟雨 → 第三世法式现代婚纱）问卷融合、
 * 新人真实五官锚点防漂移、姓名与定情地标定制副歌歌词、以及三阶段客户确认锁协同规范。
 */

export const WEDDING_THREE_ERAS = Object.freeze([
  {
    eraTag: 'V1_ANCIENT',
    act: 1,
    title: '第一世 · 仙侠古风初遇',
    styleAnchorId: 'xianxia_cinema',
    visualTone: '青竹烟雨、云海古亭、月白锦袍与烟霞素纱汉服、玉佩定情信物、黄金逆光花瓣',
    emotionRange: '5 -> 7（清雅惊鸿、宿命结缘）',
  },
  {
    eraTag: 'V2_REPUBLIC',
    act: 2,
    title: '第二世 · 民国烟雨重逢',
    styleAnchorId: 'republic_film',
    visualTone: '1930年代梧桐石板雨巷、复古35mm胶片颗粒、毛呢风衣与刺绣旗袍、油纸伞下暖黄路灯回眸',
    emotionRange: '7 -> 9（克制深情、跨越时光再度相认）',
  },
  {
    eraTag: 'V3_MODERN',
    act: 3,
    title: '第三世 · 法式现代婚纱定情',
    styleAnchorId: 'french_wedding',
    visualTone: '新人专属定情地标与法式庄园草坪、定制黑色礼服与轻盈手工蕾丝拖尾婚纱、誓言戴戒相拥',
    emotionRange: '8 -> 10（温暖高光、三生圆满定格永恒）',
  },
])

export function buildWeddingTrackPrompt(stepKey, projectLock = {}) {
  const eraLines = WEDDING_THREE_ERAS.map(
    (e) => `  - **第 ${e.act} 幕（\`${e.eraTag}\` · ${e.title}）**：视觉锚点 \`${e.styleAnchorId}\`，意象：${e.visualTone}，情绪曲线：${e.emotionRange}。`,
  ).join('\n')

  const baseHeader = [
    '## 【赛道专属导演指令：AI 婚礼微电影 · 三生三世高定体系】',
    '核心商业目标：面向真实新人交付电影级婚礼开场/暖场微电影，首要铁律是**“新人像本人、故事有专属记忆点、情绪逐幕推向誓言高潮、客户确认锁把控零返工”**。',
    '### 三生三世三幕视觉与情绪架构',
    eraLines,
  ]

  if (stepKey === 'step1_script') {
    return [
      ...baseHeader,
      '### Step 1 婚礼剧本专项规则',
      '1. **新人问卷深度织入**：必须将问卷中的**新郎真实姓名、新娘真实姓名、定情/相识地标、核心婚礼誓言**自然融入标题、故事梗概（`logline`）与各幕对白/动作节拍，严禁写成套话模板或漏掉地标与姓名。',
      '2. **三世信物回调（情感闭环）**：设计一件贯穿三世的核心定情信物（如雕花羊脂玉佩 → 民国怀表/手帕 → 今生婚戒），让三幕之间形成清晰的视觉与情感呼应。',
      '3. **标准三幕结构**：默认规划 3 幕核心场景（`SC01` 对应 `V1_ANCIENT`、`SC02` 对应 `V2_REPUBLIC`、`SC03` 对应 `V3_MODERN`），情绪曲线 `emotionCurve` 严格逐幕递进至终章高潮（`intensity1to10` 终幕达到 9–10）。',
      '4. **场次气象光影**：每场必须交代清晰时段、天气与主光色温（`weatherAndLighting`），营造古风晨雾→民国细雨夜灯→现代暖金晴日的视觉三部曲递进。',
    ].join('\n')
  }

  if (stepKey === 'step2_music') {
    return [
      ...baseHeader,
      '### Step 2 婚礼定制主题曲专项规则',
      '1. **姓名与地标自然入词**：定制副歌（`[Chorus]`）必须诗意、自然地融入新郎与新娘姓名及定情地标意象，押韵流畅、适合深情男女对唱或温暖影视原声独唱，**严禁机械罗列信息**。',
      '2. **编曲情绪随三世演化**：`Intro` 轻柔钢琴/古筝铺陈（对应第一世初遇） → `Verse` 大提琴与弦乐渐进（对应第二世重逢） → `Chorus` 管弦乐与鼓点温润爆发（对应第三世誓言戴戒） → `Outro` 钢琴余韵留白收束。',
      '3. **节拍段落无缝对齐**：输出的 `beatSegments` 必须从 `0` 秒起无缝覆盖全曲时长，方便 Step 5 分镜将三世转场严格落在段落切换强拍上。',
    ].join('\n')
  }

  if (stepKey === 'step3_assets' || stepKey === 'step4_asset_prompts') {
    return [
      ...baseHeader,
      '### Step 3-4 新人正脸锚点防漂移与三世变体铁律（客户确认锁 ①）',
      '1. **三世双人 6 变体标准编码**：必须为新郎生成 `@CHR_GROOM_V1_ANCIENT`、`@CHR_GROOM_V2_REPUBLIC`、`@CHR_GROOM_V3_MODERN`（三者强制共享 `identityGroupId: "groom_real_face"`）；为新娘生成 `@CHR_BRIDE_V1_ANCIENT`、`@CHR_BRIDE_V2_REPUBLIC`、`@CHR_BRIDE_V3_MODERN`（三者强制共享 `identityGroupId: "bride_real_face"`）。',
      '2. **五官保真红线**：定妆提示词严禁添加面纱遮脸、厚重浓妆、夸张动漫变脸或极端侧脸遮挡，所有 `CHR` 均须设置 `attachIdentityRefPhotos: true`，确保多图参考精准还原新人真实五官辨识度。',
      '3. **三世场景与信物建档**：至少建档 3 个时代场景（`@SCN_*`）、1 件跨世定情信物（`@PRP_*`）与 1 条主唱音色（`@AUD_*`），便于一键导出【客户微信确认九宫格锁 ①】。',
    ].join('\n')
  }

  if (stepKey === 'step5_staging_storyboard' || stepKey === 'step6_keyframe_prompts') {
    return [
      ...baseHeader,
      '### Step 5-6 婚礼镜头调度与关键帧确认墙专项规则（客户确认锁 ②）',
      '1. **新人同框视觉中心感**：涉及双人镜头时遵循优雅对称或三分法站位（新郎左面右、新娘右面左，中间留出信物与眼神交流空间），相邻镜头严守 180° 轴线不跳轴。',
      '2. **情绪递进与景别韵律**：第一世以远景/中景建立仙侠意境，第二世用 35mm/50mm 过肩与回眸中近景烘托宿命张力，第三世高潮推入 85mm 唯美近景与戴戒特写。',
      '3. **低成本截停返工**：首帧与关键转场尾帧（`needEndFrame: true`）须清晰呈现双人互动瞬间，供导出【关键帧九宫格确认墙】经新人拍板锁定后，再进入收费生视频阶段。',
    ].join('\n')
  }

  return [
    ...baseHeader,
    '### Step 7-8 婚礼动态出片与三阶段锁交付规则',
    '1. **微表情温润自然**：婚礼 I2V 动态词聚焦轻眨眼、唇角柔笑、轻执双手、头纱与花瓣微风拂动、逆光柔和光斑流动，严禁过度剧烈扭头导致脸崩。',
    `2. **三阶段客户确认锁门禁**：当前审批模式 \`${projectLock.approvalMode || 'three_stage_customer_lock'}\`，仅在资产定妆锁 ① 与关键帧九宫格锁 ② 均已解锁确认且 6 项机检零错误后，才允许进入 Step 8 生视频与时间轴合成。`,
    '3. **隐私保护意识**：终片交付后应提醒按 `retentionDays` 周期清理新人原始肖像参考照片。',
  ].join('\n')
}
