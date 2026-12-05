import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { PACKAGE_ROOT } from '../packages/shared/index.js'

const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8'))
if (pkg.private === true) {
  throw new Error('Root package.json must not set "private": true for DSH Market distribution')
}
const depStr = JSON.stringify(pkg.dependencies || {})
if (depStr.includes('workspace:')) {
  throw new Error('Root package.json must not contain workspace:* dependencies')
}

const outDir = resolve(PACKAGE_ROOT, '.tmp', 'release-pack')
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const packedNameRaw = execFileSync(
  npmCmd,
  ['pack', '--pack-destination', outDir],
  { cwd: PACKAGE_ROOT, encoding: 'utf8', shell: process.platform === 'win32' },
).trim()
const packedName = packedNameRaw.split(/\r?\n/).filter(Boolean).pop()
const tgzPath = join(outDir, packedName)
if (!existsSync(tgzPath)) {
  throw new Error(`Expected tarball missing: ${tgzPath}`)
}

// list by relative name from the output folder: GNU tar (Git Bash) reads `D:\…` as a remote host and fails
const entries = execFileSync('tar', ['-tf', packedName], { cwd: outDir, encoding: 'utf8' })
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter(Boolean)

const requiredEntries = [
  'package/index.js',
  'package/package.json',
  'package/cordis.patch.yml',
  'package/bin/dsh-video-mcp.mjs',
  'package/bin/dsh-video-cli.mjs',
  'package/SKILL.md',
  'package/AGENTS.md',
  'package/.mcp.json',
  'package/.claude-plugin/plugin.json',
  'package/docs/install.md',
  'package/packages/web-video-workbench/lib/client.js'.replace('web-video-workbench', 'dsh-web-video-workbench'),
  // war-room skins (棱镜实验室 default) + the shared native panel kit they all load
  'package/packages/dsh-web-video-workbench/lib/warroom/prism-lab.html',
  'package/packages/dsh-web-video-workbench/lib/warroom/nova-deck.html',
  'package/packages/dsh-web-video-workbench/lib/warroom/ink-loom.html',
  'package/packages/dsh-web-video-workbench/lib/warroom/kit.js',
  'package/packages/dsh-web-video-workbench/lib/warroom/kit.css',
  'package/packages/shared/fonts/NotoSansSC-VF.woff2',
  'package/scripts/tts-bridge.py',
  'package/scripts/tts-server.py',
  'package/scripts/install-tts-engine.mjs',
  'package/scripts/install-tts-engine.ps1',
  'package/start-workbench.vbs',
  'package/start-workbench.cmd',
  'package/stop-workbench.cmd',
  'package/packages/dsh-tool-media/cloud-media.js',
  'package/packages/dsh-tool-media/template-plaza.js',
  // v0.6.0 features: style presets, cover studio, plaza community (+ their web routes) and the user guide
  'package/packages/dsh-tool-media/style-presets.js',
  'package/packages/dsh-tool-media/cover-studio.js',
  'package/packages/dsh-tool-media/plaza-community.js',
  'package/packages/dsh-tool-media/plaza-privacy.js',
  'package/packages/dsh-web-video-workbench/lib/routes-cover.js',
  'package/packages/dsh-web-video-workbench/lib/routes-plaza.js',
  'package/docs/plaza-community.md',
  // figure kit (Node side + the TSX library copied into every Remotion project), cast ↔ character bank, visual
  // self-review (keyframes + review prompts), per-shot tool plan / audit, ambience beds and the delivery guards
  'package/packages/dsh-tool-media/figure-kit.js',
  'package/packages/dsh-tool-media/remotion-lib/figure-kit.tsx',
  'package/packages/dsh-tool-media/cast-bank-sync.js',
  'package/packages/dsh-tool-media/visual-review.js',
  'package/packages/dsh-tool-video-suite/scene-keyframes.js',
  'package/packages/dsh-tool-media/scene-tool-plan.js',
  'package/packages/dsh-tool-media/ambience-dsp.js',
  'package/packages/dsh-tool-video-suite/exposure-guard.js',
  'package/packages/dsh-tool-video-suite/true-peak-guard.js',
  // v0.7.0: 「我的动漫形象」 (library, free tier, engines, optional local model + its vendored inference code, the BYOK
  // cloud tier) and its web routes; the cost ledger of a run
  'package/packages/dsh-tool-avatar/anime-character.js',
  'package/packages/dsh-tool-avatar/anime-visemes.js',
  'package/packages/dsh-tool-avatar/anime-sprite.js',
  'package/packages/dsh-tool-avatar/anime-engines.js',
  'package/packages/dsh-tool-avatar/anime-local.js',
  'package/packages/dsh-tool-avatar/anime-installer.js',
  'package/packages/dsh-tool-avatar/anime-cloud.js',
  'package/packages/dsh-tool-avatar/ANIME-NOTICE.md',
  'package/scripts/avatar/tha3_render.py',
  'package/scripts/avatar/anime_stylize.py',
  'package/scripts/avatar/tha3/__init__.py',
  'package/scripts/avatar/tha3/LICENSE',
  'package/packages/dsh-web-video-workbench/lib/routes-anime.js',
  // v0.8.0: 长视频拆条 (clip finder, FFmpeg clip renderer, the job layer) and the caption fonts for FFmpeg (made on the
  // user's computer from the bundled WOFF2 fonts)
  'package/packages/dsh-tool-media/clip-factory.js',
  'package/packages/dsh-tool-media/clip-render.js',
  'package/packages/dsh-tool-media/short-clips.js',
  'package/packages/shared/caption-fonts.js',
  'package/packages/shared/woff2-decode.js',
  'package/packages/shared/font-instance.js',
  // Wave 1B + V1.0.0 Industrial: clean-room 8-step story studio, modular V1 prompts, contract validator & auto-repair, multi-era asset bank, timeline preflight, preview sandbox & /api/opc/* bridge
  'package/packages/dsh-tool-media/story-asset-bank.js',
  'package/packages/dsh-tool-media/story-prompt-templates.js',
  'package/packages/dsh-tool-media/story-contract-validator.js',
  'package/packages/dsh-tool-media/prompts/index.js',
  'package/packages/dsh-tool-media/prompts/common-rules.js',
  'package/packages/dsh-tool-media/prompts/track-wedding.js',
  'package/packages/dsh-tool-media/prompts/track-comic-drama.js',
  'package/packages/dsh-tool-media/prompts/track-music-mv.js',
  'package/packages/dsh-tool-media/prompts/track-urban-suspense.js',
  'package/packages/dsh-tool-media/prompts/model-routing.js',
  'package/packages/dsh-tool-media/prompts/script-craft.js',
  'package/packages/dsh-tool-media/prompts/step-schemas.js',
  'package/packages/dsh-tool-media/beat-analyzer.js',
  'package/packages/dsh-tool-media/timeline-preflight.js',
  'package/packages/dsh-tool-media/story-production-pipeline.js',
  'package/packages/dsh-web-video-workbench/lib/preview-capability.js',
  'package/packages/dsh-web-video-workbench/lib/routes-opc.js',
  // product name + dual copyright (禾杨视频工坊 · 禾杨智绘), imported by the shared core
  'package/packages/shared/brand.js',
  'package/LICENSE',
  'package/NOTICE',
  'package/README.md',
  'package/CHANGELOG.md',
]
for (const reqEntry of requiredEntries) {
  if (!entries.includes(reqEntry)) {
    throw new Error(`Missing required file in tarball: ${reqEntry}`)
  }
}

