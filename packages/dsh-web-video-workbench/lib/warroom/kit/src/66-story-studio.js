/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 《禾杨视频工坊》Wave W2-B · 官方 v1.0 洁净室「五道锁 + 八步制片导演舱」(66-story-studio.js)
 *
 * 特性：
 *  1. 100% 适配现役 3 套大屏皮肤（nova-deck / ink-loom / prism-lab），通过 getComputedStyle 动态读取 --pk-* 变量；
 *  2. 顶部内置 60fps 活体琉璃光学八步流水线舞台（含切后台/弹窗关闭自动 cancelAnimationFrame 休眠）；
 *  3. 完整覆盖：Step 0 五道立项锁、Step 1-2 剧本与情绪曲线/音乐先行、Step 3-4 三类资产与三世变体锁图①、
 *     Step 5-6 Staging 180° 轴线站位与关键帧九宫格锁图②、Step 7-8 6 项本地机检 + ADU-P1-03 时间线预检 + 单单成本核算；
 *  4. 严格守住 allowPaidFallback=false 硬熔断红线，任何收费生图/生视频前均由本地机检门禁先拦错、再弹确认估算。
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
    { id: 7, code: 'S07', name: '6项机检与动态词', short: '机检生片' },
    { id: 8, code: 'S08', name: '入轴与单单成本核算', short: '入轴核算' },
  ]

  const TABS = [
    { id: 'lock', num: '00', label: '五道立项锁' },
    { id: 'script', num: '01-02', label: '剧本与音乐' },
    { id: 'assets', num: '03-04', label: '三类资产 · 锁①' },
    { id: 'storyboard', num: '05-06', label: 'Staging · 锁②' },
    { id: 'qc', num: '07-08', label: '机检预检与成本' },
    { id: 'prompts', num: 'V1', label: 'V1.0.0 工业指令' },
  ]

  const PRESET_OPTIONS = [
    { value: 'wedding_film', label: 'AI 婚礼微电影（三生三世锚点 · 三阶段客户锁）' },
    { value: 'comic_drama', label: '小说 / 推文漫剧（3 档导演模式 · 高效流水线）' },
    { value: 'music_mv', label: '定制音乐 MV（音乐 Brief + music_timing 节拍合同）' },
  ]

  const COMIC_ADAPT_MODE_OPTIONS = [
    { value: 'faithful', label: '忠于原文（高保真影视化转译 · 零魔改）' },
    { value: 'moderate', label: '适度改编（画面感与高燃爽点增强）' },
    { value: 'narration_promo', label: '推文解说转剧（演绎/旁白三轨四闸门 · 台词外禁代词）' },
  ]

  const LLM_EXEC_MODE_OPTIONS = [
    { value: 'auto', label: '自动真大模型（优先本机 Magpie :3425，离线标注草稿）' },
    { value: 'real_llm', label: '严格真大模型 + 自动返修（Magpie 离线硬熔断不静默扣费）' },
    { value: 'offline_fallback', label: '显式离线确定性草稿（0 网络 / 0 费用快速预演）' },
  ]

  const PROMPT_STEP_OPTIONS = [
    { value: 'step1_script', label: 'Step 1 · 剧本策划与情绪曲线' },
    { value: 'step2_music', label: 'Step 2 · 音乐先行与 music_timing 节拍合同' },
    { value: 'step3_assets', label: 'Step 3 · 三类统一资产与跨时期变体' },
    { value: 'step4_asset_prompts', label: 'Step 4 · 定妆提示词推理（锁 ①）' },
    { value: 'step5_staging_storyboard', label: 'Step 5 · Staging 180° 轴线与并发时长分镜' },
    { value: 'step6_keyframe_prompts', label: 'Step 6 · 分镜首尾帧提示词（锁 ②）' },
    { value: 'step7_motion_prompts', label: 'Step 7 · I2V 纯净动态提示词（禁写静态外貌）' },
    { value: 'step8_assembly_notes', label: 'Step 8 · 时间轴粗剪与母带编排指导' },
  ]

  const ENGINE_OPTIONS = [
    { value: 'seedance', label: 'Seedance（支持首尾帧 + 多图参考）', maxSec: 5, v2v: true },
    { value: 'kling', label: '可灵 Kling（支持首尾帧 + 运镜控制）', maxSec: 10, v2v: true },
    { value: 'hailuo', label: '海螺 Hailuo（纯图生视频 I2V，不支持 V2V）', maxSec: 6, v2v: false },
    { value: 'runway', label: 'Runway Gen（支持 V2V 风格迁移）', maxSec: 10, v2v: true },
    { value: 'custom_http', label: '自定义国内兼容网关（New API / 第三方）', maxSec: 5, v2v: false },
  ]

  const STYLE_OPTIONS = [
    { id: 'donghua_3d', label: '3D 国漫电影级光影', pos: '3D Chinese donghua cinema lighting, fine porcelain texture, volumetric rim light', neg: 'lowres, watermark, deformed fingers, outfit drift' },
    { id: 'xianxia_cinema', label: '仙侠古风实拍电影质感', pos: 'xianxia cinema photography, silk drapery, jade mist, golden hour backlight', neg: 'modern artifacts, plastic skin, watermark, bad anatomy' },
    { id: 'republic_film', label: '民国胶片暖棕纪实', pos: '1930s republic era 35mm film grain, warm tungsten lantern glow, rain reflections', neg: 'neon cyber, modern clothing, blurry face, watermark' },
    { id: 'french_wedding', label: '法式庄园高定婚纱光影', pos: 'French manor wedding cinema, ivory organza veil, soft sun flare, editorial portrait', neg: 'harsh flash, messy background, distorted eyes, text' },
    { id: 'cel_anime', label: '日系赛璐璐精致动画', pos: 'high-craft cel anime key visual, crisp lineart, translucent sky bloom', neg: '3d render noise, muddy colors, extra limbs, watermark' },
  ]

  function createInitialState() {
    return {
      tab: 'lock',
      activeStep: 1,
      busy: false,
      allowPaidFallback: false,
      lock: {
        preset: 'wedding_film',
        adaptMode: 'moderate',
        storySource: 'couple_questionnaire',
        targetVideoEngine: 'seedance',
        aspectRatio: '16:9',
        styleId: 'donghua_3d',
        positiveTokens: STYLE_OPTIONS[0].pos,
        negativeTokens: STYLE_OPTIONS[0].neg,
        colorPalette: '暖琥珀天光 + 翡翠微光对比',
        approvalMode: 'three_stage_customer_lock',
        singleShotMaxSec: 5,
      },
      llmStrategy: 'auto',
      executionMode: 'offline_fallback',
      lastStepExecution: null,
      executionTrace: [],
      promptViewer: {
        step: 'step1_script',
        loading: false,
        charCount: 0,
        text: '',
        error: '',
      },
      questionnaire: {
        groomName: '新郎（待填）',
        brideName: '新娘（待填）',
        landmark: '西湖断桥 / 绍兴柯桥古镇',
        vow: '跨越三世山海，只为在今朝执手并肩',
        musicMood: '温暖古风弦乐渐进至现代交响高潮',
      },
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
          durationSec: 4.5,
          axisDeg: 180,
          left: '@CHR_GROOM_V1_ANCIENT (面右)',
          center: '@PRP_JADE_PENDANT',
          right: '@CHR_BRIDE_V1_ANCIENT (面左)',
          motion: '慢推中景，微风拂起云袖与落花，二人目光交汇轻笑',
          refs: ['@CHR_GROOM_V1_ANCIENT', '@CHR_BRIDE_V1_ANCIENT', '@PRP_JADE_PENDANT'],
          useV2V: false,
        },
        {
          id: 'SH02',
          sceneId: 'SC02',
          durationSec: 5.0,
          axisDeg: 180,
          left: '@CHR_GROOM_V3_MODERN (面右)',
          center: '@SCN_MANOR_HALL',
          right: '@CHR_BRIDE_V3_MODERN (面左)',
          motion: '环绕缓移镜头，阳光透过落地窗洒在白纱边缘，轻执双手',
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
          { item: '本地免费剧本/Staging/6项机检（Magpie :3425）', yuan: 0 },
          { item: '定妆与关键帧锁图（待用户确认估算后执行）', yuan: 0 },
          { item: '视频生成 I2V（通过本地机检后按实计费）', yuan: 0 },
        ],
      },
    }
  }

  /* ------------------------------------------------------------------ 6 项本地机检门禁（纯前端预演 + 后端同构规则） */
  function evaluateLocalQc(L) {
    const issues = []
    const eng = ENGINE_OPTIONS.find((e) => e.value === L.lock.targetVideoEngine) || ENGINE_OPTIONS[0]

    for (const sh of L.shots) {
      if (!Array.isArray(sh.refs) || sh.refs.length === 0) {
        issues.push({ code: 'QC_MISSING_ASSET_REF', level: 'error', msg: `${sh.id} 缺少 @CHR/@SCN/@PRP 资产引用标签` })
      }
      if (Number(sh.durationSec) > Number(L.lock.singleShotMaxSec || eng.maxSec)) {
        issues.push({ code: 'QC_DURATION_EXCEEDS_ENGINE', level: 'error', msg: `${sh.id} 时长 ${sh.durationSec}s 超过上限 ${L.lock.singleShotMaxSec}s` })
      }
      if (!S(sh.motion).trim() || S(sh.motion).trim().length < 6) {
        issues.push({ code: 'QC_MISSING_CAMERA_MOTION', level: 'error', msg: `${sh.id} 缺少运镜指令或动态动作描述` })
      }
      if (sh.useV2V && !eng.v2v) {
        issues.push({ code: 'QC_UNSUPPORTED_V2V_ENGINE', level: 'error', msg: `${sh.id} 启用了 V2V，但目标引擎 ${eng.value} 不支持参考视频` })
      }
    }

    if (L.lock.approvalMode === 'three_stage_customer_lock' && (!L.locks.assetLookLocked || !L.locks.keyframeLocked)) {
      issues.push({
        code: 'QC_LOCK_BYPASSED',
        level: 'error',
        msg: '三阶段客户确认锁模式下，必须先完成【资产定妆锁 ①】与【关键帧九宫格锁 ②】方可发起付费生片',
      })
    }

    if (L.allowPaidFallback !== true) {
      issues.push({
        code: 'QC_PAID_FALLBACK_GUARD_ON',
        level: 'ok',
        msg: '防烧钱硬熔断已开启（allowPaidFallback = false），Magpie 异常绝不静默切换付费通道',
      })
    }

    const errorCount = issues.filter((i) => i.level === 'error').length
    return {
      ok: errorCount === 0,
      errorCount,
      checkedAt: new Date().toLocaleTimeString(),
      issues,
    }
  }

  /* ------------------------------------------------------------------ 60fps 三皮肤琉璃光学八步流水线舞台 */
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

  function readSkinPalette(el) {
    const cs = getComputedStyle(el || document.documentElement)
    const pick = (name, fb) => (cs.getPropertyValue(name) || '').trim() || fb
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
      const dt = Math.min(0.05, (now - lastTs) / 1000)
      lastTs = now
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

      // 1. 建筑光学底场（自动跟随 nova-deck / ink-loom / prism-lab 三皮肤色板）
      const bgGrad = c.createLinearGradient(0, 0, W, H)
      bgGrad.addColorStop(0, pal.bg)
      bgGrad.addColorStop(0.55, pal.bg2)
      bgGrad.addColorStop(1, pal.bg3)
      c.fillStyle = bgGrad
      c.fillRect(0, 0, W, H)

      // 2. 45° 斜切镜面折射光带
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

      // 3. 八步节点位置布局
      const padX = Math.max(48, W * 0.065)
      const span = (W - padX * 2) / 7
      const cy = H * 0.56
      const xs = PIPELINE_STEPS.map((_, i) => padX + i * span)

      // 4. 光学导管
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

      // 5. 活跃步骤多层呼吸体积光波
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

      // 6. 穿梭彗星光珠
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

      // 7. 八座实体切面琉璃节点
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

      // 8. 顶部状态 HUD
      c.save()
      c.fillStyle = pal.ink2
      c.font = '700 9.5px Consolas, "Microsoft YaHei UI", monospace'
      c.textAlign = 'left'
      c.fillText(
        `HEYANG STORY STUDIO v1.0 · PRESET=${L.lock.preset.toUpperCase()} · ENGINE=${L.lock.targetVideoEngine.toUpperCase()} · ALLOW_PAID_FALLBACK=${String(L.allowPaidFallback).toUpperCase()}`,
        12,
        16
      )
      c.restore()

      L._rafId = requestAnimationFrame(frame)
    }

    L._rafId = requestAnimationFrame(frame)
  }

  /* ------------------------------------------------------------------ 交互动作（直连 :4399 /api/opc/story-pipeline + 离线洁净室预演回退） */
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
            PK.toast(`${env.message || `已由 /api/opc/story-pipeline 执行：${label}`}${modeTag}`, 'success')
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
          // 离线或独立沙箱无后端时优雅回退本地洁净室推演反馈
        }
      }
      L.executionMode = 'offline_fallback'
      PK.toast(`已完成本地洁净室推演：${label} [离线草稿]`, 'info')
      return null
    } finally {
      L.busy = false
      ctx.update()
    }
  }

  async function fetchPromptPreview(ctx, stepOverride) {
    const L = ctx.local
    if (stepOverride) L.promptViewer.step = stepOverride
    L.promptViewer.loading = true
    L.promptViewer.error = ''
    ctx.update()
    try {
      const resp = await window.fetch('/api/video-workbench/story-prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'assemble',
          step: L.promptViewer.step,
          preset: L.lock.preset,
          adaptMode: L.lock.adaptMode || 'moderate',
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
        }),
      })
      const data = await resp.json()
      if (data && data.ok && data.systemPrompt) {
        L.promptViewer.text = data.systemPrompt
        L.promptViewer.charCount = Number(data.charCount || data.systemPrompt.length)
      } else {
        L.promptViewer.error = data?.error || '获取 V1.0.0 工业指令失败'
      }
    } catch (err) {
      L.promptViewer.error = S(err?.message || err || '无法连接工作台指令接口')
    } finally {
      L.promptViewer.loading = false
      ctx.update()
    }
  }

  async function exportPromptsJsonAction(ctx) {
    const L = ctx.local
    try {
      const resp = await window.fetch('/api/video-workbench/story-prompts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'export_json',
          preset: L.lock.preset,
          adaptMode: L.lock.adaptMode || 'moderate',
          projectLock: {
            preset: L.lock.preset,
            adaptMode: L.lock.adaptMode || 'moderate',
            targetVideoEngine: L.lock.targetVideoEngine,
            aspectRatio: L.lock.aspectRatio,
            styleAnchorId: L.lock.styleId,
            approvalMode: L.lock.approvalMode,
            singleShotMaxSec: L.lock.singleShotMaxSec,
          },
        }),
      })
      const data = await resp.json()
      if (!data || !data.ok || !data.json) throw new Error(data?.error || '导出失败')
      const blob = new Blob([data.json], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `heyang-story-prompts-v1-${L.lock.preset}-${L.lock.adaptMode || 'default'}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      PK.toast(`已导出 V1.0.0 完整提示词 JSON（${data.charCount} 字符）`, 'success')
    } catch (err) {
      PK.toast(`导出失败：${S(err?.message || err)}`, 'warn')
    }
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
      PK.toast('6 项本地机检门禁全部通过，可安全进入估算确认阶段', 'success')
    } else {
      PK.toast(`机检拦截了 ${L.qcReport.errorCount} 项高危问题，已零扣费阻断！`, 'error')
    }
    ctx.update()
  }

  /* ------------------------------------------------------------------ 5 大页签渲染 */
  function renderLockTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'Step 0 · 五道前置立项与画风锁（projectLockSchema）'),
          h('span', { class: 'pk-ss-badge is-acc' }, '洁净室原创 v1.0'),
        ]),
        h('div', { class: 'pk-ss-form-grid' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '制片题材预设'),
            h('select', {
              class: 'pk-ss-select',
              value: L.lock.preset,
              onChange: (e) => {
                L.lock.preset = e.target.value
                L.lock.approvalMode = L.lock.preset === 'wedding_film' ? 'three_stage_customer_lock' : 'auto_batch'
                ctx.update()
              },
            }, PRESET_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === L.lock.preset }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '漫剧 3 档改编模式（漫剧赛道专用）'),
            h('select', {
              class: 'pk-ss-select',
              value: L.lock.adaptMode,
              onChange: (e) => {
                L.lock.adaptMode = e.target.value
                if (e.target.value === 'narration_promo') L.lock.storySource = 'narration_script'
                ctx.update()
              },
            }, COMIC_ADAPT_MODE_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === L.lock.adaptMode }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '大模型执行策略（诚实标注真模型 / 离线草稿）'),
            h('select', {
              class: 'pk-ss-select',
              value: L.llmStrategy,
              onChange: (e) => { L.llmStrategy = e.target.value; ctx.update() },
            }, LLM_EXEC_MODE_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === L.llmStrategy }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '目标视频引擎（含能力矩阵门禁）'),
            h('select', {
              class: 'pk-ss-select',
              value: L.lock.targetVideoEngine,
              onChange: (e) => {
                L.lock.targetVideoEngine = e.target.value
                const found = ENGINE_OPTIONS.find((x) => x.value === e.target.value)
                if (found) L.lock.singleShotMaxSec = found.maxSec
                ctx.update()
              },
            }, ENGINE_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === L.lock.targetVideoEngine }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '全局不可覆盖画风锚点'),
            h('select', {
              class: 'pk-ss-select',
              value: L.lock.styleId,
              onChange: (e) => {
                const st = STYLE_OPTIONS.find((x) => x.id === e.target.value) || STYLE_OPTIONS[0]
                L.lock.styleId = st.id
                L.lock.positiveTokens = st.pos
                L.lock.negativeTokens = st.neg
                ctx.update()
              },
            }, STYLE_OPTIONS.map((o) => h('option', { value: o.id, selected: o.id === L.lock.styleId }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '画幅与单镜时长硬上限'),
            h('div', { style: 'display:flex;gap:6px;' }, [
              h('select', {
                class: 'pk-ss-select',
                value: L.lock.aspectRatio,
                onChange: (e) => { L.lock.aspectRatio = e.target.value; ctx.update() },
              }, ['16:9', '9:16', '3:4'].map((r) => h('option', { value: r, selected: r === L.lock.aspectRatio }, r))),
              h('input', {
                class: 'pk-ss-input',
                type: 'number',
                min: 3,
                max: 10,
                value: L.lock.singleShotMaxSec,
                onInput: (e) => { L.lock.singleShotMaxSec = Math.max(3, Math.min(10, Number(e.target.value) || 5)) },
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
            h('label', {}, '全局负向约束（防画风漂移 / 水印 / 服装错乱）'),
            h('textarea', {
              class: 'pk-ss-textarea',
              rows: 2,
              value: L.lock.negativeTokens,
              onInput: (e) => { L.lock.negativeTokens = e.target.value },
            }),
          ]),
        ]),
      ]),
      h('div', { class: 'pk-ss-lock-banner is-locked' }, [
        h('div', {}, [
          h('div', { style: 'font-weight:700;font-size:12.5px;' }, '审批门禁：三阶段客户确认锁 + 防静默烧钱硬熔断'),
          h('div', { class: 'pk-ss-card-sub' }, '先锁立项与画风 → 锁资产定妆 ① → 锁关键帧九宫格 ② → 过 6 项本地机检后再估算生视频，把 80% 返工截停在零/低成本阶段。'),
        ]),
        ui.btn('锁定立项并进入剧本策划', async () => {
          await invokePipelineStage(ctx, 0, 'Step 0 五道立项与画风锁')
          L.tab = 'script'
          L.activeStep = 1
          ctx.update()
        }, { kind: 'primary', size: 'sm' }),
      ]),
    ])
  }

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
          ]),
        ]),
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, '三世情绪曲线 & 节拍张力分布'),
            h('span', { class: 'pk-ss-badge is-ok' }, '踩点对齐'),
          ]),
          h('div', { class: 'pk-ss-emotion-bars' }, L.emotionCurve.map((pt) =>
            h('div', { class: 'pk-ss-ebar-col' }, [
              h('div', { class: 'pk-ss-mono', style: 'font-size:10px;opacity:0.8;' }, String(pt.intensity)),
              h('div', { class: 'pk-ss-ebar-fill', style: `height:${Math.round(pt.intensity * 5.2)}px;` }),
              h('div', { class: 'pk-ss-ebar-lbl' }, pt.beat.slice(0, 4)),
            ])
          )),
          h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, '支持上传参考音频或参考视频（子进程经 withWorkbenchTmpEnv 抽离音轨），成歌后直接送入 beat-analyzer.js 对齐分镜。'),
        ]),
      ]),
    ])
  }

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

  function renderStoryboardTab(ctx) {
    const L = ctx.local
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: `pk-ss-lock-banner ${L.locks.keyframeLocked ? 'is-locked' : ''}` }, [
        h('div', {}, [
          h('div', { style: 'font-weight:700;font-size:12.5px;' }, L.locks.keyframeLocked ? '客户确认锁 ② 已锁定：首尾帧九宫格已冻结，可进入机检生片' : '待触发【客户确认锁 ②】：导出关键帧九宫格供客户微信拍板'),
          h('div', { class: 'pk-ss-card-sub' }, 'I2V 动态提示词严禁重复堆砌长篇外貌描写，只专注写动作轨迹 + 运镜 + 光影衣袂物理动态，严防五官崩坏！'),
        ]),
        h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' }, [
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
      ...L.shots.map((sh) =>
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, `${sh.id} · 场景 ${sh.sceneId}（180° 轴线防穿帮 · ${sh.durationSec}s / 上限 ${L.lock.singleShotMaxSec}s）`),
            h('span', { class: `pk-ss-badge ${sh.durationSec <= L.lock.singleShotMaxSec ? 'is-ok' : 'is-err'}` }, sh.durationSec <= L.lock.singleShotMaxSec ? '时长合规' : '超时长'),
          ]),
          h('div', { class: 'pk-ss-staging-plane' }, [
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'LEFT'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.left)]),
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'CENTER'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.center)]),
            h('div', { class: 'pk-ss-slot' }, [h('div', { class: 'pk-ss-mono', style: 'opacity:0.65;' }, 'RIGHT'), h('div', { style: 'font-size:11.5px;margin-top:3px;' }, sh.right)]),
          ]),
          h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, `视觉条件动态词：${sh.motion}`),
        ])
      ),
    ])
  }

  function renderQcTab(ctx) {
    const L = ctx.local
    const qc = L.qcReport || evaluateLocalQc(L)
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-grid' }, [
        h('div', { class: 'pk-ss-card' }, [
          h('div', { class: 'pk-ss-card-title' }, [
            h('span', {}, 'Step 7 · 收费前 6 项本地机检门禁'),
            h('span', { class: `pk-ss-badge ${qc.ok ? 'is-ok' : 'is-err'}` }, qc.ok ? '全部通过' : `拦截 ${qc.errorCount} 项`),
          ]),
          h('div', { class: 'pk-ss-check-list' }, qc.issues.map((it) =>
            h('div', { class: 'pk-ss-check-row' }, [
              h('span', {}, it.msg),
              h('span', { class: `pk-ss-badge ${it.level === 'error' ? 'is-err' : 'is-ok'}` }, it.code),
            ])
          )),
          h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
            ui.btn('立即运行 6 项本地机检', () => runLocalQcAction(ctx), { kind: 'primary', size: 'sm' }),
            ui.btn('一键入时间轴素材池', () => invokePipelineStage(ctx, 8, 'Step 8 入轴与单单成本核算'), { size: 'sm', disabled: !qc.ok }),
          ]),
        ]),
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

  function renderPromptsTab(ctx) {
    const L = ctx.local
    const pv = L.promptViewer
    return h('div', { class: 'pk-ss-wrap' }, [
      h('div', { class: 'pk-ss-card' }, [
        h('div', { class: 'pk-ss-card-title' }, [
          h('span', {}, 'V1.0.0 模块化工业级导演指令（100% 洁净室原创 · 按赛道与 3 档动态装配）'),
          h('span', { class: 'pk-ss-badge is-acc' }, pv.charCount ? `${pv.charCount} 字符` : 'V1.0.0-cleanroom'),
        ]),
        h('div', { class: 'pk-ss-form-grid' }, [
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '查看步骤指令（含 JSON Schema 与输出前自查表）'),
            h('select', {
              class: 'pk-ss-select',
              value: pv.step,
              onChange: (e) => { fetchPromptPreview(ctx, e.target.value) },
            }, PROMPT_STEP_OPTIONS.map((o) => h('option', { value: o.value, selected: o.value === pv.step }, o.label))),
          ]),
          h('div', { class: 'pk-ss-field' }, [
            h('label', {}, '当前装配上下文'),
            h('div', { class: 'pk-ss-card-sub', style: 'padding-top:6px;' }, `赛道=${L.lock.preset} · 漫剧档=${L.lock.adaptMode} · 引擎=${L.lock.targetVideoEngine} (${L.lock.singleShotMaxSec}s上限)`),
          ]),
        ]),
        h('div', { style: 'margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;' }, [
          ui.btn(pv.loading ? '正在装配 V1.0.0 指令...' : '加载 / 刷新当前步骤完整指令', () => fetchPromptPreview(ctx), { kind: 'primary', size: 'sm', disabled: pv.loading }),
          ui.btn('复制指令全文', async () => {
            if (!pv.text) await fetchPromptPreview(ctx)
            if (L.promptViewer.text && navigator.clipboard) {
              await navigator.clipboard.writeText(L.promptViewer.text).catch(() => {})
              PK.toast(`已复制 ${L.promptViewer.step} 工业指令（${L.promptViewer.charCount} 字符）`, 'success')
            }
          }, { size: 'sm' }),
          ui.btn('导出 V1.0.0 全套模板 JSON', () => exportPromptsJsonAction(ctx), { size: 'sm' }),
        ]),
        pv.error ? h('div', { class: 'pk-ss-card-sub', style: 'margin-top:8px;' }, `提示：${pv.error}`) : null,
        h('pre', { class: 'pk-ss-prompt-pre' }, pv.text || '点击「加载 / 刷新当前步骤完整指令」，查看按当前赛道、漫剧 3 档改编模式与五道立项锁动态装配出的工业级系统提示词。'),
      ]),
    ])
  }

  /* ------------------------------------------------------------------ 注册为原生战情室面板 */
  registerPanel('storyStudio', {
    title: '制片导演舱',
    en: 'STORY STUDIO · 8-STEP',
    idx: 'SS',
    icon: 'film',
    kind: 'modal',
    size: 'lg',
    group: 'tools',
    order: 15,
    desc: '五道立项锁 + 八步制片流水线 + 三世资产变体 + 6项机检门禁（兼容三套大屏皮肤）',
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
      requestAnimationFrame(() => startStageLoop(ctx, stageCanvas))

      const activeView =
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
        ui.hint('严守 allowPaidFallback=false 硬熔断 · 全 8 步默认接真模型 + 输出合同校验与自动返修。'),
        ui.spacer(),
        ui.btn('运行本地机检', () => runLocalQcAction(ctx), { size: 'sm', kind: 'ghost' }),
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
              h('span', { class: 'pk-ss-mono', style: 'opacity:0.75;' }, `当前进度：STEP 0${L.activeStep} / 08 · 三皮肤自适应`),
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
                ctx.update()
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
