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
export const VOICE_CASTING_EMOTIONS = Object.freeze(['neutral', 'tender', 'sorrow', 'joy', 'intense', 'whisper'])
const KIND_SET = new Set(STORY_ASSET_KINDS)
const EMOTION_SET = new Set(VOICE_CASTING_EMOTIONS)

export function normalizeVoiceCastingEmotion(raw = 'neutral') {
  const s = String(raw || 'neutral').trim().toLowerCase()
  if (EMOTION_SET.has(s)) return s
  const zhMap = {
    平静: 'neutral',
    温柔: 'tender',
    温和: 'tender',
    深情: 'tender',
    伤心: 'sorrow',
    悲壮: 'sorrow',
    高兴: 'joy',
    开心: 'joy',
    喜悦: 'joy',
    激昂: 'intense',
    高燃: 'intense',
    热血: 'intense',
    生气: 'intense',
    悬念: 'whisper',
    悬念低沉: 'whisper',
    耳语: 'whisper',
    轻语: 'whisper',
  }
  return zhMap[String(raw || '').trim()] || 'neutral'
}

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
    voiceCasting: [],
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
    voiceCasting: Array.isArray(data.voiceCasting) ? data.voiceCasting : [],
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
    const rawEmoAlpha = input?.defaultEmoAlpha ?? input?.emoAlpha ?? prev?.defaultEmoAlpha
    const emoAlphaNum = Number(rawEmoAlpha)
    const defaultEmoAlpha = Number.isFinite(emoAlphaNum) ? Number(Math.max(0.2, Math.min(1.0, emoAlphaNum)).toFixed(2)) : 0.7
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
      visualDna: input?.visualDna && typeof input.visualDna === 'object' ? { ...(prev?.visualDna || {}), ...input.visualDna } : (prev?.visualDna || null),
      refPhotos: [...new Set([...(prev?.refPhotos || []), ...(input?.refPhotos || [])].filter(Boolean))],
      lockedPrimaryImage: String(input?.lockedPrimaryImage ?? prev?.lockedPrimaryImage ?? '').trim(),
      customerLocked: Boolean(input?.customerLocked ?? prev?.customerLocked ?? false),
      voicePreset: String(input?.voicePreset ?? prev?.voicePreset ?? '').trim(),
      // 角色声纹锁定合同扩展字段（AUD 资产与 CHR 绑定通用，100% 向下兼容）
      speakerRole: String(input?.speakerRole ?? prev?.speakerRole ?? '').trim(),
      engine: String(input?.engine ?? prev?.engine ?? (kind === 'AUD' ? 'indextts25' : '')).trim(),
      voiceId: String(input?.voiceId ?? prev?.voiceId ?? '').trim(),
      voiceRefAudio: String(input?.voiceRefAudio ?? prev?.voiceRefAudio ?? '').trim(),
      defaultEmotion: normalizeVoiceCastingEmotion(input?.defaultEmotion ?? input?.emotion ?? prev?.defaultEmotion ?? 'neutral'),
      defaultEmoAlpha,
      defaultEmoRefAudio: String(input?.defaultEmoRefAudio ?? input?.emoRefAudio ?? prev?.defaultEmoRefAudio ?? '').trim(),
      linkedCharacterCodes: [...new Set([...(prev?.linkedCharacterCodes || []), ...(input?.linkedCharacterCodes || [])].map((s) => String(s).trim().toUpperCase()).filter(Boolean))],
      updatedAt: new Date().toISOString(),
    }
    if (idx >= 0) bank.assets[idx] = merged
    else bank.assets.push(merged)
    // 若为 AUD 资产且携带了声纹锁定字段，同步镜像到 bank.voiceCasting 合同表
    if (kind === 'AUD' && (merged.voiceRefAudio || merged.voiceId || merged.speakerRole)) {
      const castIdx = bank.voiceCasting.findIndex((c) => c.code === merged.code)
      const castEntry = {
        code: merged.code,
        name: merged.name,
        speakerRole: merged.speakerRole || (merged.code.includes('NARRAT') ? 'narrator' : 'character'),
        engine: merged.engine || 'indextts25',
        voiceId: merged.voiceId,
        voiceRefAudio: merged.voiceRefAudio,
        defaultEmotion: merged.defaultEmotion,
        defaultEmoAlpha: merged.defaultEmoAlpha,
        defaultEmoRefAudio: merged.defaultEmoRefAudio,
        linkedCharacterCodes: merged.linkedCharacterCodes,
        identityGroupId: merged.identityGroupId,
        locked: Boolean(merged.voiceRefAudio || merged.voiceId),
        updatedAt: merged.updatedAt,
      }
      if (castIdx >= 0) bank.voiceCasting[castIdx] = castEntry
      else bank.voiceCasting.push(castEntry)
    }
    return merged
  })
}

