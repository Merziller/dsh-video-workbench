/**
 * Copyright (c) 2026 绍兴市柯桥区禾杨智绘软件开发工作室 (Heyang Zhihui Software Studio) & Merziller.
 *
 * 【Wave 1B · 三类统一资产库：角色 CHR + 场景 SCN + 道具 PRP + 音色 AUD 与三世变体 (packages/dsh-tool-media/story-asset-bank.js)】
 * 100% 向下兼容既有 character-bank.js（不破坏旧 characters.json），
 * 专为 AI 婚礼微电影（新人正脸恒定 + 第一世古装/第二世民国/第三世现代变体）与漫剧/MV 制片打造。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readJsonSafe, withFileLockSync, writeJsonAtomic } from './safe-json-store.js'

export const STORY_ASSET_KINDS = Object.freeze(['CHR', 'SCN', 'PRP', 'AUD'])
const KIND_SET = new Set(STORY_ASSET_KINDS)

export function getStoryAssetBankPath(projectDir) {
  return join(resolve(projectDir), 'story-assets.json')
}

export function normalizeAssetCode(kind, rawCode) {
  const k = String(kind || 'CHR').toUpperCase()
  if (!KIND_SET.has(k)) {
    throw new Error(`非法资产类别: ${kind}（仅允许 CHR / SCN / PRP / AUD）`)
  }
  const clean = String(rawCode || '')
    .trim()
    .replace(/^@+/, '')
    .toUpperCase()
    .replace(/[^A-Z0-9_\u4e00-\u9fa5-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!clean) {
    throw new Error('资产编码不能为空')
  }
  return clean.startsWith(`${k}_`) ? `@${clean}` : `@${k}_${clean}`
}

function defaultBank() {
  return {
    version: 1,
    updatedAt: '',
    privacy: {
      isolatedPortraitDir: 'private-portraits',
      retentionDays: 14,
      deliveredAt: '',
      cleanupDueAt: '',
    },
    assets: [],
  }
}

export function readStoryAssetBank(projectDir) {
  const filePath = getStoryAssetBankPath(projectDir)
  const data = readJsonSafe(filePath, null)
  const base = defaultBank()
  if (!data || typeof data !== 'object') return base
  return {
    ...base,
    ...data,
    privacy: { ...base.privacy, ...(data.privacy || {}) },
    assets: Array.isArray(data.assets) ? data.assets : [],
  }
}

function mutateStoryBank(projectDir, mutator) {
  const dir = resolve(projectDir)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const filePath = getStoryAssetBankPath(dir)
  return withFileLockSync(`${filePath}.lock`, () => {
    const bank = readStoryAssetBank(dir)
    const out = mutator(bank)
    bank.updatedAt = new Date().toISOString()
    writeJsonAtomic(filePath, bank)
    return out
  })
}

/**
 * 新增或更新一条统一资产（支持角色三世多时期变体共享同一 identityGroupId 与新人原图池）。
 */
export function upsertStoryAsset(projectDir, input) {
  const kind = String(input?.kind || 'CHR').toUpperCase()
  const code = normalizeAssetCode(kind, input?.code || input?.name)
  const id = input?.id || `${kind.toLowerCase()}-${createHash('sha1').update(code).digest('hex').slice(0, 10)}`

  return mutateStoryBank(projectDir, (bank) => {
    const idx = bank.assets.findIndex((a) => a.code === code || a.id === id)
    const prev = idx >= 0 ? bank.assets[idx] : null
    const merged = {
      id: prev?.id || id,
      kind,
      code,
      name: String(input?.name || prev?.name || code.replace(/^@/, '')).trim(),
      aliases: [...new Set([...(prev?.aliases || []), ...(input?.aliases || [])].map((s) => String(s).trim()).filter(Boolean))],
      identityGroupId: String(input?.identityGroupId ?? prev?.identityGroupId ?? '').trim(),
      eraTag: String(input?.eraTag ?? prev?.eraTag ?? '').trim(), // 如 V1_ANCIENT / V2_REPUBLIC / V3_MODERN
      description: String(input?.description ?? prev?.description ?? '').trim(),
      styleNotes: String(input?.styleNotes ?? prev?.styleNotes ?? '').trim(),
      refPhotos: [...new Set([...(prev?.refPhotos || []), ...(input?.refPhotos || [])].filter(Boolean))],
      lockedPrimaryImage: String(input?.lockedPrimaryImage ?? prev?.lockedPrimaryImage ?? '').trim(),
      customerLocked: Boolean(input?.customerLocked ?? prev?.customerLocked ?? false),
      voicePreset: String(input?.voicePreset ?? prev?.voicePreset ?? '').trim(),
      updatedAt: new Date().toISOString(),
    }
    if (idx >= 0) bank.assets[idx] = merged
    else bank.assets.push(merged)
    return merged
  })
}

