/**
 * Eesti 1500 PWA — SM-2 Spaced Repetition Engine & Estonian Linguistic Helpers
 * Pure, framework-free module attached to window.EestiSRS.
 */
(function (global) {
  'use strict';

  const DAY_MS = 24 * 60 * 60 * 1000;
  const MIN_EASE = 1.3;
  const MAX_EASE = 3.0;
  const DEFAULT_EASE = 2.5;

  const A1_CATS = new Set([
    'Greetings & Basics',
    'Food & Dining',
    'Time & Numbers',
    'Family & Friends'
  ]);
  const B1_CATS = new Set([
    'Emotions & Opinions',
    'Work & Hobbies',
    'Culture & Everyday Talk',
    'Health & Emergencies'
  ]);

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /**
   * Local calendar date key in YYYY-MM-DD format so reviews roll over at local midnight.
   */
  function todayDateKey(date) {
    const d = date instanceof Date ? date : new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseDateKey(dateKey) {
    if (typeof dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return null;
    }
    const parts = dateKey.split('-').map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function addDaysToKey(dateKey, days) {
    const base = parseDateKey(dateKey) || new Date();
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + Math.round(days));
    return todayDateKey(next);
  }

  function yesterdayDateKey(date) {
    const d = date instanceof Date ? date : new Date();
    return addDaysToKey(todayDateKey(d), -1);
  }

  function daysBetween(fromKey, toKey) {
    const a = parseDateKey(fromKey);
    const b = parseDateKey(toKey);
    if (!a || !b) return 0;
    const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utcB - utcA) / DAY_MS);
  }

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function createDefaultRecord() {
    return {
      interval: 0,
      easeFactor: DEFAULT_EASE,
      nextReviewDate: null,
      repetitions: 0,
      lapses: 0,
      lastReviewed: null
    };
  }

  /**
   * Normalize both v2 records and legacy v1 records ({ ease, reps, dueAt }).
   */
  function normalizeRecord(raw) {
    if (!raw || typeof raw !== 'object') return createDefaultRecord();

    const interval = typeof raw.interval === 'number' && Number.isFinite(raw.interval)
      ? Math.max(0, Math.round(raw.interval))
      : 0;

    const rawEase = typeof raw.easeFactor === 'number'
      ? raw.easeFactor
      : typeof raw.ease === 'number'
        ? raw.ease
        : DEFAULT_EASE;
    const easeFactor = round2(Math.min(MAX_EASE, Math.max(MIN_EASE, rawEase)));

    const rawReps = typeof raw.repetitions === 'number'
      ? raw.repetitions
      : typeof raw.reps === 'number'
        ? raw.reps
        : 0;
    const repetitions = Math.max(0, Math.floor(rawReps));

    const lapses = typeof raw.lapses === 'number' && Number.isFinite(raw.lapses)
      ? Math.max(0, Math.floor(raw.lapses))
      : 0;

    let nextReviewDate = null;
    if (typeof raw.nextReviewDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.nextReviewDate)) {
      nextReviewDate = raw.nextReviewDate;
    } else if (typeof raw.dueAt === 'number' && raw.dueAt > 0) {
      nextReviewDate = todayDateKey(new Date(raw.dueAt));
    }

    const lastReviewed = typeof raw.lastReviewed === 'string'
      ? raw.lastReviewed
      : (repetitions > 0 || lapses > 0 || nextReviewDate)
        ? new Date().toISOString()
        : null;

    return {
      interval,
      easeFactor,
      nextReviewDate,
      repetitions,
      lapses,
      lastReviewed
    };
  }

  /**
   * SM-2 Spaced Repetition Update
   * Ratings map to SM-2 quality grades:
   *   again -> q = 1 (lapse, reset repetitions, re-queue in session)
   *   hard  -> q = 3 (slight ease reduction, conservative interval)
   *   good  -> q = 4 (standard SM-2 progression: 1d -> 6d -> interval * EF)
   *   easy  -> q = 5 (ease boost, accelerated interval)
   */
  function calculateNextReview(existingRecord, rating, todayKey) {
    const today = todayKey || todayDateKey();
    const cur = normalizeRecord(existingRecord);
    const next = { ...cur, lastReviewed: new Date().toISOString() };

    if (rating === 'again') {
      next.repetitions = 0;
      next.interval = 0;
      next.lapses = cur.lapses + 1;
      next.easeFactor = round2(Math.max(MIN_EASE, cur.easeFactor - 0.20));
      next.nextReviewDate = today;
      return next;
    }

    if (rating === 'hard') {
      next.easeFactor = round2(Math.max(MIN_EASE, cur.easeFactor - 0.14));
      if (cur.repetitions === 0) {
        next.interval = 1;
      } else {
        next.interval = Math.max(1, Math.round(cur.interval * 1.2));
      }
      next.repetitions = cur.repetitions + 1;
      next.nextReviewDate = addDaysToKey(today, next.interval);
      return next;
    }

    if (rating === 'easy') {
      next.easeFactor = round2(Math.min(MAX_EASE, cur.easeFactor + 0.10));
      if (cur.repetitions === 0) {
        next.interval = 4;
      } else if (cur.repetitions === 1) {
        next.interval = 8;
      } else {
        next.interval = Math.max(cur.interval + 2, Math.round(cur.interval * next.easeFactor * 1.3));
      }
      next.repetitions = cur.repetitions + 1;
      next.nextReviewDate = addDaysToKey(today, next.interval);
      return next;
    }

    // Default: 'good' (q = 4)
    if (cur.repetitions === 0) {
      next.interval = 1;
    } else if (cur.repetitions === 1) {
      next.interval = 6;
    } else {
      next.interval = Math.max(cur.interval + 1, Math.round(cur.interval * cur.easeFactor));
    }
    next.repetitions = cur.repetitions + 1;
    next.nextReviewDate = addDaysToKey(today, next.interval);
    return next;
  }

  function formatIntervalShort(days) {
    if (days <= 0) return 'Today';
    if (days < 30) return `${days}d`;
    if (days < 365) {
      const mo = Math.round((days / 30) * 10) / 10;
      return `${mo}mo`;
    }
    const yr = Math.round((days / 365) * 10) / 10;
    return `${yr}y`;
  }

  function previewIntervalLabel(record, rating) {
    if (rating === 'again') return '+3 cards';
    const simulated = calculateNextReview(record, rating, todayDateKey());
    return formatIntervalShort(simulated.interval);
  }

  function isCardNew(record) {
    if (!record) return true;
    return !record.lastReviewed && record.repetitions === 0 && record.lapses === 0 && !record.nextReviewDate;
  }

  function isCardMastered(record) {
    if (!record) return false;
    return record.interval >= 4 && record.repetitions >= 1;
  }

  function isCardDueReview(record, todayKey) {
    if (!record || isCardNew(record)) return false;
    const today = todayKey || todayDateKey();
    return !record.nextReviewDate || record.nextReviewDate <= today;
  }

  function getCardStatus(record, todayKey) {
    const today = todayKey || todayDateKey();
    if (isCardNew(record)) return 'new';
    if (isCardDueReview(record, today)) return 'due';
    if (isCardMastered(record)) return 'mastered';
    return 'learning';
  }

  function formatNextReviewBadge(record, todayKey) {
    const today = todayKey || todayDateKey();
    const status = getCardStatus(record, today);
    if (status === 'new') return 'New';
    if (status === 'due') {
      const diff = record.nextReviewDate ? daysBetween(record.nextReviewDate, today) : 0;
      return diff > 0 ? `Overdue ${diff}d` : 'Due today';
    }
    const daysLeft = record.nextReviewDate ? Math.max(1, daysBetween(today, record.nextReviewDate)) : record.interval;
    if (status === 'mastered') return `Mastered · ${formatIntervalShort(daysLeft)}`;
    return `Learning · ${formatIntervalShort(daysLeft)}`;
  }

  function markMasteredRecord(existingRecord, todayKey) {
    const today = todayKey || todayDateKey();
    const cur = normalizeRecord(existingRecord);
    const interval = Math.max(cur.interval, 14);
    return {
      interval,
      easeFactor: Math.max(cur.easeFactor, DEFAULT_EASE),
      nextReviewDate: addDaysToKey(today, interval),
      repetitions: Math.max(cur.repetitions, 3),
      lapses: cur.lapses,
      lastReviewed: new Date().toISOString()
    };
  }

  /**
   * Build the "Due Today" smart queue:
   * 1) All overdue/due reviewed cards (most overdue & lowest easeFactor first)
   * 2) Up to `newLimit` unseen cards so new learners always have a focused daily batch
   */
  function buildDueQueue(items, srsMap, todayKey, newLimit) {
    const today = todayKey || todayDateKey();
    const limit = typeof newLimit === 'number' ? Math.max(0, newLimit) : 20;

    const dueReviews = [];
    const newCards = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const rec = srsMap[item.id];
      if (isCardNew(rec)) {
        newCards.push(item);
      } else if (isCardDueReview(rec, today)) {
        dueReviews.push(item);
      }
    }

    dueReviews.sort((a, b) => {
      const ra = srsMap[a.id];
      const rb = srsMap[b.id];
      const da = ra?.nextReviewDate || '';
      const db = rb?.nextReviewDate || '';
      if (da !== db) return da < db ? -1 : 1;
      return (ra?.easeFactor || DEFAULT_EASE) - (rb?.easeFactor || DEFAULT_EASE);
    });

    const newBatch = newCards.slice(0, limit);
    return {
      queue: [...dueReviews, ...newBatch],
      dueReviewCount: dueReviews.length,
      newBatchCount: newBatch.length,
      totalNewCount: newCards.length
    };
  }

  function summarizeDeck(items, srsMap, todayKey) {
    const today = todayKey || todayDateKey();
    let mastered = 0;
    let learning = 0;
    let due = 0;
    let fresh = 0;

    for (let i = 0; i < items.length; i++) {
      const rec = srsMap[items[i].id];
      const st = getCardStatus(rec, today);
      if (st === 'new') fresh += 1;
      else if (st === 'due') due += 1;
      else if (st === 'mastered') mastered += 1;
      else learning += 1;
    }

    return { total: items.length, mastered, learning, due, new: fresh };
  }

  /**
   * Deterministic CEFR classification (A1 / A2 / B1) for all 1,500 entries.
   */
  function getCefrLevel(item) {
    const words = String(item.et || '').trim().split(/\s+/).filter(Boolean).length;
    if (item.id <= 150) return 'A1';
    if (A1_CATS.has(item.cat) && words <= 3) return 'A1';
    if (item.cat === 'Core Verbs & Actions' && words === 1) return 'A1';
    if (B1_CATS.has(item.cat) && (words >= 3 || item.et.length >= 14)) return 'B1';
    if (words >= 5 || /ksid|nuks|des\b|mata\b|tõttu|kuigi|seisukoht|ravikindlustus|iseteenindus/i.test(item.et)) {
      return 'B1';
    }
    if (item.id <= 200) return 'A1';
    return 'A2';
  }

  /**
   * Estonian Linguistic X-Ray Analyzer
   * Highlights special vowels (õ/ä/ö/ü), double vowels (Q2/Q3), and core grammar patterns.
   */
  function analyzeEstonianPhrase(item) {
    const text = String(item.et || '');
    const lower = text.toLowerCase();
    const chips = [];
    const tips = [];

    if (lower.includes('õ')) {
      chips.push({ cls: 'sound', text: 'õ (/ɤ/ unrounded)' });
      tips.push('õ: keep tongue back like "oo", pull lips into a flat smile.');
    }
    if (lower.includes('ä')) chips.push({ cls: 'sound', text: 'ä ("cat")' });
    if (lower.includes('ö')) chips.push({ cls: 'sound', text: 'ö (rounded "e")' });
    if (lower.includes('ü')) chips.push({ cls: 'sound', text: 'ü (rounded "ee")' });

    const longVowels = lower.match(/(aa|ee|ii|oo|uu|õõ|ää|öö|üü)/g);
    if (longVowels) {
      const uniq = [...new Set(longVowels)].slice(0, 2).join(', ');
      chips.push({ cls: 'sound', text: `Long vowel: ${uniq}` });
      if (tips.length === 0) {
        tips.push(`Hold "${uniq}" noticeably longer — vowel length changes word meaning in Estonian.`);
      }
    }

    if (/\b(mul|sul|tal|meil|teil|neil)\s+on\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Adessive Possession' });
      tips.push('Estonian has no verb "to have" — possession uses Adessive (-l) + "on" (lit. "on me is").');
    }
    if (/\bei\s+[a-zõäöü]+/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Negation (ei)' });
      tips.push('Estonian negation uses "ei" + bare verb stem (same form for ma/sa/ta/me/te/nad).');
    } else if (/\bpole\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'pole = ei ole' });
      tips.push('"pole" is the natural everyday contraction of "ei ole" (is not / have not).');
    }
    if (/^\s*kas\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Kas-Question' });
      tips.push('"Kas" turns any statement into a yes/no question without changing word order.');
    }
    if (/\bära\s+[a-zõäöü]+/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Negative Command (ära)' });
      tips.push('"Ära" + verb stem gives a friendly "Don\'t..." command.');
    }
    if (/\b[a-zõäöü]{3,}ga\b/.test(lower) && !/\bväga\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Comitative (-ga "with")' });
    }
    if (/\b[a-zõäöü]{3,}sse\b/.test(lower) || /\bkoju\b|\bsauna\b|\blinna\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Illative ("into/to")' });
    } else if (/\b[a-zõäöü]{3,}st\b/.test(lower) && !/\b(aitäh|eest|hommikust|päevast|õhtust)\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Elative (-st "from")' });
    } else if (/\b[a-zõäöü]{3,}ks\b/.test(lower) && !/\b(üks|kaks|miks|terviseks)\b/.test(lower)) {
      chips.push({ cls: 'gram', text: 'Translative (-ks "for")' });
    }

    if (tips.length === 0) {
      tips.push('Primary stress in Estonian always falls on the 1st syllable of every word.');
    }

    return {
      cefr: getCefrLevel(item),
      chips: chips.slice(0, 4),
      tip: tips[0]
    };
  }

  global.EestiSRS = Object.freeze({
    todayDateKey,
    yesterdayDateKey,
    addDaysToKey,
    daysBetween,
    createDefaultRecord,
    normalizeRecord,
    calculateNextReview,
    previewIntervalLabel,
    formatIntervalShort,
    isCardNew,
    isCardMastered,
    isCardDueReview,
    getCardStatus,
    formatNextReviewBadge,
    markMasteredRecord,
    buildDueQueue,
    summarizeDeck,
    getCefrLevel,
    analyzeEstonianPhrase
  });
})(window);
