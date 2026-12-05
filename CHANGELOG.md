# 更新日志 / Changelog

本文档记录 **禾杨视频工坊（`dsh-video-workbench`）** 的正式版本演进与核心能力里程碑。  
Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 & Merziller (子墨) · MIT License。

---

## [v2.0.0] - 2026-12-06

> **V2.0.0 正式封版**：全 10 步工业制片指令体系 · 情感声纹锁 IndexTTS-2.5 · Seedance 2.0 15s 原生音画同出 · 电影章节花字/竖排金句引擎 · 强拍快切与免费 Magpie 多图锁脸 · 三皮肤导演舱三声画模式全面落地。

### 核心新增与升级

1. **V2.0.0 全 10 步工业制片指令体系（`packages/dsh-tool-media/prompts/`）**
   - 新增双剧本前置工坊：`step0a_script_writing`（AI 原创剧本写作，`script-craft.js`）与 `step0b_script_polish`（六维外科手术级多轮润色），强化黄金前 3 秒留人钩子、结尾强留存/互动钩子、可见性三角、双通道微表情、打斗冲击动力学与角色分层防撞。
   - 新增第 4 主赛道 `urban_suspense`（现代悬疑都市爽剧，`track-urban-suspense.js`），与婚礼三生三世微电影（`wedding_film`）、小说/推文漫剧 3 档改编（`comic_drama`）、定制音乐 MV（`music_mv`）并行协同，100% 向下兼容 V1.0 所有导出与 8 步调用。
   - 新增 `model-routing.js` 工业模型优先级路由指南与 7 大视频引擎语法适配矩阵；本地机检门禁扩充至 8+ 项硬校验（新增 I2V 静态外貌堆砌拦截、180° 越轴拦截与首尾钩子预警）。

2. **情感声纹锁 `IndexTTS-2.5` 去串音防拉速（`packages/dsh-tool-local-tts/` & `scripts/tts-bridge.py` / `scripts/tts-server.py`）**
   - 根治跨人/跨语种 `emoRefAudio` 串音与声音畸变问题（`resolveSafeEmotionReferenceAudio`），支持 6 维标准情绪向量（`neutral / tender / sorrow / joy / intense / whisper`）。
   - 新增 `computeSafeTargetDurationControl` 安全变速护栏，严格钳制语速调节在 `0.94x ~ 1.08x`（`SAFE_TTS_SPEED_RANGE`），杜绝机器拉速变形。
   - 新增配音引擎分级保护与静默降级硬拦截（`TTS_SILENT_DOWNGRADE_BLOCKED`）：本机 `IndexTTS-2.5` 可用时严禁静默降级至 `Edge-TTS`。

3. **`Seedance 2.0/2.5` 15s 原生音画同出 & 原生音轨提取混音（`cloud-media.js` & `audio-synth.js`）**
   - 完整组装 `Seedance 2.0/2.5`（4~15s + `generate_audio` + 首尾帧 + 多参考图 + V2V）、可灵 2.6（`sound=on`）、OpenAI Sora 2（`with_audio`）原生音画同出请求协议与能力矩阵。
   - 下载视频后经真实 `ffprobe` 实测音频流并自动抽取原生音轨（`probeAndExtractVideoAudio`，根除硬编码 `hasAudioTrack: false` 误判），通过 `mixNativeAudioWithBgm` 实现原生对白/环境音与高燃 BGM 的侧链闪避混音。

4. **电影章节压屏花字 & 竖排金句引擎（`story-production-pipeline.js`）**
   - 新增 `buildCinemaTitleOverlayAss` 与 `renderCinemaTitleOverlayOnVideo`，支持三世入场大字章节压屏花字与悲情竖排金句 ASS 自动排版，严格适配 16:9 / 9:16 平台安全区并由本地 FFmpeg 直接烧录成片。

