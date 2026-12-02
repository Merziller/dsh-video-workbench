/**
 * Wave S3 总装联调测试：验证 lib/index.js 真路由挂载（/api/opc/* + /api/video-workbench/project/preview/*）、
 * dsh-runner.mjs TCP 转发、qa-checker.js 接入 ADU-P1-03 时间线预检、visual-review.js 占位图硬阻断，
 * 以及 kit.js / kit.css / client.js / 三皮肤总装完整性。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

const scratchRoot = mkdtempSync(path.join(os.tmpdir(), 'dsh-w1b-s3-'))
const scratchWs = path.join(scratchRoot, 'ws')
const scratchHome = path.join(scratchRoot, 'home')
mkdirSync(scratchWs, { recursive: true })
mkdirSync(scratchHome, { recursive: true })
const emptyEnv = path.join(scratchRoot, 'empty.env')
writeFileSync(emptyEnv, '# s3 integration test\n', 'utf8')

process.env.DSH_VIDEO_ENV_PATH = emptyEnv
process.env.DSH_VIDEO_WORKSPACE = scratchWs
process.env.DSH_VIDEO_HOME = scratchHome
process.env.DSH_VIDEO_SKIP_PROFILE_MOUNT = '1'
process.env.DSH_ASR_AUTO_INSTALL = '0'

const { handleWorkbenchApiRequest } = await import('../packages/dsh-web-video-workbench/lib/index.js')
const {
  apiRequestRejection,
  forwardApiRequest,
  sendJson,
  verifyCordisPluginMounting,
} = await import('./dsh-runner.mjs')
const { buildTimelinePreflightQaCheck, QA_STATUS, summarizeQaChecks } = await import(
  '../packages/dsh-tool-video-suite/qa-checker.js'
)
const {
  assertVisualReviewFramesUsable,
  buildVisualFixRequest,
  buildVisualReviewRequest,
} = await import('../packages/dsh-tool-media/visual-review.js')

test.after(() => {
  try {
    rmSync(scratchRoot, { recursive: true, force: true })
  } catch {}
})

test('S3-1: Cordis 插件挂载清单包含全部 OPC_ROUTES (4) 与 PREVIEW_ROUTES (5)', () => {
  const mounted = verifyCordisPluginMounting()
  const paths = new Set(mounted.routes.map((r) => r.path))
  for (const p of [
    '/api/opc/quick-cover',
    '/api/opc/quick-video',
    '/api/opc/story-pipeline',
    '/api/opc/order-cost',
    '/api/video-workbench/project/preview/session',
    '/api/video-workbench/project/preview/revoke',
    '/api/video-workbench/project/preview/html',
    '/api/video-workbench/project/preview/asset',
    '/api/video-workbench/project/preview/timeline',
  ]) {
    assert.ok(paths.has(p), `Cordis 注册路由缺少: ${p}`)
  }
})

test('S3-2: 经由 lib/index.js (handleWorkbenchApiRequest) 真路由响应 /api/opc/* 与 /api/video-workbench/project/preview/*', async () => {
  // 2a. GET /api/opc/order-cost (T37 估算模式)
  const estRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/order-cost?duration_sec=60&shot_count=12'),
  )
  assert.equal(estRes.status, 200)
  const estJson = await estRes.json()
  assert.equal(estJson.ok, true)
  assert.equal(estJson.code, 'OK')
  assert.equal(estJson.data.estimated, true)
  assert.ok(estJson.data.totalCostCny > 0)

  // 2b. POST /api/opc/story-pipeline (Step 0 init_lock)
  const projDir = path.join(scratchWs, 's3-story-demo')
  mkdirSync(projDir, { recursive: true })
  const pipeRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/story-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'init_lock',
        projectId: 's3-story-demo',
        projectDir: projDir,
        preset: 'wedding_film',
        payload: { title: 'S3 联调测试' },
      }),
    }),
  )
  assert.equal(pipeRes.status, 200)
  const pipeJson = await pipeRes.json()
  assert.equal(pipeJson.ok, true)
  assert.equal(pipeJson.data.projectId, 's3-story-demo')
  assert.equal(pipeJson.data.stage, 'init_lock')

  // 2c. 非本机 remoteAddress 调用 /api/opc/* 必须返回 403 FORBIDDEN
  const remoteDeny = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/order-cost?duration_sec=30'),
    { remoteAddress: '203.0.113.9' },
  )
  assert.equal(remoteDeny.status, 403)
  const denyJson = await remoteDeny.json()
  assert.equal(denyJson.ok, false)
  assert.equal(denyJson.code, 'FORBIDDEN')

  // 2d. /api/video-workbench/project/preview/* 会话签发 → HTML 预览 → 撤销 → 401
  const previewProj = path.join(scratchWs, 's3-preview-demo')
  mkdirSync(previewProj, { recursive: true })
  writeFileSync(
    path.join(previewProj, 'script.json'),
    JSON.stringify({
      title: 'S3 Preview Demo',
      engine: 'html',
      fps: 30,
      width: 1280,
      height: 720,
      totalDurationSec: 3,
      totalDurationInFrames: 90,
      scenes: [{ id: 'scene-01', startFrame: 0, durationInFrames: 90, durationSec: 3 }],
    }),
    'utf8',
  )
  writeFileSync(path.join(previewProj, 'index.html'), '<!doctype html><html><body>preview ok</body></html>', 'utf8')

  const sessRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: previewProj }),
    }),
  )
  assert.equal(sessRes.status, 200)
  const sessJson = await sessRes.json()
  assert.equal(sessJson.ok, true)
  assert.ok(sessJson.previewTicket)
  assert.equal(sessJson.protocolVersion, 2)

  const htmlRes = await handleWorkbenchApiRequest(
    new Request(`http://127.0.0.1:4399${sessJson.urls.html}`),
  )
  assert.equal(htmlRes.status, 200)
  assert.equal(htmlRes.headers.get('cache-control'), 'no-store')
  assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff')
  const htmlBody = await htmlRes.text()
  assert.ok(htmlBody.includes('data-dsh-preview-bridge="v2"'))

  const revokeRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir: previewProj,
        previewSessionId: sessJson.previewSessionId,
        previewTicket: sessJson.previewTicket,
      }),
    }),
  )
  assert.equal(revokeRes.status, 200)

  const afterRevoke = await handleWorkbenchApiRequest(
    new Request(`http://127.0.0.1:4399${sessJson.urls.html}`),
  )
  assert.equal(afterRevoke.status, 401)
})

test('S3-3: 经由 dsh-runner.mjs 真实 TCP HTTP 转发直通 /api/opc/* 且默认双键防静默扣费', async () => {
  let port = 0
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`)
    if (url.pathname.startsWith('/api/')) {
      const why = apiRequestRejection(req, port)
      if (why) {
        sendJson(res, 403, { ok: false, error: 'forbidden', reason: why })
        return
      }
    }
    if (url.pathname.startsWith('/api/video-workbench/') || url.pathname.startsWith('/api/opc/')) {
      // 通过 opts 注入确定性离线 Magpie 探针地址，隔离宿主机是否启动 :3425 的环境耦合
      await forwardApiRequest(req, res, url, (webReq, fwdOpts) =>
        handleWorkbenchApiRequest(webReq, { ...fwdOpts, magpieBaseUrl: 'http://127.0.0.1:1/v1' }),
      )
      return
    }
    res.statusCode = 404
    res.end('not found')
  })
  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  port = server.address().port
  try {
    const costResp = await fetch(`http://127.0.0.1:${port}/api/opc/order-cost?duration_sec=45&shot_count=9`)
    assert.equal(costResp.status, 200)
    const costJson = await costResp.json()
    assert.equal(costJson.ok, true)
    assert.equal(costJson.code, 'OK')

    // 真实走 TCP 调 quick-cover（由 opts.magpieBaseUrl 保证确定性离线且 allowPaidFallback 未开）
    const covResp = await fetch(`http://127.0.0.1:${port}/api/opc/quick-cover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'S3 防烧钱测试',
        ratio: '3:4',
        useCloud: true,
      }),
    })
    assert.equal(covResp.status, 403)
    const covJson = await covResp.json()
    assert.equal(covJson.ok, false)
    assert.equal(covJson.code, 'PAID_FALLBACK_BLOCKED')
  } finally {
    await new Promise((r) => server.close(r))
  }
})

test('S3-7: 66-story-studio 展开 payload 联调（kling + 9:16 不丢字段、未解锁①透传 blocked:true、confirm_lock 真实解锁）', async () => {
  const projDir = path.join(scratchWs, 's3-ui-contract-demo')
  mkdirSync(projDir, { recursive: true })
  const uiExpandedPayload = {
    preset: 'wedding_film',
    storySource: 'couple_questionnaire',
    targetVideoEngine: 'kling',
    aspectRatio: '9:16',
    styleAnchorId: 'xianxia_cinema',
    approvalMode: 'three_stage_customer_lock',
    singleShotMaxSec: 10,
    coupleInfo: { groomName: '林川', brideName: '苏晚', landmark: '西湖断桥' },
  }

  // 1. Step 0 init_lock：验证 kling + 9:16 + xianxia_cinema 完整落盘不丢字段
  const initRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/story-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'init_lock',
        projectId: 's3-ui-contract-demo',
        projectDir: projDir,
        preset: 'wedding_film',
        allowPaidFallback: false,
        allow_paid_fallback: false,
        payload: uiExpandedPayload,
      }),
    }),
  )
  assert.equal(initRes.status, 200)
  const initJson = await initRes.json()
  assert.equal(initJson.ok, true)
  assert.equal(initJson.data.projectLock.targetVideoEngine, 'kling')
  assert.equal(initJson.data.projectLock.aspectRatio, '9:16')
  assert.equal(initJson.data.projectLock.styleAnchor.id, 'xianxia_cinema')
  assert.equal(initJson.data.blocked, false)

  // 2. 跳过资产锁 ① 直接调 gen_keyframes：后端必须透传 blocked:true，前端据此报 warn 而非成功
  const blockedRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/story-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'gen_keyframes',
        projectId: 's3-ui-contract-demo',
        projectDir: projDir,
        preset: 'wedding_film',
        payload: uiExpandedPayload,
      }),
    }),
  )
  assert.equal(blockedRes.status, 200)
  const blockedJson = await blockedRes.json()
  assert.equal(blockedJson.data.blocked, true, '未确认资产锁①时 routes-opc 必须透传 blocked:true')
  assert.equal(blockedJson.data.lockStage, 'asset_look_lock')
  assert.match(blockedJson.message, /asset_look_lock|客户确认锁/)

  // 3. 发送 confirm_lock 解锁资产锁 ① 后再次检查 locks 状态
  const lockRes = await handleWorkbenchApiRequest(
    new Request('http://127.0.0.1:4399/api/opc/story-pipeline', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'confirm_lock',
        projectId: 's3-ui-contract-demo',
        projectDir: projDir,
        preset: 'wedding_film',
        lockStage: 'asset_look_lock',
        approvedBy: 'studio_operator',
        payload: { ...uiExpandedPayload, lockStage: 'asset_look_lock', approvedBy: 'studio_operator' },
      }),
    }),
  )
  assert.equal(lockRes.status, 200)
  const lockJson = await lockRes.json()
  assert.equal(lockJson.ok, true)
  assert.equal(lockJson.data.blocked, false)
  assert.equal(lockJson.data.locks.assetLookLocked, true)
})

test('S3-4: qa-checker.js 接入 ADU-P1-03 时间线预检且保持四态语义', () => {
  // 24fps 连续首尾相接（0..72, 72..144）零误报
  const okRes = buildTimelinePreflightQaCheck({
    script: {
      fps: 24,
      totalDurationInFrames: 144,
      scenes: [
        { id: 's1', startFrame: 0, durationInFrames: 72 },
        { id: 's2', startFrame: 72, durationInFrames: 72 },
      ],
    },
  })
  assert.ok(okRes && okRes.check.passed === true && okRes.check.status === 'pass')
  assert.equal(okRes.preflight.fps, 24)

  // 同轨真实重叠 → QA fail 且 renderSucceeded 与 qaPassed 严格解耦
  const overlapRes = buildTimelinePreflightQaCheck({
    script: {
      fps: 30,
      totalDurationInFrames: 120,
      scenes: [
        { id: 's1', startFrame: 0, durationInFrames: 70 },
        { id: 's2', startFrame: 50, durationInFrames: 70 },
      ],
    },
  })
  assert.equal(overlapRes.check.passed, false)
  assert.equal(overlapRes.check.severity, 'fail')
  const summary = summarizeQaChecks([{ name: '基础检查', passed: true, value: 'ok' }, overlapRes.check], {
    renderSucceeded: true,
  })
  assert.equal(summary.status, QA_STATUS.FAIL)
  assert.equal(summary.renderSucceeded, true)
  assert.equal(summary.qaPassed, false)
})

test('S3-5: visual-review.js 接入 assertSnapshotUsableForVisualReview 彻底阻断占位图', () => {
  const placeholderSnap = {
    ok: false,
    isPlaceholder: true,
    realCaptureOk: false,
    visualReviewEligible: false,
    captureMethod: 'placeholder',
    degradedReason: 'no browser',
  }
  assert.throws(
    () => assertVisualReviewFramesUsable([], placeholderSnap),
    (err) => err?.code === 'VISUAL_REVIEW_PLACEHOLDER_BLOCKED',
  )
  assert.throws(
    () =>
      buildVisualReviewRequest({
        batchScenes: [{ id: 'scene-01', title: 't' }],
        frames: [{ sceneId: 'scene-01', fraction: 0.35, base64: 'AAAA', isPlaceholder: true, realCaptureOk: false }],
      }),
    (err) => err?.code === 'VISUAL_REVIEW_PLACEHOLDER_BLOCKED',
  )
  assert.throws(
    () =>
      buildVisualFixRequest({
        filePath: 'src/scenes/Batch01.tsx',
        exportName: 'BATCH_01_SCENES',
        code: '',
        batchScenes: [{ id: 'scene-01' }],
        review: {},
        frames: [],
        snapshotResult: placeholderSnap,
      }),
    (err) => err?.code === 'VISUAL_REVIEW_PLACEHOLDER_BLOCKED',
  )
  // 真实帧正常放行
  const validReq = buildVisualReviewRequest({
    batchScenes: [{ id: 'scene-01', title: '开场' }],
    frames: [{ sceneId: 'scene-01', fraction: 0.35, base64: 'AAAA' }],
  })
  assert.ok(validReq.system && validReq.messages.length === 1)
})

test('S3-6: 前端总装产物（kit.js / kit.css / client.js / 三皮肤）与零硬编码色值门禁', () => {
  const kitJs = readFileSync(path.join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit.js'), 'utf8')
  const kitCss = readFileSync(path.join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit.css'), 'utf8')
  const storyCss = readFileSync(
    path.join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/kit/src/66-story-studio.css'),
    'utf8',
  )
  const clientJs = readFileSync(path.join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/client.js'), 'utf8')
  const prismHtml = readFileSync(
    path.join(REPO_ROOT, 'packages/dsh-web-video-workbench/lib/warroom/prism-lab.html'),
    'utf8',
  )

  assert.ok(kitJs.includes("registerPanel('storyStudio'"), 'kit.js 缺少 storyStudio 面板注册')
  assert.ok(kitJs.includes('styleAnchorId: L.lock.styleId') && kitJs.includes("confirm_lock") && kitJs.includes('env.data.blocked === true'), 'kit.js 缺少立项字段展开、confirm_lock 同步或 blocked 拦截判断')
  assert.ok(kitJs.includes('PK.register = PK.panel'), 'kit.js 缺少 PK.register 兼容别名')
  assert.ok(kitJs.includes('https://api.heyangai.com/v1'), 'kit.js 缺少禾杨算力置顶地址')
  assert.ok(kitJs.includes('闲鱼 24h 自动发码'), 'kit.js 缺少闲鱼 24h 自动发码提示')
  assert.ok(kitJs.includes('http://127.0.0.1:3425/v1'), 'kit.js 缺少本机 Magpie 地址')
  assert.ok(kitCss.includes('.pk-ss-stage-card') && kitCss.includes('.pk-dual-track-card'), 'kit.css 缺少总装样式')
  assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\s*\(/i.test(storyCss), false, '66-story-studio.css 不允许写死亮暗色值')
  assert.ok(clientJs.includes("'project/preview/session', 'project/preview/revoke'"), 'client.js 缺少预览白名单')
  assert.ok(prismHtml.includes("'storyStudio'"), 'prism-lab.html 缺少制片导演舱入口')
  assert.ok(existsSync(path.join(REPO_ROOT, '.claude-plugin/plugin.json')))
})
