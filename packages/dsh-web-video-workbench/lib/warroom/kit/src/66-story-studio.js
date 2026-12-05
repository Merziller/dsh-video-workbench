/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 《禾杨视频工坊》V2.0.0 · 极尽详尽工业级「AI 剧本写作/六维润色 + 五道锁 + 八步制片导演舱」(66-story-studio.js)
 *
 * 特性：
 *  1. 100% 适配现役 3 套大屏皮肤（nova-deck / ink-loom / prism-lab）明暗双境，所有下拉统一采用 Panel Kit
 *     自绘主题组件 ui.select（彻底根除 Windows Chromium 深色模式下原生 select 展开白底不可见问题）；
 *  2. 彻底重构「三世情绪曲线 & 节拍张力分布」柱状图为独立三段式弹性布局，宽窄屏/长中文标签/3 皮肤 6 态 0 重叠 0 裁切；
 *  3. 完整开放 V2.0.0 双剧本工坊模式：
 *     - Step 0A AI 剧本原创写作（一句话灵感 → 前 3 秒黄金留人三重锁 + 三幕四转折 + 分场时间轴 + 结尾强留存/互动钩子）；
 *     - Step 0B AI 剧本六维外科手术级润色与多轮迭代（六维量化进度评分卡 + 修改对照 Diff + 多轮循环冲刺 ≥90 分）；
 *  4. V2.0.0 工业指令页签内置【AI 模型优先级推荐路由卡】、全 10 步胶囊快捷切换 + 主题下拉、在线编辑微调与导入导出 JSON；
 *  5. 严守 allowPaidFallback=false 防烧钱硬熔断红线 + 升级 8+ 项本地机检门禁（含 I2V 静态外貌检测与 180° 轴线防穿帮）。
 */
