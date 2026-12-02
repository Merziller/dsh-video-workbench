/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 * 【Wave 1B · W1-D 安全单测：ADU-P0-01 预览构建指纹与版本化 dsh-seek 回执 + ADU-P0-02 沙箱隔离与短期 previewTicket】
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

import {
  PREVIEW_ALLOWED_SCOPES,
  PREVIEW_PROTOCOL_VERSION,
  PREVIEW_SANDBOX_ATTR,
  PREVIEW_TICKET_SCHEMA,
  computeContentFingerprint,
  computeOutputFingerprint,
  computePreviewFingerprints,
  createPreviewCapabilityManager,
  redactPreviewTicket,
  sanitizePreviewLogMeta,
} from '../packages/dsh-web-video-workbench/lib/preview-capability.js'
import {
  PREVIEW_ROUTES,
  PROJECT_ROUTES,
  handlePreviewApiRequest,
  handleProjectApiRequest,
  isPreviewRoute,
  isProjectRoute,
} from '../packages/dsh-web-video-workbench/lib/routes-project.js'
import { handleWorkbenchApiRequest } from '../packages/dsh-web-video-workbench/lib/index.js'

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const SCENES_SRC_PATH = path.join(REPO_ROOT, 'packages', 'dsh-web-video-workbench', 'lib', 'warroom', 'kit', 'src', '61-studio-scenes.js')

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PzWvWQAAAABJRU5ErkJggg==',
  'base64',
)

function createMockProject(rootDir, { title = '测试工程', suffix = 'A', withSeekFn = true } = {}) {
  fs.mkdirSync(path.join(rootDir, 'assets', 'images'), { recursive: true })
  fs.mkdirSync(path.join(rootDir, 'output'), { recursive: true })
  fs.mkdirSync(path.join(rootDir, 'src'), { recursive: true })
  fs.mkdirSync(path.join(rootDir, 'history'), { recursive: true })

  fs.writeFileSync(path.join(rootDir, 'assets', 'images', 'cover.png'), TINY_PNG)
  fs.writeFileSync(path.join(rootDir, 'assets', 'manifest.json'), JSON.stringify({
    items: [{ id: 'a1', type: 'image', path: 'assets/images/cover.png' }],
  }, null, 2))
  fs.writeFileSync(path.join(rootDir, '.env'), 'SECRET_API_KEY=sk-top-secret-never-leak\n')
  fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'internal-secret' }))
  fs.writeFileSync(path.join(rootDir, 'src', 'secret.js'), 'export const SECRET = "do-not-read"')
  fs.writeFileSync(path.join(rootDir, 'history', 'v1.json'), '{"v":1}')

  const script = {
    title,
    engine: 'html',
    engineVersion: '2.0',
    style: 'cinematic',
    aspectRatio: '16:9',
    quality: '1080p',
    width: 1920,
    height: 1080,
    fps: 30,
    totalDurationSec: 6,
    totalDurationInFrames: 180,
    updatedAt: '2026-12-01T00:00:00.000Z',
    scenes: [
      {
        id: 'scene-01',
        index: 1,
        title: `第一幕-${suffix}`,
        narration: `旁白内容-${suffix}`,
        startSec: 0,
        durationSec: 3,
        startFrame: 0,
        durationInFrames: 90,
        media: [{ path: 'assets/images/cover.png', type: 'image' }],
      },
      {
        id: 'scene-02',
        index: 2,
        title: `第二幕-${suffix}`,
        narration: `第二段旁白-${suffix}`,
        startSec: 3,
        durationSec: 3,
        startFrame: 90,
        durationInFrames: 90,
        media: [],
      },
    ],
  }
  fs.writeFileSync(path.join(rootDir, 'script.json'), JSON.stringify(script, null, 2))

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${title}</title></head>
<body>
  <img src="assets/images/cover.png" />
  <script>
    window.__legacySeekHits = 0;
    window.__seekCalls = [];
    ${withSeekFn ? 'window.__seekToFrame = async (f) => { window.__seekCalls.push(f); return f; };' : ''}
    window.addEventListener('message', function (ev) {
      if (ev && ev.data && ev.data.type === 'dsh-seek') {
        window.__legacySeekHits += 1;
      }
    });
  </script>
