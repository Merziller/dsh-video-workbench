/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V2.0.0 赛道二：3D 玄幻仙侠漫剧 / 小说推文漫剧（3 档导演模式）】
 * (packages/dsh-tool-media/prompts/track-comic-drama.js)
 * 100% 洁净室原创编写：
 *   - 档位 1：`faithful`（忠于原文 · 保真影视化转译）
 *   - 档位 2：`moderate`（适度改编 · 画面感、黄金钩子与高燃爽点增强）
 *   - 档位 3：`narration_promo`（推文解说转剧 · 演绎/旁白/内心三轨四闸门 + 防复读 + 台词外禁代词与第一人称归一 + 信息零丢点 + 场景防回忆漂移）
 */

export const COMIC_ADAPT_MODES = Object.freeze({
  FAITHFUL: 'faithful',
  MODERATE: 'moderate',
  NARRATION_PROMO: 'narration_promo',
})

export const COMIC_ADAPT_MODE_META = Object.freeze({
  faithful: {
    id: 'faithful',
    label: '忠于原文（高保真影视化转译）',
    shortDesc: '严守原著情节、台词与战力/功法设定，将文学描写精准转化为电影级镜头调度与物理光影画面',
  },
  moderate: {
    id: 'moderate',
    label: '适度改编（黄金钩子 + 画面感与高燃爽点增强）',
    shortDesc: '守住原著主干与人设底色，提炼前 3 秒黄金钩子、强化打斗冲击物理动力学与结尾断章悬念',
  },
  narration_promo: {
    id: 'narration_promo',
    label: '推文解说转剧（演绎/旁白三轨四闸门 · 台词外禁代词）',
    shortDesc: '将短剧推文/小说解说稿精准拆解为正剧演绎、解说旁白、克制内心戏三轨，零复读、台词外禁代词、第一人称归一、信息零漏点',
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
    '### 3D 玄幻仙侠与动态漫剧通用视觉工艺铁律（全 3 档必守）',
    '1. **前 3 秒黄金爆点 + 结尾断章悬念钩子**：首镜必须以极强压迫感或异象奇观开局（剑意震鸣、雷云撕裂、强敌压境、主角绝境冷笑抬眸），18 字内抛出悬念暴击；单集结尾强制卡在「真相揭晓前一秒 / 杀招破空瞬间 / 新强敌降临」并留二刷线索与评论区讨论锚点！',
    '2. **每场开头必锁天气与光影（`weatherAndLighting`）**：每场开篇精准写明「时段 + 气象 + 主光方向/色温/光比」（如“黄昏铅云低垂、冷青天光压顶，断崖边残阳金线斜切玄青石台，光比 1:5”），杜绝无气候无光影的白板场景。',
    '3. **文学抽象词彻底视觉化（Show Don\'t Tell）**：严禁出现“他心中大怒/气氛十分诡异/众人震惊得说不出话”等无法拍摄词句，必须转化为物理双通道表现（如“陆沉指节攥白发响，青瓷茶盏应声震出裂纹，四周外门弟子齐刷刷后撤半步、呼吸骤滞”）。',
    '4. **功法 / 剑意 / 异能五步物理闭环**：遵循原著色系与招式体系，按「蓄势起手 → 能量源起与路径汇聚 → 真实接触碰撞 → 受力位移与环境材质破坏（崩石/裂木/扬尘/火花）→ 能量衰减与破坏状态延续」刻画，绝不无中生有瞎加特效！',
    '5. **场景预标注继承与防回忆/信件漂移**：无切景指令的连续特写镜必须沿用上一镜物理场景 `@SCN_*`；回忆、幻境、传音玉简或内心独白必须加注柔光/褪色/冷暖色差标记，严禁将比喻中的地点脑补成现实主场景！',
  ].join('\n')
}

function buildFaithfulModeRules() {
  return [
    '### 【档位一：忠于原文 (`faithful`) 专属导演守则】',
    '1. **原著绝对保真**：完整保留原著人物关系、核心伏笔顺序、标志性金句台词与境界/功法体系，**严禁私自篡改阵营立场、删改关键伏笔或凭空捏造支线角色**。',
    '2. **克制影视化转译**：专注将书面文字精准转为镜头语言——把心理活动外化为神态与微动作，把大段环境描写凝练进 `weatherAndLighting` 与前中后三层构图。',
    '3. **台词原汁原味**：关键对白逐字保留原著神韵；单句过长超过配音单镜硬上限时，只在自然气口切镜接听者反应特写或道具切镜，不擅自删改核心句意。',
    '4. **异能特效零脑补**：法术/剑气/神通外观严格遵守原文描写，原文未写的颜色与招式绝不杜撰。',
  ].join('\n')
}

function buildModerateModeRules() {
  return [
    '### 【档位二：适度改编 + 画面感与爽点增强 (`moderate`) 专属导演守则】',
    '1. **主线守正 · 节奏提纯**：守住原著世界观、角色性格与主线因果，采用“主干保留、支干合并、枝叶去水”法则把慢热铺垫重组为「3 秒钩子直入 → 压迫升级 → 15 秒微反转 → 高燃觉醒/反杀 → 悬念断章」的爆款短视频节奏。',
    '2. **微表情与攻防细节加戏**：在对话间隙注入电影级表演与动作调度（瞳孔骤缩、反派轻蔑摩挲扳指、主角拇指顶开半寸剑格、狂风卷起衣袍与残叶），让每一镜都具备极高画面信息密度。',
    '3. **高燃视听对比升级**：强化爆发前的蓄势静默（声音抽空 0.3s + 光线压暗）与命中瞬间的光影急剧反差、短促速度反差和环境材质反馈，极致放大国漫电影大片感。',
    '4. **台词口语化与气口打磨**：剔除文绉绉的长书面句，转为短促有力、易配音上口且带角色语言指纹的影视对白。',
  ].join('\n')
}

function buildNarrationPromoModeRules() {
  return [
    '### 【档位三：推文解说转剧 (`narration_promo`) 完整工业级三轨四闸门守则】',
    '当输入素材为“小说推文解说稿 / 讲书浓缩文案 / 第一人称网文推广稿”时，必须严格执行以下三轨分流与七条铁律：',
    '1. **三轨归宿体系（每句输入文案必须精准归属其一）**：',
    '   - 轨 A · **`dramatized_act`（正剧演绎轨）**：凡含人物交锋、激烈冲突、名场面动作、身份打脸反转的段落，彻底还原为“角色现场动作 + 真实直接对白”；',
    '   - 轨 B · **`voiceover_narration`（解说旁白轨）**：跨度时间推进、世界观速览、背景铺垫与密集信息交代，交由干脆利落的解说旁白高效推进；',
    '   - 轨 C · **`inner_monologue`（克制内心戏轨）**：仅在正剧演绎段的关键情绪转折或暗藏算计处，保留极短一句内心独白（画面人物保持闭口！），绝不滥用。',
    '2. **闸门一 · 演绎 vs 旁白逐句精准判定**：有人说话、有压迫交锋、有反转高潮的内容**必须转正剧演绎**，严禁偷懒全篇念旁白配静态图幻灯片！',
    '3. **闸门二 · 允许重构直接对白但严守事实红线**：把推文间接引语（如“长老嘲笑他经脉已废”）重构为鲜活直接台词（如“长老冷笑：经脉尽断的废人，也配登青云试剑台？”），严禁篡改原推文人物阵营、关键数值与结局事实。',
    '4. **闸门三 · 正剧段彻底根除“旁白与戏复读机病”**：只要画面与台词已经演出了动作或情绪，旁白绝对禁止再重复解说一遍！',
    '5. **闸门四 · 旁白按视觉节拍切节配专属画面**：每 15~35 字旁白必须配独立具体的新画面动作与构图变化（遵循“不同场景必拆、构图根本变化必拆、连贯动作不碎拆”三级判定），严禁 60 字旁白死挂一张呆滞静止图。',
    '6. **开头钩子保鲜 + 原文信息零丢点**：原推文开篇最炸裂的悬念钩子必须落在第 1 镜引爆；通篇核对所有人名、数字、时间节点、核心道具与伏笔因果，**一条不漏**。',
    '7. **台词之外禁用一切模糊代词 + 第一人称彻底归一（最高硬红线！）**：',
    '   - 在 `actionBeat`、`microExpressions`、`actionSummary`、`composition`、`firstFramePrompt` 等**所有非角色引号台词的画面/动作字段中**，严禁出现“他/她/它/他们/我/这人/那个少年”等模糊代词，必须一律直呼具名角色全名或 `@CHR_*` 资产编码！',
    '   - 原推文为第一人称“我”时，必须在资产清单与所有画面动作栏中将“我”彻底归一为具名主角实体（如 `陆沉` / `@CHR_LUCHEN_PROTAGONIST`），仅允许在角色引号台词与内心独白内保留“我”！',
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
    `## 【赛道专属导演指令：3D 玄幻仙侠 / 推文漫剧 (V2.0.0) · 当前模式：${meta.label} (\`${mode}\`)】`,
    `模式定义：${meta.shortDesc}。`,
    `目标画幅：\`${projectLock.aspectRatio || '9:16'}\` · 单镜硬上限：\`${projectLock.singleShotMaxSec || 5}s\` · 审批模式：\`${projectLock.approvalMode || 'auto_batch'}\`（高效批跑、零废话高信息密度、前 3 秒钩子强爆）。`,
  ]

  if (stepKey === 'step0a_script_writing' || stepKey === 'step0b_script_polish' || stepKey === 'step1_script') {
    return [
      ...header,
      modeBlock,
      buildSharedComicVisualCraftBlock(),
      mode === COMIC_ADAPT_MODES.NARRATION_PROMO
        ? '### 推文三轨输出补充要求\n每场 `scenes[]` 必须填写 `weatherAndLighting`、`trackType`（`"dramatized_act" | "voiceover_narration" | "mixed"`）、`narrationLines`（正剧段不与 `dialogueLines` 复读）与 `microExpressions`，且非台词区严格零模糊代词。'
        : '### 漫剧剧本输出补充要求\n每场 `scenes[]` 必须填写 `weatherAndLighting`、`microExpressions`、`soundDesign` 与清晰能量/动作节点，兼顾前 3 秒黄金钩子与结尾断章钩子。',
    ].join('\n')
  }

  if (stepKey === 'step2_music') {
    return [
      ...header,
      '### Step 2 玄幻仙侠 / 漫剧声景与燃点节奏规范',
      '1. 配器围绕中国古风/史诗燃向构建：低沉大鼓/战鼓 + 箫/笛/古筝冷冽音色 + 史诗交响铜管弦乐 + 现代重低音冲击（Sub-bass impact）；',
      '2. 必须设计至少 1 处“蓄势静默 0.3s → 剑鸣/雷爆音效切入 → 副歌重低音全面砸落”的高燃听觉爆点，并精确写入 `beatSegments`。',
    ].join('\n')
  }

  if (stepKey === 'step3_assets' || stepKey === 'step4_asset_prompts') {
    return [
      ...header,
      '### Step 3-4 漫剧全角色分层建档、主题色防撞与定妆规范',
      '1. 全员扫描零遗漏，按 `L1 主角/核心反派 → L2 常驻配角 → L3 功能配角` 分层排序，严格合并谐音/外号别名至 `aliases`（如“少年/外门弟子/我”归一入 `@CHR_LUCHEN_PROTAGONIST`）。',
      '2. 角色若经历战损、黑化、换装、境界突破觉醒变体，拆为独立编码但**强制共享完全一致的 `identityGroupId`**。',
      '3. 同场正反派强制 5 维视觉反差（主题色、发色发型轮廓、服装主色与领口肩线、本命武器/配饰、光影基调），外套完整穿着、零擦边违规词、零风格冲突。',
      '4. 核心本命法宝/剑匣/宗门石台等关键 `@PRP` 与 `@SCN` 写清材质光泽、能量色系与空间拓扑。',
    ].join('\n')
  }

  if (stepKey === 'step5_staging_storyboard' || stepKey === 'step6_keyframe_prompts') {
    return [
      ...header,
      mode === COMIC_ADAPT_MODES.NARRATION_PROMO
        ? '### Step 5-6 推文漫剧分镜与关键帧专项规则\n- 严格区分每镜 `trackType`（正剧演绎 vs 旁白配画 vs 内心闭口独白），旁白轨每镜必须配具体动态画面严禁呆滞静止图；\n- 所有画面与动作描述栏（台词引号之外）严禁出现“他/她/我/这人”等模糊代词，一律写具名角色或 `@CHR_*` 编码！\n- 严格落实 180° 轴线、三层景深与邻镜色温连贯。'
        : '### Step 5-6 3D 玄幻仙侠分镜与关键帧专项规则\n- 首镜 3 秒内给足低机位仰拍或极致景别反差（ELS 宏阔断崖骤切 ECU 瞳孔/剑锋）；\n- 打斗与功法对撞遵循七段式动作因果链，绝不把闪避画成命中；\n- 严格按“中文 4 字/秒 + 并发动作计 0”核算单镜时长并锁死 180° 空间站位。',
    ].join('\n')
  }

  return [
    ...header,
    '### Step 7-8 漫剧动态冲击执行与高燃成片交付要点',
    '1. Step 7 I2V 动态词必须严守“禁写长篇静态外貌”与“先接触后受力反馈”双铁律：聚焦瞳孔/呼吸微表情、剑招/肢体发力轨迹、单镜 1 个精准运镜、气浪衣袍碎石粒子惯性与能量衰减。',
    '2. Step 8 剪辑编排强调动作中点切镜（Match Cut on Action）、高燃爆发前 0.25s 音效抽空反差、原生静音保护与片尾 1.5s 悬念断点卡黑 + 追更评论引导。',
  ].join('\n')
}
