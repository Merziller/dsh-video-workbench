/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 赛道二：小说 / 推文漫剧 3 档完整导演模式 (packages/dsh-tool-media/prompts/track-comic-drama.js)】
 * 100% 洁净室原创编写：
 *   - 档位 1：`faithful`（忠于原文 · 保真影视化转译）
 *   - 档位 2：`moderate`（适度改编 · 画面感与视听爽感增强）
 *   - 档位 3：`narration_promo`（推文解说转剧 · 演绎 vs 旁白三轨四闸门 + 防复读 + 台词外禁代词与第一人称归一 + 信息完整零丢点）
 */

export const COMIC_ADAPT_MODES = Object.freeze({
  FAITHFUL: 'faithful',
  MODERATE: 'moderate',
  NARRATION_PROMO: 'narration_promo',
})

export const COMIC_ADAPT_MODE_META = Object.freeze({
  faithful: {
    id: 'faithful',
    label: '忠于原文（高保真影视化）',
    shortDesc: '严守原著情节、对白与能力体系，将文学描写精准转化为可拍摄镜头与光影画面',
  },
  moderate: {
    id: 'moderate',
    label: '适度改编（画面感与高燃爽点增强）',
    shortDesc: '保留原著主干与人设，提炼黄金 3 秒钩子、压缩冗长台词并强化动作/异能视觉张力',
  },
  narration_promo: {
    id: 'narration_promo',
    label: '推文解说转剧（演绎/旁白三轨四闸门）',
    shortDesc: '将短剧推文/小说解说稿精准拆解为正剧演绎、解说旁白、克制内心戏三轨，零复读、台词外禁代词、信息完整不漏点',
  },
})

export function normalizeComicAdaptMode(raw = '') {
  const s = String(raw || '').trim().toLowerCase()
  if (s === 'faithful' || s === 'original' || s === 'strict') return COMIC_ADAPT_MODES.FAITHFUL
  if (s === 'narration_promo' || s === 'narration' || s === 'promo' || s === 'tweet' || s === 'tuiwen') {
    return COMIC_ADAPT_MODES.NARRATION_PROMO
  }
  return COMIC_ADAPT_MODES.MODERATE
}

function buildSharedComicVisualCraftBlock() {
  return [
    '### 漫剧通用画面感与场次规范（全 3 档必守）',
    '1. **每场开头必写天气与光影（`weatherAndLighting`）**：每一幕场景必须开篇锁定「时间段 + 天气状态 + 主光源方向与色温」（如“黄昏残阳、铅云压顶、冷青天光与暖橙残霞斜切石台”），严禁只写地点名却没有光影气候。',
    '2. **文学抽象词转可视动作**：禁止保留“他心中大怒/气氛十分诡异/众人震惊不已”等无法直接拍摄的抽象句子，必须转译为具体微表情、身体动作与环境反馈（如“指节攥得发白、茶盏微震荡开涟漪、周围修士齐刷刷后退半步”）。',
    '3. **功法 / 异能 / 特效场面保真落地**：遵循原著能量色系与招式特征，明确起势动作、能量汇聚路径、命中冲击与余波烟尘，不擅自篡改核心设定。',
    '4. **视觉钩子与断章张力**：开篇前 3 秒必须抛出强冲突、强反差或悬念画面；单集收尾留情绪爆点或悬念钩子。',
  ].join('\n')
}

function buildFaithfulModeRules() {
  return [
    '### 【档位一：忠于原文 (`faithful`) 专属导演守则】',
    '1. **原著绝对保真**：完整保留原文的人物关系、核心事件顺序、标志性金句台词与战力/功法设定，**严禁私自删改关键伏笔、篡改角色立场或凭空脑补支线人物**。',
    '2. **克制视觉转译**：仅做“文字→镜头语言”的精准转译——把心理活动外化为神态与细节，把环境描写浓缩为场次 `weatherAndLighting` 与视觉动作节拍，保留原著风味。',
    '3. **台词原汁原味**：关键对白尽量贴合原文语气与用词；仅当单句过长超出配音单镜上限时，按气口自然切分镜头而非删改句意。',
    '4. **异能特效零脑补**：法术/神通/异能外观严格按原文提及的颜色、形态与威力呈现；原文未写的招式名称绝不杜撰。',
  ].join('\n')
}