</body>
</html>`
  fs.writeFileSync(path.join(rootDir, 'index.html'), html, 'utf8')
  return script
}

/**
 * 在轻量 mock 浏览器环境中加载真实的 61-studio-scenes.js，返回其暴露的 PK.__previewProtocol。
 */
function loadRealScenesPreviewProtocol() {
  const code = fs.readFileSync(SCENES_SRC_PATH, 'utf8')
  const PK = {
    util: {
      num: (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d),
      str: (v) => String(v ?? ''),
      clamp: (x, lo, hi) => Math.max(lo, Math.min(hi, x)),
      cloneJson: (x) => JSON.parse(JSON.stringify(x)),
      fmtDur: (s) => `${s}s`,
      fmtBytes: (b) => `${b}B`,
      baseName: (p) => path.basename(String(p || '')),
      countChars: (s) => String(s || '').length,
      copyText: async () => true,
    },
    h: (tag, attrs, ...children) => ({ tag, attrs: attrs || {}, children }),
    ui: {},
    icon: () => ({}),
    on: () => {},
    emit: () => {},
    dir: () => '',
    needProject: () => '',
    post: async () => ({}),
    get: async () => ({}),
    toast: () => {},
    open: () => {},
    clear: () => {},
    append: () => {},
    panel: () => {},
    studioStep: () => {},
    panels: new Map(),
    state: {},
  }
  const styleStub = { id: '', textContent: '' }
  const docStub = {
    getElementById: () => null,
    createElement: () => ({ ...styleStub }),
    head: { firstChild: null, insertBefore: () => {} },
    documentElement: { firstChild: null, insertBefore: () => {} },
    hidden: false,
  }
  const winStub = {
    PK,
    document: docStub,
    location: { origin: 'http://127.0.0.1:4399' },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
  }
  const sandbox = {
    window: winStub,
    document: docStub,
    PK,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    URLSearchParams,
    Map,
    Set,
    Promise,
    JSON,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    RegExp,
    Error,
    encodeURIComponent,
    decodeURIComponent,
  }
  vm.runInNewContext(code, sandbox, { filename: '61-studio-scenes.js' })
  assert.ok(PK.__previewProtocol, '61-studio-scenes.js 必须暴露 PK.__previewProtocol')
  return PK.__previewProtocol
}

/**
 * 提取并真实执行服务端注入到 preview/html 内的桥接脚本与页面脚本，返回模拟的 iframe 窗口对象。
 */
function bootInstrumentedPreviewIframe(html, parentPostSink) {
  const scripts = []
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi
  let m
  while ((m = re.exec(html)) !== null) {
    scripts.push(m[1])
  }
  assert.ok(scripts.length >= 2, '受保护预览 HTML 应包含注入的 v2 桥接脚本和页面脚本')

  const captureListeners = []
  const bubbleListeners = []
  const parentWin = {
    postMessage(msg, targetOrigin) {
      // 还原真实浏览器跨窗口 postMessage 的 structuredClone 语义
      parentPostSink.push({ msg: structuredClone(msg), targetOrigin })
    },
  }
  const iframeWin = {
    parent: parentWin,
    addEventListener(type, fn, capture) {
      if (type !== 'message') return
      if (capture) captureListeners.push(fn)
      else bubbleListeners.push(fn)
    },
    postMessage(data, _targetOrigin, meta = {}) {
      let stopped = false
      const ev = {
        data,
        source: meta.source !== undefined ? meta.source : parentWin,
        origin: meta.origin !== undefined ? meta.origin : 'http://127.0.0.1:4399',
        stopImmediatePropagation() {
          stopped = true
        },
      }
      for (const fn of [...captureListeners, ...bubbleListeners]) {
        if (stopped) break
        fn(ev)
      }
    },
  }
  const ctx = {
    window: iframeWin,
    self: iframeWin,
    Promise,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    JSON,
    Error,
    console,
    setTimeout,
    clearTimeout,
  }
  for (const src of scripts) {
    vm.runInNewContext(src, ctx)
  }
  return { iframeWin, parentWin }
}

test('1. [ADU-P0-01] 确定性 contentFingerprint 跨临时路径/时间戳/随机任务ID完全不变，且与 outputFingerprint 严格分离', () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-fp-'))
  try {
    const dirA = path.join(tmpBase, 'alpha-workspace-001')
    const dirB = path.join(tmpBase, 'beta-completely-different-tmp-path-999')
    const scriptA = createMockProject(dirA, { title: '禾杨确定性测试', suffix: 'SAME' })
    createMockProject(dirB, { title: '禾杨确定性测试', suffix: 'SAME' })

    // 在 dirB 中注入各种易变字段、打乱 JSON 键顺序、修改文件 mtime，contentFingerprint 必须纹丝不动！
    const shuffledScriptB = {
      updatedAt: '2099-05-05T12:34:56.789Z',
      createdAt: '2020-01-01T00:00:00.000Z',
      taskId: 'task-random-987654321',
      runId: 'run-uuid-abcd-efgh',
      projectDir: dirB,
      tempDir: path.join(tmpBase, 'random-tmp-xyz'),
      scenes: scriptA.scenes.map((sc) => ({
        ...sc,
        originalPath: path.join(dirB, 'assets', 'images', 'cover.png'),
        updatedAt: '2030-01-01T00:00:00Z',
      })),
      totalDurationInFrames: scriptA.totalDurationInFrames,
      totalDurationSec: scriptA.totalDurationSec,
      fps: scriptA.fps,
      height: scriptA.height,
      width: scriptA.width,
      quality: scriptA.quality,
      aspectRatio: scriptA.aspectRatio,
      style: scriptA.style,
      engineVersion: scriptA.engineVersion,
      engine: scriptA.engine,
      title: scriptA.title,
    }
    fs.writeFileSync(path.join(dirB, 'script.json'), JSON.stringify(shuffledScriptB, null, 2))
    const oldTime = new Date('2021-06-15T08:00:00Z')
    fs.utimesSync(path.join(dirB, 'assets', 'images', 'cover.png'), oldTime, oldTime)
    fs.utimesSync(path.join(dirB, 'script.json'), oldTime, oldTime)

    const fpA = computePreviewFingerprints(dirA)
    const fpB = computePreviewFingerprints(dirB)

    assert.match(fpA.contentFingerprint, /^[a-f0-9]{64}$/)
    assert.match(fpA.outputFingerprint, /^[a-f0-9]{64}$/)
    assert.notEqual(fpA.contentFingerprint, fpA.outputFingerprint, 'contentFingerprint 与 outputFingerprint 必须严格分离')
    assert.equal(fpA.contentFingerprint, fpB.contentFingerprint, '跨路径/时间戳/随机任务ID时 contentFingerprint 必须完全一致')
    assert.notEqual(fpA.projectId, fpB.projectId, '不同物理工程目录必须拥有不同 projectId 防止跨项目碰撞')

    // 仅改变输出产物（index.html / output/final.mp4）：contentFingerprint 必须不变，outputFingerprint 与 buildId 必须变化！
    fs.writeFileSync(path.join(dirB, 'output', 'final.mp4'), Buffer.from('mock-mp4-output-v2'))
    const fpBOutputChanged = computePreviewFingerprints(dirB)
    assert.equal(fpBOutputChanged.contentFingerprint, fpA.contentFingerprint, '仅输出产物变更时 contentFingerprint 必须不变')
    assert.notEqual(fpBOutputChanged.outputFingerprint, fpB.outputFingerprint, '输出产物变更时 outputFingerprint 必须变化')
    assert.notEqual(fpBOutputChanged.buildId, fpB.buildId, '输出产物变更时 buildId 必须变化')

    // 修改素材内容 / 画布 fps / 文案：contentFingerprint 必须变化！
    fs.writeFileSync(path.join(dirB, 'assets', 'images', 'cover.png'), Buffer.concat([TINY_PNG, Buffer.from([1, 2, 3])]))
    const fpBAssetChanged = computePreviewFingerprints(dirB)
    assert.notEqual(fpBAssetChanged.contentFingerprint, fpA.contentFingerprint, '素材字节变更必须改变 contentFingerprint')

    // 纯函数校验画布 fps 变化必变指纹
    const fp30 = computeContentFingerprint({ script: scriptA, canvas: { width: 1920, height: 1080, fps: 30, totalFrames: 180, totalDurationSec: 6 } })
    const fp60 = computeContentFingerprint({ script: scriptA, canvas: { width: 1920, height: 1080, fps: 60, totalFrames: 360, totalDurationSec: 6 } })
    assert.notEqual(fp30, fp60, 'fps/画布变更必须改变 contentFingerprint')
    assert.match(computeOutputFingerprint({ outputDigests: [] }), /^[a-f0-9]{64}$/)
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('2. [ADU-P0-01] 真实 61-studio-scenes.js 7 重校验 + 注入桥接脚本 protocolVersion: 2 全链路 + 乱序/伪造/越界丢弃', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-proto-'))
  try {
    const projDir = path.join(tmpBase, 'proj-proto')
    createMockProject(projDir, { title: '协议测试工程', suffix: 'P2', withSeekFn: true })

    const manager = createPreviewCapabilityManager({ secret: 'unit-test-secret-key-for-proto-v2' })
    const sessRes = await handlePreviewApiRequest(
      new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: projDir }),
      }),
      new URL('http://127.0.0.1:4399/api/video-workbench/project/preview/session'),
      { previewManager: manager },
    )
    assert.equal(sessRes.status, 200)
    const sess = await sessRes.json()
    assert.equal(sess.protocolVersion, PREVIEW_PROTOCOL_VERSION)
    assert.equal(sess.sandbox, PREVIEW_SANDBOX_ATTR)

    const htmlRes = await handlePreviewApiRequest(
      new Request(`http://127.0.0.1:4399${sess.urls.html}`),
      new URL(`http://127.0.0.1:4399${sess.urls.html}`),
      { previewManager: manager },
    )
    assert.equal(htmlRes.status, 200)
    const html = await htmlRes.text()
    assert.ok(html.includes('data-dsh-preview-bridge="v2"'), '预览 HTML 必须注入 protocolVersion 2 桥接脚本')
    assert.ok(!html.includes(projDir), '预览 HTML 严禁泄露宿主机 projectDir 绝对路径')

    // 启动真实注入桥接的 iframe 环境与真实 61-studio-scenes.js 主页面控制器
    const protoApi = loadRealScenesPreviewProtocol()
    assert.equal(protoApi.PROTOCOL_VERSION, 2)
    assert.equal(protoApi.SANDBOX_ATTR, 'allow-scripts')
    const ctrl = protoApi.createController({ readyTimeoutMs: 200 })

    const iframeOutbox = []
    const { iframeWin } = bootInstrumentedPreviewIframe(html, iframeOutbox)

    ctrl.bindSession({
      targetWindow: iframeWin,
      projectDir: projDir,
      projectId: sess.projectId,
      buildId: sess.buildId,
      contentFingerprint: sess.contentFingerprint,
      outputFingerprint: sess.outputFingerprint,
      previewSessionId: sess.previewSessionId,
      nonce: sess.nonce,
      expectedOrigin: 'null',
      scopes: sess.scopes,
      canvas: sess.canvas,
    })

    // 1) 主页面发 dsh-preview-init → iframe 应回复 dsh-preview-ready
    const initSend = ctrl.sendInit()
    assert.equal(initSend.sent, true)
    assert.equal(iframeOutbox.length, 1)
    const readyMsg = iframeOutbox.shift().msg
    assert.equal(readyMsg.type, 'dsh-preview-ready')
    assert.equal(readyMsg.protocolVersion, 2)
    assert.deepEqual(readyMsg.capabilities, ['seek', 'seek-receipt'])

    // 2) 校验 7 重防线拒绝非法消息，放行合法消息
    // 校验 1: 错误 event.source
    assert.equal(ctrl.handleMessage({ source: {}, origin: 'null', data: readyMsg }).reason, 'INVALID_SOURCE')
    // 校验 2: 错误 event.origin（包括恶意源与非隔离主源）
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'https://evil.example', data: readyMsg }).reason, 'INVALID_ORIGIN')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'http://127.0.0.1:4399', data: readyMsg }).reason, 'INVALID_ORIGIN')
    // 校验 3: 错误 projectId / protocolVersion
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, protocolVersion: 1 } }).reason, 'INVALID_PROTOCOL_VERSION')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, projectId: 'other-proj' } }).reason, 'PROJECT_MISMATCH')
    // 校验 4: 错误 buildId / contentFingerprint
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, buildId: 'bld_stale' } }).reason, 'BUILD_MISMATCH')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, contentFingerprint: '0'.repeat(64) } }).reason, 'FINGERPRINT_MISMATCH')
    // 校验 5: 错误 previewSessionId
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, previewSessionId: 'ps_wrong' } }).reason, 'SESSION_MISMATCH')
    // 校验 6: 错误 nonce
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...readyMsg, nonce: 'wrong-nonce' } }).reason, 'NONCE_MISMATCH')

    // 合法 ready 握手通过
    const readyAcc = ctrl.handleMessage({ source: iframeWin, origin: 'null', data: readyMsg })
    assert.equal(readyAcc.accepted, true)
    assert.equal(ctrl.getState().protocolMode, 'v2-verified')
    assert.equal(ctrl.getState().degraded, false)

    // 3) 连续发送 seekSeq = 1, 2, 3；验证 iframe 执行并产回执，旧监听器 0 次误执行
    const s1 = ctrl.sendSeek(15)
    const s2 = ctrl.sendSeek(45)
    const s3 = ctrl.sendSeek(90)
    assert.deepEqual([s1.seekSeq, s2.seekSeq, s3.seekSeq], [1, 2, 3])
    await new Promise((r) => setTimeout(r, 20))

    assert.equal(iframeWin.__legacySeekHits, 0, '旧版无校验 message 监听器必须被 stopImmediatePropagation 拦截')
    assert.deepEqual(Array.from(iframeWin.__seekCalls), [15, 45, 90])
    assert.equal(iframeOutbox.length, 3)

    const [rc1, rc2, rc3] = iframeOutbox.map((x) => x.msg)
    assert.equal(rc3.status, 'applied')
    assert.equal(rc3.requestedFrame, 90)
    assert.equal(rc3.actualFrame, 90)

    // 校验 7: 先到达较新的 seekSeq=3，再收到乱序迟到的 seekSeq=2 与 seekSeq=1 → 必须全部丢弃！
    const acc3 = ctrl.handleMessage({ source: iframeWin, origin: 'null', data: rc3 })
    assert.equal(acc3.accepted, true)
    assert.equal(ctrl.getState().lastAppliedSeq, 3)
    assert.equal(ctrl.getState().lastAppliedFrame, 90)

    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: rc2 }).reason, 'STALE_SEEK_SEQ')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: rc1 }).reason, 'STALE_SEEK_SEQ')
    assert.equal(ctrl.getState().lastAppliedSeq, 3, '迟到回执绝不能回滚 lastAppliedSeq')
    assert.equal(ctrl.getState().lastAppliedFrame, 90, '迟到回执绝不能回滚 lastAppliedFrame')

    // 校验 7: 未发出的未来 seq / 非整数 actualFrame / 越界 actualFrame / 篡改 requestedFrame 一律丢弃
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...rc3, seekSeq: 99 } }).reason, 'FUTURE_SEEK_SEQ')
    const s4 = ctrl.sendSeek(120)
    assert.equal(s4.seekSeq, 4)
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...rc3, seekSeq: 4, requestedFrame: 120, actualFrame: 12.5 } }).reason, 'INVALID_ACTUAL_FRAME')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...rc3, seekSeq: 4, requestedFrame: 120, actualFrame: 99999 } }).reason, 'INVALID_ACTUAL_FRAME')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...rc3, seekSeq: 4, requestedFrame: 120, actualFrame: -1 } }).reason, 'INVALID_ACTUAL_FRAME')
    assert.equal(ctrl.handleMessage({ source: iframeWin, origin: 'null', data: { ...rc3, seekSeq: 4, requestedFrame: 111, actualFrame: 111 } }).reason, 'REQUESTED_FRAME_MISMATCH')

    // 合法 error 回执记录错误码且不篡改 lastAppliedFrame
    const errAcc = ctrl.handleMessage({
      source: iframeWin,
      origin: 'null',
      data: { ...rc3, seekSeq: 4, requestedFrame: 120, actualFrame: null, status: 'error', errorCode: 'SEEK_FAILED' },
    })
    assert.equal(errAcc.accepted, true)
    assert.equal(ctrl.getState().lastErrorCode, 'SEEK_FAILED')
    assert.equal(ctrl.getState().lastAppliedFrame, 90, 'error 回执绝不能伪造已应用帧')
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('3. [ADU-P0-01] 切工程/切构建立即使旧会话失效 + 旧播放器显式能力降级且绝不伪造回执', async () => {
  const protoApi = loadRealScenesPreviewProtocol()
  const ctrl = protoApi.createController({ readyTimeoutMs: 60 })

  const winA = { postMessage() {} }
  const winB = { postMessage() {} }

  // 绑定工程 A / 构建 1
  ctrl.bindSession({
    targetWindow: winA,
    projectId: 'proj-A',
    buildId: 'bld-A-1',
    contentFingerprint: 'a'.repeat(64),
    previewSessionId: 'ps-A-1',
    nonce: 'nonce-A-1-12345678',
    expectedOrigin: 'null',
    totalFrames: 180,
  })
  ctrl.sendSeek(20)

  // 立即切换到工程 B / 构建 2
  ctrl.bindSession({
    targetWindow: winB,
    projectId: 'proj-B',
    buildId: 'bld-B-2',
    contentFingerprint: 'b'.repeat(64),
    previewSessionId: 'ps-B-2',
    nonce: 'nonce-B-2-87654321',
    expectedOrigin: 'null',
    totalFrames: 180,
  })

  // 旧会话（winA / 旧 buildId / 旧 sessionId）迟到消息必须全部丢弃
  const staleFromOldWin = ctrl.handleMessage({
    source: winA,
    origin: 'null',
    data: {
      type: 'dsh-seek-receipt',
      protocolVersion: 2,
      projectId: 'proj-A',
      buildId: 'bld-A-1',
      contentFingerprint: 'a'.repeat(64),
      previewSessionId: 'ps-A-1',
      nonce: 'nonce-A-1-12345678',
      seekSeq: 1,
      requestedFrame: 20,
      actualFrame: 20,
      status: 'applied',
      errorCode: '',
    },
  })
  assert.equal(staleFromOldWin.accepted, false)
  assert.equal(ctrl.getState().lastAppliedSeq, 0)
  assert.equal(ctrl.getState().lastAppliedFrame, null)

  // 模拟旧播放器（不回应 dsh-preview-init）→ 超时后显式降级且绝不伪造回执
  const legacyPosted = []
  const legacyWin = { postMessage(msg, target) { legacyPosted.push({ msg, target }) } }
  ctrl.bindSession({
    targetWindow: legacyWin,
    projectId: 'proj-legacy',
    buildId: 'bld-legacy-1',
    contentFingerprint: 'c'.repeat(64),
    previewSessionId: 'ps-legacy-1',
    nonce: 'nonce-legacy-1234',
    expectedOrigin: 'null',
    totalFrames: 120,
  })
  ctrl.sendInit()
  await new Promise((r) => setTimeout(r, 100))

  const st = ctrl.getState()
  assert.equal(st.protocolMode, 'legacy-degraded')
  assert.equal(st.degraded, true)
  assert.equal(st.degradedReason, 'LEGACY_PLAYER_NO_RECEIPT')
  assert.deepEqual(Array.from(st.capabilities), [])

  const degradedSeek = ctrl.sendSeek(33)
  assert.equal(degradedSeek.sent, true)
  assert.equal(degradedSeek.degraded, true)
  // 绝不伪造回执！
  assert.equal(ctrl.getState().lastAppliedSeq, 0)
  assert.equal(ctrl.getState().lastAppliedFrame, null)
  assert.equal(ctrl.getState().receiptCount, 0)

  // 桥接脚本遇到无 __seekToFrame 的老 HTML 时也不得伪造 applied，必须报 SEEK_UNSUPPORTED
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-noseek-'))
  try {
    const dir = path.join(tmpBase, 'no-seek-proj')
    createMockProject(dir, { title: '静态页', suffix: 'NS', withSeekFn: false })
    const manager = createPreviewCapabilityManager({ secret: 'noseek-secret' })
    const sess = manager.createSession({ projectDir: dir })
    const htmlRes = await handlePreviewApiRequest(
      new Request(`http://127.0.0.1:4399${sess.urls.html}`),
      new URL(`http://127.0.0.1:4399${sess.urls.html}`),
      { previewManager: manager },
    )
    const outbox = []
    const { iframeWin } = bootInstrumentedPreviewIframe(await htmlRes.text(), outbox)
    iframeWin.postMessage({
      type: 'dsh-preview-init',
      protocolVersion: 2,
      projectId: sess.projectId,
      buildId: sess.buildId,
      contentFingerprint: sess.contentFingerprint,
      previewSessionId: sess.previewSessionId,
      nonce: sess.nonce,
      totalFrames: 180,
    })
    assert.deepEqual(outbox.shift().msg.capabilities, [], '无 __seekToFrame 时 capabilities 必须为空')

    iframeWin.postMessage({
      type: 'dsh-seek',
      protocolVersion: 2,
      projectId: sess.projectId,
      buildId: sess.buildId,
      contentFingerprint: sess.contentFingerprint,
      previewSessionId: sess.previewSessionId,
      nonce: sess.nonce,
      seekSeq: 1,
      frame: 10,
    })
    const receipt = outbox.shift().msg
    assert.equal(receipt.type, 'dsh-seek-receipt')
    assert.equal(receipt.status, 'error')
    assert.equal(receipt.errorCode, 'SEEK_UNSUPPORTED')
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('4. [ADU-P0-02] sandbox 严禁包含 allow-same-origin、移除同源直调、绝不放开全局 CORS 且强制安全响应头', async () => {
  const scenesCode = fs.readFileSync(SCENES_SRC_PATH, 'utf8')
  assert.equal(scenesCode.includes('allow-same-origin'), false, '61-studio-scenes.js 严禁包含 allow-same-origin')
  assert.equal(/w\.__seekToFrame\s*\(/.test(scenesCode), false, '61-studio-scenes.js 严禁同源直调 iframe.contentWindow.__seekToFrame')
  assert.ok(scenesCode.includes("PREVIEW_SANDBOX_ATTR = 'allow-scripts'"), 'iframe sandbox 必须收紧为最小权限 allow-scripts')

  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-headers-'))
  try {
    const dir = path.join(tmpBase, 'proj-headers')
    createMockProject(dir, { title: '响应头校验', suffix: 'H' })
    const manager = createPreviewCapabilityManager({ secret: 'headers-test-secret' })

    const sessionRes = await handlePreviewApiRequest(
      new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: dir }),
      }),
      new URL('http://127.0.0.1:4399/api/video-workbench/project/preview/session'),
      { previewManager: manager },
    )
    const sess = await sessionRes.json()

    const endpoints = [
      sessionRes,
      await handlePreviewApiRequest(
        new Request(`http://127.0.0.1:4399${sess.urls.html}`),
        new URL(`http://127.0.0.1:4399${sess.urls.html}`),
        { previewManager: manager },
      ),
      await handlePreviewApiRequest(
        new Request(`http://127.0.0.1:4399${sess.urls.assetBase}assets/images/cover.png`),
        new URL(`http://127.0.0.1:4399${sess.urls.assetBase}assets/images/cover.png`),
        { previewManager: manager },
      ),
      await handlePreviewApiRequest(
        new Request(`http://127.0.0.1:4399${sess.urls.assetBase}assets/images/cover.png`, { headers: { Range: 'bytes=0-3' } }),
        new URL(`http://127.0.0.1:4399${sess.urls.assetBase}assets/images/cover.png`),
        { previewManager: manager },
      ),
      await handlePreviewApiRequest(
        new Request(`http://127.0.0.1:4399${sess.urls.timeline}`),
        new URL(`http://127.0.0.1:4399${sess.urls.timeline}`),
        { previewManager: manager },
      ),
      // 拒绝响应也必须带安全头且不放开 CORS
      await handlePreviewApiRequest(
        new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/html'),
        new URL('http://127.0.0.1:4399/api/video-workbench/project/preview/html'),
        { previewManager: manager },
      ),
    ]

    for (const res of endpoints) {
      assert.equal(res.headers.get('cache-control'), 'no-store', '所有预览响应必须带 Cache-Control: no-store')
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', '所有预览响应必须带 X-Content-Type-Options: nosniff')
      assert.equal(res.headers.get('access-control-allow-origin'), null, '绝不允许放开 Access-Control-Allow-Origin: *')
    }

    assert.equal(endpoints[3].status, 206, '预览静态资源应支持 HTTP Byte-Range 206')
    const csp = endpoints[1].headers.get('content-security-policy') || ''
    assert.ok(csp.includes("connect-src 'none'"), '预览 HTML 应通过 CSP 禁止 fetch/XHR 访问主应用 API')
    assert.ok(csp.includes("form-action 'none'"), '预览 HTML 应禁止表单提交')
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('5. [ADU-P0-02] previewTicket schema/签名/过期/跨项目/非法scope/路径穿越/旧构建/撤销全拦截', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-ticket-'))
  try {
    const dirA = path.join(tmpBase, 'project-alpha')
    const dirB = path.join(tmpBase, 'project-beta')
    createMockProject(dirA, { title: '项目 A', suffix: 'A' })
    createMockProject(dirB, { title: '项目 B', suffix: 'B' })

    let fakeNow = 1_750_000_000_000
    const manager = createPreviewCapabilityManager({
      secret: 'ticket-security-test-secret',
      now: () => fakeNow,
    })

    const callPreview = (urlStr, init = {}) =>
      handlePreviewApiRequest(new Request(urlStr, init), new URL(urlStr), { previewManager: manager })

    // 1) 签发合法 4 scope 票据并核验 schema & 绑定字段
    const sessA = manager.createSession({ projectDir: dirA, ttlMs: 30_000 })
    const sessB = manager.createSession({ projectDir: dirB, ttlMs: 30_000 })
    const verified = manager.verifyTicket(sessA.previewTicket, { requiredScope: 'preview:html' })
    assert.equal(verified.payload.schema, PREVIEW_TICKET_SCHEMA)
    assert.equal(verified.payload.projectId, sessA.projectId)
    assert.equal(verified.payload.buildId, sessA.buildId)
    assert.equal(verified.payload.contentFingerprint, sessA.contentFingerprint)
    assert.equal(verified.payload.previewSessionId, sessA.previewSessionId)
    assert.deepEqual(verified.payload.scopes, [...PREVIEW_ALLOWED_SCOPES])
    assert.equal(verified.payload.issuedAt, fakeNow)
    assert.equal(verified.payload.expiresAt, fakeNow + 30_000)

    // 2) 非法 scope 签发一律 403 拒绝（禁止越权删除工程/读取密钥/收费生成）
    for (const badScope of [['preview:html', 'project:delete'], ['secrets:read'], ['cloud:generate'], ['*'], []]) {
      const badRes = await callPreview('http://127.0.0.1:4399/api/video-workbench/project/preview/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: dirA, scopes: badScope }),
      })
      assert.equal(badRes.status, 403, `非法 scope ${JSON.stringify(badScope)} 必须返回 403`)
      const body = await badRes.json()
      assert.equal(body.code, 'TICKET_ILLEGAL_SCOPE')
    }

    // 3) 最小 scope 隔离：仅含 preview:html 的票据访问 asset/timeline 必须 403
    const htmlOnly = manager.createSession({ projectDir: dirA, scopes: ['preview:html'], ttlMs: 30_000 })
    const htmlOk = await callPreview(`http://127.0.0.1:4399${htmlOnly.urls.html}`)
    assert.equal(htmlOk.status, 200)
    const assetDenied = await callPreview(`http://127.0.0.1:4399${htmlOnly.urls.assetBase}assets/images/cover.png`)
    assert.equal(assetDenied.status, 403)
    assert.equal((await assetDenied.json()).code, 'TICKET_SCOPE_DENIED')
    const tlDenied = await callPreview(`http://127.0.0.1:4399${htmlOnly.urls.timeline}`)
    assert.equal(tlDenied.status, 403)
    assert.equal((await tlDenied.json()).code, 'TICKET_SCOPE_DENIED')

    // 无 preview:seek scope 时，桥接脚本拒绝 seek 并返回 SCOPE_DENIED
    const noSeekOutbox = []
    const { iframeWin: noSeekWin } = bootInstrumentedPreviewIframe(await htmlOk.text(), noSeekOutbox)
    noSeekWin.postMessage({
      type: 'dsh-preview-init',
      protocolVersion: 2,
      projectId: htmlOnly.projectId,
      buildId: htmlOnly.buildId,
      contentFingerprint: htmlOnly.contentFingerprint,
      previewSessionId: htmlOnly.previewSessionId,
      nonce: htmlOnly.nonce,
      totalFrames: 180,
    })
    assert.deepEqual(noSeekOutbox.shift().msg.capabilities, [])
    noSeekWin.postMessage({
      type: 'dsh-seek',
      protocolVersion: 2,
      projectId: htmlOnly.projectId,
      buildId: htmlOnly.buildId,
      contentFingerprint: htmlOnly.contentFingerprint,
      previewSessionId: htmlOnly.previewSessionId,
      nonce: htmlOnly.nonce,
      seekSeq: 1,
      frame: 5,
    })
    const scopeReceipt = noSeekOutbox.shift().msg
    assert.equal(scopeReceipt.status, 'error')
    assert.equal(scopeReceipt.errorCode, 'SCOPE_DENIED')

    // 4) 跨项目 ticket 拒绝（用项目 A 票据请求项目 B 的 projectId / projectDir）
    const crossProjById = await callPreview(
      `http://127.0.0.1:4399${sessA.urls.assetBase}assets/images/cover.png&projectId=${encodeURIComponent(sessB.projectId)}`,
    )
    assert.equal(crossProjById.status, 403)
    assert.equal((await crossProjById.json()).code, 'TICKET_PROJECT_MISMATCH')

    const crossProjByDir = await callPreview(
      `http://127.0.0.1:4399${sessA.urls.assetBase}assets/images/cover.png&projectDir=${encodeURIComponent(dirB)}`,
    )
    assert.equal(crossProjByDir.status, 403)
    assert.equal((await crossProjByDir.json()).code, 'TICKET_PROJECT_MISMATCH')

    // 5) 路径穿越 & 敏感文件拦截（.env / script.json / package.json / src / history / 跨项目 ..）
    for (const badRel of [
      '../project-beta/assets/images/cover.png',
      '..\\project-beta\\assets\\images\\cover.png',
      '.env',
      'script.json',
      'package.json',
      'src/secret.js',
      'history/v1.json',
      'assets/../../.env',
      'C:\\Windows\\win.ini',
    ]) {
      const r = await callPreview(`http://127.0.0.1:4399${sessA.urls.assetBase}${encodeURIComponent(badRel)}`)
      assert.equal(r.status, 403, `危险路径 ${badRel} 必须返回 403`)
    }

    // 6) 签名篡改拒绝（401）
    const tampered = `${sessA.previewTicket.slice(0, -4)}XXXX`
    const tamperedRes = await callPreview(`http://127.0.0.1:4399/api/video-workbench/project/preview/html?ticket=${encodeURIComponent(tampered)}`)
    assert.equal(tamperedRes.status, 401)
    assert.equal((await tamperedRes.json()).code, 'TICKET_INVALID_SIGNATURE')

    // 7) 工程内容变动 → 旧构建票据被拒绝（403 TICKET_BUILD_MISMATCH）
    const editedScriptA = JSON.parse(fs.readFileSync(path.join(dirA, 'script.json'), 'utf8'))
    editedScriptA.scenes[0].title = '改版后的第一幕'
    fs.writeFileSync(path.join(dirA, 'script.json'), JSON.stringify(editedScriptA, null, 2))
    const staleBuildRes = await callPreview(`http://127.0.0.1:4399${sessA.urls.html}`)
    assert.equal(staleBuildRes.status, 403)
    assert.equal((await staleBuildRes.json()).code, 'TICKET_BUILD_MISMATCH')

    // 8) 撤销旧会话 → 立即 401 TICKET_REVOKED
    const revokeRes = await callPreview('http://127.0.0.1:4399/api/video-workbench/project/preview/revoke', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ previewSessionId: sessB.previewSessionId }),
    })
    assert.equal(revokeRes.status, 200)
    const afterRevoke = await callPreview(`http://127.0.0.1:4399${sessB.urls.html}`)
    assert.equal(afterRevoke.status, 401)
    assert.equal((await afterRevoke.json()).code, 'TICKET_REVOKED')

    // 9) 过期票据拒绝（推进时钟超过 expiresAt → 401 TICKET_EXPIRED）
    const sessFresh = manager.createSession({ projectDir: dirA, ttlMs: 5_000 })
    const okBeforeExpire = await callPreview(`http://127.0.0.1:4399${sessFresh.urls.timeline}`)
    assert.equal(okBeforeExpire.status, 200)
    fakeNow += 6_000
    const expiredRes = await callPreview(`http://127.0.0.1:4399${sessFresh.urls.timeline}`)
    assert.equal(expiredRes.status, 401)
    assert.equal((await expiredRes.json()).code, 'TICKET_EXPIRED')
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})