;(function () {
  'use strict'
  const PK = window.PK
  const registerPanel = PK && (typeof PK.panel === 'function' ? PK.panel : typeof PK.register === 'function' ? PK.register : null)
  if (!PK || !registerPanel) return

  const h = PK.h
  const ui = PK.ui
  const S = (v) => (v === undefined || v === null ? '' : String(v))

  const PIPELINE_STEPS = [
    { id: 1, code: 'S01', name: '剧本与情绪曲线', short: '剧本策划' },
    { id: 2, code: 'S02', name: '音乐先行与节拍', short: '音乐节拍' },
    { id: 3, code: 'S03', name: '三类资产与三世变体', short: '三类资产' },
    { id: 4, code: 'S04', name: '定妆锁图(客户锁①)', short: '资产锁①' },
    { id: 5, code: 'S05', name: 'Staging站位与分镜', short: '站位分镜' },
    { id: 6, code: 'S06', name: '首尾帧九宫格(锁②)', short: '关键帧②' },
    { id: 7, code: 'S07', name: '9项机检与动态词', short: '机检生片' },
    { id: 8, code: 'S08', name: '入轴与单单成本核算', short: '入轴核算' },
  ]

  const TABS = [
    { id: 'craft', num: '00A', label: '写/润剧本' },
    { id: 'lock', num: '00', label: '立项锁' },
    { id: 'script', num: '01-02', label: '剧本音乐' },
    { id: 'assets', num: '03-04', label: '资产·锁①' },
    { id: 'storyboard', num: '05-06', label: '分镜·锁②' },
    { id: 'qc', num: '07-08', label: '机检成本' },
    { id: 'prompts', num: 'V2.0', label: '工业指令' },
  ]

  const PRESET_OPTIONS = [
    { value: 'wedding_film', label: 'AI 婚礼微电影（三生三世锚点 · 三阶段客户锁）', hint: '16:9 现场大屏 + 朋友圈转发' },
    { value: 'comic_drama', label: '3D 玄幻仙侠 / 推文漫剧（3 档导演模式）', hint: '9:16 高燃爽剧 + 推文三轨四闸门' },
    { value: 'urban_suspense', label: '现代悬疑都市爽剧（冷暖电影张力 · 强反转）', hint: '9:16 智斗反转 + 可见性三角' },
    { value: 'music_mv', label: '定制音乐 MV（音乐 Brief + 节拍合同）', hint: '视听脉冲踩点 + 版权合规' },
  ]

  const CRAFT_GENRE_OPTIONS = [
    { value: 'urban_suspense', label: '现代悬疑都市爽剧（智斗反转 / 身份揭秘）' },
    { value: 'comic_drama', label: '3D 玄幻仙侠漫剧（宗门觉醒 / 剑道高燃）' },
    { value: 'wedding_film', label: '三生三世婚礼微电影（古风→民国→法式现代）' },
    { value: 'music_mv', label: '概念叙事音乐 MV（强节奏情绪视听故事）' },
  ]

  const CRAFT_PLATFORM_OPTIONS = [
    { value: 'douyin_kuaishou', label: '抖音 / 快手（极速 3 秒留人 · 高反转完播）' },
    { value: 'channels_xiaohongshu', label: '微信视频号 / 小红书（高级质感 · 二刷评论共鸣）' },
    { value: 'bilibili_youtube', label: 'B 站 / YouTube（强世界观细节 · 弹幕爆点）' },
    { value: 'wedding_bigscreen', label: '婚礼现场大屏 + 朋友圈二传（仪式泪点 + 金句转发）' },
  ]

  const CRAFT_DURATION_OPTIONS = [
    { value: '30', label: '30 秒（极速爆款切片 / 强钩子预告）' },
    { value: '60', label: '60 秒（标准 1 分钟完整黄金短片 · 推荐）' },
    { value: '90', label: '90 秒（高密度三幕反转微短剧）' },
    { value: '180', label: '180 秒（三生三世完整微电影 / 长篇精剪）' },
  ]

  const COMIC_ADAPT_MODE_OPTIONS = [
    { value: 'faithful', label: '忠于原文（高保真影视化转译 · 零魔改）' },
    { value: 'moderate', label: '适度改编（黄金钩子 + 画面感与高燃爽点增强）' },
    { value: 'narration_promo', label: '推文解说转剧（演绎/旁白三轨四闸门 · 台词外禁代词）' },
  ]

  const LLM_EXEC_MODE_OPTIONS = [
    { value: 'auto', label: '自动真大模型（优先本机 Magpie :3425，离线标注草稿）' },
    { value: 'real_llm', label: '严格真大模型 + 自动返修（Magpie 离线硬熔断不静默扣费）' },
    { value: 'offline_fallback', label: '显式离线确定性草稿（0 网络 / 0 费用快速预演）' },
  ]

  const PROMPT_STEP_OPTIONS = [
    { value: 'step0a_script_writing', short: 'S0A 写剧本', group: '剧本工坊', label: 'Step 0A · AI 剧本原创写作（前3秒黄金钩子 + 结尾强钩子）', hint: '一句话灵感 → 完整可拍工业剧本' },
    { value: 'step0b_script_polish', short: 'S0B 润色', group: '剧本工坊', label: 'Step 0B · AI 剧本六维外科手术级润色与多轮迭代', hint: '去AI味 + Show Dont Tell + Diff 达标 ≥90分' },
    { value: 'step1_script', short: 'S01 拆解', group: '八步制片', label: 'Step 1 · 剧作架构拆解与情绪曲线精算', hint: '四大主赛道 + 首尾双钩子自评' },
    { value: 'step2_music', short: 'S02 音乐', group: '八步制片', label: 'Step 2 · 音乐先行、声景分层与 music_timing 节拍合同', hint: '零断档节拍表 + 原创版权边界' },
    { value: 'step3_assets', short: 'S03 资产', group: '八步制片', label: 'Step 3 · 全域三类统一资产深度提取（DNA/拓扑/材质）', hint: 'L1-L3分层 + 5维防撞色 + identityGroupId' },
    { value: 'step4_asset_prompts', short: 'S04 定妆①', group: '八步制片', label: 'Step 4 · 资产定妆三视图 / 多角度设定图提示词【锁 ①】', hint: '中英双语 6格骨架 + 生物歧义防雷' },
    { value: 'step5_staging_storyboard', short: 'S05 分镜', group: '八步制片', label: 'Step 5 · 180° 空间站位调度 Staging + 可见性三角分镜表', hint: '4字/秒并发计0 + 道具正反面逻辑' },
    { value: 'step6_keyframe_prompts', short: 'S06 关键帧②', group: '八步制片', label: 'Step 6 · 分镜首尾关键帧构图提示词【锁 ②】', hint: '强制 @资产锚点 + 三层景深色温连贯' },
    { value: 'step7_motion_prompts', short: 'S07 动态词', group: '八步制片', label: 'Step 7 · 视觉条件 I2V/首尾帧/V2V 动态提示词（7引擎适配）', hint: '禁写静态外貌 + 打斗动力学 + 微表情' },
    { value: 'step8_assembly_notes', short: 'S08 交付', group: '八步制片', label: 'Step 8 · 成片入轴、J/L-Cut 声画节奏与单单成本核算', hint: '母带 -14 LUFS + 安全区字幕 + 账本' },
  ]

  const ENGINE_OPTIONS = [
    { value: 'seedance', label: 'Seedance 2.0/2.5（音画同出 4~15s + 多图参考 + 首尾帧 + V2V）', maxSec: 15, v2v: true, nativeAudio: true },
    { value: 'kling', label: '可灵 Kling 2.6 Audio（音画同出 sound=on + 首尾帧 + 精密运镜）', maxSec: 10, v2v: true, nativeAudio: true },
    { value: 'hailuo', label: '海螺 Hailuo（纯图生视频 I2V，高质感材质光影）', maxSec: 6, v2v: false, nativeAudio: false },
    { value: 'vidu', label: 'Vidu（多主体一致性 + 首尾帧动漫/国漫流畅动态）', maxSec: 8, v2v: false, nativeAudio: false },
    { value: 'sora', label: 'OpenAI Sora 2（音画同出 + 15s 连续物理世界）', maxSec: 15, v2v: false, nativeAudio: true },
    { value: 'veo', label: 'Google Veo 3 / 3.1（原生音画同步 + 电影散文光影）', maxSec: 8, v2v: false, nativeAudio: true },
    { value: 'grok_video', label: 'Grok Imagine Video 1.5（Tokenshop 实测直通视频）', maxSec: 6, v2v: false, nativeAudio: false },
    { value: 'runway', label: 'Runway Gen（支持 V2V 风格迁移）', maxSec: 10, v2v: true, nativeAudio: false },
    { value: 'custom_http', label: '自定义兼容网关（Tokenshop / New API / 第三方）', maxSec: 15, v2v: true, nativeAudio: true },
  ]

  const STYLE_OPTIONS = [
    { id: 'donghua_3d', label: '国漫 3D 玄幻仙侠电影光影', pos: 'Chinese 3D donghua CGI cinema look, refined skin subsurface scattering, volumetric cinematic rim lighting, silky fabric physics, 8k film grain', neg: 'flat 2d sticker, distorted fingers, extra limbs, watermark, text overlay, plastic mannequin face' },
    { id: 'xianxia_cinema', label: '仙侠古风实拍电影质感', pos: 'epic xianxia cinema photography, flowing silk hanfu, misty bamboo courtyard, golden hour backlit petals, anamorphic lens flare', neg: 'modern artifacts, plastic skin, watermark, bad anatomy, subtitles' },
    { id: 'republic_film', label: '民国胶片暖棕纪实', pos: '1930s republic era 35mm film grain, warm tungsten lantern glow, rain-slicked cobblestone reflections, silk qipao and tailored wool coat', neg: 'neon cyber, modern clothing, blurry face, watermark' },
    { id: 'french_wedding', label: '法式庄园高定婚纱光影', pos: 'French manor wedding cinema, ivory organza veil, satin gown and bespoke tuxedo, soft sunlit bokeh, editorial 50mm portrait', neg: 'harsh flash, messy crowd, distorted eyes, watermark, text' },
    { id: 'urban_noir_cinema', label: '现代都市悬疑冷暖电影质感', pos: 'modern neo-noir urban cinema photography, 35mm anamorphic film grain, rain-streaked glass reflections, teal-and-amber dramatic Rembrandt lighting', neg: 'cartoon anime, cheap flat lighting, plastic skin, watermark, text overlay' },
    { id: 'cel_anime', label: '精品赛璐璐动态漫剧', pos: 'high-budget theatrical cel-shaded anime keyframe, crisp lineart, dramatic rim highlight, expressive gradient eyes, clean layered background painting', neg: '3d render noise, muddy colors, extra limbs, watermark, text bubble' },
  ]

  const ASPECT_OPTIONS = [
    { value: '16:9', label: '16:9 横屏电影 / 婚礼大屏' },
    { value: '9:16', label: '9:16 竖屏抖音 / 快手 / 视频号' },
    { value: '3:4', label: '3:4 小红书封面 / 信息流' },
  ]

  const AUDIO_VISUAL_MODE_OPTIONS = [
    {
      value: 'native_audio_video',
      badge: '首推 · 4~15s 音画同出',
      label: '音画同出（Seedance 2.0 推荐）',
      desc: '开启 generate_audio 原生生成人物嘶吼对白、自然口型与刀剑/警报/炮火/快门物理音效，自动跳过外部 TTS/MuseTalk，仅与高燃 BGM 副歌做智能闪避混音 + 电影章节花字。',
      warn: '',
    },
    {
      value: 'narration_beatcut',
      badge: '无原生音轨首选',
      label: '高燃旁白解说',
      desc: '单一锁定纯净高质量中文旁白声纹（默认阻断异人 emoRefAudio 串音，语速钳制 0.94x~1.08x）+ 画面闭口零张嘴 + 1.5s–3.5s 强拍快切。',
      warn: '',
    },
    {
      value: 'dialogue_lipsync',
      badge: '实验性 · 含防呆警示',
      label: '本机口型实验',
      desc: '多角色声纹合同 + 本机 MuseTalk 局部口型同步（严限近景/特写正脸或半侧脸镜头）。',
      warn: '⚠️ 防呆警示：对动态长镜头易出现机械连续动嘴或不自然穿帮，强对白大片请优先切换「音画同出（Seedance 2.0 推荐）」模式！',
    },
  ]

  function getAvModeLabel(mode) {
    if (mode === 'native_audio_video') return '音画同出（Seedance 2.0 推荐）'
    if (mode === 'dialogue_lipsync') return '本机口型实验（MuseTalk）'
    return '高燃旁白解说'
  }

  const VOICE_ENGINE_OPTIONS = [
    { value: 'indextts25', label: 'IndexTTS-2.5（本机 0 元首选 · 音色情感解耦 + 情感参考 + 精准控时）' },
    { value: 'cosyvoice2', label: 'CosyVoice 2（本机 0 元备选 · 自然中文韵律 + 细粒度语气）' },
    { value: 'gpt-sovits', label: 'GPT-SoVITS（本机 0 元备选 · 短样本个性化角色音色克隆）' },
    { value: 'doubao', label: '豆包语音 / 火山引擎（商用短剧顶流 API）' },
    { value: 'minimax-speech', label: 'MiniMax Speech-02-HD（商用高质感电影配音 API）' },
    { value: 'fish-audio', label: 'Fish Audio（商用零样本高表现力克隆 API）' },
    { value: 'edge-tts', label: 'Edge-TTS（仅无本机 GPU 时离线兜底 · IndexTTS 可用时禁静默降级）' },
  ]

  const VOICE_EMOTION_OPTIONS = [
    { value: 'tender', label: 'tender · 温柔深情' },
    { value: 'joy', label: 'joy · 欢喜高光' },
    { value: 'intense', label: 'intense · 高燃激昂' },
    { value: 'sorrow', label: 'sorrow · 哽咽悲切' },
    { value: 'whisper', label: 'whisper · 轻声耳语' },
    { value: 'neutral', label: 'neutral · 沉稳叙述' },
  ]

  const FORBIDDEN_LIPSYNC_VISUAL_RE = /(?:大远景|远景|全景|航拍|背影|背面|后脑勺|剪影|遮脸|面纱遮面|纯空镜|道具特写)/

  const STATIC_BLOAT_RE =
    /(?:\d{2}岁|鹅蛋脸|瓜子脸|大眼睛|黑发如瀑|身穿.{0,12}(?:汉服|长袍|旗袍|礼服|婚纱|风衣)|头戴.{0,8}(?:玉冠|发冠|步摇|头纱))/g

  function renderThemeSelect({ value, options, onChange, aria, searchable }) {
    if (ui && typeof ui.select === 'function') {
      return ui.select({
        value,
        options,
        onChange,
        aria: aria || '选项选择',
        searchable: searchable !== undefined ? searchable : options.length > 10,
      })
    }
    return h('select', {
      class: 'pk-ss-select',
      value,
      onChange: (e) => onChange && onChange(e.target.value),
    }, options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)))
  }

  function createInitialState() {
    return {
      tab: 'lock',
      activeStep: 1,
      busy: false,
      allowPaidFallback: false,
      craft: {
        mode: 'write', // 'write' | 'polish'
        idea: '雨夜顶层会议室，被当成背锅小职员的主角面对强压解约协议不慌不忙，翻出协议背面与停在 23:47 的旧怀表瞬间反杀，但走出电梯手机弹出的匿名照片牵出更大黑手。',
        genre: 'urban_suspense',
        targetPlatform: 'douyin_kuaishou',
        totalTargetSec: '60',
        toneAndStyle: '电影感冷暖对冲光影 · 克制微表情 · 高智商强反转',
        rawScriptText: '',
        polishGoals: '强化前3秒黄金完播钩子、彻底去AI味并改写抽象心理词、校准情绪波浪、增强结尾二刷伏笔与评论互动锚点',
        draft: null,
        polishReport: null,
        polishHistory: [],
      },
      lock: {
        preset: 'wedding_film',
        adaptMode: 'moderate',
        storySource: 'couple_questionnaire',
        targetVideoEngine: 'seedance',
        audioVisualMode: 'native_audio_video',
        voiceEngine: 'indextts25',
        beatCutEnabled: false,
        beatCutMinSec: 1.5,
        beatCutMaxSec: 3.5,
        aspectRatio: '16:9',
        styleId: 'donghua_3d',
        positiveTokens: STYLE_OPTIONS[0].pos,
        negativeTokens: STYLE_OPTIONS[0].neg,
        colorPalette: '暖琥珀天光 + 翡翠微光对比',
        approvalMode: 'three_stage_customer_lock',
        singleShotMaxSec: 15,
      },
      voiceCasting: [
        {
          code: '@AUD_NARRATOR',
          label: '主情感旁白声纹',
          role: 'narrator',
          engine: 'indextts25',
          voiceId: 'warm_narrator_cn',
          voiceRefAudio: '',
          defaultEmotion: 'tender',
          defaultEmoAlpha: 0.68,
        },
        {
          code: '@AUD_GROOM',
          label: '新郎对白声纹锁',
          role: 'character',
          engine: 'indextts25',
          voiceId: 'groom_warm_male',
          voiceRefAudio: '',
          defaultEmotion: 'tender',
          defaultEmoAlpha: 0.72,
        },
        {
          code: '@AUD_BRIDE',
          label: '新娘对白声纹锁',
          role: 'character',
          engine: 'indextts25',
          voiceId: 'bride_clear_female',
          voiceRefAudio: '',
          defaultEmotion: 'joy',
          defaultEmoAlpha: 0.7,
        },
      ],
      beatCutSummary: null,
      voiceTracks: [],
      lipsyncClips: [],
      renderedVideoPath: '',
      llmStrategy: 'auto',
      executionMode: 'offline_fallback',
      lastStepExecution: null,
      executionTrace: [],
      promptViewer: {
        step: 'step0a_script_writing',
        loading: false,
        editMode: false,
        charCount: 0,
        text: '',
        customOverrides: {},
        error: '',
      },
      questionnaire: {
        groomName: '新郎（待填）',
        brideName: '新娘（待填）',
        landmark: '西湖断桥 / 绍兴柯桥古镇',
        vow: '跨越三世山海，只为在今朝执手并肩',
        musicMood: '温暖古风弦乐渐进至现代交响高潮',
      },
      openingHookPreview: null,
      endingHookPreview: null,
      emotionCurve: [
        { act: '第一世', beat: '古风初遇', intensity: 5 },
        { act: '第一世', beat: '玉佩定盟', intensity: 7 },
        { act: '第二世', beat: '民国雨巷重逢', intensity: 6 },
        { act: '第二世', beat: '书信诀别', intensity: 9 },
        { act: '第三世', beat: '现世转角相遇', intensity: 7 },
        { act: '终章', beat: '婚礼誓言定情', intensity: 10 },
      ],
      locks: {
        assetLookLocked: false,
        keyframeLocked: false,
      },
      assets: [
        { ref: '@CHR_GROOM_V1_ANCIENT', kind: 'CHR', era: '第一世·仙侠', identityGroupId: 'ID_GROOM', refPhotos: 3, status: '待定妆锁图', retentionDays: 30 },
        { ref: '@CHR_GROOM_V2_REPUBLIC', kind: 'CHR', era: '第二世·民国', identityGroupId: 'ID_GROOM', refPhotos: 3, status: '共享正脸锚点', retentionDays: 30 },
        { ref: '@CHR_GROOM_V3_MODERN', kind: 'CHR', era: '第三世·现代', identityGroupId: 'ID_GROOM', refPhotos: 3, status: '共享正脸锚点', retentionDays: 30 },
        { ref: '@CHR_BRIDE_V1_ANCIENT', kind: 'CHR', era: '第一世·仙侠', identityGroupId: 'ID_BRIDE', refPhotos: 3, status: '待定妆锁图', retentionDays: 30 },
        { ref: '@SCN_MANOR_HALL', kind: 'SCN', era: '第三世·现代', identityGroupId: 'SCN_01', refPhotos: 1, status: '空间锚点就绪', retentionDays: 0 },
        { ref: '@PRP_JADE_PENDANT', kind: 'PRP', era: '跨三世信物', identityGroupId: 'PRP_01', refPhotos: 1, status: '信物锚点就绪', retentionDays: 0 },
        { ref: '@AUD_CUSTOM_SONG', kind: 'AUD', era: '全片配乐', identityGroupId: 'AUD_01', refPhotos: 1, status: '待节拍提取', retentionDays: 0 },
      ],
      shots: [
        {
          id: 'SH01',
          sceneId: 'SC01',
          durationSec: 2.4,
          axisDeg: 35,
          left: '@CHR_GROOM_V1_ANCIENT (面右)',
          center: '@PRP_JADE_PENDANT',
          right: '@CHR_BRIDE_V1_ANCIENT (面左)',
          motion: '强拍缓推中近景，微风拂起云袖与落花，二人目光交汇轻笑（闭口零张嘴）',
          dialogue: '跨越三生烟火，我在千年之前就已认出你。',
          speakerAssetRef: '@AUD_NARRATOR',
          emotion: 'tender',
          emoAlpha: 0.68,
          lipSyncMode: 'closed_mouth_narration',
          shotScale: 'MCU',
          faceFraming: 'front_mcu',
          refs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@PRP_JADE_PENDANT'],
          useV2V: false,
        },
        {
          id: 'SH02',
          sceneId: 'SC02',
          durationSec: 2.8,
          axisDeg: 45,
          left: '@CHR_GROOM_V3_MODERN (面右)',
          center: '@SCN_MANOR_HALL',
          right: '@CHR_BRIDE_V3_MODERN (面左)',
          motion: '同侧轻弧环绕近景，阳光透过落地窗洒在白纱边缘，轻执双手四目相对',
          dialogue: '这一生，换我牵紧你的手。',
          speakerAssetRef: '@AUD_GROOM',
          emotion: 'joy',
          emoAlpha: 0.75,
          lipSyncMode: 'closed_mouth_narration',
          shotScale: 'CU',
          faceFraming: 'three_quarter_cu',
          refs: ['@CHR_GROOM_V3_MODERN', '@SCN_MANOR_HALL'],
          useV2V: false,
        },
      ],
      qcReport: null,
      preflightReport: {
        fps: 30,
        status: 'ready',
        checkedRules: 8,
        errors: 0,
        warnings: 0,
        duplicateClusters: 0,
        summary: '时间线预检待运行（8 项规则：首尾相接零误报、真实重叠/越界硬拦、64-bit dHash 画面聚类）',
      },
      costSummary: {
        totalYuan: 0,
        breakdown: [
          { item: '本地免费剧本写作/六维润色/Staging/9项机检（Magpie :3425）', yuan: 0 },
          { item: '定妆与关键帧锁图（待用户确认估算后执行）', yuan: 0 },
          { item: '视频生成 I2V（通过本地机检后按实计费）', yuan: 0 },
        ],
      },
    }
  }

  /* ------------------------------------------------------------------ V2.1 11 项本地机检门禁（含声纹锁与 MuseTalk 口型构图） */
  function evaluateLocalQc(L) {
    const issues = []
    const eng = ENGINE_OPTIONS.find((e) => e.value === L.lock.targetVideoEngine) || ENGINE_OPTIONS[0]
    const prevAxisByScene = {}
    const isNativeAvMode = L.lock.audioVisualMode === 'native_audio_video'
    const isDialogueMode = L.lock.audioVisualMode === 'dialogue_lipsync'
    const castByCode = {}
    for (const vc of L.voiceCasting || []) {
      const key = S(vc.code).trim().toUpperCase()
      if (key) {
        castByCode[key] = {
          ...vc,
          locked: Boolean(S(vc.voiceRefAudio).trim() || S(vc.voiceId).trim()),
        }
      }
    }

    if (isNativeAvMode && !eng.nativeAudio) {
      issues.push({
        code: 'QC_NATIVE_AUDIO_ENGINE_WARNING',
        level: 'warn',
        msg: `当前为音画同出模式，但所选引擎 ${eng.value} 不支持原生音轨，建议切换 Seedance 2.0/2.5、可灵 2.6 Audio、Veo 3 或 Sora 2`,
      })
    }
    if (isDialogueMode) {
      issues.push({
        code: 'QC_LIPSYNC_ADVISORY',
        level: 'warn',
        msg: '防呆警示：本机 MuseTalk 口型实验对动态长镜头易出现机械连续动嘴，强对白大片请优先切换「音画同出（Seedance 2.0 推荐）」！',
      })
    }

    for (const sh of L.shots) {
      if (!Array.isArray(sh.refs) || sh.refs.length === 0) {
        issues.push({ code: 'QC_MISSING_ASSET_REF', level: 'error', msg: `${sh.id} 缺少 @CHR/@SCN/@PRP 资产引用标签` })
      }
      if (Number(sh.durationSec) > Number(L.lock.singleShotMaxSec || eng.maxSec)) {
        issues.push({ code: 'QC_DURATION_EXCEEDS_ENGINE', level: 'error', msg: `${sh.id} 时长 ${sh.durationSec}s 超过上限 ${L.lock.singleShotMaxSec}s` })
      }
      if (!S(sh.motion).trim() || S(sh.motion).trim().length < 6) {
        issues.push({ code: 'QC_MISSING_CAMERA_MOTION', level: 'error', msg: `${sh.id} 缺少运镜指令或动态动作描述` })
      } else {
        const staticHits = S(sh.motion).match(STATIC_BLOAT_RE) || []
        if (staticHits.length >= 3) {
          issues.push({ code: 'QC_I2V_STATIC_APPEARANCE_BLOAT', level: 'error', msg: `${sh.id} 动态词违规堆砌 ${staticHits.length} 处静态外貌描写，易引发 I2V 换脸漂移` })
        }
      }
      if (sh.useV2V && !eng.v2v) {
        issues.push({ code: 'QC_UNSUPPORTED_V2V_ENGINE', level: 'error', msg: `${sh.id} 启用了 V2V，但目标引擎 ${eng.value} 不支持参考视频` })
      }
      if (sh.sceneId && Number.isFinite(Number(sh.axisDeg))) {
        const ax = Number(sh.axisDeg)
        if (prevAxisByScene[sh.sceneId] !== undefined) {
          const diff = Math.abs((((ax - prevAxisByScene[sh.sceneId]) % 360) + 540) % 360 - 180)
          if (diff >= 180) {
            issues.push({ code: 'QC_STAGING_AXIS_VIOLATION', level: 'error', msg: `${sh.id}（${sh.sceneId}）轴线跳变 ${diff}° 越过 180° 轴线` })
          }
        }
        prevAxisByScene[sh.sceneId] = ax
      }

      if (!isNativeAvMode) {
        // 规则 10：角色/旁白声纹锁定合同检查 (QC_VOICE_CASTING_UNBOUND)
        const spoken = S(sh.dialogue).trim()
        const spkCode = S(sh.speakerAssetRef || (isDialogueMode ? '' : '@AUD_NARRATOR')).trim().toUpperCase()
        if (spoken || spkCode) {
          const cast = spkCode ? castByCode[spkCode] : null
          if (!cast || !cast.locked) {
            issues.push({
              code: 'QC_VOICE_CASTING_UNBOUND',
              level: 'error',
              msg: `${sh.id} 含台词/旁白（${spkCode || '未指派说话人'}），但未在角色声纹锁定合同绑定 voiceId / voiceRefAudio`,
            })
          }
        }

        // 规则 11：模式 B MuseTalk 口型镜景别与正脸构图检查 (QC_LIPSYNC_FACE_CHECK)
        const needLipsync = (isDialogueMode && Boolean(spoken) && sh.lipSyncMode !== 'none') || sh.lipSyncMode === 'musetalk_lipsync'
        if (needLipsync) {
          const sc = S(sh.shotScale).trim().toUpperCase()
          const ff = S(sh.faceFraming).trim().toLowerCase()
          const comp = `${S(sh.motion)} ${S(sh.composition)}`
          const badScale = ['ELS', 'LS', 'FS', 'MLS', 'INSERT'].includes(sc)
          const badVis = FORBIDDEN_LIPSYNC_VISUAL_RE.test(comp)
          const okFace = ['MCU', 'CU', 'ECU', 'MS'].includes(sc) || ['front_mcu', 'three_quarter_cu', 'front', 'three_quarter'].includes(ff)
          if (badScale || badVis || !okFace) {
            issues.push({
              code: 'QC_LIPSYNC_FACE_CHECK',
              level: 'error',
              msg: `${sh.id} 为本机口型实验镜，但景别/朝向 (${sc || '未标'}/${ff || '未标'}) 非近景/特写正脸或半侧脸，易导致 MuseTalk 口型失败`,
            })
          }
        }
      }
    }

    if (L.lock.approvalMode === 'three_stage_customer_lock' && (!L.locks.assetLookLocked || !L.locks.keyframeLocked)) {
      issues.push({
        code: 'QC_LOCK_BYPASSED',
        level: 'error',
        msg: '三阶段客户确认锁模式下，必须先完成【资产定妆锁 ①】与【关键帧九宫格锁 ②】方可发起付费生片',
      })
    }

    if (!L.openingHookPreview || !L.endingHookPreview) {
      issues.push({
        code: 'QC_HOOK_ADVISORY',
        level: 'ok',
        msg: '提示：可前往「00A-B AI 写剧本与润色」生成并锁定前 3 秒黄金钩子与结尾强留存钩子',
      })
    }

    if (L.allowPaidFallback !== true) {
      issues.push({
        code: 'QC_PAID_FALLBACK_GUARD_ON',
        level: 'ok',
        msg: '防烧钱硬熔断已开启（allowPaidFallback = false），免费 Magpie 生图 + 0 元 IndexTTS-2.5 绝不静默切付费',
      })
    }

    const errorCount = issues.filter((i) => i.level === 'error').length
    return {
      ok: errorCount === 0,
      errorCount,
      checkedRuleCount: 11,
      checkedAt: new Date().toLocaleTimeString(),
      issues,
    }
  }

  /* ------------------------------------------------------------------ 60fps 三皮肤琉璃光学流水线舞台 */
  function parseColorRgb(raw) {
    const s = String(raw || '').trim().toLowerCase()
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s)
    if (hex) {
      const v = hex[1]
      if (v.length === 3) {
        return [parseInt(v[0] + v[0], 16), parseInt(v[1] + v[1], 16), parseInt(v[2] + v[2], 16)]
      }
      return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]
    }
    const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/.exec(s)
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]
    return null
  }

  function isLightColor(raw) {
    const rgb = parseColorRgb(raw)
    if (rgb) {
      const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255
      return lum > 0.52
    }
    const s = String(raw || '').trim().toLowerCase()
    return s.startsWith('#f') || s.startsWith('#e') || s.startsWith('#d')
  }

  function resolveVarExpr(cs, raw, depth = 0) {
    let s = String(raw || '').trim()
    if (!s || depth > 5 || !s.includes('var(')) return s
    return s.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]+))?\)/g, (_, name, fb) => {
      const v = (cs.getPropertyValue(name) || '').trim()
      return resolveVarExpr(cs, v || (fb ? fb.trim() : ''), depth + 1)
    })
  }

  function readSkinPalette(el) {
    const cs = getComputedStyle(el || document.documentElement)
    const pick = (name, fb) => {
      const resolved = resolveVarExpr(cs, cs.getPropertyValue(name))
      return resolved && !resolved.includes('var(') ? resolved : fb
    }
    const bg = pick('--pk-bg', '#10141f')
    const isLight = isLightColor(bg)
    return {
      isLight,
      bg,
      bg2: pick('--pk-bg2', '#161c2b'),
      bg3: pick('--pk-bg3', '#1e2638'),
      ink: pick('--pk-ink', '#e9eefb'),
      ink2: pick('--pk-ink2', '#b2bdd6'),
      acc: pick('--pk-acc', '#3be7ff'),
      ok: pick('--pk-ok', '#34d399'),
      warn: pick('--pk-warn', '#f5b942'),
      line: pick('--pk-line', 'rgba(255,255,255,0.14)'),
    }
  }

  function startStageLoop(ctx, canvas) {
    const L = ctx.local
    if (L._rafId) cancelAnimationFrame(L._rafId)
    L._stageCv = canvas
    const orbs = Array.from({ length: 7 }, (_, i) => ({
      seg: i,
      u: (i * 0.23) % 1,
      speed: 0.28 + (i % 3) * 0.08,
    }))
    let lastTs = performance.now()
    let simT = 0

    function frame(now) {
      if (!canvas.isConnected || document.hidden) {
        L._rafId = 0
        return
      }
      const ts = Number.isFinite(now) ? now : performance.now()
      const dt = Math.max(0, Math.min(0.05, (ts - lastTs) / 1000))
      lastTs = ts
      simT += dt

      const W = canvas.clientWidth || 720
      const H = canvas.clientHeight || 154
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const pw = Math.round(W * dpr)
      const ph = Math.round(H * dpr)
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw
        canvas.height = ph
      }

      const c = canvas.getContext('2d')
      c.setTransform(dpr, 0, 0, dpr, 0, 0)
      const pal = readSkinPalette(canvas)

      const bgGrad = c.createLinearGradient(0, 0, W, H)
      bgGrad.addColorStop(0, pal.bg)
      bgGrad.addColorStop(0.55, pal.bg2)
      bgGrad.addColorStop(1, pal.bg3)
      c.fillStyle = bgGrad
      c.fillRect(0, 0, W, H)

      c.save()
      c.globalAlpha = pal.isLight ? 0.08 : 0.11
      const sheenX = ((simT * 28) % (W + 240)) - 120
      const shGrad = c.createLinearGradient(sheenX - 60, 0, sheenX + 60, H)
      shGrad.addColorStop(0, 'transparent')
      shGrad.addColorStop(0.5, pal.acc)
      shGrad.addColorStop(1, 'transparent')
      c.fillStyle = shGrad
      c.beginPath()
      c.moveTo(sheenX - 50, 0)
      c.lineTo(sheenX + 55, 0)
      c.lineTo(sheenX - 15, H)
      c.lineTo(sheenX - 120, H)
      c.closePath()
      c.fill()
      c.restore()

      const padX = Math.max(48, W * 0.065)
      const span = (W - padX * 2) / 7
      const cy = H * 0.56
      const xs = PIPELINE_STEPS.map((_, i) => padX + i * span)

      for (let i = 0; i < 7; i++) {
        const doneSeg = i + 1 < L.activeStep
        c.save()
        c.beginPath()
        c.moveTo(xs[i] + 22, cy)
        c.lineTo(xs[i + 1] - 22, cy)
        c.strokeStyle = doneSeg ? pal.ok : pal.line
        c.lineWidth = doneSeg ? 2.4 : 1.3
        c.stroke()
        c.restore()
      }

      const actIdx = Math.max(0, Math.min(7, (L.activeStep || 1) - 1))
      const breath = (simT * 0.55) % 1
      c.save()
      c.beginPath()
      c.arc(xs[actIdx], cy, 18 + breath * 26, 0, Math.PI * 2)
      c.strokeStyle = pal.acc
      c.globalAlpha = (1 - breath) * 0.52
      c.lineWidth = 1.6
      c.stroke()
      c.restore()

      for (const orb of orbs) {
        orb.u = (orb.u + dt * orb.speed) % 1
        const x0 = xs[orb.seg] + 20
        const x1 = xs[orb.seg + 1] - 20
        const ox = x0 + (x1 - x0) * orb.u
        const oy = cy + Math.sin(orb.u * Math.PI) * (orb.seg % 2 === 0 ? -5 : 5)
        c.save()
        c.beginPath()
        c.arc(ox, oy, 2.6, 0, Math.PI * 2)
        c.fillStyle = orb.seg < actIdx ? pal.ok : pal.acc
        c.globalAlpha = 0.85
        c.fill()
        c.restore()
      }

      const nw = Math.min(82, Math.max(58, span * 0.8))
      const nh = 48
      PIPELINE_STEPS.forEach((st, idx) => {
        const stepNo = idx + 1
        const x = xs[idx] - nw / 2
        const y = cy - nh / 2
        const isDone = stepNo < L.activeStep
        const isCur = stepNo === L.activeStep
        const isLockStep = stepNo === 4 || stepNo === 6
        const locked = (stepNo === 4 && L.locks.assetLookLocked) || (stepNo === 6 && L.locks.keyframeLocked)
        const accent = isDone || locked ? pal.ok : isCur ? pal.acc : isLockStep ? pal.warn : pal.ink2

        c.save()
        c.beginPath()
        c.roundRect(x, y, nw, nh, 8)
        c.fillStyle = pal.bg
        c.fill()
        c.fillStyle = pal.bg2
        c.fill()
        c.strokeStyle = accent
        c.lineWidth = isCur ? 1.8 : 1.0
        c.globalAlpha = isCur ? 0.95 : 0.55
        c.stroke()
        c.globalAlpha = 1

        c.fillStyle = accent
        c.font = '700 8.5px Consolas, monospace'
        c.textAlign = 'center'
        c.fillText(st.code, xs[idx], y + 14)

        c.fillStyle = pal.ink
        c.font = '700 10px "Microsoft YaHei UI", sans-serif'
        c.fillText(st.short, xs[idx], y + 30)

        c.fillStyle = accent
        c.font = '600 8.5px "Microsoft YaHei UI", sans-serif'
        c.fillText(locked ? '已锁图' : isDone ? '已完成' : isCur ? '进行中' : isLockStep ? '客户锁' : '待执行', xs[idx], y + 42)
        c.restore()
      })

      c.save()
      c.fillStyle = pal.ink2
      c.font = '700 9.5px Consolas, "Microsoft YaHei UI", monospace'
      c.textAlign = 'left'
      const hudAvTag =
        L.lock.audioVisualMode === 'native_audio_video'
          ? 'MODE_S_NATIVE_AV'
          : L.lock.audioVisualMode === 'dialogue_lipsync'
            ? 'MODE_B_LIPSYNC'
            : 'MODE_A_BEATCUT'
      c.fillText(
        `HEYANG STORY STUDIO V2.1 · PRESET=${L.lock.preset.toUpperCase()} · AV=${hudAvTag} · ENGINE=${S(L.lock.targetVideoEngine || 'seedance').toUpperCase()}`,
        12,
        16
      )
      c.restore()

      L._rafId = requestAnimationFrame(frame)
    }

    frame(performance.now())
  }

  /* ------------------------------------------------------------------ 交互动作（直连 :4399 /api/opc/story-pipeline + 离线洁净室兜底） */
  const STEP_ACTION_MAP = {
    0: 'init_lock',
    1: 'gen_script',
    2: 'gen_music',
    3: 'extract_assets',
    4: 'gen_asset_images',
    5: 'gen_staging_storyboard',
    6: 'gen_keyframes',
    7: 'run_preflight_qc',
    8: 'gen_videos_to_timeline',
  }

  function buildStoryPipelinePayload(L, extraPayload = {}) {
    const llmFlags =
      L.llmStrategy === 'offline_fallback'
        ? { useLlm: false, offlineDeterministic: true }
        : L.llmStrategy === 'real_llm'
          ? { useLlm: true, offlineDeterministic: false }
          : {}
    return {
      preset: L.lock.preset,
      adaptMode: L.lock.adaptMode || 'moderate',
      storySource: L.lock.storySource,
      targetVideoEngine: L.lock.targetVideoEngine,
      audioVisualMode: L.lock.audioVisualMode || 'narration_beatcut',
      voiceEngine: L.lock.voiceEngine || 'indextts25',
      beatCutPacing: {
        enabled: L.lock.beatCutEnabled !== false,
        minShotSec: Number(L.lock.beatCutMinSec || 1.5),
        maxShotSec: Number(L.lock.beatCutMaxSec || 3.5),
      },
      voiceCasting: Array.isArray(L.voiceCasting) ? L.voiceCasting : [],
      aspectRatio: L.lock.aspectRatio,
      styleAnchorId: L.lock.styleId,
      customStyleAnchor: {
        id: L.lock.styleId,
        positiveTokens: L.lock.positiveTokens,
        negativeTokens: L.lock.negativeTokens,
        colorPalette: L.lock.colorPalette,
      },
      approvalMode: L.lock.approvalMode,
      singleShotMaxSec: L.lock.singleShotMaxSec,
      coupleInfo: { ...L.questionnaire },
      groomName: L.questionnaire.groomName,
      brideName: L.questionnaire.brideName,
      landmark: L.questionnaire.landmark,
      vow: L.questionnaire.vow,
      projectLock: L.lock,
      questionnaire: L.questionnaire,
      locks: L.locks,
      shots: L.shots,
      ...llmFlags,
      allowPaidFallback: false,
      allow_paid_fallback: false,
      ...(extraPayload || {}),
    }
  }

  function applyScriptPlanToUi(L, scriptObj) {
    if (!scriptObj || typeof scriptObj !== 'object') return
    if (scriptObj.openingHook) L.openingHookPreview = scriptObj.openingHook
    if (scriptObj.endingHook) L.endingHookPreview = scriptObj.endingHook
    if (Array.isArray(scriptObj.emotionCurve) && scriptObj.emotionCurve.length >= 2) {
      L.emotionCurve = scriptObj.emotionCurve.slice(0, 8).map((pt, idx) => ({
        act: pt.act !== undefined ? (typeof pt.act === 'number' ? `第${pt.act}幕` : String(pt.act)) : `节点${idx + 1}`,
        beat: S(pt.beat || pt.summary || `节拍${idx + 1}`),
        intensity: Math.max(1, Math.min(10, Number(pt.intensity1to10 ?? pt.intensity ?? 7))),
      }))
    }
  }

  async function postStoryPipelineAction(ctx, action, label, { stepNo = null, extraPayload = {}, extraTop = {} } = {}) {
    const L = ctx.local
    L.busy = true
    if (stepNo !== null) L.activeStep = Math.max(1, Number(stepNo) || 1)
    ctx.update()
    try {
      const curProj = (PK.state && PK.state.project) || {}
      const projectId = S(curProj.id || curProj.name || 'story-studio-session').replace(/[^a-zA-Z0-9._-]+/g, '_') || 'story-studio-session'
      const projectDir = S(curProj.dir || '')
      const llmFlags =
        L.llmStrategy === 'offline_fallback'
          ? { useLlm: false, offlineDeterministic: true }
          : L.llmStrategy === 'real_llm'
            ? { useLlm: true, offlineDeterministic: false }
            : {}
      const reqBody = {
        action,
        projectId,
        ...(projectDir ? { projectDir } : {}),
        preset: L.lock.preset,
        adaptMode: L.lock.adaptMode || 'moderate',
        ...llmFlags,
        allowPaidFallback: false,
        allow_paid_fallback: false,
        ...extraTop,
        payload: buildStoryPipelinePayload(L, extraPayload),
      }
      if (typeof window.fetch === 'function') {
        try {
          const resp = await window.fetch('/api/opc/story-pipeline', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody),
          })
          const env = await resp.json().catch(() => null)
          if (env && env.data && typeof env.data === 'object') {
            if (env.data.executionMode) L.executionMode = env.data.executionMode
            if (env.data.stepExecution) L.lastStepExecution = env.data.stepExecution
            if (Array.isArray(env.data.executionTrace)) L.executionTrace = env.data.executionTrace
            if (env.data.scriptDraft) {
              L.craft.draft = env.data.scriptDraft
              applyScriptPlanToUi(L, env.data.scriptDraft)
            }
            if (env.data.polishReport) {
              L.craft.polishReport = env.data.polishReport
              if (env.data.polishReport.polishedScript) applyScriptPlanToUi(L, env.data.polishReport.polishedScript)
            }
            if (Array.isArray(env.data.polishHistory)) L.craft.polishHistory = env.data.polishHistory
            if (env.data.scriptPlan) applyScriptPlanToUi(L, env.data.scriptPlan)
            if (env.data.audioVisualMode) L.lock.audioVisualMode = env.data.audioVisualMode
            if (env.data.voiceEngine) L.lock.voiceEngine = env.data.voiceEngine
            if (env.data.beatCutSummary) L.beatCutSummary = env.data.beatCutSummary
            if (Array.isArray(env.data.voiceTracks)) L.voiceTracks = env.data.voiceTracks
            if (Array.isArray(env.data.lipsyncClips)) L.lipsyncClips = env.data.lipsyncClips
            if (env.data.renderedVideoPath) L.renderedVideoPath = env.data.renderedVideoPath
            if (Array.isArray(env.data.shots) && env.data.shots.length > 0 && action === 'gen_staging_storyboard') {
              L.shots = env.data.shots.map((sh, idx) => ({
                id: sh.shotId || `SH${String(idx + 1).padStart(2, '0')}`,
                sceneId: sh.sceneId || 'SC01',
                durationSec: Number(sh.durationSec || 2.5),
                axisDeg: Number(sh.cameraAxisDeg ?? 30),
                left: (sh.assetRefs || [])[0] || '@CHR',
                center: (sh.assetRefs || [])[2] || sh.composition || '居中主体',
                right: (sh.assetRefs || [])[1] || '@SCN',
                motion: sh.cameraMotion || sh.actionSummary || '强拍缓推近景',
                dialogue: sh.dialogue || '',
                speakerAssetRef: sh.speakerAssetRef || '',
                emotion: sh.emotion || 'tender',
                emoAlpha: Number(sh.emoAlpha ?? 0.68),
                lipSyncMode:
                  sh.lipSyncMode ||
                  (L.lock.audioVisualMode === 'native_audio_video'
                    ? 'native_audio_video'
                    : L.lock.audioVisualMode === 'dialogue_lipsync'
                      ? 'musetalk_lipsync'
                      : 'closed_mouth_narration'),
                shotScale: sh.shotScale || 'MCU',
                faceFraming: sh.faceFraming || 'front_mcu',
                refs: Array.isArray(sh.assetRefs) && sh.assetRefs.length ? sh.assetRefs : ['@CHR'],
                useV2V: Boolean(sh.useV2vRef),
              }))
            }
          }
          if (env && env.ok === true) {
            if (env.data && env.data.costSummary && Number.isFinite(Number(env.data.costSummary.totalCostCny))) {
              L.costSummary.totalYuan = Number(env.data.costSummary.totalCostCny)
            }
            if (env.data && env.data.locks && typeof env.data.locks === 'object') {
              if (typeof env.data.locks.assetLookLocked === 'boolean') L.locks.assetLookLocked = env.data.locks.assetLookLocked
              if (typeof env.data.locks.keyframeLocked === 'boolean') L.locks.keyframeLocked = env.data.locks.keyframeLocked
            }
            if (env.data && env.data.blocked === true) {
              PK.toast(env.message || `门禁拦截：${label} 未通过前置锁或机检`, 'warn')
              return env
            }
            const modeTag = env.data?.executionMode === 'real_llm'
              ? ` [真实LLM · 返修${Number(env.data.repairAttempts || 0)}轮]`
              : env.data?.executionMode === 'offline_fallback'
                ? ' [离线草稿]'
                : ''
            PK.toast(`${env.message || `已执行：${label}`}${modeTag}`, 'success')
            return env
          }
          if (env && env.code === 'PAID_FALLBACK_BLOCKED') {
            PK.toast(`防烧钱硬熔断已拦截：${env.message || 'PAID_FALLBACK_BLOCKED'}`, 'warn')
            return env
          }
          if (env && env.message) {
            PK.toast(`流水线拦截：${env.message}`, 'warn')
            return env
          }
        } catch {
          // 离线无后端时优雅回退
        }
      }
      L.executionMode = 'offline_fallback'
      PK.toast(`已完成本地洁净室推演：${label} [离线草稿]`, 'info')
      return null
    } finally {
      L.busy = false
      ctx.render()
    }
  }

  async function runWriteScriptAction(ctx) {
    const L = ctx.local
    const c = L.craft
    if (!S(c.idea).trim()) {
      PK.toast('请先输入一句灵感、题材梗概或创作需求', 'warn')
      return
    }
    const env = await postStoryPipelineAction(ctx, 'write_script', 'Step 0A AI 剧本原创写作', {
      extraTop: {
        idea: c.idea,
        genre: c.genre,
        targetPlatform: c.targetPlatform,
        totalTargetSec: Number(c.totalTargetSec || 60),
        applyToPipeline: true,
      },
      extraPayload: {
        idea: c.idea,
        genre: c.genre,
        targetPlatform: c.targetPlatform,
        totalTargetSec: Number(c.totalTargetSec || 60),
        toneAndStyle: c.toneAndStyle,
        applyToPipeline: true,
      },
    })
    if (env?.data?.scriptDraft) {
      L.craft.rawScriptText = JSON.stringify(env.data.scriptDraft, null, 2)
    }
  }

  async function runPolishScriptAction(ctx, nextRound = false) {
    const L = ctx.local
    const c = L.craft
    const roundNumber = nextRound ? Math.max(2, (c.polishReport?.roundNumber || c.polishHistory.length || 1) + 1) : (c.polishReport ? (c.polishReport.roundNumber || 1) + 1 : 1)
    let rawScript = S(c.rawScriptText).trim()
    if (!rawScript && c.draft) {
      rawScript = JSON.stringify(c.draft, null, 2)
      c.rawScriptText = rawScript
    }
    if (!rawScript) {
      PK.toast('请先粘贴粗稿剧本，或先在「AI 原创写剧本」模式生成初稿后再润色', 'warn')
      return
    }
    let parsedOrRaw = rawScript
    try { parsedOrRaw = JSON.parse(rawScript) } catch {}
    const env = await postStoryPipelineAction(ctx, 'polish_script', `Step 0B 第 ${roundNumber} 轮六维剧本润色`, {
      extraTop: {
        roundNumber,
        polishGoals: c.polishGoals,
        applyToPipeline: true,
      },
      extraPayload: {
        roundNumber,
        rawScript: parsedOrRaw,
        polishGoals: c.polishGoals,
        applyToPipeline: true,
      },
    })
    if (env?.data?.polishReport?.polishedScript) {
      c.rawScriptText = JSON.stringify(env.data.polishReport.polishedScript, null, 2)
    }
  }

  async function requestStoryPromptsApi(body) {
    if (PK && typeof PK.post === 'function') {
      try {
        const viaBridge = await PK.post('story-prompts', body, { timeout: 25000 })
        if (viaBridge && viaBridge.ok) return viaBridge
      } catch {
        // 回退到同源直连（如独立测试页面）
      }
    }
    const resp = await window.fetch('/api/video-workbench/story-prompts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return await resp.json()
  }

  async function fetchPromptPreview(ctx, stepOverride) {
    const L = ctx.local
    if (stepOverride) L.promptViewer.step = stepOverride
    L.promptViewer.loading = true
    L.promptViewer.error = ''
    ctx.render()
    try {
      const overridesPayload =
        L.promptViewer.customOverrides && Object.keys(L.promptViewer.customOverrides).length > 0
          ? { steps: L.promptViewer.customOverrides }
          : null
      const data = await requestStoryPromptsApi({
        action: 'assemble',
        step: L.promptViewer.step,
        preset: L.lock.preset,
        adaptMode: L.lock.adaptMode || 'moderate',
        customOverrides: overridesPayload,
        projectLock: {
          preset: L.lock.preset,
          adaptMode: L.lock.adaptMode || 'moderate',
          storySource: L.lock.storySource,
          targetVideoEngine: L.lock.targetVideoEngine,
          aspectRatio: L.lock.aspectRatio,
          styleAnchorId: L.lock.styleId,
          approvalMode: L.lock.approvalMode,
          singleShotMaxSec: L.lock.singleShotMaxSec,
        },
      })
      if (data && data.ok && data.systemPrompt) {
        L.promptViewer.text = data.systemPrompt
        L.promptViewer.charCount = Number(data.charCount || data.systemPrompt.length)
      } else {
        L.promptViewer.error = data?.error || '获取 V2.0.0 工业指令失败'
      }
    } catch (err) {
      L.promptViewer.error = S(err?.message || err || '无法连接工作台指令接口')
    } finally {
      L.promptViewer.loading = false
      ctx.render()
    }
  }

  async function exportPromptsJsonAction(ctx) {
    const L = ctx.local
    try {
      const overridesPayload =
        L.promptViewer.customOverrides && Object.keys(L.promptViewer.customOverrides).length > 0
          ? { steps: L.promptViewer.customOverrides }
          : null
      const data = await requestStoryPromptsApi({
        action: 'export_json',
        preset: L.lock.preset,
        adaptMode: L.lock.adaptMode || 'moderate',
        customOverrides: overridesPayload,
        projectLock: {
          preset: L.lock.preset,
          adaptMode: L.lock.adaptMode || 'moderate',
          targetVideoEngine: L.lock.targetVideoEngine,
          aspectRatio: L.lock.aspectRatio,
          styleAnchorId: L.lock.styleId,
          approvalMode: L.lock.approvalMode,
          singleShotMaxSec: L.lock.singleShotMaxSec,
        },
      })
      if (!data || !data.ok || !data.json) throw new Error(data?.error || '导出失败')
      const blob = new Blob([data.json], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `heyang-story-prompts-v2-${L.lock.preset}-${L.lock.adaptMode || 'default'}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      PK.toast(`已导出 V2.0.0 全 10 步完整工业指令 JSON（${data.charCount} 字符）`, 'success')
    } catch (err) {
      PK.toast(`导出失败：${S(err?.message || err)}`, 'warn')
    }
  }

  function importPromptsJsonAction(ctx) {
    const L = ctx.local
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async () => {
      const f = input.files && input.files[0]
      if (!f) return
      try {
        const raw = await f.text()
        const parsed = JSON.parse(raw)
        const steps = parsed && typeof parsed === 'object' && parsed.steps && typeof parsed.steps === 'object' ? parsed.steps : null
        if (!steps) throw new Error('JSON 中缺少 steps 对象')
        const nextOverrides = {}
        for (const [k, v] of Object.entries(steps)) {
          if (v && typeof v === 'object' && typeof v.systemPrompt === 'string' && v.systemPrompt.trim()) {
            nextOverrides[k] = { replaceSystemPrompt: v.systemPrompt }
          }
        }
        L.promptViewer.customOverrides = nextOverrides
        await fetchPromptPreview(ctx)
        PK.toast(`已热加载自定义工业指令 JSON（覆盖 ${Object.keys(nextOverrides).length} 步）`, 'success')
      } catch (err) {
        PK.toast(`导入失败：${S(err?.message || err)}`, 'warn')
      }
    }
    input.click()
  }

  async function invokePipelineStage(ctx, stepNo, label) {
    const action = STEP_ACTION_MAP[stepNo] || 'run_preflight_qc'
    return await postStoryPipelineAction(ctx, action, label, { stepNo })
  }

  async function toggleCustomerLock(ctx, { lockStage, flagKey, nextStep, lockTitle }) {
    const L = ctx.local
    const nextLocked = !L.locks[flagKey]
    L.locks[flagKey] = nextLocked
    if (nextLocked) {
      L.activeStep = Math.max(L.activeStep, nextStep)
      ctx.update()
      const env = await postStoryPipelineAction(ctx, 'confirm_lock', `确认并锁定${lockTitle}`, {
        extraTop: { lockStage, approvedBy: 'studio_operator' },
        extraPayload: { lockStage, approvedBy: 'studio_operator' },
      })
      if (!env) PK.toast(`${lockTitle}已本地确认锁定`, 'success')
      return
    }
    PK.toast(`已解锁${lockTitle}（可重新微调后再次确认锁定）`, 'info')
    ctx.update()
  }

  function runLocalQcAction(ctx) {
    const L = ctx.local
    L.qcReport = evaluateLocalQc(L)
    L.activeStep = 7
    if (L.qcReport.ok) {
      PK.toast('11 项本地机检门禁（含声纹锁与口型构图）全部通过，可安全进入估算与合成阶段', 'success')
    } else {
      PK.toast(`机检拦截了 ${L.qcReport.errorCount} 项高危问题，已零扣费阻断！`, 'error')
    }
    ctx.update()
  }

  function applyAudioVisualModeSwitch(ctx, modeVal) {
    const L = ctx.local
    const nextMode =
      modeVal === 'native_audio_video'
        ? 'native_audio_video'
        : modeVal === 'dialogue_lipsync'
          ? 'dialogue_lipsync'
          : 'narration_beatcut'
    L.lock.audioVisualMode = nextMode
    const eng = ENGINE_OPTIONS.find((e) => e.value === L.lock.targetVideoEngine) || ENGINE_OPTIONS[0]
    if (nextMode === 'native_audio_video') {
      L.lock.beatCutEnabled = false
      L.lock.singleShotMaxSec = eng.maxSec || 15
    } else {
      L.lock.beatCutEnabled = true
      if (Number(L.lock.singleShotMaxSec) > 10) L.lock.singleShotMaxSec = Math.min(5, eng.maxSec || 5)
    }
    const isNative = nextMode === 'native_audio_video'
    const isDialogue = nextMode === 'dialogue_lipsync'
    L.shots = (L.shots || []).map((sh, idx) => ({
      ...sh,
      speakerAssetRef: isNative ? '' : isDialogue ? (idx % 2 === 0 ? '@AUD_GROOM' : '@AUD_BRIDE') : '@AUD_NARRATOR',
      lipSyncMode: isNative ? 'native_audio_video' : isDialogue ? 'musetalk_lipsync' : 'closed_mouth_narration',
      shotScale: isDialogue ? (idx % 2 === 0 ? 'MCU' : 'CU') : sh.shotScale || 'MCU',
      faceFraming: isDialogue ? (idx % 2 === 0 ? 'front_mcu' : 'three_quarter_cu') : 'cinematic_free',
    }))
    if (isDialogue) {
      PK.toast('已切换「本机口型实验」：注意动态长镜头易出现机械连续动嘴，强对白大片优先使用「音画同出（Seedance 2.0 推荐）」', 'warn')
    } else if (isNative) {
      PK.toast('已切换「音画同出（Seedance 2.0 推荐）」：保留原生对白/环境音效，自动跳过外部 TTS/MuseTalk 并与 BGM 智能闪避混音', 'success')
    }
    ctx.render()
  }

  async function saveVoiceCastingAction(ctx) {
    const L = ctx.local
    await postStoryPipelineAction(ctx, 'configure_voice_casting', '保存并锁定角色声纹合同', {
      extraTop: {
        audioVisualMode: L.lock.audioVisualMode,
        voiceEngine: L.lock.voiceEngine,
        voiceCasting: L.voiceCasting,
      },
      extraPayload: {
        audioVisualMode: L.lock.audioVisualMode,
        voiceEngine: L.lock.voiceEngine,
        voiceCasting: L.voiceCasting,
        beatCutPacing: {
          enabled: L.lock.beatCutEnabled !== false,
          minShotSec: Number(L.lock.beatCutMinSec || 1.5),
          maxShotSec: Number(L.lock.beatCutMaxSec || 3.5),
        },
      },
    })
  }

  async function generateBeatCutShotsAction(ctx) {
    const L = ctx.local
    await postStoryPipelineAction(ctx, 'gen_staging_storyboard', '按音乐强拍生成 1.5s–3.5s 快切分镜表', {
      stepNo: 5,
      extraTop: {
        audioVisualMode: L.lock.audioVisualMode,
        useBeatCutPacing: true,
        minShotSec: Number(L.lock.beatCutMinSec || 1.5),
        maxShotSec: Number(L.lock.beatCutMaxSec || 3.5),
      },
      extraPayload: {
        audioVisualMode: L.lock.audioVisualMode,
        useBeatCutPacing: true,
        minShotSec: Number(L.lock.beatCutMinSec || 1.5),
        maxShotSec: Number(L.lock.beatCutMaxSec || 3.5),
        allowDraftBeforeLock: true,
      },
    })
  }

  async function runSynthVoiceLipsyncAction(ctx) {
    const L = ctx.local
    await postStoryPipelineAction(ctx, 'synth_voices_and_lipsync', '合成角色锁定情感配音与口型链路', {
      stepNo: 8,
      extraTop: {
        audioVisualMode: L.lock.audioVisualMode,
        voiceEngine: L.lock.voiceEngine,
        applyLipsync: L.lock.audioVisualMode === 'dialogue_lipsync',
      },
      extraPayload: {
        audioVisualMode: L.lock.audioVisualMode,
        voiceEngine: L.lock.voiceEngine,
        applyLipsync: L.lock.audioVisualMode === 'dialogue_lipsync',
        dryRun: true,
      },
    })
  }

  async function runRenderBeatCutAction(ctx) {
    const L = ctx.local
    await postStoryPipelineAction(ctx, 'render_beatcut_video', '强拍快切剪辑与音画母带合流', {
      stepNo: 8,
      extraTop: {
        audioVisualMode: L.lock.audioVisualMode,
        burnSubtitles: true,
        dryRun: true,
      },
      extraPayload: {
        audioVisualMode: L.lock.audioVisualMode,
        burnSubtitles: true,
        dryRun: true,
      },
    })
  }

  /* ------------------------------------------------------------------ 共享子视图：模型优先级路由卡片 */
  function renderModelPriorityCard() {
    return h('div', { class: 'pk-ss-card', 'data-ss-model-priority': 'v2' }, [
      h('div', { class: 'pk-ss-card-title' }, [
        h('span', {}, 'V2.1 工业级 AI 模型 / 配音 / 免费生图路由指南'),
        h('span', { class: 'pk-ss-badge is-acc' }, '官方推荐策略'),
      ]),
      h('div', { class: 'pk-ss-model-guide' }, [
        h('div', { class: 'pk-ss-model-tier' }, [
          h('div', { style: 'font-weight:700;font-size:12px;color:var(--pk-ink);' }, '① 生剧本 / 分镜 / 出图提示词 / 视频动态词'),
          h('div', { class: 'pk-ss-model-chain' }, [
            h('span', { class: 'pk-ss-badge is-acc' }, 'Gemini 4 Neon（首选）'),
            h('span', { class: 'pk-ss-mono', style: 'opacity:0.6;' }, '>'),
            h('span', { class: 'pk-ss-badge is-ok' }, 'Gemini 4 Hydrogen（次选）'),
            h('span', { class: 'pk-ss-mono', style: 'opacity:0.6;' }, '>'),
            h('span', { class: 'pk-ss-badge' }, '其他兼容模型'),
          ]),
          h('div', { class: 'pk-ss-card-sub' }, 'Gemini-4 家族系列优先：长上下文故事弧、镜头视觉调度、多模态提示词连贯性与节奏表现全面领跑。'),
        ]),
        h('div', { class: 'pk-ss-model-tier' }, [
          h('div', { style: 'font-weight:700;font-size:12px;color:var(--pk-ink);' }, '② Skill 规则优化 / 工业指令深度打磨'),
          h('div', { class: 'pk-ss-model-chain' }, [
            h('span', { class: 'pk-ss-badge is-warn' }, 'Claude Opus 5.5'),
            h('span', { class: 'pk-ss-badge is-warn' }, 'Claude Fable 5.2'),
            h('span', { class: 'pk-ss-badge is-acc' }, 'GPT 6.2 Sol'),
          ]),
          h('div', { class: 'pk-ss-card-sub' }, 'Claude 家族（Opus 5.5 / Fable 5.2）：文风细腻、架构深度极佳；GPT 家族（GPT 6.2 Sol）：速度快、严守结构化框架。'),
        ]),
        h('div', { class: 'pk-ss-model-tier' }, [
          h('div', { style: 'font-weight:700;font-size:12px;color:var(--pk-ink);' }, '③ 多角色情感配音 & 0 元本机 Magpie 生图路由'),
          h('div', { class: 'pk-ss-model-chain' }, [
            h('span', { class: 'pk-ss-badge is-ok' }, 'IndexTTS-2.5（0元首选）'),
            h('span', { class: 'pk-ss-badge is-ok' }, 'CosyVoice 2 / GPT-SoVITS'),
            h('span', { class: 'pk-ss-badge is-acc' }, 'Magpie gpt-image-2.6（0元多图锁脸）'),
            h('span', { class: 'pk-ss-badge' }, '豆包 / MiniMax / Fish API'),
          ]),
          h('div', { class: 'pk-ss-card-sub' }, '生图走本机免费 Magpie `/v1/images/edits` 多图锁脸（0 余额消耗），Tokenshop 密钥专供视频通道；本机 IndexTTS-2.5 可用时严禁静默降级 Edge-TTS！'),
        ]),
      ]),
    ])
  }

  /* ------------------------------------------------------------------ 页签 00A-B：AI 剧本写作与六维润色工坊 */
  function renderCraftTab(ctx) {
    const L = ctx.local
    const c = L.craft
    const isWrite = c.mode === 'write'
    const draft = c.draft
    const report = c.polishReport

    const writeView = h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'Step 0A · AI 剧本原创写作模式（一句话灵感 → 成片级剧本 + 首尾双钩子）'),
          h('span', { class: 'pk-ss-badge is-acc' }, '推荐 Gemini 4 Neon'),
        ]),
        h('div', { class: 'pk-ss-form-grid' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '剧本题材与赛道'),
            renderThemeSelect({
              value: c.genre,
              options: CRAFT_GENRE_OPTIONS,
              aria: '剧本题材与赛道',
              onChange: (v) => { c.genre = v; L.lock.preset = v; ctx.update() },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '目标发布自媒体平台（自动适配钩子节奏）'),
            renderThemeSelect({
              value: c.targetPlatform,
              options: CRAFT_PLATFORM_OPTIONS,
              aria: '目标发布平台',
              onChange: (v) => { c.targetPlatform = v; ctx.update() },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '目标成片时长'),
            renderThemeSelect({
              value: c.totalTargetSec,
              options: CRAFT_DURATION_OPTIONS,
              aria: '目标成片时长',
              onChange: (v) => { c.totalTargetSec = v; ctx.update() },
            }),
          ]),
        ]),
        h('div', { class: 'pk-ss-field', style: 'margin-top:10px;' }, [
          h('label', {}, '一句话灵感 / 故事核心需求（哪怕只有十几个字，AI 将补全黄金 3 秒钩子、三幕四转折、微表情与结尾强钩子）'),
          h('textarea', {
            class: 'pk-ss-textarea',
            rows: 3,
            value: c.idea,
            placeholder: '例如：雨夜会议室被逼签解约协议，主角亮出协议背面和停走怀表绝境反杀，结尾手机亮起暴露幕后黑手…',
            onInput: (e) => { c.idea = e.target.value },
          }),
        ]),
        h('div', { class: 'pk-ss-field', style: 'margin-top:8px;' }, [
          h('label', {}, '风格基调与必留元素（选填）'),
          h('input', {
            class: 'pk-ss-input',
            value: c.toneAndStyle,
            onInput: (e) => { c.toneAndStyle = e.target.value },
          }),
        ]),
        h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
          ui.btn(L.busy ? '正在按 V2.0 工业框架创作剧本...' : '一键 AI 原创写完整剧本', () => runWriteScriptAction(ctx), { kind: 'primary', size: 'sm', disabled: L.busy }),
          ui.btn('切到「六维剧本润色」继续打磨', () => {
            if (draft && !S(c.rawScriptText).trim()) c.rawScriptText = JSON.stringify(draft, null, 2)
            c.mode = 'polish'
            ctx.render()
          }, { size: 'sm' }),
          draft ? ui.btn('一键送入 Step 1~8 制片流水线', () => {
            applyScriptPlanToUi(L, draft)
            L.tab = 'script'
            L.activeStep = 1
            PK.toast(`已将「${draft.title}」同步至制片导演舱 Step 1~8！`, 'success')
            ctx.update()
          }, { size: 'sm' }) : null,
        ].filter(Boolean)),
      ]),
      draft ? h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, `已生成原创剧本：《${S(draft.title)}》`),
          h('span', { class: 'pk-ss-badge is-ok' }, `${draft.totalTargetSec || 60}s · ${(draft.scenes || []).length} 场`),
        ]),
        h('div', { class: 'pk-ss-card-sub', style: 'margin-bottom:8px;' }, `故事核：${S(draft.logline || draft.highConcept)}`),
        h('div', { class: 'pk-ss-grid' }, [
          draft.openingHook ? h('div', { class: 'pk-ss-hook-box' }, [
            h('span', { class: 'pk-ss-badge is-acc', style: 'align-self:flex-start;' }, '前 3 秒黄金留人钩子（三重锁）'),
            h('div', { class: 'pk-ss-hook-line' }, `“${S(draft.openingHook.hookLine)}”`),
            h('div', { class: 'pk-ss-card-sub' }, `首帧冲击：${S(draft.openingHook.visualShock)}`),
            h('div', { class: 'pk-ss-card-sub' }, `悬念缺口：${S(draft.openingHook.curiosityGap)}`),
          ]) : null,
          draft.endingHook ? h('div', { class: 'pk-ss-hook-box is-ending' }, [
            h('span', { class: 'pk-ss-badge is-warn', style: 'align-self:flex-start;' }, `结尾强留存钩子（${S(draft.endingHook.hookType || 'cliffhanger')}）`),
            h('div', { class: 'pk-ss-hook-line' }, `“${S(draft.endingHook.closingLine)}”`),
            h('div', { class: 'pk-ss-card-sub' }, `尾镜卡位：${S(draft.endingHook.finalVisualBeat)}`),
            h('div', { class: 'pk-ss-card-sub' }, `二刷埋点：${S(draft.endingHook.rewatchClue)} · 评论锚点：${S(draft.endingHook.commentTrigger)}`),
          ]) : null,
        ].filter(Boolean)),
        Array.isArray(draft.scenes) && draft.scenes.length > 0 ? h('div', { class: 'pk-ss-check-list', style: 'margin-top:10px;' }, draft.scenes.map((sc) =>
          h('div', { class: 'pk-ss-diff-card' }, [
            h('div', { class: 'pk-ss-card-title', style: 'margin-bottom:2px;' }, [
              h('span', {}, `${S(sc.sceneId)} · ${S(sc.location)}（${S(sc.timeRangeSec || `${sc.estDurationSec}s`)}）`),
              h('span', { class: 'pk-ss-badge is-acc' }, `情绪 ${sc.intensity1to10 || 8}/10 · ${S(sc.mood)}`),
            ]),
            h('div', { class: 'pk-ss-card-sub' }, `光影：${S(sc.weatherAndLighting)}`),
            h('div', { class: 'pk-ss-card-sub' }, `动作：${S(sc.actionBeat)}`),
            sc.microExpressions ? h('div', { class: 'pk-ss-card-sub' }, `微表情：${S(sc.microExpressions)}`) : null,
            Array.isArray(sc.dialogueLines) && sc.dialogueLines.length ? h('div', { class: 'pk-ss-card-sub', style: 'color:var(--pk-ink);font-weight:600;' }, `台词：${sc.dialogueLines.join(' / ')}`) : null,
            sc.soundDesign ? h('div', { class: 'pk-ss-card-sub' }, `声音：${S(sc.soundDesign)}`) : null,
          ].filter(Boolean))
        )) : null,
      ]) : null,
    ].filter(Boolean))

    const sc = report?.polishScorecard
    const scoreItems = sc ? [
      { label: '① 前3秒完播钩子', val: Number(sc.hookOpeningScore || 0), max: 20 },
      { label: '② 去AI味与台词', val: Number(sc.antiAiAndDialogueScore || 0), max: 20 },
      { label: '③ 节拍与情绪曲线', val: Number(sc.pacingAndArcScore || 0), max: 15 },
      { label: '④ 视听可拍性物理', val: Number(sc.visualShootabilityScore || 0), max: 15 },
      { label: '⑤ 结尾与二刷钩子', val: Number(sc.endingHookScore || 0), max: 15 },
      { label: '⑥ 合规与工艺闭环', val: Number(sc.complianceAndCraftScore || 0), max: 15 },
    ] : []

    const polishView = h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'Step 0B · AI 剧本六维外科手术级润色与多轮迭代打磨'),
          h('span', { class: `pk-ss-badge ${sc?.passThreshold90 ? 'is-ok' : 'is-warn'}` }, sc ? `当前综合 ${sc.overallScore100}/100 分` : '目标冲刺 ≥ 90 分'),
        ]),
        h('div', { class: 'pk-ss-field' }, [
          h('label', {}, '待润色初稿 / 用户粗稿 / 拆书改写稿（支持纯文本故事、对白稿或 Step 0A 剧本 JSON）'),
          h('textarea', {
            class: 'pk-ss-textarea',
            rows: 5,
            value: c.rawScriptText,
            placeholder: '粘贴你的粗稿剧本或点下方按钮一键载入示例粗稿，AI 将执行六维诊断、重写、输出修改对照 Diff 与量化打分…',
            onInput: (e) => { c.rawScriptText = e.target.value },
          }),
        ]),
        h('div', { class: 'pk-ss-field', style: 'margin-top:8px;' }, [
          h('label', {}, '本轮润色侧重点'),
          h('input', {
            class: 'pk-ss-input',
            value: c.polishGoals,
            onInput: (e) => { c.polishGoals = e.target.value },
          }),
        ]),
        h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
          ui.btn(L.busy ? '正在执行六维外科手术级润色...' : (report ? '再润色一轮（持续冲刺 ≥90 分）' : '一键执行六维剧本润色'), () => runPolishScriptAction(ctx, Boolean(report)), { kind: 'primary', size: 'sm', disabled: L.busy }),
          ui.btn('载入示例粗稿快速体验', () => {
            c.rawScriptText = '第一场：清晨太阳升起，城市很繁华。主角陈默走进办公室，他心里非常愤怒，气氛仿佛凝固了一样。老板让他签离职协议，他拿出证据反击成功，最后大家都鼓掌，他明白了努力的意义。'
            ctx.render()
          }, { size: 'sm' }),
          report?.polishedScript ? ui.btn('一键定稿并进入 Step 1~8 制片', () => {
            applyScriptPlanToUi(L, report.polishedScript)
            L.tab = 'script'
            L.activeStep = 1
            PK.toast(`已采用第 ${report.roundNumber} 轮润色定稿（${sc?.overallScore100 || 90}/100 分）进入制片流程！`, 'success')
            ctx.update()
          }, { size: 'sm' }) : null,
        ].filter(Boolean)),
      ]),
      report ? h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, `第 ${report.roundNumber || 1} 轮润色诊断报告 & 六维量化评分卡`),
          h('span', { class: `pk-ss-badge ${sc?.passThreshold90 ? 'is-ok' : 'is-warn'}` }, `${sc?.overallScore100 || 0} / 100 · ${sc?.passThreshold90 ? '已达标' : '建议继续润色'}`),
        ]),
        h('div', { class: 'pk-ss-card-sub', style: 'margin-bottom:10px;' }, S(report.diagnosisSummary)),
        h('div', { class: 'pk-ss-score-grid' }, scoreItems.map((it) =>
          h('div', { class: 'pk-ss-score-item' }, [
            h('div', { class: 'pk-ss-score-head' }, [
              h('span', {}, it.label),
              h('span', { class: 'pk-ss-mono', style: 'font-weight:700;color:var(--pk-ink);' }, `${it.val}/${it.max}`),
            ]),
            h('div', { class: 'pk-ss-score-bar' }, [
              h('div', { class: 'pk-ss-score-fill', style: `width:${Math.round((it.val / it.max) * 100)}%;` }),
            ]),
          ])
        )),
        Array.isArray(report.revisionDiffs) && report.revisionDiffs.length > 0 ? h('div', { class: 'pk-ss-check-list', style: 'margin-top:10px;' }, [
          h('div', { style: 'font-weight:700;font-size:12px;color:var(--pk-ink);' }, `逐条修改对照 Diff（共 ${report.revisionDiffs.length} 处外科手术改造）`),
          ...report.revisionDiffs.map((d) =>
            h('div', { class: 'pk-ss-diff-card' }, [
              h('div', { class: 'pk-ss-card-title', style: 'margin-bottom:2px;' }, [
                h('span', {}, `${S(d.dimension)}${d.sceneRef ? ` · ${S(d.sceneRef)}` : ''}`),
                h('span', { class: 'pk-ss-badge is-ok' }, '已优化'),
              ]),
              h('div', { class: 'pk-ss-diff-before' }, `改前：${S(d.beforeExcerpt)}`),
              h('div', { class: 'pk-ss-diff-after' }, `改后：${S(d.afterExcerpt)}`),
              h('div', { class: 'pk-ss-card-sub' }, `原因：${S(d.reason)}`),
            ])
          ),
        ]) : null,
        Array.isArray(c.polishHistory) && c.polishHistory.length > 0 ? h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, `多轮迭代轨迹：${c.polishHistory.map((hItem) => `第${hItem.roundNumber}轮 ${hItem.overallScore100}分`).join(' → ')}`) : null,
      ]) : null,
    ].filter(Boolean))

    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title', style: 'margin-bottom:4px;' }, [
          h('span', {}, 'V2.0.0 剧本工坊双模式切换'),
          h('div', { class: 'pk-ss-seg-bar' }, [
            h('button', {
              type: 'button',
              class: `pk-ss-pill-btn${isWrite ? ' is-active' : ''}`,
              'data-ss-craft-mode': 'write',
              onClick: () => { c.mode = 'write'; ctx.render() },
            }, '✨ Step 0A · AI 原创写剧本'),
            h('button', {
              type: 'button',
              class: `pk-ss-pill-btn${!isWrite ? ' is-active' : ''}`,
              'data-ss-craft-mode': 'polish',
              onClick: () => { c.mode = 'polish'; ctx.render() },
            }, '🩺 Step 0B · 六维剧本润色与迭代'),
          ]),
        ]),
        h('div', { class: 'pk-ss-card-sub' }, '先由极简需求原创写出含「前 3 秒黄金钩子 + 结尾留存钩子」的完整剧本，再经六维多轮打磨冲刺 ≥90 分，最后一键送入 Step 1~8 制片流水线。'),
      ]),
      isWrite ? writeView : polishView,
      renderModelPriorityCard(),
    ])
  }

  /* ------------------------------------------------------------------ 页签 00：五道前置立项与画风锁 */
  function renderLockTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'Step 0 · 五道前置立项与画风锁（projectLockSchema V2.0）'),
          h('span', { class: 'pk-ss-badge is-acc' }, '洁净室原创 V2.0.0'),
        ]),
        h('div', { class: 'pk-ss-form-grid' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '制片题材预设（4 大主赛道）'),
            renderThemeSelect({
              value: L.lock.preset,
              options: PRESET_OPTIONS,
              aria: '制片题材预设',
              onChange: (val) => {
                L.lock.preset = val
                L.lock.approvalMode = val === 'wedding_film' ? 'three_stage_customer_lock' : 'auto_batch'
                L.lock.aspectRatio = val === 'wedding_film' ? '16:9' : '9:16'
                if (val === 'urban_suspense') {
                  const st = STYLE_OPTIONS.find((x) => x.id === 'urban_noir_cinema')
                  if (st) { L.lock.styleId = st.id; L.lock.positiveTokens = st.pos; L.lock.negativeTokens = st.neg }
                }
                ctx.update()
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '漫剧 3 档改编模式（漫剧赛道专用）'),
            renderThemeSelect({
              value: L.lock.adaptMode,
              options: COMIC_ADAPT_MODE_OPTIONS,
              aria: '漫剧 3 档改编模式',
              onChange: (val) => {
                L.lock.adaptMode = val
                if (val === 'narration_promo') L.lock.storySource = 'narration_script'
                ctx.update()
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '大模型执行策略（诚实标注真模型 / 离线草稿）'),
            renderThemeSelect({
              value: L.llmStrategy,
              options: LLM_EXEC_MODE_OPTIONS,
              aria: '大模型执行策略',
              onChange: (val) => { L.llmStrategy = val; ctx.update() },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '目标视频引擎（含 7+ 引擎能力矩阵与语法适配）'),
            renderThemeSelect({
              value: L.lock.targetVideoEngine,
              options: ENGINE_OPTIONS,
              aria: '目标视频引擎',
              onChange: (val) => {
                L.lock.targetVideoEngine = val
                const found = ENGINE_OPTIONS.find((x) => x.value === val)
                if (found) L.lock.singleShotMaxSec = found.maxSec
                ctx.update()
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '全局不可覆盖画风锚点'),
            renderThemeSelect({
              value: L.lock.styleId,
              options: STYLE_OPTIONS.map((o) => ({ value: o.id, label: o.label })),
              aria: '全局不可覆盖画风锚点',
              onChange: (val) => {
                const st = STYLE_OPTIONS.find((x) => x.id === val) || STYLE_OPTIONS[0]
                L.lock.styleId = st.id
                L.lock.positiveTokens = st.pos
                L.lock.negativeTokens = st.neg
                ctx.update()
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '画幅与单镜时长硬上限（秒）'),
            h('div', { style: 'display:flex;gap:6px;align-items:stretch;' }, [
              h('div', { style: 'flex:1;min-width:0;' }, [
                renderThemeSelect({
                  value: L.lock.aspectRatio,
                  options: ASPECT_OPTIONS,
                  aria: '画幅比例',
                  onChange: (val) => { L.lock.aspectRatio = val; ctx.update() },
                }),
              ]),
              h('input', {
                class: 'pk-ss-input',
                style: 'width:74px;flex:0 0 74px;',
                type: 'number',
                min: 3,
                max: 15,
                value: L.lock.singleShotMaxSec,
                onInput: (e) => { L.lock.singleShotMaxSec = Math.max(3, Math.min(15, Number(e.target.value) || 5)) },
              }),
            ]),
          ]),
        ]),
        h('div', { class: 'pk-ss-form-grid', style: 'margin-top:10px;' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '全局正向画风锚点（锁定后全片统一注入）'),
            h('textarea', {
              class: 'pk-ss-textarea',
              rows: 2,
              value: L.lock.positiveTokens,
              onInput: (e) => { L.lock.positiveTokens = e.target.value },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '全局负向约束（防画风漂移 / 过曝光斑 / 水印 / 服装错乱）'),
            h('textarea', {
              class: 'pk-ss-textarea',
              rows: 2,
              value: L.lock.negativeTokens,
              onInput: (e) => { L.lock.negativeTokens = e.target.value },
            }),
          ]),
        ]),
      ]),
      h('div', { class: 'pk-ss-card', 'data-ss-av-strategy': 'true' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, '三模式声画策略开关（音画同出 / 高燃旁白 / 口型实验）+ 强拍切片'),
          h(
            'span',
            {
              class: `pk-ss-badge ${
                L.lock.audioVisualMode === 'native_audio_video'
                  ? 'is-ok'
                  : L.lock.audioVisualMode === 'dialogue_lipsync'
                    ? 'is-warn'
                    : 'is-acc'
              }`,
            },
            getAvModeLabel(L.lock.audioVisualMode),
          ),
        ]),
        h('div', { class: 'pk-ss-av-switch' }, AUDIO_VISUAL_MODE_OPTIONS.map((opt) => {
          const active = L.lock.audioVisualMode === opt.value
          return h('button', {
            type: 'button',
            class: `pk-ss-av-opt${active ? ' is-active' : ''}${opt.value === 'dialogue_lipsync' ? ' is-experimental' : ''}`,
            'data-ss-av-mode': opt.value,
            onClick: () => applyAudioVisualModeSwitch(ctx, opt.value),
          }, [
            h('div', { class: 'pk-ss-av-opt-title' }, [
              h('span', {}, opt.label),
              h('span', { class: `pk-ss-badge ${active ? 'is-acc' : opt.value === 'dialogue_lipsync' ? 'is-warn' : ''}` }, opt.badge),
            ]),
            h('div', { class: 'pk-ss-av-opt-desc' }, opt.desc),
            opt.warn ? h('div', { class: 'pk-ss-av-warn' }, opt.warn) : null,
          ].filter(Boolean))
        })),
        L.lock.audioVisualMode === 'dialogue_lipsync'
          ? h('div', { class: 'pk-ss-av-alert', 'data-ss-lipsync-warning': 'true' }, '⚠️ 本机口型实验防呆警示：MuseTalk 局部口型在动态长镜头或大角度转头时易出现机械连续动嘴；强情绪对白与三世冲突大片请直接切回「音画同出（Seedance 2.0 推荐）」！')
          : null,
        h('div', { class: 'pk-ss-form-grid', style: 'margin-top:10px;' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '主情感配音引擎（本机 IndexTTS-2.5 可用时禁静默降级）'),
            renderThemeSelect({
              value: L.lock.voiceEngine || 'indextts25',
              options: VOICE_ENGINE_OPTIONS,
              aria: '主情感配音引擎',
              onChange: (val) => {
                L.lock.voiceEngine = val
                L.voiceCasting = (L.voiceCasting || []).map((vc) => ({ ...vc, engine: val }))
                ctx.update()
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '高燃强拍快速切片窗口（最小秒 ~ 最大秒）'),
            h('div', { style: 'display:flex;gap:6px;align-items:center;' }, [
              h('button', {
                type: 'button',
                class: `pk-ss-pill-btn${L.lock.beatCutEnabled !== false ? ' is-active' : ''}`,
                'data-ss-beatcut-toggle': 'true',
                onClick: () => { L.lock.beatCutEnabled = L.lock.beatCutEnabled === false; ctx.render() },
              }, L.lock.beatCutEnabled !== false ? '强拍快切:开' : '强拍快切:关'),
              h('input', {
                class: 'pk-ss-input',
                style: 'width:68px;flex:0 0 68px;',
                type: 'number',
                step: '0.1',
                min: 1.0,
                max: 3.0,
                value: L.lock.beatCutMinSec || 1.5,
                onInput: (e) => { L.lock.beatCutMinSec = Math.max(1.0, Math.min(3.0, Number(e.target.value) || 1.5)) },
              }),
              h('span', { class: 'pk-ss-mono', style: 'opacity:0.6;' }, '~'),
              h('input', {
                class: 'pk-ss-input',
                style: 'width:68px;flex:0 0 68px;',
                type: 'number',
                step: '0.1',
                min: 2.0,
                max: 5.0,
                value: L.lock.beatCutMaxSec || 3.5,
                onInput: (e) => { L.lock.beatCutMaxSec = Math.max(2.0, Math.min(5.0, Number(e.target.value) || 3.5)) },
              }),
              h('span', { class: 'pk-ss-mono', style: 'opacity:0.75;' }, '秒/镜'),
            ]),
          ]),
        ]),
        h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, '零成本生图铁律：图像通道默认锁定本机免费 Magpie `gptfree-pool/gpt-image-2.6`（支持 `/v1/images/edits` 多图锁脸锁景），Tokenshop 付费密钥专供视频通道！'),
      ]),
      h('div', { class: 'pk-ss-lock-banner is-locked' }, [
        h('div', {}, [
          h('div', { style: 'font-weight:700;font-size:12.5px;' }, '审批门禁：三阶段客户确认锁 + 防静默烧钱硬熔断'),
          h('div', { class: 'pk-ss-card-sub' }, '先由「AI 写剧本与润色」打磨好前3秒+结尾钩子 → 锁立项画风 → 锁资产定妆 ① → 锁关键帧九宫格 ② → 过 9 项本地机检后再估算生视频。'),
        ]),
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
          ui.btn('先去 AI 写/润色剧本', () => { L.tab = 'craft'; ctx.render() }, { size: 'sm' }),
          ui.btn('锁定立项并进入剧本策划', async () => {
            await invokePipelineStage(ctx, 0, 'Step 0 五道立项与画风锁')
            L.tab = 'script'
            L.activeStep = 1
            ctx.update()
          }, { kind: 'primary', size: 'sm' }),
        ]),
      ]),
    ])
  }

  /* ------------------------------------------------------------------ 页签 01-02：剧本与音乐（彻底修复情绪柱状图重叠！） */
  function renderScriptTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-grid' }, [
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, 'Step 1 · 新人问卷与剧本策划输入'),
            h('span', { class: 'pk-ss-badge is-acc' }, '纯 JSON 结构'),
          ]),
          h('div', { class: 'pk-ss-form-grid' }, [
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '新郎称呼'),
              h('input', { class: 'pk-ss-input', value: L.questionnaire.groomName, onInput: (e) => { L.questionnaire.groomName = e.target.value } }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '新娘称呼'),
              h('input', { class: 'pk-ss-input', value: L.questionnaire.brideName, onInput: (e) => { L.questionnaire.brideName = e.target.value } }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '定情地标'),
              h('input', { class: 'pk-ss-input', value: L.questionnaire.landmark, onInput: (e) => { L.questionnaire.landmark = e.target.value } }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '音乐情绪基调（Suno / MiniMax Music）'),
              h('input', { class: 'pk-ss-input', value: L.questionnaire.musicMood, onInput: (e) => { L.questionnaire.musicMood = e.target.value } }),
            ]),
          ]),
          h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
            ui.btn('Step 1 · 推理剧本与情绪曲线', () => invokePipelineStage(ctx, 1, 'Step 1 剧本与情绪曲线'), { kind: 'primary', size: 'sm' }),
            ui.btn('Step 2 · 定制歌词与节拍抽轨', () => invokePipelineStage(ctx, 2, 'Step 2 音乐先行与节拍对齐'), { size: 'sm' }),
            ui.btn('打开 AI 写剧本/润色', () => { L.tab = 'craft'; ctx.render() }, { size: 'sm' }),
          ]),
        ]),
        h('div', { class: 'pk-ss-card', 'data-ss-emotion-card': 'true' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, '三世情绪曲线 & 节拍张力分布'),
            h('span', { class: 'pk-ss-badge is-ok' }, '踩点对齐'),
          ]),
          h('div', { class: 'pk-ss-emotion-bars', 'data-ss-emotion-bars': 'true' }, L.emotionCurve.map((pt) => {
            const val = Math.max(1, Math.min(10, Number(pt.intensity || 5)))
            const barPx = Math.round(val * 6)
            return h('div', { class: 'pk-ss-ebar-col' }, [
              h('div', { class: 'pk-ss-ebar-val' }, String(val)),
              h('div', { class: 'pk-ss-ebar-track' }, [
                h('div', { class: 'pk-ss-ebar-fill', style: `height:${barPx}px;` }),
              ]),
              h('div', { class: 'pk-ss-ebar-lbl', title: `${S(pt.act)} · ${S(pt.beat)}` }, [
                h('span', { class: 'pk-ss-ebar-act' }, S(pt.act)),
                h('span', {}, S(pt.beat)),
              ]),
            ])
          })),
          h('div', { class: 'pk-ss-emotion-note', 'data-ss-emotion-note': 'true' }, '支持上传参考音频或参考视频（子进程经 withWorkbenchTmpEnv 抽离音轨），成歌后直接送入 beat-analyzer.js 对齐分镜。'),
        ]),
      ]),
      (L.openingHookPreview || L.endingHookPreview) ? h('div', { class: 'pk-ss-grid' }, [
        L.openingHookPreview ? h('div', { class: 'pk-ss-hook-box' }, [
          h('span', { class: 'pk-ss-badge is-acc', style: 'align-self:flex-start;' }, '当前已锁 · 前 3 秒黄金留人钩子'),
          h('div', { class: 'pk-ss-hook-line' }, `“${S(L.openingHookPreview.hookLine)}”`),
          h('div', { class: 'pk-ss-card-sub' }, S(L.openingHookPreview.visualShock)),
        ]) : null,
        L.endingHookPreview ? h('div', { class: 'pk-ss-hook-box is-ending' }, [
          h('span', { class: 'pk-ss-badge is-warn', style: 'align-self:flex-start;' }, '当前已锁 · 结尾强留存/互动钩子'),
          h('div', { class: 'pk-ss-hook-line' }, `“${S(L.endingHookPreview.closingLine)}”`),
          h('div', { class: 'pk-ss-card-sub' }, S(L.endingHookPreview.finalVisualBeat)),
        ]) : null,
      ].filter(Boolean)) : null,
    ].filter(Boolean))
  }

  /* ------------------------------------------------------------------ 页签 03-04：三类资产与定妆锁 ① */
  function renderAssetsTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: `pk-ss-lock-banner ${L.locks.assetLookLocked ? 'is-locked' : ''}` }, [
        h('div', {}, [
          h('div', { style: 'font-weight:700;font-size:12.5px;' }, L.locks.assetLookLocked ? '客户确认锁 ① 已锁定：定妆主图与三世身份锚点已冻结' : '待触发【客户确认锁 ①】：请先导出定妆确认拼图经客户确认后锁定'),
          h('div', { class: 'pk-ss-card-sub' }, '同一人物跨三世（@CHR_*_V1/V2/V3）强制共享 identityGroupId 与新人原图池，保证五官恒定；交付后自动按 retentionDays 提醒清理隐私原图。'),
        ]),
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
          ui.btn('导出微信确认拼图', () => invokePipelineStage(ctx, 4, '导出资产定妆拼图'), { size: 'sm' }),
          ui.btn(L.locks.assetLookLocked ? '解锁定妆重新微调' : '确认并锁定资产锁 ①', () =>
            toggleCustomerLock(ctx, {
              lockStage: 'asset_look_lock',
              flagKey: 'assetLookLocked',
              nextStep: 5,
              lockTitle: '资产定妆锁 ①',
            }), { kind: L.locks.assetLookLocked ? 'ghost' : 'primary', size: 'sm' }),
        ]),
      ]),
      h('div', { class: 'pk-ss-card', 'data-ss-voice-casting': 'true' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, '角色声纹锁定合同 (Voice Casting & Emotion Lock)'),
          h('div', { style: 'display:flex;gap:6px;align-items:center;flex-wrap:wrap;' }, [
            h('span', { class: 'pk-ss-badge is-acc' }, getAvModeLabel(L.lock.audioVisualMode)),
            ui.btn('保存并锁定声纹合同', () => saveVoiceCastingAction(ctx), { kind: 'primary', size: 'sm', disabled: L.busy }),
          ]),
        ]),
        h('div', { class: 'pk-ss-card-sub', style: 'margin-bottom:8px;' }, '每个说话角色（@AUD_NARRATOR / @AUD_GROOM / @AUD_BRIDE）绑定唯一 voiceId 或参考音频 WAV + 默认 6 维情绪与强度 emoAlpha (0.2~1.0)，杜绝全片串音。'),
        h('div', { class: 'pk-ss-voice-list' }, (L.voiceCasting || []).map((vc) => {
          const isLocked = Boolean(S(vc.voiceRefAudio).trim() || S(vc.voiceId).trim())
          return h('div', { class: 'pk-ss-voice-row', 'data-ss-voice-code': vc.code }, [
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, `${vc.label || vc.code}`),
              h('div', { style: 'display:flex;align-items:center;gap:6px;padding:6px 0;' }, [
                h('span', { class: 'pk-ss-mono', style: 'font-weight:700;color:var(--pk-ink);' }, vc.code),
                h('span', { class: `pk-ss-badge ${isLocked ? 'is-ok' : 'is-err'}` }, isLocked ? '已锁声纹' : '未绑定'),
              ]),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '配音引擎'),
              renderThemeSelect({
                value: vc.engine || L.lock.voiceEngine || 'indextts25',
                options: VOICE_ENGINE_OPTIONS.map((o) => ({ value: o.value, label: o.value })),
                aria: `${vc.code} 配音引擎`,
                onChange: (val) => { vc.engine = val; ctx.update() },
              }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, 'voiceId / 参考音色 WAV'),
              h('input', {
                class: 'pk-ss-input',
                value: vc.voiceRefAudio || vc.voiceId || '',
                placeholder: '填写音色ID或参考WAV路径',
                onInput: (e) => {
                  const v = e.target.value.trim()
                  if (/\.(wav|mp3|flac|m4a)$/i.test(v) || v.includes('\\') || v.includes('/')) {
                    vc.voiceRefAudio = v
                  } else {
                    vc.voiceId = v
                    vc.voiceRefAudio = ''
                  }
                },
              }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, '默认情绪'),
              renderThemeSelect({
                value: vc.defaultEmotion || 'tender',
                options: VOICE_EMOTION_OPTIONS,
                aria: `${vc.code} 默认情绪`,
                onChange: (val) => { vc.defaultEmotion = val; ctx.update() },
              }),
            ]),
            h('div', { class: 'pk-ss-field' }, [
              h('label', {}, 'α 强度'),
              h('input', {
                class: 'pk-ss-input',
                type: 'number',
                step: '0.05',
                min: 0.2,
                max: 1.0,
                value: vc.defaultEmoAlpha ?? 0.68,
                onInput: (e) => { vc.defaultEmoAlpha = Math.max(0.2, Math.min(1.0, Number(e.target.value) || 0.68)) },
              }),
            ]),
          ])
        })),
      ]),
      h('div', { class: 'pk-ss-grid' }, L.assets.map((a) =>
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', { class: 'pk-ss-mono' }, a.ref),
            h('span', { class: `pk-ss-badge ${a.kind === 'CHR' ? 'is-acc' : a.kind === 'AUD' ? 'is-warn' : 'is-ok'}` }, a.kind),
          ]),
          h('div', { class: 'pk-ss-card-sub' }, `时期：${a.era} · 身份组：${a.identityGroupId}`),
          h('div', { class: 'pk-ss-card-sub' }, `参考图池：${a.refPhotos} 张 · ${a.status}${a.retentionDays ? ` · 隐私清理 ${a.retentionDays} 天` : ''}`),
        ])
      )),
    ])
  }

  /* ------------------------------------------------------------------ 页签 05-06：Staging 站位与关键帧锁 ② */
  function renderStoryboardTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: `pk-ss-lock-banner ${L.locks.keyframeLocked ? 'is-locked' : ''}` }, [
        h('div', {}, [
          h('div', { style: 'font-weight:700;font-size:12.5px;' }, L.locks.keyframeLocked ? '客户确认锁 ② 已锁定：首尾帧九宫格已冻结，可进入机检生片' : '待触发【客户确认锁 ②】：导出关键帧九宫格供客户微信拍板'),
          h('div', { class: 'pk-ss-card-sub' }, 'I2V 动态提示词严禁重复堆砌长篇外貌描写，专注写双通道微表情 + 躯体/打斗动力学 + 单一运镜 + 粒子物理动态，并严守信息道具可见性三角！'),
        ]),
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
          ui.btn('一键按强拍生成 1.5s–3.5s 快切分镜', () => generateBeatCutShotsAction(ctx), { size: 'sm', disabled: L.busy }),
          ui.btn('生成 Staging 站位与九宫格', () => invokePipelineStage(ctx, 6, 'Step 5-6 Staging 站位与九宫格首尾帧'), { size: 'sm' }),
          ui.btn(L.locks.keyframeLocked ? '解锁关键帧' : '确认并锁定关键帧锁 ②', () =>
            toggleCustomerLock(ctx, {
              lockStage: 'keyframe_lock',
              flagKey: 'keyframeLocked',
              nextStep: 7,
              lockTitle: '关键帧确认锁 ②',
            }), { kind: L.locks.keyframeLocked ? 'ghost' : 'primary', size: 'sm' }),
        ]),
      ]),
      L.beatCutSummary ? h('div', { class: 'pk-ss-card', 'data-ss-beatcut-summary': 'true' }, [
        h('div', { class: 'pk-ss-card-title', style: 'margin-bottom:2px;' }, [
          h('span', {}, `强拍快速切片总览（BPM ${L.beatCutSummary.bpm || 100} · 共 ${L.beatCutSummary.shotCount} 镜 · 总长 ${L.beatCutSummary.totalDurationSec}s）`),
          h('span', { class: 'pk-ss-badge is-ok' }, `均长 ${L.beatCutSummary.avgShotSec}s · 强拍踩点 ${L.beatCutSummary.strongBeatCuts} 处`),
        ]),
        h('div', { class: 'pk-ss-card-sub' }, `声画模式：${L.beatCutSummary.audioVisualMode} · 最短/最长切片 ${L.beatCutSummary.minShotSec}s ~ ${L.beatCutSummary.maxShotSec}s · MuseTalk 开口镜 ${L.beatCutSummary.lipsyncShotCount || 0} 镜`),
      ]) : null,
      ...L.shots.map((sh) =>
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, `${sh.id} · 场景 ${sh.sceneId}（180° 轴线 ${sh.axisDeg}° · ${sh.durationSec}s / 上限 ${L.lock.singleShotMaxSec}s）`),
            h('span', { class: `pk-ss-badge ${sh.durationSec <= L.lock.singleShotMaxSec ? 'is-ok' : 'is-err'}` }, sh.durationSec <= L.lock.singleShotMaxSec ? '强拍切片合规' : '超时长'),
          ]),
          h('div', { class: 'pk-ss-staging-plane' }, [
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'LEFT'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.left)]),
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'CENTER'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.center)]),
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'RIGHT'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.right)]),
          ]),
          h('div', { class: 'pk-ss-shot-meta' }, [
            sh.speakerAssetRef ? h('span', { class: 'pk-ss-badge is-acc' }, `声纹 ${sh.speakerAssetRef}`) : null,
            sh.emotion ? h('span', { class: 'pk-ss-badge' }, `${sh.emotion} · α=${Number(sh.emoAlpha ?? 0.68).toFixed(2)}`) : null,
            h(
              'span',
              {
                class: `pk-ss-badge ${
                  sh.lipSyncMode === 'native_audio_video'
                    ? 'is-ok'
                    : sh.lipSyncMode === 'musetalk_lipsync'
                      ? 'is-warn'
                      : 'is-acc'
                }`,
              },
              sh.lipSyncMode === 'native_audio_video'
                ? '音画同出·原生对白与音效'
                : sh.lipSyncMode === 'musetalk_lipsync'
                  ? `MuseTalk口型实验 · ${sh.shotScale || 'MCU'}正脸`
                  : '高燃旁白·闭口零张嘴',
            ),
          ].filter(Boolean)),
          sh.dialogue ? h('div', { class: 'pk-ss-card-sub', style: 'margin-top:5px;color:var(--pk-ink);font-weight:600;' }, `配音词：「${sh.dialogue}」`) : null,
          h('div', { class: 'pk-ss-card-sub', style: 'margin-top:6px;' }, `视觉条件动态词：${sh.motion}`),
        ].filter(Boolean))
      ),
    ].filter(Boolean))
  }

  /* ------------------------------------------------------------------ 页签 07-08：9 项机检与成本 */
  function renderQcTab(ctx) {
    const L = ctx.local
    const qc = L.qcReport || evaluateLocalQc(L)
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-grid' }, [
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, 'Step 7 · 收费前 11 项本地机检门禁（含声纹锁与口型构图）'),
            h('span', { class: `pk-ss-badge ${qc.ok ? 'is-ok' : 'is-err'}` }, qc.ok ? '11 项全通' : `拦截 ${qc.errorCount} 项`),
          ]),
          h('div', { class: 'pk-ss-check-list' }, qc.issues.map((it) =>
            h('div', { class: 'pk-ss-check-row' }, [
              h('span', {}, it.msg),
              h('span', { class: `pk-ss-badge ${it.level === 'error' ? 'is-err' : 'is-ok'}` }, it.code),
            ])
          )),
          h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
            ui.btn('立即运行 11 项本地机检', () => runLocalQcAction(ctx), { kind: 'primary', size: 'sm' }),
            ui.btn('合成锁定声纹配音 / 口型', () => runSynthVoiceLipsyncAction(ctx), { size: 'sm', disabled: L.busy }),
            ui.btn('一键强拍快切混音出片', () => runRenderBeatCutAction(ctx), { size: 'sm', disabled: L.busy }),
            ui.btn('一键入时间轴素材池', () => invokePipelineStage(ctx, 8, 'Step 8 入轴与单单成本核算'), { size: 'sm', disabled: !qc.ok }),
          ]),
          (L.voiceTracks.length > 0 || L.renderedVideoPath) ? h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, `音画链路状态：已生成情感配音 ${L.voiceTracks.length} 句 · MuseTalk 口型 ${L.lipsyncClips.length} 镜${L.renderedVideoPath ? ` · 成片路径 ${L.renderedVideoPath}` : ''}`) : null,
        ].filter(Boolean)),
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, 'ADU-P1-03 渲染前时间线预检 & 单单成本账本'),
            h('span', { class: 'pk-ss-badge is-ok' }, `${L.preflightReport.fps}fps · 8 规则`),
          ]),
          h('div', { class: 'pk-ss-card-sub', style: 'margin-bottom:8px;' }, L.preflightReport.summary),
          h('div', { class: 'pk-ss-check-list' }, L.costSummary.breakdown.map((b) =>
            h('div', { class: 'pk-ss-check-row' }, [
              h('span', {}, b.item),
              h('span', { class: 'pk-ss-mono', style: 'font-weight:700;' }, `¥${Number(b.yuan).toFixed(2)}`),
            ])
          )),
        ]),
      ]),
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, '逐步骤执行模式（真实 LLM / 离线草稿）与合同自动返修审计'),
          h('span', { class: `pk-ss-badge ${L.executionMode === 'real_llm' ? 'is-ok' : 'is-warn'}` }, L.executionMode === 'real_llm' ? '真实 LLM' : '离线草稿'),
        ]),
        Array.isArray(L.executionTrace) && L.executionTrace.length > 0
          ? h('div', { class: 'pk-ss-trace-list' }, L.executionTrace.slice().reverse().map((tr) =>
              h('div', { class: 'pk-ss-check-row' }, [
                h('span', {}, `${tr.step || tr.action} · ${tr.model ? `模型 ${tr.model}` : (tr.fallbackReason || '本地规则')} · 返修 ${Number(tr.repairAttempts || 0)} 轮${tr.thinkingDowngraded ? ' (thinking已自动降级)' : ''}`),
                h('div', { style: 'display:flex;gap:6px;align-items:center;' }, [
                  h('span', { class: `pk-ss-badge ${tr.executionMode === 'real_llm' ? 'is-acc' : 'is-warn'}` }, tr.executionMode === 'real_llm' ? '真实LLM' : '离线草稿'),
                  h('span', { class: `pk-ss-badge ${tr.contractOk ? 'is-ok' : 'is-err'}` }, tr.contractOk ? '合同通过' : `拦截 ${tr.contractErrorCount || 1}`),
                ]),
              ])
            ))
          : h('div', { class: 'pk-ss-card-sub' }, '尚未产生后端步骤执行记录。点击任意步骤按钮后，此处将真实展示每步 executionMode、模型名称、合同校验状态与自动返修轮次。'),
      ]),
    ])
  }

  /* ------------------------------------------------------------------ 页签 V2.0：V2.0.0 全 10 步工业指令（自绘高对比下拉 + 胶囊切换 + 在线微调 + 模型优先级） */
  function renderPromptsTab(ctx) {
    const L = ctx.local
    const pv = L.promptViewer
    const hasCustomForStep = Boolean(pv.customOverrides && pv.customOverrides[pv.step])
    return h('div', { class: 'pk-ss-wrap' }, [
      renderModelPriorityCard(),
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'V2.0.0 全 10 步极尽详尽工业级导演指令（100% 洁净室原创 · 按 4 大赛道动态装配）'),
          h('div', { style: 'display:flex;gap:6px;align-items:center;' }, [
            hasCustomForStep ? h('span', { class: 'pk-ss-badge is-warn' }, '已自定义覆盖') : null,
            h('span', { class: 'pk-ss-badge is-acc' }, pv.charCount ? `${pv.charCount} 字符` : 'V2.0.0-cleanroom'),
          ].filter(Boolean)),
        ]),
        h('div', { class: 'pk-ss-form-grid' }, [
          h('div', { class: 'pk-ss-field', 'data-ss-prompt-select-wrap': 'true' }, [
            h('label', {}, '选择查看 / 编辑步骤（含全 10 步 Schema 与输出前自查表）'),
            renderThemeSelect({
              value: pv.step,
              options: PROMPT_STEP_OPTIONS,
              aria: '工业指令步骤选择器',
              searchable: false,
              onChange: (val) => {
                pv.editMode = false
                fetchPromptPreview(ctx, val)
              },
            }),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '当前实时装配上下文'),
            h('div', { class: 'pk-ss-card-sub', style: 'padding-top:6px;' }, `赛道=${L.lock.preset} · 漫剧档=${L.lock.adaptMode} · 引擎=${L.lock.targetVideoEngine} (${L.lock.singleShotMaxSec}s上限) · 画幅=${L.lock.aspectRatio}`),
          ]),
        ]),
        h('div', { class: 'pk-ss-step-pills', 'data-ss-step-pills': 'true' }, PROMPT_STEP_OPTIONS.map((o) =>
          h('button', {
            type: 'button',
            class: `pk-ss-pill-btn${pv.step === o.value ? ' is-active' : ''}`,
            'data-ss-prompt-step': o.value,
            title: o.label,
            onClick: () => {
              pv.editMode = false
              fetchPromptPreview(ctx, o.value)
            },
          }, o.short)
        )),
        h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
          ui.btn(pv.loading ? '正在装配 V2.0.0 指令...' : '刷新当前步骤完整指令', () => fetchPromptPreview(ctx), { kind: 'primary', size: 'sm', disabled: pv.loading }),
          ui.btn(pv.editMode ? '保存覆盖并返回查看' : '在线编辑微调此步指令', () => {
            if (pv.editMode) {
              pv.customOverrides[pv.step] = { replaceSystemPrompt: pv.text }
              pv.charCount = pv.text.length
              pv.editMode = false
              PK.toast(`已保存 ${pv.step} 的热加载自定义指令（${pv.charCount} 字符）`, 'success')
            } else {
              pv.editMode = true
            }
            ctx.update()
          }, { size: 'sm' }),
          hasCustomForStep ? ui.btn('恢复官方 V2.0 原版', () => {
            delete pv.customOverrides[pv.step]
            pv.editMode = false
            fetchPromptPreview(ctx)
            PK.toast(`已恢复 ${pv.step} 官方 V2.0.0 原版指令`, 'info')
          }, { size: 'sm' }) : null,
          ui.btn('复制指令全文', async () => {
            if (!pv.text) await fetchPromptPreview(ctx)
            if (L.promptViewer.text && navigator.clipboard) {
              await navigator.clipboard.writeText(L.promptViewer.text).catch(() => {})
              PK.toast(`已复制 ${L.promptViewer.step} V2.0 工业指令（${L.promptViewer.charCount} 字符）`, 'success')
            }
          }, { size: 'sm' }),
          ui.btn('导入自定义 JSON', () => importPromptsJsonAction(ctx), { size: 'sm' }),
          ui.btn('导出 V2.0.0 全 10 步 JSON', () => exportPromptsJsonAction(ctx), { size: 'sm' }),
        ].filter(Boolean)),
        pv.error ? h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;color:var(--pk-err);' }, `提示：${pv.error}`) : null,
        pv.editMode
          ? h('textarea', {
              class: 'pk-ss-textarea pk-ss-textarea--code',
              style: 'margin-top:10px;min-height:340px;',
              rows: 18,
              value: pv.text,
              onInput: (e) => { pv.text = e.target.value; pv.charCount = pv.text.length },
            })
          : h('pre', { class: 'pk-ss-prompt-pre', 'data-ss-prompt-pre': 'true' }, pv.text || '点击「刷新当前步骤完整指令」或上方任意 10 步胶囊，查看 V2.0.0 极尽详尽工业级系统提示词。'),
      ]),
    ])
  }

  /* ------------------------------------------------------------------ 注册为原生战情室面板 */
  registerPanel('storyStudio', {
    title: '制片导演舱',
    en: 'STORY STUDIO · V2.0',
    idx: 'SS',
    icon: 'film',
    kind: 'modal',
    size: 'lg',
    group: 'tools',
    order: 15,
    desc: 'V2.0 AI 剧本写作/六维润色 + 五道立项锁 + 八步制片流水线 + 9项机检门禁（三皮肤明暗自适应）',
    needsProject: false,
    aliases: { story: {}, wedding: {}, storyboard: {}, director: {} },
    mount(ctx) {
      if (!ctx.local.initialized) {
        Object.assign(ctx.local, createInitialState(), { initialized: true })
      }
      ctx.local._visHandler = () => {
        if (!document.hidden && ctx.local._stageCv && ctx.local._stageCv.isConnected && !ctx.local._rafId) {
          startStageLoop(ctx, ctx.local._stageCv)
        }
      }
      document.addEventListener('visibilitychange', ctx.local._visHandler)
    },
    unmount(ctx) {
      if (ctx.local._rafId) {
        cancelAnimationFrame(ctx.local._rafId)
        ctx.local._rafId = 0
      }
      if (ctx.local._visHandler) {
        document.removeEventListener('visibilitychange', ctx.local._visHandler)
        ctx.local._visHandler = null
      }
    },
    render(ctx) {
      const L = ctx.local
      if (!L.initialized) Object.assign(L, createInitialState(), { initialized: true })

      const stageCanvas = h('canvas', { class: 'pk-ss-stage-cv' })
      queueMicrotask(() => {
        if (stageCanvas.isConnected) startStageLoop(ctx, stageCanvas)
        else requestAnimationFrame(() => startStageLoop(ctx, stageCanvas))
      })

      const activeView =
        L.tab === 'craft' ? renderCraftTab(ctx) :
        L.tab === 'lock' ? renderLockTab(ctx) :
        L.tab === 'script' ? renderScriptTab(ctx) :
        L.tab === 'assets' ? renderAssetsTab(ctx) :
        L.tab === 'storyboard' ? renderStoryboardTab(ctx) :
        L.tab === 'prompts' ? renderPromptsTab(ctx) :
        renderQcTab(ctx)

      const lastExec = L.lastStepExecution
      const execLabel = L.executionMode === 'real_llm'
        ? `真实 LLM${lastExec?.model ? ` (${lastExec.model})` : ''} · 返修 ${Number(lastExec?.repairAttempts || 0)} 轮`
        : '离线草稿 (offline_fallback)'

      ctx.foot([
        ui.hint('V2.1 极尽详尽工业级导演舱 · 0元 Magpie 生图 + 0元 IndexTTS-2.5 声纹锁 + 双模式声画强拍快切 · 严守 allowPaidFallback=false 硬熔断。'),
        ui.spacer(),
        ui.btn('运行 11 项本地机检', () => runLocalQcAction(ctx), { size: 'sm', kind: 'ghost' }),
      ])

      return h('div', { class: 'pk-ss-wrap' }, [
        h('div', { class: 'pk-ss-stage-card' }, [
          stageCanvas,
          h('div', { class: 'pk-ss-stage-bar' }, [
            h('span', { class: 'pk-ss-guard-pill' }, [
              h('i', { class: 'pk-ss-dot' }),
              h('span', {}, 'ALLOW_PAID_FALLBACK = FALSE · 零静默扣费保护'),
            ]),
            h('div', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;' }, [
              h('span', { class: `pk-ss-badge ${L.executionMode === 'real_llm' ? 'is-acc' : 'is-warn'}` }, execLabel),
              h('span', { class: 'pk-ss-mono', style: 'opacity:0.75;' }, `V2.0.0 · STEP 0${L.activeStep} / 08 · 三皮肤明暗自适应`),
            ]),
          ]),
        ]),
        h('div', { class: 'pk-ss-tabs' }, TABS.map((t) =>
          h('button', {
            type: 'button',
            class: `pk-ss-tab${L.tab === t.id ? ' is-active' : ''}`,
            'data-ss-tab': t.id,
            onClick: () => {
              L.tab = t.id
              if (t.id === 'prompts' && !L.promptViewer.text && !L.promptViewer.loading) {
                fetchPromptPreview(ctx)
              } else {
                ctx.render()
              }
            },
          }, [
            h('span', { class: 'pk-ss-tab-num' }, t.num),
            h('span', {}, t.label),
          ])
        )),
        activeView,
      ])
    },
  })
})()
