import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import {
  alignSubtitlesToSpeechAudio,
  buildSentenceSubtitles,
  loadEnv,
  normalizeNumeralsForDisplay,
  probeAudioDuration,
  readScriptJson,
  registerTool,
  REPO_ROOT,
  resolveBinaries,
  resolveEnvPath,
  resolvePackagePath,
  runCommandRedirected,
  subChunksMatchNarration,
  toTtsText,
  writeScriptJson,
} from '../shared/index.js'
import {
  castVoicesWithLlm,
  cloneRecordedVoice,
  deleteImportedVoice,
  discoverEmotionReferences,
  ensureDefaultReferenceVoices,
  findBestAvailableWavVoice,
  getVoiceCatalog,
  importVoicePack,
  matchAllScenesInScript,
  matchVoiceForScene,
  syncVoiceLibraryJson,
} from './voice-manager.js'
import { ensureTtsServer, getTtsServerHealth, stopTtsServer } from './tts-server-manager.js'
import {
  getTtsInstallerCatalog,
  installTtsEngine,
  TTS_INSTALLER_PACKAGES,
} from './tts-installer.js'
import {
  addOrUpdateCustomTtsEngine,
  BUILTIN_TTS_ENGINES,
  getActiveTtsEngineId,
  getSafeTtsConfigSummary,
  isLocalIndexTts25Installed,
  loadTtsConfig,
  normalizeVoiceEmotion,
  QUICK_TTS_TEMPLATES,
  removeCustomTtsEngine,
  resolveTtsEngineSpec,
  resolveTtsEngineWithGuard,
  saveTtsConfig,
  setActiveTtsEngine,
  STORY_VOICE_EMOTIONS,
  VOICE_ENGINE_TIERS,
} from './tts-config.js'

export {
  castVoicesWithLlm,
  cloneRecordedVoice,
  deleteImportedVoice,
  discoverEmotionReferences,
  ensureDefaultReferenceVoices,
  getVoiceCatalog,
  importVoicePack,
  matchAllScenesInScript,
  matchVoiceForScene,
  syncVoiceLibraryJson,
  ensureTtsServer,
  getTtsServerHealth,
  stopTtsServer,
  getTtsInstallerCatalog,
  installTtsEngine,
  TTS_INSTALLER_PACKAGES,
  isLocalIndexTts25Installed,
  loadTtsConfig,
  normalizeVoiceEmotion,
  saveTtsConfig,
  setActiveTtsEngine,
  addOrUpdateCustomTtsEngine,
  removeCustomTtsEngine,
  getActiveTtsEngineId,
  resolveTtsEngineSpec,
  resolveTtsEngineWithGuard,
  getSafeTtsConfigSummary,
  BUILTIN_TTS_ENGINES,
  QUICK_TTS_TEMPLATES,
  STORY_VOICE_EMOTIONS,
  VOICE_ENGINE_TIERS,
}

function substituteTemplateValue(tmpl, vars) {
  if (typeof tmpl === 'string') {
    const exactKey = /^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/.exec(tmpl.trim())
    if (exactKey && exactKey[1] in vars && typeof vars[exactKey[1]] === 'number') {
      return vars[exactKey[1]]
    }
    return tmpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => (k in vars ? String(vars[k] ?? '') : ''))
  }
  if (Array.isArray(tmpl)) return tmpl.map((x) => substituteTemplateValue(x, vars))
  if (tmpl && typeof tmpl === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(tmpl)) out[k] = substituteTemplateValue(v, vars)
    return out
  }
  return tmpl
}

function getByDotPath(obj, dotPath) {
  if (!obj || typeof obj !== 'object') return undefined
  const parts = String(dotPath || '').split('.').filter(Boolean)
  let cur = obj
  for (const part of parts) {
    if (cur && typeof cur === 'object' && part in cur) cur = cur[part]
    else return undefined
  }
  return cur
}

function splitCliArgsTemplate(argsTemplate, vars) {
  if (Array.isArray(argsTemplate)) {
    return argsTemplate.map((token) => String(substituteTemplateValue(String(token), vars)))
  }
  const raw = String(argsTemplate || '')
  const tokens = []
  const rx = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m
  while ((m = rx.exec(raw)) !== null) {
    const tok = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]
    tokens.push(String(substituteTemplateValue(tok, vars)))
  }
  return tokens
}