/**
 * 批量从 AI 提取的纯 JSON 资产清单入库（自动去重、规范化 @CHR/@SCN/@PRP/@AUD 编码）。
 */
export function importExtractedAssets(projectDir, extractedList = []) {
  const added = []
  for (const item of extractedList || []) {
    if (!item || (!item.code && !item.name)) continue
    added.push(upsertStoryAsset(projectDir, item))
  }
  return { count: added.length, assets: added }
}

/**
 * 解析提示词或分镜稿中的 @CHR/@SCN/@PRP/@AUD（及别名）引用，
 * 自动聚合对应锁定主图、以及同 identityGroupId 下新人正脸参考图（保证三世人脸高度一致！）。
 */
export function resolveStoryPromptAssets(projectDir, text) {
  const bank = readStoryAssetBank(projectDir)
  const raw = String(text || '')
  const matched = []
  const seenIds = new Set()

  // 1. 显式 @标签 精确匹配
  const tagRe = /@([A-Za-z0-9_\u4e00-\u9fa5-]+)/g
  let m
  while ((m = tagRe.exec(raw)) !== null) {
    const token = '@' + m[1].toUpperCase()
    const rawAlias = m[1].toLowerCase()
    const hit = bank.assets.find(
      (a) =>
        a.code.toUpperCase() === token ||
        a.name.toLowerCase() === rawAlias ||
        (a.aliases || []).some((al) => al.toLowerCase() === rawAlias)
    )
    if (hit && !seenIds.has(hit.id)) {
      seenIds.add(hit.id)
      matched.push(hit)
    }
  }

  // 2. 合并主图与同 identityGroupId 新人参考图（优先锁定主图，再附基础身份正脸照）
  const refImages = []
  const missingIdentityRefs = []
  for (const a of matched) {
    if (a.lockedPrimaryImage) refImages.push(a.lockedPrimaryImage)
    for (const rp of a.refPhotos || []) refImages.push(rp)
    if (a.identityGroupId) {
      const siblings = bank.assets.filter((x) => x.identityGroupId === a.identityGroupId && x.id !== a.id)
      for (const s of siblings) {
        for (const rp of s.refPhotos || []) refImages.push(rp)
      }
    }
    if (a.kind === 'CHR' && !a.lockedPrimaryImage && (!a.refPhotos || a.refPhotos.length === 0)) {
      missingIdentityRefs.push(a.code)
    }
  }

  return {
    matchedAssets: matched,
    referenceImages: [...new Set(refImages)],
    missingIdentityRefs,
    contextSummary: matched
      .map((a) => `${a.code} (${a.name}${a.eraTag ? `·${a.eraTag}` : ''}): ${a.description}`)
      .join('\n'),
  }
}

/** 标记婚礼订单交付时间并推算新人肖像原图清理提醒截止日（保护客户隐私） */
export function markOrderDeliveredForPrivacyCleanup(projectDir, { retentionDays = 14, deliveredAt = new Date().toISOString() } = {}) {
  const dueMs = new Date(deliveredAt).getTime() + Math.max(1, Number(retentionDays || 14)) * 86400 * 1000
  const cleanupDueAt = new Date(dueMs).toISOString()
  return mutateStoryBank(projectDir, (bank) => {
    bank.privacy.retentionDays = Math.max(1, Number(retentionDays || 14))
    bank.privacy.deliveredAt = deliveredAt
    bank.privacy.cleanupDueAt = cleanupDueAt
    return { ...bank.privacy }
  })
}

export function checkPortraitCleanupDue(projectDir, nowMs = Date.now()) {
  const bank = readStoryAssetBank(projectDir)
  const dueIso = bank.privacy?.cleanupDueAt
  if (!dueIso) return { due: false, cleanupDueAt: '' }
  return {
    due: nowMs >= new Date(dueIso).getTime(),
    cleanupDueAt: dueIso,
    isolatedPortraitDir: bank.privacy.isolatedPortraitDir,
  }
}
