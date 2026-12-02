/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【Wave 1B · ADU-P1-03 纯数据渲染前时间线预检与 64-bit dHash 近重复聚类 (packages/dsh-tool-media/timeline-preflight.js)】
 * 设计铁律：
 * 1. 核心检测为 100% 纯函数，严禁修改工程、删素材或自动改时长；
 * 2. 全部时间阈值严格按项目真实 fps 换算，绝不写死 60fps；
 * 3. 首尾相接（a.endFrame === b.startFrame）绝不误报同轨重叠；
 * 4. 连续 scenes 模型默认不误报长间隙；近重复聚类仅输出 candidate 提示供人工确认。
 */

export const DEFAULT_PREFLIGHT_THRESHOLDS = Object.freeze({
  flashFrameMaxSec: 0.5,        // 短于 0.5 秒触发闪帧/超短镜头 warning
  longGapMinSec: 1.0,           // 超过 1.0 秒全空触发长间隙 warning（仅允许 gap 轨道）
  isolatedClipMaxSec: 0.75,     // 极短且前后皆有间隙触发孤立片段 warning
  isolatedGapMinSec: 0.1,
  rapidCutMaxSec: 0.9,          // 同轨连续 >=4 个短切点触发连续碎剪 warning
  rapidCutMinRun: 4,
  overlongClipMinSec: 15.0,     // 超过 15 秒触发超长片段 warning
  dhashMaxHamming: 2,           // 64-bit dHash 汉明距离 <= 2 聚为近重复 candidate
  maxDhashComparisons: 5000,    // 防止超长时间线 O(n^2) 失控
})

/**
 * 从 9x8 灰度像素数组（长度 >= 72，取值 0..255）计算标准 64-bit difference hash (BigInt)。
 * 每行 9 列比较相邻 8 对，共 8 行 × 8 位 = 64 位。
 * @param {ArrayLike<number>} gray9x8
 * @returns {bigint}
 */
export function computeDhash64FromGray9x8(gray9x8) {
  if (!gray9x8 || gray9x8.length < 72) {
    throw new Error('computeDhash64FromGray9x8 需要至少 72 字节的 9x8 灰度像素数据')
  }
  let hash = 0n
  let bit = 0n
  for (let row = 0; row < 8; row++) {
    const base = row * 9
    for (let col = 0; col < 8; col++) {
      if (Number(gray9x8[base + col]) > Number(gray9x8[base + col + 1])) {
        hash |= (1n << bit)
      }
      bit += 1n
    }
  }
  return hash
}

/** 计算两个 64-bit BigInt / 16位十六进制字符串 dHash 的汉明距离 */
export function hammingDistance64(a, b) {
  const ba = typeof a === 'bigint' ? a : BigInt('0x' + String(a || '0').replace(/^0x/i, ''))
  const bb = typeof b === 'bigint' ? b : BigInt('0x' + String(b || '0').replace(/^0x/i, ''))
  let diff = (ba ^ bb) & 0xffffffffffffffffn
  let count = 0
  while (diff > 0n) {
    diff &= (diff - 1n)
    count += 1
  }
  return count
}

/** 使用并查集将汉明距离 <= maxHamming 的候选镜聚类（受 maxComparisons 上限保护，仅出建议不自动删除） */
export function clusterNearDuplicateHashes(items, { maxHamming = 2, maxComparisons = 5000 } = {}) {
  const valid = (items || []).filter((it) => it && it.dhash !== undefined && it.dhash !== null && it.dhash !== '')
  const n = valid.length
  if (n < 2) return { clusters: [], comparisons: 0, truncated: false }

  const parent = Array.from({ length: n }, (_, i) => i)
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])))
  const union = (x, y) => {
    const rx = find(x)
    const ry = find(y)
    if (rx !== ry) parent[ry] = rx
  }

  let comparisons = 0
  let truncated = false
  const pairDistances = new Map()

  outer: for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (comparisons >= maxComparisons) {
        truncated = true
        break outer
      }
      comparisons += 1
      const dist = hammingDistance64(valid[i].dhash, valid[j].dhash)
      if (dist <= maxHamming) {
        union(i, j)
        pairDistances.set(`${i}:${j}`, dist)
      }
    }
  }

  const groups = new Map()
  for (let i = 0; i < n; i++) {
    const root = find(i)
    if (!groups.has(root)) groups.set(root, [])
    groups.get(root).push(i)
  }

  const clusters = []
  for (const idxs of groups.values()) {
    if (idxs.length >= 2) {
      clusters.push({
        clipIds: idxs.map((idx) => valid[idx].clipId),
        assetIds: [...new Set(idxs.map((idx) => valid[idx].assetId).filter(Boolean))],
        size: idxs.length,
        minHamming: Math.min(
          ...idxs.flatMap((a, p) =>
            idxs.slice(p + 1).map((b) => pairDistances.get(`${Math.min(a, b)}:${Math.max(a, b)}`) ?? maxHamming)
          )
        ),
      })
    }
  }

  return { clusters, comparisons, truncated }
}

