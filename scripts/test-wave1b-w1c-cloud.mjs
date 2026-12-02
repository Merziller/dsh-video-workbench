/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 【Wave 1B · W1-C 专项自动化单测】
 * 全面覆盖：
 *   1. 双轨算力预置（禾杨算力 + 本机 Magpie 置顶 + 第三方 API Key/返佣槽 + 老配置向下兼容）
 *   2. 防静默扣费双键硬熔断（allow_paid_fallback / allowPaidFallback，Magpie 不可用时 PAID_FALLBACK_BLOCKED，零付费网络）
 *   3. 云端生图多参考图（refImagePaths[] + story-asset-bank 资产库，兼容即梦 Seedream / 可灵 / Flux Kontext / Custom HTTP）
 *   4. 云端生视频首帧/首尾帧/V2V 参考视频 + VIDEO_PROVIDER_CAPABILITIES 能力矩阵拦截（UNSUPPORTED_V2V_ENGINE 零扣费）
 *   5. 云端生音乐/配音参考音频（Audio-to-Audio）+ 真实内置 FFmpeg 抽轨（withWorkbenchTmpEnv 隔离零宿主污染）+ 婚礼定制歌词
 *   6. 单单成本核算 summarizeProjectCost(projectId)（多项目隔离、分品类聚合、免费/失败 0 计费、老账本兼容）
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  getWorkbenchTmpDir,
  resolveBinaries,
  runCommandRedirected,
  withWorkbenchTmpEnv,
} from '../packages/shared/index.js'
import {
  DUAL_TRACK_COMPUTE_PRESETS,
  HEYANG_COMPUTE_BASE_URL,
  HEYANG_PURCHASE_HINT,
  MAGPIE_LOCAL_BASE_URL,
  getCloudComputePresets,
  readCloudMediaConfigWithDualTrack,
  resolveAllowPaidFallback,
} from '../packages/dsh-tool-media/cloud-config-file.js'
import {
  LEDGER_STATUS,
  createLedgerJob,
  readCloudLedger,
  summarizeProjectCost,
} from '../packages/dsh-tool-media/cloud-ledger.js'
import {
  CLOUD_MEDIA_PRESETS,
  PaidFallbackBlockedError,
  UnsupportedV2vEngineError,
  VIDEO_PROVIDER_CAPABILITIES,
  buildWeddingCustomLyrics,
  extractReferenceAudioFromVideo,
  generateCloudMediaAsset,
  getCloudMediaConfigSummary,
  getVideoProviderCapability,
  guardPaidFallback,
  loadCloudMediaConfig,
  saveCloudMediaConfig,
} from '../packages/dsh-tool-media/cloud-media.js'
import { upsertStoryAsset } from '../packages/dsh-tool-media/story-asset-bank.js'

const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)
const FAKE_MP4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex')
const FAKE_MP3 = Buffer.from('49443303000000000000fffb90640000000000000000', 'hex')

const jsonResp = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const binResp = (buf, ct = 'image/png') =>
  new Response(buf, { status: 200, headers: { 'content-type': ct, 'content-length': String(buf.length) } })

function makeTempDir(prefix) {
  return mkdtempSync(path.join(os.tmpdir(), prefix))
}

function writeSampleImage(dir, name, extraByte = 0) {
  const p = path.join(dir, name)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, extraByte ? Buffer.concat([PNG_1PX, Buffer.from([extraByte])]) : PNG_1PX)
  return p
}

