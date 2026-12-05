import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnv, REPO_ROOT, resolveEnvPath } from '../shared/index.js'

export const TTS_CONFIG_FILENAME = '.dsh-video-tts-config.json'

/**
 * 漫剧/短剧/AI婚礼微电影 6 维标准情感枚举与跨引擎参数映射（支持中英双语双向归一）
 * - neutral | tender | sorrow | joy | intense | whisper
 */
export const STORY_VOICE_EMOTIONS = Object.freeze({
  neutral: Object.freeze({
    key: 'neutral',
    zh: '平静',
    label: '平静叙事 (neutral)',
    emoRefLabel: '平静',
    defaultAlpha: 0.45,
    emoVector: Object.freeze([0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.85]),
    minimaxEmotion: 'neutral',
    doubaoEmotion: 'neutral',
    cosyvoiceTag: '',
  }),
  tender: Object.freeze({
    key: 'tender',
    zh: '温柔',
    label: '温润深情 (tender)',
    emoRefLabel: '平静',
    defaultAlpha: 0.62,
    emoVector: Object.freeze([0.24, 0.0, 0.0, 0.0, 0.0, 0.08, 0.0, 0.56]),
    minimaxEmotion: 'neutral',
    doubaoEmotion: 'gentle',
    cosyvoiceTag: '用温柔深情、略带微笑的语气轻声诉说',
  }),
  sorrow: Object.freeze({
    key: 'sorrow',
    zh: '伤心',
    label: '哀婉哽咽 (sorrow)',
    emoRefLabel: '伤心',
    defaultAlpha: 0.78,
    emoVector: Object.freeze([0.0, 0.0, 0.56, 0.0, 0.0, 0.30, 0.0, 0.0]),
    minimaxEmotion: 'sad',
    doubaoEmotion: 'sad',
    cosyvoiceTag: '用低沉感伤、真挚动情的语气诉说',
  }),
  joy: Object.freeze({
    key: 'joy',
    zh: '高兴',
    label: '欣喜明快 (joy)',
    emoRefLabel: '高兴',
    defaultAlpha: 0.75,
    emoVector: Object.freeze([0.70, 0.0, 0.0, 0.0, 0.0, 0.0, 0.16, 0.0]),
    minimaxEmotion: 'happy',
    doubaoEmotion: 'happy',
    cosyvoiceTag: '用开心明快、满怀喜悦的语气表达',
  }),
  intense: Object.freeze({
    key: 'intense',
    zh: '激昂',
    label: '高燃爆发 (intense)',
    emoRefLabel: '生气',
    defaultAlpha: 0.85,
    emoVector: Object.freeze([0.42, 0.24, 0.0, 0.0, 0.0, 0.0, 0.24, 0.0]),
    minimaxEmotion: 'angry',
    doubaoEmotion: 'excited',
    cosyvoiceTag: '用热血激昂、铿锵有力且富有感染力的语气讲述',
  }),
  whisper: Object.freeze({
    key: 'whisper',
    zh: '悬念低沉',
    label: '耳语悬念 (whisper)',
    emoRefLabel: '害怕',
    defaultAlpha: 0.55,
    emoVector: Object.freeze([0.0, 0.0, 0.06, 0.22, 0.0, 0.34, 0.0, 0.26]),
    minimaxEmotion: 'fearful',
    doubaoEmotion: 'whisper',
    cosyvoiceTag: '压低声线、气声贴耳、带有神秘宿命感地轻语',
  }),
})

const EMOTION_ALIAS_TO_KEY = Object.freeze({
  neutral: 'neutral',
  平静: 'neutral',
  自然: 'neutral',
  客观: 'neutral',
  专业: 'neutral',
  tender: 'tender',
  gentle: 'tender',
  warm: 'tender',
  romantic: 'tender',
  温柔: 'tender',
  温和: 'tender',
  深情: 'tender',
  亲切: 'tender',
  治愈: 'tender',
  sorrow: 'sorrow',
  sad: 'sorrow',
  melancholic: 'sorrow',
  伤心: 'sorrow',
  悲壮: 'sorrow',
  哀伤: 'sorrow',
  沧桑: 'sorrow',
  深沉: 'sorrow',
  joy: 'joy',
  happy: 'joy',
  cheerful: 'joy',
  高兴: 'joy',
  开心: 'joy',
  欢快热情: 'joy',
  热情: 'joy',
  幸福: 'joy',
  期待: 'joy',
  intense: 'intense',
  epic: 'intense',
  angry: 'intense',
  excited: 'intense',
  激昂: 'intense',
  激昂有力: 'intense',
  热血: 'intense',
  高燃: 'intense',
  兴奋: 'intense',
  生气: 'intense',
  愤怒: 'intense',
  怒: 'intense',
  严肃: 'intense',
  严肃强调: 'intense',
  重点强调: 'intense',
  whisper: 'whisper',
  suspense: 'whisper',
  fearful: 'whisper',
  afraid: 'whisper',
  耳语: 'whisper',
  轻语: 'whisper',
  悬念: 'whisper',
  悬念低沉: 'whisper',
  害怕: 'whisper',
})