/**
 * 纯函数时间线渲染前预检（按真实项目 fps 换算，支持连续 scenes 模型与多轨 timeline 模型）。
 * @param {object} timeline
 * @param {number} timeline.fps 项目真实帧率（严禁默认写死 60fps；未传则默认 30）
 * @param {number} [timeline.totalFrames] 项目总帧数上限
 * @param {boolean} [timeline.allowGaps=false] 是否为允许 gap 的自由多轨时间线（连续 scenes 为 false）
 * @param {Array<object>} timeline.clips 规范化片段列表 [{ id, trackId, startFrame, endFrame, assetId?, dhash? }]
 * @param {object} [thresholds] 可覆盖阈值
 */
export function runTimelinePreflight(timeline, thresholds = {}) {
  const fps = Number(timeline?.fps)
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`runTimelinePreflight 需要合法正数项目 fps，收到: ${timeline?.fps}`)
  }

  const cfg = { ...DEFAULT_PREFLIGHT_THRESHOLDS, ...(thresholds || {}) }
  const clips = Array.isArray(timeline?.clips) ? timeline.clips : []
  const allowGaps = Boolean(timeline?.allowGaps)
  const totalFrames = Number.isFinite(Number(timeline?.totalFrames)) ? Number(timeline.totalFrames) : null

  const secToFrames = (sec) => Math.round(sec * fps)
  const flashMaxFrames = Math.max(1, secToFrames(cfg.flashFrameMaxSec))
  const longGapMinFrames = Math.max(1, secToFrames(cfg.longGapMinSec))
  const isolatedMaxFrames = Math.max(1, secToFrames(cfg.isolatedClipMaxSec))
  const isolatedGapMinFrames = Math.max(1, secToFrames(cfg.isolatedGapMinSec))
  const rapidMaxFrames = Math.max(1, secToFrames(cfg.rapidCutMaxSec))
  const overlongMinFrames = Math.max(1, secToFrames(cfg.overlongClipMinSec))

  const issues = []

  // 按轨道分组并按起始帧稳定排序
  const byTrack = new Map()
  for (const raw of clips) {
    const clip = {
      id: String(raw.id || ''),
      trackId: String(raw.trackId || 'main'),
      startFrame: Number(raw.startFrame),
      endFrame: Number(raw.endFrame),
      assetId: raw.assetId || '',
      dhash: raw.dhash,
    }
    if (!byTrack.has(clip.trackId)) byTrack.set(clip.trackId, [])
    byTrack.get(clip.trackId).push(clip)
  }

  for (const [trackId, list] of byTrack.entries()) {
    list.sort((a, b) => a.startFrame - b.startFrame || a.endFrame - b.endFrame)

    let rapidRun = []
    const flushRapid = () => {
      if (rapidRun.length >= cfg.rapidCutMinRun) {
        issues.push({
          ruleId: 'rapid-cuts',
          severity: 'warning',
          trackId,
          clipIds: rapidRun.map((c) => c.id),
          startFrame: rapidRun[0].startFrame,
          endFrame: rapidRun[rapidRun.length - 1].endFrame,
          message: `轨道 ${trackId} 出现连续 ${rapidRun.length} 个极短碎剪镜头，请核对节奏`,
          evidence: { count: rapidRun.length, thresholdSec: cfg.rapidCutMaxSec, fps },
          repairCandidates: [],
        })
      }
      rapidRun = []
    }

    for (let i = 0; i < list.length; i++) {
      const cur = list[i]
      const dur = cur.endFrame - cur.startFrame

      // 1. 片段越界（硬 error，可阻断渲染）
      const outOfBounds =
        !Number.isFinite(cur.startFrame) ||
        !Number.isFinite(cur.endFrame) ||
        cur.startFrame < 0 ||
        dur <= 0 ||
        (totalFrames !== null && cur.endFrame > totalFrames)
      if (outOfBounds) {
        issues.push({
          ruleId: 'clip-out-of-bounds',
          severity: 'error',
          trackId,
          clipIds: [cur.id],
          startFrame: cur.startFrame,
          endFrame: cur.endFrame,
          message: `片段 ${cur.id} 起止帧越界或时长非法 (${cur.startFrame}..${cur.endFrame})`,
          evidence: { totalFrames, fps },
          repairCandidates: [],
        })
        flushRapid()
        continue
      }

      // 2. 闪帧/超短镜头
      if (dur < flashMaxFrames) {
        issues.push({
          ruleId: 'flash-frame',
          severity: 'warning',
          trackId,
          clipIds: [cur.id],
          startFrame: cur.startFrame,
          endFrame: cur.endFrame,
          message: `片段 ${cur.id} 仅 ${dur} 帧 (${(dur / fps).toFixed(2)}s)，短于 ${cfg.flashFrameMaxSec}s 闪帧阈值`,
          evidence: { durationFrames: dur, durationSec: +(dur / fps).toFixed(3), fps },
          repairCandidates: [],
        })
      }

      // 3. 超长片段
      if (dur > overlongMinFrames) {
        issues.push({
          ruleId: 'overlong-clip',
          severity: 'warning',
          trackId,
          clipIds: [cur.id],
          startFrame: cur.startFrame,
          endFrame: cur.endFrame,
          message: `片段 ${cur.id} 持续 ${(dur / fps).toFixed(2)}s，超过 ${cfg.overlongClipMinSec}s 静态拖沓提醒阈值`,
          evidence: { durationFrames: dur, durationSec: +(dur / fps).toFixed(3), fps },
          repairCandidates: [],
        })
      }

      // 4. 连续碎剪追踪
      if (dur <= rapidMaxFrames) {
        rapidRun.push(cur)
      } else {
        flushRapid()
      }

      // 5. 同轨真实重叠 & 长间隙（仅对比相邻排序片段）
      if (i > 0) {
        const prev = list[i - 1]
        if (cur.startFrame < prev.endFrame) {
          // 真正重叠：首尾相接 cur.startFrame === prev.endFrame 绝不误报！
          const overlapFrames = Math.min(prev.endFrame, cur.endFrame) - cur.startFrame
          issues.push({
            ruleId: 'track-overlap',
            severity: 'error',
            trackId,
            clipIds: [prev.id, cur.id],
            startFrame: cur.startFrame,
            endFrame: Math.min(prev.endFrame, cur.endFrame),
            message: `轨道 ${trackId} 片段 ${prev.id} 与 ${cur.id} 存在 ${overlapFrames} 帧真实重叠`,
            evidence: { overlapFrames, overlapSec: +(overlapFrames / fps).toFixed(3), fps },
            repairCandidates: [],
          })
        } else if (allowGaps) {
          const gapFrames = cur.startFrame - prev.endFrame
          if (gapFrames > longGapMinFrames) {
            issues.push({
              ruleId: 'long-gap',
              severity: 'warning',
              trackId,
              clipIds: [prev.id, cur.id],
              startFrame: prev.endFrame,
              endFrame: cur.startFrame,
              message: `轨道 ${trackId} 存在 ${(gapFrames / fps).toFixed(2)}s 空白长间隙`,
              evidence: { gapFrames, gapSec: +(gapFrames / fps).toFixed(3), fps },
              repairCandidates: [],
            })
          }
        }
      }

      // 6. 孤立片段（仅允许间隙的轨道，前后皆有空隙且自身极短）
      if (allowGaps && dur <= isolatedMaxFrames) {
        const prevGap = i > 0 ? cur.startFrame - list[i - 1].endFrame : cur.startFrame
        const nextGap = i + 1 < list.length ? list[i + 1].startFrame - cur.endFrame : (totalFrames !== null ? totalFrames - cur.endFrame : 0)
        if (prevGap >= isolatedGapMinFrames && nextGap >= isolatedGapMinFrames) {
          issues.push({
            ruleId: 'isolated-clip',
            severity: 'warning',
            trackId,
            clipIds: [cur.id],
            startFrame: cur.startFrame,
            endFrame: cur.endFrame,
            message: `片段 ${cur.id} 为前后悬空的极短孤立碎片`,
            evidence: { durationFrames: dur, prevGap, nextGap, fps },
            repairCandidates: [],
          })
        }
      }
    }

    flushRapid()
  }

  // 7. 跨镜 64-bit dHash 近重复候选聚类（只提示，不阻断、不自动删）
  const dhashRes = clusterNearDuplicateHashes(
    clips.map((c) => ({ clipId: String(c.id || ''), assetId: c.assetId || '', dhash: c.dhash })),
    { maxHamming: cfg.dhashMaxHamming, maxComparisons: cfg.maxDhashComparisons }
  )
  for (const cl of dhashRes.clusters) {
    issues.push({
      ruleId: 'near-duplicate-shots',
      severity: 'candidate',
      trackId: 'cross-track',
      clipIds: cl.clipIds,
      startFrame: null,
      endFrame: null,
      message: `检测到 ${cl.size} 个跨镜画面高度相似候选（dHash 汉明距 <= ${cfg.dhashMaxHamming}），请人工复核是否重复`,
      evidence: { minHamming: cl.minHamming, assetIds: cl.assetIds },
      repairCandidates: ['keep_best_and_review_others'],
    })
  }

  const errorCount = issues.filter((x) => x.severity === 'error').length
  const warningCount = issues.filter((x) => x.severity === 'warning').length
  const candidateCount = issues.filter((x) => x.severity === 'candidate').length

  return {
    ok: errorCount === 0,
    status: errorCount > 0 ? 'fail' : warningCount > 0 ? 'pass_with_warnings' : 'pass',
    fps,
    totalClips: clips.length,
    summary: { errorCount, warningCount, candidateCount },
    dhashStats: { comparisons: dhashRes.comparisons, truncated: dhashRes.truncated },
    issues,
  }
}