async function normalizeOutputToPcmWav(rawAudioPath, targetWavPath) {
  const { ffmpeg } = resolveBinaries()
  const header = readFileSync(rawAudioPath).subarray(0, 12)
  const isRiffWav = header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WAVE'
  if (isRiffWav && resolve(rawAudioPath) === resolve(targetWavPath)) {
    return targetWavPath
  }
  const tmpOut = resolve(rawAudioPath) === resolve(targetWavPath) ? `${targetWavPath}.norm.wav` : targetWavPath
  const conv = await runCommandRedirected(
    ffmpeg,
    ['-y', '-i', rawAudioPath, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', tmpOut],
    { timeoutMs: 60_000 },
  )
  if (conv.code !== 0 || !existsSync(tmpOut)) {
    throw new Error(`FFmpeg 音频转码失败: ${conv.stderr || conv.stdout}`)
  }
  if (tmpOut !== targetWavPath) {
    const buf = readFileSync(tmpOut)
    writeFileSync(targetWavPath, buf)
    try { rmSync(tmpOut, { force: true }) } catch {}
  }
  return targetWavPath
}

async function synthesizeViaCustomHttpTts(spec, vars, absOutputPath) {
  const endpointRaw = String(spec.endpoint || '').trim()
  if (!endpointRaw) throw new Error(`自定义配音模型「${spec.name}」未配置接口地址 (endpoint)。`)
  const headers = { ...(spec.headers && typeof spec.headers === 'object' ? spec.headers : {}) }
  if (spec.apiKey && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${spec.apiKey}`
  }

  let targetUrl = endpointRaw
  let method = spec.kind === 'openai-tts' ? 'POST' : spec.method === 'GET' ? 'GET' : 'POST'
  let reqBody = undefined

  if (spec.kind === 'openai-tts') {
    if (!/\/audio\/speech\/?$/i.test(targetUrl)) {
      targetUrl = `${targetUrl.replace(/\/+$/, '')}/audio/speech`
    }
    headers['Content-Type'] = headers['Content-Type'] || 'application/json'
    reqBody = JSON.stringify({
      model: spec.model || 'tts-1',
      input: vars.text,
      voice: spec.voice || vars.voice || 'alloy',
      response_format: spec.responseFormat || 'wav',
      speed: Number(vars.speed) || 1.0,
    })
  } else if (method === 'GET') {
    const u = new URL(targetUrl)
    const tmpl = typeof spec.payloadTemplate === 'object' && spec.payloadTemplate !== null ? substituteTemplateValue(spec.payloadTemplate, vars) : {}
    for (const [k, v] of Object.entries(tmpl)) {
      if (v !== undefined && v !== '') u.searchParams.set(k, String(v))
    }
    targetUrl = u.toString()
  } else {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json'
    const baseTmpl =
      typeof spec.payloadTemplate === 'string'
        ? JSON.parse(substituteTemplateValue(spec.payloadTemplate, vars))
        : substituteTemplateValue(spec.payloadTemplate || { text: '{{text}}', voice: '{{voiceName}}', lang: '{{lang}}' }, vars)
    reqBody = JSON.stringify(baseTmpl)
  }

  const res = await fetch(targetUrl, {
    method,
    headers,
    body: reqBody,
    signal: AbortSignal.timeout(180_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status} (${spec.name}): ${errText.slice(0, 240)}`)
  }
  const ctype = String(res.headers.get('content-type') || '').toLowerCase()
  const rawBuf = Buffer.from(await res.arrayBuffer())
  if (rawBuf.length < 32) {
    throw new Error(`自定义 TTS「${spec.name}」返回空音频数据`)
  }

  const tmpRawPath = `${absOutputPath}.raw${ctype.includes('mpeg') || spec.responseFormat === 'mp3' ? '.mp3' : '.bin'}`
  if (spec.responseType === 'json_base64' || (ctype.includes('application/json') && spec.responseType !== 'binary')) {
    const json = JSON.parse(rawBuf.toString('utf8'))
    if (spec.responseType === 'json_url' || (!spec.responseType && typeof getByDotPath(json, spec.responseAudioPath || 'url') === 'string' && /^https?:\/\//i.test(getByDotPath(json, spec.responseAudioPath || 'url')))) {
      const audioUrl = getByDotPath(json, spec.responseAudioPath || 'url') || json.url || json.audio_url
      if (!audioUrl) throw new Error(`未在 JSON 返回字段「${spec.responseAudioPath || 'url'}」找到音频链接`)
      const dl = await fetch(audioUrl, { signal: AbortSignal.timeout(120_000) })
      if (!dl.ok) throw new Error(`下载返回音频失败 HTTP ${dl.status}`)
      writeFileSync(tmpRawPath, Buffer.from(await dl.arrayBuffer()))
    } else {
      const b64Field =
        getByDotPath(json, spec.responseAudioPath || 'audio') ||
        json.audio ||
        json.audio_base64 ||
        json.data?.audio
      if (typeof b64Field !== 'string' || !b64Field.trim()) {
        throw new Error(`未在 JSON 返回字段「${spec.responseAudioPath || 'audio'}」找到 base64 音频`)
      }
      writeFileSync(tmpRawPath, Buffer.from(b64Field.replace(/^data:.*?;base64,/, ''), 'base64'))
    }
  } else {
    writeFileSync(tmpRawPath, rawBuf)
  }

  try {
    await normalizeOutputToPcmWav(tmpRawPath, absOutputPath)
  } finally {
    try { rmSync(tmpRawPath, { force: true }) } catch {}
  }
  return { ok: true, provider: `${spec.id}-http`, outputPath: absOutputPath }
}

async function synthesizeViaCustomCliTts(spec, vars, absOutputPath) {
  const cmd = String(spec.command || '').trim()
  if (!cmd) throw new Error(`自定义命令行配音模型「${spec.name}」未填写可执行命令 (command)。`)
  const outExt = String(spec.outputExt || '.wav').startsWith('.') ? spec.outputExt : `.${spec.outputExt || 'wav'}`
  const stagedOut = outExt.toLowerCase() === '.wav' ? absOutputPath : `${absOutputPath}${outExt}`
  const cmdVars = { ...vars, output: stagedOut }
  const args = splitCliArgsTemplate(spec.argsTemplate || '--text {{text}} --output {{output}}', cmdVars)
  const run = await runCommandRedirected(cmd, args, {
    cwd: spec.cwd && existsSync(spec.cwd) ? spec.cwd : REPO_ROOT,
    timeoutMs: 180_000,
  })
  if (run.code !== 0 || !existsSync(stagedOut) || statSync(stagedOut).size < 100) {
    throw new Error(`命令执行失败 (${cmd}): ${(run.stderr || run.stdout || `exit ${run.code}`).slice(0, 320)}`)
  }
  try {
    await normalizeOutputToPcmWav(stagedOut, absOutputPath)
  } finally {
    if (stagedOut !== absOutputPath) {
      try { rmSync(stagedOut, { force: true }) } catch {}
    }
  }
  return { ok: true, provider: `${spec.id}-cli`, outputPath: absOutputPath }
}

async function synthesizeViaMinimaxCloudTts(spec, text, speed = 1.0, emotion = 'neutral', absOutputPath = '', explicitVoiceId = '') {
  const apiKey = String(spec.apiKey || process.env.MINIMAX_API_KEY || '').trim()
  if (!apiKey) throw new Error('MiniMax Speech 云端配音未填写 API Key，请在「AI 引擎中心 -> 配音引擎」中配置。')
  const endpoint = String(spec.endpoint || 'https://api.minimaxi.com/v1/t2a_v2').trim()
  const model = String(spec.model || 'speech-02-hd').trim()
  const voiceId = String(explicitVoiceId && explicitVoiceId !== 'auto' ? explicitVoiceId : spec.voiceId || spec.voice || 'male-qn-qingse').trim()
  const emoNorm = normalizeVoiceEmotion(emotion)
  const emoVal = emoNorm.minimaxEmotion || 'neutral'
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      text: String(text || ''),
      stream: false,
      voice_setting: {
        voice_id: voiceId,
        speed: Math.max(0.5, Math.min(2.0, Number(speed) || 1.0)),
        vol: 1.0,
        pitch: 0,
        ...(emoVal !== 'neutral' ? { emotion: emoVal } : {}),
      },
      audio_setting: { sample_rate: 32000, bitrate: 128000, format: 'mp3', channel: 1 },
    }),
    signal: AbortSignal.timeout(120_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || (json?.base_resp?.status_code && json.base_resp.status_code !== 0)) {
    throw new Error(`MiniMax Speech 合成失败: ${json?.base_resp?.status_msg || json?.error?.message || `HTTP ${res.status}`}`)
  }
  const rawAudio = json?.data?.audio || json?.data?.audio_url || ''
  if (!rawAudio) throw new Error('MiniMax Speech 返回中未找到 audio 数据')
  const tmpRaw = `${absOutputPath}.minimax.mp3`
  if (/^https?:\/\//i.test(rawAudio)) {
    const dl = await fetch(rawAudio, { signal: AbortSignal.timeout(90_000) })
    if (!dl.ok) throw new Error(`下载 MiniMax 音频失败 HTTP ${dl.status}`)
    writeFileSync(tmpRaw, Buffer.from(await dl.arrayBuffer()))
  } else {
    writeFileSync(tmpRaw, Buffer.from(String(rawAudio), 'hex'))
  }
  try {
    await normalizeOutputToPcmWav(tmpRaw, absOutputPath)
  } finally {
    try { rmSync(tmpRaw, { force: true }) } catch {}
  }
  return { ok: true, provider: `minimax-tts (${model})`, outputPath: absOutputPath }
}

async function synthesizeViaDoubaoCloudTts(spec, text, speed = 1.0, emotion = 'neutral', absOutputPath = '', explicitVoiceId = '') {
  const appId = String(spec.appId || process.env.DOUBAO_TTS_APPID || '').trim()
  const token = String(spec.token || process.env.DOUBAO_TTS_TOKEN || '').trim()
  if (!appId || !token) {
    throw new Error('火山方舟豆包语音 TTS 未填写 AppID 或 Token，请在「AI 引擎中心 -> 配音引擎」中配置。')
  }
  const endpoint = String(spec.endpoint || 'https://openspeech.bytedance.com/api/v1/tts').trim()
  const cluster = String(spec.cluster || 'volcano_tts').trim()
  const voiceType = String(explicitVoiceId && explicitVoiceId !== 'auto' ? explicitVoiceId : spec.voiceType || spec.voice || 'zh_male_m392_conversation_wvae_bigtts').trim()
  const emoNorm = normalizeVoiceEmotion(emotion)
  const reqId = `dsh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer;${token}`,
    },
    body: JSON.stringify({
      app: { appid: appId, token, cluster },
      user: { uid: 'dsh-video-workbench' },
      audio: {
        voice_type: voiceType,
        encoding: 'mp3',
        speed_ratio: Math.max(0.8, Math.min(2.0, Number(speed) || 1.0)),
        volume_ratio: 1.0,
        pitch_ratio: 1.0,
        ...(emoNorm.doubaoEmotion && emoNorm.doubaoEmotion !== 'neutral' ? { emotion: emoNorm.doubaoEmotion } : {}),
      },
      request: {
        reqid: reqId,
        text: String(text || ''),
        text_type: 'plain',
        operation: 'query',
      },
    }),
    signal: AbortSignal.timeout(120_000),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || (json?.code !== undefined && Number(json.code) !== 3000 && Number(json.code) !== 0)) {
    throw new Error(`火山方舟豆包 TTS 合成失败: ${json?.message || json?.error || `code ${json?.code || res.status}`}`)
  }
  const b64 = String(json?.data || '').trim()
  if (!b64) throw new Error('火山方舟豆包 TTS 未返回音频 base64 数据')
  const tmpRaw = `${absOutputPath}.doubao.mp3`
  writeFileSync(tmpRaw, Buffer.from(b64, 'base64'))
  try {
    await normalizeOutputToPcmWav(tmpRaw, absOutputPath)
  } finally {
    try { rmSync(tmpRaw, { force: true }) } catch {}
  }
  return { ok: true, provider: `doubao-tts (${voiceType})`, outputPath: absOutputPath }
}