/** 将任意中英文情绪词归一到 6 维标准情感对象（并限定 emoAlpha ∈ [0.2, 1.0]） */
export function normalizeVoiceEmotion(rawEmotion = 'neutral', rawAlpha = undefined) {
  const clean = String(rawEmotion || 'neutral').trim()
  const key = EMOTION_ALIAS_TO_KEY[clean.toLowerCase()] || EMOTION_ALIAS_TO_KEY[clean] || 'neutral'
  const spec = STORY_VOICE_EMOTIONS[key] || STORY_VOICE_EMOTIONS.neutral
  const numAlpha = Number(rawAlpha)
  const emoAlpha = Number.isFinite(numAlpha)
    ? Number(Math.max(0.2, Math.min(1.0, numAlpha)).toFixed(2))
    : spec.defaultAlpha
  return {
    ...spec,
    rawEmotion: clean || spec.key,
    emoAlpha,
  }
}

export const VOICE_ENGINE_TIERS = Object.freeze({
  local_zero_cost: Object.freeze(['indextts25', 'cosyvoice2', 'gptvoice']),
  commercial_drama_api: Object.freeze(['doubao-tts', 'minimax-tts', 'fish-audio']),
  offline_fallback_only: Object.freeze(['edge-tts', 'windows-sapi-cpu']),
})

