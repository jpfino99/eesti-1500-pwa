/**
 * Eesti 1500 PWA — Versioned LocalStorage Persistence, Auto-Migration & JSON Backup
 * Attached to window.EestiStorage.
 */
(function (global) {
  'use strict';

  const SCHEMA_VERSION = 2;
  const STORAGE_KEY = 'eesti_1500_pwa_v2';
  const LEGACY_KEYS = [
    'eesti_1500_pro_v1',
    'eesti_1500_trainer_v1',
    'eesti_200_trainer_v2'
  ];

  function createDefaultData() {
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      srs: {},
      stats: {
        xp: 0,
        streakDays: 0,
        bestStreak: 0,
        lastStudyDate: '',
        dailyReviews: 0,
        dailyNewStudied: 0,
        dailyDate: '',
        dailyGoal: 25,
        totalReviews: 0
      },
      settings: {
        theme: 'auto', // 'auto' | 'light' | 'dark'
        speechRate: 0.85, // 0.7 | 0.85 | 1.0
        audioMode: 'auto', // 'auto' | 'pulse'
        autoPlayOnFlip: true,
        showXray: true,
        fcReverse: false,
        fcDeckMode: 'due', // 'due' | 'all' | 'new'
        dailyNewLimit: 20
      }
    };
  }

  function sanitizeSpeed(rate) {
    if (typeof rate !== 'number' || !Number.isFinite(rate)) return 0.85;
    if (rate <= 0.75) return 0.7;
    if (rate >= 0.95) return 1.0;
    return 0.85;
  }

  /**
   * Migrate v1 or v2 payloads safely into the current schemaVersion = 2 structure.
   */
  function migratePayload(raw, validIdSet) {
    const SRS = global.EestiSRS;
    const base = createDefaultData();
    if (!raw || typeof raw !== 'object') return base;

    const hasValidSet = validIdSet instanceof Set && validIdSet.size > 0;
    const isIdValid = (id) => {
      const num = Number(id);
      if (!Number.isInteger(num)) return false;
      return !hasValidSet || validIdSet.has(num);
    };

    // 1. Migrate SRS map
    if (raw.srs && typeof raw.srs === 'object') {
      Object.keys(raw.srs).forEach((key) => {
        if (!isIdValid(key)) return;
        const id = Number(key);
        base.srs[id] = SRS.normalizeRecord(raw.srs[key]);
      });
    }

    // 2. Migrate legacy masteredIds array if present (without overwriting stronger SRS records)
    if (Array.isArray(raw.masteredIds)) {
      const today = SRS.todayDateKey();
      raw.masteredIds.forEach((rawId) => {
        if (!isIdValid(rawId)) return;
        const id = Number(rawId);
        if (!base.srs[id] || !SRS.isCardMastered(base.srs[id])) {
          base.srs[id] = SRS.markMasteredRecord(base.srs[id], today);
        }
      });
    }

    // 3. Stats (support nested v2 stats or flat v1 fields)
    const srcStats = raw.stats && typeof raw.stats === 'object' ? raw.stats : raw;
    if (typeof srcStats.xp === 'number' && Number.isFinite(srcStats.xp)) {
      base.stats.xp = Math.max(0, Math.floor(srcStats.xp));
    }
    if (typeof srcStats.streakDays === 'number' && Number.isFinite(srcStats.streakDays)) {
      base.stats.streakDays = Math.max(0, Math.floor(srcStats.streakDays));
    }
    if (typeof srcStats.bestStreak === 'number' && Number.isFinite(srcStats.bestStreak)) {
      base.stats.bestStreak = Math.max(base.stats.streakDays, Math.floor(srcStats.bestStreak));
    } else {
      base.stats.bestStreak = base.stats.streakDays;
    }

    const dailyRev = typeof srcStats.dailyReviews === 'number'
      ? srcStats.dailyReviews
      : typeof srcStats.dailyCount === 'number'
        ? srcStats.dailyCount
        : 0;
    base.stats.dailyReviews = Math.max(0, Math.floor(dailyRev));
    if (typeof srcStats.dailyNewStudied === 'number' && Number.isFinite(srcStats.dailyNewStudied)) {
      base.stats.dailyNewStudied = Math.max(0, Math.floor(srcStats.dailyNewStudied));
    }

    if (typeof srcStats.dailyDate === 'string') {
      base.stats.dailyDate = srcStats.dailyDate;
    }
    if (typeof srcStats.lastStudyDate === 'string') {
      base.stats.lastStudyDate = srcStats.lastStudyDate;
    } else if (base.stats.dailyDate && base.stats.dailyReviews > 0) {
      base.stats.lastStudyDate = base.stats.dailyDate;
    }

    if (typeof srcStats.dailyGoal === 'number' && srcStats.dailyGoal >= 5 && srcStats.dailyGoal <= 200) {
      base.stats.dailyGoal = Math.round(srcStats.dailyGoal);
    }
    if (typeof srcStats.totalReviews === 'number' && Number.isFinite(srcStats.totalReviews)) {
      base.stats.totalReviews = Math.max(0, Math.floor(srcStats.totalReviews));
    } else {
      base.stats.totalReviews = Object.keys(base.srs).length;
    }

    // 4. Settings (support nested v2 settings or flat v1 fields)
    const srcSet = raw.settings && typeof raw.settings === 'object' ? raw.settings : raw;
    if (srcSet.theme === 'light' || srcSet.theme === 'dark' || srcSet.theme === 'auto') {
      base.settings.theme = srcSet.theme;
    }
    base.settings.speechRate = sanitizeSpeed(srcSet.speechRate);
    if (srcSet.audioMode === 'auto' || srcSet.audioMode === 'pulse') {
      base.settings.audioMode = srcSet.audioMode;
    }
    if (typeof srcSet.autoPlayOnFlip === 'boolean') base.settings.autoPlayOnFlip = srcSet.autoPlayOnFlip;
    if (typeof srcSet.showXray === 'boolean') base.settings.showXray = srcSet.showXray;
    if (typeof srcSet.fcReverse === 'boolean') base.settings.fcReverse = srcSet.fcReverse;
    if (srcSet.fcDeckMode === 'due' || srcSet.fcDeckMode === 'all' || srcSet.fcDeckMode === 'new') {
      base.settings.fcDeckMode = srcSet.fcDeckMode;
    }
    if (typeof srcSet.dailyNewLimit === 'number' && srcSet.dailyNewLimit >= 5 && srcSet.dailyNewLimit <= 100) {
      base.settings.dailyNewLimit = Math.round(srcSet.dailyNewLimit);
    }

    // 5. Roll over daily counter & streak if day changed
    const today = SRS.todayDateKey();
    const yesterday = SRS.yesterdayDateKey();
    if (base.stats.dailyDate && base.stats.dailyDate !== today) {
      if (base.stats.lastStudyDate !== yesterday && base.stats.lastStudyDate !== today) {
        base.stats.streakDays = 0;
      }
      base.stats.dailyReviews = 0;
      base.stats.dailyNewStudied = 0;
      base.stats.dailyDate = today;
    }

    return base;
  }

  function load(validIdSet) {
    try {
      if (!global.localStorage) return createDefaultData();

      let rawStr = global.localStorage.getItem(STORAGE_KEY);
      let migratedFromLegacy = false;

      if (!rawStr) {
        for (let i = 0; i < LEGACY_KEYS.length; i++) {
          const legacyStr = global.localStorage.getItem(LEGACY_KEYS[i]);
          if (legacyStr) {
            rawStr = legacyStr;
            migratedFromLegacy = true;
            break;
          }
        }
      }

      if (!rawStr) return createDefaultData();
      const parsed = JSON.parse(rawStr);
      const data = migratePayload(parsed, validIdSet);

      if (migratedFromLegacy) {
        save(data);
      }
      return data;
    } catch (err) {
      return createDefaultData();
    }
  }

  function save(data) {
    try {
      if (!global.localStorage) return false;
      const payload = {
        schemaVersion: SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
        srs: data.srs || {},
        stats: data.stats || createDefaultData().stats,
        settings: data.settings || createDefaultData().settings
      };
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch (err) {
      return false;
    }
  }

  function clear() {
    try {
      if (global.localStorage) {
        global.localStorage.removeItem(STORAGE_KEY);
      }
    } catch (err) {
      // Ignore restricted storage environments
    }
    return createDefaultData();
  }

  function exportBackupJSON(data) {
    const payload = {
      app: 'eesti-1500-pwa',
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      srs: data.srs || {},
      stats: data.stats || {},
      settings: data.settings || {}
    };
    return JSON.stringify(payload, null, 2);
  }

  function parseImportJSON(jsonText, validIdSet) {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Backup file must contain a JSON object.' };
      }
      const hasKnownFields = Boolean(parsed.srs || parsed.masteredIds || parsed.stats || parsed.settings || typeof parsed.xp === 'number');
      if (!hasKnownFields) {
        return { ok: false, error: 'Unrecognized backup format. Expected Eesti 1500 JSON backup.' };
      }
      const migrated = migratePayload(parsed, validIdSet);
      const trackedCards = Object.keys(migrated.srs).length;
      return {
        ok: true,
        data: migrated,
        summary: `Restored ${trackedCards} tracked cards, ${migrated.stats.streakDays}d streak, and ${migrated.stats.xp} XP.`
      };
    } catch (err) {
      return { ok: false, error: 'Invalid JSON file. Please choose a valid backup file.' };
    }
  }

  global.EestiStorage = Object.freeze({
    SCHEMA_VERSION,
    STORAGE_KEY,
    createDefaultData,
    load,
    save,
    clear,
    exportBackupJSON,
    parseImportJSON
  });
})(window);
