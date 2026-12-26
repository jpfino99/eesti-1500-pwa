/**
 * Eesti 1500 PWA — Main Application Controller
 * Manages routing, 4 study modes, multi-tier TTS/Web Audio engine,
 * touch swipe physics, dark/light theme, and PWA offline lifecycle.
 */
(function (global) {
  'use strict';

  const VOCAB = global.VOCAB_DATA || [];
  const SRS = global.EestiSRS;
  const Storage = global.EestiStorage;

  const VALID_IDS = new Set(VOCAB.map((item) => item.id));
  const DIR_PAGE_SIZE = 60;
  const VALID_MODES = new Set(['flashcards', 'quiz', 'builder', 'directory']);
  const SPEED_STEPS = [0.7, 0.85, 1.0];

  // Runtime & Persisted State
  let store = Storage.load(VALID_IDS);

  const ui = {
    mode: 'flashcards',
    category: 'All',
    cefr: 'All',
    // Flashcards
    fcQueue: [],
    fcIndex: 0,
    fcFlipped: false,
    sessionExtraNew: 0,
    // Quiz
    quizStreak: 0,
    quizAttempts: 0,
    quizCorrect: 0,
    quizCurrent: null,
    quizAnswered: false,
    // Sentence Builder
    sbSolvedCount: 0,
    sbCurrent: null,
    sbTiles: [],
    sbSelectedIndices: [],
    sbSolved: false,
    // Phrasebook
    dirLimit: DIR_PAGE_SIZE,
    // Reset confirmation state
    resetArmed: false,
    resetTimer: null,
    // PWA install prompt event
    deferredInstallPrompt: null,
    toastTimer: null
  };

  /* ==========================================================================
     UTILITIES
     ========================================================================== */
  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function stripEstonianPunct(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[!?.,…()"'«»—–-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripEstonianDiacritics(s) {
    return stripEstonianPunct(s)
      .replace(/õ/g, 'o')
      .replace(/ö/g, 'o')
      .replace(/ä/g, 'a')
      .replace(/ü/g, 'u')
      .replace(/š/g, 's')
      .replace(/ž/g, 'z');
  }

  function showToast(msg) {
    const el = $('app-toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  /* ==========================================================================
     THEME MANAGEMENT (Light / Dark)
     ========================================================================== */
  function resolveTheme() {
    const pref = store.settings.theme;
    if (pref === 'dark' || pref === 'light') return pref;
    return global.matchMedia && global.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme() {
    const active = resolveTheme();
    document.documentElement.setAttribute('data-theme', active);
    const toggleBtn = $('btn-theme-toggle');
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-label', active === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
      toggleBtn.title = active === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
    }
  }

  function toggleTheme() {
    const next = resolveTheme() === 'dark' ? 'light' : 'dark';
    store.settings.theme = next;
    applyTheme();
    persist();
  }

  /* ==========================================================================
     PERSISTENCE, DAILY GOAL & STREAK
     ========================================================================== */
  function persist() {
    Storage.save(store);
    updateProgressUI();
  }

  function recordStudyActivity(xpGain) {
    const today = SRS.todayDateKey();
    const yesterday = SRS.yesterdayDateKey();
    const stats = store.stats;

    if (stats.dailyDate !== today) {
      stats.dailyDate = today;
      stats.dailyReviews = 0;
      stats.dailyNewStudied = 0;
    }

    if (stats.lastStudyDate !== today) {
      if (stats.lastStudyDate === yesterday) {
        stats.streakDays = Math.max(1, stats.streakDays + 1);
      } else {
        stats.streakDays = 1;
      }
      stats.lastStudyDate = today;
    } else if (stats.streakDays === 0) {
      stats.streakDays = 1;
    }

    stats.bestStreak = Math.max(stats.bestStreak || 0, stats.streakDays);
    stats.dailyReviews += 1;
    stats.totalReviews = (stats.totalReviews || 0) + 1;
    stats.xp = (stats.xp || 0) + (xpGain || 0);

    if (stats.dailyReviews === stats.dailyGoal) {
      showToast(`Daily goal reached (${stats.dailyGoal}/${stats.dailyGoal})! Tubli töö!`);
    }
  }

  function getRemainingNewQuota() {
    const budget = (store.settings.dailyNewLimit || 20) + ui.sessionExtraNew;
    return Math.max(0, budget - (store.stats.dailyNewStudied || 0));
  }

  function updateProgressUI() {
    const today = SRS.todayDateKey();
    const stats = store.stats;

    // Ensure displayed daily counters reset if midnight passed while tab stayed open
    if (stats.dailyDate && stats.dailyDate !== today) {
      stats.dailyReviews = 0;
      stats.dailyNewStudied = 0;
      stats.dailyDate = today;
    }

    const summary = SRS.summarizeDeck(VOCAB, store.srs, today);
    const goal = Math.max(1, stats.dailyGoal || 25);
    const dailyPct = Math.min(100, Math.round((stats.dailyReviews / goal) * 100));

    if ($('stat-streak')) $('stat-streak').textContent = `${stats.streakDays}d`;
    if ($('stat-daily')) $('stat-daily').textContent = `${stats.dailyReviews} / ${goal}`;
    if ($('stat-mastered')) $('stat-mastered').textContent = `${summary.mastered.toLocaleString()} / ${VOCAB.length.toLocaleString()}`;
    if ($('stat-xp')) $('stat-xp').textContent = stats.xp.toLocaleString();

    const goalFill = $('goal-bar-fill');
    if (goalFill) {
      goalFill.style.width = `${dailyPct}%`;
      goalFill.classList.toggle('goal-met', stats.dailyReviews >= goal);
    }
    const headerBar = $('header-daily-bar');
    if (headerBar) headerBar.style.width = `${dailyPct}%`;

    // Speed & audio labels
    const speedLabel = `${store.settings.speechRate.toFixed(store.settings.speechRate === 0.85 ? 2 : 1)}x`;
    if ($('audio-speed-label')) $('audio-speed-label').textContent = speedLabel;
    if ($('btn-audio-mode')) {
      $('btn-audio-mode').textContent = store.settings.audioMode === 'auto' ? 'Auto Voice' : 'Rhythm Pulse';
    }
    if ($('setting-daily-goal')) $('setting-daily-goal').value = String(goal);
    if ($('setting-autoplay')) $('setting-autoplay').checked = Boolean(store.settings.autoPlayOnFlip);

    // Update due counts in nav & flashcard toolbar
    const filtered = getFilteredVocab();
    const remainingNew = getRemainingNewQuota();
    const dueInfo = SRS.buildDueQueue(filtered, store.srs, today, remainingNew);
    const dueTotal = dueInfo.queue.length;
    if ($('fc-due-badge')) $('fc-due-badge').textContent = String(dueTotal);

    const globalDue = SRS.buildDueQueue(VOCAB, store.srs, today, remainingNew).queue.length;
    if ($('nav-due-count')) $('nav-due-count').textContent = String(globalDue);
    if ($('mob-due-count')) {
      $('mob-due-count').textContent = String(globalDue);
      $('mob-due-count').classList.toggle('hidden', globalDue === 0);
    }
  }

  /* ==========================================================================
     AUDIO ENGINE: Multi-Tier TTS (et-EE -> fi-FI -> Web Audio Fallback)
     ========================================================================== */
  let cachedVoices = [];
  let audioCtx = null;

  function refreshVoices() {
    try {
      if ('speechSynthesis' in global && typeof global.speechSynthesis.getVoices === 'function') {
        cachedVoices = global.speechSynthesis.getVoices() || [];
      }
    } catch (e) {
      cachedVoices = [];
    }
    updateAudioDiagnostics();
  }

  function findEstonianOrFinnishVoice() {
    if (!cachedVoices.length) return { voice: null, tier: 'webaudio' };

    const exactEt = cachedVoices.find((v) => v.lang && v.lang.toLowerCase() === 'et-ee');
    if (exactEt) return { voice: exactEt, tier: 'et-EE' };

    const anyEt = cachedVoices.find((v) => v.lang && v.lang.toLowerCase().startsWith('et'));
    if (anyEt) return { voice: anyEt, tier: 'et-EE' };

    const exactFi = cachedVoices.find((v) => v.lang && v.lang.toLowerCase() === 'fi-fi');
    if (exactFi) return { voice: exactFi, tier: 'fi-FI' };

    const anyFi = cachedVoices.find((v) => v.lang && v.lang.toLowerCase().startsWith('fi'));
    if (anyFi) return { voice: anyFi, tier: 'fi-FI' };

    return { voice: null, tier: 'webaudio' };
  }

  function updateAudioDiagnostics() {
    const el = $('audio-diag-text');
    if (!el) return;
    if (store.settings.audioMode === 'pulse') {
      el.textContent = 'Mode: Web Audio Vowel-Length Pulse (forced in settings).';
      return;
    }
    if (!('speechSynthesis' in global)) {
      el.textContent = 'Web Speech API unavailable — using Web Audio vowel-length fallback.';
      return;
    }
    const found = findEstonianOrFinnishVoice();
    if (found.voice) {
      el.textContent = `Active TTS (${found.tier}): ${found.voice.name} (${found.voice.lang}).`;
    } else {
      el.textContent = 'No et-EE or fi-FI OS voice detected — using Web Audio vowel-length fallback.';
    }
  }

  function playPhoneticPulse(text, rateOverride) {
    try {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx) audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const rate = rateOverride || store.settings.speechRate || 0.85;
      const baseUnit = 0.145 / rate;
      let t = audioCtx.currentTime + 0.02;

      const clean = String(text || '').replace(/[^\w\sõäöüÕÄÖÜšžŠŽ-]/g, '').trim();
      const words = clean.split(/\s+/).filter(Boolean);

      words.forEach((word) => {
        const vowelGroups = word.match(/[aeiouõäöüAEIOUÕÄÖÜ]+/g) || ['a'];
        vowelGroups.forEach((vg, idx) => {
          const isLong = vg.length >= 2;
          const weight = isLong ? 1.85 : 1.0;
          const dur = baseUnit * weight * 0.86;
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = idx === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(idx === 0 ? 523.25 : 392.0, t);
          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.08, t + 0.016);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start(t);
          osc.stop(t + dur + 0.02);
          t += baseUnit * weight + 0.03;
        });
        t += baseUnit * 0.45;
      });
    } catch (e) {
      // Ignore Web Audio autoplay restriction
    }
  }

  function flashButton(btn) {
    if (!btn) return;
    btn.classList.add('audio-pulse-ring');
    setTimeout(() => btn.classList.remove('audio-pulse-ring'), 420);
  }

  function speakEstonian(text, triggerBtn, rateOverride) {
    if (!text) return;
    flashButton(triggerBtn);
    const rate = rateOverride || store.settings.speechRate || 0.85;

    if (store.settings.audioMode === 'pulse') {
      playPhoneticPulse(text, rate);
      return;
    }

    if (!cachedVoices.length) refreshVoices();
    const { voice } = findEstonianOrFinnishVoice();

    if ('speechSynthesis' in global && voice) {
      try {
        global.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.voice = voice;
        utter.lang = voice.lang || 'et-EE';
        utter.rate = rate;
        utter.onerror = () => playPhoneticPulse(text, rate);
        global.speechSynthesis.speak(utter);
        return;
      } catch (e) {
        // Fall through to Web Audio
      }
    }

    playPhoneticPulse(text, rate);
  }

  /* ==========================================================================
     FILTERING & ROUTING
     ========================================================================== */
  function getFilteredVocab() {
    return VOCAB.filter((item) => {
      if (ui.category !== 'All' && item.cat !== ui.category) return false;
      if (ui.cefr !== 'All' && SRS.getCefrLevel(item) !== ui.cefr) return false;
      return true;
    });
  }

  function renderCategoryPills() {
    const container = $('category-pills');
    if (!container) return;
    const categories = ['All', ...new Set(VOCAB.map((i) => i.cat))];
    container.innerHTML = '';

    const frag = document.createDocumentFragment();
    categories.forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = ui.category === cat ? 'cat-pill active' : 'cat-pill';
      btn.textContent = cat;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(ui.category === cat));
      btn.addEventListener('click', () => {
        ui.category = cat;
        ui.dirLimit = DIR_PAGE_SIZE;
        renderCategoryPills();
        onFilterChanged();
      });
      frag.appendChild(btn);
    });
    container.appendChild(frag);

    document.querySelectorAll('.cefr-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cefr === ui.cefr);
    });

    const filtered = getFilteredVocab();
    if ($('filter-count-label')) {
      $('filter-count-label').textContent = `${filtered.length.toLocaleString()} phrases`;
    }
  }

  function onFilterChanged() {
    rebuildFlashcardDeck();
    updateProgressUI();
    if (ui.mode === 'quiz') generateQuizQuestion();
    if (ui.mode === 'builder') generateBuilderChallenge();
    if (ui.mode === 'directory') renderDirectory();
  }

  function switchMode(mode, updateHash) {
    const targetMode = VALID_MODES.has(mode) ? mode : 'flashcards';
    ui.mode = targetMode;

    document.querySelectorAll('.nav-tab, .mob-tab').forEach((btn) => {
      const active = btn.dataset.mode === targetMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'page' : 'false');
    });

    document.querySelectorAll('.view-section').forEach((sec) => {
      sec.classList.toggle('hidden', sec.id !== `view-${targetMode}`);
    });

    if (updateHash !== false && global.location.hash !== `#${targetMode}`) {
      try {
        global.history.replaceState(null, '', `#${targetMode}`);
      } catch (e) {}
    }

    if (targetMode === 'flashcards') renderFlashcard();
    if (targetMode === 'quiz' && !ui.quizCurrent) generateQuizQuestion();
    if (targetMode === 'builder' && !ui.sbCurrent) generateBuilderChallenge();
    if (targetMode === 'directory') renderDirectory();
  }

  /* ==========================================================================
     MODE 1: SMART FLASHCARDS (SM-2 + DUE QUEUE + REVERSE + SWIPE)
     ========================================================================== */
  function rebuildFlashcardDeck() {
    const filtered = getFilteredVocab();
    const today = SRS.todayDateKey();
    const deckMode = store.settings.fcDeckMode || 'due';

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.deck === deckMode);
    });

    if (deckMode === 'due') {
      const dueInfo = SRS.buildDueQueue(filtered, store.srs, today, getRemainingNewQuota());
      ui.fcQueue = dueInfo.queue;
    } else if (deckMode === 'new') {
      ui.fcQueue = filtered.filter((item) => SRS.isCardNew(store.srs[item.id]));
    } else {
      ui.fcQueue = [...filtered];
    }

    ui.fcIndex = 0;
    ui.fcFlipped = false;
    renderFlashcard();
  }

  function renderFlashcard() {
    const stage = $('flashcard-stage');
    const emptyCard = $('fc-empty-state');
    const ratingBar = $('fc-rating-bar');
    const inner = $('flashcard-inner');
    const counter = $('fc-counter');

    // Sync Reverse & X-Ray toggle buttons
    const reverse = Boolean(store.settings.fcReverse);
    const revBtn = $('btn-fc-reverse');
    if (revBtn) {
      revBtn.classList.toggle('active', reverse);
      revBtn.setAttribute('aria-pressed', String(reverse));
    }
    if ($('fc-reverse-label')) $('fc-reverse-label').textContent = reverse ? 'ET → EN' : 'EN → ET';

    const xrayOn = Boolean(store.settings.showXray);
    const xrayBtn = $('btn-fc-xray');
    if (xrayBtn) {
      xrayBtn.classList.toggle('active', xrayOn);
      xrayBtn.setAttribute('aria-pressed', String(xrayOn));
    }

    if (ui.fcQueue.length === 0) {
      stage.classList.add('hidden');
      ratingBar.classList.add('hidden');
      emptyCard.classList.remove('hidden');
      if (counter) counter.textContent = 'Card 0 / 0';

      const remainingNew = getFilteredVocab().filter((i) => SRS.isCardNew(store.srs[i.id])).length;
      const moreBtn = $('btn-fc-more-new');
      if (moreBtn) {
        moreBtn.classList.toggle('hidden', remainingNew === 0 || store.settings.fcDeckMode !== 'due');
        moreBtn.textContent = `Study ${Math.min(20, remainingNew)} More New Cards`;
      }
      if ($('fc-empty-desc')) {
        $('fc-empty-desc').textContent = remainingNew > 0
          ? `You completed your due queue! ${remainingNew.toLocaleString()} unseen cards remain in this filter.`
          : 'You have reviewed every card in this filter. Switch filters or browse all cards to keep practicing.';
      }
      return;
    }

    stage.classList.remove('hidden');
    ratingBar.classList.remove('hidden');
    emptyCard.classList.add('hidden');

    if (ui.fcIndex >= ui.fcQueue.length) ui.fcIndex = 0;
    const card = ui.fcQueue[ui.fcIndex];
    const rec = SRS.normalizeRecord(store.srs[card.id]);
    const today = SRS.todayDateKey();
    const status = SRS.getCardStatus(store.srs[card.id], today);
    const xray = SRS.analyzeEstonianPhrase(card);

    if (inner) {
      inner.style.transform = '';
      inner.classList.toggle('is-flipped', ui.fcFlipped);
    }

    if (counter) counter.textContent = `Card ${ui.fcIndex + 1} / ${ui.fcQueue.length}`;

    $('fc-front-cat').textContent = card.cat;
    const cefrBadge = $('fc-cefr-badge');
    cefrBadge.textContent = xray.cefr;
    cefrBadge.className = `badge-cefr cefr-${xray.cefr}`;

    const statusBadge = $('fc-status-badge');
    statusBadge.textContent = SRS.formatNextReviewBadge(store.srs[card.id], today);
    statusBadge.className = `srs-badge srs-${status}`;

    // Front & Back depending on EN->ET or ET->EN Reverse Mode
    if (reverse) {
      $('fc-front-lang').textContent = 'Estonian';
      $('fc-front-text').textContent = card.et;
      $('fc-front-audio-wrap').classList.remove('hidden');

      $('fc-back-lang').textContent = `English · ${card.cat}`;
      $('fc-back-text').textContent = card.en;
    } else {
      $('fc-front-lang').textContent = 'English';
      $('fc-front-text').textContent = card.en;
      $('fc-front-audio-wrap').classList.add('hidden');

      $('fc-back-lang').textContent = `Estonian · ${card.cat}`;
      $('fc-back-text').textContent = card.et;
    }

    $('fc-pron-text').textContent = card.pron;
    $('fc-ex-et').textContent = card.ex_et;
    $('fc-ex-en').textContent = card.ex_en;
    $('fc-srs-meta').textContent = `SM-2 Ease ${rec.easeFactor.toFixed(2)} · Reps ${rec.repetitions} · Interval ${rec.interval}d`;

    // Linguistic X-Ray
    const xrayBox = $('fc-xray-box');
    if (xrayOn) {
      xrayBox.classList.remove('hidden');
      $('fc-xray-chips').innerHTML = xray.chips
        .map((c) => `<span class="xray-chip ${c.cls}">${escapeHtml(c.text)}</span>`)
        .join('');
      $('fc-xray-tip').textContent = xray.tip;
    } else {
      xrayBox.classList.add('hidden');
    }

    // SM-2 live button previews
    $('lbl-int-again').textContent = SRS.previewIntervalLabel(store.srs[card.id], 'again');
    $('lbl-int-hard').textContent = SRS.previewIntervalLabel(store.srs[card.id], 'hard');
    $('lbl-int-good').textContent = SRS.previewIntervalLabel(store.srs[card.id], 'good');
    $('lbl-int-easy').textContent = SRS.previewIntervalLabel(store.srs[card.id], 'easy');
  }

  function flipFlashcard() {
    if (ui.fcQueue.length === 0) return;
    ui.fcFlipped = !ui.fcFlipped;
    const inner = $('flashcard-inner');
    if (inner) {
      inner.style.transform = '';
      inner.classList.toggle('is-flipped', ui.fcFlipped);
    }
    if (ui.fcFlipped && store.settings.autoPlayOnFlip) {
      speakEstonian(ui.fcQueue[ui.fcIndex].et, $('fc-listen-btn'));
    }
  }

  function rateFlashcard(rating) {
    if (ui.fcQueue.length === 0) return;
    const card = ui.fcQueue[ui.fcIndex];
    const today = SRS.todayDateKey();
    const wasNew = SRS.isCardNew(store.srs[card.id]);
    const updated = SRS.calculateNextReview(store.srs[card.id], rating, today);
    store.srs[card.id] = updated;

    const xpMap = { again: 1, hard: 3, good: 6, easy: 10 };
    recordStudyActivity(xpMap[rating] || 2);
    if (wasNew) {
      store.stats.dailyNewStudied = (store.stats.dailyNewStudied || 0) + 1;
    }

    ui.fcFlipped = false;
    const deckMode = store.settings.fcDeckMode || 'due';

    if (rating === 'again') {
      ui.fcQueue.splice(ui.fcIndex, 1);
      const insertAt = Math.min(ui.fcQueue.length, ui.fcIndex + 3);
      ui.fcQueue.splice(insertAt, 0, card);
    } else if (deckMode === 'due' || deckMode === 'new') {
      ui.fcQueue.splice(ui.fcIndex, 1);
    } else {
      ui.fcIndex = (ui.fcIndex + 1) % ui.fcQueue.length;
    }

    persist();
    renderFlashcard();
  }

  function setupFlashcardSwipe() {
    const stage = $('flashcard-stage');
    const inner = $('flashcard-inner');
    const stampLeft = $('swipe-stamp-left');
    const stampRight = $('swipe-stamp-right');
    if (!stage || !inner) return;

    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let tracking = false;
    let horizontalLock = false;
    let didSwipe = false;

    function resetDragVisuals() {
      inner.classList.remove('is-dragging');
      inner.style.transform = '';
      if (stampLeft) stampLeft.style.opacity = '0';
      if (stampRight) stampRight.style.opacity = '0';
    }

    stage.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || ui.fcQueue.length === 0) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      currentDx = 0;
      tracking = true;
      horizontalLock = false;
      didSwipe = false;
    }, { passive: true });

    stage.addEventListener('touchmove', (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;

      if (!horizontalLock) {
        if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          horizontalLock = true;
          inner.classList.add('is-dragging');
        } else if (Math.abs(dy) > 14) {
          tracking = false;
          return;
        } else {
          return;
        }
      }

      currentDx = dx;
      const flipRot = ui.fcFlipped ? ' rotateY(180deg)' : '';
      const tilt = Math.max(-12, Math.min(12, dx * 0.05));
      inner.style.transform = `translateX(${dx}px) rotateZ(${tilt}deg)${flipRot}`;

      const progress = Math.min(1, Math.max(0, (Math.abs(dx) - 24) / 70));
      if (dx < 0) {
        if (stampLeft) stampLeft.style.opacity = String(progress);
        if (stampRight) stampRight.style.opacity = '0';
      } else {
        if (stampRight) stampRight.style.opacity = String(progress);
        if (stampLeft) stampLeft.style.opacity = '0';
      }
    }, { passive: true });

    stage.addEventListener('touchend', () => {
      if (!tracking) return;
      tracking = false;
      const committed = horizontalLock && Math.abs(currentDx) >= 75;
      const dir = currentDx > 0 ? 'good' : 'again';
      resetDragVisuals();

      if (committed) {
        didSwipe = true;
        rateFlashcard(dir);
        showToast(dir === 'good' ? 'Rated Good' : 'Marked Again (+3 cards)');
      }
    }, { passive: true });

    stage.addEventListener('touchcancel', () => {
      tracking = false;
      resetDragVisuals();
    }, { passive: true });

    stage.addEventListener('click', (e) => {
      if (didSwipe) {
        didSwipe = false;
        return;
      }
      if (e.target.closest('button')) return;
      flipFlashcard();
    });

    stage.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        flipFlashcard();
      }
    });
  }

  /* ==========================================================================
     MODE 2: RAPID QUIZ (SMART SAME-CATEGORY DISTRACTORS + LISTEN + TYPE)
     ========================================================================== */
  function pickSmartDistractors(target, filteredPool) {
    const targetWords = String(target.et || '').trim().split(/\s+/).length;
    const sameCat = VOCAB.filter((i) => i.id !== target.id && i.cat === target.cat);

    // Prefer same-category phrases with similar length so choices aren't trivially guessable
    const similarLen = shuffleArray(sameCat.filter((i) => {
      const w = String(i.et || '').trim().split(/\s+/).length;
      return Math.abs(w - targetWords) <= 1;
    }));
    const otherSameCat = shuffleArray(sameCat.filter((i) => !similarLen.includes(i)));
    const fallbackPool = shuffleArray(
      (filteredPool.length >= 4 ? filteredPool : VOCAB).filter((i) => i.id !== target.id && i.cat !== target.cat)
    );

    const picks = [];
    const seenTexts = new Set([target.et.toLowerCase(), target.en.toLowerCase()]);

    const candidates = [...similarLen, ...otherSameCat, ...fallbackPool];
    for (let i = 0; i < candidates.length && picks.length < 3; i++) {
      const cand = candidates[i];
      const etKey = cand.et.toLowerCase();
      const enKey = cand.en.toLowerCase();
      if (seenTexts.has(etKey) || seenTexts.has(enKey)) continue;
      seenTexts.add(etKey);
      seenTexts.add(enKey);
      picks.push(cand);
    }
    return picks;
  }

  function updateQuizStatsUI() {
    $('quiz-streak').textContent = String(ui.quizStreak);
    $('quiz-accuracy').textContent = ui.quizAttempts > 0
      ? `${Math.round((ui.quizCorrect / ui.quizAttempts) * 100)}%`
      : '—';
  }

  function generateQuizQuestion() {
    const filtered = getFilteredVocab();
    const sourcePool = filtered.length >= 4 ? filtered : VOCAB;
    const target = sourcePool[Math.floor(Math.random() * sourcePool.length)];
    const direction = $('quiz-direction')?.value || 'en-et';
    const distractors = pickSmartDistractors(target, sourcePool);
    const options = shuffleArray([target, ...distractors]);

    ui.quizCurrent = { target, direction, options };
    ui.quizAnswered = false;

    const labelEl = $('quiz-prompt-label');
    const questionEl = $('quiz-question');
    const catChip = $('quiz-cat-chip');
    const pronHintEl = $('quiz-pron-hint');
    const feedbackEl = $('quiz-feedback');
    const optionsEl = $('quiz-options');
    const typeArea = $('quiz-type-area');
    const typeInput = $('quiz-type-input');

    catChip.textContent = target.cat;
    feedbackEl.classList.add('hidden');
    feedbackEl.classList.remove('is-ok', 'is-bad');
    pronHintEl.classList.add('hidden');
    optionsEl.innerHTML = '';

    if (direction === 'type') {
      optionsEl.classList.add('hidden');
      typeArea.classList.remove('hidden');
      labelEl.textContent = 'Type the Estonian translation';
      questionEl.textContent = target.en;
      typeInput.value = '';
      typeInput.disabled = false;
      $('quiz-type-submit').disabled = false;
      setTimeout(() => typeInput.focus(), 40);
      return;
    }

    optionsEl.classList.remove('hidden');
    typeArea.classList.add('hidden');

    if (direction === 'en-et') {
      labelEl.textContent = 'Select the Estonian translation';
      questionEl.textContent = target.en;
    } else if (direction === 'et-en') {
      labelEl.textContent = 'Select the English meaning';
      questionEl.textContent = target.et;
      pronHintEl.textContent = `/${target.pron}/`;
      pronHintEl.classList.remove('hidden');
    } else {
      labelEl.textContent = 'Listen carefully and choose the English meaning';
      questionEl.textContent = 'Tap Listen to replay';
      speakEstonian(target.et, $('quiz-listen-btn'));
    }

    options.forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'quiz-opt-btn';
      btn.dataset.optId = String(opt.id);
      const labelText = direction === 'en-et' ? opt.et : opt.en;
      btn.innerHTML = `<span>${escapeHtml(labelText)}</span><span class="quiz-opt-key">${idx + 1}</span>`;
      btn.addEventListener('click', () => handleQuizChoice(opt, btn));
      optionsEl.appendChild(btn);
    });
  }

  function showQuizFeedback(isCorrect, headline, target) {
    const feedbackEl = $('quiz-feedback');
    feedbackEl.classList.remove('hidden', 'is-ok', 'is-bad');
    feedbackEl.classList.add(isCorrect ? 'is-ok' : 'is-bad');
    $('quiz-feedback-title').textContent = headline;
    $('quiz-feedback-sub').textContent = `${target.et}  /${target.pron}/  —  ${target.en}`;
  }

  function handleQuizChoice(chosen, clickedBtn) {
    if (ui.quizAnswered || !ui.quizCurrent) return;
    ui.quizAnswered = true;
    const { target } = ui.quizCurrent;
    const isCorrect = chosen.id === target.id;

    ui.quizAttempts += 1;
    if (isCorrect) {
      ui.quizCorrect += 1;
      ui.quizStreak += 1;
      recordStudyActivity(8);
    } else {
      ui.quizStreak = 0;
      recordStudyActivity(1);
    }
    updateQuizStatsUI();
    persist();

    document.querySelectorAll('#quiz-options .quiz-opt-btn').forEach((btn) => {
      btn.disabled = true;
      const optId = Number(btn.dataset.optId);
      if (optId === target.id) btn.classList.add('opt-correct');
      else if (btn === clickedBtn && !isCorrect) btn.classList.add('opt-wrong');
    });

    showQuizFeedback(isCorrect, isCorrect ? 'Correct! Väga hea!' : 'Not quite — review the answer:', target);
    speakEstonian(target.et);
  }

  function handleQuizTypeSubmit() {
    if (ui.quizAnswered || !ui.quizCurrent) return;
    const input = $('quiz-type-input');
    const val = (input.value || '').trim();
    if (!val) {
      input.focus();
      return;
    }

    ui.quizAnswered = true;
    input.disabled = true;
    $('quiz-type-submit').disabled = true;

    const { target } = ui.quizCurrent;
    const exact = stripEstonianPunct(val) === stripEstonianPunct(target.et);
    const closeNoDiacritic = !exact && stripEstonianDiacritics(val) === stripEstonianDiacritics(target.et);
    const isCorrect = exact || closeNoDiacritic;

    ui.quizAttempts += 1;
    if (isCorrect) {
      ui.quizCorrect += 1;
      ui.quizStreak += 1;
      recordStudyActivity(exact ? 12 : 8);
    } else {
      ui.quizStreak = 0;
      recordStudyActivity(1);
    }
    updateQuizStatsUI();
    persist();

    const msg = exact
      ? 'Exact match! Suurepärane!'
      : closeNoDiacritic
        ? 'Close! Watch Estonian diacritics (õ, ä, ö, ü).'
        : `Expected: ${target.et}`;
    showQuizFeedback(isCorrect, msg, target);
    speakEstonian(target.et);
  }

  /* ==========================================================================
     MODE 3: SENTENCE BUILDER (TAP-TO-ORDER WORD TILES)
     ========================================================================== */
  function cleanTokens(phrase) {
    return String(phrase || '')
      .replace(/[!?.,…()"'«»]/g, '')
      .split(/\s+/)
      .map((w) => w.trim())
      .filter(Boolean);
  }

  function generateBuilderChallenge() {
    const eligible = getFilteredVocab().filter((i) => !i.et.includes('/') && cleanTokens(i.et).length >= 2);
    const source = eligible.length > 0
      ? eligible
      : VOCAB.filter((i) => !i.et.includes('/') && cleanTokens(i.et).length >= 2);
    const target = source[Math.floor(Math.random() * source.length)];

    const tokens = cleanTokens(target.et);
    const lowerTokens = new Set(tokens.map((t) => t.toLowerCase()));
    const distractorBank = [
      'väga', 'täna', 'palun', 'siin', 'koos', 'hästi', 'mina', 'ka',
      'veel', 'homme', 'alati', 'nüüd', 'kallis', 'ei', 'kas', 'küll'
    ];
    const distractors = shuffleArray(distractorBank.filter((w) => !lowerTokens.has(w))).slice(0, 2);

    ui.sbCurrent = target;
    ui.sbTiles = shuffleArray([...tokens, ...distractors]);
    ui.sbSelectedIndices = [];
    ui.sbSolved = false;

    $('sb-cat-chip').textContent = target.cat;
    $('sb-en-target').textContent = target.en;
    const xray = SRS.analyzeEstonianPhrase(target);
    const hintEl = $('sb-hint-text');
    hintEl.textContent = `Starts with "${tokens[0]}" · ${xray.tip}`;
    hintEl.classList.add('hidden');

    $('sb-feedback').classList.add('hidden');
    $('sb-feedback').classList.remove('is-ok', 'is-bad');
    $('sb-check-btn').classList.remove('hidden');
    $('sb-clear-btn').classList.remove('hidden');
    $('sb-next-btn').classList.add('hidden');

    renderBuilderZones();
  }

  function renderBuilderZones() {
    const answerZone = $('sb-answer-zone');
    const bankZone = $('sb-word-bank');
    answerZone.innerHTML = '';
    bankZone.innerHTML = '';

    if (ui.sbSelectedIndices.length === 0) {
      answerZone.innerHTML = '<span class="sb-placeholder">Tap word tiles below in order...</span>';
    } else {
      ui.sbSelectedIndices.forEach((tileIdx, pos) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'word-tile placed';
        btn.textContent = ui.sbTiles[tileIdx];
        btn.disabled = ui.sbSolved;
        btn.addEventListener('click', () => {
          if (ui.sbSolved) return;
          ui.sbSelectedIndices.splice(pos, 1);
          $('sb-feedback').classList.add('hidden');
          renderBuilderZones();
        });
        answerZone.appendChild(btn);
      });
    }

    const usedSet = new Set(ui.sbSelectedIndices);
    ui.sbTiles.forEach((word, idx) => {
      const isUsed = usedSet.has(idx);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isUsed ? 'word-tile used' : 'word-tile';
      btn.textContent = word;
      btn.disabled = isUsed || ui.sbSolved;
      btn.addEventListener('click', () => {
        if (ui.sbSolved || isUsed) return;
        ui.sbSelectedIndices.push(idx);
        $('sb-feedback').classList.add('hidden');
        renderBuilderZones();
      });
      bankZone.appendChild(btn);
    });
  }

  function checkBuilderAnswer() {
    if (!ui.sbCurrent || ui.sbSolved) return;
    const feedback = $('sb-feedback');
    const msgEl = $('sb-feedback-msg');
    const pronEl = $('sb-feedback-pron');

    if (ui.sbSelectedIndices.length === 0) {
      feedback.classList.remove('hidden', 'is-ok');
      feedback.classList.add('is-bad');
      msgEl.textContent = 'Select at least one word tile first.';
      pronEl.textContent = '';
      return;
    }

    const userPhrase = ui.sbSelectedIndices.map((i) => ui.sbTiles[i]).join(' ').toLowerCase();
    const targetPhrase = cleanTokens(ui.sbCurrent.et).join(' ').toLowerCase();
    const isCorrect = userPhrase === targetPhrase;

    feedback.classList.remove('hidden', 'is-ok', 'is-bad');
    if (isCorrect) {
      ui.sbSolved = true;
      ui.sbSolvedCount += 1;
      $('sb-streak').textContent = String(ui.sbSolvedCount);
      recordStudyActivity(10);
      persist();

      feedback.classList.add('is-ok');
      msgEl.textContent = `Spot on! ${ui.sbCurrent.et}`;
      pronEl.textContent = `/${ui.sbCurrent.pron}/`;
      $('sb-check-btn').classList.add('hidden');
      $('sb-clear-btn').classList.add('hidden');
      $('sb-next-btn').classList.remove('hidden');
      renderBuilderZones();
      speakEstonian(ui.sbCurrent.et);
    } else {
      feedback.classList.add('is-bad');
      msgEl.textContent = 'Not quite in order — tap any placed word to adjust, or use Hint.';
      pronEl.textContent = '';
    }
  }

  /* ==========================================================================
     MODE 4: SEARCHABLE PHRASEBOOK (INSTANT SEARCH + SRS BADGES)
     ========================================================================== */
  function getDirectoryMatches() {
    const query = ($('dir-search')?.value || '').trim().toLowerCase();
    const statusFilter = $('dir-status-filter')?.value || 'all';
    const today = SRS.todayDateKey();

    return getFilteredVocab().filter((item) => {
      const status = SRS.getCardStatus(store.srs[item.id], today);
      if (statusFilter !== 'all' && status !== statusFilter) return false;
      if (!query) return true;
      return (
        item.et.toLowerCase().includes(query) ||
        item.en.toLowerCase().includes(query) ||
        item.pron.toLowerCase().includes(query) ||
        item.ex_et.toLowerCase().includes(query) ||
        item.ex_en.toLowerCase().includes(query) ||
        item.cat.toLowerCase().includes(query)
      );
    });
  }

  function renderDirectory() {
    const listEl = $('dir-list');
    if (!listEl) return;

    const today = SRS.todayDateKey();
    const filteredBase = getFilteredVocab();
    const summary = SRS.summarizeDeck(filteredBase, store.srs, today);
    if ($('dir-srs-summary')) {
      $('dir-srs-summary').textContent = `${summary.mastered} mastered · ${summary.learning} learning · ${summary.due} due`;
    }

    const matches = getDirectoryMatches();
    const visible = matches.slice(0, ui.dirLimit);
    if ($('dir-match-count')) {
      $('dir-match-count').textContent = `Showing ${visible.length.toLocaleString()} of ${matches.length.toLocaleString()} phrases`;
    }

    listEl.innerHTML = '';

    if (matches.length === 0) {
      listEl.innerHTML = '<div class="empty-card" style="grid-column:1/-1;"><p class="empty-desc">No phrases match your search or status filter.</p></div>';
      $('dir-load-more-wrap').classList.add('hidden');
      return;
    }

    const frag = document.createDocumentFragment();
    visible.forEach((item) => {
      const rec = store.srs[item.id];
      const normRec = SRS.normalizeRecord(rec);
      const status = SRS.getCardStatus(rec, today);
      const isMastered = SRS.isCardMastered(rec);
      const badgeLabel = SRS.formatNextReviewBadge(rec, today);
      const xray = SRS.analyzeEstonianPhrase(item);

      const card = document.createElement('article');
      card.className = 'dir-card';
      const srsTitle = `Ease: ${normRec.easeFactor.toFixed(2)} | Interval: ${normRec.interval}d | Reps: ${normRec.repetitions}${normRec.nextReviewDate ? ` | Next: ${normRec.nextReviewDate}` : ''}`;

      card.innerHTML = `
        <div class="dir-card-top">
          <div>
            <div class="fc-tags">
              <span class="badge-cat">${escapeHtml(item.cat)}</span>
              <span class="badge-cefr cefr-${xray.cefr}">${xray.cefr}</span>
              <span class="srs-badge srs-${status}" title="${escapeHtml(srsTitle)}">${escapeHtml(badgeLabel)}</span>
            </div>
            <h3 class="dir-et">${escapeHtml(item.et)}</h3>
            <p class="dir-pron">/${escapeHtml(item.pron)}/</p>
          </div>
          <div class="dir-actions">
            <button type="button" class="dir-listen-btn" title="Listen to Estonian" aria-label="Listen to ${escapeHtml(item.et)}">
              <svg class="btn-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
              </svg>
            </button>
            <button type="button" class="dir-master-btn ${isMastered ? 'is-mastered' : ''}">
              ${isMastered ? '✓ Mastered' : 'Mark Done'}
            </button>
          </div>
        </div>
        <p class="dir-en">${escapeHtml(item.en)}</p>
        <div class="dir-example">
          <strong>${escapeHtml(item.ex_et)}</strong> — ${escapeHtml(item.ex_en)}
        </div>
        ${xray.chips.length ? `<div class="xray-chips">${xray.chips.slice(0, 3).map((c) => `<span class="xray-chip ${c.cls}">${escapeHtml(c.text)}</span>`).join('')}</div>` : ''}
        <div class="dir-card-foot">
          <span class="mono" style="font-size:0.72rem;color:var(--text-muted);">#${item.id} · EF ${normRec.easeFactor.toFixed(2)}</span>
          <span class="mono" style="font-size:0.72rem;color:var(--text-muted);">${normRec.nextReviewDate ? `Next: ${normRec.nextReviewDate}` : 'Unseen'}</span>
        </div>
      `;

      card.querySelector('.dir-listen-btn').addEventListener('click', (e) => {
        speakEstonian(item.et, e.currentTarget);
      });

      card.querySelector('.dir-master-btn').addEventListener('click', () => {
        if (SRS.isCardMastered(store.srs[item.id])) {
          delete store.srs[item.id];
          showToast(`Reset "${item.et}" to New`);
        } else {
          store.srs[item.id] = SRS.markMasteredRecord(store.srs[item.id], SRS.todayDateKey());
          recordStudyActivity(10);
          showToast(`Marked "${item.et}" Mastered`);
        }
        persist();
        rebuildFlashcardDeck();
        renderDirectory();
      });

      frag.appendChild(card);
    });

    listEl.appendChild(frag);

    const loadWrap = $('dir-load-more-wrap');
    const remaining = matches.length - visible.length;
    if (remaining > 0) {
      loadWrap.classList.remove('hidden');
      $('dir-load-more-btn').textContent = `Show ${Math.min(DIR_PAGE_SIZE, remaining)} more (${remaining.toLocaleString()} left)`;
    } else {
      loadWrap.classList.add('hidden');
    }
  }

  /* ==========================================================================
     PWA SERVICE WORKER & INSTALL PROMPT
     ========================================================================== */
  function registerServiceWorker() {
    const statusEl = $('pwa-status-text');
    if (!('serviceWorker' in navigator)) {
      if (statusEl) statusEl.textContent = 'Offline SW: Not supported in this browser.';
      return;
    }

    const isSecureContextLike =
      global.location.protocol === 'https:' ||
      global.location.hostname === 'localhost' ||
      global.location.hostname === '127.0.0.1';

    if (!isSecureContextLike) {
      if (statusEl) statusEl.textContent = 'Offline SW: Serve over HTTPS or localhost to activate offline caching.';
      return;
    }

    navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => {
        if (statusEl) {
          statusEl.textContent = `Offline PWA ready (Service Worker active at ${reg.scope}).`;
        }
      })
      .catch(() => {
        if (statusEl) statusEl.textContent = 'Offline SW: Registration unavailable in this context.';
      });
  }

  /* ==========================================================================
     EVENT WIRING & INITIALIZATION
     ========================================================================== */
  function initEvents() {
    // Navigation (Desktop & Mobile)
    document.querySelectorAll('.nav-tab, .mob-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchMode(btn.dataset.mode, true));
    });

    global.addEventListener('hashchange', () => {
      const hashMode = global.location.hash.replace('#', '');
      if (VALID_MODES.has(hashMode) && hashMode !== ui.mode) {
        switchMode(hashMode, false);
      }
    });

    // Header Controls
    $('btn-audio-speed').addEventListener('click', () => {
      const curIdx = SPEED_STEPS.indexOf(store.settings.speechRate);
      store.settings.speechRate = SPEED_STEPS[(curIdx + 1) % SPEED_STEPS.length];
      persist();
      showToast(`Speech speed set to ${store.settings.speechRate === 0.85 ? '0.85x' : `${store.settings.speechRate.toFixed(1)}x`}`);
    });

    $('btn-theme-toggle').addEventListener('click', toggleTheme);

    // PWA Install Prompt
    global.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      ui.deferredInstallPrompt = e;
      $('btn-install-pwa').classList.remove('hidden');
    });

    $('btn-install-pwa').addEventListener('click', async () => {
      if (!ui.deferredInstallPrompt) return;
      ui.deferredInstallPrompt.prompt();
      try {
        await ui.deferredInstallPrompt.userChoice;
      } catch (e) {}
      ui.deferredInstallPrompt = null;
      $('btn-install-pwa').classList.add('hidden');
    });

    global.addEventListener('appinstalled', () => {
      $('btn-install-pwa').classList.add('hidden');
      showToast('Eesti 1500 installed for offline use!');
    });

    // CEFR Filter Pills
    document.querySelectorAll('.cefr-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.cefr = btn.dataset.cefr;
        ui.dirLimit = DIR_PAGE_SIZE;
        renderCategoryPills();
        onFilterChanged();
      });
    });

    // Flashcard Deck Controls
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.settings.fcDeckMode = btn.dataset.deck;
        persist();
        rebuildFlashcardDeck();
      });
    });

    $('btn-fc-reverse').addEventListener('click', () => {
      store.settings.fcReverse = !store.settings.fcReverse;
      ui.fcFlipped = false;
      persist();
      renderFlashcard();
    });

    $('btn-fc-xray').addEventListener('click', () => {
      store.settings.showXray = !store.settings.showXray;
      persist();
      renderFlashcard();
    });

    $('fc-shuffle-btn').addEventListener('click', () => {
      ui.fcQueue = shuffleArray(ui.fcQueue);
      ui.fcIndex = 0;
      ui.fcFlipped = false;
      renderFlashcard();
      showToast('Deck shuffled');
    });

    $('btn-fc-more-new').addEventListener('click', () => {
      ui.sessionExtraNew += 20;
      rebuildFlashcardDeck();
      updateProgressUI();
    });

    $('btn-fc-switch-all').addEventListener('click', () => {
      store.settings.fcDeckMode = 'all';
      persist();
      rebuildFlashcardDeck();
    });

    $('fc-listen-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (ui.fcQueue.length) speakEstonian(ui.fcQueue[ui.fcIndex].et, e.currentTarget);
    });

    $('fc-front-listen-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (ui.fcQueue.length) speakEstonian(ui.fcQueue[ui.fcIndex].et, e.currentTarget);
    });

    $('fc-slow-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      if (ui.fcQueue.length) speakEstonian(ui.fcQueue[ui.fcIndex].et, e.currentTarget, 0.7);
    });

    $('btn-rate-again').addEventListener('click', () => rateFlashcard('again'));
    $('btn-rate-hard').addEventListener('click', () => rateFlashcard('hard'));
    $('btn-rate-good').addEventListener('click', () => rateFlashcard('good'));
    $('btn-rate-easy').addEventListener('click', () => rateFlashcard('easy'));

    setupFlashcardSwipe();

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      if (!$('data-modal').classList.contains('hidden')) {
        if (e.key === 'Escape') $('data-modal').classList.add('hidden');
        return;
      }
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

      if (ui.mode === 'flashcards') {
        if (e.code === 'Space') { e.preventDefault(); flipFlashcard(); }
        else if (e.key === '1') rateFlashcard('again');
        else if (e.key === '2') rateFlashcard('hard');
        else if (e.key === '3') rateFlashcard('good');
        else if (e.key === '4') rateFlashcard('easy');
        else if (e.key.toLowerCase() === 's' && ui.fcQueue.length) {
          speakEstonian(ui.fcQueue[ui.fcIndex].et, $('fc-listen-btn'));
        } else if (e.key.toLowerCase() === 'r') {
          store.settings.fcReverse = !store.settings.fcReverse;
          ui.fcFlipped = false;
          persist();
          renderFlashcard();
        }
      } else if (ui.mode === 'quiz') {
        if (['1', '2', '3', '4'].includes(e.key) && !ui.quizAnswered) {
          const btns = document.querySelectorAll('#quiz-options .quiz-opt-btn');
          const idx = Number(e.key) - 1;
          if (btns[idx]) btns[idx].click();
        } else if (e.key === 'Enter' && ui.quizAnswered) {
          generateQuizQuestion();
        }
      }
    });

    // Quiz Events
    $('quiz-direction').addEventListener('change', generateQuizQuestion);
    $('quiz-next-btn').addEventListener('click', generateQuizQuestion);
    $('quiz-listen-btn').addEventListener('click', (e) => {
      if (ui.quizCurrent) speakEstonian(ui.quizCurrent.target.et, e.currentTarget);
    });
    $('quiz-type-submit').addEventListener('click', handleQuizTypeSubmit);
    $('quiz-type-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (ui.quizAnswered) generateQuizQuestion();
        else handleQuizTypeSubmit();
      }
    });
    document.querySelectorAll('.est-key').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = $('quiz-type-input');
        if (input.disabled) return;
        const start = input.selectionStart || input.value.length;
        const end = input.selectionEnd || input.value.length;
        const ch = btn.dataset.char;
        input.value = input.value.slice(0, start) + ch + input.value.slice(end);
        input.focus();
        input.setSelectionRange(start + ch.length, start + ch.length);
      });
    });

    // Sentence Builder Events
    $('sb-hint-btn').addEventListener('click', () => {
      $('sb-hint-text').classList.toggle('hidden');
    });
    $('sb-listen-btn').addEventListener('click', (e) => {
      if (ui.sbCurrent) speakEstonian(ui.sbCurrent.et, e.currentTarget);
    });
    $('sb-clear-btn').addEventListener('click', () => {
      if (ui.sbSolved) return;
      ui.sbSelectedIndices = [];
      $('sb-feedback').classList.add('hidden');
      renderBuilderZones();
    });
    $('sb-check-btn').addEventListener('click', checkBuilderAnswer);
    $('sb-next-btn').addEventListener('click', generateBuilderChallenge);

    // Phrasebook Events
    let searchTimer = null;
    const searchInput = $('dir-search');
    const clearBtn = $('dir-search-clear');
    searchInput.addEventListener('input', () => {
      clearBtn.classList.toggle('hidden', searchInput.value.length === 0);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        ui.dirLimit = DIR_PAGE_SIZE;
        renderDirectory();
      }, 100);
    });
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearBtn.classList.add('hidden');
      ui.dirLimit = DIR_PAGE_SIZE;
      renderDirectory();
      searchInput.focus();
    });
    $('dir-status-filter').addEventListener('change', () => {
      ui.dirLimit = DIR_PAGE_SIZE;
      renderDirectory();
    });
    $('dir-load-more-btn').addEventListener('click', () => {
      ui.dirLimit += DIR_PAGE_SIZE;
      renderDirectory();
    });
    $('dir-show-all-btn').addEventListener('click', () => {
      ui.dirLimit = VOCAB.length;
      renderDirectory();
    });

    // Settings & Backup Modal
    const modal = $('data-modal');
    function closeModal() {
      modal.classList.add('hidden');
      ui.resetArmed = false;
      $('btn-reset-progress').textContent = 'Reset All Local Progress';
    }

    $('btn-open-modal').addEventListener('click', () => {
      updateAudioDiagnostics();
      modal.classList.remove('hidden');
    });
    $('btn-close-modal').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    $('setting-daily-goal').addEventListener('change', (e) => {
      store.settings.dailyGoal = Number(e.target.value) || 25;
      store.stats.dailyGoal = store.settings.dailyGoal;
      persist();
      showToast(`Daily goal set to ${store.stats.dailyGoal} cards`);
    });

    $('btn-audio-mode').addEventListener('click', () => {
      store.settings.audioMode = store.settings.audioMode === 'auto' ? 'pulse' : 'auto';
      persist();
      updateAudioDiagnostics();
      speakEstonian('Tere!', $('btn-audio-mode'));
    });

    $('setting-autoplay').addEventListener('change', (e) => {
      store.settings.autoPlayOnFlip = e.target.checked;
      persist();
    });

    $('btn-test-sound').addEventListener('click', (e) => {
      speakEstonian('Tere, kallis!', e.currentTarget);
      showToast('Playing "Tere, kallis!"');
    });

    $('btn-export-json').addEventListener('click', () => {
      const jsonStr = Storage.exportBackupJSON(store);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `eesti-1500-backup-${SRS.todayDateKey()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Backup JSON downloaded');
    });

    $('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = Storage.parseImportJSON(ev.target.result, VALID_IDS);
        if (!result.ok) {
          showToast(result.error);
          return;
        }
        store = result.data;
        applyTheme();
        persist();
        rebuildFlashcardDeck();
        renderDirectory();
        showToast(result.summary);
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('btn-reset-progress').addEventListener('click', () => {
      if (!ui.resetArmed) {
        ui.resetArmed = true;
        $('btn-reset-progress').textContent = 'Tap Again to Confirm Full Reset';
        clearTimeout(ui.resetTimer);
        ui.resetTimer = setTimeout(() => {
          ui.resetArmed = false;
          $('btn-reset-progress').textContent = 'Reset All Local Progress';
        }, 4000);
        return;
      }
      ui.resetArmed = false;
      $('btn-reset-progress').textContent = 'Reset All Local Progress';
      const keptTheme = store.settings.theme;
      store = Storage.clear();
      store.settings.theme = keptTheme;
      ui.sessionExtraNew = 0;
      persist();
      rebuildFlashcardDeck();
      renderDirectory();
      showToast('All local progress reset');
    });
  }

  function boot() {
    applyTheme();
    refreshVoices();
    if ('speechSynthesis' in global) {
      try {
        global.speechSynthesis.onvoiceschanged = refreshVoices;
      } catch (e) {}
    }

    renderCategoryPills();
    rebuildFlashcardDeck();
    updateProgressUI();
    initEvents();

    const initialHash = global.location.hash.replace('#', '');
    switchMode(VALID_MODES.has(initialHash) ? initialHash : 'flashcards', false);
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);