async function synthesizeViaFishAudioTts(spec, text, speed = 1.0, emotion = 'neutral', absOutputPath = '', explicitVoiceId = '') {
  const apiKey = String(spec.apiKey || process.env.FISH_AUDIO_API_KEY || '').trim()
  const endpoint = String(spec.endpoint || 'https://api.fish.audio/v1/tts').trim()
  const isLocal = /127\.0\.0\.1|localhost/i.test(endpoint)
  if (!apiKey && !isLocal) {
    throw new Error('Fish Audio 云端配音未填写 API Key，请在「AI 引擎中心 -> 配音引擎」中配置。')
  }
  const referenceId = String(explicitVoiceId && explicitVoiceId !== 'auto' ? explicitVoiceId : spec.referenceId || spec.voice || '').trim()
  const headers = {
    'Content-Type': 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    ...(spec.model ? { model: String(spec.model) } : {}),
  }
  const body = /\/audio\/speech\/?$/i.test(endpoint)
    ? { model: spec.model || 'speech-1.6', input: String(text || ''), voice: referenceId || 'default', response_format: 'wav', speed: Number(speed) || 1.0 }
    : {
        text: String(text || ''),
        format: 'wav',
        ...(referenceId ? { reference_id: referenceId } : {}),
        prosody: { speed: Math.max(0.5, Math.min(2.0, Number(speed) || 1.0)) },
      }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Fish Audio 合成失败 HTTP ${res.status}: ${errText.slice(0, 240)}`)
  }
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 128) throw new Error('Fish Audio 返回音频为空')
  const tmpRaw = `${absOutputPath}.fish.bin`
  writeFileSync(tmpRaw, buf)
  try {
    await normalizeOutputToPcmWav(tmpRaw, absOutputPath)
  } finally {
    try { rmSync(tmpRaw, { force: true }) } catch {}
  }
  return { ok: true, provider: `fish-audio (${spec.model || 'speech-1.6'})`, outputPath: absOutputPath }
}

async function synthesizeViaCosyVoice2Tts(spec, vars, emotionNorm, absOutputPath = '') {
  const endpoint = String(spec.endpoint || 'http://127.0.0.1:9882/tts').trim()
  const payload = {
    text: vars.text,
    instruct_text: emotionNorm.cosyvoiceTag || '',
    emotion: emotionNorm.key,
    speed: Number(vars.speed) || 1.0,
    ref_audio: vars.refAudio || '',
    prompt_text: vars.promptText || '',
    lang: vars.lang || 'zh',
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(180_000),
  })
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`CosyVoice 2 HTTP ${res.status} (${endpoint}): ${errText.slice(0, 240)}`)
  }
  const rawBuf = Buffer.from(await res.arrayBuffer())
  if (rawBuf.length < 128) throw new Error('CosyVoice 2 返回音频为空')
  const tmpRaw = `${absOutputPath}.cosy.wav`
  writeFileSync(tmpRaw, rawBuf)
  try {
    await normalizeOutputToPcmWav(tmpRaw, absOutputPath)
  } finally {
    try { rmSync(tmpRaw, { force: true }) } catch {}
  }
  return { ok: true, provider: 'cosyvoice2-http', outputPath: absOutputPath }
}

async function synthesizeViaEdgeTts(spec, text, speed = 1.0, explicitVoice = '', absOutputPath = '') {
  const cmd = String(spec.command || 'edge-tts').trim()
  const voice = String(explicitVoice && /Neural$/i.test(explicitVoice) ? explicitVoice : spec.defaultVoice || 'zh-CN-YunxiNeural').trim()
  const ratePct = Math.max(-40, Math.min(50, Math.round((Number(speed || 1.0) - 1.0) * 100)))
  const rateArg = `${ratePct >= 0 ? '+' : ''}${ratePct}%`
  const tmpMp3 = `${absOutputPath}.edge.mp3`
  const run = await runCommandRedirected(cmd, ['--text', String(text || ''), '--voice', voice, `--rate=${rateArg}`, '--write-media', tmpMp3], {
    timeoutMs: 90_000,
  })
  if (run.code !== 0 || !existsSync(tmpMp3) || statSync(tmpMp3).size < 128) {
    throw new Error(`Edge-TTS 合成失败: ${(run.stderr || run.stdout || `exit ${run.code}`).slice(0, 260)}`)
  }
  try {
    await normalizeOutputToPcmWav(tmpMp3, absOutputPath)
  } finally {
    try { rmSync(tmpMp3, { force: true }) } catch {}
  }
  return { ok: true, provider: `edge-tts-fallback (${voice})`, outputPath: absOutputPath }
}

async function synthesizeViaWindowsSapi(text, speed = 1.0, gender = 'neutral', absOutputPath = '') {
  if (process.platform !== 'win32') {
    throw new Error('Windows SAPI 引擎仅在 Windows 系统可用')
  }
  const tmpDir = join(REPO_ROOT, '.tmp')
  mkdirSync(tmpDir, { recursive: true })
  const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const tmpTxt = join(tmpDir, `sapi-${stamp}.txt`)
  const tmpRawWav = join(tmpDir, `sapi-${stamp}.wav`)
  writeFileSync(tmpTxt, String(text || '').trim(), 'utf8')

  // System.Speech Rate range is -10..10 (roughly +-10% speed per step)
  const sapiRate = Math.max(-6, Math.min(6, Math.round((Number(speed || 1.0) - 1.0) * 14)))
  const psScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.Speech',
    '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    `$voices = $s.GetInstalledVoices() | Where-Object { $_.Enabled }`,
    '$zh = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like "zh*" } | Select-Object -First 1',
    'if ($zh) { $s.SelectVoice($zh.VoiceInfo.Name) }',
    `$s.Rate = ${sapiRate}`,
    '$s.Volume = 100',
    `$s.SetOutputToWaveFile('${tmpRawWav.replace(/'/g, "''")}')`,
    `$txt = [System.IO.File]::ReadAllText('${tmpTxt.replace(/'/g, "''")}', [System.Text.Encoding]::UTF8)`,
    '$s.Speak($txt)',
    '$s.Dispose()',
  ].join('; ')

  try {
    const run = await runCommandRedirected(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { cwd: tmpDir, timeoutMs: 60_000 },
    )
    if (run.code !== 0 || !existsSync(tmpRawWav) || statSync(tmpRawWav).size < 128) {
      throw new Error(`Windows 原生语音合成失败: ${(run.stderr || run.stdout || `exit ${run.code}`).slice(0, 300)}`)
    }
    await normalizeOutputToPcmWav(tmpRawWav, absOutputPath)
    return { ok: true, provider: 'windows-sapi-cpu', outputPath: absOutputPath }
  } finally {
    try { rmSync(tmpTxt, { force: true }) } catch {}
    try { rmSync(tmpRawWav, { force: true }) } catch {}
  }
}

/**
 * Safe speech rate / time-stretch guard range for IndexTTS-2.5 & FFmpeg atempo.
 * Stretching beyond 0.94x~1.08x causes unnatural pitch/formant distortion or chipmunk artifacts.
 */
