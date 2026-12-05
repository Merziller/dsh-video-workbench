/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V2.0.0 赛道三：定制音乐 MV 导演指令模块 (packages/dsh-tool-media/prompts/track-music-mv.js)】
 * 100% 洁净室原创编写：覆盖音乐创作 Brief、原创与版权边界约束、标准段落歌词结构、
 * 前 3 秒视听脉冲钩子 + 尾镜情绪定格钩子、`music_timing` 节拍/段落连续性与边界校验规则、
 * 以及主唱口型与叙事画面交错编排协议。
 */

export const MV_CREATION_METHODS = Object.freeze([
  'original_song',
  'instrumental',
  'melody_rearrangement',
])

export const MV_SECTION_TAGS = Object.freeze([
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Drop',
  'Instrumental',
  'Outro',
])

export function buildMusicMvTrackPrompt(stepKey, projectLock = {}) {
  const aspect = projectLock.aspectRatio || '9:16'
  const maxSec = projectLock.singleShotMaxSec || 5

  const header = [
    '## 【赛道专属导演指令：定制音乐 MV (V2.0.0) · 音乐先行与视听脉冲合同体系】',
    `目标画幅 \`${aspect}\` · 单镜硬上限 \`${maxSec}s\`。`,
    '核心创作铁律：**先立 `musicBrief` 与原创版权边界 → 再定词曲结构、声景分层与零断档 `beatSegments` 节拍表 → 最后让全部场景、镜头运动、剪辑切点与光影脉冲严丝合缝卡在音乐节拍与情绪能量曲线上，前 3 秒用强视听脉冲锁住刷屏观众！**',
  ]

  if (stepKey === 'step0a_script_writing' || stepKey === 'step0b_script_polish' || stepKey === 'step1_script') {
    return [
      ...header,
      '### 音乐 MV 概念剧本与视觉母题规划规范',
      '1. **前 3 秒视听脉冲钩子**：开篇 0~3 秒必须用「重拍光束点亮 / 霓虹雨面跃迁 / 主唱抬头直视镜头伴首个鼓点落下」的极致视听冲击留住观众，杜绝慢吞吞黑屏渐显。',
      '2. **叙事线索与视觉母题统一**：围绕歌曲情绪提炼一条连贯视觉演变线（如“幽暗雨夜镜面孤影 → 霓虹长廊奔跑追光 → 环形光束舞台情绪释放”），并设计 1 件核心符号道具（复古卡带/发光麦架/雨伞/碎片镜面）串联全片，绝不拼凑毫无逻辑的随机炫光图。',
      '3. **双轨交错设计（Performance + Narrative）**：把主唱舞台表演与故事剧情段落按 `Intro/Verse → Pre-Chorus → Chorus/Drop → Outro` 交错排布，确保视觉新鲜度与情绪共鸣双重在线。',
      '4. **结尾余韵定格与收藏转发钩子**：尾镜在音乐最后一个长音/鼓点余韵中慢拉定格高美学画面，留出一句直击心坎的歌词金句，激发观众“单曲循环/收藏背景音”互动。',
    ].join('\n')
  }

  if (stepKey === 'step2_music') {
    return [
      ...header,
      '### Step 2 音乐 Brief、原创版权红线与 `music_timing` 节拍合同（必须全部命中！）',
      '1. **音乐简报 (`musicBrief`) 必含字段**：',
      '   - `method`：`"original_song" | "instrumental" | "melody_rearrangement"`；',
      '   - `genre`（曲风流派）、`mood`（情绪内核）、`vocalStyle`（客观人声声学特征，纯音乐写 `"none"`）、`instruments`（核心器乐编制数组）；',
      '   - `targetDurationSec`（目标全曲时长秒数，与 `beatSegments` 末尾严格对齐）。',
      '2. **原创与版权合规边界 (`rightsNote`)**：',
      '   - 必须明确声明 100% 原创词曲提示，**严禁要求克隆/模仿受版权保护的在世歌手原声或抄袭现成商用旋律**，全部改为客观声学与编曲描述（如“清亮女声带轻气声、118 BPM 复古合成器流行、温暖模拟贝斯线”）。',
      '3. **标准段落结构歌词 (`lyricsWithSections`)**：',
      '   - 必须使用标准方括号段落标签：`[Intro]` / `[Verse]` / `[Pre-Chorus]` / `[Chorus]` / `[Bridge]` / `[Drop]` / `[Outro]`（纯音乐标明 `[Instrumental]` 与器乐推进提示），且副歌歌词画面感强、韵脚顺畅。',
      '4. **`music_timing` 节拍段落连续性与边界硬合同**：',
      '   - `beatSegments` 至少包含 2 个有序段落，每段含 `{ label, startSec, endSec, energy, bpm }`；',
      '   - **首段起点**：`beatSegments[0].startSec === 0`；',
      '   - **零重叠零断档**：任意相邻两段严格满足 `prev.endSec === next.startSec`（允许浮点容差 `<= 0.05s`）；',
      '   - **总时长对齐**：末段 `endSec` 与 `durationSec` 精准对齐（容差 `<= 0.5s`）；',
      '   - **能量拱形**：每段 `energy` 位于 `0.0 ~ 1.0`，副歌/Drop 能量必须显著高于前奏铺陈段。',
    ].join('\n')
  }

  if (stepKey === 'step3_assets' || stepKey === 'step4_asset_prompts') {
    return [
      ...header,
      '### Step 3-4 MV 视觉资产与舞台高定美学规范',
      '1. 主唱与剧情角色须具备高度统一的主题色体系与辨识度剪裁造型（外套完整穿着、零擦边违规词），并共享稳定 `identityGroupId`。',
      '2. 舞台与叙事场景（`@SCN_*`）需明确主副色温与光源装置（如冷青激光阵列、暖琥珀钨丝灯泡墙、雨后镜面反射地坪），核心符号道具（`@PRP_*`）独立建档写清金属/玻璃/发光材质微距细节。',
    ].join('\n')
  }

  if (stepKey === 'step5_staging_storyboard' || stepKey === 'step6_keyframe_prompts') {
    return [
      ...header,
      '### Step 5-6 节拍对齐分镜、口型调度与视觉脉冲规则',
      '1. **段落能量驱动切镜密度**：每条分镜 `shots[]` 的 `musicSegment` 必须精确命中 Step 2 已定义的 `beatSegments[].label`：',
      `   - 低能量段（\`Intro\` / \`Verse\` / \`Outro\`，\`energy < 0.6\`）：单镜 \`3.5s ~ ${maxSec}s\`，使用稳健缓推、广角建立或细腻长焦跟拍；`,
      '   - 爬坡段（`Pre-Chorus`，`0.6 <= energy < 0.78`）：单镜 `2.5s ~ 3.5s`，景别逐步收紧、光比增强；',
      '   - 高潮爆发段（`Chorus` / `Drop`，`energy >= 0.78`）：单镜 `1.8s ~ 3.0s`，采用踩点急推、同侧弧形环绕、低机位仰拍与光柱/粒子爆发。',
      '2. **演唱口型与剧情画面交错**：演唱对口型镜头优选正面或 30° 微侧 MCU/CU；器乐间奏与重拍段切入高概念剧情与视觉奇观镜，杜绝全程枯燥站桩唱歌。',
      `3. **单镜时长与轴线红线**：严守 \`0 < durationSec <= ${maxSec}s\`，同场景严守 180° 空间轴线与色温一致。`,
    ].join('\n')
  }

  return [
    ...header,
    '### Step 7-8 MV 律动动态提示词与纯净母带交付规范',
    '1. Step 7 I2V 动态词专注刻画身体呼吸律动、发丝衣角随重低音脉动、舞台光柱扫掠、水滴/光尘粒子飞舞与踩点运镜，严禁堆砌静态外貌；非演唱画面明确“人物闭口”。',
    '2. Step 8 编排必须锁定 `nativeVideoAudio: "drop_native_audio"`（彻底静音视频模型原生杂音，以 Step 2 锁定音乐为唯一母带 -14 LUFS 主音轨），精确标注副歌踩点硬切与歌词安全区字幕排布。',
  ].join('\n')
}