test('1. 双轨算力置顶预置（禾杨算力 + 本机 Magpie + 第三方返佣槽）与老配置向下兼容', () => {
  const dir = makeTempDir('dsh-w1c-cfg-')
  const origCfgEnv = process.env.DSH_VIDEO_CLOUD_MEDIA_CONFIG
  try {
    const cfgPath = path.join(dir, '.dsh-video-cloud-media.json')
    process.env.DSH_VIDEO_CLOUD_MEDIA_CONFIG = cfgPath

    // 1.1 置顶顺序校验：禾杨算力第 1、本机 Magpie 第 2、第三方 BYOK 槽第 3
    const computePresets = getCloudComputePresets()
    assert.equal(DUAL_TRACK_COMPUTE_PRESETS.length, 3)
    assert.equal(computePresets[0].id, 'heyang-compute')
    assert.equal(computePresets[0].pinned, true)
    assert.equal(computePresets[0].baseUrl, 'https://api.heyangai.com/v1')
    assert.equal(HEYANG_COMPUTE_BASE_URL, 'https://api.heyangai.com/v1')
    assert.match(computePresets[0].purchaseHint, /闲鱼.*24h.*自动发码/)
    assert.match(HEYANG_PURCHASE_HINT, /闲鱼.*24h.*自动发码/)

    assert.equal(computePresets[1].id, 'local-magpie')
    assert.equal(computePresets[1].pinned, true)
    assert.equal(computePresets[1].baseUrl, 'http://127.0.0.1:3425/v1')
    assert.equal(MAGPIE_LOCAL_BASE_URL, 'http://127.0.0.1:3425/v1')
    assert.equal(computePresets[1].paid, false)

    assert.equal(computePresets[2].id, 'third-party-byok')
    assert.equal(computePresets[2].affiliateSlot, true)

    // 三类媒体预设均置顶禾杨算力 & 本机 Magpie，并保留原有第三方厂商
    for (const cat of ['image', 'video', 'audio']) {
      assert.equal(CLOUD_MEDIA_PRESETS[cat][0].id, `heyang-compute-${cat}`)
      assert.equal(CLOUD_MEDIA_PRESETS[cat][0].baseUrl, HEYANG_COMPUTE_BASE_URL)
      assert.equal(CLOUD_MEDIA_PRESETS[cat][1].id, `local-magpie-${cat}`)
      assert.equal(CLOUD_MEDIA_PRESETS[cat][1].baseUrl, MAGPIE_LOCAL_BASE_URL)
    }
    assert.ok(CLOUD_MEDIA_PRESETS.image.some((p) => p.id === 'volcengine-seedream'))
    assert.ok(CLOUD_MEDIA_PRESETS.video.some((p) => p.id === 'volcengine-seedance'))
    assert.ok(CLOUD_MEDIA_PRESETS.audio.some((p) => p.id === 'minimax-music'))

    // 1.2 模拟老版本配置文件（无 compute 字段）：加载后无损保留老字段并补全双轨预置
    const legacyConfig = {
      image: {
        enabled: true,
        providerId: 'volcengine-seedream',
        protocol: 'openai-image',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        endpoint: '/images/generations',
        model: 'doubao-seedream-4-0-250828',
        apiKey: 'ark-legacy-secret-99887766',
      },
      autoUseCloudBroll: true,
      stock: { pexelsApiKey: 'pexels-legacy-key-123456' },
      updatedAt: '2026-01-01T00:00:00.000Z',
    }
    writeFileSync(cfgPath, JSON.stringify(legacyConfig, null, 2), 'utf8')

    const withDual = readCloudMediaConfigWithDualTrack()
    assert.equal(withDual.image.apiKey, 'ark-legacy-secret-99887766')
    assert.equal(withDual.compute.allowPaidFallback, false)
    assert.equal(withDual.compute.tracks.heyang.baseUrl, 'https://api.heyangai.com/v1')
    assert.equal(withDual.compute.tracks.magpie.baseUrl, 'http://127.0.0.1:3425/v1')

    const loaded = loadCloudMediaConfig()
    assert.equal(loaded.image.providerId, 'volcengine-seedream')
    assert.equal(loaded.image.apiKey, 'ark-legacy-secret-99887766')
    assert.equal(loaded.autoUseCloudBroll, true)
    assert.equal(loaded.compute.allowPaidFallback, false)

    // 1.3 保存双轨 key 与第三方返佣配置槽，校验脱敏输出绝不泄漏明文 key
    const savedSummary = saveCloudMediaConfig({
      compute: {
        activeTrack: 'local-magpie',
        tracks: {
          heyang: { apiKey: 'hy-live-key-abcdef123456', affiliateCode: 'HEYANG-VIP' },
          thirdParty: {
            baseUrl: 'https://relay.example.com/v1',
            apiKey: 'tp-byok-key-9876543210',
            upstreamProvider: 'newapi-rebate',
            affiliateCode: 'INVITE-2026',
            rebateUrl: 'https://relay.example.com/aff/heyang',
          },
        },
      },
    })
    assert.equal(savedSummary.compute.tracks.heyang.hasApiKey, true)
    assert.equal(savedSummary.compute.tracks.heyang.apiKey, '')
    assert.ok(savedSummary.compute.tracks.heyang.apiKeyMasked.includes('***'))
    assert.equal(savedSummary.compute.tracks.thirdParty.affiliateCode, 'INVITE-2026')
    assert.equal(savedSummary.compute.tracks.thirdParty.rebateUrl, 'https://relay.example.com/aff/heyang')
    assert.ok(!JSON.stringify(savedSummary).includes('hy-live-key-abcdef123456'))
    assert.ok(!JSON.stringify(savedSummary).includes('tp-byok-key-9876543210'))
    assert.equal(savedSummary.image.providerId, 'volcengine-seedream', '保存 compute 不得破坏既有老配置')

    // 传入打码 key 更新其他字段时，原 key 必须保留不丢失
    saveCloudMediaConfig({
      compute: {
        tracks: {
          heyang: { apiKey: savedSummary.compute.tracks.heyang.apiKeyMasked, rebateChannel: 'xianyu' },
        },
      },
    })
    const reloaded = loadCloudMediaConfig()
    assert.equal(reloaded.compute.tracks.heyang.apiKey, 'hy-live-key-abcdef123456')
    assert.equal(reloaded.compute.tracks.heyang.rebateChannel, 'xianyu')
  } finally {
    if (origCfgEnv === undefined) delete process.env.DSH_VIDEO_CLOUD_MEDIA_CONFIG
    else process.env.DSH_VIDEO_CLOUD_MEDIA_CONFIG = origCfgEnv
    rmSync(dir, { recursive: true, force: true })
  }
})

