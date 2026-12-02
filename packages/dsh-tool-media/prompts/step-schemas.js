/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 Step 1 ~ Step 8 输入输出 JSON Schema 与输出前自查清单】
 * 本文件作为 Prompt 注入与 `story-contract-validator.js` 校验器的共享单一真源 (Single Source of Truth)。
 */

export const STEP_KEYS = Object.freeze([
  'step1_script',
  'step2_music',
  'step3_assets',
  'step4_asset_prompts',
  'step5_staging_storyboard',
  'step6_keyframe_prompts',
  'step7_motion_prompts',
  'step8_assembly_notes',
])

export const STEP_SCHEMAS = Object.freeze({
  step1_script: {
    id: 'step1_script',
    stepNumber: 1,
    title: 'Step 1 · 剧本策划、情绪曲线与开拍自评',
    outputKind: 'object',
    requiredFields: ['title', 'logline', 'totalTargetSec', 'emotionCurve', 'scenes', 'selfReview'],
    schemaExample: {
      title: '作品正式标题（婚礼模式含新人姓名）',
      logline: '一句话核心故事钩子与情绪闭环（婚礼模式含定情地标）',
      totalTargetSec: 30,
      emotionCurve: [
        { act: 1, beat: '第一幕关键节拍', intensity1to10: 6, summary: '本节点情绪推进简述' },
      ],
      scenes: [
        {
          sceneId: 'SC01',
          era: 'V1_ANCIENT',
          location: '具体拍摄地名',
          weatherAndLighting: '时段 + 天气 + 主光源方向与色温',
          mood: '情绪基调',
          trackType: 'dramatized_act',
          dialogueLines: ['角色名：可直接朗读的对白台词'],
          narrationLines: [],
          actionBeat: '不含模糊代词的可视化动作描述',
          estDurationSec: 10,
        },
      ],
      selfReview: {
        hookScore: 9.0,
        pacingScore: 9.0,
        visualFeasibilityScore: 9.2,
        revisions: ['已核查前3秒钩子与各场视觉可执行性'],
      },
    },
    selfCheckChecklist: [
      '是否输出严格纯 JSON 对象（无任何 Markdown 代码块以外的解释文字）？',
      'title、logline、totalTargetSec、emotionCurve、scenes、selfReview 六大顶层字段是否齐全？',
      'emotionCurve 中每项 intensity1to10 是否均为 1~10 数值且呈现合理张力起伏？',
      'scenes 中每场是否都有唯一 sceneId、具体 location、weatherAndLighting、可拍摄 actionBeat 与正数 estDurationSec？',
      '若为婚礼赛道：是否包含三世递进结构，并自然融入新郎新娘姓名与定情地标？',
      '若为推文解说漫剧（narration_promo）：非台词画面栏是否杜绝了“他/她/我”等模糊代词、且正剧段旁白未与对白动作重复？',
    ],
  },

  step2_music: {
    id: 'step2_music',
    stepNumber: 2,
    title: 'Step 2 · 音乐先行、定制歌词与 music_timing 节拍合同',
    outputKind: 'object',
    requiredFields: ['styleTags', 'bpmHint', 'durationSec', 'moodArc', 'lyricsWithSections', 'beatSegments'],
    schemaExample: {
      styleTags: 'cinematic orchestral ballad, warm piano, strings, emotional duet',
      bpmHint: 88,
      durationSec: 30,
      moodArc: '轻柔铺陈 → 渐进升温 → 副歌高光 → 温暖余韵',
      musicBrief: {
        method: 'original_song',
        genre: 'cinematic pop ballad',
        mood: 'romantic and uplifting',
        vocalStyle: 'warm male and female duet',
        instruments: ['piano', 'strings', 'light percussion'],
        targetDurationSec: 30,
      },
      rightsNote: '100% 原创定制词曲，不模仿受版权保护艺人原声，不复用现成商用旋律。',
      lyricsWithSections: '[Intro]\n...\n[Verse]\n...\n[Chorus]\n...\n[Outro]\n...',
      beatSegments: [
        { label: 'Intro', startSec: 0, endSec: 6, energy: 0.45, bpm: 88 },
        { label: 'Verse', startSec: 6, endSec: 15, energy: 0.65, bpm: 88 },
        { label: 'Chorus', startSec: 15, endSec: 25, energy: 0.95, bpm: 88 },
        { label: 'Outro', startSec: 25, endSec: 30, energy: 0.5, bpm: 88 },
      ],
    },
    selfCheckChecklist: [
      '是否输出严格纯 JSON 对象且 bpmHint 处于 40~220 合理区间？',
      'lyricsWithSections 是否包含规范段落标记（[Verse]/[Chorus] 或 [Instrumental]）？婚礼模式副歌是否自然织入新人姓名与地标？',
      'beatSegments 是否至少 2 段，且首段 startSec === 0？',
      'beatSegments 相邻两段是否首尾无缝相接（prev.endSec === next.startSec，无空洞、无重叠）？',
      'beatSegments 末段 endSec 是否与 durationSec 精准一致，且每段 energy 在 0~1 之间？',
      '若为音乐 MV 赛道：musicBrief 与 rightsNote 原创版权声明是否完整？',
    ],
  },

  step3_assets: {
    id: 'step3_assets',
    stepNumber: 3,
    title: 'Step 3 · 三类统一资产提取与跨时期变体台账',
    outputKind: 'array',
    requiredFields: ['kind', 'code', 'name', 'description'],
    schemaExample: [
      {
        kind: 'CHR',
        code: '@CHR_GROOM_V1_ANCIENT',
        name: '新郎·第一世仙侠',
        aliases: ['第一世新郎'],
        identityGroupId: 'groom_real_face',
        eraTag: 'V1_ANCIENT',
        colorSignature: '月白主调 + 青玉金纹',
        description: '月白暗纹锦绣长袍，白玉束发冠，骨相清俊温润',
        styleNotes: 'xianxia cinema aesthetics',
      },
      {
        kind: 'SCN',
        code: '@SCN_BAMBOO_PAVILION',
        name: '青竹烟雨古亭',
        aliases: [],
        identityGroupId: '',
        eraTag: 'V1_ANCIENT',
        colorSignature: '翠青 + 暖金晨雾',
        description: '晨雾缭绕的水榭古亭，四周青竹摇曳',
        styleNotes: 'jade mist, golden hour',
      },
      {
        kind: 'PRP',
        code: '@PRP_JADE_PENDANT',
        name: '三生羊脂玉佩',
        aliases: ['玉佩'],
        identityGroupId: '',
        eraTag: 'ALL',
        colorSignature: '温润羊脂白 + 红穗',
        description: '浮雕云纹羊脂白玉佩，配细红丝穗',
        styleNotes: 'macro jade texture',
      },
      {
        kind: 'AUD',
        code: '@AUD_THEME_VOCAL',
        name: '主题曲主唱音色',
        aliases: [],
        identityGroupId: '',
        eraTag: 'ALL',
        voicePreset: 'warm_duet_cinematic',
        description: '温润清澈男女对唱电影感人声',
        styleNotes: '',
      },
    ],
    selfCheckChecklist: [
      '是否返回非空纯 JSON 数组，且每项 kind 严格属于 CHR / SCN / PRP / AUD？',
      '所有 code 是否全局唯一且符合 @CHR_ / @SCN_ / @PRP_ / @AUD_ 规范命名？',
      '每个 CHR 角色资产是否都填写了非空 identityGroupId？同一人物的不同时期/服装变体是否共享完全相同的 identityGroupId？',
      '主要同场角色之间的配色（colorSignature）、服饰廓形与发型是否具备清晰视觉区分，避免撞色脸盲？',
      '角色别名是否已归并至 aliases，没有把同一人物重复建档成冲突实体？',
    ],
  },

  step4_asset_prompts: {
    id: 'step4_asset_prompts',
    stepNumber: 4,
    title: 'Step 4 · 资产定妆提示词推理（客户确认锁 ①）',
    outputKind: 'array',
    requiredFields: ['code', 'positivePrompt', 'negativePrompt', 'aspectRatio'],
    schemaExample: [
      {
        code: '@CHR_GROOM_V1_ANCIENT',
        positivePrompt: '完整6格结构化定妆正向提示词（继承全局 styleAnchor + 中性干净棚拍背景 + 材质与五官保真）',
        negativePrompt: '全局负向约束 + 雷区屏蔽（deformed fingers, watermark, text overlay, plastic face）',
        aspectRatio: '16:9',
        attachIdentityRefPhotos: true,
      },
    ],
    selfCheckChecklist: [
      '是否为 Step 3 提取出的全部视觉资产（CHR / SCN / PRP）都生成了对应条目且 code 逐一匹配？',
      '每条 positivePrompt 是否继承全局 styleAnchor.positiveTokens 并达到足够画面描写精度（非敷衍短语）？',
      'CHR 角色定妆提示词是否采用干净中性背景、正面/微侧半身无遮挡构图并标明 attachIdentityRefPhotos: true？',
      '每条 negativePrompt 是否包含畸形/水印/文字/画风漂移防雷约束？',
    ],
  },

  step5_staging_storyboard: {
    id: 'step5_staging_storyboard',
    stepNumber: 5,
    title: 'Step 5 · 场景站位蓝图 (Staging 180° 轴线) 与节拍对齐分镜表',
    outputKind: 'object',
    requiredFields: ['stagingPlans', 'shots'],
    schemaExample: {
      stagingPlans: [
        {
          sceneId: 'SC01',
          era: 'V1_ANCIENT',
          lightingDirection: '右后侧45度黄金逆光轮廓光',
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
          era: 'V1_ANCIENT',
          durationSec: 4.5,
          startSec: 0,
          endSec: 4.5,
          musicSegment: 'Intro',
          cameraAxisDeg: 30,
          shotScale: 'MLS',
          lensMm: '50mm',
          assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@SCN_BAMBOO_PAVILION', '@PRP_JADE_PENDANT'],
          cameraMotion: '缓推中景 (slow cinematic dolly-in)',
          composition: '双人中全景三分法构图，前景虚化竹叶，黄金逆光勾勒发丝',
          dialogue: '这一眼，仿佛越过千年云海。',
          actionSummary: '@CHR_GROOM_V1_ANCIENT 在画面左侧轻托 @PRP_JADE_PENDANT 递向右侧 @CHR_BRIDE_V1_ANCIENT',
          needEndFrame: false,
          useV2vRef: false,
        },
      ],
    },
    selfCheckChecklist: [
      'stagingPlans 是否覆盖了所有出场 sceneId，且每项含 lightingDirection、cameraAxisDeg 与 placements[]？',
      '同一场景相邻镜头的 cameraAxisDeg 差值是否严格小于 180°（零跳轴穿帮）？',
      '所有分镜是否满足 0 < durationSec <= projectLock.singleShotMaxSec，且已按“中文4字/秒 + 并发动作计0”精准合算？',
      '所有分镜的 assetRefs 是否均非空且使用合法 @CHR_/@SCN_/@PRP_ 编码？',
      '所有分镜的 cameraMotion 是否为明确影视运镜术语（绝不为空或敷衍）？',
      '若已有音乐 beatSegments：每镜 musicSegment 是否精准命中已定义段落？',
      '若为推文解说漫剧：actionSummary 与 composition 是否无模糊代词（他/她/我）？',
    ],
  },

  step6_keyframe_prompts: {
    id: 'step6_keyframe_prompts',
    stepNumber: 6,
    title: 'Step 6 · 分镜首尾帧静态构图提示词（客户确认锁 ②）',
    outputKind: 'array',
    requiredFields: ['shotId', 'firstFramePrompt', 'negativePrompt', 'assetRefs'],
    schemaExample: [
      {
        shotId: 'SH01',
        firstFramePrompt: '按6格骨架编写的首帧构图提示词（画风+景别焦段+Staging左右站位+表情动作+天气光影道具）',
        lastFramePrompt: '当该镜 needEndFrame=true 时必填的尾帧构图提示词，否则可为空字符串',
        negativePrompt: '全局负向约束',
        assetRefs: ['@CHR_GROOM_V1_ANCIENT', '@SCN_BAMBOO_PAVILION'],
      },
    ],
    selfCheckChecklist: [
      '是否覆盖了 Step 5 全部 shotId 且一一对应？',
      '首帧提示词是否严格落实本场 Staging 的左右站位与光线方向？',
      '所有 needEndFrame === true 的镜头，其 lastFramePrompt 是否非空且与首帧场景光影一致？',
      '每条记录的 assetRefs 是否保留完整 @资产编码？',
    ],
  },

  step7_motion_prompts: {
    id: 'step7_motion_prompts',
    stepNumber: 7,
    title: 'Step 7 · 视觉条件 I2V 视频动态提示词推理（禁写静态外貌）',
    outputKind: 'array',
    requiredFields: ['shotId', 'motionPrompt', 'cameraMotion', 'durationSec'],
    schemaExample: [
      {
        shotId: 'SH01',
        motionPrompt: '左侧人物眉眼含笑缓缓抬手递出玉佩，右侧人物微倾身体抬眸相视；镜头保持 85mm 浅景深匀速缓推（slow dolly-in）；微风拂起发丝与竹叶，逆光花瓣自右向左轻柔飘落。',
        cameraMotion: '缓推中景 (slow cinematic dolly-in)',
        durationSec: 4.5,
        useLastFrame: false,
        useV2vRef: false,
      },
    ],
    selfCheckChecklist: [
      '是否覆盖了全部 shotId，且每镜 durationSec 均 <= singleShotMaxSec？',
      '每条 motionPrompt 是否彻底杜绝了长篇静态外貌/年龄/五官/全身服饰描写（防 I2V 脸崩与画风漂移）？',
      '每条 motionPrompt 是否同时包含“主体动作/微表情演变 + 明确运镜轨迹 + 光影/衣袂/粒子物理动态”？',
      '单镜动作数量是否控制在 1~2 个自然连贯主动作以内，无超载抽搐风险？',
    ],
  },

  step8_assembly_notes: {
    id: 'step8_assembly_notes',
    stepNumber: 8,
    title: 'Step 8 · 成片时间轴粗剪编排、声画踩点与情绪复检',
    outputKind: 'object',
    requiredFields: ['pacingSummary', 'audioPolicy', 'transitions', 'editNotes'],
    schemaExample: {
      pacingSummary: '前奏慢推建立意境 → 副歌切点加速收束于高光誓言定格',
      audioPolicy: {
        nativeVideoAudio: 'drop_native_audio',
        masterLoudnessLufs: -14.0,
        bgmDuckingDb: -6,
        musicSyncNotes: 'SC02 与 SC03 切换精准对齐 Verse→Chorus 强拍点',
      },
      transitions: [
        { fromShotId: 'SH01', toShotId: 'SH02', type: 'cross_dissolve', durationSec: 0.4, beatAligned: true },
      ],
      editNotes: [
        '所有镜头首尾严丝合缝零黑帧，确保通过 ADU-P1-03 时间线预检',
        '终幕保留 1.2s 暖光定格并平滑淡出音乐余韵',
      ],
    },
    selfCheckChecklist: [
      '是否输出纯 JSON 对象，包含 pacingSummary、audioPolicy、transitions、editNotes？',
      'audioPolicy 是否明确 nativeVideoAudio（推荐 drop_native_audio 防止 AI 视频杂音污染母带）与目标响度？',
      'transitions 是否覆盖关键镜头衔接且交代转场节奏与音乐踩点关系？',
    ],
  },
})

export function formatStepSchemaPromptBlock(stepKey) {
  const schema = STEP_SCHEMAS[stepKey]
  if (!schema) return ''
  const checklist = (schema.selfCheckChecklist || []).map((line, i) => `  ${i + 1}. ${line}`).join('\n')
  return [
    `## 【当步输出 JSON 合同：${schema.title}】`,
    `- 顶层类型：严格纯 JSON **${schema.outputKind === 'array' ? '数组 (`[...]`) ' : '对象 (`{...}`)'}**`,
    `- 必填核心键：\`${schema.requiredFields.join('`, `')}\``,
    '- 标准 JSON 结构示范（字段名必须严格遵守，严禁更改键名或嵌套多余外壳）：',
    '```json',
    JSON.stringify(schema.schemaExample, null, 2),
    '```',
    '## 【输出前逐条强制自查表（任一条不满足必须自行修正后再输出）】',
    checklist,
    '## 【最终输出硬纪律】',
    '只输出最终合格的严格纯 JSON！严禁在 JSON 前后附加任何寒暄、解释、思考过程或非 JSON 文本！',
  ].join('\n')
}