const forbiddenPatterns = [
  /^package\/\.env$/,
  /^package\/\.dsh-video-[^/]+\.json$/i,
  /^package\/node_modules\//,
  /^package\/\.dsh-home\//,
  /^package\/\.tmp\//,
  /\.mp4$/i,
  /\.wav$/i,
  /\/__pycache__\//,
  /\.pyc$/i,
  // downloaded model weights never ship (the user's computer downloads them from the authors)
  /\.(pt|pth|onnx|pb|safetensors|ckpt)$/i,
]
// The only media allowed in the bundle: the short 影核广场 sample clips (built-in templates, metadata-stripped)
const allowedMediaPatterns = [/^package\/templates\/cinepulse-hub\/[a-z0-9][a-z0-9_-]*\/preview\.mp4$/]
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024
for (const entry of entries) {
  if (allowedMediaPatterns.some((rx) => rx.test(entry))) {
    const local = join(PACKAGE_ROOT, entry.replace(/^package\//, ''))
    if (existsSync(local) && statSync(local).size > MAX_PREVIEW_BYTES) {
      throw new Error(`Template preview clip too large for the bundle (> 4 MB): ${entry}`)
    }
    continue
  }
  for (const rx of forbiddenPatterns) {
    if (rx.test(entry)) {
      throw new Error(`Forbidden runtime/secret file included in tarball: ${entry}`)
    }
  }
}

const sizeMb = (statSync(tgzPath).size / 1024 / 1024).toFixed(2)
console.log(JSON.stringify({ ok: true, name: pkg.name, version: pkg.version, tgzPath, sizeMb: Number(sizeMb), fileCount: entries.length }, null, 2))