function buildModerateModeRules() {
  return [
    '### 【档位二：适度改编 + 画面感增强 (`moderate`) 专属导演守则】',
    '1. **主线守正 · 视听提纯**：忠实保留原著世界观、人设底色与主线反转，允许将冗长的书面说明压缩为利落短句，把铺垫慢热段落重组为“强钩子开场 → 冲突升级 → 高燃打脸/反转”的短视频爽剧节奏。',
    '2. **动作与微表情加戏**：在原著对话空隙中补入精准的电影感动作调度（如推镜逼近瞳孔、反派轻蔑抚袖、主角按剑指节微颤、风沙卷动战袍），让每一镜都有强烈画面信息量。',
    '3. **高燃异能视觉升级**：在符合原著属性体系的前提下，强化能量释放前的蓄势静默、爆发瞬间的光影明暗急剧反差、空间震荡粒子与环境破坏反馈，放大爽感冲击力。',
    '4. **对白节奏化**：将文绉绉或过长的书面台词润色为更有节奏感、易配音上口的影视对白，同时保持人物身份口吻一致。',
  ].join('\n')
}

function buildNarrationPromoModeRules() {
  return [
    '### 【档位三：推文解说转剧 (`narration_promo`) 完整工业级四闸门守则】',
    '当原始输入为“推文解说稿 / 浓缩故事讲书稿 / 第一人称网文推广文案”时，必须严格执行以下三轨分流与四重核心闸门：',
    '1. **三轨归宿体系（每句输入文案必须精准归属其一）**：',
    '   - 轨 A · **`dramatized_act`（正剧演绎轨）**：具备冲突现场感、人物交锋、名场面动作或反转金句的段落，彻底还原为“角色现场动作 + 真实角色对白”；',
    '   - 轨 B · **`voiceover_narration`（解说旁白轨）**：大跨度时间推进、世界观背景速览、密集信息交代、人物身份铺垫，交由节奏明快的解说旁白高效推进；',
    '   - 轨 C · **`inner_monologue`（克制内心戏轨）**：仅在正剧演绎段的关键情绪转折或暗藏算计处，保留极短一句内心独白点睛，绝不滥用。',
    '2. **核心闸门一 · 演绎 vs 旁白逐句判定**：',
    '   - 凡是“有人说话、有激烈交锋、有打脸反转、有情绪爆发”的内容，**必须转正剧演绎**，严禁偷懒全篇念旁白配幻灯片！',
    '   - 凡是“三年后/全城震惊/此人原是隐世强者”等总结性过场信息，保留为精炼解说旁白，避免硬演成冗长流水账。',
    '3. **核心闸门二 · 允许重构对白但严守事实红线**：',
    '   - 将推文里的间接引语（如“师兄嘲讽他是个废物”）重构为鲜活的现场直接台词（如“师兄冷笑：外门垫底的废柴，也配踏上试剑台？”），但严禁扭曲原推文的事实结果、数值金额与人物阵营。',
    '4. **核心闸门三 · 正剧段防“旁白与戏重复”**：',
    '   - **严禁复读机病**！一旦画面与角色台词已经演出了某件事（例如角色已经拍案而起怒喝滚出去），旁白绝对禁止再重复解说“主角非常生气，拍着桌子叫对方滚出去”；正剧段内只允许留一两句画面无法直接展示的克制内心戏。',
    '5. **核心闸门四 · 旁白必须按信息节拍切节配专属画面**：',
    '   - 每一小节旁白（每 10–18 字一个视觉节拍）必须匹配独立、具体的动态画面动作与场景细节，严禁一段 60 字旁白只挂一张静止空镜。',
    '6. **开头钩子保鲜 + 信息完整性零丢失**：',
    '   - 推文开篇的吸睛悬念/暴击钩子必须放在第 1 场首镜直接视觉化引爆；',
    '   - 通篇核对原推文中的所有人名、关键数字、时间节点、伏笔物品与反转因果，**一条都不得遗漏**。',
    '7. **台词之外禁用一切模糊代词 + 第一人称彻底归一（硬性铁律！）**：',
    '   - 在 `actionBeat`、`actionSummary`、`composition`、`firstFramePrompt`、`weatherAndLighting` 等**所有非角色引号台词的画面/动作字段中**，严禁使用“他/她/它/他们/我/这人/那个女孩”等指代不明的代词，必须全部直呼具体角色全名或 `@CHR_*` 资产编码！',
    '   - 若原推文采用第一人称（“我重生回到了退婚那天”），必须在剧本与分镜的画面描写与资产清单中将“我”彻底归一为具名主角实体（如 `林舟` / `@CHR_LINZHOU`），仅在角色第一人称台词或内心独白引号内保留“我”，杜绝下游生图与分镜张冠李戴！',
  ].join('\n')
}

