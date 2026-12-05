/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 专项离线回归测试（0 外部付费调用）：
 *   1. Seedance 2.0/2.5 (4~15s + generate_audio + 首尾帧 + 多参考图 + V2V) / 可灵 2.6 (sound=on) / OpenAI Sora 2 (with_audio) 请求体组装；
 *   2. 下载视频后经真实 ffprobe 实测音频流并自动抽取原生音轨（彻底根除硬编码 hasAudioTrack: false）；
 *   3. native_audio_video 音画同出流水线：跳过外部 TTS & MuseTalk + 原生音轨与高燃 BGM 侧链闪避混音输出真实可播 MP4；
 *   4. IndexTTS-2.5 根治跨人/跨语种 emoRefAudio 串音畸变 + targetDurationSec 安全变速护栏严格钳制在 0.94x~1.08x；
 *   5. 电影级章节压屏花字（三世入场大字）+ 悲情竖排金句 ASS 生成（16:9 & 9:16 安全区）与真实 FFmpeg 烧录验真；
 *   6. V2.0 3×15s 强冲突三世指令规范、dialogue_lipsync 防呆警示与导演舱三模式 UI 校验。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBinaries, runCommandRedirected, withWorkbenchTmpEnv } from '../packages/shared/index.js'
import {
  generateCloudMediaAsset,
  probeAndExtractVideoAudio,
  VIDEO_PROVIDER_CAPABILITIES,
} from '../packages/dsh-tool-media/cloud-media.js'
import { mixNativeAudioWithBgm } from '../packages/dsh-tool-media/audio-synth.js'
import {
  AUDIO_VISUAL_MODE_META,
  AUDIO_VISUAL_MODES,
  buildProjectLock,
  getDirectorSystemPrompt,
  normalizeAudioVisualMode,
  runScriptPreflightQc,
  STORY_PRESETS,
  VIDEO_ENGINE_CAPABILITIES,
} from '../packages/dsh-tool-media/story-prompt-templates.js'
import {
  buildCinemaTitleOverlayAss,
  buildVisualConditionedMotionPrompt,
  renderBeatCutMasterVideo,
  renderCinemaTitleOverlayOnVideo,
  runStoryPipelineAction,
  synthesizeStoryVoiceAndLipsync,
} from '../packages/dsh-tool-media/story-production-pipeline.js'
import {
  computeSafeTargetDurationControl,
  executeGenerateSpeech,
  resolveSafeEmotionReferenceAudio,
  SAFE_TTS_SPEED_RANGE,
} from '../packages/dsh-tool-local-tts/index.js'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function makeSandbox(prefix = 'dsh-seedance-fix-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function writeSilentWav(outPath, durationSec = 2.0, freqHz = 440) {
  const sampleRate = 24000
  const totalSamples = Math.max(2400, Math.round(durationSec * sampleRate))
  const dataBytes = totalSamples * 2
  const buf = Buffer.alloc(44 + dataBytes)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataBytes, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20)
  buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(sampleRate, 24)
  buf.writeUInt32LE(sampleRate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataBytes, 40)
  for (let i = 0; i < totalSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 9000)
    buf.writeInt16LE(sample, 44 + i * 2)
  }
  writeFileSync(outPath, buf)
  return outPath
}

async function generateRealMp4(outPath, { durationSec = 2, withAudio = true, color = '#1A2438', freqHz = 440, size = '320x180' } = {}) {
  const { ffmpeg } = resolveBinaries()
  const childEnv = withWorkbenchTmpEnv(process.env)
  const args = withAudio
    ? [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=24:d=${durationSec}`,
        '-f', 'lavfi', '-i', `sine=frequency=${freqHz}:sample_rate=48000:duration=${durationSec}`,
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-shortest',
        outPath,
      ]
    : [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=24:d=${durationSec}`,
        '-an',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        outPath,
      ]
  const res = await runCommandRedirected(ffmpeg, args, { env: childEnv, timeoutMs: 45_000 })
  assert.equal(res.code, 0, `生成测试 MP4 失败: ${res.stderr}`)
  assert.equal(existsSync(outPath), true)
  return outPath
}

function makeJsonResp(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    async text() {
      return JSON.stringify(obj)
    },
    async json() {
      return obj
    },
  }
}

function makeBinaryResp(buf, contentType = 'video/mp4') {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': contentType }),
    async arrayBuffer() {
      return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    },
  }
}