5. **`beat-analyzer.js` 强拍快切 + 免费本机 Magpie 多图锁脸**
   - 新增 `generateBeatCutStoryboardShots` 与 `renderBeatCutMasterVideo`，实现基于 `beat-analyzer.js` 强拍检测的高燃快切剪辑闭环。
   - 接入免费本机 Magpie（`http://127.0.0.1:3425/v1`）多图参考生图锁脸与纯 JS PNG 多图参考拼板（`buildCompositeReferenceBoardPng`），压低前期打磨算力成本。

6. **导演舱三皮肤 UI 修复 & 三模式声画策略（`66-story-studio.js` / `66-story-studio.css` / `kit.js` / `kit.css`）**
   - 制片导演舱原生支持三种声画策略自由切换：
     - **模式 S（首推）· 音画同出（`native_audio_video`）**：跳过外部 TTS/口型，保留原生音轨并自动与 BGM 闪避混音；
     - **模式 A · 高燃旁白解说（`narration_beatcut`）**：纯净单一声纹锁旁白 + 闭口零张嘴 + 强拍快切；
     - **模式 B · 本机口型实验（`dialogue_lipsync`）**：内置动态长镜头防呆警示。
   - 全面修复三套作战大屏皮肤（`prism-lab` / `nova-deck` / `ink-loom`）在导演舱页签、控件间距与主题语义变量上的细节问题。

### 测试与自检验真

- `node scripts/run-selftest.mjs --json`：**9/9 PASS**（含 9 组 Wave 1B / V2.0 契约回归与新增 `test-voice-casting-beatcut.mjs`、`test-seedance-native-av-tts-fix.mjs`）。
- `npm run pack:check`：**PASS**（0 密钥、0 个人路径、0 临时垃圾）。

---

## [v0.9.0] - 2026-12-03

- **洁净室 V1.0.0 工业级八步制片导演舱**：五道前置立项锁、婚礼三世/小说漫剧 3 档/定制音乐 MV 模块化提示词体系、逐步骤输出合同校验与自动返修闭环（`story-contract-validator.js`）、6 项本地机检与 `ADU-P1-03` 8 规则时间线预检。
- **安全预览沙箱（`ADU-P0-01` & `ADU-P0-02`）**：内容指纹与产出指纹分离、`protocolVersion: 2` 7 重校验 `dsh-seek` / `dsh-seek-receipt` 协议、`sandbox="allow-scripts"` iframe 与 HMAC 短期 `previewTicket`。
- **`:4399 /api/opc/*` 本机直通接口 & 双键防烧钱硬熔断**：`allow_paid_fallback` / `allowPaidFallback` 默认关闭，双轨算力设置置顶「禾杨算力 + 本机 Magpie + BYOK」。
- **51 个 MCP 工具（DSH 内 49 个）**，三套作战大屏皮肤原生全适配。

---

## [v0.8.1 / v0.8.0] - 2026-11

- `v0.8.1`：启动器自动检测并热替换旧版后台工作台服务，避免升级后页面超时。
- `v0.8.0`：品牌正式升级为 **禾杨视频工坊 · 禾杨智绘出品**（双重版权署名）；新增「AI 剪辑 · 长视频拆条」（`make_short_clips`）、本地语音识别自动安装、配乐从精彩处开始、配音回听校验、片尾声明改为可选。

---

## [v0.7.0] - 2026-11

- 新增「我的动漫形象」讲解员（免费档 / 本地 THA3 显卡档 / 云端档）、「由当前智能体代写」（`host_llm_task`，免 API Key）、口播粗剪、Vlog 节拍高光、模板填空与逐机位画面自检。

---

## [v0.6.0] - 2026-11

- 全新「AI Agent 作战大屏」三套原生皮肤（棱镜实验室 `prism-lab` / 星舰剪辑甲板 `nova-deck` / 墨韵织机 `ink-loom`）、内置 6 画风人物库、AI 看图返工与影核广场开放投稿。

---

## [v0.5.0] - 2026-10

- 无黑窗后台静默守护、影核广场（CinePulse Hub `MOTION.md`）、全品类自适应节拍卡点与 48kHz 声学母带、参考视频左右分屏/拉帘对比播放器与 BYOK 云端媒体中心。