/**
 * 写入或更新角色音色锁定合同 (`voiceCasting`)，并自动双向同步为 `@AUD_*` 资产。
 * 保证每个角色/旁白（`@AUD_NARRATOR` / `@AUD_GROOM` / `@AUD_BRIDE` 等）全片唯一锁定
 * `voiceRefAudio` / `voiceId` 与 `engine`，杜绝跨镜头变声串音。
 */
export function upsertVoiceCasting(projectDir, entry = {}) {
  const rawCode = entry.code || entry.speakerAssetRef || entry.speakerRole || entry.name || 'NARRATOR'
  const code = normalizeAssetCode('AUD', rawCode)
  const mergedAsset = upsertStoryAsset(projectDir, {
    kind: 'AUD',
    code,
    name: String(entry.name || code.replace(/^@AUD_/, '')).trim(),
    aliases: Array.isArray(entry.aliases) ? entry.aliases : [],
    identityGroupId: String(entry.identityGroupId || '').trim(),
    description: String(entry.description || `${entry.name || code} 锁定声纹配置 (${entry.engine || 'indextts25'})`).trim(),
    speakerRole: String(entry.speakerRole || (code.includes('NARRAT') ? 'narrator' : 'character')).trim(),
    engine: String(entry.engine || 'indextts25').trim(),
    voiceId: String(entry.voiceId || '').trim(),
    voiceRefAudio: String(entry.voiceRefAudio || '').trim(),
    defaultEmotion: normalizeVoiceCastingEmotion(entry.defaultEmotion || entry.emotion || 'neutral'),
    defaultEmoAlpha: entry.defaultEmoAlpha ?? entry.emoAlpha ?? 0.7,
    defaultEmoRefAudio: String(entry.defaultEmoRefAudio || entry.emoRefAudio || '').trim(),
    linkedCharacterCodes: Array.isArray(entry.linkedCharacterCodes) ? entry.linkedCharacterCodes : [],
  })
  return {
    code: mergedAsset.code,
    name: mergedAsset.name,
    speakerRole: mergedAsset.speakerRole,
    engine: mergedAsset.engine || 'indextts25',
    voiceId: mergedAsset.voiceId,
    voiceRefAudio: mergedAsset.voiceRefAudio,
    defaultEmotion: mergedAsset.defaultEmotion,
    defaultEmoAlpha: mergedAsset.defaultEmoAlpha,
    defaultEmoRefAudio: mergedAsset.defaultEmoRefAudio,
    linkedCharacterCodes: mergedAsset.linkedCharacterCodes,
    identityGroupId: mergedAsset.identityGroupId,
    locked: Boolean(mergedAsset.voiceRefAudio || mergedAsset.voiceId),
  }
}

/**
 * 读取全片角色声纹锁定合同表（合并 `bank.voiceCasting` 与所有 `AUD` 资产），
 * 支持按 `@AUD_*`、`speakerRole`、`@CHR_*` 或 `identityGroupId` 快速解析。
 */