export const SAFE_TTS_SPEED_RANGE = Object.freeze({
  min: 0.94,
  max: 1.08,
})

const EXTERNAL_EMO_REF_DIR_RE = /(?:^|[\\/])(?:情感参考|emotion[_-]?ref(?:s|erences?)?)(?:[\\/]|$)/i

/**
 * Guard against cross-speaker / cross-language `emoRefAudio` contamination (e.g. mixing English female
 * emotion WAVs from an external emotion-reference folder into a Chinese male speaker voice).
 * Default is strictly OFF (`useEmotionRefAudio: false`, `emoRefAudio: ''`).
 * Only allows an explicit `emoRefAudio` when BOTH `useEmotionRefAudio === true` AND
 * `confirmSameSpeakerEmoRef === true` are explicitly confirmed by the caller.
 */
export function resolveSafeEmotionReferenceAudio({
  useEmotionRefAudio = false,
  emoRefAudio = '',
  confirmSameSpeakerEmoRef = false,
  matchedEmotionAudio = '',
} = {}) {
  const cleanEmoRef = String(emoRefAudio || '').trim()
  const hasExplicitFile = Boolean(cleanEmoRef && existsSync(cleanEmoRef))

  if (useEmotionRefAudio !== true) {
    let blockedReason = ''
    if (cleanEmoRef || matchedEmotionAudio) {
      blockedReason = 'useEmotionRefAudio 默认关闭，已阻断外部 emoRefAudio 挂载以防止跨人/跨语种串音畸变（仅依赖纯净单一主参考音色）'
    }
    return { emoRefAudio: '', enabled: false, blockedReason }
  }

  // Even when `useEmotionRefAudio` is turned on, NEVER auto-mount external `情感参考/*.wav` packs!
  if (!cleanEmoRef) {
    return {
      emoRefAudio: '',
      enabled: false,
      blockedReason: '已禁止自动挂载外部 情感参考/*.wav；如需启用情绪参考音频，请显式指定同音色参考 WAV 并确认 confirmSameSpeakerEmoRef=true',
    }
  }
  if (!hasExplicitFile) {
    return {
      emoRefAudio: '',
      enabled: false,
      blockedReason: `指定的情绪参考音频不存在，已忽略: ${cleanEmoRef}`,
    }
  }
  if (confirmSameSpeakerEmoRef !== true) {
    const looksExternalPack = EXTERNAL_EMO_REF_DIR_RE.test(cleanEmoRef)
    return {
      emoRefAudio: '',
      enabled: false,
      blockedReason: looksExternalPack
        ? '检测到外部 情感参考/ 异人或跨语种样本且未勾选同音色确认（confirmSameSpeakerEmoRef=true），已强制阻断以防变调串音'
        : '启用 emoRefAudio 必须显式确认 confirmSameSpeakerEmoRef=true（确认与主音色为同一说话人），已阻断未确认样本',
    }
  }

  return {
    emoRefAudio: resolve(cleanEmoRef),
    enabled: true,
    blockedReason: '',
  }
}

/**
 * Compute pitch-safe speech speed, IndexTTS `durationFactor`, and post-TTS FFmpeg `atempo` ratio,
 * strictly clamped inside `SAFE_TTS_SPEED_RANGE` (0.94x~1.08x) so aggressive targetDurationSec
 * windows can NEVER compress or distort vocal timbre.
 */