export const BUILTIN_TTS_ENGINES = [
  {
    id: 'indextts25',
    builtin: true,
    tier: 'local_zero_cost',
    recommendedRank: 1,
    kind: 'indextts25',
    name: 'IndexTTS-2.5 (本机零元首选 · 音色情感解耦+时长控)',
    shortName: 'IndexTTS-2.5',
    vramBadge: '本机 0 元 · 推荐 8GB+ 显存',
    description: '漫剧/短剧主推：支持零样本音色锁死、情感参考音频解耦、8 维情感向量与精准 duration_factor 时长控。',
    supportsZeroShotClone: true,
    supportsEmotionRef: true,
    supportsDurationControl: true,
  },
  {
    id: 'cosyvoice2',
    builtin: true,
    tier: 'local_zero_cost',
    recommendedRank: 2,
    kind: 'cosyvoice2',
    name: 'CosyVoice 2 (本机零元 · 自然中文+细粒度标签)',
    shortName: 'CosyVoice 2',
    vramBadge: '本机 0 元 · 6GB+ 显存',
    description: '阿里开源自然中文语音大模型，支持细粒度语气/情感指令标签与高保真零样本克隆（HTTP/CLI 均兼容）。',
    supportsZeroShotClone: true,
    supportsEmotionRef: true,
    supportsDurationControl: false,
  },
  {
    id: 'indextts2',
    builtin: true,
    tier: 'local_zero_cost',
    recommendedRank: 3,
    kind: 'indextts2',
    name: 'IndexTTS-2 (经典本地版本)',
    shortName: 'IndexTTS-2',
    vramBadge: '6–8GB 显存',
    description: '兼容旧版 cy_app / IndexTTS-2 HTTP 与本地推理入口。',
    supportsZeroShotClone: true,
    supportsEmotionRef: true,
    supportsDurationControl: false,
  },
  {
    id: 'gptvoice',
    builtin: true,
    tier: 'local_zero_cost',
    recommendedRank: 4,
    kind: 'gptvoice',
    name: 'GPT-SoVITS (本机低显存轻量克隆)',
    shortName: 'GPT-SoVITS',
    vramBadge: '4GB+ 显存 · 低配友好',
    description: '专为低显存 / 中低配显卡优化的轻量配音与音色克隆方案，兼容 api_v2.py 与 v1 接口。',
    supportsZeroShotClone: true,
    supportsEmotionRef: false,
    supportsDurationControl: false,
  },
  {
    id: 'doubao-tts',
    builtin: true,
    tier: 'commercial_drama_api',
    recommendedRank: 5,
    kind: 'doubao-tts',
    name: '火山方舟 · 豆包语音大模型 TTS (商用短剧顶流)',
    shortName: '豆包云端语音',
    vramBadge: '0GB 显存 · 商用顶流 API',
    description: '接入火山引擎 / 豆包语音合成 HTTP 接口 (openspeech.bytedance.com/api/v1/tts)，支持多角色情感短剧音色。',
    supportsZeroShotClone: false,
    supportsEmotionRef: false,
    supportsDurationControl: false,
  },
  {
    id: 'minimax-tts',
    builtin: true,
    tier: 'commercial_drama_api',
    recommendedRank: 6,
    kind: 'minimax-tts',
    name: 'MiniMax Speech-02-HD / 2.6-HD (商用短剧顶流)',
    shortName: 'MiniMax Speech',
    vramBadge: '0GB 显存 · 商用高表现力',
    description: '支持 speech-02-hd / speech-2.6-hd 多情绪中文短剧配音与自定义音色 ID。',
    supportsZeroShotClone: false,
    supportsEmotionRef: false,
    supportsDurationControl: false,
  },
  {
    id: 'fish-audio',
    builtin: true,
    tier: 'commercial_drama_api',
    recommendedRank: 7,
    kind: 'fish-audio',
    name: 'Fish Audio / Fish Speech (商用短剧顶流)',
    shortName: 'Fish Audio',
    vramBadge: '0GB 显存 · 商用/自建 API',
    description: '支持 Fish Audio 云端 API (api.fish.audio/v1/tts) 与自建 Fish Speech OpenAI 兼容接口，表现力出众。',
    supportsZeroShotClone: true,
    supportsEmotionRef: false,
    supportsDurationControl: false,
  },
  {
    id: 'edge-tts',
    builtin: true,
    tier: 'offline_fallback_only',
    fallbackOnly: true,
    recommendedRank: 98,
    kind: 'edge-tts',
    name: 'Edge-TTS (仅无本地GPU/无API时兜底 · 禁静默降级)',
    shortName: 'Edge-TTS 兜底',
    vramBadge: '0GB 显存 · 仅降级兜底',
    description: '微软神经语音命令行兜底引擎；当本地 IndexTTS-2.5 可用时严禁静默降级至本引擎。',
    supportsZeroShotClone: false,
    supportsEmotionRef: false,
    supportsDurationControl: false,
  },
  ...(process.platform === 'win32'
    ? [
        {
          id: 'windows-sapi-cpu',
          builtin: true,
          tier: 'offline_fallback_only',
          fallbackOnly: true,
          recommendedRank: 99,
          kind: 'windows-sapi',
          name: 'Windows 系统原生中文语音 (零显卡离线兜底)',
          shortName: 'Windows 原生',
          vramBadge: '0GB 显存 · 仅无GPU兜底',
          description: '直接调用 Windows 10/11 内置 System.Speech 中文语音引擎，仅作无独立显卡且无云端 API 时的最后兜底。',
          supportsZeroShotClone: false,
          supportsEmotionRef: false,
          supportsDurationControl: false,
        },
      ]
    : []),
]