test('T1: Seedance 2.0/2.5 (15s + generate_audio + 首尾帧 + 多参考图 + V2V) / 可灵 2.6 (sound=on) / OpenAI Sora 2 请求体组装', async () => {
  const dir = makeSandbox('dsh-t1-cloud-req-')
  try {
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['volcengine-seedance'].maxDurationSec, 15)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['volcengine-seedance'].supportsNativeAudio, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['kling-video'].supportsNativeAudio, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['openai-video'].supportsNativeAudio, true)

    const firstImg = join(dir, 'first.png')
    const lastImg = join(dir, 'last.png')
    const refImg1 = join(dir, 'ref1.png')
    const refImg2 = join(dir, 'ref2.png')
    const refVid = join(dir, 'ref.mp4')
    writeFileSync(firstImg, TINY_PNG)
    writeFileSync(lastImg, TINY_PNG)
    writeFileSync(refImg1, Buffer.concat([TINY_PNG, Buffer.from('r1')]))
    writeFileSync(refImg2, Buffer.concat([TINY_PNG, Buffer.from('r2')]))
    writeFileSync(refVid, Buffer.from('000000186674797069736f6d', 'hex'))

    // 1. Seedance 2.0: 15s + generate_audio:true + first_frame + last_frame + reference_video + reference_image
    let capturedSeedanceBody = null
    const mockMp4Bytes = Buffer.from('000000186674797069736f6d', 'hex')
    const seedanceFetch = async (url, init = {}) => {
      if (String(url).endsWith('/contents/generations/tasks') && init.method === 'POST') {
        capturedSeedanceBody = JSON.parse(init.body)
        return makeJsonResp({ id: 'task-seedance-15s' })
      }
      if (String(url).includes('/contents/generations/tasks/task-seedance-15s')) {
        return makeJsonResp({ status: 'succeeded', content: { video_url: 'https://mock.local/seedance15.mp4' } })
      }
      if (String(url) === 'https://mock.local/seedance15.mp4') {
        return makeBinaryResp(mockMp4Bytes)
      }
      throw new Error(`unexpected url: ${url}`)
    }

    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '0-3s 古风乱世刀剑相击；6-9s 新郎嘶吼“快走，这一世我护你离开！”',
      durationSec: 15,
      aspectRatio: '16:9',
      generateAudio: true,
      firstFramePath: firstImg,
      lastFramePath: lastImg,
      referenceVideoPath: refVid,
      refImagePaths: [refImg1, refImg2],
      providerOverride: {
        providerId: 'volcengine-seedance',
        protocol: 'volcengine-seedance',
        model: 'doubao-seedance-2-0-pro',
        apiKey: 'mock-seedance-key',
      },
      fetchImpl: seedanceFetch,
      pollIntervalMs: 1,
      ledger: false,
      autoBindToScript: false,
    })

    assert.ok(capturedSeedanceBody, 'Seedance 必须发起 POST 提交')
    assert.equal(capturedSeedanceBody.generate_audio, true, 'Seedance 必须透传 generate_audio: true')
    const textPart = capturedSeedanceBody.content.find((c) => c.type === 'text')
    assert.ok(textPart?.text.includes('--duration 15'), `Seedance 时长必须允许 15s，实际: ${textPart?.text}`)
    assert.ok(capturedSeedanceBody.content.some((c) => c.role === 'first_frame'), '应含 first_frame')
    assert.ok(capturedSeedanceBody.content.some((c) => c.role === 'last_frame'), '应含 last_frame')
    assert.ok(capturedSeedanceBody.content.some((c) => c.role === 'reference_video'), '应含 reference_video')
    const refImgsSent = capturedSeedanceBody.content.filter((c) => c.role === 'reference_image')
    assert.equal(refImgsSent.length, 2, 'Seedance 2.0 必须支持首尾帧同时附带多参考图')

    // 2. 可灵 2.6 Audio: 透传 sound: "on"
    let capturedKlingBody = null
    const klingFetch = async (url, init = {}) => {
      if (init.method === 'POST') {
        capturedKlingBody = JSON.parse(init.body)
        return makeJsonResp({ data: { task_id: 'kling-audio-01' } })
      }
      if (String(url).includes('kling-audio-01')) {
        return makeJsonResp({ data: { task_status: 'succeeded', task_result: { videos: [{ url: 'https://mock.local/kling.mp4' }] } } })
      }
      return makeBinaryResp(mockMp4Bytes)
    }
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '民国车站炮火轰鸣与防空警报',
      durationSec: 10,
      withAudio: true,
      providerOverride: {
        providerId: 'kling-video',
        protocol: 'kling-video',
        model: 'kling-v2-6',
        apiKey: 'mock-kling-key',
      },
      fetchImpl: klingFetch,
      pollIntervalMs: 1,
      ledger: false,
      autoBindToScript: false,
    })
    assert.equal(capturedKlingBody?.sound, 'on', '可灵 2.6 必须透传 sound: "on"')

    // 3. OpenAI Sora 2 / Veo 3 兼容协议: 透传 with_audio & generate_audio 且支持 15s
    let capturedOpenAiBody = null
    const openAiFetch = async (url, init = {}) => {
      if (init.method === 'POST') {
        capturedOpenAiBody = JSON.parse(init.body)
        return makeJsonResp({ data: [{ url: 'https://mock.local/sora2.mp4' }] })
      }
      return makeBinaryResp(mockMp4Bytes)
    }
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '现代礼堂钟声与快门定格',
      durationSec: 15,
      generateAudio: true,
      providerOverride: {
        providerId: 'openai-video',
        protocol: 'openai-video',
        model: 'sora-2',
        apiKey: 'mock-openai-key',
      },
      fetchImpl: openAiFetch,
      pollIntervalMs: 1,
      ledger: false,
      autoBindToScript: false,
    })
    assert.equal(capturedOpenAiBody?.duration, 15)
    assert.equal(capturedOpenAiBody?.with_audio, true)
    assert.equal(capturedOpenAiBody?.generate_audio, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T2: 下载视频后真实 ffprobe 实测音频流并自动抽取原生音轨（彻底移除硬编码 hasAudioTrack: false）', async () => {
  const dir = makeSandbox('dsh-t2-native-probe-')
  const origTmp = process.env.TMP
  const origTemp = process.env.TEMP
  try {
    const withAudioMp4 = await generateRealMp4(join(dir, 'src-with-audio.mp4'), { durationSec: 2, withAudio: true, freqHz: 520 })
    const silentMp4 = await generateRealMp4(join(dir, 'src-silent.mp4'), { durationSec: 2, withAudio: false })
    const withAudioBytes = readFileSync(withAudioMp4)
    const silentBytes = readFileSync(silentMp4)

    const makeMockFetch = (bytes) => async (url, init = {}) => {
      if (init.method === 'POST') return makeJsonResp({ id: 'task-probe' })
      if (String(url).includes('/task-probe')) {
        return makeJsonResp({ status: 'succeeded', content: { video_url: 'https://mock.local/delivered.mp4' } })
      }
      return makeBinaryResp(bytes)
    }

    // 有原生音轨视频 → 必须返回 hasAudioTrack: true 并提取真实非空 WAV
    const resAudio = await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '带原生人物对白与音效的 Seedance 视频',
      durationSec: 15,
      generateAudio: true,
      keepNativeAudio: true,
      providerOverride: {
        providerId: 'volcengine-seedance',
        protocol: 'volcengine-seedance',
        model: 'doubao-seedance-2-5-260628',
        apiKey: 'mock-key',
      },
      fetchImpl: makeMockFetch(withAudioBytes),
      pollIntervalMs: 1,
      ledger: false,
      autoBindToScript: false,
    })
    assert.equal(resAudio.hasAudioTrack, true, '带音轨视频必须真实返回 hasAudioTrack: true')
    assert.ok(resAudio.extractedAudioPath && existsSync(resAudio.extractedAudioPath), '必须自动用 FFmpeg 抽取原生音轨文件')
    assert.ok(statSync(resAudio.extractedAudioPath).size > 2048, '抽取的原生音轨 WAV 不得为空')
    assert.equal(resAudio.nativeAudio?.hasAudioTrack, true)
    assert.equal(resAudio.nativeAudio?.kept, true)

    // 静音视频 → 必须真实返回 hasAudioTrack: false, extractedAudioPath: ''
    const resSilent = await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '纯画面静音视频',
      durationSec: 5,
      providerOverride: {
        providerId: 'volcengine-seedance',
        protocol: 'volcengine-seedance',
        model: 'doubao-seedance-2-5-260628',
        apiKey: 'mock-key',
      },
      fetchImpl: makeMockFetch(silentBytes),
      pollIntervalMs: 1,
      ledger: false,
      autoBindToScript: false,
    })
    assert.equal(resSilent.hasAudioTrack, false)
    assert.equal(resSilent.extractedAudioPath, '')

    // 直接探测接口也支持 m4a 格式提取
    const m4aProbe = await probeAndExtractVideoAudio(withAudioMp4, {
      outDir: join(dir, 'm4a-out'),
      format: 'm4a',
    })
    assert.equal(m4aProbe.hasAudioTrack, true)
    assert.ok(m4aProbe.extractedAudioPath.endsWith('.m4a') || m4aProbe.extractedAudioPath.endsWith('.wav'))
    assert.ok(existsSync(m4aProbe.extractedAudioPath))

    // 宿主机 TMP/TEMP 环境变量严禁被污染
    assert.equal(process.env.TMP, origTmp)
    assert.equal(process.env.TEMP, origTemp)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T3: native_audio_video 音画同出流水线跳过 TTS/MuseTalk + 原生音轨与高燃 BGM 侧链混音输出真实 MP4', async () => {
  const dir = makeSandbox('dsh-t3-native-pipeline-')
  try {
    const clip1 = await generateRealMp4(join(dir, 'era1.mp4'), { durationSec: 2, withAudio: true, color: '#1F2C3D', freqHz: 330 })
    const clip2 = await generateRealMp4(join(dir, 'era2.mp4'), { durationSec: 2, withAudio: true, color: '#3B2820', freqHz: 440 })
    const bgmWav = writeSilentWav(join(dir, 'epic-bgm.wav'), 6.0, 220)

    // 1. 初始化音画同出立项锁
    const initRes = await runStoryPipelineAction({
      action: 'init_lock',
      projectId: 'seedance-3era-demo',
      projectDir: dir,
      preset: STORY_PRESETS.WEDDING_FILM,
      payload: {
        audioVisualMode: AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO,
        targetVideoEngine: 'seedance',
        aspectRatio: '16:9',
      },
    })
    assert.equal(initRes.projectLock.audioVisualMode, 'native_audio_video')
    assert.equal(initRes.projectLock.singleShotMaxSec, 15)

    // 2. synthesizeStoryVoiceAndLipsync 必须 0 次调用 TTS 与 MuseTalk，且自动提取各片段原生音轨
    let speechCalls = 0
    let lipsyncCalls = 0
    const fakeState = {
      projectId: 'seedance-3era-demo',
      projectDir: dir,
      projectLock: initRes.projectLock,
      shots: [
        { shotId: 'SH01', sceneId: 'SC01', durationSec: 2, dialogue: '快走，这一世我护你离开！', chapterTitle: '第一世 我护你离开', verticalQuote: '刀剑染尘护卿去，来世白首不相离' },
        { shotId: 'SH02', sceneId: 'SC02', durationSec: 2, dialogue: '拿着婚书，一定要活下去！', chapterTitle: '第二世 我携婚书赴约', verticalQuote: '炮火漫天赴一诺，手执红笺待归人' },
      ],
      clips: [
        { shotId: 'SH01', sceneId: 'SC01', durationSec: 2, videoPath: clip1, dialogue: '快走，这一世我护你离开！', chapterTitle: '第一世 我护你离开', verticalQuote: '刀剑染尘护卿去，来世白首不相离' },
        { shotId: 'SH02', sceneId: 'SC02', durationSec: 2, videoPath: clip2, dialogue: '拿着婚书，一定要活下去！', chapterTitle: '第二世 我携婚书赴约', verticalQuote: '炮火漫天赴一诺，手执红笺待归人' },
      ],
    }

    const synthRes = await synthesizeStoryVoiceAndLipsync(fakeState, {
      generateSpeechFn: async () => {
        speechCalls++
        throw new Error('native_audio_video 不得调用 TTS')
      },
      runLipsyncFn: async () => {
        lipsyncCalls++
        throw new Error('native_audio_video 不得调用 MuseTalk')
      },
    })
    assert.equal(synthRes.skippedTtsAndLipsync, true)
    assert.equal(speechCalls, 0, 'native_audio_video 必须完全跳过外部 TTS')
    assert.equal(lipsyncCalls, 0, 'native_audio_video 必须完全跳过 MuseTalk')
    assert.equal(synthRes.voiceCount, 0)
    assert.equal(synthRes.lipsyncCount, 0)
    assert.equal(synthRes.nativeAudioTracks.length, 2)
    assert.equal(synthRes.nativeAudioTracks.every((t) => t.hasAudioTrack && existsSync(t.extractedAudioPath)), true)

    // 3. mixNativeAudioWithBgm 独立混音验真
    const mixOnly = await mixNativeAudioWithBgm({
      projectDir: dir,
      clips: fakeState.clips.map((c, idx) => ({
        id: c.shotId,
        startSec: idx * 2,
        durationSec: 2,
        nativeAudioFile: c.nativeAudioPath,
      })),
      bgmPath: bgmWav,
      totalDurationSec: 4,
      outputPath: join(dir, 'output', 'native-mix-test.wav'),
    })
    assert.equal(mixOnly.ok, true)
    assert.equal(mixOnly.audioVisualMode, 'native_audio_video')
    assert.equal(mixOnly.nativeAudioTrackCount, 2)
    assert.equal(mixOnly.bgmDuckingApplied, true)
    assert.ok(existsSync(mixOnly.outputPath) && statSync(mixOnly.outputPath).size > 8192)

    // 4. renderBeatCutMasterVideo 端到端渲染真实成片 MP4（含原生音轨+BGM闪避+章节花字竖排金句ASS烧录）
    const renderRes = await renderBeatCutMasterVideo({
      projectDir: dir,
      state: fakeState,
      clips: fakeState.clips,
      bgmPath: bgmWav,
      width: 640,
      height: 360,
      fps: 24,
      audioVisualMode: AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO,
      burnSubtitles: true,
      dryRun: false,
    })
    assert.equal(renderRes.ok, true)
    assert.equal(renderRes.audioVisualMode, 'native_audio_video')
    assert.equal(renderRes.nativeAudioTrackCount, 2)
    assert.equal(renderRes.bgmDuckingApplied, true)
    assert.equal(renderRes.subtitleBurned, true)
    assert.ok(existsSync(renderRes.outputPath) && statSync(renderRes.outputPath).size > 5000)

    // 用 ffprobe 确认成品 MP4 同时有视频流与音频流
    const finalProbe = await probeAndExtractVideoAudio(renderRes.outputPath, { extract: false })
    assert.equal(finalProbe.hasAudioTrack, true, '成品成片必须包含混音后的完整音频流')
    assert.ok(finalProbe.width === 640 && finalProbe.height === 360)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T4: IndexTTS-2.5 默认阻断异人/跨语种 emoRefAudio 串音 + targetDurationSec 安全变速护栏 (0.94x~1.08x)', async () => {
  const dir = makeSandbox('dsh-t4-tts-guard-')
  try {
    const emoDir = join(dir, '情感参考')
    mkdirSync(emoDir, { recursive: true })
    const foreignEmoWav = writeSilentWav(join(emoDir, '高兴.wav'), 1.5, 620)
    const cnSpeakerWav = writeSilentWav(join(dir, 'cn-male-narrator.wav'), 2.0, 180)
    const sameSpeakerEmoWav = writeSilentWav(join(dir, 'cn-male-tender.wav'), 1.5, 190)

    // 1. 纯函数 resolveSafeEmotionReferenceAudio 边界校验
    const rDefaultOff = resolveSafeEmotionReferenceAudio({
      emoRefAudio: foreignEmoWav,
      matchedEmotionAudio: foreignEmoWav,
    })
    assert.equal(rDefaultOff.emoRefAudio, '', '默认 useEmotionRefAudio=false 必须阻断外部 emoRefAudio')
    assert.ok(rDefaultOff.blockedReason.length > 0)

    const rUnconfirmed = resolveSafeEmotionReferenceAudio({
      useEmotionRefAudio: true,
      emoRefAudio: foreignEmoWav,
      confirmSameSpeakerEmoRef: false,
    })
    assert.equal(rUnconfirmed.emoRefAudio, '', '未明确 confirmSameSpeakerEmoRef=true 时必须阻断外部情感参考样本')

    const rConfirmed = resolveSafeEmotionReferenceAudio({
      useEmotionRefAudio: true,
      emoRefAudio: sameSpeakerEmoWav,
      confirmSameSpeakerEmoRef: true,
    })
    assert.equal(rConfirmed.emoRefAudio, resolve(sameSpeakerEmoWav), '显式开启并确认同音色样本时才放行')

    // 2. 纯函数 computeSafeTargetDurationControl 严格钳制在 [0.94, 1.08]
    assert.equal(SAFE_TTS_SPEED_RANGE.min, 0.94)
    assert.equal(SAFE_TTS_SPEED_RANGE.max, 1.08)

    const ctrlTooFast = computeSafeTargetDurationControl({
      text: '这是一段非常长而且充满激烈戏剧张力的三世婚礼解说旁白台词，用来测试极端压缩保护护栏',
      targetDurationSec: 1.0,
      actualDurationSec: 4.2,
    })
    assert.ok(ctrlTooFast.effectiveDurationFactor >= 0.94 && ctrlTooFast.effectiveDurationFactor <= 1.08)
    assert.ok(ctrlTooFast.effectiveSpeed >= 0.94 && ctrlTooFast.effectiveSpeed <= 1.08)
    assert.ok(ctrlTooFast.safeAtempoRatio >= 0.94 && ctrlTooFast.safeAtempoRatio <= 1.08)
    assert.equal(ctrlTooFast.speedClamped, true)
    assert.equal(ctrlTooFast.atempoClamped, true)

    const ctrlTooSlow = computeSafeTargetDurationControl({
      text: '好。',
      targetDurationSec: 9.0,
      explicitSpeed: 0.55,
    })
    assert.equal(ctrlTooSlow.effectiveSpeed, 0.94)
    assert.equal(ctrlTooSlow.speedClamped, true)

    // 3. executeGenerateSpeech 端到端 mock runCommandFn：验证 --emo-audio 强制为空 & duration-factor/atempo 全程在 0.94~1.08
    const capturedCalls = []
    const outWav = join(dir, 'out-tts.wav')
    const fakeRunCmd = async (bin, args) => {
      capturedCalls.push({ bin, args: [...args] })
      const outIdx = args.indexOf('--output')
      if (outIdx >= 0 && args[outIdx + 1]) {
        // 模拟合成出一个 3.8s 的较长 WAV，触发 fitTargetDuration 后处理检查
        writeSilentWav(args[outIdx + 1], 3.8, 220)
        return { code: 0, stdout: JSON.stringify({ ok: true, provider: 'indextts25-mock', outputPath: args[outIdx + 1] }), stderr: '' }
      }
      // FFmpeg atempo 后处理分支
      const outFile = args[args.length - 1]
      if (outFile && outFile.endsWith('.fit.wav')) {
        writeSilentWav(outFile, 3.5, 220)
        return { code: 0, stdout: '', stderr: '' }
      }
      return { code: 0, stdout: '', stderr: '' }
    }

    const ttsRes = await executeGenerateSpeech({
      text: '跨越三世山海，这一生我绝不再放开你的手，风雨再大我都会护你周全。',
      emotion: '高兴',
      emoRefAudio: foreignEmoWav, // 即使误传入外部异人情感参考，默认 useEmotionRefAudio=false 也必须拦截！
      voiceRefAudio: cnSpeakerWav,
      targetDurationSec: 1.5, // 刻意施压测试暴力压缩拦截
      fitTargetDuration: true,
      outputPath: outWav,
      engine: 'indextts25',
      allowPlaceholder: true,
      runCommandFn: fakeRunCmd,
    })

    const bridgeCall = capturedCalls.find((c) => c.args.some((a) => String(a).includes('tts-bridge.py')))
    assert.ok(bridgeCall, '应调用 tts-bridge.py')
    const emoAudioArg = bridgeCall.args[bridgeCall.args.indexOf('--emo-audio') + 1]
    assert.equal(emoAudioArg, '', '默认禁止挂载异人/英文 情感参考/*.wav 到 --emo-audio')
    const durFactorArg = Number(bridgeCall.args[bridgeCall.args.indexOf('--duration-factor') + 1])
    assert.ok(durFactorArg >= 0.94 && durFactorArg <= 1.08, `duration-factor 必须在 0.94~1.08 内，实际=${durFactorArg}`)
    assert.equal(ttsRes.emoRefAudio, '')
    assert.equal(ttsRes.useEmotionRefAudio, false)
    assert.ok(ttsRes.appliedAtempoRatio >= 0.94 && ttsRes.appliedAtempoRatio <= 1.08, `atempo 必须在 0.94~1.08 内，实际=${ttsRes.appliedAtempoRatio}`)
    assert.equal(ttsRes.durationFitClamped, true)

    // 检查实际传给 FFmpeg 的 atempo 参数绝不越界
    const atempoCall = capturedCalls.find((c) => c.args.some((a) => String(a).startsWith('atempo=')))
    assert.ok(atempoCall, '应执行温和 atempo 微调')
    const atempoVal = Number(atempoCall.args.find((a) => String(a).startsWith('atempo=')).split('=')[1])
    assert.ok(atempoVal >= 0.94 && atempoVal <= 1.08, `FFmpeg atempo=${atempoVal} 严禁越出安全护栏`)

    // 4. synthesizeStoryVoiceAndLipsync 在 narration_beatcut 模式下也绝不自动挂载外部 emoRefAudio
    const receivedSpeechPayloads = []
    await synthesizeStoryVoiceAndLipsync(
      {
        projectId: 'narr-guard-test',
        projectDir: dir,
        projectLock: buildProjectLock({ preset: STORY_PRESETS.WEDDING_FILM, audioVisualMode: AUDIO_VISUAL_MODES.NARRATION_BEATCUT }),
        shots: [{ shotId: 'SH01', durationSec: 2.5, dialogue: '三世流转，终于在今朝重逢。', emotion: 'joy' }],
      },
      {
        generateSpeechFn: async (p) => {
          receivedSpeechPayloads.push(p)
          return { audioPath: p.outputPath, durationSec: 2.4, engine: 'indextts25', emoRefAudio: '', useEmotionRefAudio: false }
        },
      },
    )
    assert.equal(receivedSpeechPayloads.length, 1)
    assert.equal(receivedSpeechPayloads[0].useEmotionRefAudio, false)
    assert.equal(receivedSpeechPayloads[0].emoRefAudio, '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T5: 电影级章节压屏花字 + 悲情竖排金句 ASS 生成（16:9 / 9:16 安全区）与真实 FFmpeg 烧录验真', async () => {
  const dir = makeSandbox('dsh-t5-cinema-ass-')
  try {
    const overlays = {
      chapters: [
        { text: '第一世 我护你离开', startSec: 0.3, endSec: 3.2 },
        { text: '第二世 我携婚书赴约', startSec: 15.3, endSec: 18.2 },
        { text: '这一世 终于与你成婚', startSec: 30.3, endSec: 33.2 },
      ],
      verticalQuotes: [
        { text: '刀剑染尘护卿去，来世白首不相离', startSec: 5.0, endSec: 13.0 },
      ],
      dialogues: [
        { text: '快走，下辈子我一定找到你！', startSec: 6.2, endSec: 9.0, speaker: '@CHR_GROOM' },
      ],
    }

    const ass16x9 = buildCinemaTitleOverlayAss(overlays, { width: 1920, height: 1080, title: '三生三世' })
    const ass9x16 = buildCinemaTitleOverlayAss(overlays, { width: 1080, height: 1920, title: '三生三世竖屏' })

    for (const ass of [ass16x9, ass9x16]) {
      assert.ok(ass.includes('Style: CinemaChapterPrefix,'))
      assert.ok(ass.includes('Style: CinemaChapterTitle,'))
      assert.ok(ass.includes('Style: CinemaVerticalQuote,'))
      assert.ok(ass.includes('第一世') && ass.includes('我护你离开'))
      assert.ok(ass.includes('第二世') && ass.includes('我携婚书赴约'))
      assert.ok(ass.includes('这一世') && ass.includes('终于与你成婚'))
      assert.ok(ass.includes('刀\\N剑\\N染\\N尘'), '竖排金句必须逐字 \\N 纵向排布')
    }

    // 9:16 竖屏必须扩大右侧/底部安全边距以避开抖音/视频号点赞区
    const styleLine9x16 = ass9x16.split('\n').find((l) => l.startsWith('Style: CinemaVerticalQuote,'))
    const styleLine16x9 = ass16x9.split('\n').find((l) => l.startsWith('Style: CinemaVerticalQuote,'))
    const rightMargin9x16 = Number(styleLine9x16.split(',')[20])
    const rightMargin16x9 = Number(styleLine16x9.split(',')[20])
    assert.ok(rightMargin9x16 >= Math.round(1080 * 0.16), `9:16 右侧安全距需避让点赞区，实际=${rightMargin9x16}`)
    assert.ok(rightMargin16x9 > 0)

    // 真实 FFmpeg 烧录验真
    const srcMp4 = await generateRealMp4(join(dir, 'src.mp4'), { durationSec: 2, withAudio: true, size: '640x360' })
    const outMp4 = join(dir, 'titled.mp4')
    const burnRes = await renderCinemaTitleOverlayOnVideo({
      videoPath: srcMp4,
      outputPath: outMp4,
      width: 640,
      height: 360,
      overlays: {
        chapters: [{ text: '第一世 我护你离开', startSec: 0.1, endSec: 1.8 }],
        verticalQuotes: [{ text: '山河破碎护卿去，来世白首不相离', startSec: 0.2, endSec: 1.8 }],
      },
    })
    assert.equal(burnRes.ok, true)
    assert.equal(burnRes.dryRun, false)
    assert.ok(existsSync(outMp4) && statSync(outMp4).size > 2048)
    const burnedProbe = await probeAndExtractVideoAudio(outMp4, { extract: false })
    assert.equal(burnedProbe.hasAudioTrack, true, '烧录章节花字后必须保留原视频音轨')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('T6: V2.0 3×15s 三世强冲突指令规范 + 三模式枚举/防呆警示 + 导演舱 UI 同步验证', () => {
  assert.equal(AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO, 'native_audio_video')
  assert.equal(normalizeAudioVisualMode('native_audio_video'), 'native_audio_video')
  assert.equal(normalizeAudioVisualMode(''), 'narration_beatcut')
  assert.equal(VIDEO_ENGINE_CAPABILITIES.seedance.maxSec, 15)
  assert.equal(VIDEO_ENGINE_CAPABILITIES.seedance.nativeAudio, true)
  assert.ok(AUDIO_VISUAL_MODE_META.dialogue_lipsync.advisoryWarning.includes('机械连续动嘴'))
  assert.ok(AUDIO_VISUAL_MODE_META.dialogue_lipsync.advisoryWarning.includes('Seedance 2.0'))

  const lockNative = buildProjectLock({
    preset: STORY_PRESETS.WEDDING_FILM,
    targetVideoEngine: 'seedance',
    audioVisualMode: AUDIO_VISUAL_MODES.NATIVE_AUDIO_VIDEO,
  })
  assert.equal(lockNative.singleShotMaxSec, 15)
  assert.equal(lockNative.beatCutPacing.enabled, false)

  const step0a = getDirectorSystemPrompt({ step: 'step0a_script_writing', preset: STORY_PRESETS.WEDDING_FILM, projectLock: lockNative })
  const step1 = getDirectorSystemPrompt({ step: 'step1_script', preset: STORY_PRESETS.WEDDING_FILM, projectLock: lockNative })
  const step5 = getDirectorSystemPrompt({ step: 'step5_staging_storyboard', preset: STORY_PRESETS.WEDDING_FILM, projectLock: lockNative })
  const step7 = getDirectorSystemPrompt({ step: 'step7_motion_prompts', preset: STORY_PRESETS.WEDDING_FILM, projectLock: lockNative })
  const step8 = getDirectorSystemPrompt({ step: 'step8_assembly_notes', preset: STORY_PRESETS.WEDDING_FILM, projectLock: lockNative })

  for (const p of [step0a, step1, step5, step7]) {
    assert.ok(p.includes('第一世 我护你离开'), '指令需包含三世入场大字规范')
    assert.ok(p.includes('第二世 我携婚书赴约'))
    assert.ok(p.includes('这一世 终于与你成婚'))
    assert.ok(p.includes('0-3s') && p.includes('6-9s') && p.includes('9-15s'), '指令需包含 Seedance 2.0 15s 段内多镜头时间轴写法')
    assert.ok(p.includes('防空警报') && p.includes('炮火'), '指令需包含物理环境音效提示词规范')
  }
  assert.ok(step7.includes('0.94x~1.08x'), 'Step 7 需注入 IndexTTS 语速防失真红线')
  assert.ok(step8.includes('keep_native_audio_with_bgm_ducking'), 'Step 8 音画同出模式需指明保留原生音轨并做 BGM 侧链闪避')

  // 动态词生成器在 native_audio_video 模式下不得加入闭口禁令
  const nativeMotion = buildVisualConditionedMotionPrompt(
    {
      actionSummary: '乱世残火中护住新娘',
      dialogue: '快走，这一世我护你离开！',
      intraShotTimeline: '0-3s 建场 / 6-9s 嘶吼特写',
      nativeAudioCues: ['刀剑碰撞火星'],
    },
    lockNative,
  )
  assert.ok(!nativeMotion.includes('闭口零张嘴'), 'native_audio_video 动态提示词严禁加闭口限制')
  assert.ok(nativeMotion.includes('原生音画同出'))

  // QC：native_audio_video 不报错声纹未绑定，dialogue_lipsync 带防呆警告
  const qcNative = runScriptPreflightQc({
    projectLock: lockNative,
    locksConfirmed: { assetLookLocked: true, keyframeLocked: true },
    shots: [
      { shotId: 'SH01', sceneId: 'SC01', durationSec: 15, cameraMotion: '缓推跟拍', assetRefs: ['@CHR_GROOM_V1_ANCIENT'], dialogue: '快走！' },
    ],
  })
  assert.equal(qcNative.ok, true)

  const qcLipsync = runScriptPreflightQc({
    projectLock: { preset: STORY_PRESETS.WEDDING_FILM, audioVisualMode: AUDIO_VISUAL_MODES.DIALOGUE_LIPSYNC, approvalMode: 'auto_batch' },
    voiceCasting: [{ code: '@AUD_GROOM', voiceId: 'male_01' }],
    shots: [
      { shotId: 'SH01', sceneId: 'SC01', durationSec: 4, cameraMotion: '缓推近景', shotScale: 'MCU', faceFraming: 'front_mcu', speakerAssetRef: '@AUD_GROOM', assetRefs: ['@CHR_GROOM_V1_ANCIENT'], dialogue: '这一世终于见到你。' },
    ],
  })
  assert.equal(qcLipsync.ok, true)
  assert.ok(qcLipsync.warnings.some((w) => w.code === 'QC_LIPSYNC_ADVISORY'), 'dialogue_lipsync 必须输出防呆警告')

  // 导演舱 UI 与打包后 kit.js / kit.css 同步校验
  const uiSrc = readFileSync(join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit/src/66-story-studio.js'), 'utf8')
  const kitJs = readFileSync(join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit.js'), 'utf8')
  const uiCss = readFileSync(join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit/src/66-story-studio.css'), 'utf8')
  for (const needle of ['native_audio_video', '音画同出（Seedance 2.0 推荐）', '高燃旁白解说', '本机口型实验', '机械连续动嘴']) {
    assert.ok(uiSrc.includes(needle), `66-story-studio.js 缺少: ${needle}`)
    assert.ok(kitJs.includes(needle), `kit.js 尚未同步重建包含: ${needle}`)
  }
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\s*\(/i.test(uiCss), false, '66-story-studio.css 严禁硬编码颜色值')
})