test('2. 防静默扣费双键硬熔断（allow_paid_fallback / allowPaidFallback，Magpie 不可用时 PAID_FALLBACK_BLOCKED）', async () => {
  // 2.1 双键严格 === true 解析边界
  assert.equal(resolveAllowPaidFallback(), false)
  assert.equal(resolveAllowPaidFallback({}), false)
  assert.equal(resolveAllowPaidFallback({ allowPaidFallback: false }), false)
  assert.equal(resolveAllowPaidFallback({ allow_paid_fallback: false }), false)
  assert.equal(resolveAllowPaidFallback({ allowPaidFallback: 'true' }), false, '字符串 true 严禁放行')
  assert.equal(resolveAllowPaidFallback({ allow_paid_fallback: 1 }), false, '数字 1 严禁放行')
  assert.equal(resolveAllowPaidFallback({ allowPaidFallback: true }), true)
  assert.equal(resolveAllowPaidFallback({ allow_paid_fallback: true }), true)
  assert.equal(resolveAllowPaidFallback({ allowPaidFallback: false, allow_paid_fallback: true }), true)

  const dir = makeTempDir('dsh-w1c-guard-')
  try {
    const paidCalls = []
    const magpieProbeCalls = []
    const makeFetch = ({ magpieUp = false } = {}) => async (url, init = {}) => {
      if (String(url).startsWith('http://127.0.0.1:3425/v1/models')) {
        magpieProbeCalls.push(url)
        if (!magpieUp) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
        return jsonResp({ object: 'list', data: [{ id: 'magpie-image' }] })
      }
      if (String(url).startsWith('http://127.0.0.1:3425/v1/images/generations')) {
        return jsonResp({ data: [{ b64_json: PNG_1PX.toString('base64') }] })
      }
      if (String(url).startsWith('https://api.heyangai.com/v1/images/generations')) {
        paidCalls.push({ url, body: JSON.parse(init.body || '{}') })
        return jsonResp({ data: [{ b64_json: PNG_1PX.toString('base64') }] })
      }
      throw new Error(`unexpected url: ${url}`)
    }

    const heyangProvider = {
      providerId: 'heyang-compute-image',
      protocol: 'openai-image',
      baseUrl: HEYANG_COMPUTE_BASE_URL,
      endpoint: '/images/generations',
      model: 'doubao-seedream-4-0-250828',
      apiKey: 'hy-test-key-0001',
    }

    // 2.2 Magpie 探测不可用 + 未显式允许（默认 / false / 字符串 'true'）→ 必须硬熔断 PAID_FALLBACK_BLOCKED，0 付费请求、0 账本
    for (const flags of [
      { preferMagpie: true },
      { allowPaidFallback: false },
      { allow_paid_fallback: false },
      { allowPaidFallback: 'true', allow_paid_fallback: 'true' },
    ]) {
      await assert.rejects(
        () =>
          generateCloudMediaAsset({
            projectDir: dir,
            category: 'image',
            prompt: '法式庄园婚礼海报',
            providerOverride: heyangProvider,
            fetchImpl: makeFetch({ magpieUp: false }),
            ...flags,
          }),
        (err) => err instanceof PaidFallbackBlockedError && err.code === 'PAID_FALLBACK_BLOCKED',
      )
    }
    assert.equal(paidCalls.length, 0, '硬熔断后绝不能向付费渠道发出任何网络请求')
    assert.ok(magpieProbeCalls.length >= 4, '每次都实际探测了本机 Magpie')
    assert.equal(readCloudLedger(dir).jobs.length, 0, '被硬熔断的请求不得写入付费账本')

    // 2.3 guardPaidFallback 独立调用校验
    await assert.rejects(
      () => guardPaidFallback({ magpieAvailable: false }),
      (err) => err.code === 'PAID_FALLBACK_BLOCKED',
    )
    const allowedGuard = await guardPaidFallback({ magpieAvailable: false, allow_paid_fallback: true })
    assert.equal(allowedGuard.ok, true)
    assert.equal(allowedGuard.usedPaidFallback, true)

    // 2.4 本机 Magpie 可用 + allowPaidFallback=false → 自动路由到本机免费 Magpie，免付费、账本标记 paid: false
    const freeRes = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'order-free-01',
      category: 'image',
      prompt: '走本机免费号池生图',
      allowPaidFallback: false,
      providerOverride: heyangProvider,
      fetchImpl: makeFetch({ magpieUp: true }),
    })
    assert.equal(freeRes.ok, true)
    assert.equal(freeRes.computeTrack, 'local-magpie')
    assert.equal(freeRes.paidFallbackUsed, false)
    assert.equal(freeRes.ledger.paidSubmission, false)
    assert.equal(paidCalls.length, 0)

    // 2.5 Magpie 不可用 + 显式 allow_paid_fallback: true → 允许切付费
    const paidRes1 = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'order-paid-01',
      category: 'image',
      prompt: '显式 snake_case 放行切付费',
      allow_paid_fallback: true,
      providerOverride: heyangProvider,
      fetchImpl: makeFetch({ magpieUp: false }),
    })
    assert.equal(paidRes1.ok, true)
    assert.equal(paidRes1.paidFallbackUsed, true)
    assert.equal(paidRes1.computeTrack, 'paid-fallback')
    assert.equal(paidCalls.length, 1)

    // 2.6 Magpie 不可用 + 显式 allowPaidFallback: true → 允许切付费
    const paidRes2 = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'order-paid-01',
      category: 'image',
      prompt: '显式 camelCase 放行切付费',
      allowPaidFallback: true,
      providerOverride: heyangProvider,
      fetchImpl: makeFetch({ magpieUp: false }),
    })
    assert.equal(paidRes2.ok, true)
    assert.equal(paidRes2.paidFallbackUsed, true)
    assert.equal(paidCalls.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('3. 云端生图多参考图（refImagePaths[] + 资产库三世变体参考）兼容 Seedream / 可灵 / Flux Kontext / Custom HTTP', async () => {
  const dir = makeTempDir('dsh-w1c-img-')
  try {
    const ref1 = writeSampleImage(dir, 'refs/groom_front.png', 1)
    const ref2 = writeSampleImage(dir, 'refs/bride_front.png', 2)
    const portraitRel = 'private-portraits/groom_id.png'
    const lockedRel = 'assets/groom_v3.png'
    writeSampleImage(dir, portraitRel, 3)
    writeSampleImage(dir, lockedRel, 4)

    // 在项目故事资产库写入同一新郎的两世变体（共享 identityGroupId）
    upsertStoryAsset(dir, {
      kind: 'CHR',
      code: 'GROOM_V1_ANCIENT',
      name: '新郎·第一世',
      identityGroupId: 'groom-face-01',
      refPhotos: [portraitRel],
    })
    upsertStoryAsset(dir, {
      kind: 'CHR',
      code: 'GROOM_V3_MODERN',
      name: '新郎·第三世',
      identityGroupId: 'groom-face-01',
      lockedPrimaryImage: lockedRel,
    })

    // 3.1 即梦 Seedream 4.0+ 多参考图 + 资产库 @CHR_GROOM_V3_MODERN 自动聚合
    let seedreamBody = null
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'image',
      prompt: '@CHR_GROOM_V3_MODERN 在法式玫瑰庄园微笑',
      refImagePaths: [ref1, ref2],
      providerOverride: {
        providerId: 'volcengine-seedream',
        protocol: 'openai-image',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        endpoint: '/images/generations',
        model: 'doubao-seedream-4-0-250828',
        apiKey: 'ark-key',
      },
      fetchImpl: async (url, init) => {
        if (String(url).includes('/images/generations')) {
          seedreamBody = JSON.parse(init.body)
          return jsonResp({ data: [{ b64_json: PNG_1PX.toString('base64') }] })
        }
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(Array.isArray(seedreamBody.image), 'Seedream 4.0+ 应下发 image 数组')
    assert.equal(seedreamBody.image.length, 4, '应合并 2 张显式参考图 + 锁定主图 + 同 identityGroupId 原脸照')
    assert.ok(seedreamBody.image.every((u) => u.startsWith('data:image/png;base64,')))

    // 3.2 可灵 Kling 生图多参考图（image + reference_images[]）
    let klingBody = null
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'image',
      prompt: '双人合照海报',
      refImagePaths: [ref1, ref2],
      pollIntervalMs: 1,
      providerOverride: {
        providerId: 'kling-image',
        protocol: 'kling-image',
        baseUrl: 'https://api.klingai.com',
        endpoint: '/v1/images/generations',
        model: 'kling-v2',
        apiKey: 'kling-bearer-key',
      },
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST' && String(url).endsWith('/v1/images/generations')) {
          klingBody = JSON.parse(init.body)
          return jsonResp({ data: { task_id: 'kimg-1' } })
        }
        if (String(url).endsWith('/v1/images/generations/kimg-1')) {
          return jsonResp({ data: { task_status: 'succeeded', task_result: { images: [{ url: 'https://cdn.kling.test/out.png' }] } } })
        }
        if (url === 'https://cdn.kling.test/out.png') return binResp(PNG_1PX)
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(klingBody.image, 'Kling 应携带主参考图 image')
    assert.equal(klingBody.reference_images?.length, 2, 'Kling 多图应携带 reference_images 数组')

    // 3.3 BFL Flux Kontext 多参考图（input_image + input_image_2 + input_image_3）
    const ref3 = writeSampleImage(dir, 'refs/scene_garden.png', 5)
    let kontextBody = null
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'image',
      prompt: 'Flux Kontext 多参考图合成',
      refImagePaths: [ref1, ref2, ref3],
      pollIntervalMs: 1,
      providerOverride: {
        providerId: 'bfl-flux',
        protocol: 'bfl-flux',
        baseUrl: 'https://api.bfl.ai',
        endpoint: '/v1/flux-kontext-pro',
        model: 'flux-kontext-pro',
        apiKey: 'bfl-key',
      },
      fetchImpl: async (url, init) => {
        if (String(url).includes('/v1/flux-kontext-pro')) {
          kontextBody = JSON.parse(init.body)
          return jsonResp({ id: 'ctx-1' })
        }
        if (String(url).includes('/v1/get_result')) {
          return jsonResp({ status: 'Ready', result: { sample: 'https://cdn.bfl.test/ctx.png' } })
        }
        if (url === 'https://cdn.bfl.test/ctx.png') return binResp(PNG_1PX)
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(kontextBody.input_image)
    assert.ok(kontextBody.input_image_2)
    assert.ok(kontextBody.input_image_3)

    // 3.4 Custom HTTP 多参考图模板 {{referenceImagesJson}}
    let customBody = null
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'image',
      prompt: 'Custom HTTP 多参考图',
      refImagePaths: [ref1, ref2],
      providerOverride: {
        providerId: 'custom-image',
        protocol: 'custom',
        model: 'my-model',
        custom: {
          submitUrl: 'https://custom.img.test/gen',
          method: 'POST',
          mode: 'sync',
          headersJson: '{"Content-Type":"application/json"}',
          bodyTemplateJson: '{"prompt":"{{prompt}}","refs":{{referenceImagesJson}}}',
          resultUrlPath: 'data.0.url',
          resultFormat: 'url',
        },
      },
      fetchImpl: async (url, init) => {
        if (url === 'https://custom.img.test/gen') {
          customBody = JSON.parse(init.body)
          return jsonResp({ data: [{ url: 'https://custom.img.test/out.png' }] })
        }
        if (url === 'https://custom.img.test/out.png') return binResp(PNG_1PX)
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.equal(customBody.refs.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('4. 云端生视频首尾帧 + 参考视频 V2V 与 VIDEO_PROVIDER_CAPABILITIES 不支持 V2V 发起前零扣费硬拦截', async () => {
  const dir = makeTempDir('dsh-w1c-vid-')
  try {
    const firstFrame = writeSampleImage(dir, 'frames/first.png', 11)
    const lastFrame = writeSampleImage(dir, 'frames/last.png', 12)
    const refVideo = path.join(dir, 'ref-camera.mp4')
    writeFileSync(refVideo, FAKE_MP4)

    // 4.1 能力矩阵校验
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['volcengine-seedance'].supportsReferenceVideo, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['volcengine-seedance'].supportsFirstLastFrame, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['kling-video'].supportsReferenceVideo, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['runway-video'].supportsReferenceVideo, true)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['minimax-hailuo'].supportsReferenceVideo, false)
    assert.equal(VIDEO_PROVIDER_CAPABILITIES['openai-video'].supportsReferenceVideo, false)
    assert.equal(getVideoProviderCapability('hailuo').supportsReferenceVideo, false)
    assert.equal(getVideoProviderCapability({ providerId: 'openai-video', protocol: 'openai-video', model: 'runway-gen4' }).supportsReferenceVideo, true)

    // 4.2 不支持 V2V 的厂商（MiniMax Hailuo & OpenAI Sora）发起前立即拦截 UNSUPPORTED_V2V_ENGINE，0 网络、0 账本
    let networkHits = 0
    const spyFetch = async () => {
      networkHits++
      throw new Error('must never touch network for unsupported V2V engine')
    }
    await assert.rejects(
      () =>
        generateCloudMediaAsset({
          projectDir: dir,
          category: 'video',
          prompt: '跟拍镜头',
          referenceVideoPath: refVideo,
          providerOverride: {
            providerId: 'minimax-hailuo',
            protocol: 'minimax-hailuo',
            baseUrl: 'https://api.minimaxi.com',
            endpoint: '/v1/video_generation',
            model: 'MiniMax-Hailuo-02',
            apiKey: 'mm-key',
          },
          fetchImpl: spyFetch,
        }),
      (err) => err instanceof UnsupportedV2vEngineError && err.code === 'UNSUPPORTED_V2V_ENGINE',
    )
    await assert.rejects(
      () =>
        generateCloudMediaAsset({
          projectDir: dir,
          category: 'video',
          prompt: 'Sora 尝试 V2V 应拦截',
          referenceVideoPath: refVideo,
          providerOverride: {
            providerId: 'openai-video',
            protocol: 'openai-video',
            baseUrl: 'https://api.openai.com/v1',
            endpoint: '/videos/generations',
            model: 'sora-2',
            apiKey: 'oa-key',
          },
          fetchImpl: spyFetch,
        }),
      (err) => err.code === 'UNSUPPORTED_V2V_ENGINE',
    )
    assert.equal(networkHits, 0, '不支持 V2V 时绝不可发出网络请求')
    assert.equal(readCloudLedger(dir).jobs.length, 0, '不支持 V2V 时绝不可写入付费账本')

    // 4.3 Seedance 首帧 + 尾帧 + 参考视频 V2V 完整下发
    let seedanceBody = null
    const sdRes = await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '镜头缓慢环绕推进，花瓣随风飘落',
      firstFramePath: firstFrame,
      lastFramePath: lastFrame,
      referenceVideoPath: refVideo,
      durationSec: 5,
      pollIntervalMs: 1,
      providerOverride: {
        providerId: 'volcengine-seedance',
        protocol: 'volcengine-seedance',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
        endpoint: '/contents/generations/tasks',
        model: 'doubao-seedance-2-5-260628',
        apiKey: 'ark-key',
      },
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST' && String(url).endsWith('/contents/generations/tasks')) {
          seedanceBody = JSON.parse(init.body)
          return jsonResp({ id: 'sd-task-1' })
        }
        if (String(url).endsWith('/contents/generations/tasks/sd-task-1')) {
          return jsonResp({ status: 'succeeded', content: { video_url: 'https://cdn.ark.test/out.mp4' } })
        }
        if (url === 'https://cdn.ark.test/out.mp4') return binResp(FAKE_MP4, 'video/mp4')
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.equal(sdRes.ok, true)
    assert.equal(sdRes.videoInputInfo.hasFirstFrame, true)
    assert.equal(sdRes.videoInputInfo.hasLastFrame, true)
    assert.equal(sdRes.videoInputInfo.hasReferenceVideo, true)
    assert.ok(seedanceBody.content.some((c) => c.role === 'first_frame' && c.image_url?.url?.startsWith('data:image/png;base64,')))
    assert.ok(seedanceBody.content.some((c) => c.role === 'last_frame' && c.image_url?.url?.startsWith('data:image/png;base64,')))
    assert.ok(seedanceBody.content.some((c) => c.role === 'reference_video' && c.video_url?.url?.startsWith('data:video/mp4;base64,')))

    // 4.4 可灵 Kling 首尾帧 (image + image_tail) 与 V2V (/v1/videos/video2video)
    const klingReqs = []
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '可灵首尾帧衔接',
      firstFramePath: firstFrame,
      lastFramePath: lastFrame,
      pollIntervalMs: 1,
      providerOverride: {
        providerId: 'kling-video',
        protocol: 'kling-video',
        baseUrl: 'https://api.klingai.com',
        endpoint: '/v1/videos/text2video',
        model: 'kling-v2-6',
        apiKey: 'kling-key',
      },
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST') {
          klingReqs.push({ url, body: JSON.parse(init.body) })
          return jsonResp({ data: { task_id: 'kv-1' } })
        }
        if (String(url).endsWith('/v1/videos/image2video/kv-1')) {
          return jsonResp({ data: { task_status: 'succeeded', task_result: { videos: [{ url: 'https://cdn.kling.test/v1.mp4' }] } } })
        }
        if (url === 'https://cdn.kling.test/v1.mp4') return binResp(FAKE_MP4, 'video/mp4')
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(klingReqs[0].url.endsWith('/v1/videos/image2video'))
    assert.ok(klingReqs[0].body.image)
    assert.ok(klingReqs[0].body.image_tail)

    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'video',
      prompt: '可灵参考视频运镜 V2V',
      referenceVideoPath: refVideo,
      pollIntervalMs: 1,
      providerOverride: {
        providerId: 'kling-video',
        protocol: 'kling-video',
        baseUrl: 'https://api.klingai.com',
        endpoint: '/v1/videos/text2video',
        model: 'kling-v2-6',
        apiKey: 'kling-key',
      },
      fetchImpl: async (url, init) => {
        if (init?.method === 'POST') {
          klingReqs.push({ url, body: JSON.parse(init.body) })
          return jsonResp({ data: { task_id: 'kv-2' } })
        }
        if (String(url).endsWith('/v1/videos/video2video/kv-2')) {
          return jsonResp({ data: { task_status: 'succeeded', task_result: { videos: [{ url: 'https://cdn.kling.test/v2.mp4' }] } } })
        }
        if (url === 'https://cdn.kling.test/v2.mp4') return binResp(FAKE_MP4, 'video/mp4')
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(klingReqs[1].url.endsWith('/v1/videos/video2video'))
    assert.ok(klingReqs[1].body.reference_video)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('5. 云端生音乐参考音频 + 真实内置 FFmpeg 抽轨（withWorkbenchTmpEnv 隔离零宿主污染）+ 专属婚礼定制歌词', async () => {
  const dir = makeTempDir('dsh-w1c-audio-')
  const origTmp = process.env.TMP
  const origTemp = process.env.TEMP
  const origTmpdir = process.env.TMPDIR
  const extractedToClean = []
  try {
    // 5.1 婚礼定制歌词生成与融合
    const autoWedding = buildWeddingCustomLyrics({
      coupleNames: '子墨 & 小霞',
      landmark: '柯桥古镇石桥',
    })
    assert.equal(autoWedding.applied, true)
    assert.match(autoWedding.lyrics, /\[Chorus\]/)
    assert.match(autoWedding.lyrics, /子墨 & 小霞/)
    assert.match(autoWedding.lyrics, /柯桥古镇石桥/)

    const enrichedCustom = buildWeddingCustomLyrics({
      customLyrics: '[Verse 1]\n月光洒在肩头\n[Chorus]\n此生共白首',
      coupleNames: ['陈默', '林晚'],
      landmark: '西湖断桥',
    })
    assert.equal(enrichedCustom.enriched, true)
    assert.match(enrichedCustom.lyrics, /陈默 & 林晚/)
    assert.match(enrichedCustom.lyrics, /西湖断桥/)

    // 5.2 用内置真实 FFmpeg 制作一段 1 秒带音频测试视频 & 一段 1 秒静音视频
    const { ffmpeg } = resolveBinaries()
    const videoWithAudio = path.join(dir, 'ref-with-audio.mp4')
    const silentVideo = path.join(dir, 'ref-silent.mp4')
    const gen1 = await runCommandRedirected(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=navy:s=160x120:r=24:d=1',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=1',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k', '-shortest',
      videoWithAudio,
    ])
    assert.equal(gen1.code, 0, `生成带音轨测试视频失败: ${gen1.stderr}`)

    const gen2 = await runCommandRedirected(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'color=c=darkred:s=160x120:r=24:d=1',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-an',
      silentVideo,
    ])
    assert.equal(gen2.code, 0, `生成静音测试视频失败: ${gen2.stderr}`)

    // 5.3 设置宿主哨兵 TMP，验证 FFmpeg 抽轨过程严格走 withWorkbenchTmpEnv 隔离、绝不污染宿主进程
    process.env.TMP = 'C:\\HostSentinelW1CTmp'
    process.env.TEMP = 'C:\\HostSentinelW1CTemp'
    process.env.TMPDIR = 'C:\\HostSentinelW1CTmpdir'

    const seenChildEnvs = []
    const wrappedRunCmd = async (bin, args, opts) => {
      seenChildEnvs.push({ bin, tmp: opts?.env?.TMP, temp: opts?.env?.TEMP, tmpdir: opts?.env?.TMPDIR })
      return runCommandRedirected(bin, args, opts)
    }

    const extracted = await extractReferenceAudioFromVideo(videoWithAudio, {
      runCommandFn: wrappedRunCmd,
    })
    assert.equal(extracted.ok, true)
    assert.equal(extracted.mode, 'audio-extracted')
    assert.equal(extracted.hasAudioTrack, true)
    assert.ok(existsSync(extracted.extractedAudioPath), '抽离出的参考音频文件必须真实落盘存在')
    assert.ok(statSync(extracted.extractedAudioPath).size > 100)
    extractedToClean.push(extracted.extractedAudioPath)

    // 断言所有派生 FFprobe/FFmpeg 子进程均使用 getWorkbenchTmpDir()，宿主环境变量纹丝不动！
    const wbTmp = getWorkbenchTmpDir()
    assert.ok(seenChildEnvs.length >= 2, '应依次调用 ffprobe 与 ffmpeg')
    for (const e of seenChildEnvs) {
      assert.equal(e.tmp, wbTmp, '子进程 TMP 必须严格隔离在 workbench .tmp')
      assert.equal(e.temp, wbTmp, '子进程 TEMP 必须严格隔离在 workbench .tmp')
      assert.equal(e.tmpdir, wbTmp, '子进程 TMPDIR 必须严格隔离在 workbench .tmp')
    }
    assert.equal(process.env.TMP, 'C:\\HostSentinelW1CTmp', '宿主 process.env.TMP 必须纹丝不动')
    assert.equal(process.env.TEMP, 'C:\\HostSentinelW1CTemp', '宿主 process.env.TEMP 必须纹丝不动')
    assert.equal(process.env.TMPDIR, 'C:\\HostSentinelW1CTmpdir', '宿主 process.env.TMPDIR 必须纹丝不动')
    assert.equal(withWorkbenchTmpEnv(process.env).TMP, wbTmp)

    // 5.4 generateCloudMediaAsset(category='audio') 传 referenceVideoPath + 婚礼定制歌词 → 自动抽轨并注入 Suno
    let sunoBody = null
    const sunoRes = await generateCloudMediaAsset({
      projectDir: dir,
      category: 'audio',
      prompt: '浪漫法式钢琴弦乐婚礼主题曲',
      referenceVideoPath: videoWithAudio,
      coupleNames: '子墨 & 小霞',
      landmark: '绍兴东湖',
      runCommandFn: wrappedRunCmd,
      providerOverride: {
        providerId: 'suno-music',
        protocol: 'suno-music',
        baseUrl: 'https://api.sunoapi.org',
        endpoint: '/suno/submit/music',
        model: 'chirp-v4-5',
        apiKey: 'suno-key',
      },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/suno/submit/music')) {
          sunoBody = JSON.parse(init.body)
          return jsonResp({ audio_url: 'https://cdn.suno.test/wedding.mp3' })
        }
        if (url === 'https://cdn.suno.test/wedding.mp3') return binResp(FAKE_MP3, 'audio/mpeg')
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.equal(sunoRes.ok, true)
    assert.equal(sunoRes.audioReferenceInfo.source, 'video-extracted')
    assert.equal(sunoRes.weddingLyricsInfo.applied, true)
    assert.ok(sunoBody.reference_audio?.startsWith('data:audio/'), 'Suno 应收到自动抽离的参考音频 dataURI')
    assert.equal(sunoBody.audio_mode, 'audio-to-audio')
    assert.match(sunoBody.prompt, /子墨 & 小霞/)
    assert.match(sunoBody.prompt, /绍兴东湖/)
    if (sunoRes.audioReferenceInfo.extractedAudioPath) extractedToClean.push(sunoRes.audioReferenceInfo.extractedAudioPath)

    // 5.5 静音参考视频 → 自动降级为提取曲风元数据（style-metadata-only），不崩溃
    let silentSunoBody = null
    const silentRes = await generateCloudMediaAsset({
      projectDir: dir,
      category: 'audio',
      prompt: '静音参考视频提取氛围配乐',
      referenceVideoPath: silentVideo,
      providerOverride: {
        providerId: 'suno-music',
        protocol: 'suno-music',
        baseUrl: 'https://api.sunoapi.org',
        endpoint: '/suno/submit/music',
        model: 'chirp-v4-5',
        apiKey: 'suno-key',
      },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/suno/submit/music')) {
          silentSunoBody = JSON.parse(init.body)
          return jsonResp({ audio_url: 'https://cdn.suno.test/silent.mp3' })
        }
        if (url === 'https://cdn.suno.test/silent.mp3') return binResp(FAKE_MP3, 'audio/mpeg')
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.equal(silentRes.audioReferenceInfo.source, 'video-style-meta')
    assert.ok(silentRes.audioReferenceInfo.styleMeta?.suggestedTags)
    assert.match(silentSunoBody.tags, /cinema|filmic|paced/i)

    // 5.6 直接上传参考音频（Audio-to-Audio）给 MiniMax Music 3.0 + 自定义婚礼歌词
    const directAudio = path.join(dir, 'demo-hum.mp3')
    writeFileSync(directAudio, FAKE_MP3)
    let mmBody = null
    await generateCloudMediaAsset({
      projectDir: dir,
      category: 'audio',
      prompt: '国风古琴流行婚礼曲',
      referenceAudioPath: directAudio,
      customLyrics: '[Verse 1]\n花开满院\n[Chorus]\n携手同行',
      coupleNames: '林枫 & 苏晴',
      landmark: '乌镇水乡',
      providerOverride: {
        providerId: 'minimax-music',
        protocol: 'minimax-music',
        baseUrl: 'https://api.minimaxi.com',
        endpoint: '/v1/music_generation',
        model: 'music-3.0',
        apiKey: 'mm-key',
      },
      fetchImpl: async (url, init) => {
        if (String(url).endsWith('/v1/music_generation')) {
          mmBody = JSON.parse(init.body)
          return jsonResp({ base_resp: { status_code: 0 }, data: { audio: FAKE_MP3.toString('hex') } })
        }
        throw new Error(`unexpected ${url}`)
      },
    })
    assert.ok(mmBody.reference_audio?.startsWith('data:audio/mpeg;base64,'))
    assert.match(mmBody.lyrics, /林枫 & 苏晴/)
    assert.match(mmBody.lyrics, /乌镇水乡/)
  } finally {
    if (origTmp === undefined) delete process.env.TMP
    else process.env.TMP = origTmp
    if (origTemp === undefined) delete process.env.TEMP
    else process.env.TEMP = origTemp
    if (origTmpdir === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = origTmpdir
    for (const f of extractedToClean) {
      try { rmSync(f, { force: true }) } catch {}
    }
    rmSync(dir, { recursive: true, force: true })
  }
})

test('6. 单单成本核算 summarizeProjectCost(projectId)：多项目隔离、分品类聚合、免费/失败0计费与老账本兼容', () => {
  const dir = makeTempDir('dsh-w1c-ledger-')
  const legacyDir = makeTempDir('dsh-w1c-legacy-')
  try {
    // 写入目标项目 order-wedding-001 的混合任务：生图(显式价) + 生视频(按时长估算) + 生音乐(估算) + 免费 Magpie + 未扣费失败
    createLedgerJob(dir, {
      projectId: 'order-wedding-001',
      paramsHash: 'h-img-1',
      provider: 'volcengine-seedream',
      category: 'image',
      kind: 'image',
      model: 'doubao-seedream-4-0-250828',
      status: LEDGER_STATUS.COMPLETED,
      costCny: 0.25,
    })
    createLedgerJob(dir, {
      projectId: 'order-wedding-001',
      paramsHash: 'h-vid-1',
      provider: 'volcengine-seedance',
      category: 'video',
      kind: 'video',
      model: 'doubao-seedance-2-5-260628',
      durationSec: 5,
      status: LEDGER_STATUS.COMPLETED,
      // 未填 costCny → 按 volcengine-seedance 0.30 CNY/s * 5s = 1.50 CNY 估算
    })
    createLedgerJob(dir, {
      projectId: 'order-wedding-001',
      paramsHash: 'h-aud-1',
      provider: 'suno-music',
      category: 'audio',
      kind: 'music',
      model: 'chirp-v4-5',
      status: LEDGER_STATUS.COMPLETED,
      // 未填 costCny → music 默认 0.50 CNY
    })
    createLedgerJob(dir, {
      projectId: 'order-wedding-001',
      paramsHash: 'h-free-1',
      provider: 'local-magpie-image',
      category: 'image',
      kind: 'image',
      track: 'local-magpie',
      paid: false,
      status: LEDGER_STATUS.COMPLETED,
    })
    createLedgerJob(dir, {
      projectId: 'order-wedding-001',
      paramsHash: 'h-fail-1',
      provider: 'kling-video',
      category: 'video',
      kind: 'video',
      durationSec: 5,
      status: LEDGER_STATUS.FAILED,
    })

    // 写入另一个项目的任务，确保按 projectId 严格隔离不串单！
    createLedgerJob(dir, {
      projectId: 'order-comic-002',
      paramsHash: 'h-other-1',
      provider: 'openai-video',
      category: 'video',
      kind: 'video',
      durationSec: 10,
      costCny: 9.99,
      status: LEDGER_STATUS.COMPLETED,
    })

    const summary = summarizeProjectCost('order-wedding-001', { projectDir: dir })
    assert.equal(summary.projectId, 'order-wedding-001')
    assert.equal(summary.imageCostCny, 0.25)
    assert.equal(summary.videoCostCny, 1.5)
    assert.equal(summary.audioCostCny, 0.5)
    assert.equal(summary.totalCostCny, 2.25)
    assert.equal(summary.jobCount, 5)
    assert.equal(summary.billedJobCount, 3)
    assert.equal(summary.breakdown.length, 5)
    assert.ok(summary.breakdown.every((b) => b.projectId === 'order-wedding-001'))

    const otherSummary = summarizeProjectCost('order-comic-002', { projectDir: dir })
    assert.equal(otherSummary.projectId, 'order-comic-002')
    assert.equal(otherSummary.videoCostCny, 9.99)
    assert.equal(otherSummary.totalCostCny, 9.99)
    assert.equal(otherSummary.jobCount, 1)

    // 老账本向下兼容：专属项目目录里没有 projectId 字段的旧任务也能正确汇总
    createLedgerJob(legacyDir, {
      paramsHash: 'h-legacy-img',
      provider: 'bfl-flux',
      category: 'image',
      kind: 'image',
      status: LEDGER_STATUS.COMPLETED,
    })
    const legacySummary = summarizeProjectCost(legacyDir)
    assert.equal(legacySummary.imageCostCny, 0.35)
    assert.equal(legacySummary.totalCostCny, 0.35)
    assert.equal(legacySummary.jobCount, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(legacyDir, { recursive: true, force: true })
  }
})

test('7. OpenAI/Grok /v1/videos 异步兼容（request_id + 相对路径 video.url + 同源 Bearer 下载 + 跨域零泄密 + resumeTaskId 续拉）', async () => {
  const dir = makeTempDir('dsh-w1c-videos-compat-')
  try {
    const calls = []
    let pollCount = 0
    const mockFetch = async (url, init = {}) => {
      const u = String(url)
      const method = String(init.method || 'GET').toUpperCase()
      const auth = init.headers?.Authorization || init.headers?.authorization || ''
      calls.push({ method, url: u, auth })

      if (method === 'POST' && u === 'https://gateway.example.test/v1/videos') {
        assert.equal(auth, 'Bearer test-media-key-001')
        return jsonResp({ request_id: 'req-grok-video-888', status: 'queued' })
      }
      if (method === 'GET' && u === 'https://gateway.example.test/v1/videos/req-grok-video-888') {
        assert.equal(auth, 'Bearer test-media-key-001')
        pollCount++
        if (pollCount === 1) return jsonResp({ status: 'processing', progress: 45 })
        return jsonResp({
          model: 'grok-imagine-video-1.5',
          status: 'done',
          progress: 100,
          video: { duration: 8, url: '/v1/videos/req-grok-video-888/content' },
        })
      }
      if (method === 'GET' && u === 'https://gateway.example.test/v1/videos/req-grok-video-888/content') {
        assert.equal(auth, 'Bearer test-media-key-001', '同源受保护 /content 下载必须附带 Bearer 鉴权头')
        return binResp(FAKE_MP4, 'video/mp4')
      }
      if (method === 'GET' && u === 'https://gateway.example.test/v1/videos/req-cross-origin-999') {
        return jsonResp({
          status: 'done',
          video: { url: 'https://cdn.other-domain.test/media/clip.mp4' },
        })
      }
      if (method === 'GET' && u === 'https://cdn.other-domain.test/media/clip.mp4') {
        assert.equal(auth, '', '跨域 CDN 下载严禁透传上游网关 API Key')
        return binResp(FAKE_MP4, 'video/mp4')
      }
      throw new Error(`unexpected fetch: ${method} ${u}`)
    }

    // 7.1 完整提交(request_id) -> 轮询(video.url 相对路径) -> 同源带鉴权下载落盘
    const res1 = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'videos-compat-01',
      category: 'video',
      prompt: 'bamboo pavilion sunrise petals',
      durationSec: 5,
      aspectRatio: '16:9',
      stageOnly: true,
      autoBindToScript: false,
      allowPaidFallback: true,
      magpieAvailable: false,
      pollIntervalMs: 10,
      maxPolls: 5,
      fetchImpl: mockFetch,
      providerOverride: {
        providerId: 'heyang-compute-video',
        protocol: 'openai-video',
        baseUrl: 'https://gateway.example.test/v1',
        endpoint: '/videos',
        model: 'grok-imagine-video-1.5',
        apiKey: 'test-media-key-001',
      },
    })
    const saved1 = res1.filePath || path.join(dir, res1.stagingItem.relPath)
    assert.equal(existsSync(saved1), true)
    assert.equal(pollCount, 2)
    assert.ok(calls.some((c) => c.method === 'POST' && c.url.endsWith('/v1/videos')))
    assert.ok(calls.some((c) => c.method === 'GET' && c.url.endsWith('/v1/videos/req-grok-video-888/content') && c.auth === 'Bearer test-media-key-001'))

    // 7.2 显式 resumeTaskId 复用既有任务（0 次 POST 提交）且跨域 CDN 下载不泄 Key
    const postCountBefore = calls.filter((c) => c.method === 'POST').length
    const res2 = await generateCloudMediaAsset({
      projectDir: dir,
      projectId: 'videos-compat-02',
      category: 'video',
      prompt: 'resume cross origin clip',
      durationSec: 5,
      aspectRatio: '16:9',
      stageOnly: true,
      autoBindToScript: false,
      allowPaidFallback: true,
      magpieAvailable: false,
      resumeTaskId: 'req-cross-origin-999',
      pollIntervalMs: 10,
      maxPolls: 5,
      fetchImpl: mockFetch,
      providerOverride: {
        providerId: 'heyang-compute-video',
        protocol: 'openai-video',
        baseUrl: 'https://gateway.example.test/v1',
        endpoint: '/videos',
        model: 'grok-imagine-video-1.5',
        apiKey: 'test-media-key-001',
      },
    })
    const saved2 = res2.filePath || path.join(dir, res2.stagingItem.relPath)
    assert.equal(existsSync(saved2), true)
    assert.equal(calls.filter((c) => c.method === 'POST').length, postCountBefore, 'resumeTaskId 绝不重复发起 POST 提交')
    assert.ok(calls.some((c) => c.url === 'https://cdn.other-domain.test/media/clip.mp4' && c.auth === ''))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
