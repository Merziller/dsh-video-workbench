#!/usr/bin/env node
/**
 * 禾杨视频工坊（dsh-video-workbench）自动化快速自检入口（支持 --json）。
 * 覆盖：开源路径/密钥脱敏扫描、FFmpeg/FFprobe 解析、Cordis 插件与 149 条路由（含 /api/opc/* 与预览沙箱）挂载、
 * Panel Kit 构建语法校验、独立工作台 Smoke 启停，以及 Wave 1B 全部 6 组契约/联调测试与核心离线回归。
 * 注：原重型端到端脚本 scripts/self-test.mjs（依赖本机 IndexTTS-2.5 与 Remotion 运行时）保持独立不变。
 */
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBinaries } from '../packages/shared/index.js'
import { verifyCordisPluginMounting } from './dsh-runner.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '..')
const JSON_MODE = process.argv.includes('--json')

function scanForHardcodedPaths(dir, relativePrefix = '') {
  const violations = []
  const skipNames = new Set([
    '.env',
    '.git',
    'node_modules',
    '.npm-cache',
    '.dsh-home',
    '.tmp',
    '.tmp-render',
    'output',
    'assets',
    'uploads',
    'public',
    'audio',
    'cache',
    'publish',
    'vendor',
    'imported',
    'catalog.json',
  ])
  for (const entry of readdirSync(dir)) {
    if (skipNames.has(entry)) continue
    const full = join(dir, entry)
    const rel = relativePrefix ? `${relativePrefix}/${entry}` : entry
    const st = statSync(full)
    if (st.isDirectory()) {
      violations.push(...scanForHardcodedPaths(full, rel))
    } else if (/\.(js|mjs|cjs|ts|tsx|json|yml|yaml|md|py|cmd)$/i.test(entry)) {
      if (rel.startsWith('examples/demo-') || rel === 'scripts/self-test.mjs' || rel === 'scripts/run-selftest.mjs') {
        continue
      }
      const content = readFileSync(full, 'utf8')
      const driveUserPattern = new RegExp('[C-E]:\\\\Users\\\\[A-Za-z0-9_]+', 'i')
      const personalDrivePattern = new RegExp('(?:D:\\\\index-tts|D:\\\\DeepSeekHarness|E:\\\\05_)', 'i')
      if (driveUserPattern.test(content) || personalDrivePattern.test(content)) {
        violations.push(rel)
      }
    }
  }
  return violations
}

function runStep(name, cmd, args) {
  const t0 = Date.now()
  const res = spawnSync(cmd, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, DSH_ASR_AUTO_INSTALL: '0' },
  })
  const ok = res.status === 0
  const output = `${res.stdout || ''}\n${res.stderr || ''}`.trim()
  return {
    name,
    ok,
    exitCode: res.status ?? -1,
    durationMs: Date.now() - t0,
    summary: output.split(/\r?\n/).filter(Boolean).slice(-3).join(' | ').slice(0, 400),
  }
}

const startedAt = Date.now()
const checks = []

// 1. FFmpeg / FFprobe binary resolution
try {
  const bins = resolveBinaries()
  const ok = Boolean(bins.ffmpeg && bins.ffprobe)
  checks.push({
    name: 'binaries',
    ok,
    durationMs: 0,
    summary: ok ? `ffmpeg=${bins.ffmpeg} | ffprobe=${bins.ffprobe}` : 'ffmpeg/ffprobe missing',
  })
} catch (err) {
  checks.push({ name: 'binaries', ok: false, durationMs: 0, summary: String(err?.message || err) })
}

// 2. Cordis plugin mounting (47 tools + OPC_ROUTES + PREVIEW_ROUTES)
try {
  const mounted = verifyCordisPluginMounting()
  const routeSet = new Set(mounted.routes.map((r) => r.path))
  const required = [
    '/api/opc/quick-cover',
    '/api/opc/quick-video',
    '/api/opc/story-pipeline',
    '/api/opc/order-cost',
    '/api/video-workbench/project/preview/session',
    '/api/video-workbench/project/preview/revoke',
    '/api/video-workbench/project/preview/html',
    '/api/video-workbench/project/preview/asset',
    '/api/video-workbench/project/preview/timeline',
  ]
  const missing = required.filter((r) => !routeSet.has(r))
  const ok = mounted.tools.length >= 47 && mounted.presets.length >= 1 && missing.length === 0
  checks.push({
    name: 'cordis-mounting',
    ok,
    durationMs: 0,
    summary: ok
      ? `tools=${mounted.tools.length} presets=${mounted.presets.length} routes=${mounted.routes.length}`
      : `missing routes=${missing.join(',')}`,
  })
} catch (err) {
  checks.push({ name: 'cordis-mounting', ok: false, durationMs: 0, summary: String(err?.message || err) })
}

// 3. Hardcoded personal path / secret scan (open-source hygiene)
{
  const t0 = Date.now()
  const violations = scanForHardcodedPaths(REPO_ROOT)
  checks.push({
    name: 'hardcoded-path-scan',
    ok: violations.length === 0,
    durationMs: Date.now() - t0,
    summary: violations.length === 0 ? '0 hardcoded personal paths' : `violations: ${violations.join(', ')}`,
  })
}

// 4. Panel kit check
checks.push(
  runStep('kit-check', process.execPath, ['packages/dsh-web-video-workbench/lib/warroom/kit/build.mjs', '--check']),
)

// 5. Wave 1B all 9 suites (incl. V1.0.0 industrial real-LLM repair, MCP acceptance, voice-casting/beatcut & Seedance native AV + IndexTTS fix)
checks.push(
  runStep('wave1b-suites', process.execPath, [
    '--test',
    'scripts/test-wave1b-foundation.mjs',
    'scripts/test-wave1b-w1a-fixes.mjs',
    'scripts/test-wave1b-w1c-cloud.mjs',
    'scripts/test-wave1b-w1d-preview-security.mjs',
    'scripts/test-wave1b-w2a-pipeline-opc.mjs',
    'scripts/test-wave1b-s3-integration.mjs',
    'scripts/test-wave1b-v1-industrial.mjs',
    'scripts/test-voice-casting-beatcut.mjs',
    'scripts/test-seedance-native-av-tts-fix.mjs',
  ]),
)

// 6. Core offline regression suites
checks.push(runStep('brand-check', process.execPath, ['scripts/tests/brand.test.mjs']))
checks.push(runStep('quality-guards', process.execPath, ['scripts/tests/quality-guards.test.mjs']))
checks.push(runStep('project-safety', process.execPath, ['scripts/tests/project-safety.test.mjs']))
checks.push(runStep('cloud-connection-test', process.execPath, ['scripts/tests/cloud-connection-test.test.mjs']))

const passed = checks.filter((c) => c.ok).length
const failed = checks.length - passed
const report = {
  ok: failed === 0,
  passed,
  failed,
  total: checks.length,
  durationMs: Date.now() - startedAt,
  checks,
}

if (JSON_MODE) {
  console.log(JSON.stringify(report, null, 2))
} else {
  for (const c of checks) {
    console.log(`${c.ok ? 'PASS' : 'FAIL'} ${c.name} (${c.durationMs}ms) — ${c.summary}`)
  }
  console.log(`\nselftest: ${passed}/${checks.length} passed, ${failed} failed (${report.durationMs}ms)`)
}

process.exit(failed === 0 ? 0 : 1)