export function computeSafeTargetDurationControl({
  text = '',
  targetDurationSec = 0,
  actualDurationSec = 0,
  explicitSpeed = NaN,
  explicitDurationFactor = NaN,
  sceneSpeed = NaN,
} = {}) {
  const clampSafe = (v) => Number(Math.max(SAFE_TTS_SPEED_RANGE.min, Math.min(SAFE_TTS_SPEED_RANGE.max, v)).toFixed(3))
  const wantedTargetSec = Number(targetDurationSec)
  const hasExplicitSpeed = Number.isFinite(Number(explicitSpeed)) && Number(explicitSpeed) > 0
  const hasExplicitDurFactor = Number.isFinite(Number(explicitDurationFactor)) && Number(explicitDurationFactor) > 0
  const hasSceneSpeed = Number.isFinite(Number(sceneSpeed)) && Number(sceneSpeed) > 0

  let estNaturalSec = 0
  let rawTargetFactor = NaN
  let clampedTargetFactor = NaN
  let speedClamped = false

  if (Number.isFinite(wantedTargetSec) && wantedTargetSec >= 0.8 && !hasExplicitSpeed && !hasExplicitDurFactor) {
    const cleanText = String(text || '')
    const cleanLen = cleanText.replace(/[\s，。！？；：、""''《》()（）,.!?;:'"-]/g, '').length
    const punctSec = (cleanText.match(/[，、；,]/g) || []).length * 0.14 + (cleanText.match(/[。！？.!?]/g) || []).length * 0.24
    estNaturalSec = Number(Math.max(0.8, cleanLen / 4.1 + punctSec + 0.18).toFixed(3))
    rawTargetFactor = wantedTargetSec / estNaturalSec
    clampedTargetFactor = clampSafe(rawTargetFactor)
    if (Math.abs(rawTargetFactor - clampedTargetFactor) > 0.001) speedClamped = true
  }

  let effectiveSpeed = 1.0
  let effectiveDurationFactor = 1.0
  if (hasExplicitSpeed) {
    const rawSpd = Number(explicitSpeed)
    effectiveSpeed = clampSafe(rawSpd)
    if (Math.abs(rawSpd - effectiveSpeed) > 0.001) speedClamped = true
    effectiveDurationFactor = clampSafe(1.0 / effectiveSpeed)
  } else if (hasExplicitDurFactor) {
    const rawDf = Number(explicitDurationFactor)
    effectiveDurationFactor = clampSafe(rawDf)
    if (Math.abs(rawDf - effectiveDurationFactor) > 0.001) speedClamped = true
    effectiveSpeed = clampSafe(1.0 / effectiveDurationFactor)
  } else if (Number.isFinite(clampedTargetFactor) && clampedTargetFactor > 0) {
    effectiveDurationFactor = clampedTargetFactor
    effectiveSpeed = clampSafe(1.0 / effectiveDurationFactor)
  } else if (hasSceneSpeed) {
    const rawSc = Number(sceneSpeed)
    effectiveSpeed = clampSafe(rawSc)
    if (Math.abs(rawSc - effectiveSpeed) > 0.001) speedClamped = true
    effectiveDurationFactor = clampSafe(1.0 / effectiveSpeed)
  }

  // Post-synthesis FFmpeg atempo ratio (when actual WAV still exceeds targetDurationSec)
  let needsAtempoFit = false
  let rawAtempoRatio = 1.0
  let safeAtempoRatio = 1.0
  let atempoClamped = false
  const actualSec = Number(actualDurationSec)
  if (Number.isFinite(wantedTargetSec) && wantedTargetSec >= 0.8 && Number.isFinite(actualSec) && actualSec > wantedTargetSec * 1.04) {
    needsAtempoFit = true
    rawAtempoRatio = actualSec / (wantedTargetSec * 0.98)
    safeAtempoRatio = clampSafe(rawAtempoRatio)
    if (Math.abs(rawAtempoRatio - safeAtempoRatio) > 0.001) atempoClamped = true
  }

  return {
    estNaturalSec,
    effectiveSpeed,
    effectiveDurationFactor,
    speedClamped,
    needsAtempoFit,
    rawAtempoRatio: Number(rawAtempoRatio.toFixed(3)),
    safeAtempoRatio,
    atempoClamped,
    range: SAFE_TTS_SPEED_RANGE,
  }
}

/**
 * Core execution function for `generate_speech`.
 * Synthesizes WAV via IndexTTS-2.5, IndexTTS-2, GPT-SoVITS, or user-configured custom HTTP/OpenAI/CLI TTS engines,
 * measures exact duration via `ffprobe`, computes `durationInFrames = Math.ceil(durationSec * fps)`, and updates `script.json`.
 */
export async function executeGenerateSpeech(args = {}) {
  loadEnv()
  const {
    text,
    emotion = '平静',
    emoAlpha: rawEmoAlpha,
    emoRefAudio = '',
    emoVector = null,
    useEmotionRefAudio = false,
    confirmSameSpeakerEmoRef = false,
    confirm_same_speaker_emo_ref = false,
    targetDurationSec = 0,
    fitTargetDuration = false,
    voiceRefAudio = '',
    speakerAssetRef = '',
    lang = '',
    durationFactor = 1.0,
    outputPath,
    fps = 30,
    engine: requestedEngine = '',
    voiceId = 'auto',
    scriptPath = '',
    sceneId = '',
    allowDirectPython = false,
    allowFallbackDowngrade = false,
    runCommandFn = runCommandRedirected,
  } = args

  if (!text || !String(text).trim()) {
    throw new Error('Parameter `text` is required for generate_speech.')
  }
  if (!outputPath || !String(outputPath).trim()) {
    throw new Error('Parameter `outputPath` is required for generate_speech.')
  }

  const engineSpec = resolveTtsEngineWithGuard(requestedEngine || getActiveTtsEngineId(), {
    allowFallbackDowngrade: Boolean(allowFallbackDowngrade),
  })
  const engine = engineSpec.id
  const emotionNorm = normalizeVoiceEmotion(emotion, rawEmoAlpha)
  const effectiveEmotionZh = emotionNorm.zh
  const effectiveEmoAlpha = emotionNorm.emoAlpha

  let projectMeta = {}
  let targetScene = { narration: text, emotion, voiceId }
  let resolvedScriptPath = ''

  if (scriptPath) {
    try {
      const loaded = readScriptJson(scriptPath)
      resolvedScriptPath = loaded.scriptPath
      projectMeta = loaded.data
      if (sceneId && Array.isArray(loaded.data.scenes)) {
        const found = loaded.data.scenes.find((s) => s.id === sceneId || String(s.index) === String(sceneId))
        if (found) targetScene = { ...found, narration: text, emotion: emotion || found.emotion }
      }
    } catch {}
  }
  // A 口播剪辑 scene plays the person's own recorded voice: a synthetic voice must never replace it
  if (sceneId && targetScene && targetScene.voiceSource === 'host') {
    const err = new Error(`「${targetScene.title || sceneId}」这一幕用的是你本人的原声（口播剪辑），不能用 AI 重新配音。要改说的内容，请到「AI 剪辑」面板调整剪辑后重新生成剪辑工程。`)
    err.code = 'HOST_VOICE_LOCKED'
    err.status = 409
    throw err
  }

  // 1. Match or select voice from Voice Pack Catalog
  const { voices } = getVoiceCatalog()
  const matched = matchVoiceForScene(targetScene, projectMeta, voices, voiceId)
  const selectedVoice = matched.voice

  // 2. Resolve output WAV path
  const baseDir = resolvedScriptPath ? dirname(resolvedScriptPath) : REPO_ROOT
  const absOutputPath = isAbsolute(outputPath) ? outputPath : resolve(baseDir, outputPath)
  mkdirSync(dirname(absOutputPath), { recursive: true })

  // Reference audio selection (locked explicit `voiceRefAudio` ALWAYS wins to preserve speaker identity!)
  let effectiveVoice = selectedVoice
  const explicitLockedRef = String(voiceRefAudio || '').trim()
  let refAudio = explicitLockedRef && existsSync(explicitLockedRef) ? resolve(explicitLockedRef) : selectedVoice.resolvedRefPath || ''
  const fallbackRef = resolveEnvPath('DEFAULT_REF_AUDIO', '')
  if (!refAudio || !existsSync(refAudio) || refAudio.toLowerCase().endsWith('.pt')) {
    const siblingWav = ['.wav', '.mp3', '.flac']
      .map((audioExt) => (refAudio ? refAudio.replace(/\.pt$/i, audioExt) : ''))
      .find((cand) => cand && existsSync(cand))
    if (siblingWav) {
      refAudio = siblingWav
    } else {
      const wavMatch = findBestAvailableWavVoice(voices, selectedVoice)
      if (wavMatch?.resolvedRefPath) {
        effectiveVoice = wavMatch
        refAudio = wavMatch.resolvedRefPath
      } else {
        refAudio = fallbackRef || refAudio
      }
    }
  }

  // Strictly guard emotion reference audio: NEVER auto-mount external cross-speaker / foreign-language
  // emotion WAVs (`情感参考/*.wav`)! Only allow explicit `emoRefAudio` when BOTH `useEmotionRefAudio === true`
  // AND `confirmSameSpeakerEmoRef === true` are explicitly confirmed.
  const sameSpeakerConfirmed = confirmSameSpeakerEmoRef === true || confirm_same_speaker_emo_ref === true
  const emoRefResolution = resolveSafeEmotionReferenceAudio({
    useEmotionRefAudio: useEmotionRefAudio === true,
    emoRefAudio,
    confirmSameSpeakerEmoRef: sameSpeakerConfirmed,
    matchedEmotionAudio: matched.emotionAudio || '',
  })
  const resolvedEmoAudio = emoRefResolution.emoRefAudio
  const emoRefBlockedReason = emoRefResolution.blockedReason

  const resolvedPromptText =
    effectiveVoice.promptText || (fallbackRef && refAudio === fallbackRef ? process.env.DEFAULT_REF_TEXT || '' : '')
  const allowPlaceholder =
    Boolean(args.allowPlaceholder) || String(process.env.TTS_ALLOW_PLACEHOLDER || '') === '1'
  const bridgeScript = resolvePackagePath('scripts', 'tts-bridge.py')
  const placeholderPythonBin = resolveEnvPath('INDEXTTS_PYTHON', '') || resolveEnvPath('GPTVOICE_PYTHON', '') || 'python'

  const displayNarration = normalizeNumeralsForDisplay(String(text).trim())
  const explicitTtsText = args.ttsText ? String(args.ttsText).trim() : ''
  const cachedTargetTts =
    targetScene?.ttsText && targetScene?.ttsNarrationRef === displayNarration
      ? String(targetScene.ttsText).trim()
      : ''
  // Pronunciation-only text (digits → Chinese spoken reading + breath pauses); NEVER shown on screen
  const spokenText = explicitTtsText || cachedTargetTts || toTtsText(displayNarration)

  const explicitSpeed = Number(args.speed)
  const explicitDurFactor = args.durationFactor !== undefined ? Number(args.durationFactor) : NaN
  const sceneSpeed = Number(targetScene?.speechRate)
  const wantedTargetSec = Number(targetDurationSec)
  const preDurationCtrl = computeSafeTargetDurationControl({
    text: spokenText,
    targetDurationSec: wantedTargetSec,
    explicitSpeed,
    explicitDurationFactor: explicitDurFactor,
    sceneSpeed,
  })
  const effectiveSpeed = preDurationCtrl.effectiveSpeed
  const effectiveDurationFactor = preDurationCtrl.effectiveDurationFactor

  let providerInfo = {}

  if (engineSpec.kind === 'windows-sapi') {
    providerInfo = await synthesizeViaWindowsSapi(spokenText, effectiveSpeed, effectiveVoice.gender || 'neutral', absOutputPath)
  } else if (engineSpec.kind === 'edge-tts') {
    providerInfo = await synthesizeViaEdgeTts(engineSpec, spokenText, effectiveSpeed, voiceId, absOutputPath)
  } else if (engineSpec.kind === 'minimax-tts') {
    providerInfo = await synthesizeViaMinimaxCloudTts(engineSpec, spokenText, effectiveSpeed, emotionNorm.key, absOutputPath, voiceId)
  } else if (engineSpec.kind === 'doubao-tts') {
    providerInfo = await synthesizeViaDoubaoCloudTts(engineSpec, spokenText, effectiveSpeed, emotionNorm.key, absOutputPath, voiceId)
  } else if (engineSpec.kind === 'fish-audio') {
    providerInfo = await synthesizeViaFishAudioTts(engineSpec, spokenText, effectiveSpeed, emotionNorm.key, absOutputPath, voiceId)
  } else if (engineSpec.kind === 'cosyvoice2') {
    providerInfo = await synthesizeViaCosyVoice2Tts(
      engineSpec,
      { text: spokenText, speed: effectiveSpeed, refAudio, promptText: resolvedPromptText, lang: lang || 'zh' },
      emotionNorm,
      absOutputPath,
    )
  } else if (engineSpec.kind === 'openai-tts' || engineSpec.kind === 'http-json' || engineSpec.kind === 'cli-command') {
    const customVars = {
      text: spokenText,
      emotion: String(emotion || '平静'),
      lang: String(lang || 'zh'),
      speed: Number((effectiveSpeed * (Number(engineSpec.speed) || 1.0)).toFixed(3)) || 1.0,
      voiceId: String(effectiveVoice.id || voiceId || 'default'),
      voice: String(engineSpec.voice || engineSpec.defaultVoice || effectiveVoice.name || 'default'),
      voiceName: String(effectiveVoice.name || engineSpec.voice || 'default'),
      model: String(engineSpec.model || ''),
      refAudio: refAudio || '',
      promptText: resolvedPromptText || '',
    }
    try {
      providerInfo =
        engineSpec.kind === 'cli-command'
          ? await synthesizeViaCustomCliTts(engineSpec, customVars, absOutputPath)
          : await synthesizeViaCustomHttpTts(engineSpec, customVars, absOutputPath)
    } catch (customErr) {
      if (!allowPlaceholder) {
        throw customErr
      }
      const fbRes = await runCommandRedirected(
        placeholderPythonBin,
        [
          bridgeScript,
          '--engine', 'fallback',
          '--text', spokenText,
          '--output', absOutputPath,
          '--emotion', emotion,
          '--voice-id', effectiveVoice.id,
        ],
        { timeoutMs: 60_000 },
      )
      if (fbRes.code !== 0 || !existsSync(absOutputPath)) throw customErr
      providerInfo = { ok: true, provider: 'acoustic-cadence-synth', placeholder: true }
    }
  } else {
    // 3. Built-in IndexTTS-2.5 / IndexTTS-2 / GPT-SoVITS bridge path
    const pythonBin =
      engineSpec.kind === 'gptvoice'
        ? engineSpec.pythonBin || resolveEnvPath('GPTVOICE_PYTHON', '') || resolveEnvPath('INDEXTTS_PYTHON', '') || 'python'
        : engineSpec.pythonBin || resolveEnvPath('INDEXTTS_PYTHON', '') || 'python'

    const endpoint =
      engineSpec.kind === 'gptvoice'
        ? engineSpec.endpoint || process.env.GPTVOICE_ENDPOINT || 'http://127.0.0.1:9881'
        : engineSpec.endpoint || process.env.INDEXTTS_ENDPOINT || 'http://127.0.0.1:9880'

    const engineRoot =
      engineSpec.kind === 'gptvoice'
        ? engineSpec.rootDir || resolveEnvPath('GPTVOICE_ROOT', '')
        : engineSpec.rootDir || resolveEnvPath('INDEXTTS_ROOT', '')

    // Zero-friction fresh-install guard: auto-create <engineRoot>/voices/ and seed a default speaker WAV if none exist
    if (!refAudio || !existsSync(refAudio)) {
      try {
        const seeded = await ensureDefaultReferenceVoices({
          idxRoot: engineSpec.kind === 'gptvoice' ? '' : engineRoot,
          gptRoot: engineSpec.kind === 'gptvoice' ? engineRoot : '',
        })
        if (seeded?.refPath && existsSync(seeded.refPath)) {
          refAudio = seeded.refPath
        }
      } catch {}
    }

    // Ensure / reuse persistent server for IndexTTS-2.5/2 (or check/start GPT-SoVITS if root configured)
    if (engineSpec.kind !== 'gptvoice' && !allowPlaceholder) {
      await ensureTtsServer({ engineId: engineSpec.id })
    } else if (engineSpec.kind === 'gptvoice' && !allowPlaceholder) {
      const h = await getTtsServerHealth(2500, 'gptvoice')
      if (!h.reachable) {
        await ensureTtsServer({ waitMs: 90_000, engineId: 'gptvoice' })
      }
    } else if (engineSpec.kind !== 'gptvoice') {
      try {
        const h = await getTtsServerHealth(2500, engineSpec.id)
        if (!h.ready) await ensureTtsServer({ waitMs: 5_000, engineId: engineSpec.id }).catch(() => {})
      } catch {}
    }

    const effectiveLang = String(lang || (engineSpec.kind === 'gptvoice' ? engineSpec.textLang || 'zh' : '')).trim()

    const effectiveEmoVector =
      Array.isArray(emoVector) && emoVector.length === 8
        ? emoVector
        : !resolvedEmoAudio && emotionNorm.key !== 'neutral'
          ? Array.from(emotionNorm.emoVector)
          : null

    const bridgeArgs = [
      bridgeScript,
      '--engine', engineSpec.kind,
      '--text', spokenText,
      '--output', absOutputPath,
      '--emotion', effectiveEmotionZh,
      '--emo-alpha', String(effectiveEmoAlpha),
      '--lang', effectiveLang,
      '--duration-factor', String(effectiveDurationFactor),
      '--speed', String(effectiveSpeed.toFixed(3)),
      '--voice-id', effectiveVoice.id,
      '--ref-audio', refAudio,
      '--emo-audio', resolvedEmoAudio,
      '--prompt-text', resolvedPromptText,
      '--endpoint', endpoint,
      '--engine-root', engineRoot,
      '--fallback-ref', fallbackRef || refAudio || '',
    ]
    if (effectiveEmoVector) {
      bridgeArgs.push('--emo-vector', JSON.stringify(effectiveEmoVector))
    }
    if (resolvedEmoAudio && sameSpeakerConfirmed) {
      bridgeArgs.push('--confirm-same-speaker-emo-ref')
    }
    if (allowDirectPython) {
      bridgeArgs.push('--allow-direct-python')
    }
    if (allowPlaceholder) {
      bridgeArgs.push('--allow-placeholder')
    }

    const synthResult = await runCommandFn(pythonBin, bridgeArgs, {
      timeoutMs: 420_000,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    })
    if (synthResult.code !== 0 || !existsSync(absOutputPath)) {
      let msg = synthResult.stderr || synthResult.stdout
      try {
        msg = JSON.parse(synthResult.stdout.trim().split(/\r?\n/).pop()).error || msg
      } catch {}
      throw new Error(`TTS synthesis failed: ${msg}`)
    }

    try {
      const lastLine = synthResult.stdout.trim().split(/\r?\n/).pop()
      providerInfo = JSON.parse(lastLine)
    } catch {}
  }

  // 4. Probe exact duration via `ffprobe` (strictly forbidden to guess duration)
  const safeFps = Number(fps) > 0 ? Number(fps) : Number(projectMeta.fps) || 30
  let probe = await probeAudioDuration(absOutputPath, safeFps)

  // Optional pitch-safe slice-window time-fit: strictly clamped to SAFE_TTS_SPEED_RANGE (0.94x~1.08x)
  // so FFmpeg `atempo` NEVER aggressively compresses vocals into chipmunk/distorted pitch.
  let durationFitted = false
  let durationFitClamped = preDurationCtrl.speedClamped
  let appliedAtempoRatio = 1.0
  const postDurationCtrl = computeSafeTargetDurationControl({
    text: spokenText,
    targetDurationSec: wantedTargetSec,
    actualDurationSec: probe.durationSec,
    explicitSpeed,
    explicitDurationFactor: explicitDurFactor,
    sceneSpeed,
  })
  if (fitTargetDuration && postDurationCtrl.needsAtempoFit) {
    const tempoRatio = postDurationCtrl.safeAtempoRatio
    if (postDurationCtrl.atempoClamped) durationFitClamped = true
    if (Math.abs(tempoRatio - 1.0) >= 0.005) {
      const { ffmpeg } = resolveBinaries()
      const fitTmp = `${absOutputPath}.fit.wav`
      const fitRun = await runCommandFn(
        ffmpeg,
        ['-y', '-i', absOutputPath, '-af', `atempo=${tempoRatio.toFixed(3)}`, '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', fitTmp],
        { timeoutMs: 45_000 },
      )
      if (fitRun.code === 0 && existsSync(fitTmp)) {
        writeFileSync(absOutputPath, readFileSync(fitTmp))
        try { rmSync(fitTmp, { force: true }) } catch {}
        probe = await probeAudioDuration(absOutputPath, safeFps)
        durationFitted = true
        appliedAtempoRatio = tempoRatio
      }
    }
  }

  // 5. Write back exact durationSec, durationInFrames, voiceId, and subtitle timestamps into `script.json`
  let scriptUpdated = false
  if (resolvedScriptPath && existsSync(resolvedScriptPath)) {
    const { data, projectDir } = readScriptJson(resolvedScriptPath)
    const relAudio = relative(projectDir, absOutputPath).replace(/\\/g, '/')
    if (Array.isArray(data.scenes)) {
      let updatedAny = false
      const subtitleMaxW =
        Number(data.width) < Number(data.height) ? 11 : Number(data.width) === Number(data.height) ? 13 : 16
      data.scenes = await Promise.all(
        data.scenes.map(async (scene) => {
          const isTarget =
            (sceneId && (scene.id === sceneId || String(scene.index) === String(sceneId))) ||
            (!sceneId && scene.audioFile && resolve(projectDir, scene.audioFile) === absOutputPath)
          if (!isTarget) return scene
          updatedAny = true
          // Scene length = lead-in + MEASURED voice duration + tail (never guessed)
          const leadSec = Number.isFinite(Number(scene.voiceLeadSec)) ? Number(scene.voiceLeadSec) : 0.35
          const tailSec = Number.isFinite(Number(scene.tailSec)) ? Number(scene.tailSec) : 0.65
          const sceneDurationSec = Number((leadSec + probe.durationSec + tailSec).toFixed(4))
          const cleanNarration = displayNarration
          // Chunks cut from an older narration (the user edited the text since the last dub) are stale: re-derive the
          // subtitle lines from the narration being dubbed, so the new words — not the old ones — reach the screen
          const subs = await alignSubtitlesToSpeechAudio({
            audioPath: absOutputPath,
            narration: cleanNarration,
            subtitleText: scene.subtitleText,
            subChunks: subChunksMatchNarration(scene.subChunks, cleanNarration) ? scene.subChunks : null,
            leadSec,
            durationSec: probe.durationSec,
            fps: safeFps,
            maxLineWidth: subtitleMaxW,
          })
          const finalSubs =
            subs.length > 0
              ? subs
              : buildSentenceSubtitles(cleanNarration, probe.durationSec, safeFps, {
                  maxLineWidth: subtitleMaxW,
                }).map((s) => ({
                  ...s,
                  startSec: Number((s.startSec + leadSec).toFixed(3)),
                  endSec: Number((s.endSec + leadSec).toFixed(3)),
                  startFrame: Math.floor((s.startSec + leadSec) * safeFps),
                  endFrame: Math.ceil((s.endSec + leadSec) * safeFps),
                }))
          return {
            ...scene,
            narration: cleanNarration,
            ttsText: spokenText,
            ttsNarrationRef: cleanNarration,
            subtitleText: finalSubs.map((s) => s.text).join(' '),
            subChunks: finalSubs.map((s) => s.text),
            emotion,
            speechRate: Number(effectiveSpeed.toFixed(2)),
            voiceId: effectiveVoice.id,
            voiceName: effectiveVoice.name,
            voiceRefAudio: refAudio,
            voiceMatchReason:
              effectiveVoice.id !== selectedVoice.id
                ? `${matched.reason} -> 实际合成音色: [${effectiveVoice.category}] ${effectiveVoice.name}`
                : matched.reason,
            audioFile: relAudio,
            voiceLeadSec: leadSec,
            tailSec,
            voiceDurationSec: probe.durationSec,
            voiceProvider: providerInfo.provider || engine,
            voicePlaceholder: Boolean(providerInfo.placeholder),
            durationSec: sceneDurationSec,
            durationInFrames: Math.max(1, Math.ceil(sceneDurationSec * safeFps)),
            subtitles: finalSubs,
          }
        }),
      )
      if (updatedAny) {
        writeScriptJson(resolvedScriptPath, data)
        scriptUpdated = true
      }
    }
  }

  return {
    ok: true,
    engine,
    provider: providerInfo.provider || engine,
    placeholder: Boolean(providerInfo.placeholder),
    outputPath: absOutputPath,
    audioPath: absOutputPath,
    durationSec: probe.durationSec,
    durationInFrames: probe.durationInFrames,
    fps: safeFps,
    voiceId: effectiveVoice.id,
    voiceName: effectiveVoice.name,
    voiceUsed: effectiveVoice.name,
    voiceRefAudio: refAudio,
    speakerAssetRef: speakerAssetRef || '',
    emotion: emotionNorm.key,
    emotionZh: effectiveEmotionZh,
    emoAlpha: effectiveEmoAlpha,
    useEmotionRefAudio: Boolean(useEmotionRefAudio === true && resolvedEmoAudio),
    emoRefAudio: resolvedEmoAudio,
    ...(emoRefBlockedReason ? { emoRefBlockedReason } : {}),
    effectiveSpeed,
    effectiveDurationFactor,
    appliedAtempoRatio,
    speedGuardRange: SAFE_TTS_SPEED_RANGE,
    targetDurationSec: Number.isFinite(wantedTargetSec) && wantedTargetSec > 0 ? wantedTargetSec : null,
    durationFitted,
    durationFitClamped,
    downgradePrevented: Boolean(engineSpec.downgradePrevented),
    voiceMatchMode: explicitLockedRef ? 'locked-ref' : matched.mode,
    voiceMatchReason:
      effectiveVoice.id !== selectedVoice.id
        ? `${matched.reason} -> 实际合成音色: [${effectiveVoice.category}] ${effectiveVoice.name}`
        : matched.reason,
    scriptUpdated,
    scriptPath: resolvedScriptPath || null,
  }
}

export const name = 'dsh-tool-local-tts'
export const inject = ['tools']

export function apply(ctx) {
  // Tool 1: list_voices
  registerTool(ctx, {
    name: 'list_voices',
    description:
      'List all available TTS voices and imported voice packs (IndexTTS-2.5 & GPTvoice-tts), including gender, style tags, supported emotions, and availability.',
    parameters: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Optional filter by category folder (e.g. 热门音色, 中年-男声, 孩童, 老年, IndexTTS-2.5 内置)',
        },
        ageGroup: {
          type: 'string',
          description: 'Optional filter by age group: child | youth | adult | middle-aged | elderly',
        },
        gender: {
          type: 'string',
          description: 'Optional filter by gender: male | female | neutral',
        },
        tag: {
          type: 'string',
          description: 'Optional filter by style tag or keyword (e.g. 纪录片, 短视频, 温柔, 沧桑, 女主播, 评书)',
        },
        limit: {
          type: 'number',
          description: 'Optional maximum number of voice items to return (defaults to 50).',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
    },
    timeoutMs: 30_000,
    isConcurrencySafe: () => true,
    async execute(args = {}) {
      const { voices, categories, emotionReferences, catalogPath } = getVoiceCatalog()
      let filtered = voices
      if (args.category) {
        const catKw = String(args.category).toLowerCase()
        filtered = filtered.filter((v) => String(v.category || '').toLowerCase().includes(catKw))
      }
      if (args.ageGroup) {
        filtered = filtered.filter((v) => v.ageGroup === args.ageGroup)
      }
      if (args.gender) {
        filtered = filtered.filter((v) => v.gender === args.gender)
      }
      if (args.tag) {
        const kw = String(args.tag).toLowerCase()
        filtered = filtered.filter(
          (v) =>
            v.name.toLowerCase().includes(kw) ||
            String(v.category || '').toLowerCase().includes(kw) ||
            (v.tags || []).some((t) => String(t).toLowerCase().includes(kw)),
        )
      }
      const maxItems = Number(args.limit) > 0 ? Number(args.limit) : 50
      return {
        totalCatalogVoices: voices.length,
        matchedCount: filtered.length,
        categories,
        voices: filtered.slice(0, maxItems),
        availableEmotions: Object.keys(emotionReferences),
        catalogPath,
      }
    },
  })

  // Tool 2: import_voice_pack
  registerTool(ctx, {
    name: 'import_voice_pack',
    description:
      'Import a custom voice pack (.wav, .mp3, .flac, .pt file, directory, or .zip archive with manifest.json/voices.json) into the local Voice Pack Catalog so AI can auto-match it or the user can select it.',
    parameters: {
      type: 'object',
      properties: {
        sourcePath: {
          type: 'string',
          description: 'Path to the .wav/.mp3/.pt audio file, voice pack directory, or .zip archive.',
        },
        id: {
          type: 'string',
          description: 'Optional unique voice ID (e.g. my-narrator-voice).',
        },
        name: {
          type: 'string',
          description: 'Display name of the voice or voice pack (e.g. 浑厚纪录片男声).',
        },
        gender: {
          type: 'string',
          enum: ['male', 'female', 'neutral'],
          description: 'Voice gender for AI role/character matching.',
        },
        engine: {
          type: 'string',
          description: 'Target TTS engine ID for this voice (e.g. indextts25, indextts2, gptvoice, or custom engine ID).',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Style & domain tags used by AI auto-matching (e.g. ["纪录片", "深沉", "历史"]).',
        },
        promptText: {
          type: 'string',
          description: 'Reference transcript corresponding to the reference audio clip.',
        },
      },
      required: ['sourcePath'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
    },
    timeoutMs: 60_000,
    isConcurrencySafe: () => false,
    async execute(args) {
      return await importVoicePack(args)
    },
  })

  // Tool 3: match_scene_voices
  registerTool(ctx, {
    name: 'match_scene_voices',
    description:
      'Automatically match suitable voices from the Voice Pack Catalog for all scenes in `script.json` based on scene emotion, role, narration, and audience/goal, or lock a user-specified voice ID.',
    parameters: {
      type: 'object',
      properties: {
        scriptPath: {
          type: 'string',
          description: 'Path to project directory or script.json.',
        },
        voiceId: {
          type: 'string',
          description: 'Pass "auto" for AI automatic voice matching, or a specific voiceId to lock that voice.',
        },
        forceAuto: {
          type: 'boolean',
          description: 'If true, re-run AI voice matching even on previously locked scenes.',
        },
      },
      required: ['scriptPath'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
    },
    timeoutMs: 30_000,
    isConcurrencySafe: () => false,
    async execute(args) {
      return matchAllScenesInScript(args.scriptPath, {
        voiceId: args.voiceId || 'auto',
        forceAuto: Boolean(args.forceAuto),
      })
    },
  })

  // Tool 4: generate_speech
  registerTool(ctx, {
    name: 'generate_speech',
    description:
      'Synthesize speech audio (WAV) using active or selected TTS engine (IndexTTS-2.5, IndexTTS-2, GPT-SoVITS/gptvoice, or custom imported OpenAI/HTTP/CLI TTS model), measure exact duration via `ffprobe`, compute `durationInFrames = Math.ceil(durationSec * fps)`, and write back to `script.json`.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Narration text to synthesize into speech.',
        },
        emotion: {
          type: 'string',
          description: 'Emotion label or description (e.g. 平静, 高兴, 伤心, 生气, 害怕, 激昂).',
        },
        lang: {
          type: 'string',
          description: 'Optional language code (zh, en, ja, es, ar; auto-detected when omitted).',
        },
        durationFactor: {
          type: 'number',
          description: 'Optional speech duration multiplier for IndexTTS-2.5 (safely clamped to 0.94~1.08 to protect vocal timbre).',
        },
        speed: {
          type: 'number',
          description: 'Optional speaking rate (safely clamped to 0.94~1.08, default 1.0) to avoid pitch/formant distortion.',
        },
        useEmotionRefAudio: {
          type: 'boolean',
          description: 'Opt-in only (default false). Keep false to prevent cross-speaker/foreign-language emoRefAudio contamination.',
        },
        emoRefAudio: {
          type: 'string',
          description: 'Optional same-speaker emotion reference WAV path (only used when both useEmotionRefAudio=true and confirmSameSpeakerEmoRef=true).',
        },
        confirmSameSpeakerEmoRef: {
          type: 'boolean',
          description: 'Explicit confirmation that emoRefAudio belongs to the exact same speaker as the primary reference voice (default false).',
        },
        outputPath: {
          type: 'string',
          description: 'Output WAV file path (e.g. ./audio/scene-01.wav).',
        },
        fps: {
          type: 'number',
          description: 'Video frame rate (e.g. 30 or 60) used to calculate durationInFrames.',
        },
        voiceId: {
          type: 'string',
          description: 'Voice ID from `list_voices`, or "auto" to let AI match the best voice for the scene.',
        },
        engine: {
          type: 'string',
          description: 'TTS engine ID (e.g. indextts25, indextts2, gptvoice, or custom engine ID; defaults to active engine config).',
        },
        scriptPath: {
          type: 'string',
          description: 'Optional path to `script.json` (or project root) to automatically backfill durationSec & durationInFrames.',
        },
        sceneId: {
          type: 'string',
          description: 'Optional scene ID in `script.json` (e.g. "scene-01") to backfill.',
        },
      },
      required: ['text', 'outputPath'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
    },
    timeoutMs: 180_000,
    isConcurrencySafe: () => false,
    async execute(args) {
      return await executeGenerateSpeech(args)
    },
  })

  // Tool 5: configure_tts_engine
  registerTool(ctx, {
    name: 'configure_tts_engine',
    description:
      'Inspect, switch, or add custom TTS engines (IndexTTS-2.5, IndexTTS-2, GPT-SoVITS/gptvoice, OpenAI /v1/audio/speech, custom HTTP JSON, or local CPU CLI such as edge-tts).',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'select', 'add', 'remove'],
          description: 'Operation to perform (defaults to get).',
        },
        activeEngineId: {
          type: 'string',
          description: 'Engine ID to activate when action is select.',
        },
        engineSpec: {
          type: 'object',
          description: 'Custom engine specification when action is add (id, name, kind, endpoint/command/argsTemplate/payloadTemplate).',
          additionalProperties: true,
        },
        removeId: {
          type: 'string',
          description: 'Custom engine ID to remove when action is remove.',
        },
      },
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
      },
    },
    timeoutMs: 15_000,
    isConcurrencySafe: () => false,
    async execute(args = {}) {
      const act = String(args.action || 'get').toLowerCase()
      if (act === 'select' && args.activeEngineId) {
        setActiveTtsEngine(args.activeEngineId)
      } else if (act === 'add' && args.engineSpec) {
        addOrUpdateCustomTtsEngine(args.engineSpec)
      } else if (act === 'remove' && args.removeId) {
        removeCustomTtsEngine(args.removeId)
      }
      return { ok: true, ttsConfig: getSafeTtsConfigSummary() }
    },
  })
}

export default { name, inject, apply }