export const QUICK_TTS_TEMPLATES = [
  {
    templateId: 'edge-tts-cpu',
    label: 'Edge-TTS (零显卡纯 CPU 命令行)',
    engine: {
      id: 'edge-tts-cpu',
      name: 'Edge-TTS 轻量旁白 (纯CPU零显存)',
      kind: 'cli-command',
      vramBadge: '0GB 显存 · 纯CPU',
      description: '通过本机 `pip install edge-tts` 调用微软神经语音，完全不需要显卡；支持 zh-CN-XiaoxiaoNeural / YunxiNeural 等音色。',
      command: 'edge-tts',
      argsTemplate: '--text {{text}} --voice {{voice}} --write-media {{output}}',
      defaultVoice: 'zh-CN-YunxiNeural',
      outputExt: '.mp3',
    },
  },
  {
    templateId: 'fish-speech-openai',
    label: 'Fish Speech / OpenAI /v1/audio/speech',
    engine: {
      id: 'fish-speech-openai',
      name: 'Fish Speech / OpenAI TTS 接口',
      kind: 'openai-tts',
      vramBadge: '云端或本机 API',
      description: '标准 `/v1/audio/speech` 协议，兼容 Fish Speech、OneAPI、SiliconFlow、OpenAI 等服务。',
      endpoint: 'http://127.0.0.1:8080/v1/audio/speech',
      model: 'fish-speech-1.5',
      voice: 'default',
      responseFormat: 'wav',
      speed: 1.0,
    },
  },
  {
    templateId: 'kokoro-openai',
    label: 'Kokoro-FastAPI (超轻量本地 / CPU)',
    engine: {
      id: 'kokoro-openai',
      name: 'Kokoro 82M 超轻量语音',
      kind: 'openai-tts',
      vramBadge: 'CPU / <2GB 显存',
      description: '82M 参数超轻量语音模型，低配电脑与核显/CPU也能高速合成。',
      endpoint: 'http://127.0.0.1:8880/v1/audio/speech',
      model: 'kokoro',
      voice: 'zf_xiaoxiao',
      responseFormat: 'wav',
      speed: 1.0,
    },
  },
  {
    templateId: 'cosyvoice-http',
    label: 'CosyVoice / ChatTTS 通用 HTTP JSON',
    engine: {
      id: 'cosyvoice-http',
      name: 'CosyVoice / 自定义 HTTP 模型',
      kind: 'http-json',
      vramBadge: '自定义 HTTP',
      description: '通用 JSON HTTP POST/GET 接口，可对接 CosyVoice、ChatTTS、Sherpa-ONNX 等任意服务，支持 {{text}} / {{refAudio}} 占位符。',
      endpoint: 'http://127.0.0.1:9882/tts',
      method: 'POST',
      responseType: 'binary',
      responseAudioPath: 'audio',
      payloadTemplate: {
        text: '{{text}}',
        voice: '{{voiceName}}',
        lang: '{{lang}}',
        speed: '{{speed}}',
        ref_audio: '{{refAudio}}',
        prompt_text: '{{promptText}}',
      },
    },
  },
]

function configFilePath(repoRoot = REPO_ROOT) {
  return join(repoRoot, TTS_CONFIG_FILENAME)
}

function maskSecret(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (s.length <= 6) return '******'
  return `${s.slice(0, 3)}***${s.slice(-4)}`
}

function isMaskedPlaceholder(val) {
  const s = String(val || '').trim()
  return !s || s === '******' || /^.{1,6}\*{3,}.{1,6}$/.test(s)
}

export function slugifyEngineId(raw, fallback = 'custom-tts') {
  const slug = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || `${fallback}-${Date.now().toString(36)}`
}