test('6. [ADU-P0-02] 日志绝不打印完整票据 + 经由 handleWorkbenchApiRequest 端到端自动挂载兼容验证', async () => {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-w1d-e2e-'))
  try {
    const dir = path.join(tmpBase, 'proj-e2e')
    createMockProject(dir, { title: '总路由挂载测试', suffix: 'E2E' })

    // 保持 PROJECT_ROUTES 17 条不破坏既有单测，同时 PREVIEW_ROUTES 独立导出且由 isProjectRoute 自动识别
    assert.equal(PROJECT_ROUTES.length, 17)
    assert.equal(PREVIEW_ROUTES.length, 5)
    assert.equal(isPreviewRoute('/api/video-workbench/project/preview/session'), true)
    assert.equal(isProjectRoute('/api/video-workbench/project/preview/html'), true)

    // 经由 lib/index.js 的 handleWorkbenchApiRequest 直接验证端到端可用
    const sessRes = await handleWorkbenchApiRequest(
      new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: dir }),
      }),
    )
    assert.equal(sessRes.status, 200)
    const sess = await sessRes.json()
    assert.equal(sess.ok, true)
    assert.equal(sess.ticketSchema, PREVIEW_TICKET_SCHEMA)

    // 验证日志脱敏函数绝不残留完整票据或签名段
    const sigPart = sess.previewTicket.split('.')[2]
    const redactedText = redactPreviewTicket(
      `GET /api/video-workbench/project/preview/html?ticket=${sess.previewTicket} Authorization: Bearer ${sess.previewTicket}`,
    )
    assert.equal(redactedText.includes(sess.previewTicket), false, 'redactPreviewTicket 必须彻底移除完整票据')
    assert.equal(redactedText.includes(sigPart), false, 'redactPreviewTicket 不得残留票据签名段')

    const safeMeta = sanitizePreviewLogMeta({
      url: `http://127.0.0.1:4399${sess.urls.html}`,
      previewTicket: sess.previewTicket,
      nonce: sess.nonce,
      nested: { authorization: `Bearer ${sess.previewTicket}` },
    })
    const serializedMeta = JSON.stringify(safeMeta)
    assert.equal(serializedMeta.includes(sess.previewTicket), false)
    assert.equal(serializedMeta.includes(sigPart), false)
    assert.equal(serializedMeta.includes(sess.nonce), false)

    // 通过总入口访问受保护的 timeline 和 asset
    const tlRes = await handleWorkbenchApiRequest(new Request(`http://127.0.0.1:4399${sess.urls.timeline}`))
    assert.equal(tlRes.status, 200)
    const tlBody = await tlRes.json()
    assert.equal(tlBody.ok, true)
    assert.equal(tlBody.timeline.projectId, sess.projectId)
    assert.equal(tlBody.timeline.contentFingerprint, sess.contentFingerprint)
    assert.equal(JSON.stringify(tlBody).includes(dir), false, 'timeline 响应绝不泄露宿主机绝对路径')

    const imgRes = await handleWorkbenchApiRequest(
      new Request(`http://127.0.0.1:4399${sess.urls.assetBase}assets/images/cover.png`),
    )
    assert.equal(imgRes.status, 200)
    assert.equal(imgRes.headers.get('content-type'), 'image/png')
    assert.equal(imgRes.headers.get('cache-control'), 'no-store')
    assert.equal(imgRes.headers.get('x-content-type-options'), 'nosniff')

    // 403/401 错误体也绝不回显原始票据
    const forged = `${sess.previewTicket.slice(0, -3)}ZZZ`
    const errRes = await handleProjectApiRequest(
      new Request(`http://127.0.0.1:4399/api/video-workbench/project/preview/html?ticket=${encodeURIComponent(forged)}`),
    )
    assert.equal(errRes.status, 401)
    const errText = await errRes.text()
    assert.equal(errText.includes(forged), false, '错误响应绝不回显原始票据')

    // 清理服务端会话
    const revRes = await handleWorkbenchApiRequest(
      new Request('http://127.0.0.1:4399/api/video-workbench/project/preview/revoke', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ previewSessionId: sess.previewSessionId }),
      }),
    )
    assert.equal(revRes.status, 200)
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true })
  }
})