export function resolveVoiceCastingMap(projectDir) {
  const bank = readStoryAssetBank(projectDir)
  const byCode = new Map()
  const byRole = new Map()
  const byCharacter = new Map()
  const byIdentityGroup = new Map()

  const register = (c) => {
    if (!c || !c.code) return
    const code = String(c.code).toUpperCase()
    const item = {
      code,
      name: String(c.name || code),
      speakerRole: String(c.speakerRole || '').trim().toLowerCase(),
      engine: String(c.engine || 'indextts25').trim(),
      voiceId: String(c.voiceId || '').trim(),
      voiceRefAudio: String(c.voiceRefAudio || '').trim(),
      defaultEmotion: normalizeVoiceCastingEmotion(c.defaultEmotion || 'neutral'),
      defaultEmoAlpha: Number.isFinite(Number(c.defaultEmoAlpha)) ? Number(c.defaultEmoAlpha) : 0.7,
      defaultEmoRefAudio: String(c.defaultEmoRefAudio || '').trim(),
      linkedCharacterCodes: Array.isArray(c.linkedCharacterCodes) ? c.linkedCharacterCodes.map((x) => String(x).toUpperCase()) : [],
      identityGroupId: String(c.identityGroupId || '').trim(),
      locked: Boolean(String(c.voiceRefAudio || '').trim() || String(c.voiceId || '').trim()),
    }
    byCode.set(code, item)
    if (item.speakerRole) byRole.set(item.speakerRole, item)
    if (item.identityGroupId) byIdentityGroup.set(item.identityGroupId, item)
    for (const chr of item.linkedCharacterCodes) byCharacter.set(chr, item)
  }

  for (const a of bank.assets.filter((x) => x.kind === 'AUD')) register(a)
  for (const c of bank.voiceCasting || []) register(c)

  const list = Array.from(byCode.values())
  return {
    list,
    byCode,
    byRole,
    byCharacter,
    byIdentityGroup,
    lockedCount: list.filter((x) => x.locked).length,
    unboundCodes: list.filter((x) => !x.locked).map((x) => x.code),
  }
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

  // 2. 按「角色定妆主图+同 identityGroupId 正脸池 → 场景锁定主图 → 核心道具锁定主图」顺序聚合强一致参考图
  const groupedReferenceImages = { characters: [], scenes: [], props: [] }
  const identityGroupIds = new Set()
  const missingIdentityRefs = []
  const ordered = [
    ...matched.filter((a) => a.kind === 'CHR'),
    ...matched.filter((a) => a.kind === 'SCN'),
    ...matched.filter((a) => a.kind === 'PRP'),
    ...matched.filter((a) => a.kind === 'AUD'),
  ]
  for (const a of ordered) {
    const bucket = a.kind === 'CHR' ? groupedReferenceImages.characters : a.kind === 'SCN' ? groupedReferenceImages.scenes : a.kind === 'PRP' ? groupedReferenceImages.props : null
    if (bucket) {
      if (a.lockedPrimaryImage) bucket.push(a.lockedPrimaryImage)
      for (const rp of a.refPhotos || []) bucket.push(rp)
    }
    if (a.identityGroupId) {
      identityGroupIds.add(a.identityGroupId)
      const siblings = bank.assets.filter((x) => x.identityGroupId === a.identityGroupId && x.id !== a.id)
      for (const s of siblings) {
        if (bucket) {
          if (s.lockedPrimaryImage && a.kind === 'CHR') bucket.push(s.lockedPrimaryImage)
          for (const rp of s.refPhotos || []) bucket.push(rp)
        }
      }
    }
    if (a.kind === 'CHR' && !a.lockedPrimaryImage && (!a.refPhotos || a.refPhotos.length === 0)) {
      missingIdentityRefs.push(a.code)
    }
  }
  groupedReferenceImages.characters = [...new Set(groupedReferenceImages.characters)]
  groupedReferenceImages.scenes = [...new Set(groupedReferenceImages.scenes)]
  groupedReferenceImages.props = [...new Set(groupedReferenceImages.props)]
  const refImages = [
    ...groupedReferenceImages.characters,
    ...groupedReferenceImages.scenes,
    ...groupedReferenceImages.props,
  ]

  const visualDnaLines = ordered
    .filter((a) => a.kind !== 'AUD')
    .map((a) => {
      const dnaParts = []
      if (a.visualDna && typeof a.visualDna === 'object') {
        for (const [k, v] of Object.entries(a.visualDna)) {
          if (v) dnaParts.push(`${k}=${v}`)
        }
      }
      return `[LOCK ${a.code}${a.identityGroupId ? `#${a.identityGroupId}` : ''}] ${a.name}${a.eraTag ? `(${a.eraTag})` : ''}: ${a.description}${dnaParts.length ? ` | DNA: ${dnaParts.join('; ')}` : ''}`
    })

  return {
    matchedAssets: matched,
    referenceImages: [...new Set(refImages)],
    groupedReferenceImages,
    identityGroupIds: Array.from(identityGroupIds),
    missingIdentityRefs,
    visualDnaSummary: visualDnaLines.join('\n'),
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