function defaultBuiltinOverridesFromEnv() {
  loadEnv()
  return {
    indextts25: {
      endpoint: (process.env.INDEXTTS_ENDPOINT || 'http://127.0.0.1:9880').replace(/\/+$/, ''),
      rootDir: resolveEnvPath('INDEXTTS_ROOT', ''),
      pythonBin: resolveEnvPath('INDEXTTS_PYTHON', ''),
    },
    cosyvoice2: {
      endpoint: (process.env.COSYVOICE_ENDPOINT || 'http://127.0.0.1:9882/tts').replace(/\/+$/, ''),
      rootDir: resolveEnvPath('COSYVOICE_ROOT', ''),
      pythonBin: resolveEnvPath('COSYVOICE_PYTHON', '') || resolveEnvPath('GPTVOICE_PYTHON', ''),
      modelDir: resolveEnvPath('COSYVOICE_MODEL_DIR', ''),
      sharedPylibs: resolveEnvPath('GPTVOICE_SHARED_PYLIBS', ''),
    },
    indextts2: {
      endpoint: (process.env.INDEXTTS_ENDPOINT || 'http://127.0.0.1:9880').replace(/\/+$/, ''),
      rootDir: resolveEnvPath('INDEXTTS_ROOT', ''),
      pythonBin: resolveEnvPath('INDEXTTS_PYTHON', ''),
    },
    gptvoice: {
      endpoint: (process.env.GPTVOICE_ENDPOINT || 'http://127.0.0.1:9881').replace(/\/+$/, ''),
      rootDir: resolveEnvPath('GPTVOICE_ROOT', ''),
      pythonBin: resolveEnvPath('GPTVOICE_PYTHON', ''),
      apiVersion: process.env.GPTVOICE_API_VERSION || 'v2',
      textLang: process.env.GPTVOICE_TEXT_LANG || 'zh',
      promptLang: process.env.GPTVOICE_PROMPT_LANG || 'zh',
      howToCut: process.env.GPTVOICE_HOW_TO_CUT || '凑四句一切',
    },
    'minimax-tts': {
      endpoint: (process.env.MINIMAX_TTS_ENDPOINT || 'https://api.minimaxi.com/v1/t2a_v2').replace(/\/+$/, ''),
      model: process.env.MINIMAX_TTS_MODEL || 'speech-02-hd',
      voiceId: process.env.MINIMAX_TTS_VOICE || 'male-qn-qingse',
      apiKey: process.env.MINIMAX_API_KEY || '',
    },
    'doubao-tts': {
      endpoint: (process.env.DOUBAO_TTS_ENDPOINT || 'https://openspeech.bytedance.com/api/v1/tts').replace(/\/+$/, ''),
      appId: process.env.DOUBAO_TTS_APPID || '',
      token: process.env.DOUBAO_TTS_TOKEN || '',
      cluster: process.env.DOUBAO_TTS_CLUSTER || 'volcano_tts',
      voiceType: process.env.DOUBAO_TTS_VOICE || 'zh_male_m392_conversation_wvae_bigtts',
    },
    'fish-audio': {
      endpoint: (process.env.FISH_AUDIO_ENDPOINT || 'https://api.fish.audio/v1/tts').replace(/\/+$/, ''),
      model: process.env.FISH_AUDIO_MODEL || 'speech-1.6',
      referenceId: process.env.FISH_AUDIO_REFERENCE_ID || '',
      apiKey: process.env.FISH_AUDIO_API_KEY || '',
    },
    'edge-tts': {
      command: process.env.EDGE_TTS_BIN || 'edge-tts',
      defaultVoice: process.env.EDGE_TTS_VOICE || 'zh-CN-YunxiNeural',
    },
  }
}

export function loadTtsConfig(repoRoot = REPO_ROOT) {
  loadEnv()
  const envBuiltins = defaultBuiltinOverridesFromEnv()
  const p = configFilePath(repoRoot)
  let saved = {}
  if (existsSync(p)) {
    try {
      saved = JSON.parse(readFileSync(p, 'utf8')) || {}
    } catch {
      saved = {}
    }
  }
  const builtins = {
    indextts25: { ...envBuiltins.indextts25, ...(saved.builtins?.indextts25 || {}) },
    cosyvoice2: { ...envBuiltins.cosyvoice2, ...(saved.builtins?.cosyvoice2 || {}) },
    indextts2: { ...envBuiltins.indextts2, ...(saved.builtins?.indextts2 || {}) },
    gptvoice: { ...envBuiltins.gptvoice, ...(saved.builtins?.gptvoice || {}) },
    'minimax-tts': { ...envBuiltins['minimax-tts'], ...(saved.builtins?.['minimax-tts'] || {}) },
    'doubao-tts': { ...envBuiltins['doubao-tts'], ...(saved.builtins?.['doubao-tts'] || {}) },
    'fish-audio': { ...envBuiltins['fish-audio'], ...(saved.builtins?.['fish-audio'] || {}) },
    'edge-tts': { ...envBuiltins['edge-tts'], ...(saved.builtins?.['edge-tts'] || {}) },
  }
  const customEngines = Array.isArray(saved.customEngines)
    ? saved.customEngines.filter((e) => e && typeof e === 'object' && e.id)
    : []
  const envDefault = String(process.env.DEFAULT_TTS_ENGINE || '').trim()
  const hasLocalGpuRoots = Boolean(
    (envBuiltins.indextts25?.rootDir && existsSync(envBuiltins.indextts25.rootDir)) ||
      (envBuiltins.gptvoice?.rootDir && existsSync(envBuiltins.gptvoice.rootDir)),
  )
  const autoFallbackDefault = !hasLocalGpuRoots && process.platform === 'win32' ? 'windows-sapi-cpu' : 'indextts25'
  const activeEngineId = String(saved.activeEngineId || envDefault || autoFallbackDefault).trim() || autoFallbackDefault
  return {
    version: 1,
    activeEngineId,
    builtins,
    customEngines,
    updatedAt: saved.updatedAt || null,
  }
}

