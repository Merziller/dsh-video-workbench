/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【禾杨视频工坊 · 工业级 V1.0.0 赛道三：定制音乐 MV 导演指令模块 (packages/dsh-tool-media/prompts/track-music-mv.js)】
 * 100% 洁净室原创编写：覆盖音乐创作 Brief、原创与版权边界约束、标准段落歌词结构、
 * `music_timing` 节拍/段落连续性与边界校验规则、以及强拍情绪区间分镜对齐协议。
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
  const header = [
    '## 【赛道专属导演指令：定制音乐 MV · 音乐先行与节拍合同体系】',
    '核心创作铁律：**先立 `musicBrief` 与版权边界 → 再定词曲段落与精确 `beatSegments` 时间表 → 最后让全部场景、分镜与剪辑点严格对齐音乐节拍与情绪能量曲线**。',
  ]

  if (stepKey === 'step1_script') {
    return [
      ...header,
      '### Step 1 MV 概念剧本与视觉母题规划',
      '1. 围绕音乐主题提炼一条高辨识度的核心视觉意象线索（如“雨夜天台镜面倒影 → 霓虹隧道奔跑 → 光环舞台爆发”），避免零散毫无关联的随机画面拼贴。',
      '2. 情绪曲线 `emotionCurve` 必须按音乐结构起伏设计（蓄势 Intro/Verse → 爬坡 Pre-Chorus → 能量顶峰 Chorus/Drop → 余韵 Outro）。',
      '3. 每场明确标注 `weatherAndLighting` 与主视觉色彩迁移，确保高潮段光影对比度与运动速度显著跃升。',
    ].join('\n')
  }

  if (stepKey === 'step2_music') {
    return [
      ...header,
      '### Step 2 音乐 Brief、版权红线与 `music_timing` 节拍合同（必须全部命中！）',
      '1. **音乐简报 (`musicBrief`) 必含字段**：',
      '   - `method`：`"original_song" | "instrumental" | "melody_rearrangement"`；',
      '   - `genre`（曲风流派）、`mood`（情绪内核）、`vocalStyle`（人声性别与唱腔描述，纯音乐写 `"none"`）、`instruments`（核心器乐编制数组）；',
      '   - `targetDurationSec`（目标全曲时长秒数，与 `beatSegments` 末尾严格对齐）。',
      '2. **原创与版权合规边界 (`rightsNote`)**：',
      '   - 必须明确声明 100% 原创词曲提示，**严禁要求模仿/复刻受版权保护的在世歌手原声或抄袭现成商用热门旋律**，全部改为客观音乐声学特征描述（如“清亮女声、气声质感、120 BPM 合成器流行”）。',
      '3. **标准段落结构歌词 (`lyricsWithSections`)**：',
      '   - 使用标准方括号段落标签：`[Intro]` / `[Verse]` / `[Pre-Chorus]` / `[Chorus]` / `[Bridge]` / `[Outro]`（纯音乐则标明 `[Instrumental]` 与器乐演进提示）。',
      '4. **`music_timing` 节拍段落连续性与边界硬合同**：',
      '   - `beatSegments` 必须至少包含 2 个有序段落，每段含 `{ label, startSec, endSec, energy, bpm }`；',
      '   - **首段起点**：`beatSegments[0].startSec === 0`；',
      '   - **零重叠零断档**：任意相邻两段必须严格满足 `prev.endSec === next.startSec`（允许浮点容差 `<= 0.05s`），绝不允许时间空洞或倒退重叠；',
      '   - **总时长对齐**：最后一段 `endSec` 必须等于 `durationSec`（容差 `<= 0.5s`）；',
      '   - **能量值区间**：每段 `energy` 必须为 `0.0 ~ 1.0` 之间的数字，副歌/高潮段能量须高于前奏铺陈段。',
    ].join('\n')
  }

  if (stepKey === 'step5_staging_storyboard' || stepKey === 'step6_keyframe_prompts') {
    return [
      ...header,
      '### Step 5-6 节拍对齐分镜与视觉脉冲规则',
      '1. **段落与时间窗强绑定**：每一条分镜 `shots[]` 的 `musicSegment` 必须精确匹配 Step 2 中已声明的 `beatSegments[].label`，且镜头切点节奏服从所在段落能量值：',
      '   - 低能量段（`Intro` / `Verse` / `Outro`，`energy < 0.6`）：单镜时长建议 `3.5s ~ singleShotMaxSec`，采用稳健缓推、广角建构或唯美慢摇；',
      '   - 高能量段（`Chorus` / `Drop`，`energy >= 0.75`）：单镜时长收紧至 `2.0s ~ 3.5s`，优先采用踩点急推、弧形环绕、强对比光影切换与前景粒子爆发。',
      '2. **口型与舞台调度区分**：主唱对口型演唱镜头优先中近景/近景正面或微侧构图；纯器乐间奏与重拍段穿插故事剧情镜头与视觉奇观镜头，防止全场枯燥站桩唱歌。',
      `3. **单镜时长硬上限**：严守 \`durationSec <= ${projectLock.singleShotMaxSec || 5}\` 秒，且同场景遵守 180° 空间站位轴线。`,
    ].join('\n')
  }

  return [
    ...header,
    '### Step 3/4/7/8 音乐 MV 资产与动态执行要点',
    '1. 资产设计突出舞台主视觉色盘、标志性道具（麦克风/乐器/发光装置）与高辨识度主唱造型。',
    '2. I2V 动态词（Step 7）强调身体律动、灯光频闪/光柱扫掠、粒子随重低音脉动与精准运镜，严禁堆砌长篇静态外貌描写。',
    '3. Step 8 编排建议必须明确标注高潮踩点剪辑位置、音频母带响度与原生视频静音政策（`drop_native_audio`：以 Step 2 锁定歌曲为唯一主音轨，彻底静音生视频自带杂音）。',
  ].join('\n')
}