export function buildComicDramaTrackPrompt(stepKey, adaptMode = COMIC_ADAPT_MODES.MODERATE, projectLock = {}) {
  const mode = normalizeComicAdaptMode(adaptMode)
  const meta = COMIC_ADAPT_MODE_META[mode]
  const modeBlock =
    mode === COMIC_ADAPT_MODES.FAITHFUL
      ? buildFaithfulModeRules()
      : mode === COMIC_ADAPT_MODES.NARRATION_PROMO
        ? buildNarrationPromoModeRules()
        : buildModerateModeRules()

  const header = [
    `## 【赛道专属导演指令：小说 / 推文漫剧 · 当前模式：${meta.label} (\`${mode}\`)】`,
    `模式说明：${meta.shortDesc}。`,
    `目标画幅：\`${projectLock.aspectRatio || '9:16'}\`，审批流：\`${projectLock.approvalMode || 'auto_batch'}\`（高效批跑模式，强调单镜零废话、节奏紧咬、前 3 秒钩子爆发）。`,
  ]

  if (stepKey === 'step1_script') {
    return [
      ...header,
      modeBlock,
      buildSharedComicVisualCraftBlock(),
      mode === COMIC_ADAPT_MODES.NARRATION_PROMO
        ? '### Step 1 推文三轨输出补充\n每场 `scenes[]` 除基础字段外，必须明确填写 `weatherAndLighting`、`trackType`（`"dramatized_act" | "voiceover_narration" | "mixed"`）与 `narrationLines`（旁白轨，正剧演绎段不与 `dialogueLines` 重复）以及 `innerMonologue`（可选克制内心戏）。'
        : '### Step 1 剧本输出补充\n每场 `scenes[]` 必须填写 `weatherAndLighting`（场次开头天气与光影），保证全片视听风格连贯。',
    ].join('\n')
  }

  if (stepKey === 'step3_assets' || stepKey === 'step4_asset_prompts') {
    return [
      ...header,
      '### Step 3-4 漫剧资产提取与防撞色要求',
      '1. 严格去重合并别名（如“少年/外门弟子/主角”与“陆沉”合并为同一 `@CHR_LUCHEN_PROTAGONIST`，归入 `aliases`）。',
      '2. 若原著中角色经历重伤、黑化、换装或境界突破形态变化，拆为独立状态变体并共享同一 `identityGroupId`。',
      '3. 同场正反派角色强制视觉反差（配色、廓形、配饰、光影基调明确区隔），严防群戏撞色撞脸。',
    ].join('\n')
  }

  if (stepKey === 'step5_staging_storyboard' || stepKey === 'step6_keyframe_prompts') {
    return [
      ...header,
      mode === COMIC_ADAPT_MODES.NARRATION_PROMO
        ? '### Step 5-6 推文漫剧分镜专项要求\n- 严格区分每镜 `trackType`（正剧演绎 vs 旁白配画 vs 内心戏），旁白轨每镜不超过单镜时长且严禁画面静止贴字；\n- 所有画面与动作描述栏（台词引号之外）严禁出现“他/她/我/这人”等模糊代词，一律写具名角色或 `@CHR_*` 编码！'
        : '### Step 5-6 漫剧分镜专项要求\n- 强化前 3 秒首镜视觉冲击与情绪高潮的特写/俯拍切换；\n- 严格遵守并发动作计 0 的时长合算公式，严禁台词与伴随动作重复叠加造成单镜拖沓。',
    ].join('\n')
  }

  return [
    ...header,
    `### Step ${stepKey} 漫剧执行要点`,
    '保持强节奏张力与精准运镜，确保每镜动态紧凑、无无效静止帧，并严格通过本地 6 项机检门禁与单镜时长硬上限校验。',
  ].join('\n')
}