export function saveTtsConfig(nextInput = {}, repoRoot = REPO_ROOT) {
  const current = loadTtsConfig(repoRoot)
  const mergedBuiltins = { ...current.builtins }
  if (nextInput.builtins && typeof nextInput.builtins === 'object') {
    for (const id of ['indextts25', 'cosyvoice2', 'indextts2', 'gptvoice', 'minimax-tts', 'doubao-tts', 'fish-audio', 'edge-tts']) {
      if (nextInput.builtins[id] && typeof nextInput.builtins[id] === 'object') {
        const prevB = mergedBuiltins[id] || {}
        const patch = { ...nextInput.builtins[id] }
        if (typeof patch.endpoint === 'string') patch.endpoint = patch.endpoint.trim().replace(/\/+$/, '')
        if (patch.clearApiKey === true) patch.apiKey = ''
        else if ('apiKey' in patch && isMaskedPlaceholder(patch.apiKey)) patch.apiKey = prevB.apiKey || ''
        if (patch.clearToken === true) patch.token = ''
        else if ('token' in patch && isMaskedPlaceholder(patch.token)) patch.token = prevB.token || ''
        delete patch.clearApiKey
        delete patch.clearToken
        delete patch.hasApiKey
        delete patch.apiKeyMasked
        delete patch.hasToken
        delete patch.tokenMasked
        mergedBuiltins[id] = { ...prevB, ...patch }
      }
    }
  }

  let nextCustom = [...current.customEngines]
  if (Array.isArray(nextInput.customEngines)) {
    nextCustom = nextInput.customEngines
      .filter((e) => e && typeof e === 'object')
      .map((item) => {
        const cleanId = slugifyEngineId(item.id || item.name, 'custom-tts')
        const prev = current.customEngines.find((c) => c.id === cleanId)
        const nextApiKey =
          item.clearApiKey === true
            ? ''
            : isMaskedPlaceholder(item.apiKey)
              ? prev?.apiKey || ''
              : String(item.apiKey || '').trim()
        return {
          ...prev,
          ...item,
          id: cleanId,
          builtin: false,
          name: String(item.name || cleanId).trim(),
          kind: ['openai-tts', 'http-json', 'cli-command'].includes(item.kind) ? item.kind : 'http-json',
          apiKey: nextApiKey,
          clearApiKey: undefined,
        }
      })
  }

  const nextActive = String(nextInput.activeEngineId || current.activeEngineId || 'indextts25').trim()
  const knownIds = new Set([...BUILTIN_TTS_ENGINES.map((b) => b.id), ...nextCustom.map((c) => c.id)])
  const finalActive = knownIds.has(nextActive) ? nextActive : 'indextts25'

  const payload = {
    version: 1,
    activeEngineId: finalActive,
    builtins: mergedBuiltins,
    customEngines: nextCustom,
    updatedAt: new Date().toISOString(),
  }
  writeFileSync(configFilePath(repoRoot), JSON.stringify(payload, null, 2) + '\n', 'utf8')
  return payload
}

export function setActiveTtsEngine(engineId, repoRoot = REPO_ROOT) {
  return saveTtsConfig({ activeEngineId: engineId }, repoRoot)
}

export function addOrUpdateCustomTtsEngine(engineSpec = {}, repoRoot = REPO_ROOT) {
  const cfg = loadTtsConfig(repoRoot)
  const rawId = String(engineSpec.id || engineSpec.name || '').trim()
  let cleanId = slugifyEngineId(rawId, 'custom-tts')
  if (['indextts25', 'indextts2', 'gptvoice', 'auto', 'fallback'].includes(cleanId)) {
    cleanId = `custom-${cleanId}`
  }
  const existingIdx = cfg.customEngines.findIndex((e) => e.id === cleanId)
  const prev = existingIdx >= 0 ? cfg.customEngines[existingIdx] : null
  const nextApiKey =
    engineSpec.clearApiKey === true
      ? ''
      : isMaskedPlaceholder(engineSpec.apiKey)
        ? prev?.apiKey || ''
        : String(engineSpec.apiKey || '').trim()

  const normalized = {
    ...(prev || {}),
    ...engineSpec,
    id: cleanId,
    builtin: false,
    name: String(engineSpec.name || cleanId).trim(),
    kind: ['openai-tts', 'http-json', 'cli-command'].includes(engineSpec.kind) ? engineSpec.kind : 'http-json',
    vramBadge: String(engineSpec.vramBadge || (engineSpec.kind === 'cli-command' ? '本地命令 / 低配友好' : '自定义模型')).trim(),
    endpoint: typeof engineSpec.endpoint === 'string' ? engineSpec.endpoint.trim() : prev?.endpoint || '',
    method: String(engineSpec.method || prev?.method || 'POST').toUpperCase() === 'GET' ? 'GET' : 'POST',
    model: typeof engineSpec.model === 'string' ? engineSpec.model.trim() : prev?.model || '',
    voice: typeof engineSpec.voice === 'string' ? engineSpec.voice.trim() : prev?.voice || prev?.defaultVoice || '',
    defaultVoice:
      typeof engineSpec.defaultVoice === 'string'
        ? engineSpec.defaultVoice.trim()
        : typeof engineSpec.voice === 'string'
          ? engineSpec.voice.trim()
          : prev?.defaultVoice || 'default',
    responseFormat: String(engineSpec.responseFormat || prev?.responseFormat || 'wav').trim().toLowerCase(),
    speed: Number(engineSpec.speed ?? prev?.speed ?? 1.0) || 1.0,
    responseType: ['binary', 'json_base64', 'json_url'].includes(engineSpec.responseType)
      ? engineSpec.responseType
      : prev?.responseType || 'binary',
    responseAudioPath: String(engineSpec.responseAudioPath || prev?.responseAudioPath || 'audio').trim(),
    payloadTemplate:
      engineSpec.payloadTemplate !== undefined
        ? engineSpec.payloadTemplate
        : prev?.payloadTemplate || { text: '{{text}}', voice: '{{voiceName}}', lang: '{{lang}}' },
    headers: engineSpec.headers && typeof engineSpec.headers === 'object' ? engineSpec.headers : prev?.headers || {},
    command: typeof engineSpec.command === 'string' ? engineSpec.command.trim() : prev?.command || '',
    argsTemplate: engineSpec.argsTemplate !== undefined ? engineSpec.argsTemplate : prev?.argsTemplate || '',
    cwd: typeof engineSpec.cwd === 'string' ? engineSpec.cwd.trim() : prev?.cwd || '',
    outputExt: String(engineSpec.outputExt || prev?.outputExt || '.wav').trim(),
    apiKey: nextApiKey,
  }
  delete normalized.clearApiKey

  const nextCustom = [...cfg.customEngines]
  if (existingIdx >= 0) nextCustom[existingIdx] = normalized
  else nextCustom.push(normalized)

  const shouldActivate = engineSpec.activate !== false
  return saveTtsConfig(
    {
      customEngines: nextCustom,
      ...(shouldActivate ? { activeEngineId: cleanId } : {}),
    },
    repoRoot,
  )
}

export function removeCustomTtsEngine(id, repoRoot = REPO_ROOT) {
  const cfg = loadTtsConfig(repoRoot)
  const target = String(id || '').trim()
  const nextCustom = cfg.customEngines.filter((e) => e.id !== target)
  const nextActive = cfg.activeEngineId === target ? 'gptvoice' : cfg.activeEngineId
  return saveTtsConfig({ customEngines: nextCustom, activeEngineId: nextActive }, repoRoot)
}

export function getActiveTtsEngineId(repoRoot = REPO_ROOT) {
  return loadTtsConfig(repoRoot).activeEngineId || 'indextts25'
}

/** 检测本机 IndexTTS-2.5 是否已就绪安装（目录与 Python 存在），用于防止在本地可用时静默降级至 Edge-TTS/SAPI */
export function isLocalIndexTts25Installed(repoRoot = REPO_ROOT) {
  const cfg = loadTtsConfig(repoRoot)
  const b = cfg.builtins?.indextts25 || {}
  return Boolean(b.rootDir && existsSync(b.rootDir) && b.pythonBin && existsSync(b.pythonBin))
}

/**
 * 带防静默降级守卫的配音引擎解析：
 * - 当未显式开启 `allowFallbackDowngrade: true` 且本机 IndexTTS-2.5 可用时，
 *   禁止把 `auto` 或默认请求静默降级为 `edge-tts` / `windows-sapi-cpu`。
 */
export function resolveTtsEngineWithGuard(requestedEngine = '', { repoRoot = REPO_ROOT, allowFallbackDowngrade = false, installedOverride } = {}) {
  const wantedRaw = String(requestedEngine || '').trim().toLowerCase()
  const localIdxOk = typeof installedOverride === 'boolean' ? installedOverride : isLocalIndexTts25Installed(repoRoot)
  if (localIdxOk && !allowFallbackDowngrade) {
    if (!wantedRaw || wantedRaw === 'auto') {
      const cfg = loadTtsConfig(repoRoot)
      const activeSpec = resolveTtsEngineSpec(cfg.activeEngineId, repoRoot)
      if (activeSpec.fallbackOnly) {
        const idxSpec = resolveTtsEngineSpec('indextts25', repoRoot)
        return {
          ...idxSpec,
          engineId: idxSpec.id,
          downgradePrevented: true,
          downgradePreventedFrom: activeSpec.id,
        }
      }
      return { ...activeSpec, engineId: activeSpec.id, downgradePrevented: false }
    }
    if ((wantedRaw === 'edge-tts' || wantedRaw === 'edge-tts-cpu' || wantedRaw === 'windows-sapi-cpu') && !allowFallbackDowngrade) {
      const err = new Error(
        `【禁止静默降级】检测到本机 IndexTTS-2.5 已安装可用，严禁静默降级至兜底引擎 ${wantedRaw}（如需强制使用兜底引擎，请显式传 allowFallbackDowngrade: true）。`,
      )
      err.code = 'TTS_SILENT_DOWNGRADE_BLOCKED'
      err.status = 409
      throw err
    }
  }
  const spec = resolveTtsEngineSpec(requestedEngine, repoRoot)
  return { ...spec, engineId: spec.id, downgradePrevented: false }
}

export function resolveTtsEngineSpec(requestedEngine = '', repoRoot = REPO_ROOT) {
  const cfg = loadTtsConfig(repoRoot)
  const wantedRaw = String(requestedEngine || '').trim()
  const wanted = !wantedRaw || wantedRaw === 'auto' ? cfg.activeEngineId : wantedRaw

  const builtin = BUILTIN_TTS_ENGINES.find((b) => b.id === wanted)
  if (builtin) {
    const overrides = cfg.builtins[builtin.id] || {}
    return {
      ...builtin,
      ...overrides,
      endpoint:
        builtin.kind === 'windows-sapi' || builtin.kind === 'edge-tts'
          ? ''
          : overrides.endpoint ||
            (builtin.id === 'gptvoice'
              ? 'http://127.0.0.1:9881'
              : builtin.id === 'cosyvoice2'
                ? 'http://127.0.0.1:9882/tts'
                : builtin.id === 'minimax-tts'
                  ? 'https://api.minimaxi.com/v1/t2a_v2'
                  : builtin.id === 'doubao-tts'
                    ? 'https://openspeech.bytedance.com/api/v1/tts'
                    : builtin.id === 'fish-audio'
                      ? 'https://api.fish.audio/v1/tts'
                      : 'http://127.0.0.1:9880'),
    }
  }

  const custom = cfg.customEngines.find((c) => c.id === wanted)
  if (custom) {
    return { ...custom, builtin: false }
  }

  // Fallback to indextts25 if unknown ID was passed
  const fallbackBuiltin = BUILTIN_TTS_ENGINES[0]
  return {
    ...fallbackBuiltin,
    ...(cfg.builtins.indextts25 || {}),
  }
}

export function getSafeTtsConfigSummary(repoRoot = REPO_ROOT) {
  const cfg = loadTtsConfig(repoRoot)
  const engines = [
    ...BUILTIN_TTS_ENGINES.map((b) => {
      const ov = cfg.builtins[b.id] || {}
      const out = { ...b, ...ov }
      if (b.id === 'minimax-tts' || b.id === 'fish-audio') {
        out.hasApiKey = Boolean(String(ov.apiKey || '').trim())
        out.apiKeyMasked = maskSecret(ov.apiKey)
        out.apiKey = undefined
      }
      if (b.id === 'doubao-tts') {
        out.hasToken = Boolean(String(ov.token || '').trim())
        out.tokenMasked = maskSecret(ov.token)
        out.token = undefined
      }
      return out
    }),
    ...cfg.customEngines.map((c) => ({
      ...c,
      hasApiKey: Boolean(c.apiKey),
      apiKeyMasked: maskSecret(c.apiKey),
      apiKey: undefined,
    })),
  ]
  const activeEngine = engines.find((e) => e.id === cfg.activeEngineId) || engines[0]
  return {
    activeEngineId: cfg.activeEngineId,
    activeEngine,
    engines,
    templates: QUICK_TTS_TEMPLATES,
    configPath: configFilePath(repoRoot),
    updatedAt: cfg.updatedAt,
  }
}
