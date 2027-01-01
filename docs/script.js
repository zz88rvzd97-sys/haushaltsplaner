Warning: truncated output (original token count: 306808)
... 178656 bytes omitted ...

/* * Haushaltsplaner Version 3.57
 *
 * Cashback-Gutschriften werden einmalig erfasst und anhand der letzten
 * 12-Monats-Kosten auf Einkaufs- und Tankgeld verteilt.
 */

(() => {
  // Browserdaten werden beim normalen App-Start NICHT mehr angefasst.
  // Service-Worker/Caches werden nur noch über die bewusste Aktion „Neu laden" bereinigt,
  // damit localStorage/Backups beim Versionswechsel zuverlässig erhalten bleiben.
  // ----- Datums-Hilfsfunktionen -----
  const APP_FIRST_DATA_MONTH = '2026-04';
  const APP_FUTURE_YEAR_RANGE = 50;
  const TANK_REAL_DATA_START_MONTH = '2026-06';
  const CARRYOVER_START_MONTH = '2026-08';
  const GROCERY_ROLLING_START_MONTH = '2026-10';
  const TANK_ROLLING_START_MONTH = '2026-10';
  const TANK_AVERAGE_START_MONTH = '2026-11';
  const GROCERY_AVERAGE_START_MONTH = '2026-11';
  const PRIVATE_HOUSEHOLD_ONLY_START_MONTH = '2026-10';
  const SMALLEST_DEBT_EXTRA_START_MONTH = '2027-01';
  const APP_VERSION = '3.57';
  const ACCOUNT_BUFFER_FIELDS = [
    { key: 'bennyGiro', label: 'Bennys Girokonto' },
    { key: 'madeleineGiro', label: 'Madeleines Girokonto' }
  ];
  const HOUSEHOLD_PAYMENT_METHOD_LABELS = {
    cash: 'Bar',
    transfer: 'Überweisung',
    direct_debit: 'Lastschrift',
    standing_order: 'Dauerauftrag',
    transfer_after_notice: 'Überweisung nach Zahlungsbescheid'
  };

  function normalizeHouseholdPaymentMethod(value) {
    return Object.prototype.hasOwnProperty.call(HOUSEHOLD_PAYMENT_METHOD_LABELS, value) ? value : '';
  }

  function getHouseholdPaymentMethodLabel(value) {
    return HOUSEHOLD_PAYMENT_METHOD_LABELS[normalizeHouseholdPaymentMethod(value)] || 'Nicht angegeben';
  }

  function createHouseholdPaymentMethodSelect(value = '') {
    const select = document.createElement('select');
    select.innerHTML = '<option value="">Nicht angegeben</option><option value="cash">Bar</option><option value="transfer">Überweisung</option><option value="direct_debit">Lastschrift</option><option value="standing_order">Dauerauftrag</option><option value="transfer_after_notice">Überweisung nach Zahlungsbescheid</option>';
    select.value = normalizeHouseholdPaymentMethod(value);
    return select;
  }

  function appendHouseholdPaymentMethodField(parent, refs, item, options = {}) {
    const hasStoredMethod = item && Object.prototype.hasOwnProperty.call(item, 'paymentMethod');
    refs.paymentMethodSelect = createHouseholdPaymentMethodSelect(
      hasStoredMethod ? item.paymentMethod : (options.defaultValue || '')
    );
    parent.appendChild(createLabelInput('Zahlungsweg', refs.paymentMethodSelect));
    return refs.paymentMethodSelect;
  }

  const HOUSEHOLD_ONLY_MODE = true;
  const ACCOUNTS_ENABLED = !HOUSEHOLD_ONLY_MODE;
  const APP_VERSION_STORAGE_SUFFIX = APP_VERSION.replace(/\D/g, '');
  const VERSION_READY_TEXT = `Version ${APP_VERSION} geladen`;
  const VERSION_UPDATE_TEXT = `Update ${APP_VERSION} geladen`;
  function monthKeyToDate(key) {
    const [year, month] = key.split('-').map(Number);
    return new Date(year, month - 1, 1);
  }
  function dateToMonthKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  }
  function monthDiff(a, b) {
    // Differenz in Monaten zwischen zwei Month-Keys
    const da = monthKeyToDate(a);
    const db = monthKeyToDate(b);
    return (db.getFullYear() - da.getFullYear()) * 12 + (db.getMonth() - da.getMonth());
  }
  function nextMonth(key) {
    const d = monthKeyToDate(key);
    d.setMonth(d.getMonth() + 1);
    return dateToMonthKey(d);
  }
  function addMonths(key, count) {
    const d = monthKeyToDate(key);
    d.setMonth(d.getMonth() + count);
    return dateToMonthKey(d);
  }
  function getNext12Months(startKey) {
    const start = monthKeyToDate(startKey);
    const list = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
      const key = dateToMonthKey(d);
      const label = d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
      list.push({ key, label });
    }
    return list;
  }

  function getSelectableMonths(anchorKey) {
    const actualKey = dateToMonthKey(new Date());
    const keys = new Set();
    const addKey = (key) => {
      if (!isMonthKey(key)) return;
      if (key < APP_FIRST_DATA_MONTH) return;
      keys.add(key);
    };
    addKey(APP_FIRST_DATA_MONTH);
    const addFromDate = (value) => {
      if (!value) return;
      const text = String(value);
      const month = text.match(/^(\d{4}-\d{2})/);
      if (month) addKey(month[1]);
    };
    const scanPost = (post) => {
      if (!post || typeof post !== 'object') return;
      addKey(post.startMonth);
      addKey(post.endMonth);
      (post.paidMonths || []).forEach(addKey);
      (post.amountTimeline || []).forEach((entry) => addKey(entry && entry.month));
      Object.keys(post.amountOverrides || {}).forEach(addKey);
    };
    const scanDebt = (debt) => {
      if (!debt || typeof debt !== 'object') return;
      addKey(debt.nextDueMonth);
      addKey(debt.completedMonth);
      (debt.paidMonths || []).forEach(addKey);
      (debt.paymentHistory || []).forEach((entry) => addKey(entry && entry.month));
      (debt.rateTimeline || []).forEach((entry) => addKey(entry && entry.month));
    };

    for (let i = -24; i <= 36; i++) addKey(addMonths(actualKey, i));
    if (isMonthKey(anchorKey)) {
      for (let i = -12; i <= 12; i++) addKey(addMonths(anchorKey, i));
    }
    if (typeof state === 'object' && state) {
      (state.commonCosts || []).forEach(scanPost);
      (state.personalCosts || []).forEach(scanPost);
      (state.bufferExpenses || []).forEach(scanPost);
      (state.debts || []).forEach(scanDebt);
      (state.persons || []).forEach((person) => {
        Object.keys(person.netOverrides || {}).forEach(addKey);
        Object.keys(person.shiftOverrides || {}).forEach(addKey);
        (person.netTimeline || []).forEach((entry) => addKey(entry && entry.month));
      });
      Object.keys(state.monthlyClosings || {}).forEach(addKey);
      Object.keys(state.reserveItemSaved || {}).forEach(addKey);
      (state.reservesSavedMonths || []).forEach(addKey);
      (state.taxRefunds || []).forEach((refund) => {
        addFromDate(refund.receivedDate);
        (refund.purchases || []).forEach((purchase) => addFromDate(purchase.date));
      });
      (state.groceryExpenses || []).forEach((expense) => {
        addKey(expense && expense.month);
        addFromDate(expense && expense.date);
      });
      (state.groceryAdjustments || []).forEach((adjustment) => {
        addKey(adjustment && adjustment.month);
        addFromDate(adjustment && adjustment.date);
      });
      (state.budgetPoolCredits || []).forEach((credit) => {
        addKey(credit && credit.month);
        addFromDate(credit && credit.date);
      });
      (state.additionalFunds || []).forEach((entry) => addKey(entry && entry.month));
      (state.smokingExpenses || []).forEach((expense) => {
        addKey(expense && expense.month);
        addFromDate(expense && expense.date);
      });
      ((state.selfEmployment && state.selfEmployment.recurringExpenses) || []).forEach((template) => {
        addKey(template && template.startMonth);
        addKey(template && template.endMonth);
      });
    }

    return Array.from(keys).sort().map((key) => {
      const label = monthKeyToDate(key).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
      return { key, label: key === actualKey ? `${label} · aktuell` : label };
    });
  }
  function normalizeTextKey(value) {
    return String(value || '').trim().toLowerCase();
  }

  function getLinkedDebtForPost(post) {
    if (!post || !Array.isArray(state.debts)) return null;
    if (post.linkedDebtId) {
      const linked = state.debts.find((d) => d.id === post.linkedDebtId);
      if (linked) return linked;
    }
    const nameKey = normalizeTextKey(post.name);
    if (!nameKey) return null;
    return state.debts.find((d) => normalizeTextKey(d.name) === nameKey) || null;
  }

  function getLinkedDebtName(post) {
    const linked = getLinkedDebtForPost(post);
    return linked ? linked.name : '';
  }

  function findDebtByExactName(name) {
    const nameKey = normalizeTextKey(name);
    if (!nameKey || !Array.isArray(state.debts)) return null;
    return state.debts.find((d) => normalizeTextKey(d.name) === nameKey) || null;
  }

  function getDebtLinkedPosts(debt) {
    if (!debt || !debt.id) return [];
    const lists = [state.commonCosts || [], state.personalCosts || []];
    const debtKey = normalizeTextKey(debt.name);
    const posts = [];
    lists.forEach((list) => {
      list.forEach((post) => {
        ensureLinkedDebtField(post);
        const linkedById = post.linkedDebtId && post.linkedDebtId === debt.id;
        const linkedByName = !post.linkedDebtId && debtKey && normalizeTextKey(post.name) === debtKey;
        if (linkedById || linkedByName) posts.push(post);
      });
    });
    return posts;
  }

  function isMultiMonthPost(post) {
    if (!post) return false;
    if (post.oneTime === true) return false;
    const interval = Number(post.interval || 1);
    if (interval > 1) return true;
    if (!isMonthKey(post.startMonth)) return true;
    if (!isMonthKey(post.endMonth)) return true;
    return monthDiff(post.startMonth, post.endMonth) >= 1;
  }

  function inferDebtPaymentType(debt) {
    const currentType = debt && debt.paymentType;
    if (['installment', 'one_time', 'open_plan'].includes(currentType)) return currentType;
    const open = Number(debt && debt.amountOpen || 0);
    const rate = Number(debt && debt.monthlyRate || 0);
    if (!(open > 0)) return rate > 0 ? 'installment' : 'one_time';
    if (!(rate > 0)) return 'open_plan';
    const linkedPosts = getDebtLinkedPosts(debt);
    if (linkedPosts.some(isMultiMonthPost)) return 'installment';
    const hasMonthlyHistory = (debt.paymentHistory || []).some((entry) => entry && entry.markedAsMonthly === true);
    if (hasMonthlyHistory && open > 0.005) return 'installment';
    return open > rate + 0.005 ? 'installment' : 'one_time';
  }

  function getDebtPaymentTypeLabel(type) {
    if (type === 'installment') return 'Ratenzahlung';
    if (type === 'one_time') return 'Einmalzahlung';
    if (type === 'open_plan') return 'Ratenplan offen';
    return 'Ratenzahlung';
  }



  function normalizeDebtRateTimeline(debt) {
    if (!debt || typeof debt !== 'object') return [];
    if (!Array.isArray(debt.rateTimeline)) debt.rateTimeline = [];
    ensureAccountLinkField(debt);
    debt.rateTimeline = debt.rateTimeline
      .filter((entry) => entry && isMonthKey(entry.month) && Number.isFinite(Number(entry.amount)))
      .map((entry) => ({
        month: entry.month,
        amount: Math.max(0, Number(entry.amount || 0)),
        pending: entry.pending === true
      }))
      .sort((a, b) => a.month.localeCompare(b.month));
    const cleaned = [];
    debt.rateTimeline.forEach((entry) => {
      const existing = cleaned.find((item) => item.month === entry.month);
      if (existing) {
        existing.amount = entry.amount;
        existing.pending = entry.pending;
      }
      else cleaned.push(entry);
    });
    debt.rateTimeline = cleaned;
    return debt.rateTimeline;
  }

  function getDebtRateForMonth(debt, monthKey = currentMonth) {
    if (!debt) return 0;
    normalizeDebtRateTimeline(debt);
    let rate = Number(debt.monthlyRate || 0);
    debt.rateTimeline.forEach((entry) => {
      if (monthDiff(entry.month, monthKey) >= 0) rate = Number(entry.amount || 0);
    });
    return Math.max(0, Number.isFinite(rate) ? rate : 0);
  }

  function isDebtRatePendingForMonth(debt, monthKey = currentMonth) {
    if (!debt || !isMonthKey(monthKey)) return false;
    normalizeDebtRateTimeline(debt);
    let pending = false;
    debt.rateTimeline.forEach((entry) => {
      if (monthDiff(entry.month, monthKey) >= 0) pending = entry.pending === true;
    });
    return pending;
  }

  const DEBT_PAYMENT_RULE_MODES = ['flexible', 'regular_or_full', 'regular_only', 'payment_info_missing'];

  function getDebtPaymentRuleOptions() {
    return [
      ['flexible', 'Sonderzahlungen erlaubt'],
      ['regular_or_full', 'Nur normale Rate oder alles'],
      ['regular_only', 'Ausschließlich normale Rate'],
      ['payment_info_missing', 'Zahlungsweg noch unbekannt']
    ];
  }

  function inferDebtPaymentRuleMode(debt) {
    if (!debt || typeof debt !== 'object') return 'flexible';
    if (DEBT_PAYMENT_RULE_MODES.includes(debt.paymentRuleMode)) return debt.paymentRuleMode;
    const nameKey = normalizeTextKey(debt.name || '');
    const compactNameKey = nameKey.replace(/[^a-z0-9]/g, '');
    const stored = debt.creditorRule && typeof debt.creditorRule === 'object' ? debt.creditorRule : null;
    if (compactNameKey.includes('huk24')) return 'payment_info_missing';
    if ((nameKey.includes('riverty') && (compactNameKey.includes('az1') || compactNameKey.includes('s19')))
      || compactNameKey.includes('cleverfit')) return 'regular_or_full';
    if (nameKey.includes('kreiskasse') || nameKey.includes('opr')) return 'regular_only';
    if (stored) {
      if (stored.type === 'regular_only_payment_info_missing') return 'payment_info_missing';
      if (stored.type === 'regular_or_full_payoff' || stored.extraPaymentMode === 'full_payoff_only') return 'regular_or_full';
      if (stored.type === 'locked_plan_no_extra' || stored.extraPaymentMode === 'none' || stored.allowExtraPayments === false) return 'regular_only';
    }
    return 'flexible';
  }

  function normalizeDebtPaymentRuleMode(debt) {
    if (!debt || typeof debt !== 'object') return 'flexible';
    debt.paymentRuleMode = inferDebtPaymentRuleMode(debt);
    return debt.paymentRuleMode;
  }

  function getDebtCreditorRule(debt) {
    if (!debt || typeof debt !== 'object') return null;
    const mode = inferDebtPaymentRuleMode(debt);
    if (mode === 'regular_or_full') {
      return {
        type: 'regular_or_full_payoff',
        label: 'Nur die vereinbarte Rate oder die vollständige Gesamtforderung sind möglich. Einzelne Sonderzahlungen werden nicht vorgeschlagen.',
        allowExtraPayments: true,
        allowSnowballTarget: true,
        allowDynamicExtra: false,
        extraPaymentMode: 'full_payoff_only'
      };
    }
    if (mode === 'regular_only' || mode === 'payment_info_missing') {
      const missingInfo = mode === 'payment_info_missing';
      return {
        type: missingInfo ? 'regular_only_payment_info_missing' : 'regular_only',
        label: missingInfo
          ? 'Der Zahlungsweg für freiwillige Zahlungen ist noch nicht bekannt. Deshalb wird nur die vereinbarte Rate eingeplant.'
          : 'Es wird ausschließlich die vereinbarte Rate eingeplant. Sonderzahlungen und Gesamtablösung werden nicht vorgeschlagen.',
        allowExtraPayments: false,
        allowSnowballTarget: false,
        allowDynamicExtra: false,
        extraPaymentMode: 'none'
      };
    }
    return {
      type: 'flexible_extra',
      label: 'Sonderzahlungen, Ratenerhöhungen und eine vollständige Ablösung dürfen vorgeschlagen werden.',
      allowExtraPayments: true,
      allowSnowballTarget: true,
      allowDynamicExtra: true,
      extraPaymentMode: 'flexible'
    };
  }

  function isDebtExtraPaymentAllowed(debt) {
    const rule = getDebtCreditorRule(debt);
    return !(rule && rule.allowExtraPayments === false);
  }

  function isDebtAllowedAsSnowballTarget(debt) {
    const rule = getDebtCreditorRule(debt);
    return !(rule && rule.allowSnowballTarget === false);
  }

  function getDebtExtraPaymentMode(debt) {
    const rule = getDebtCreditorRule(debt);
    if (rule && rule.extraPaymentMode === 'full_payoff_only') return 'full_payoff_only';
    if (rule && (rule.extraPaymentMode === 'none' || rule.allowExtraPayments === false)) return 'none';
    return 'flexible';
  }

  function isDebtFullPayoffOnly(debt) {
    return getDebtExtraPaymentMode(debt) === 'full_payoff_only';
  }

  function canModifyDebtRateForCreditor(debt, monthKey) {
    const rule = getDebtCreditorRule(debt);
    if (!rule) return true;
    const nameKey = normalizeTextKey(debt && debt.name || '');
    if (nameKey.includes('kreiskasse') || nameKey.includes('opr')) {
      // Für diese Forderung bleiben automatische Ratenerhöhungen und
      // Kostenposten-Synchronisierung gesperrt. Manuelle Änderungen der
      // vereinbarten Monatsrate laufen separat über „Rate ändern“.
      return false;
    }
    return true;
  }

  function ensureDebtCreditorRule(debt) {
    if (!debt || typeof debt !== 'object') return null;
    normalizeDebtPaymentRuleMode(debt);
    const rule = getDebtCreditorRule(debt);
    if (rule) {
      debt.creditorRule = {
        type: rule.type,
        label: rule.label,
        allowExtraPayments: rule.allowExtraPayments !== false,
        allowSnowballTarget: rule.allowSnowballTarget !== false,
        allowDynamicExtra: rule.allowDynamicExtra !== false,
        extraPaymentMode: rule.extraPaymentMode || (rule.allowExtraPayments === false ? 'none' : 'flexible')
      };
      return debt.creditorRule;
    }
    return null;
  }

  function setDebtRateFromMonth(debt, month, amount, options = {}) {
    if (!debt || !isMonthKey(month)) return false;
    if (!options.manual && !canModifyDebtRateForCreditor(debt, month)) return false;
    if (!isDebtRateChangeAllowedInMonth(debt, month)) return false;
    const rate = Math.max(0, Number(amount || 0));
    normalizeDebtRateTimeline(debt);
    const existing = debt.rateTimeline.find((entry) => entry.month === month);
    if (existing) {
      existing.amount = rate;
      existing.pending = options.pending === true;
    } else debt.rateTimeline.push({ month, amount: rate, pending: options.pending === true });
    debt.rateTimeline.sort((a, b) => a.month.localeCompare(b.month));
    return true;
  }

  function getDebtRateTimelineText(debt) {
    normalizeDebtRateTimeline(debt);
    if (!debt.rateTimeline.length) return '';
    return debt.rateTimeline.map((entry) => `ab ${formatMonthLabel(entry.month)}: ${euro(Number(entry.amount || 0))}${entry.pending ? ' (beantragt – noch nicht bewilligt)' : ''}`).join(' · ');
  }

  function getNextDebtRateChangeText(debt, fromMonth = currentMonth) {
    normalizeDebtRateTimeline(debt);
    const next = debt.rateTimeline.find((entry) => monthDiff(fromMonth, entry.month) > 0);
    if (!next) return '';
    return `Nächste Änderung: ab ${formatMonthLabel(next.month)} → ${euro(Number(next.amount || 0))}`;
  }

  function getDebtAnnualRateRule(debt) {
    if (!debt || typeof debt !== 'object') return null;
    const nameKey = normalizeTextKey(debt.name || '');
    const stored = debt.rateChangeRule && typeof debt.rateChangeRule === 'object' ? debt.rateChangeRule : null;
    const isMkk = nameKey === 'mkk' || nameKey.includes('mkk') || nameKey.includes('meine krankenkasse');
    if (stored && stored.type === 'annual_review') {
      const month = Math.max(1, Math.min(12, Number(stored.month || 5)));
      const firstAllowedMonth = isMonthKey(stored.firstAllowedMonth) ? stored.firstAllowedMonth : (isMkk ? '2027-05' : '');
      return {
        type: 'annual_review',
        month,
        firstAllowedMonth,
        label: stored.label || `Anpassung nur jährlich zum 01.${String(month).padStart(2, '0')}.`
      };
    }
    if (isMkk) {
      return {
        type: 'annual_review',
        month: 5,
        firstAllowedMonth: '2027-05',
        label: 'MKK: Pflicht-Rate 40 € ab 01.05.2026; erste Ratenprüfung nach 12 Raten, danach nur jährlich zum 01.05. anpassen. Sonderzahlungen und komplette Ablösung bleiben jederzeit möglich.'
      };
    }
    return null;
  }

  function ensureDebtRateChangeRule(debt) {
    if (!debt || typeof debt !== 'object') return null;
    const rule = getDebtAnnualRateRule(debt);
    if (rule) {
      debt.rateChangeRule = { type: 'annual_review', month: rule.month, label: rule.label };
      if (rule.firstAllowedMonth) debt.rateChangeRule.firstAllowedMonth = rule.firstAllowedMonth;
      return debt.rateChangeRule;
    }
    if (debt.rateChangeRule && debt.rateChangeRule.type !== 'annual_review') delete debt.rateChangeRule;
    return null;
  }

  function isDebtRateChangeAllowedInMonth(debt, monthKey) {
    if (!isMonthKey(monthKey)) return false;
    const rule = getDebtAnnualRateRule(debt);
    if (!rule) return true;
    if (rule.firstAllowedMonth && monthDiff(rule.firstAllowedMonth, monthKey) < 0) return false;
    return Number(monthKey.slice(5, 7)) === Number(rule.month);
  }

  function getNextAllowedDebtRateChangeMonth(debt, fromMonth = currentMonth) {
    const rule = getDebtAnnualRateRule(debt);
    if (!rule) return isMonthKey(fromMonth) ? fromMonth : dateToMonthKey(new Date());
    let base = isMonthKey(fromMonth) ? fromMonth : dateToMonthKey(new Date());
    if (rule.firstAllowedMonth && monthDiff(base, rule.firstAllowedMonth) > 0) base = rule.firstAllowedMonth;
    const year = Number(base.slice(0, 4));
    const month = String(rule.month).padStart(2, '0');
    let candidate = `${year}-${month}`;
    if (monthDiff(base, candidate) < 0) candidate = `${year + 1}-${month}`;
    if (rule.firstAllowedMonth && monthDiff(rule.firstAllowedMonth, candidate) < 0) candidate = rule.firstAllowedMonth;
    return candidate;
  }

  function getDebtRateChangeRuleText(debt) {
    const rule = getDebtAnnualRateRule(debt);
    if (!rule) return '';
    return rule.label || `Rate darf nur jährlich zum 01.${String(rule.month).padStart(2, '0')}. geändert werden.`;
  }

  function setDebtRateOnlyForMonth(debt, month, amount, options = {}) {
    if (!debt || !isMonthKey(month)) return false;
    const restoreMonth = addMonths(month, 1);
    const restoreRate = getDebtRateForMonth(debt, restoreMonth);
    const restorePending = isDebtRatePendingForMonth(debt, restoreMonth);
    setDebtRateFromMonth(debt, month, amount, options);
    setDebtRateFromMonth(debt, restoreMonth, restoreRate, { ...options, pending: restorePending });
    normalizeDebtRateTimeline(debt);
    return true;
  }

  function getDebtSyncAmountFromPost(post, monthKey) {
    if (!post || !isMonthKey(monthKey)) return 0;
    ensurePostConfig(post);
    if (!isDue(post, monthKey)) return 0;
    if (Number(post.interval || 1) !== 1) return 0;
    const amount = Number(getEffectiveAmountForMonth(post, monthKey));
    return Number.isFinite(amount) && amount >= 0 ? amount : 0;
  }

  function syncLinkedDebtRateFromPost(post, monthKey = currentMonth, mode = 'future', options = {}) {
    const debt = getLinkedDebtForPost(post);
    if (!debt || !isMonthKey(monthKey)) return false;
    ensureDebtConfig(debt);
    ensurePostConfig(post);
    if (debt.paymentType !== 'installment') return false;
    if (Number(post.interval || 1) !== 1) return false;
    const amount = Number(getEffectiveAmountForMonth(post, monthKey));
    if (!Number.isFinite(amount) || amount < 0) return false;
    const effectiveMonth = mode === 'once' ? monthKey : (isPostPaidForMonth(post, monthKey) ? nextMonth(monthKey) : monthKey);
    const targetAmount = mode === 'once' ? amount : Number(getEffectiveAmountForMonth(post, effectiveMonth));
    if (!Number.isFinite(targetAmount) || targetAmount < 0) return false;
    const previous = getDebtRateForMonth(debt, effectiveMonth);
    if (Math.abs(previous - targetAmount) <= 0.01) return false;
    if (!isDebtRateChangeAllowedInMonth(debt, effectiveMonth)) return false;
    if (mode === 'once') {
      setDebtRateOnlyForMonth(debt, effectiveMonth, targetAmount);
    } else {
      setDebtRateFromMonth(debt, effectiveMonth, targetAmount);
    }
    if (!options.silent) {
      addChangeLog('Schulden', `${debt.name}: Rate automatisch aus ${post.name || 'verknüpftem Posten'} auf ${euro(targetAmount)} ab ${formatMonthLabel(effectiveMonth)} gesetzt`, effectiveMonth);
    }
    return true;
  }

  function syncAllLinkedDebtRatesFromPosts(startMonth, months = 36, options = {}) {
    if (!state || !Array.isArray(state.debts)) return 0;
    const baseMonth = isMonthKey(startMonth) ? startMonth : dateToMonthKey(new Date());
    let changes = 0;
    (state.debts || []).forEach((debt) => {
      ensureDebtConfig(debt);
      if (debt.paymentType !== 'installment') return;
      const linkedPosts = getDebtLinkedPosts(debt).map((item) => item.post || item).filter(Boolean);
      if (!linkedPosts.length) return;
      for (let i = 0; i < months; i += 1) {
        const month = addMonths(baseMonth, i);
        const duePosts = linkedPosts
          .filter((post) => post && Number(post.interval || 1) === 1 && isDue(post, month))
          .filter((post) => Number.isFinite(Number(getEffectiveAmountForMonth(post, month))));
        if (duePosts.length !== 1) continue;
        const post = duePosts[0];
        const amount = Number(getEffectiveAmountForMonth(post, month));
        if (!(amount >= 0)) continue;
        const currentRate = getDebtRateForMonth(debt, month);
        if (Math.abs(currentRate - amount) > 0.01) {
          if (!isDebtRateChangeAllowedInMonth(debt, month)) continue;
          if (!setDebtRateFromMonth(debt, month, amount)) continue;
          changes += 1;
          if (!options.silent) {
            addChangeLog('Schulden', `${debt.name}: Rate aus verknüpftem Posten ${post.name || ''} auf ${euro(amount)} ab ${formatMonthLabel(month)} synchronisiert`, month);
          }
        }
      }
    });
    return changes;
  }

  function advanceDebtNextDueMonthAfterPayment(debt, paidMonth) {
    if (!debt || !isMonthKey(paidMonth)) return;
    if (!isMonthKey(debt.nextDueMonth) || monthDiff(debt.nextDueMonth, paidMonth) >= 0) {
      let candidate = nextMonth(paidMonth);
      for (let i = 0; i < 36 && debt.paidMonths.includes(candidate); i += 1) {
        candidate = nextMonth(candidate);
      }
      debt.nextDueMonth = candidate;
    }
  }

  function isInstallmentDebtForSnowball(debt, monthKey = currentMonth) {
    ensureDebtConfig(debt);
    const open = Number(debt.amountOpen || 0);
    const rate = getDebtRateForMonth(debt, monthKey);
    return debt.paymentType === 'installment' && open > 0 && rate > 0;
  }

  function getSnowballExcludeReason(debt, monthKey = currentMonth) {
    ensureDebtConfig(debt);
    if (!(Number(debt.amountOpen || 0) > 0)) return '';
    if (debt.paymentType === 'one_time') return 'Einmalzahlung';
    if (debt.paymentType === 'open_plan') return 'Ratenplan offen';
    if (!(getDebtRateForMonth(debt, monthKey) > 0)) return 'kein Ratenplan hinterlegt';
    if (!isInstallmentDebtForSnowball(debt, monthKey)) return 'keine laufende Ratenzahlung';
    return '';
  }

  function autoLinkMatchingDebtPosts() {
    if (!state || !Array.isArray(state.debts)) return 0;
    let linked = 0;
    const lists = [state.commonCosts || [], state.personalCosts || []];
    lists.forEach((list) => {
      list.forEach((post) => {
        ensureLinkedDebtField(post);
        if (post.linkedDebtId && state.debts.some((d) => d.id === post.linkedDebtId)) return;
        const match = findDebtByExactName(post.name);
        if (match) {
          post.linkedDebtId = match.id;
          linked += 1;
        }
      });
    });
    return linked;
  }

  function ensureDebtConfig(debt) {
    if (!debt || typeof debt !== 'object') return;
    if (!Array.isArray(debt.paidMonths)) debt.paidMonths = [];
    debt.paidMonths = debt.paidMonths.filter((m, index, arr) => isMonthKey(m) && arr.indexOf(m) === index);
    const open = Number(debt.amountOpen);
    debt.amountOpen = Number.isFinite(open) && open >= 0 ? open : 0;
    const rate = Number(debt.monthlyRate);
    debt.monthlyRate = Number.isFinite(rate) && rate >= 0 ? rate : 0;
    if (!['installment', 'one_time', 'open_plan'].includes(debt.paymentType)) {
      debt.paymentType = inferDebtPaymentType(debt);
    }
    if (debt.paymentType === 'open_plan') debt.monthlyRate = 0;
    if (!['standing_order', 'direct_debit', 'transfer', 'transfer_after_notice'].includes(debt.plannedPaymentMethod)) debt.plannedPaymentMethod = '';
    const dueDay = Number(debt.dueDay);
    debt.dueDay = Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31 ? dueDay : 0;
    normalizeDebtRateTimeline(debt);
    ensureDebtRateChangeRule(debt);
    ensureDebtCreditorRule(debt);
    if (!Array.isArray(debt.paymentHistory)) debt.paymentHistory = [];
    debt.paymentHistory = debt.paymentHistory
      .filter((entry) => entry && isMonthKey(entry.month) && Number.isFinite(Number(entry.amount)))
      .map((entry) => ({
        id: entry.id || generateId(),
        month: entry.month,
        amount: Math.max(0, Number(entry.amount || 0)),
        paymentMethod: normalizeHouseholdPaymentMethod(entry.paymentMethod),
        source: entry.source || 'manuell',
        sourcePostId: typeof entry.sourcePostId === 'string' ? entry.sourcePostId : '',
        note: entry.note || '',
        createdAt: entry.createdAt || '',
        previousNextDueMonth: isMonthKey(entry.previousNextDueMonth) ? entry.previousNextDueMonth : '',
        markedAsMonthly: entry.markedAsMonthly === true,
        accountTransactionId: typeof entry.accountTransactionId === 'string' ? entry.accountTransactionId : '',
        reducedOpenBalance: entry.reducedOpenBalance !== false
      }));
    if (!['monthly', 'annual'].includes(debt.balanceCheckMode)) debt.balanceCheckMode = 'annual';
    if (!Array.isArray(debt.balanceChecks)) debt.balanceChecks = [];
    debt.balanceChecks = debt.balanceChecks
      .filter((entry) => entry && isMonthKey(entry.month) && Number.isFinite(Number(entry.amount)))
      .map((entry) => ({
        id: typeof entry.id === 'string' && entry.id ? entry.id : generateId(),
        month: entry.month,
        amount: Math.max(0, Number(entry.amount || 0)),
        previousAmount: Math.max(0, Number(entry.previousAmount || 0)),
        note: typeof entry.note === 'string' ? entry.note : '',
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
        appliedToOpenBalance: entry.appliedToOpenBalance !== false
      }))
      .sort((a, b) => a.month.localeCompare(b.month));
    if (isMonthKey(debt.completedMonth)) {
      // Bereits abgeschlossen: Abschlussmonat beibehalten.
    } else if (Number(debt.amountOpen || 0) <= 0) {
      const historyMonths = debt.paymentHistory.map((entry) => entry.month).filter(isMonthKey);
      const paidMonths = debt.paidMonths.filter(isMonthKey);
      const allMonths = historyMonths.concat(paidMonths).sort();
      debt.completedMonth = allMonths.length ? allMonths[allMonths.length - 1] : '';
    } else {
      delete debt.completedMonth;
    }
  }

  function getDebtBalanceCheckModeLabel(debt) {
    ensureDebtConfig(debt);
    return debt.balanceCheckMode === 'monthly'
      ? 'Monatlich · Stand einsehbar'
      : 'Jährlich · Stand nicht laufend einsehbar';
  }

  function getLatestDebtBalanceCheck(debt, monthKey = currentMonth) {
    ensureDebtConfig(debt);
    const targetMonth = isMonthKey(monthKey) ? monthKey : currentMonth;
    return (debt.balanceChecks || [])
      .filter((entry) => entry && isMonthKey(entry.month) && entry.month <= targetMonth)
      .sort((a, b) => b.month.localeCompare(a.month))[0] || null;
  }

  function getNextDebtBalanceCheckMonth(debt, monthKey = currentMonth) {
    ensureDebtConfig(debt);
    const targetMonth = isMonthKey(monthKey) ? monthKey : currentMonth;
    const latest = getLatestDebtBalanceCheck(debt, targetMonth);
    if (!latest) return targetMonth;
    return addMonths(latest.month, debt.balanceCheckMode === 'monthly' ? 1 : 12);
  }

  function isDebtBalanceCheckDue(debt, monthKey = currentMonth) {
    ensureDebtConfig(debt);
    if (!(Number(debt.amountOpen || 0) > 0)) return false;
    const targetMonth = isMonthKey(monthKey) ? monthKey : currentMonth;
    const latest = getLatestDebtBalanceCheck(debt, targetMonth);
    if (!latest) return true;
    const interval = debt.balanceCheckMode === 'monthly' ? 1 : 12;
    return monthDiff(latest.month, targetMonth) >= interval;
  }

  function getDueDebtBalanceChecks(monthKey = currentMonth) {
    const targetMonth = isMonthKey(monthKey) ? monthKey : currentMonth;
    return (state.debts || [])
      .filter((debt) => Number(debt && debt.amountOpen || 0) > 0)
      .filter((debt) => isDebtBalanceCheckDue(debt, targetMonth))
      .sort((a, b) => {
        ensureDebtConfig(a);
        ensureDebtConfig(b);
        if (a.balanceCheckMode !== b.balanceCheckMode) return a.balanceCheckMode === 'monthly' ? -1 : 1;
        return String(a.name || '').localeCompare(String(b.name || ''), 'de');
      });
  }

  function getDebtCompletedMonth(debt) {
    ensureDebtConfig(debt);
    if (Number(debt.amountOpen || 0) > 0) return '';
    if (isMonthKey(debt.completedMonth)) return debt.completedMonth;
    const historyMonths = (debt.paymentHistory || []).map((entry) => entry.month).filter(isMonthKey);
    const paidMonths = (debt.paidMonths || []).filter(isMonthKey);
    const allMonths = historyMonths.concat(paidMonths).sort();
    return allMonths.length ? allMonths[allMonths.length - 1] : '';
  }

  function shouldShowDebtInMonth(debt, monthKey) {
    ensureDebtConfig(debt);
    if (Number(debt.amountOpen || 0) > 0) return true;
    const completedMonth = getDebtCompletedMonth(debt);
    if (!completedMonth) return false;
    return monthDiff(completedMonth, monthKey) <= 0;
  }

  function syncDebtPaymentFromPost(post, monthKey) {
    const debt = getLinkedDebtForPost(post);
    if (!debt || !isMonthKey(monthKey)) return false;
    ensureDebtConfig(debt);
    ensurePostConfig(post);
    const postAmount = getDebtSyncAmountFromPost(post, monthKey) || Number(getEffectiveAmountForMonth(post, monthKey) || 0);
    if (!(postAmount > 0)) return false;
    // Wenn der verknüpfte Kostenposten bezahlt wird, ist genau dieser Monatsbetrag maßgeblich.
    // Die Schuld darf nicht bei einer alten Rate hängen bleiben.
    if (debt.paymentType === 'installment') {
      syncLinkedDebtRateFromPost(post, monthKey, 'once', { silent: true });
    }
    return addDebtPayment(debt, {
      month: monthKey,
      amount: postAmount,
      source: `Verknüpfter Posten: ${post.name || 'Posten'}`,
      sourcePostId: post.id || '',
      paymentMethod: post.paymentMethod,
      markAsMonthly: true,
      skipAccountTransaction: true,
      // Der Kostenposten ist in diesem Ablauf bereits bezahlt markiert.
      // Dadurch darf die Gegenrichtung nicht noch einmal eingreifen.
      skipLinkedPostSync: true
    });
  }

  function syncLinkedPostsFromDebtPayment(debt, options = {}) {
    const month = isMonthKey(options.month) ? options.month : currentMonth;
    const paymentAmount = Math.max(0, Number(options.paymentAmount || 0));
    const shouldCloseMonthlyPost = options.markAsMonthly === true || options.debtCompleted === true;
    if (!debt || !isMonthKey(month) || !(paymentAmount > 0) || !shouldCloseMonthlyPost) return false;

    ensureDebtConfig(debt);
    const linkedItems = getLinkedPostsForDebt(debt)
      .filter((item) => item && item.post && isDue(item.post, month))
      .filter((item) => !isPostPaidForMonth(item.post, month));
    if (!linkedItems.length) return false;

    const contractualRate = Math.max(0, Number(getDebtRateForMonth(debt, month) || 0));
    const requestedLinkedAmount = Number(options.linkedPostAmount);
    const linkedAmount = roundMoney(Math.min(
      paymentAmount,
      Number.isFinite(requestedLinkedAmount) && requestedLinkedAmount > 0
        ? requestedLinkedAmount
        : (contractualRate > 0 ? contractualRate : paymentAmount)
    ));
    if (!(linkedAmount > 0)) return false;

    const weightedItems = linkedItems.map((item, index) => ({
      id: item.post.id || `linked-post-${index}`,
      weight: Math.max(0.01, Number(getEffectiveAmountForMonth(item.post, month) || 0))
    }));
    const allocations = splitExactAmount(linkedAmount, weightedItems);
    let syncedCount = 0;

    linkedItems.forEach((item, index) => {
      const post = item.post;
      ensurePostConfig(post);
      const allocationId = post.id || `linked-post-${index}`;
      const amount = Number(allocations[allocationId] || 0);
      if (!(amount > 0)) return;

      const hadAmountOverride = Object.prototype.hasOwnProperty.call(post.amountOverrides, month);
      const previousAmountOverride = hadAmountOverride ? Number(post.amountOverrides[month]) : null;
      setPostAmountForMonth(post, month, amount, 'once');
      setPostPaidForMonth(post, month, true);
      post.debtPaymentSync[month] = {
        debtId: debt.id || '',
        historyId: options.historyId || '',
        amount,
        hadAmountOverride,
        previousAmountOverride: Number.isFinite(previousAmountOverride) ? previousAmountOverride : null
      };
      syncedCount += 1;
    });

    if (syncedCount > 0) {
      addChangeLog(
        'Schulden',
        `${debt.name || 'Schuld'}: ${syncedCount === 1 ? 'verknüpften Kostenposten' : `${syncedCount} verknüpfte Kostenposten`} mit insgesamt ${euro(linkedAmount)} als bezahlt übernommen; keine doppelte Monatsausgabe.`,
        month
      );
      return true;
    }
    return false;
  }

  function resetLinkedPostsFromDebtPayment(debt, monthKey, removedEntries = []) {
    if (!debt || !isMonthKey(monthKey)) return false;
    const removedHistoryIds = new Set((removedEntries || []).map((entry) => entry && entry.id).filter(Boolean));
    let resetCount = 0;
    getLinkedPostsForDebt(debt).forEach(({ post }) => {
      if (!post) return;
      ensurePostConfig(post);
      const syncEntry = post.debtPaymentSync[monthKey];
      if (!syncEntry || (syncEntry.debtId && syncEntry.debtId !== debt.id)) return;
      if (syncEntry.historyId && removedHistoryIds.size > 0 && !removedHistoryIds.has(syncEntry.historyId)) return;

      setPostPaidForMonth(post, monthKey, false);
      if (syncEntry.hadAmountOverride && Number.isFinite(Number(syncEntry.previousAmountOverride))) {
        post.amountOverrides[monthKey] = Number(syncEntry.previousAmountOverride);
      } else {
        delete post.amountOverrides[monthKey];
      }
      delete post.debtPaymentSync[monthKey];
      resetCount += 1;
    });
    if (resetCount > 0) {
      addChangeLog('Schulden', `${debt.name || 'Schuld'}: automatisch gesetzten Bezahlt-Status bei den verknüpften Kosten zurückgesetzt.`, monthKey);
      return true;
    }
    return false;
  }
  function resetDebtPaymentFromPost(post, monthKey) {
    const debt = getLinkedDebtForPost(post);
    if (!debt || !isMonthKey(monthKey)) return false;
    const reset = resetDebtPaymentForMonth(debt, monthKey, {
      sourcePostId: post.id || '',
      sourceLabel: `Verknüpfter Posten: ${post.name || 'Posten'}`
    });
    if (reset || !debt.paidMonths.includes(monthKey)) return reset;
    const hasOtherMonthlyProof = (debt.paymentHistory || []).some((entry) => entry && entry.month === monthKey && entry.markedAsMonthly)
      || getLinkedPostsForDebt(debt).some(({ post: candidate }) => candidate !== post && isPostPaidForMonth(candidate, monthKey));
    if (hasOtherMonthlyProof) return false;
    debt.paidMonths = debt.paidMonths.filter((month) => month !== monthKey);
    if (!debt.nextDueMonth || monthDiff(monthKey, debt.nextDueMonth) > 0) debt.nextDueMonth = monthKey;
    addChangeLog('Schulden', `${debt.name || 'Schuld'}: Bezahlt-Status ohne Zahlungsnachweis für ${formatMonthLabel(monthKey)} zurückgesetzt; Restschuld unverändert.`, monthKey);
    return true;
  }
  function repairMissingDebtPaymentFromPost(post, monthKey, reduceOpenBalance) {
    const debt = getLinkedDebtForPost(post);
    if (!debt || !isMonthKey(monthKey) || !isPostPaidForMonth(post, monthKey)) return false;
    ensureDebtConfig(debt);
    ensurePostConfig(post);
    const sourceLabel = `Verknüpfter Posten: ${post.name || 'Posten'}`;
    const alreadyRecorded = (debt.paymentHistory || []).some((entry) => entry && entry.month === monthKey
      && ((post.id && entry.sourcePostId === post.id) || (!entry.sourcePostId && entry.source === sourceLabel)));
    if (alreadyRecorded) return false;
    const amount = Number(getEffectiveAmountForMonth(post, monthKey) || 0);
    if (!(amount > 0)) return false;
    return addDebtPayment(debt, {
      month: monthKey,
      amount,
      source: sourceLabel,
      sourcePostId: post.id || '',
      paymentMethod: post.paymentMethod,
      note: reduceOpenBalance === false
        ? 'Nachtrag: Zahlung war im gespeicherten Restschuldstand bereits berücksichtigt.'
        : 'Nachtrag aus bereits bezahltem, verknüpftem Kostenposten.',
      markAsMonthly: true,
      allowExistingMonthlyStatus: true,
      reducedOpenBalance: reduceOpenBalance !== false,
      skipAccountTransaction: true,
      skipLinkedPostSync: true
    });
  }
  // ----- Datenmodell und Persistenz -----
  const defaultState = {
    persons: [
      {
        id: 'p1',
        name: 'Benny',
        net: 2300,
        netOverrides: {},
        shift: 0
      },
      {
        id: 'p2',
        name: 'Madeleine',
        net: 2700,
        netOverrides: {},
        shift: 0
      }
    ],
    commonCosts: [],
    personalCosts: [],
    bufferExpenses: [],
    additionalFunds: [],
    taxRefunds: [],
    groceryExpenses: [],
    groceryAdjustments: [],
    groceryWalletDebits: [],
    budgetPoolCredits: [],
    accountBalanceChecks: { groceries: {}, fuel: {} },
    selfEmployment: {
      businessName: '',
      taxMode: 'small_business',
      entries: [],
      recurringExpenses: []
    },
    commonAccount: {
      currentBalance: 0,
      manualBound: 0,
      note: '',
      balanceSnapshots: {},
      contributionOverrides: {},
      contributionsPaid: {},
      contributionPayments: {},
      interestEntries: []
    },
    accountBalanceSnapshots: {},
    accounts: [],
    accountTransfers: [],
    accountTransferTemplates: [],
    monthlyClosings: {},
    reserveAccount: { openingBalance: 0, openingBalanceSet: false, startMonth: '2027-01', pausedMonths: [], transactions: [] },
    changeLog: [],
    debts: [],
    debtIncomeExtraRules: [],
    contracts: [],
    contractSuggestionDismissals: [],
    tankCalc: {
      apiKey: '',
      radiusKm: 5,
      locationQuery: '',
      locationLat: '',
      locationLng: '',
      locationName: '',
      lastRequestAt: '',
      lastApiStatus: '',
      lastApiError: '',
      receipts: [],
      closedMonths: [],
      benny: { kmPerMonth: 0, consumption: 5.5, fuelType: 'diesel', avgPrice: '', autoPrice: '', stationName: '', lastFetch: '', monthlyEntries: [] },
      madeleine: { kmPerMonth: 0, consumption: 7.0, fuelType: 'e5', avgPrice: '', autoPrice: '', stationName: '', lastFetch: '', monthlyEntries: [] }
    },
    budgetTopUps: {
      fuel: { name: 'Tankgeld', startMonth: '2026-07', balances: {}, notes: {} },
      groceries: { name: 'Einkaufsgeld', startMonth: '2026-07', balances: {}, notes: {}, targetAmount: 550, targetStartMonth: '2026-06', targetOverrides: {} },
    },
    appMeta: {
      selectedMonth: '',
      lastAutoMonthCheck: '',
      lastPreparedMonth: '',
      includeApiKeyInBackup: true,
      lastAutomaticBrowserBackupAt: '',
      externalBackupFolderName: '',
      lastExternalBackupAt: '',
      lastBatchPayment: null,
      debtSavingsLedger: []
    }
  };
  let state;
  let stateLoadFailed = false;
  let stateLoadError = '';
  let pendingBackupImportNotice = null;
  const STATE_STORAGE_KEY = 'budgetStateStable';
  const CURRENT_VERSION_STORAGE_KEY = `budgetStateV${APP_VERSION_STORAGE_SUFFIX}`;
  const DEFAULT_TRANSACTION_MONTH = dateToMonthKey(new Date());
  const DEFAULT_SHARED_ACCOUNT_ID = 'account_shared_main';
  const AUTOMATIC_BROWSER_BACKUP_DB_NAME = 'haushaltsplanerAutomaticBackups';
  const AUTOMATIC_BROWSER_BACKUP_STORE_NAME = 'snapshots';
  const AUTOMATIC_BROWSER_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const AUTOMATIC_BROWSER_BACKUP_RETENTION = 30;
  const AUTOMATIC_FUEL_CARRYOVER_NOTE_PREFIX = 'Automatisch aus Tankmonat ';
  let automaticBrowserBackupDbPromise = null;
  let automaticBrowserBackupQueued = false;
  let automaticBrowserBackupInitialized = false;
  const savingsConfig = {
    minFree: 200,
    reservesRatio: 0,
    savingsRatio: 0,
    startMonth: '2027-01',
    reservePotShares: {}
  };
  const snowballConfig = {
    shortTermSkipMonths: 6,
    monthlyTarget: 800,
    monthlyTargetChanges: [
      { startMonth: '2027-01', amount: 835 }
    ],
    monthlyTargetStartMonth: '2026-10',
    incomeLinkedExtraStartMonth: '2027-01',
    incomeLinkedExtraRules: [
      { threshold: 2300, personName: 'Benny' }
    ],
    smallPayoffTopUpLimit: 20
  };

  function getIncomeLinkedDebtExtraRuleSummary() {
    return getIncomeLinkedDebtExtraRules()
      .map((rule) => {
        const threshold = Number(rule.threshold || 0);
        const amountLabel = Number.isInteger(threshold)
          ? `${threshold.toLocaleString('de-DE')} €`
          : euro(threshold);
        return `${String(rule.personName || 'Person').trim()}: ${amountLabel}`;
      })
      .join(' · ');
  }

  function getIncomeLinkedDebtExtraRules() {
    const configuredRules = Array.isArray(state && state.debtIncomeExtraRules)
      ? state.debtIncomeExtraRules
      : [];
    const configured = configuredRules.map((rule) => {
      const person = (state.persons || []).find((entry) => entry && entry.id === rule.personId);
      return {
        personId: rule.personId,
        personName: person ? person.name : (rule.personName || 'Person'),
        threshold: Number(rule.threshold || 0),
        startMonth: rule.startMonth,
        source: 'user'
      };
    });
    const builtIn = (snowballConfig.incomeLinkedExtraRules || []).map((rule) => ({
      ...rule,
      personId: (state.persons || []).find((person) => String(person.name || '').trim().toLowerCase() === String(rule.personName || '').trim().toLowerCase())?.id || '',
      startMonth: snowballConfig.incomeLinkedExtraStartMonth,
      source: 'built-in'
    }));
    const builtInIds = new Set(builtIn.map((rule) => rule.personId).filter(Boolean));
    return builtIn.concat(configured.filter((rule) => !builtInIds.has(rule.personId)));
  }

  function sanitizeStateTextValues(value, seen = new WeakSet()) {
    if (typeof value === 'string') {
      return value
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/</g, '‹')
        .replace(/>/g, '›');
    }
    if (!value || typeof value !== 'object') return value;
    if (seen.has(value)) return value;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach((entry, index) => {
        value[index] = sanitizeStateTextValues(entry, seen);
      });
      return value;
    }
    Object.keys(value).forEach((key) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        delete value[key];
        return;
      }
      value[key] = sanitizeStateTextValues(value[key], seen);
    });
    return value;
  }

  function getStateStorageFallbackKeys() {
    return [
      'budgetStateAutoBackup', CURRENT_VERSION_STORAGE_KEY, 'budgetStateV225', 'budgetStateV224', 'budgetStateV223', 'budgetStateV222', 'budgetStateV221', 'budgetStateV220', 'budgetStateV219', 'budgetStateV218', 'budgetStateV217', 'budgetStateV216', 'budgetStateV215', 'budgetStateV214', 'budgetStateV213', 'budgetStateV212',
      'budgetStateV211','budgetStateV210','budgetStateV209','budgetStateV208','budgetStateV207','budgetStateV206','budgetStateV205','budgetStateV204','budgetStateV203','budgetStateV202','budgetStateV201','budgetStateV200','budgetStateV199','budgetStateV198','budgetStateV197','budgetStateV196','budgetStateV195','budgetStateV194','budgetStateV193','budgetStateV192','budgetStateV191','budgetStateV190','budgetStateV189','budgetStateV188','budgetStateV187','budgetStateV186','budgetStateV185','budgetStateV184','budgetStateV183','budgetStateV182','budgetStateV181','budgetStateV180','budgetStateV179','budgetStateV178','budgetStateV177','budgetStateV176','budgetStateV175','budgetStateV174','budgetStateV173','budgetStateV172','budgetStateV171','budgetStateV170','budgetStateV169','budgetStateV168','budgetStateV167','budgetStateV166','budgetStateV165','budgetStateV164','budgetStateV163','budgetStateV162','budgetStateV161','budgetStateV160','budgetStateV159','budgetStateV158','budgetStateV156','budgetStateV155','budgetStateV153','budgetStateV152','budgetStateV151','budgetStateV150','budgetStateV149','budgetStateV148','budgetStateV146','budgetStateV145','budgetStateV144','budgetStateV143','budgetStateV142','budgetStateV140','budgetStateV139','budgetStateV136','budgetStateV135'
    ].filter((key, index, list) => key && list.indexOf(key) === index);
  }

  function cleanupLegacyStateStorageKeys() {
    const legacyKeys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && /^budgetStateV\d+$/.test(key) && key !== CURRENT_VERSION_STORAGE_KEY) {
        legacyKeys.push(key);
      }
    }
    legacyKeys.forEach((key) => localStorage.removeItem(key));
    return legacyKeys.length;
  }

  function writeStatePayloadToStorage(payload) {
    cleanupLegacyStateStorageKeys();
    const storageKeys = [STATE_STORAGE_KEY, 'budgetStateAutoBackup', CURRENT_VERSION_STORAGE_KEY];
    const previousValues = {};
    storageKeys.forEach((key) => {
      previousValues[key] = localStorage.getItem(key);
    });
    try {
      storageKeys.forEach((key) => {
        localStorage.setItem(key, payload);
      });
    } catch (err) {
      storageKeys.forEach((key) => {
        try {
          if (previousValues[key] === null) localStorage.removeItem(key);
          else localStorage.setItem(key, previousValues[key]);
        } catch (rollbackErr) {
          console.warn('Speicher-Rücksetzung fehlgeschlagen', key, rollbackErr);
        }
      });
      throw err;
    }
  }

  try {
  // Ab 1.96 ist Stable die verbindliche Quelle. Alte Versions-Keys werden nur
  // einmalig zur Rettung genutzt, wenn noch kein gueltiger Stable-State existiert.
  const fallback = getStateStorageFallbackKeys();
  const scoreStatePayload = (obj) => {
    if (!obj || typeof obj !== 'object') return -1;
    return (Array.isArray(obj.commonCosts) ? obj.commonCosts.length * 5 : 0)
      + (Array.isArray(obj.personalCosts) ? obj.personalCosts.length * 5 : 0)
      + (Array.isArray(obj.debts) ? obj.debts.length * 8 : 0)
      + (Array.isArray(obj.contracts) ? obj.contracts.length * 4 : 0)
      + (Array.isArray(obj.accounts) ? obj.accounts.length * 4 : 0)
      + (Array.isArray(obj.taxRefunds) ? obj.taxRefunds.length * 4 : 0)
      + (Array.isArray(obj.groceryExpenses) ? obj.groceryExpenses.length * 2 : 0)
      + (Array.isArray(obj.groceryAdjustments) ? obj.groceryAdjustments.length * 2 : 0)
      + (Array.isArray(obj.budgetPoolCredits) ? obj.budgetPoolCredits.length * 2 : 0)
      + (Array.isArray(obj.smokingExpenses) ? obj.smokingExpenses.length * 2 : 0)
      + (obj.selfEmployment && Array.isArray(obj.selfEmployment.entries) ? obj.selfEmployment.entries.length * 3 : 0)
      + (obj.selfEmployment && Array.isArray(obj.selfEmployment.recurringExpenses) ? obj.selfEmployment.recurringExpenses.length * 2 : 0)
      + (Array.isArray(obj.changeLog) ? Math.min(obj.changeLog.length, 50) : 0)
      + (obj.appMeta && obj.appMeta.selectedMonth ? 2 : 0);
  };
  const readValidStoredState = (key) => {
    const data = localStorage.getItem(key);
    if (!data) return null;
    try {
      const parsed = JSON.parse(data);
      return scoreStatePayload(parsed) >= 0 ? { data, parsed } : null;
    } catch (e) {
      console.warn('Ungültiger Speicherstand ignoriert', key, e);
      return null;
    }
  };
  let saved = '';
  const stableState = readValidStoredState(STATE_STORAGE_KEY);
  if (stableState) {
    saved = stableState.data;
  } else {
    let bestScore = -1;
    for (const key of fallback) {
      const candidate = readValidStoredState(key);
      if (!candidate) continue;
      const score = scoreStatePayload(candidate.parsed);
      if (score > bestScore) {
        bestScore = score;
        saved = candidate.data;
      }
    }
  }
  if (saved) {
    writeStatePayloadToStorage(saved);
  }
  state = saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(defaultState));
    sanitizeStateTextValues(state);
    if (!Array.isArray(state.debtIncomeExtraRules)) state.debtIncomeExtraRules = [];
    state.debtIncomeExtraRules = state.debtIncomeExtraRules
      .filter((rule) => rule && typeof rule === 'object'
        && String(rule.personId || '').trim()
        && isMonthKey(rule.startMonth)
        && Number.isFinite(Number(rule.threshold))
        && Number(rule.threshold) >= 0)
      .map((rule) => ({
        personId: String(rule.personId).trim(),
        personName: String(rule.personName || '').trim(),
        threshold: Number(rule.threshold),
        startMonth: rule.startMonth
      }));
    normalizeAccountBalanceSnapshots();
    removeRetiredSavingsAndSmokingData();
    normalizeReserveAccount();
    if (!state.tankCalc) {
      state.tankCalc = JSON.parse(JSON.stringify(defaultState.tankCalc));
    } else {
      if (typeof state.tankCalc.apiKey !== 'string') state.tankCalc.apiKey = '';
      state.tankCalc.apiKey = extractTankApiKey(state.tankCalc.apiKey);
      if (!state.tankCalc.radiusKm) state.tankCalc.radiusKm = 5;
      if (typeof state.tankCalc.locationQuery !== 'string') state.tankCalc.locationQuery = '';
      if (typeof state.tankCalc.locationLat !== 'string' && typeof state.tankCalc.locationLat !== 'number') state.tankCalc.locationLat = '';
      if (typeof state.tankCalc.locationLng !== 'string' && typeof state.tankCalc.locationLng !== 'number') state.tankCalc.locationLng = '';
      if (typeof state.tankCalc.locationName !== 'string') state.tankCalc.locationName = '';
      if (typeof state.tankCalc.lastRequestAt !== 'string') state.tankCalc.lastRequestAt = '';
      if (typeof state.tankCalc.lastApiStatus !== 'string') state.tankCalc.lastApiStatus = '';
      if (typeof state.tankCalc.lastApiError !== 'string') state.tankCalc.lastApiError = '';
      if (!Array.isArray(state.tankCalc.receipts)) state.tankCalc.receipts = [];
      if (!Array.isArray(state.tankCalc.closedMonths)) state.tankCalc.closedMonths = [];
      if (!state.tankCalc.benny) state.tankCalc.benny = JSON.parse(JSON.stringify(defaultState.tankCalc.benny));
      if (!state.tankCalc.madeleine) state.tankCalc.madeleine = JSON.parse(JSON.stringify(defaultState.tankCalc.madeleine));
      if (!Array.isArray(state.tankCalc.benny.monthlyEntries)) state.tankCalc.benny.monthlyEntries = [];
      if (!Array.isArray(state.tankCalc.madeleine.monthlyEntries)) state.tankCalc.madeleine.monthlyEntries = [];
    }
    if (!Array.isArray(state.bufferExpenses)) state.bufferExpenses = [];
    if (!Array.isArray(state.additionalFunds)) state.additionalFunds = [];
    if (!Array.isArray(state.taxRefunds)) state.taxRefunds = [];
    if (!Array.isArray(state.groceryExpenses)) state.groceryExpenses = [];
    if (!Array.isArray(state.groceryAdjustments)) state.groceryAdjustments = [];
    if (!Array.isArray(state.budgetPoolCredits)) state.budgetPoolCredits = [];
    if (!state.accountBalanceChecks || typeof state.accountBalanceChecks !== 'object' || Array.isArray(state.accountBalanceChecks)) {
      state.accountBalanceChecks = { groceries: {}, fuel: {} };
    }
    ['groceries', 'fuel'].forEach((type) => {
      if (!state.accountBalanceChecks[type] || typeof state.accountBalanceChecks[type] !== 'object' || Array.isArray(state.accountBalanceChecks[type])) {
        state.accountBalanceChecks[type] = {};
      }
      Object.entries(state.accountBalanceChecks[type]).forEach(([month, entry]) => {
        if (!isMonthKey(month) || !entry || !Number.isFinite(Number(entry.amount))) delete state.accountBalanceChecks[type][month];
        else state.accountBalanceChecks[type][month] = {
          amount: roundMoney(Number(entry.amount)),
          recordedAt: typeof entry.recordedAt === 'string' ? entry.recordedAt : ''
        };
      });
    });
    if (!Array.isArray(state.contracts)) state.contracts = [];
    if (!Array.isArray(state.contractSuggestionDismissals)) state.contractSuggestionDismissals = [];
    normalizeSelfEmployment();
    normalizeAllTaxRefunds();
    normalizeGroceryExpenses();
    normalizeGroceryAdjustments();
    normalizeTankClosedMonths();
    normalizeBudgetTopUpsConfig();
    normalizeCommonAccountConfig();
    normalizeAccountsConfig();
    normalizeAccountTransfersConfig();
    normalizeAccountTransferTemplatesConfig();
    if (!state.monthlyClosings || typeof state.monthlyClosings !== 'object') state.monthlyClosings = {};
    if (!Array.isArray(state.changeLog)) state.changeLog = [];
    if (!state.appMeta || typeof state.appMeta !== 'object') state.appMeta = JSON.parse(JSON.stringify(defaultState.appMeta));
    migrateKreiskasseToBennyPersonal();
    migrateKreiskassePayrollPayment();
    normalizeAllPersonConfigs();
    normalizeAllPostConfigs();
    ensureBennyHuk24AdditionalPensionFromOctober2026();
    ensureGroceryMoneyFromJune2026();
    normalizeAllDebtConfigs();
    normalizeContracts();
    autoLinkMatchingDebtPosts();
    migrateConfirmedMayDebtProofsV206();
    migrateCommonContributionPaymentsV221();
    migrateAccountLedgerV213();
    normalizeAppMeta();
    saveState();
  } catch (err) {
    stateLoadFailed = true;
    stateLoadError = err && err.message ? String(err.message) : String(err || 'Unbekannter Ladefehler');
    console.error('Gespeicherter Zustand konnte nicht geladen werden. Der bestehende Browser-Speicher bleibt unangetastet.', err);
    state = JSON.parse(JSON.stringify(defaultState));
  }

  function saveState() {
    try {
      normalizeContracts();
      sanitizeStateTextValues(state);
      const payload = JSON.stringify(state);
      writeStatePayloadToStorage(payload);
      const savedAt = new Date().toISOString();
      localStorage.setItem('budgetStateLastSavedAt', savedAt);
      updateSaveStatus(savedAt);
      if (automaticBrowserBackupInitialized) {
        queueAutomaticBrowserBackup();
      }
      if (state.appMeta && state.appMeta.externalBackupFolderName) {
        queueAutomaticExternalBackup();
      }
      return true;
    } catch (err) {
      console.error('Speichern fehlgeschlagen', err);
      alert('Die App konnte deine Daten im Browser nicht speichern. Bitte exportiere sofort ein Backup unter „Sichern“.');
      return false;
    }
  }

  function removeRetiredSavingsAndSmokingData() {
    // User-managed savings goals and pots are retired. Debt-payoff reserve
    // automation remains in appMeta.debtSavingsLedger and is left untouched.
    state.pots = [];
    state.savingsGoals = [];
    state.reservesSavedMonths = [];
    state.reserveItemSaved = {};
    state.smokingExpenses = [];
    ['commonCosts', 'personalCosts', 'bufferExpenses'].forEach((collection) => {
      if (!Array.isArray(state[collection])) return;
      state[collection] = state[collection].filter((post) => !normalizeTextKey(post && post.name).includes('rauchzeug'));
      state[collection].forEach((post) => {
        if (post && typeof post === 'object') post.linkedSavingsGoalId = '';
      });
    });
    if (state.budgetTopUps && typeof state.budgetTopUps === 'object') delete state.budgetTopUps.smoking;
  }

  function updateSaveStatus(savedAt) {
    const el = document.getElementById('saveStatus');
    if (!el) return;
    const iso = savedAt || localStorage.getItem('budgetStateLastSavedAt') || '';
    if (!iso) {
      el.textContent = 'Noch kein Speicherzeitpunkt';
      return;
    }
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      el.textContent = 'Speicherstatus unklar';
      return;
    }
    el.textContent = 'Gespeichert: ' + d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function normalizeReserveAccount() {
    const raw = state.reserveAccount && typeof state.reserveAccount === 'object' && !Array.isArray(state.reserveAccount)
      ? state.reserveAccount
      : {};
    const startMonth = isMonthKey(raw.startMonth) ? raw.startMonth : '2027-01';
    const pausedMonths = Array.isArray(raw.pausedMonths)
      ? Array.from(new Set(raw.pausedMonths.filter((month) => isMonthKey(month) && month >= startMonth)))
      : [];
    const transactions = Array.isArray(raw.transactions) ? raw.transactions : [];
    raw.openingBalance = Math.max(0, roundMoney(Number(raw.openingBalance || 0)));
    raw.openingBalanceSet = raw.openingBalanceSet === true;
    raw.startMonth = startMonth;
    raw.pausedMonths = pausedMonths;
    raw.transactions = transactions
      .filter((entry) => entry && typeof entry === 'object'
        && /^\d{4}-\d{2}-\d{2}$/.test(String(entry.date || ''))
        && isMonthKey(String(entry.date).slice(0, 7))
        && ['interest', 'deposit', 'expense'].includes(entry.type)
        && Number(entry.amount || 0) > 0)
      .map((entry) => ({
        id: typeof entry.id === 'string' && entry.id ? entry.id : generateId(),
        date: String(entry.date),
        month: String(entry.date).slice(0, 7),
        type: entry.type,
        amount: roundMoney(Number(entry.amount || 0)),
        source: typeof entry.source === 'string' ? entry.source : '',
        personId: typeof entry.personId === 'string' ? entry.personId : '',
        personName: typeof entry.personName === 'string' ? entry.personName : '',
        note: typeof entry.note === 'string' ? entry.note : '',
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString()
      }));
    state.reserveAccount = raw;
  }

  function getReservePerson(name, fallbackIndex) {
    const wanted = normalizeTextKey(name);
    const persons = Array.isArray(state.persons) ? state.persons : [];
    return persons.find((person) => normalizeTextKey(person.name).includes(wanted)) || persons[fallbackIndex] || null;
  }

  function getReserveMonthlyPlan(monthKey) {
    normalizeReserveAccount();
    const account = state.reserveAccount;
    const validMonth = isMonthKey(monthKey) ? monthKey : account.startMonth;
    const paused = account.pausedMonths.includes(validMonth);
    const started = validMonth >= account.startMonth;
    const benny = getReservePerson('benny', 0);
    const madeleine = getReservePerson('madeleine', 1);
    const bennySaved = benny && account.transactions.some((entry) => entry.source === 'monthly-contribution'
      && entry.month === validMonth && entry.personId === benny.id);
    const madeleineSaved = madeleine && account.transactions.some((entry) => entry.source === 'monthly-contribution'
      && entry.month === validMonth && entry.personId === madeleine.id);
    const active = started && !paused;
    return {
      month: validMonth,
      started,
      paused,
      active,
      benny,
      madeleine,
      bennySaved: !!bennySaved,
      madeleineSaved: !!madeleineSaved,
      bennyAmount: active || bennySaved ? 50 : 0,
      madeleineAmount: active || madeleineSaved ? 50 : 0,
      total: (active ? 100 : 0) + (paused ? (bennySaved ? 50 : 0) + (madeleineSaved ? 50 : 0) : 0)
    };
  }

  function getReserveAccountBalance(monthKey = currentMonth) {
    normalizeReserveAccount();
    if (!isMonthKey(monthKey) || monthKey < state.reserveAccount.startMonth) return 0;
    let balance = Number(state.reserveAccount.openingBalance || 0);
    state.reserveAccount.transactions.forEach((entry) => {
      if (entry.month > monthKey) return;
      balance += entry.type === 'expense' ? -Number(entry.amount || 0) : Number(entry.amount || 0);
    });
    return roundMoney(balance);
  }

  function getReserveContributionEntry(monthKey, personId) {
    normalizeReserveAccount();
    return state.reserveAccount.transactions.find((entry) => entry.source === 'monthly-contribution'
      && entry.month === monthKey && entry.personId === personId) || null;
  }

  function toggleReserveContribution(monthKey, person) {
    if (!person || !isMonthKey(monthKey)) return;
    normalizeReserveAccount();
    const account = state.reserveAccount;
    const existing = getReserveContributionEntry(monthKey, person.id);
    if (existing) {
      account.transactions = account.transactions.filter((entry) => entry.id !== existing.id);
      addChangeLog('Rücklagenkonto', person.name + ': bezahlten Monatsbeitrag für ' + formatMonthLabel(monthKey) + ' zurückgenommen.', monthKey);
    } else {
      const plan = getReserveMonthlyPlan(monthKey);
      if (!plan.active) return;
      account.transactions.push({
        id: generateId(),
        date: monthKey + '-01',
        month: monthKey,
        type: 'deposit',
        amount: 50,
        source: 'monthly-contribution',
        personId: person.id,
        personName: person.name,
        note: 'Monatsbeitrag ' + person.name,
        createdAt: new Date().toISOString()
      });
      addChangeLog('Rücklagenkonto', person.name + ': 50,00 € für ' + formatMonthLabel(monthKey) + ' als bezahlt markiert.', monthKey);
    }
    saveState();
    render();
  }

  function toggleReserveMonthPause(monthKey) {
    if (!isMonthKey(monthKey)) return;
    normalizeReserveAccount();
    const account = state.reserveAccount;
    if (monthKey < account.startMonth) return;
    const index = account.pausedMonths.indexOf(monthKey);
    if (index >= 0) {
      account.pausedMonths.splice(index, 1);
      addChangeLog('Rücklagenkonto', 'Monatsbeiträge für ' + formatMonthLabel(monthKey) + ' wieder aktiviert.', monthKey);
    } else {
      account.pausedMonths.push(monthKey);
      addChangeLog('Rücklagenkonto', 'Monatsbeiträge für ' + formatMonthLabel(monthKey) + ' ausgesetzt.', monthKey);
    }
    saveState();
    render();
  }

  function showReserveAccountEntryEditor(type) {
    normalizeReserveAccount();
    const settings = {
      interest: { title: 'Zinsgutschrift eintragen', label: 'Zinsen eintragen', source: 'interest' },
      deposit: { title: 'Zusätzliche Einzahlung eintragen', label: 'Einzahlung buchen', source: 'manual-deposit' },
      expense: { title: 'Ausgabe aus der Rücklage eintragen', label: 'Ausgabe buchen', source: 'manual-expense' }
    }[type];
    if (!settings) return;
    const content = document.createElement('div');
    content.className = 'modal-form';
    const startMonth = state.reserveAccount.startMonth;
    const defaultMonth = currentMonth < startMonth ? startMonth : currentMonth;
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.min = startMonth + '-01';
    dateInput.value = defaultMonth + '-01';
    const amountInput = createMoneyField('');
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.placeholder = type === 'expense' ? 'z. B. Reparatur' : (type === 'interest' ? 'z. B. Zinsgutschrift' : 'Notiz optional');
    content.appendChild(createLabelInput('Buchungstag', dateInput));
    content.appendChild(createLabelInput(type === 'expense' ? 'Ausgabe in €' : (type === 'interest' ? 'Zinsen in €' : 'Einzahlung in €'), amountInput));
    content.appendChild(createLabelInput('Notiz', noteInput));
    showModal(settings.title, content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: settings.label,
        className: type === 'expense' ? 'danger' : 'success',
        onClick: (close) => {
          const amount = parseMoneyInput(amountInput.value);
          const date = String(dateInput.value || '');
          if (!Number.isFinite(amount) || amount <= 0) return alert('Bitte einen positiven Betrag eingeben.');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isMonthKey(date.slice(0, 7)) || date.slice(0, 7) < startMonth) {
            return alert('Bitte ein gültiges Datum ab Januar 2027 eingeben.');
          }
          state.reserveAccount.transactions.push({
            id: generateId(),
            date,
            month: date.slice(0, 7),
            type,
            amount: roundMoney(amount),
            source: settings.source,
            personId: '',
            personName: '',
            note: noteInput.value.trim(),
            createdAt: new Date().toISOString()
          });
          addChangeLog('Rücklagenkonto', settings.title + ': ' + euro(amount) + ' gebucht.', date.slice(0, 7));
          saveState();
          close();
          render();
        }
      }
    ]);
  }

  function deleteReserveAccountEntry(entryId) {
    normalizeReserveAccount();
    const entry = state.reserveAccount.transactions.find((item) => item.id === entryId);
    if (!entry) return;
    state.reserveAccount.transactions = state.reserveAccount.transactions.filter((item) => item.id !== entryId);
    addChangeLog('Rücklagenkonto', 'Buchung gelöscht: ' + (entry.note || entry.personName || entry.type) + '.', entry.month);
    saveState();
    render();
  }

  function renderReserveAccount() {
    if (!reserveSection) return;
    normalizeReserveAccount();
    reserveSection.innerHTML = '';
    const account = state.reserveAccount;
    const plan = getReserveMonthlyPlan(currentMonth);
    const balance = getReserveAccountBalance(currentMonth);
    const monthEntries = account.transactions.filter((entry) => entry.month === currentMonth);
    const interestThisMonth = roundMoney(monthEntries.filter((entry) => entry.type === 'interest')
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0));
    const bennySaved = plan.benny && getReserveContributionEntry(currentMonth, plan.benny.id);
    const madeleineSaved = plan.madeleine && getReserveContributionEntry(currentMonth, plan.madeleine.id);
    const bookedThisMonth = (bennySaved ? 50 : 0) + (madeleineSaved ? 50 : 0);

    const card = createUiEl('div', 'card');
    card.appendChild(createUiEl('h2', '', 'Rücklagenkonto · Madeleines Trade Republic'));
    card.appendChild(createUiEl('p', 'small muted', 'Ab Januar 2027 sind 100 € monatlich eingeplant: 50 € von Benny und 50 € von Madeleine. Die Monatsbeiträge zählen im Monatsbudget mit. Sobald du einen Beitrag als bezahlt markierst, steigt der Rücklagenstand automatisch um 50 €.'));
    card.appendChild(createSummaryMetrics([
      { label: 'Rücklagenstand zum ' + formatMonthLabel(currentMonth), value: euro(balance), kind: balance >= 0 ? 'success' : 'danger' },
      { label: 'Monatsbeitrag geplant', value: euro(plan.total), hint: plan.paused ? 'Diesen Monat ausgesetzt' : (plan.started ? '50 € je Person' : 'Start ab Januar 2027') },
      { label: 'Beitrag bezahlt', value: euro(bookedThisMonth), hint: 'Von ' + euro(plan.total) + ' für diesen Monat' },
      { label: 'Zinsen in diesem Monat', value: euro(interestThisMonth), kind: interestThisMonth > 0 ? 'success' : '' }
    ]));

    if (currentMonth < account.startMonth) {
      const startNotice = createUiEl('div', 'notice info');
      startNotice.textContent = 'Der neue Rücklagenplan startet im Januar 2027. Bis dahin wird kein Monatsbeitrag berechnet.';
      card.appendChild(startNotice);
    }
    if (!account.openingBalanceSet && currentMonth >= account.startMonth) {
      const openingNotice = createUiEl('div', 'notice warning');
      openingNotice.textContent = 'Wenn auf Madeleines Trade-Republic-Konto schon Geld liegt, tragt es unten als Startguthaben zum Januar 2027 ein. Der neue Verlauf wird ab diesem Stand berechnet.';
      card.appendChild(openingNotice);
    }

    const contributionCard = createUiEl('div', 'sub-card');
    contributionCard.appendChild(createUiEl('h3', '', 'Monatsbeiträge'));
    contributionCard.appendChild(createUiEl('p', 'small muted', plan.paused
      ? 'Die Monatsbeiträge sind diesen Monat ausgesetzt. Bereits bezahlte Beiträge bleiben im Rücklagenstand.'
      : 'Klicke pro Person auf „bezahlt“, sobald der 50-€-Beitrag überwiesen wurde. Dann wird er automatisch zum Rücklagenstand addiert.'));
    const contributionRows = createUiEl('div', 'row');
    [
      { person: plan.benny, saved: plan.bennySaved },
      { person: plan.madeleine, saved: plan.madeleineSaved }
    ].filter((item) => item.person).forEach((item) => {
      const button = createActionButton(
        item.saved ? item.person.name + ': 50 € bezahlt · zurücknehmen' : (plan.paused ? item.person.name + ': diesen Monat ausgesetzt' : item.person.name + ': 50 € als bezahlt markieren'),
        item.saved ? 'secondary' : 'success',
        () => toggleReserveContribution(currentMonth, item.person),
        !item.saved && !plan.active
      );
      contributionRows.appendChild(button);
    });
    contributionCard.appendChild(contributionRows);
    const pauseButton = createActionButton(
      plan.paused ? 'Monatsbeiträge wieder aktivieren' : 'Diesen Monat aussetzen',
      plan.paused ? 'secondary' : 'secondary',
      () => toggleReserveMonthPause(currentMonth),
      !plan.started
    );
    contributionCard.appendChild(pauseButton);
    card.appendChild(contributionCard);

    const openingCard = createUiEl('div', 'sub-card');
    openingCard.appendChild(createUiEl('h3', '', 'Startguthaben zum 01.01.2027'));
    openingCard.appendChild(createUiEl('p', 'small muted', 'Tragt hier den bestehenden Stand auf Madeleines Trade-Republic-Konto ein, falls ihr mit einem Guthaben startet.'));
    const openingRow = createUiEl('div', 'row');
    const openingInput = createMoneyField(account.openingBalance);
    openingRow.appendChild(createLabelInput('Startbetrag in €', openingInput));
    openingRow.appendChild(createActionButton('Startguthaben speichern', 'secondary', () => {
      const amount = parseMoneyInput(openingInput.value);
      if (!Number.isFinite(amount) || amount < 0) return alert('Bitte einen gültigen Startbetrag ab 0 € eingeben.');
      account.openingBalance = roundMoney(amount);
      account.openingBalanceSet = true;
      addChangeLog('Rücklagenkonto', 'Startguthaben zum Januar 2027 auf ' + euro(account.openingBalance) + ' gesetzt.', '2027-01');
      saveState();
      render();
    }));
    openingCard.appendChild(openingRow);
    card.appendChild(openingCard);

    const entryActions = createUiEl('div', 'row');
    entryActions.appendChild(createActionButton('Zinsen eintragen', 'success', () => showReserveAccountEntryEditor('interest')));
    entryActions.appendChild(createActionButton('Zusätzliche Einzahlung', 'secondary', () => showReserveAccountEntryEditor('deposit')));
    entryActions.appendChild(createActionButton('Ausgabe eintragen', 'danger', () => showReserveAccountEntryEditor('expense')));
    card.appendChild(entryActions);

    const historyCard = createUiEl('div', 'sub-card');
    historyCard.appendChild(createUiEl('h3', '', 'Buchungen bis ' + formatMonthLabel(currentMonth)));
    const historyTable = document.createElement('table');
    historyTable.className = 'list-table compact-table';
    historyTable.innerHTML = '<thead><tr><th>Datum</th><th>Buchung</th><th>Betrag</th><th>Notiz</th><th>Aktion</th></tr></thead>';
    const historyBody = document.createElement('tbody');
    account.transactions
      .filter((entry) => entry.month <= currentMonth)
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
      .forEach((entry) => {
        const tr = document.createElement('tr');
        const kind = entry.source === 'monthly-contribution' ? 'Monatsbeitrag bezahlt · ' + (entry.personName || 'Person')
          : (entry.type === 'interest' ? 'Zinsgutschrift' : (entry.type === 'expense' ? 'Ausgabe' : 'Einzahlung'));
        const amountText = (entry.type === 'expense' ? '− ' : '+ ') + euro(entry.amount);
        tr.appendChild(createUiEl('td', '', entry.date));
        tr.appendChild(createUiEl('td', '', kind));
        tr.appendChild(createUiEl('td', '', amountText));
        tr.appendChild(createUiEl('td', '', entry.note || '–'));
        const actionCell = createUiEl('td');
        actionCell.appendChild(createActionButton('Löschen', 'danger compact', () => deleteReserveAccountEntry(entry.id)));
        tr.appendChild(actionCell);
        historyBody.appendChild(tr);
      });
    if (!historyBody.children.length) {
      const tr = document.createElement('tr');
      const td = createUiEl('td', 'small muted', currentMonth < account.startMonth ? 'Ab Januar 2027 erscheinen hier eure Buchungen.' : 'Noch keine Buchungen in diesem Rücklagenkonto.');
      td.colSpan = 5;
      tr.appendChild(td);
      historyBody.appendChild(tr);
    }
    historyTable.appendChild(historyBody);
    historyCard.appendChild(historyTable);
    card.appendChild(historyCard);
    reserveSection.appendChild(card);
  }

  function normalizeAppMeta() {
    if (!state.appMeta || typeof state.appMeta !== 'object') {
      state.appMeta = {
        selectedMonth: '',
        lastAutoMonthCheck: '',
        lastPreparedMonth: '',
        includeApiKeyInBackup: true,
        lastAutomaticBrowserBackupAt: '',
        externalBackupFolderName: '',
        lastExternalBackupAt: '',
        lastBatchPayment: null,
        debtPlanLastRecalculatedAt: '',
        debtPlanLastRecalculatedMonth: '',
        debtPlanLastRecalculatedDebtId: '',
        debtPlanLastRecalculatedDebtName: '',
        debtPlanLastImpact: null,
        debtAssistantActionStatus: {},
        smallPayoffTopUpDecisions: {},
        debtSavingsLedger: []
      };
    }
    if (!isMonthKey(state.appMeta.selectedMonth)) state.appMeta.selectedMonth = '';
    if (!isMonthKey(state.appMeta.lastAutoMonthCheck)) state.appMeta.lastAutoMonthCheck = '';
    if (!isMonthKey(state.appMeta.lastPreparedMonth)) state.appMeta.lastPreparedMonth = '';
    if (typeof state.appMeta.lastAutomaticBrowserBackupAt !== 'string') state.appMeta.lastAutomaticBrowserBackupAt = '';
    if (typeof state.appMeta.externalBackupFolderName !== 'string') state.appMeta.externalBackupFolderName = '';
    if (typeof state.appMeta.lastExternalBackupAt !== 'string') state.appMeta.lastExternalBackupAt = '';
    if (typeof state.appMeta.debtPlanLastRecalculatedAt !== 'string') state.appMeta.debtPlanLastRecalculatedAt = '';
    if (!isMonthKey(state.appMeta.debtPlanLastRecalculatedMonth)) state.appMeta.debtPlanLastRecalculatedMonth = '';
    if (typeof state.appMeta.debtPlanLastRecalculatedDebtId !== 'string') state.appMeta.debtPlanLastRecalculatedDebtId = '';
    if (typeof state.appMeta.debtPlanLastRecalculatedDebtName !== 'string') state.appMeta.debtPlanLastRecalculatedDebtName = '';
    if (!state.appMeta.debtPlanLastImpact || typeof state.appMeta.debtPlanLastImpact !== 'object') state.appMeta.debtPlanLastImpact = null;
    if (!state.appMeta.debtAssistantActionStatus || typeof state.appMeta.debtAssistantActionStatus !== 'object' || Array.isArray(state.appMeta.debtAssistantActionStatus)) {
      state.appMeta.debtAssistantActionStatus = {};
    } else {
      state.appMeta.debtAssistantActionStatus = Object.fromEntries(Object.entries(state.appMeta.debtAssistantActionStatus)
        .filter(([key, value]) => typeof key === 'string' && (value === 'later' || value === 'done')));
    }
    if (!state.appMeta.smallPayoffTopUpDecisions || typeof state.appMeta.smallPayoffTopUpDecisions !== 'object' || Array.isArray(state.appMeta.smallPayoffTopUpDecisions)) {
      state.appMeta.smallPayoffTopUpDecisions = {};
    } else {
      state.appMeta.smallPayoffTopUpDecisions = Object.fromEntries(Object.entries(state.appMeta.smallPayoffTopUpDecisions)
        .filter(([key, value]) => typeof key === 'string' && ['approved', 'declined'].includes(value)));
    }
    if (!Array.isArray(state.appMeta.debtSavingsLedger)) state.appMeta.debtSavingsLedger = [];
    state.appMeta.debtSavingsLedger = state.appMeta.debtSavingsLedger
      .filter((entry) => entry && typeof entry === 'object' && isMonthKey(entry.month) && ['deposit', 'withdrawal'].includes(entry.type) && Number(entry.amount || 0) > 0)
      .map((entry) => ({
        id: typeof entry.id === 'string' && entry.id ? entry.id : generateId(),
        month: entry.month,
        type: entry.type,
        amount: roundMoney(Math.max(0, Number(entry.amount || 0))),
        actionKey: typeof entry.actionKey === 'string' ? entry.actionKey : '',
        debtId: typeof entry.debtId === 'string' ? entry.debtId : '',
        debtName: typeof entry.debtName === 'string' ? entry.debtName : '',
        note: typeof entry.note === 'string' ? entry.note : '',
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : new Date().toISOString()
      }));
    if (!state.appMeta.lastBatchPayment || typeof state.appMeta.lastBatchPayment !== 'object') {
      state.appMeta.lastBatchPayment = null;
    } else {
      const batch = state.appMeta.lastBatchPayment;
      if (!isMonthKey(batch.month) || !Array.isArray(batch.items)) state.appMeta.lastBatchPayment = null;
    }
    // Ab 1.29 wird nur noch ein Backup erstellt und der Tank-API-Key ist immer enthalten.
    state.appMeta.includeApiKeyInBackup = true;
  }

  function normalizeBudgetTopUpsConfig() {
    if (!state.budgetTopUps || typeof state.budgetTopUps !== 'object') state.budgetTopUps = {};
    const defaults = {
      fuel: { name: 'Tankgeld', startMonth: '2026-07' },
      groceries: { name: 'Einkaufsgeld', startMonth: '2026-07', targetAmount: 500, targetStartMonth: '2026-06' },
    };
    Object.entries(defaults).forEach(([key, cfg]) => {
      const entry = state.budgetTopUps[key] && typeof state.budgetTopUps[key] === 'object' ? state.budgetTopUps[key] : {};
      entry.name = typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : cfg.name;
      entry.startMonth = isMonthKey(entry.startMonth) ? entry.startMonth : cfg.startMonth;
      if (key === 'groceries') {
        entry.targetAmount = Number.isFinite(Number(entry.targetAmount)) && Number(entry.targetAmount) > 0 ? Number(entry.targetAmount) : Number(cfg.targetAmount || 500);
        entry.targetStartMonth = isMonthKey(entry.targetStartMonth) ? entry.targetStartMonth : (cfg.targetStartMonth || '2026-06');
      }
      if (key === 'groceries') {
        if (!entry.targetOverrides || typeof entry.targetOverrides !== 'object' || Array.isArray(entry.targetOverrides)) entry.targetOverrides = {};
        Object.keys(entry.targetOverrides).forEach((month) => {
          const amount = Number(entry.targetOverrides[month]);
          if (!isMonthKey(month) || !Number.isFinite(amount) || amount < 0) delete entry.targetOverrides[month];
          else entry.targetOverrides[month] = roundMoney(amount);
        });
      }
      if (!entry.balances || typeof entry.balances !== 'object' || Array.isArray(entry.balances)) entry.balances = {};
      if (!entry.notes || typeof entry.notes !== 'object' || Array.isArray(entry.notes)) entry.notes = {};
      Object.keys(entry.balances).forEach((month) => {
        if (!isMonthKey(month)) delete entry.balances[month];
        else entry.balances[month] = Math.max(0, Number(entry.balances[month] || 0));
      });
      Object.keys(entry.notes).forEach((month) => {
        if (!isMonthKey(month)) delete entry.notes[month];
        else entry.notes[month] = String(entry.notes[month] || '');
      });
      state.budgetTopUps[key] = entry;
    });
  }

  function getBudgetTopUpConfig(type) {
    normalizeBudgetTopUpsConfig();
    return state.budgetTopUps[type];
  }

  function getBudgetTopUpBalance(type, monthKey) {
    const cfg = getBudgetTopUpConfig(type);
    return Math.max(0, Number(cfg && cfg.balances && cfg.balances[monthKey] || 0));
  }

  function setBudgetTopUpBalance(type, monthKey, amount, note = '') {
    const cfg = getBudgetTopUpConfig(type);
    if (!isMonthKey(monthKey)) return;
    cfg.balances[monthKey] = Math.max(0, Number(amount || 0));
    cfg.notes[monthKey] = String(note || '');
  }

  function getGroceryTargetOverride(monthKey) {
    const cfg = getBudgetTopUpConfig('groceries');
    if (!isMonthKey(monthKey) || !cfg || !cfg.targetOverrides) return null;
    if (!Object.prototype.hasOwnProperty.call(cfg.targetOverrides, monthKey)) return null;
    const amount = Number(cfg.targetOverrides[monthKey]);
    return Number.isFinite(amount) && amount >= 0 ? roundMoney(amount) : null;
  }

  function setGroceryTargetOverride(monthKey, amount) {
    const cfg = getBudgetTopUpConfig('groceries');
    if (!isMonthKey(monthKey)) return false;
    if (amount == null) {
      delete cfg.targetOverrides[monthKey];
      return true;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) return false;
    cfg.targetOverrides[monthKey] = roundMoney(numericAmount);
    return true;
  }

  function getSmokingTargetOverride(monthKey) {
    const cfg = getBudgetTopUpConfig('smoking');
    if (!isMonthKey(monthKey) || monthKey >= PRIVATE_HOUSEHOLD_ONLY_START_MONTH || !cfg || !cfg.targetOverrides) return null;
    if (!Object.prototype.hasOwnProperty.call(cfg.targetOverrides, monthKey)) return null;
    const amount = Number(cfg.targetOverrides[monthKey]);
    return Number.isFinite(amount) && amount >= 0 ? roundMoney(amount) : null;
  }

  function setSmokingTargetOverride(monthKey, amount) {
    const cfg = getBudgetTopUpConfig('smoking');
    if (!isMonthKey(monthKey) || monthKey >= PRIVATE_HOUSEHOLD_ONLY_START_MONTH) return false;
    if (amount == null) {
      delete cfg.targetOverrides[monthKey];
      return true;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount < 0) return false;
    cfg.targetOverrides[monthKey] = roundMoney(numericAmount);
    return true;
  }

  function isBudgetTopUpActive(type, monthKey) {
    const cfg = getBudgetTopUpConfig(type);
    return isMonthKey(monthKey) && monthDiff(cfg.startMonth, monthKey) >= 0;
  }


  // ----- Kontenverwaltung -----

  function normalizeAccountType(value) {
    const raw = String(value || '').toLowerCase();
    if (['shared', 'gemeinschaft', 'gemeinschaftskonto', 'common'].includes(raw)) return 'shared';
    if (['checking', 'giro', 'girokonto', 'main'].includes(raw)) return 'checking';
    if (['daily', 'tagesgeld', 'savings'].includes(raw)) return 'daily';
    if (['cash', 'bar'].includes(raw)) return 'cash';
    return 'other';
  }

  function getAccountTypeLabel(type) {
    const normalized = normalizeAccountType(type);
    if (normalized === 'shared') return 'Gemeinschaftskonto';
    if (normalized === 'checking') return 'Girokonto';
    if (normalized === 'daily') return 'Tagesgeld';
    if (normalized === 'cash') return 'Bargeld';
    return 'Sonstiges Konto';
  }

  function normalizeAccountOwner(value) {
    const raw = String(value || '').toLowerCase();
    if (raw.includes('madeleine')) return 'madeleine';
    if (raw.includes('benny')) return 'benny';
    if (raw.includes('gemeinsam') || raw.includes('beide')) return 'shared';
    return raw || 'shared';
  }

  function getAccountOwnerLabel(owner) {
    const normalized = normalizeAccountOwner(owner);
    if (normalized === 'benny') return 'Benny';
    if (normalized === 'madeleine') return 'Madeleine';
    if (normalized === 'shared') return 'Gemeinsam';
    return owner || '—';
  }

  function ensureAccountLinkField(item) {
    if (!item || typeof item !== 'object') return;
    if (typeof item.accountId !== 'string') item.accountId = '';
  }

  function getSharedAccount() {
    normalizeAccountsConfig(false);
    return (state.accounts || []).find((a) => a.id === DEFAULT_SHARED_ACCOUNT_ID)
      || (state.accounts || []).find((a) => normalizeAccountType(a.type) === 'shared')
      || null;
  }

  function syncCommonAccountBalanceToSharedAccount() {
    if (!state || !Array.isArray(state.accounts)) return;
    const shared = (state.accounts || []).find((a) => a.id === DEFAULT_SHARED_ACCOUNT_ID)
      || (state.accounts || []).find((a) => normalizeAccountType(a.type) === 'shared');
    if (!shared) return;
    shared.balance = Number(state.commonAccount && state.commonAccount.currentBalance || 0);
    shared.bound = Number(state.commonAccount && state.commonAccount.manualBound || 0);
    shared.note = state.commonAccount && state.commonAccount.note ? state.commonAccount.note : shared.note || '';
  }

  function normalizeAccountsConfig(forceDefaults = true) {
    if (!state) return;
    if (!Array.isArray(state.accounts)) state.accounts = [];
    if (!ACCOUNTS_ENABLED) {
      normalizeCommonAccountConfig();
      state.accounts = state.accounts.filter((acc) => acc && typeof acc === 'object');
      return;
    }
    normalizeCommonAccountConfig();
    state.accounts = state.accounts
      .filter((acc) => acc && typeof acc === 'object')
      .map((acc) => {
        const id = typeof acc.id === 'string' && acc.id ? acc.id : generateId();
        const type = normalizeAccountType(acc.type);
        return {
          id,
          name: typeof acc.name === 'string' && acc.name.trim() ? acc.name.trim() : (type === 'shared' ? 'Gemeinschaftskonto' : 'Konto'),
          type,
          owner: normalizeAccountOwner(acc.owner || (type === 'shared' ? 'shared' : '')),
          balance: Number.isFinite(Number(acc.balance)) ? Number(acc.balance) : 0,
          bound: Math.max(0, Number.isFinite(Number(acc.bound)) ? Number(acc.bound) : 0),
          purpose: typeof acc.purpose === 'string' ? acc.purpose : '',
          interestEnabled: acc.interestEnabled === true,
          note: typeof acc.note === 'string' ? acc.note : '',
          lastReconciledAt: typeof acc.lastReconciledAt === 'string' ? acc.lastReconciledAt : '',
          lastReconciledBalance: Number.isFinite(Number(acc.lastReconciledBalance)) ? Number(acc.lastReconciledBalance) : null,
          lastReconciledNote: typeof acc.lastReconciledNote === 'string' ? acc.lastReconciledNote : '',
          transactions: Array.isArray(acc.transactions) ? acc.transactions.filter((tx) => tx && typeof tx === 'object').map((tx) => ({
            id: typeof tx.id === 'string' && tx.id ? tx.id : generateId(),
            month: isMonthKey(tx.month) ? tx.month : DEFAULT_TRANSACTION_MONTH,
            date: typeof tx.date === 'string' ? tx.date : '',
            type: typeof tx.type === 'string' ? tx.type : 'manual',
            sourceId: typeof tx.sourceId === 'string' ? tx.sourceId : '',
            label: typeof tx.label === 'string' ? tx.label : 'Buchung',
            amount: Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : 0,
            affectsBalance: tx.affectsBalance === true,
            balanceMode: tx.affectsBalance === true ? 'bank' : (typeof tx.balanceMode === 'string' ? tx.balanceMode : 'proof'),
            transferId: typeof tx.transferId === 'string' ? tx.transferId : '',
            note: typeof tx.note === 'string' ? tx.note : '',
            createdAt: typeof tx.createdAt === 'string' ? tx.createdAt : ''
          })) : []
        };
      });

    let shared = state.accounts.find((acc) => acc.id === DEFAULT_SHARED_ACCOUNT_ID)
      || state.accounts.find((acc) => normalizeAccountType(acc.type) === 'shared')
      || state.accounts.find((acc) => String(acc.name || '').toLowerCase().includes('gemeinschaft'));

    if (!shared && forceDefaults !== false) {
      shared = {
        id: DEFAULT_SHARED_ACCOUNT_ID,
        name: 'Gemeinschaftskonto',
        type: 'shared',
        owner: 'shared',
        balance: Number(state.commonAccount.currentBalance || 0),
        bound: Number(state.commonAccount.manualBound || 0),
        purpose: 'Gemeinsame Kosten und Steuererstattung',
        interestEnabled: true,
        note: state.commonAccount.note || 'Alle gemeinsamen Kosten gehen von diesem Konto ab; die Steuererstattung liegt ebenfalls hier.'
      };
      state.accounts.unshift(shared);
    }

    if (shared) {
      shared.id = DEFAULT_SHARED_ACCOUNT_ID;
      shared.name = shared.name || 'Gemeinschaftskonto';
      shared.type = 'shared';
      shared.owner = 'shared';
      if (!shared.purpose) shared.purpose = 'Gemeinsame Kosten und Steuererstattung';
      state.commonAccount.accountId = shared.id;
      // Der alte Gemeinschaftskonto-Bereich bleibt kompatibel, nutzt aber jetzt das Konto als Quelle.
      state.commonAccount.currentBalance = Number(shared.balance || 0);
      state.commonAccount.manualBound = Number(shared.bound || 0);
      if (shared.note && !state.commonAccount.note) state.commonAccount.note = shared.note;
    }

    const sharedId = shared ? shared.id : '';
    if (sharedId) {
      // Eure Regel: Alle gemeinsamen Kosten laufen über das Gemeinschaftskonto.
      (state.commonCosts || []).forEach((post) => {
        ensureAccountLinkField(post);
        post.accountId = sharedId;
      });
      // Die Steuererstattung liegt ebenfalls auf dem Gemeinschaftskonto und wird dort als gebunden betrachtet.
      (state.taxRefunds || []).forEach((refund) => {
        if (refund && typeof refund === 'object') refund.accountId = sharedId;
      });
    }
  }

  function getAccountById(accountId) {
    normalizeAccountsConfig(false);
    return (state.accounts || []).find((acc) => acc.id === accountId) || null;
  }

  function getAccountName(accountId) {
    if (!ACCOUNTS_ENABLED) return 'nicht verwendet';
    if (!accountId) return 'nicht zugeordnet';
    const acc = getAccountById(accountId);
    return acc ? acc.name : 'unbekanntes Konto';
  }

  function getDefaultAccountIdForContext(context, personId = '') {
    normalizeAccountsConfig(false);
    const accounts = state.accounts || [];
    if (context === 'common' || context === 'taxrefund') {
      const shared = accounts.find((acc) => acc.id === DEFAULT_SHARED_ACCOUNT_ID) || accounts.find((acc) => normalizeAccountType(acc.type) === 'shared');
      return shared ? shared.id : '';
    }
    const person = (state.persons || []).find((item) => item.id === personId);
    const owner = normalizeAccountOwner(person ? person.name : personId);
    const ownedChecking = accounts.find((acc) => normalizeAccountOwner(acc.owner) === owner && normalizeAccountType(acc.type) === 'checking');
    if (ownedChecking) return ownedChecking.id;
    const ownedAny = accounts.find((acc) => normalizeAccountOwner(acc.owner) === owner);
    return ownedAny ? ownedAny.id : '';
  }

  function createAccountSelect(value = '', options = {}) {
    if (!ACCOUNTS_ENABLED) {
      const select = document.createElement('select');
      const none = document.createElement('option');
      none.value = '';
      none.textContent = 'Konten deaktiviert';
      select.appendChild(none);
      select.value = '';
      select.disabled = true;
      return select;
    }
    normalizeAccountsConfig(false);
    const select = document.createElement('select');
    if (options.includeNone !== false) {
      const none = document.createElement('option');
      none.value = '';
      none.textContent = 'nicht zugeordnet';
      select.appendChild(none);
    }
    (state.accounts || []).forEach((acc) => {
      const opt = document.createElement('option');
      opt.value = acc.id;
      opt.textContent = `${acc.name} · ${getAccountTypeLabel(acc.type)}`;
      select.appendChild(opt);
    });
    select.value = value || '';
    return select;
  }

  function appendTransferBookingFields(content, refs, editPost) {
    if (!ACCOUNTS_ENABLED) {
      if (refs) {
        refs.bookingTypeSelect = null;
        refs.transferToAccountSelect = null;
      }
      return;
    }
    const row = document.createElement('div');
    row.className = 'row transfer-booking-row';
    refs.bookingTypeSelect = document.createElement('select');
    refs.bookingTypeSelect.innerHTML = '<option value="expense">Normale Zahlung / Ausgabe</option><option value="transfer">Umbuchung zwischen Konten</option>';
    refs.bookingTypeSelect.value = editPost && editPost.bookingType === 'transfer' ? 'transfer' : 'expense';
    refs.transferToAccountSelect = createAccountSelect(editPost && editPost.transferToAccountId ? editPost.transferToAccountId : '', { includeNone: true });
    row.appendChild(createLabelInput('Buchungsart', refs.bookingTypeSelect));
    row.appendChild(createLabelInput('Zielkonto bei Umbuchung', refs.transferToAccountSelect));
    content.appendChild(row);
    const hint = document.createElement('p');
    hint.className = 'small muted transfer-booking-hint';
    hint.textContent = 'Bei „Umbuchung“ wird beim Bezahlt-Markieren keine Ausgabe gebucht, sondern Geld vom Zahlungskonto auf das Zielkonto verschoben.';
    content.appendChild(hint);
    const sync = () => {
      refs.transferToAccountSelect.disabled = refs.bookingTypeSelect.value !== 'transfer';
      hint.style.display = refs.bookingTypeSelect.value === 'transfer' ? '' : 'none';
    };
    refs.bookingTypeSelect.addEventListener('change', sync);
    sync();
  }

  function applyTransferBookingFieldsToPost(post, refs) {
    if (!post) return true;
    if (!ACCOUNTS_ENABLED || !refs || !refs.bookingTypeSelect) {
      post.bookingType = 'expense';
      post.transferToAccountId = '';
      return true;
    }
    post.bookingType = refs.bookingTypeSelect.value === 'transfer' ? 'transfer' : 'expense';
    post.transferToAccountId = refs.transferToAccountSelect ? (refs.transferToAccountSelect.value || '') : '';
    if (post.bookingType === 'transfer') {
      if (!post.accountId) { alert('Für eine Umbuchung muss ein Zahlungskonto/Von-Konto ausgewählt sein.'); return false; }
      if (!post.transferToAccountId) { alert('Für eine Umbuchung muss ein Zielkonto ausgewählt sein.'); return false; }
      if (post.accountId === post.transferToAccountId) { alert('Bei einer Umbuchung müssen Zahlungskonto und Zielkonto unterschiedlich sein.'); return false; }
    }
    return true;
  }

  function getAssignedOpenPaymentsForAccount(accountId, monthKey = currentMonth) {
    const rows = [];
    if (!accountId || !isMonthKey(monthKey)) return rows;
    const addPostRows = (items, group) => {
      (items || []).forEach((post) => {
        ensurePostConfig(post);
        if (post.accountId !== accountId) return;
        const due = isDue(post, monthKey);
        const paid = isPostPaidForMonth(post, monthKey);
        if (!due || paid) return;
        rows.push({ group, name: post.name || 'Posten', amount: Number(getEffectiveAmountForMonth(post, monthKey) || 0) });
      });
    };
    addPostRows(state.commonCosts, 'Gemeinsame Kosten');
    addPostRows(state.personalCosts, 'Persönliche Ausgaben');
    addPostRows(state.bufferExpenses, 'Sonstige Ausgaben');
    const linkedDebtIds = new Set([...(state.commonCosts || []), ...(state.personalCosts || []), ...(state.bufferExpenses || [])].map((p) => p && p.linkedDebtId).filter(Boolean));
    (state.debts || []).forEach((debt) => {
      ensureDebtConfig(debt);
      if (debt.accountId !== accountId || linkedDebtIds.has(debt.id)) return;
      const open = getDebtOpenAmountForMonth(debt, monthKey);
      if (open > 0.005) rows.push({ group: 'Schulden', name: debt.name || 'Schuld', amount: open });
    });
    return rows;
  }

  function getPaidButUnbookedRowsForAccount(accountId, monthKey = currentMonth) {
    const rows = [];
    if (!accountId || !isMonthKey(monthKey)) return rows;
    const addPaidPosts = (items, group) => {
      (items || []).forEach((post) => {
        ensurePostConfig(post);
        const resolvedAccountId = post.accountId || inferAccountIdForPost(post);
        if (resolvedAccountId !== accountId) return;
        if (!isDue(post, monthKey) || !isPostPaidForMonth(post, monthKey)) return;
        const sourceId = getPostAccountTransactionSource(post, monthKey);
        const isBooked = isPostBookedForMonth(post, monthKey);
        if (isBooked) return;
        const balanceDebited = !!getPostAccountBalanceDebit(post, monthKey);
        rows.push({ group, name: post.name || 'Posten', amount: Number(getEffectiveAmountForMonth(post, monthKey) || 0), sourceId, postId: post.id || '', accountId: resolvedAccountId, balanceDebited });
      });
    };
    addPaidPosts(state.commonCosts, 'Gemeinsame Kosten');
    addPaidPosts(state.personalCosts, 'Persönliche Ausgaben');
    addPaidPosts(state.bufferExpenses, 'Sonstige Ausgaben');
    if (accountId === DEFAULT_SHARED_ACCOUNT_ID) {
      (state.taxRefunds || []).forEach((refund) => {
        const refundAccountId = refund.accountId || DEFAULT_SHARED_ACCOUNT_ID;
        if (refundAccountId !== accountId) return;
        (refund.purchases || []).forEach((purchase) => {
          const sourceId = `taxrefund-purchase:${refund.id}:${purchase.id}`;
          const isBooked = !!findAccountTransactionBySource(sourceId);
          if (isBooked) return;
          rows.push({ group: 'Steuererstattung', name: purchase.name || 'Ausgabe aus Steuererstattung', amount: Number(purchase.amount || 0), sourceId });
        });
      });
    }
    return rows.filter((row) => Number(row.amount || 0) > 0.005);
  }


  function getAccountAvailability(account, monthKey = currentMonth) {
    const openRows = getAssignedOpenPaymentsForAccount(account && account.id, monthKey);
    const paidUnbookedRows = getPaidButUnbookedRowsForAccount(account && account.id, monthKey);
    const balance = Number(account && account.balance || 0);
    const manualBound = Math.max(0, Number(account && account.bound || 0));
    const taxRefundBound = account && account.id === DEFAULT_SHARED_ACCOUNT_ID ? getTaxRefundRemainingTotal() : 0;
    const intervalReserve = account && account.id === DEFAULT_SHARED_ACCOUNT_ID ? getCommonAccountIntervalReserve(monthKey) : { total: 0 };
    const intervalReserveBound = Math.max(0, Number(intervalReserve && intervalReserve.total || 0));
    const savingsGoalBound = getSavingsGoalBoundForAccount(account && account.id);
    const bound = manualBound + taxRefundBound + intervalReserveBound + savingsGoalBound;
    const open = openRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const paidUnbooked = paidUnbookedRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    // Bezahlte, aber nicht gebuchte Posten sind ein Hinweis auf fehlende Historie.
    // Der Kontoabzug kann bereits direkt beim Bezahlt-Status ausgefuehrt worden sein.
    const after = balance - bound - open;
    return {
      balance,
      bound,
      manualBound,
      taxRefundBound,
      intervalReserveBound,
      savingsGoalBound,
      open,
      paidUnbooked,
      after,
      available: Math.max(after, 0),
      missing: Math.max(-after, 0),
      rows: openRows,
      paidUnbookedRows
    };
  }

  function renderAccountAvailabilityCard(account) {
    const data = getAccountAvailability(account, currentMonth);
    const reserved = data.bound + data.open;
    const card = document.createElement('div');
    card.className = `account-card account-availability-card ${data.missing > 0.005 ? 'needs-money' : 'ok'}`;
    const top = document.createElement('div');
    top.className = 'account-card-head';
    const titleWrap = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = account.name || 'Konto';
    const meta = document.createElement('div');
    meta.className = 'small muted';
    meta.textContent = `${getAccountTypeLabel(account.type)} · ${getAccountOwnerLabel(account.owner)}`;
    titleWrap.appendChild(title);
    titleWrap.appendChild(meta);
    const status = document.createElement('span');
    status.className = `pill ${data.missing > 0.005 ? 'danger' : 'success'}`;
    status.textContent = data.missing > 0.005 ? `Fehlt ${euro(data.missing)}` : `Verfügbar ${euro(data.available)}`;
    top.appendChild(titleWrap);
    top.appendChild(status);
    card.appendChild(top);
    card.appendChild(createSummaryMetrics([
      { label: 'Bankstand', value: euro(data.balance) },
      { label: 'Reserviert/offen', value: euro(reserved), kind: reserved > 0.005 ? 'warning' : 'success', hint: `Gebunden ${euro(data.bound)} · offen ${euro(data.open)}` },
      { label: data.missing > 0.005 ? 'Fehlt' : 'Verfügbar', value: euro(data.missing > 0.005 ? data.missing : data.available), kind: data.missing > 0.005 ? 'danger' : 'success', hint: 'Nach Reservierungen und offenen Zahlungen.' }
    ]));
    const actions = document.createElement('div');
    actions.className = 'account-card-actions';
    const addAction = (label, className, onClick, disabled = false) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = className;
      btn.textContent = label;
      btn.disabled = disabled;
      btn.addEventListener('click', onClick);
      actions.appendChild(btn);
    };
    addAction('Abgleichen', 'primary small-action', () => showAccountReconcileEditor(account));
    addAction('Buchungen', 'secondary small-action', () => showAccountTransactions(account));
    addAction('Bearbeiten', 'secondary small-action', () => showAccountEditor(account));
    if (data.rows.length) {
      addAction('Offene Posten', 'secondary small-action', () => showAccountOpenItems(account, data.rows));
    }
    card.appendChild(actions);
    if (account.lastReconciledAt) {
      const rec = document.createElement('p');
      rec.className = 'small muted account-reconcile-note';
      const d = new Date(account.lastReconciledAt);
      const when = Number.isNaN(d.getTime()) ? account.lastReconciledAt : d.toLocaleDateString('de-DE');
      rec.textContent = `Zuletzt abgeglichen: ${when}${account.lastReconciledBalance !== null && account.lastReconciledBalance !== undefined ? ' · ' + euro(account.lastReconciledBalance) : ''}`;
      card.appendChild(rec);
    }
    const reserveLines = [];
    if (data.manualBound > 0.005) reserveLines.push({ label: 'Manuell gebunden', amount: data.manualBound });
    if (data.taxRefundBound > 0.005) reserveLines.push({ label: 'Steuererstattung gebunden', amount: data.taxRefundBound });
    if (data.intervalReserveBound > 0.005) reserveLines.push({ label: 'Intervall-Rücklage', amount: data.intervalReserveBound });
    if (data.savingsGoalBound > 0.005) reserveLines.push({ label: 'Rücklagen-Posten', amount: data.savingsGoalBound });
    if (data.open > 0.005) reserveLines.push({ label: `Offene Zahlungen (${data.rows.length})`, amount: data.open });
    if (data.paidUnbooked > 0.005) reserveLines.push({ label: 'Nur Status, ohne Historie', amount: data.paidUnbooked });
    if (reserveLines.length) {
      const reserveDetails = document.createElement('details');
      reserveDetails.className = 'compact-details account-quick-details';
      const reserveSummary = document.createElement('summary');
      reserveSummary.textContent = 'Reservierung aufschlüsseln';
      reserveDetails.appendChild(reserveSummary);
      const reserveList = document.createElement('div');
      reserveList.className = 'mini-list';
      reserveLines.forEach((lineData) => {
        const line = document.createElement('div');
        line.className = 'mini-list-row';
        line.innerHTML = `<span><strong>${lineData.label}</strong></span><b>${euro(lineData.amount)}</b>`;
        reserveList.appendChild(line);
      });
      reserveDetails.appendChild(reserveList);
      card.appendChild(reserveDetails);
    } else {
      const ok = document.createElement('p');
      ok.className = 'small muted account-simple-note';
      ok.textContent = 'Keine offenen oder gebundenen Beträge auf diesem Konto.';
      card.appendChild(ok);
    }
    if (data.rows.length) {
      const details = document.createElement('details');
      details.className = 'compact-details account-open-details';
      const summary = document.createElement('summary');
      summary.textContent = `${data.rows.length} offene Posten anzeigen`;
      details.appendChild(summary);
      const list = document.createElement('div');
      list.className = 'mini-list';
      data.rows.slice(0, 6).forEach((row) => {
        const line = document.createElement('div');
        line.className = 'mini-list-row';
        line.innerHTML = `<span><strong>${row.name}</strong><small>${row.group}</small></span><b>${euro(row.amount)}</b>`;
        list.appendChild(line);
      });
      if (data.rows.length > 6) {
        const more = document.createElement('div');
        more.className = 'small muted';
        more.textContent = `+ ${data.rows.length - 6} weitere Posten`;
        list.appendChild(more);
      }
      details.appendChild(list);
      card.appendChild(details);
    } else {
      const ok = document.createElement('p');
      ok.className = 'small muted';
      ok.textContent = 'Für diesen Monat sind diesem Konto keine offenen Zahlungen zugeordnet.';
      card.appendChild(ok);
    }
    if (data.paidUnbookedRows && data.paidUnbookedRows.length) {
      const warn = document.createElement('details');
      warn.className = 'compact-details account-open-details';
      const summary = document.createElement('summary');
      summary.textContent = `${data.paidUnbookedRows.length} nur als bezahlt markierte Posten anzeigen`;
      warn.appendChild(summary);
      const list = document.createElement('div');
      list.className = 'mini-list';
      data.paidUnbookedRows.forEach((row) => {
        const line = document.createElement('div');
        line.className = 'mini-list-row warning-row';
        const note = row.balanceDebited
          ? 'Kontostand bereits abgezogen, keine Historienbuchung'
          : 'Status gesetzt, keine Historienbuchung gewünscht';
        line.innerHTML = `<span><strong>${row.name}</strong><small>${row.group} · ${note}</small></span><b>${euro(row.amount)}</b>`;
        list.appendChild(line);
      });
      warn.appendChild(list);
      card.appendChild(warn);
    }
    return card;
  }

  function renderAccountsManagementCard() {
    normalizeAccountsConfig();
    const card = document.createElement('div');
    card.className = 'card accounts-card';
    const header = document.createElement('div');
    header.className = 'row';
    const title = document.createElement('h2');
    title.textContent = 'Konten';
    title.style.flex = '1 1 auto';
    const transferBtn = document.createElement('button');
    transferBtn.className = 'secondary';
    transferBtn.textContent = 'Umbuchung';
    transferBtn.addEventListener('click', () => showAccountTransferEditor());
    const addBtn = document.createElement('button');
    addBtn.className = 'primary';
    addBtn.textContent = '+ Konto';
    addBtn.addEventListener('click', () => showAccountEditor());
    header.appendChild(title);
    header.appendChild(transferBtn);
    header.appendChild(addBtn);
    card.appendChild(header);

    const hint = document.createElement('p');
    hint.className = 'small muted account-simple-note';
    hint.textContent = 'Pflege hier nur echte Bankstände. Offene Zahlungen und gebundene Beträge senken nur die Verfügbarkeit, nicht automatisch den Bankstand.';
    card.appendChild(hint);

    normalizeAccountTransfersConfig();
    normalizeAccountTransferTemplatesConfig();
    const transferTools = document.createElement('details');
    transferTools.className = 'compact-details account-advanced-details';
    const transferToolsSummary = document.createElement('summary');
    transferToolsSummary.textContent = 'Umbuchungen und Vorlagen anzeigen';
    transferTools.appendChild(transferToolsSummary);
    const transferToolsContent = document.createElement('div');
    transferToolsContent.className = 'account-advanced-stack';
    const transferHint = document.createElement('p');
    transferHint.className = 'small muted';
    transferHint.textContent = 'Umbuchungen ändern immer beide Konten: beim Quellkonto runter, beim Zielkonto rauf. Hier findest du die gespeicherten Vorlagen und den Verlauf.';
    transferToolsContent.appendChild(transferHint);
    transferTools.appendChild(transferToolsContent);
    let hasTransferTools = false;
    if ((state.accountTransferTemplates || []).length) {
      const tplDetails = document.createElement('details');
      tplDetails.className = 'compact-details';
      const tplSummary = document.createElement('summary');
      tplSummary.textContent = 'Umbuchungsvorlagen anzeigen';
      tplDetails.appendChild(tplSummary);
      const tplTable = document.createElement('table');
      tplTable.className = 'list-table compact-table';
      tplTable.innerHTML = '<thead><tr><th>Vorlage</th><th>Von</th><th>Nach</th><th>Betrag</th><th>Status</th><th></th></tr></thead>';
      const tplBody = document.createElement('tbody');
      (state.accountTransferTemplates || []).forEach((tpl) => {
        const tr = document.createElement('tr');
        const done = wasTemplateTransferredInMonth(tpl.id, currentMonth);
        tr.innerHTML = `<td>${tpl.name}</td><td>${getAccountName(tpl.fromAccountId)}</td><td>${getAccountName(tpl.toAccountId)}</td><td>${euro(tpl.amount)}</td><td>${done ? '<span class="pill success">erledigt</span>' : '<span class="pill warning">offen</span>'}</td><td></td>`;
        const action = document.createElement('div');
        action.className = 'transfer-template-actions';
        const run = document.createElement('button');
        run.className = 'primary small-action';
        run.textContent = 'Ausführen';
        run.disabled = done;
        run.addEventListener('click', () => { if (addAccountTransferFromTemplate(tpl.id, currentMonth)) { saveState(); render(); } });
        const del = document.createElement('button');
        del.className = 'danger small-action';
        del.textContent = 'Löschen';
        del.addEventListener('click', () => { if (confirm('Umbuchungsvorlage löschen?') && deleteAccountTransferTemplate(tpl.id)) { saveState(); render(); } });
        action.appendChild(run);
        action.appendChild(del);
        tr.children[5].appendChild(action);
        tplBody.appendChild(tr);
      });
      tplTable.appendChild(tplBody);
      tplDetails.appendChild(tplTable);
      transferToolsContent.appendChild(tplDetails);
      hasTransferTools = true;
    }

    if ((state.accountTransfers || []).length) {
      const transferDetails = document.createElement('details');
      transferDetails.className = 'compact-details';
      const transferSummary = document.createElement('summary');
      transferSummary.textContent = 'Letzte Umbuchungen anzeigen';
      transferDetails.appendChild(transferSummary);
      const transferTable = document.createElement('table');
      transferTable.className = 'list-table compact-table';
      transferTable.innerHTML = '<thead><tr><th>Monat</th><th>Von</th><th>Nach</th><th>Betrag</th><th>Notiz</th><th></th></tr></thead>';
      const transferBody = document.createElement('tbody');
      (state.accountTransfers || []).slice().sort((a, b) => (b.month || '').localeCompare(a.month || '')).slice(0, 8).forEach((trf) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${formatMonthLabel(trf.month)}</td><td>${getAccountName(trf.fromAccountId)}</td><td>${getAccountName(trf.toAccountId)}</td><td>${euro(trf.amount)}</td><td>${trf.note || '-'}</td><td></td>`;
        const del = document.createElement('button');
        del.className = 'danger small-action';
        del.textContent = 'Rückgängig';
        del.addEventListener('click', () => { if (confirm('Umbuchung rückgängig machen?')) { deleteAccountTransfer(trf.id); saveState(); render(); } });
        tr.children[5].appendChild(del);
        transferBody.appendChild(tr);
      });
      transferTable.appendChild(transferBody);
      transferDetails.appendChild(transferTable);
      transferToolsContent.appendChild(transferDetails);
      hasTransferTools = true;
    }

    const accountStats = (state.accounts || []).map((account) => ({ account, data: getAccountAvailability(account, currentMonth) }));
    const totals = accountStats.reduce((acc, row) => {
      acc.balance += row.data.balance;
      acc.bound += row.data.bound;
      acc.open += row.data.open;
      acc.available += row.data.available;
      acc.missing += row.data.missing;
      return acc;
    }, { balance: 0, bound: 0, open: 0, available: 0, missing: 0 });
    card.appendChild(createSummaryMetrics([
      { label: 'Kontostand gesamt', value: euro(totals.balance) },
      { label: 'Reserviert/offen', value: euro(totals.bound + totals.open), kind: (totals.bound + totals.open) > 0 ? 'warning' : 'success', hint: `Gebunden ${euro(totals.bound)} · offen ${euro(totals.open)}` },
      { label: totals.missing > 0.005 ? 'Fehlt gesamt' : 'Verfügbar gesamt', value: euro(totals.missing > 0.005 ? totals.missing : totals.available), kind: totals.missing > 0.005 ? 'danger' : 'success', hint: totals.missing > 0.005 ? 'Bei mindestens einem Konto reicht der aktuelle Stand nicht.' : 'Nach gebundenen Beträgen und offenen Zahlungen.' }
    ]));

    const accountGrid = document.createElement('div');
    accountGrid.className = 'account-grid account-availability-grid';
    accountStats.forEach(({ account }) => accountGrid.appendChild(renderAccountAvailabilityCard(account)));
    card.appendChild(accountGrid);

    const dailyPlan = getCommonIntervalDailySavingsPlan(currentMonth);
    const dailyWrap = document.createElement('details');
    dailyWrap.className = 'compact-details account-advanced-details daily-savings-wrap';
    dailyWrap.open = dailyPlan.missing > 0.005 || (dailyPlan.target > 0.005 && !dailyPlan.accounts.length);
    const dailyWrapSummary = document.createElement('summary');
    const dailyStatus = dailyPlan.missing > 0.005
      ? `fehlt ${euro(dailyPlan.missing)}`
      : `Soll ${euro(dailyPlan.target)}`;
    dailyWrapSummary.textContent = `Tagesgeld-Soll anzeigen (${dailyStatus})`;
    dailyWrap.appendChild(dailyWrapSummary);
    const dailyBox = document.createElement('div');
    dailyBox.className = `sub-card daily-savings-plan ${dailyPlan.missing > 0.005 ? 'needs-money' : 'ok'}`;
    const dailyTitle = document.createElement('h3');
    dailyTitle.textContent = 'Tagesgeld-Soll für nicht-monatliche gemeinsame Kosten';
    dailyBox.appendChild(dailyTitle);
    const dailyHint = document.createElement('p');
    dailyHint.className = 'small muted';
    dailyHint.textContent = 'Zeigt, welcher Betrag rechnerisch auf dem Tagesgeldkonto liegen sollte. Bei jeder nicht-monatlichen Zahlung zählt der aktuelle Anspar-Zyklus bis einschließlich Fälligkeitsmonat; der letzte Anteil wird also im Fälligkeitsmonat mit dem gemeinsamen Monatsanteil eingeplant.';
    dailyBox.appendChild(dailyHint);
    const accountNames = dailyPlan.accounts.length
      ? dailyPlan.accounts.map((account) => account.name || 'Tagesgeld').join(' · ')
      : 'Kein Tagesgeldkonto angelegt';
    dailyBox.appendChild(createSummaryMetrics([
      { label: 'Soll auf Tagesgeld', value: euro(dailyPlan.target), kind: dailyPlan.target > 0.005 ? 'warning' : 'success', hint: accountNames },
      { label: 'Ist auf Tagesgeld', value: dailyPlan.accounts.length ? euro(dailyPlan.actualBalance) : '—', kind: dailyPlan.accounts.length ? 'success' : 'warning' },
      { label: dailyPlan.missing > 0.005 ? 'Fehlt auf Tagesgeld' : 'Über Soll', value: euro(dailyPlan.missing > 0.005 ? dailyPlan.missing : dailyPlan.surplus), kind: dailyPlan.missing > 0.005 ? 'danger' : 'success' },
      { label: 'Aktueller Monatsanteil', value: euro(dailyPlan.currentMonthShare), hint: 'Dieser Anteil steckt im Monatsanteil der gemeinsamen Kosten.' }
    ]));
    if (dailyPlan.target > 0.005 && !dailyPlan.accounts.length) {
      const dailyWarning = createUiEl('div', 'notice warning daily-plan-warning');
      dailyWarning.innerHTML = '<strong>Tagesgeldkonto fehlt.</strong><br><span class="small muted">Lege in den Konten ein Konto mit Typ „Tagesgeld“ an oder markiere ein vorhandenes Konto so. Dann kann die App den Sollstand direkt mit dem echten Tagesgeld-Kontostand vergleichen.</span>';
      dailyBox.appendChild(dailyWarning);
    }
    if (dailyPlan.rows.length) {
      const dailyDetails = document.createElement('details');
      dailyDetails.className = 'compact-details';
      const dailySummary = document.createElement('summary');
      dailySummary.textContent = 'Berechnung anzeigen';
      dailyDetails.appendChild(dailySummary);
      const dailyTable = document.createElement('table');
      dailyTable.className = 'list-table compact-table';
      dailyTable.innerHTML = '<thead><tr><th>Posten</th><th>Fälligkeit</th><th>Monatsanteil</th><th>Anteile im Soll</th><th>Soll</th><th>Hinweis</th></tr></thead>';
      const dailyBody = document.createElement('tbody');
      dailyPlan.rows.forEach((rowData) => {
        const tr = document.createElement('tr');
        const hintText = rowData.includesDueMonthShare
          ? 'Fälligkeitsmonat zählt als letzter Anteil'
          : 'angesparter Anteil bis zum ausgewählten Monat';
        tr.innerHTML = `<td>${rowData.item.name}</td><td>${formatMonthLabel(rowData.nextDue)}</td><td>${euro(rowData.monthlyPart)}</td><td>${rowData.monthsBuilt} von ${rowData.interval}</td><td>${euro(rowData.reserve)}</td><td>${hintText}</td>`;
        dailyBody.appendChild(tr);
      });
      dailyTable.appendChild(dailyBody);
      dailyDetails.appendChild(dailyTable);
      dailyBox.appendChild(dailyDetails);
    } else {
      const emptyDaily = document.createElement('p');
      emptyDaily.className = 'small muted';
      emptyDaily.textContent = 'Für den ausgewählten Monat gibt es keine aufzubauenden Anteile für nicht-monatliche gemeinsame Kosten.';
      dailyBox.appendChild(emptyDaily);
    }
    dailyWrap.appendChild(dailyBox);
    card.appendChild(dailyWrap);

    if (hasTransferTools) {
      card.appendChild(transferTools);
    }

    const table = document.createElement('table');
    table.className = 'list-table compact-table';
    table.innerHTML = '<thead><tr><th>Konto</th><th>Typ</th><th>Besitzer</th><th>Kontostand</th><th>Gebunden</th><th>Offen</th><th>Verfügbar</th><th>Fehlt</th><th>Aktion</th></tr></thead>';
    const body = document.createElement('tbody');
    accountStats.forEach(({ account, data }) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><strong>${account.name}</strong>${account.purpose ? `<div class="small muted">${account.purpose}</div>` : ''}</td><td>${getAccountTypeLabel(account.type)}</td><td>${getAccountOwnerLabel(account.owner)}</td><td>${euro(data.balance)}</td><td>${euro(data.bound)}</td><td>${euro(data.open)}</td><td class="success-text">${euro(data.available)}</td><td class="${data.missing > 0.005 ? 'danger-text' : 'muted'}">${data.missing > 0.005 ? euro(data.missing) : '—'}</td><td></td>`;
      const actionCell = tr.children[8];
      actionCell.appendChild(createActionMenu([
        { label: 'Bearbeiten', className: 'primary', onClick: () => showAccountEditor(account) },
        { label: 'Buchungen anzeigen', className: 'secondary', onClick: () => showAccountTransactions(account) },
        { label: 'Kontostand abgleichen', className: 'secondary', onClick: () => showAccountReconcileEditor(account) },
        { label: 'Offene Posten anzeigen', className: 'secondary', disabled: data.rows.length === 0, onClick: () => showAccountOpenItems(account, data.rows) },
        { label: 'Löschen', className: 'danger', disabled: account.id === DEFAULT_SHARED_ACCOUNT_ID, onClick: () => deleteAccount(account.id) }
      ]));
      body.appendChild(tr);
    });
    table.appendChild(body);
    const tableDetails = document.createElement('details');
    tableDetails.className = 'compact-details account-advanced-details';
    const tableSummary = document.createElement('summary');
    tableSummary.textContent = 'Erweiterte Kontentabelle anzeigen';
    tableDetails.appendChild(tableSummary);
    tableDetails.appendChild(table);
    card.appendChild(tableDetails);
    return card;
  }


  function showAccountTransferEditor() {
    normalizeAccountsConfig();
    normalizeAccountTransferTemplatesConfig();
    const accounts = state.accounts || [];
    if (accounts.length < 2) {
      alert('Bitte zuerst mindestens zwei Konten anlegen.');
      return;
    }
    const content = document.createElement('div');
    content.className = 'modal-form';

    if ((state.accountTransferTemplates || []).length) {
      const templateRow = document.createElement('div');
      templateRow.className = 'row';
      const templateSelect = document.createElement('select');
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = 'Vorlage auswählen';
      templateSelect.appendChild(blank);
      state.accountTransferTemplates.forEach((tpl) => {
        const opt = document.createElement('option');
        opt.value = tpl.id;
        opt.textContent = `${tpl.name} · ${euro(tpl.amount)}`;
        templateSelect.appendChild(opt);
      });
      templateRow.appendChild(createLabelInput('Vorlage', templateSelect));
      content.appendChild(templateRow);
      templateSelect.addEventListener('change', () => {
        const tpl = state.accountTransferTemplates.find((item) => item.id === templateSelect.value);
        if (!tpl) return;
        fromSelect.value = tpl.fromAccountId;
        toSelect.value = tpl.toAccountId;
        amountInput.value = Number(tpl.amount || 0).toFixed(2);
        noteInput.value = tpl.note || tpl.name || '';
        dayInput.value = String(tpl.dayOfMonth || 1);
        updateTransferWarning();
      });
    }

    const row1 = document.createElement('div');
    row1.className = 'row';
    const fromSelect = createAccountSelect('', { includeNone: false });
    const toSelect = createAccountSelect('', { includeNone: false });
    if (accounts[0]) fromSelect.value = accounts[0].id;
    if (accounts[1]) toSelect.value = accounts[1].id;
    row1.appendChild(createLabelInput('Von Konto', fromSelect));
    row1.appendChild(createLabelInput('Auf Konto', toSelect));
    content.appendChild(row1);

    const row2 = document.createElement('div');
    row2.className = 'row';
    const amountInput = document.createElement('input');
    amountInput.type = 'text';
    amountInput.inputMode = 'decimal';
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.value = new Date().toISOString().slice(0, 10);
    const dayInput = document.createElement('input');
    dayInput.type = 'number';
    dayInput.min = '1';
    dayInput.max = '31';
    dayInput.step = '1';
    dayInput.value = '1';
    row2.appendChild(createLabelInput('Betrag', amountInput));
    row2.appendChild(createLabelInput('Datum', dateInput));
    row2.appendChild(createLabelInput('Vorlagen-Tag', dayInput));
    content.appendChild(row2);

    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.placeholder = 'Notiz optional, z. B. Anteil Gemeinschaftskonto';
    content.appendChild(createLabelInput('Notiz', noteInput));

    const templateCheckLabel = document.createElement('label');
    templateCheckLabel.className = 'check-line';
    const templateCheck = document.createElement('input');
    templateCheck.type = 'checkbox';
    templateCheckLabel.appendChild(templateCheck);
    templateCheckLabel.appendChild(document.createTextNode(' Als monatliche Umbuchungsvorlage speichern'));
    content.appendChild(templateCheckLabel);

    const warn = document.createElement('div');
    warn.className = 'notice';
    content.appendChild(warn);
    const updateTransferWarning = () => {
      const amount = parseMoneyInput(amountInput.value);
      const text = getTransferAccountWarning(fromSelect.value, amount);
      warn.className = text && text.includes('Minus') ? 'notice warning' : 'notice success';
      warn.textContent = text || 'Wähle Konto und Betrag, um die Auswirkung zu sehen.';
    };
    [fromSelect, toSelect, amountInput].forEach((el) => el.addEventListener('input', updateTransferWarning));
    [fromSelect, toSelect].forEach((el) => el.addEventListener('change', updateTransferWarning));
    updateTransferWarning();

    showModal('Umbuchung zwischen Konten', content, [
      { label: 'Abbrechen', className: 'secondary' },
      { label: 'Umbuchen', className: 'primary', onClick: (close) => {
        const amount = parseMoneyInput(amountInput.value);
        if (!(amount > 0)) return alert('Bitte einen Betrag größer als 0 eintragen.');
        if (!fromSelect.value || !toSelect.value || fromSelect.value === toSelect.value) return alert('Bitte zwei unterschiedliche Konten auswählen.');
        if (templateCheck.checked) {
          addAccountTransferTemplate({
            name: noteInput.value || `${getAccountName(fromSelect.value)} → ${getAccountName(toSelect.value)}`,
            fromAccountId: fromSelect.value,
            toAccountId: toSelect.value,
            amount,
            dayOfMonth: Number(dayInput.value || 1),
            note: noteInput.value || '',
            isMonthly: true
          });
        }
        if (addAccountTransfer(fromSelect.value, toSelect.value, amount, noteInput.value || '', currentMonth, dateInput.value || '')) {
          saveState();
          close();
          render();
        }
      } }
    ]);
  }

  function showAccountOpenItems(account, rows) {
    const content = document.createElement('div');
    content.className = 'modal-form';
    if (!rows || !rows.length) {
      const p = document.createElement('p');
      p.textContent = 'Keine offenen zugeordneten Posten in diesem Monat.';
      content.appendChild(p);
    } else {
      const table = document.createElement('table');
      table.className = 'list-table compact-table';
      table.innerHTML = '<thead><tr><th>Bereich</th><th>Posten</th><th>Betrag</th></tr></thead>';
      const body = document.createElement('tbody');
      rows.forEach((row) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${row.group}</td><td>${row.name}</td><td>${euro(row.amount)}</td>`;
        body.appendChild(tr);
      });
      table.appendChild(body);
      content.appendChild(table);
    }
    showModal(`Offene Posten · ${account.name}`, content, [{ label: 'Schließen', className: 'secondary' }]);
  }

  function showAccountEditor(account) {
    normalizeAccountsConfig();
    const isNew = !account;
    const item = account || { id: generateId(), name: '', type: 'checking', owner: 'shared', balance: 0, bound: 0, purpose: '', interestEnabled: false, note: '' };
    const content = document.createElement('div');
    content.className = 'modal-form';
    const row1 = document.createElement('div');
    row1.className = 'row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = item.name || '';
    const typeSelect = document.createElement('select');
    typeSelect.innerHTML = '<option value="checking">Girokonto</option><option value="daily">Tagesgeld</option><option value="shared">Gemeinschaftskonto</option><option value="cash">Bargeld</option><option value="other">Sonstiges</option>';
    typeSelect.value = normalizeAccountType(item.type);
    if (item.id === DEFAULT_SHARED_ACCOUNT_ID) typeSelect.disabled = true;
    row1.appendChild(createLabelInput('Kontoname', nameInput));
    row1.appendChild(createLabelInput('Kontotyp', typeSelect));
    content.appendChild(row1);

    const row2 = document.createElement('div');
    row2.className = 'row';
    const ownerSelect = document.createElement('select');
    ownerSelect.innerHTML = '<option value="shared">Gemeinsam</option><option value="benny">Benny</option><option value="madeleine">Madeleine</option><option value="other">Sonstiges</option>';
    ownerSelect.value = normalizeAccountOwner(item.owner);
    if (item.id === DEFAULT_SHARED_ACCOUNT_ID) ownerSelect.disabled = true;
    const balanceInput = document.createElement('input');
    balanceInput.type = 'text';
    balanceInput.inputMode = 'decimal';
    balanceInput.value = formatNumberInput(item.balance);
    row2.appendChild(createLabelInput('Besitzer', ownerSelect));
    row2.appendChild(createLabelInput('Aktueller Kontostand', balanceInput));
    content.appendChild(row2);

    const row3 = document.createElement('div');
    row3.className = 'row';
    const boundInput = document.createElement('input');
    boundInput.type = 'text';
    boundInput.inputMode = 'decimal';
    boundInput.value = formatNumberInput(item.bound);
    const purposeInput = document.createElement('input');
    purposeInput.type = 'text';
    purposeInput.value = item.purpose || '';
    row3.appendChild(createLabelInput('Gebunden / reserviert', boundInput));
    row3.appendChild(createLabelInput('Zweck', purposeInput));
    content.appendChild(row3);

    const interestLabel = document.createElement('label');
    const interestCheck = document.createElement('input');
    interestCheck.type = 'checkbox';
    interestCheck.checked = item.interestEnabled === true;
    interestLabel.appendChild(interestCheck);
    interestLabel.appendChild(document.createTextNode(' Zinsen auf diesem Konto erfassen'));
    content.appendChild(interestLabel);

    const noteInput = document.createElement('textarea');
    noteInput.rows = 2;
    noteInput.value = item.note || '';
    content.appendChild(createLabelInput('Notiz', noteInput));

    if (item.id === DEFAULT_SHARED_ACCOUNT_ID) {
      const info = document.createElement('div');
      info.className = 'notice success';
      info.textContent = 'Dieses Konto ist fest das Gemeinschaftskonto. Gemeinsame Kosten und Steuererstattung werden automatisch hier zugeordnet.';
      content.appendChild(info);
    }

    showModal(isNew ? 'Konto hinzufügen' : 'Konto bearbeiten', content, [
      { label: 'Abbrechen', className: 'secondary' },
      { label: 'Speichern', className: 'primary', onClick: (close) => {
        const name = nameInput.value.trim();
        if (!name) { alert('Bitte einen Kontonamen eintragen.'); return; }
        item.name = name;
        item.type = item.id === DEFAULT_SHARED_ACCOUNT_ID ? 'shared' : normalizeAccountType(typeSelect.value);
        item.owner = item.id === DEFAULT_SHARED_ACCOUNT_ID ? 'shared' : normalizeAccountOwner(ownerSelect.value);
        const balance = parseMoneyInput(balanceInput.value);
        const bound = parseMoneyInput(boundInput.value);
        if (!Number.isFinite(balance)) { alert('Bitte einen gültigen aktuellen Kontostand eintragen.'); return; }
        if (!Number.isFinite(bound) || bound < 0) { alert('Bitte einen gültigen gebundenen Betrag eintragen.'); return; }
        item.balance = balance;
        item.bound = bound;
        item.purpose = purposeInput.value || '';
        item.interestEnabled = interestCheck.checked;
        item.note = noteInput.value || '';
        if (isNew) state.accounts.push(item);
        if (item.id === DEFAULT_SHARED_ACCOUNT_ID || item.type === 'shared') {
          state.commonAccount.currentBalance = item.balance;
          state.commonAccount.manualBound = item.bound;
          state.commonAccount.note = item.note;
        }
        normalizeAccountsConfig();
        saveState();
        close();
        render();
      } }
    ]);
  }

  function deleteAccount(accountId) {
    if (!accountId || accountId === DEFAULT_SHARED_ACCOUNT_ID) return;
    const used = [];
    const checkList = (items, label) => (items || []).forEach((item) => { if (item.accountId === accountId) used.push(`${label}: ${item.name || 'Posten'}`); });
    checkList(state.commonCosts, 'Gemeinsame Kosten');
    checkList(state.personalCosts, 'Persönliche Ausgaben');
    checkList(state.bufferExpenses, 'Sonstige Ausgaben');
    (state.debts || []).forEach((debt) => { if (debt.accountId === accountId) used.push(`Schuld: ${debt.name || 'Schuld'}`); });
    if (used.length && !confirm(`Dieses Konto ist noch ${used.length} Posten zugeordnet. Konto trotzdem löschen und Zuordnungen entfernen?`)) return;
    [state.personalCosts, state.bufferExpenses, state.debts].forEach((list) => (list || []).forEach((item) => { if (item.accountId === accountId) item.accountId = ''; }));
    state.accounts = (state.accounts || []).filter((acc) => acc.id !== accountId);
    normalizeAccountsConfig();
    saveState();
    render();
  }


  function normalizeCommonAccountConfig() {
    if (!state.commonAccount || typeof state.commonAccount !== 'object' || Array.isArray(state.commonAccount)) {
      state.commonAccount = {};
    }
    const ca = state.commonAccount;
    ca.currentBalance = Number.isFinite(Number(ca.currentBalance)) ? Number(ca.currentBalance) : 0;
    ca.manualBound = Number.isFinite(Number(ca.manualBound)) ? Number(ca.manualBound) : 0;
    if (ca.manualBound < 0) ca.manualBound = 0;
    if (typeof ca.note !== 'string') ca.note = '';
    if (!ca.balanceSnapshots || typeof ca.balanceSnapshots !== 'object' || Array.isArray(ca.balanceSnapshots)) ca.balanceSnapshots = {};
    Object.keys(ca.balanceSnapshots).forEach((month) => {
      const snapshot = ca.balanceSnapshots[month];
      if (!isMonthKey(month) || !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
        delete ca.balanceSnapshots[month];
        return;
      }
      const amount = Number(snapshot.amount);
      if (!Number.isFinite(amount) || amount < 0) {
        delete ca.balanceSnapshots[month];
        return;
      }
      ca.balanceSnapshots[month] = {
        amount: roundMoney(amount),
        recordedAt: typeof snapshot.recordedAt === 'string' ? snapshot.recordedAt : ''
      };
    });
    if (!ca.contributionOverrides || typeof ca.contributionOverrides !== 'object' || Array.isArray(ca.contributionOverrides)) ca.contributionOverrides = {};
    Object.keys(ca.contributionOverrides).forEach((month) => {
      const monthMap = ca.contributionOverrides[month];
      if (!isMonthKey(month) || !monthMap || typeof monthMap !== 'object' || Array.isArray(monthMap)) {
        delete ca.contributionOverrides[month];
        return;
      }
      Object.keys(monthMap).forEach((personId) => {
        const amount = Number(monthMap[personId]);
        if (!Number.isFinite(amount) || amount < 0) delete monthMap[personId];
        else monthMap[personId] = roundMoney(amount);
      });
      if (!Object.keys(monthMap).length) delete ca.contributionOverrides[month];
    });
    if (!ca.contributionsPaid || typeof ca.contributionsPaid !== 'object' || Array.isArray(ca.contributionsPaid)) ca.contributionsPaid = {};
    Object.keys(ca.contributionsPaid).forEach((month) => {
      if (!isMonthKey(month) || !ca.contributionsPaid[month] || typeof ca.contributionsPaid[month] !== 'object') {
        delete ca.contributionsPaid[month];
      }
    });
    if (!ca.contributionPayments || typeof ca.contributionPayments !== 'object' || Array.isArray(ca.contributionPayments)) ca.contributionPayments = {};
    Object.keys(ca.contributionPayments).forEach((month) => {
      const monthMap = ca.contributionPayments[month];
      if (!isMonthKey(month) || !monthMap || typeof monthMap !== 'object' || Array.isArray(monthMap)) {
        delete ca.contributionPayments[month];
        return;
      }
      Object.keys(monthMap).forEach((personId) => {
        const raw = monthMap[personId];
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
          delete monthMap[personId];
          return;
        }
        const amount = Number(raw.amount || 0);
        if (!(amount > 0)) {
          delete monthMap[personId];
          return;
        }
        monthMap[personId] = {
          paid: raw.paid !== false,
          amount: roundMoney(amount),
          lockedAt: typeof raw.lockedAt === 'string' ? raw.lockedAt : '',
          source: typeof raw.source === 'string' ? raw.source : 'status',
          transferId: typeof raw.transferId === 'string' ? raw.transferId : ''
        };
      });
      if (!Object.keys(monthMap).length) delete ca.contributionPayments[month];
    });
    if (!Array.isArray(ca.interestEntries)) ca.interestEntries = [];
    ca.interestEntries = ca.interestEntries
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => ({
        id: entry.id || generateId(),
        month: isMonthKey(entry.month) ? entry.month : (isMonthKey(entry.receivedMonth) ? entry.receivedMonth : DEFAULT_TRANSACTION_MONTH),
        amount: Number.isFinite(Number(entry.amount)) ? Number(entry.amount) : 0,
        receivedDate: typeof entry.receivedDate === 'string' ? entry.receivedDate : '',
        note: typeof entry.note === 'string' ? entry.note : '',
        transactionId: typeof entry.transactionId === 'string' ? entry.transactionId : ''
      }))
      .filter((entry) => entry.amount !== 0);
  }

  function getTaxRefundRemainingTotal() {
    if (!Array.isArray(state.taxRefunds)) return 0;
    return state.taxRefunds.reduce((sum, refund) => {
      const amount = Number(refund && refund.amount || 0);
      const purchases = Array.isArray(refund && refund.purchases) ? refund.purchases : [];
      const used = purchases.reduce((pSum, p) => pSum + Number(p && p.amount || 0), 0);
      return sum + Math.max(amount - used, 0);
    }, 0);
  }

  function getCommonAccountBalanceSnapshot(monthKey) {
    normalizeCommonAccountConfig();
    if (!isMonthKey(monthKey)) return null;
    return state.commonAccount.balanceSnapshots[monthKey] || null;
  }

  function saveCommonAccountBalanceSnapshot(monthKey, amount) {
    normalizeCommonAccountConfig();
    const value = Number(amount);
    if (!isMonthKey(monthKey) || !Number.isFinite(value) || value < 0) return false;
    state.commonAccount.balanceSnapshots[monthKey] = {
      amount: roundMoney(value),
      recordedAt: new Date().toISOString()
    };
    return true;
  }

  function getCommonAccountContributionMap(monthKey) {
    normalizeCommonAccountConfig();
    if (!state.commonAccount.contributionsPaid[monthKey]) state.commonAccount.contributionsPaid[monthKey] = {};
    return state.commonAccount.contributionsPaid[monthKey];
  }

  function getCommonAccountContributionPaymentMap(monthKey) {
    normalizeCommonAccountConfig();
    if (!state.commonAccount.contributionPayments[monthKey]) state.commonAccount.contributionPayments[monthKey] = {};
    return state.commonAccount.contributionPayments[monthKey];
  }

  function getManualCommonContribution(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return null;
    normalizeCommonAccountConfig();
    const monthMap = state.commonAccount.contributionOverrides[monthKey];
    if (!monthMap || !Object.prototype.hasOwnProperty.call(monthMap, personId)) return null;
    const amount = Number(monthMap[personId]);
    return Number.isFinite(amount) && amount >= 0 ? roundMoney(amount) : null;
  }

  function setManualCommonContribution(monthKey, personId, amount) {
    if (!isMonthKey(monthKey) || !personId) return false;
    const value = Number(amount);
    if (!Number.isFinite(value) || value < 0) return false;
    normalizeCommonAccountConfig();
    if (!state.commonAccount.contributionOverrides[monthKey]) state.commonAccount.contributionOverrides[monthKey] = {};
    state.commonAccount.contributionOverrides[monthKey][personId] = roundMoney(value);
    return true;
  }

  function clearManualCommonContribution(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return;
    normalizeCommonAccountConfig();
    const monthMap = state.commonAccount.contributionOverrides[monthKey];
    if (!monthMap) return;
    delete monthMap[personId];
    if (!Object.keys(monthMap).length) delete state.commonAccount.contributionOverrides[monthKey];
  }

  function getContributionTransferForPerson(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return null;
    normalizeAccountTransfersConfig();
    const sourceId = `contribution:${personId}:${monthKey}:transfer`;
    return (state.accountTransfers || []).find((tr) => tr && tr.sourceId === sourceId) || null;
  }

  function getCurrentContributionAmountForPerson(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return 0;
    const details = computeMonthDetails(monthKey);
    const row = (details.personsData || []).find((pd) => pd.person && pd.person.id === personId);
    return row ? roundMoney(Number(row.commonShare || 0)) : 0;
  }

  function getCommonAccountContributionPayment(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return null;
    const map = getCommonAccountContributionPaymentMap(monthKey);
    const entry = map[personId];
    if (entry && entry.paid !== false && Number(entry.amount || 0) > 0) {
      return entry;
    }
    const transfer = getContributionTransferForPerson(monthKey, personId);
    if (transfer && Number(transfer.amount || 0) > 0) {
      return {
        paid: true,
        amount: roundMoney(Number(transfer.amount || 0)),
        lockedAt: transfer.date || '',
        source: 'transfer',
        transferId: transfer.id || ''
      };
    }
    return null;
  }

  function lockCommonAccountContributionPayment(monthKey, personId, amount, options = {}) {
    if (!isMonthKey(monthKey) || !personId) return null;
    const transfer = getContributionTransferForPerson(monthKey, personId);
    const existing = getCommonAccountContributionPayment(monthKey, personId);
    const value = roundMoney(Number(amount || 0) || Number(transfer && transfer.amount || 0) || Number(existing && existing.amount || 0) || getCurrentContributionAmountForPerson(monthKey, personId));
    if (!(value > 0)) return null;
    const map = getCommonAccountContributionMap(monthKey);
    const paymentMap = getCommonAccountContributionPaymentMap(monthKey);
    map[personId] = true;
    paymentMap[personId] = {
      paid: true,
      amount: value,
      lockedAt: existing && existing.lockedAt ? existing.lockedAt : (options.lockedAt || new Date().toISOString()),
      source: options.source || (transfer ? 'transfer' : 'status'),
      transferId: transfer ? transfer.id : (existing && existing.transferId ? existing.transferId : '')
    };
    return paymentMap[personId];
  }

  function clearCommonAccountContributionPayment(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return;
    const map = getCommonAccountContributionMap(monthKey);
    map[personId] = false;
    const paymentMap = getCommonAccountContributionPaymentMap(monthKey);
    delete paymentMap[personId];
  }

  function setCommonAccountContributionPaid(monthKey, personId, paid, options = {}) {
    if (!isMonthKey(monthKey) || !personId) return;
    const map = getCommonAccountContributionMap(monthKey);
    const previousPayment = getCommonAccountContributionPayment(monthKey, personId);
    const plannedAmount = getCurrentContributionAmountForPerson(monthKey, personId);
    const previousPaidAmount = map[personId] === true
      ? roundMoney(Number(previousPayment && previousPayment.amount || plannedAmount))
      : 0;
    const nextPaid = paid === true;
    if (nextPaid) {
      lockCommonAccountContributionPayment(monthKey, personId, options.amount, options);
    } else {
      clearCommonAccountContributionPayment(monthKey, personId);
    }
    const nextPayment = nextPaid ? getCommonAccountContributionPayment(monthKey, personId) : null;
    const nextPaidAmount = roundMoney(Number(nextPayment && nextPayment.amount || 0));
    const reachedFullPayment = nextPaidAmount + 0.005 >= plannedAmount
      && previousPaidAmount + 0.005 < plannedAmount;
    if (reachedFullPayment) markSharedLinkedReservePostsPaid(monthKey);
  }

  function markSharedLinkedReservePostsPaid(monthKey) {
    if (!isMonthKey(monthKey)) return 0;
    normalizeSavingsGoalsConfig();
    const sharedId = DEFAULT_SHARED_ACCOUNT_ID;
    let changed = 0;
    (state.commonCosts || []).forEach((post) => {
      if (!post || isPostPaidForMonth(post, monthKey) || !isDue(post, monthKey)) return;
      ensurePostConfig(post);
      const goal = getLinkedSavingsGoal(post);
      if (!goal || goal.accountId !== sharedId) return;
      setPostPaidForMonth(post, monthKey, true);
      changed += 1;
    });
    if (changed > 0) {
      addChangeLog('Rücklagen', `${changed} gemeinsame Rücklage(n) für ${formatMonthLabel(monthKey)} automatisch als zurückgelegt markiert.`, monthKey);
    }
    return changed;
  }

  function isCommonAccountContributionPaid(monthKey, personId) {
    if (!isMonthKey(monthKey) || !personId) return false;
    const map = getCommonAccountContributionMap(monthKey);
    // Ein vorhandener Nachweis belegt ebenfalls einen Eingang, falls in einem
    // aelteren Speicherstand nur die Historie, aber nicht das Statusfeld blieb.
    return map[personId] === true || !!getCommonAccountContributionPayment(monthKey, personId) || isContributionAccountBooked(monthKey, personId);
  }

  function getCommonAccountInterestEntries(monthKey) {
    normalizeCommonAccountConfig();
    return state.commonAccount.interestEntries
      .filter((entry) => !monthKey || entry.month === monthKey)
      .slice()
      .sort((a, b) => (b.month || '').localeCompare(a.month || '') || (b.receivedDate || '').localeCompare(a.receivedDate || ''));
  }

  function getCommonAccountInterestTotal(monthKey) {
    return getCommonAccountInterestEntries(monthKey).reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  }

  function getCommonAccountInterestYearTotal(year) {
    normalizeCommonAccountConfig();
    const prefix = String(year || '').slice(0, 4) + '-';
    return state.commonAccount.interestEntries.reduce((sum, entry) => String(entry.month || '').startsWith(prefix) ? sum + Number(entry.amount || 0) : sum, 0);
  }

  function addCommonAccountInterest(entry, options = {}) {
    normalizeCommonAccountConfig();
    const month = isMonthKey(entry.month) ? entry.month : currentMonth;
    const amount = Number(entry.amount || 0);
    if (!(amount > 0)) return false;
    const item = {
      id: generateId(),
      month,
      amount,
      receivedDate: entry.receivedDate || new Date().toISOString().slice(0, 10),
      note: entry.note || ''
    };
    state.commonAccount.interestEntries.push(item);
    const shared = getSharedAccount();
    const txPayload = {
      month,
      type: 'interest',
      sourceId: `interest:${item.id}`,
      label: `Zinsen ${formatMonthLabel(month)}`,
      amount,
      note: options.addToBalance === true ? '' : 'Nachweis: Bankstand bleibt unverändert.'
    };
    const txId = shared
      ? (options.addToBalance === true
        ? applyAccountLedgerTransaction(shared.id, Object.assign({}, txPayload, { affectsBalance: true }))
        : upsertAccountTransaction(shared.id, Object.assign({}, txPayload, { affectsBalance: false, balanceMode: 'proof' })))
      : null;
    item.transactionId = txId || '';
    addChangeLog('Gemeinschaftskonto', `Zinsen für ${formatMonthLabel(month)} eingetragen: ${euro(amount)}.`, month);
    return true;
  }

  function deleteCommonAccountInterest(id) {
    normalizeCommonAccountConfig();
    const entry = state.commonAccount.interestEntries.find((item) => item.id === id);
    const before = state.commonAccount.interestEntries.length;
    if (entry) {
      if (entry.transactionId) removeAccountLedgerTransactionBySource(`interest:${entry.id}`) || removeAccountTransactionBySource(`interest:${entry.id}`) || removeAccountTransaction(getSharedAccount() && getSharedAccount().id, entry.transactionId);
      else removeAccountLedgerTransactionBySource(`interest:${entry.id}`) || removeAccountTransactionBySource(`interest:${entry.id}`);
    }
    state.commonAccount.interestEntries = state.commonAccount.interestEntries.filter((entry) => entry.id !== id);
    return state.commonAccount.interestEntries.length !== before;
  }

  function getNextDueMonthForIntervalPost(post, monthKey) {
    if (!post || !isMonthKey(post.startMonth) || !isMonthKey(monthKey)) return '';
    const interval = Number(post.interval || 1);
    if (!Number.isFinite(interval) || interval <= 1) return '';
    let nextDue = post.startMonth;
    while (monthDiff(nextDue, monthKey) > 0) {
      nextDue = addMonths(nextDue, interval);
    }
    return nextDue;
  }

  function getCommonAccountIntervalReserve(monthKey, options = {}) {
    // Rücklage, die auf dem Gemeinschaftskonto bleiben sollte, weil ihr monatlich
    // Anteile einzahlt, während einige gemeinsame Kosten nur quartalsweise,
    // halbjährlich oder jährlich abgebucht werden.
    if (!isMonthKey(monthKey)) return { total: 0, rows: [] };
    const includeOpenDueMonth = options.includeOpenDueMonth === true;
    const rows = [];
    let total = 0;
    (state.commonCosts || []).forEach((item) => {
      ensurePostConfig(item);
      if (!isPostActiveInMonth(item, monthKey)) return;
      if (getLinkedSavingsGoal(item)) return;
      const interval = Number(item.interval || 1);
      if (interval <= 1 || item.oneTime) return;
      const nextDue = getNextDueMonthForIntervalPost(item, monthKey);
      if (!nextDue) return;
      if (item.endMonth && isMonthKey(item.endMonth) && monthDiff(nextDue, item.endMonth) < 0) return;
      const monthsUntilDue = monthDiff(monthKey, nextDue);
      if (monthsUntilDue < 0 || monthsUntilDue >= interval) return;
      const dueNow = nextDue === monthKey;
      const paidNow = dueNow && isPostPaidForMonth(item, monthKey);
      const amount = Number(getEffectiveAmountForMonth(item, nextDue) || 0);
      const monthlyPart = amount / interval;
      let reserve = 0;
      let monthsBuilt = 0;

      if (dueNow && !paidNow) {
        if (includeOpenDueMonth) {
          // Tagesgeld-Soll: Der aktuelle Anspar-Zyklus zählt bis einschließlich
          // Fälligkeitsmonat, damit der letzte Anteil im Fälligkeitsmonat dabei ist.
          reserve = amount;
          monthsBuilt = interval;
        } else {
          // Gemeinschaftskonto-Verfügbarkeit: offene Abbuchungen werden separat
          // gezählt und dürfen dort nicht zusätzlich als Rücklage auftauchen.
          reserve = 0;
          monthsBuilt = 0;
        }
      } else {
        // Der Anspar-Zyklus beginnt nach der letzten Fälligkeit und endet mit
        // der nächsten Fälligkeit. Vor dem Zyklus bleibt der Sollbetrag bei 0.
        monthsBuilt = Math.max(0, Math.min(interval, interval - monthsUntilDue));
        if (dueNow && paidNow) monthsBuilt = 0;
        reserve = Math.min(amount, monthlyPart * monthsBuilt);
      }

      if (reserve > 0.005) {
        total += reserve;
        rows.push({
          item,
          amount,
          interval,
          monthlyPart,
          monthsBuilt,
          reserve,
          nextDue,
          dueNow,
          paidNow,
          includesDueMonthShare: includeOpenDueMonth && dueNow && !paidNow
        });
      }
    });
    return { total, rows };
  }

  function getDailySavingsAccountsForCommonCosts() {
    normalizeAccountsConfig(false);
    const dailyAccounts = (state.accounts || []).filter((account) => normalizeAccountType(account.type) === 'daily');
    const sharedDaily = dailyAccounts.filter((account) => normalizeAccountOwner(account.owner) === 'shared');
    return sharedDaily.length ? sharedDaily : dailyAccounts;
  }

  function getCommonIntervalDailySavingsPlan(monthKey) {
    const intervalReserve = getCommonAccountIntervalReserve(monthKey, { includeOpenDueMonth: true });
    const accounts = getDailySavingsAccountsForCommonCosts();
    const actualBalance = accounts.reduce((sum, account) => sum + Number(account.balance || 0), 0);
    const target = Number(intervalReserve.total || 0);
    const currentMonthShare = (intervalReserve.rows || []).reduce((sum, row) => {
      const months = Math.max(0, Number(row.monthsBuilt || 0));
      return sum + (months > 0 ? Number(row.monthlyPart || 0) : 0);
    }, 0);
    return {
      accounts,
      actualBalance,
      target,
      missing: Math.max(target - actualBalance, 0),
      surplus: Math.max(actualBalance - target, 0),
      currentMonthShare,
      rows: intervalReserve.rows || []
    };
  }

  function computeCommonAccountDetails(monthKey) {
    normalizeCommonAccountConfig();
    const monthDetails = computeMonthDetails(monthKey);
    const persons = (monthDetails.personsData || []).map((pd) => {
      const plannedAmount = roundMoney(Number(pd.commonShare || 0));
      const paid = isCommonAccountContributionPaid(monthKey, pd.person.id);
      const payment = paid ? getCommonAccountContributionPayment(monthKey, pd.person.id) : null;
      const paidAmount = paid ? roundMoney(Number(payment && payment.amount || plannedAmount)) : 0;
      const openAmount = paid ? Math.max(roundMoney(plannedAmount - paidAmount), 0) : plannedAmount;
      const creditAmount = paid ? Math.max(roundMoney(paidAmount - plannedAmount), 0) : 0;
      return {
        person: pd.person,
        amount: paid ? paidAmount : plannedAmount,
        plannedAmount,
        paidAmount,
        openAmount,
        creditAmount,
        paid,
        locked: !!payment
      };
    });
    const contributionsTotal = roundMoney(persons.reduce((sum, row) => sum + row.plannedAmount, 0));
    const contributionsPaid = roundMoney(persons.reduce((sum, row) => sum + row.paidAmount, 0));
    const contributionCredits = roundMoney(persons.reduce((sum, row) => sum + row.creditAmount, 0));
    const contributionsOpen = Math.max(roundMoney(contributionsTotal - contributionsPaid), 0);
    const dueCommon = (state.commonCosts || [])
      .filter((item) => isDue(item, monthKey))
      .map((item) => ({
        item,
        amount: Number(getEffectiveAmountForMonth(item, monthKey) || 0),
        paid: isPostPaidForMonth(item, monthKey)
      }));
    const actualDueTotal = dueCommon.reduce((sum, row) => sum + row.amount, 0);
    const actualPaidTotal = dueCommon.reduce((sum, row) => sum + (row.paid ? row.amount : 0), 0);
    const actualOpenTotal = Math.max(actualDueTotal - actualPaidTotal, 0);
    const taxRefundBoundCandidate = getTaxRefundRemainingTotal();
    const manualBoundCandidate = Math.max(Number(state.commonAccount.manualBound || 0), 0);
    const savingsGoalBoundCandidate = getSavingsGoalBoundForAccount(DEFAULT_SHARED_ACCOUNT_ID);
    const taxBound = ACCOUNTS_ENABLED ? taxRefundBoundCandidate : 0;
    const manualBound = ACCOUNTS_ENABLED ? manualBoundCandidate : 0;
    const intervalReserve = getCommonAccountIntervalReserve(monthKey);
    const intervalReserveTotal = Number(intervalReserve.total || 0);
    const savingsGoalBound = ACCOUNTS_ENABLED ? savingsGoalBoundCandidate : 0;
    const excludedAccountBindings = ACCOUNTS_ENABLED
      ? { taxRefund: 0, manual: 0, savingsGoals: 0 }
      : {
        taxRefund: taxRefundBoundCandidate,
        manual: manualBoundCandidate,
        savingsGoals: savingsGoalBoundCandidate
      };
    const boundTotal = taxBound + manualBound + intervalReserveTotal + savingsGoalBound;
    const balance = Number(state.commonAccount.currentBalance || 0);
    const availableNow = balance - boundTotal;
    const requiredNow = boundTotal + actualOpenTotal;
    const missingNow = Math.max(requiredNow - balance, 0);
    const surplusNow = Math.max(balance - requiredNow, 0);
    const afterExpectedContributions = balance + contributionsOpen - boundTotal - actualOpenTotal;
    const interestMonth = getCommonAccountInterestTotal(monthKey);
    const interestYear = getCommonAccountInterestYearTotal(monthKey.slice(0, 4));
    return {
      monthDetails,
      persons,
      contributionsTotal,
      contributionsPaid,
      contributionCredits,
      contributionsOpen,
      dueCommon,
      actualDueTotal,
      actualPaidTotal,
      actualOpenTotal,
      taxBound,
      manualBound,
      excludedAccountBindings,
      intervalReserve,
      intervalReserveTotal,
      savingsGoalBound,
      boundTotal,
      balance,
      availableNow,
      requiredNow,
      missingNow,
      surplusNow,
      afterExpectedContributions,
      interestMonth,
      interestYear
    };
  }

  function normalizeAllPostConfigs() {
    if (Array.isArray(state.commonCosts)) state.commonCosts.forEach(ensurePostConfig);
    if (Array.isArray(state.personalCosts)) state.personalCosts.forEach(ensurePostConfig);
    if (Array.isArray(state.bufferExpenses)) state.bufferExpenses.forEach(ensurePostConfig);
  }

  function normalizeAllDebtConfigs() {
    if (Array.isArray(state.debts)) state.debts.forEach(ensureDebtConfig);
  }

  function ensureBennyHuk24AdditionalPensionFromOctober2026() {
    if (!state || !state.appMeta || !Array.isArray(state.persons) || !Array.isArray(state.personalCosts)) return false;
    if (state.appMeta.bennyHuk24AdditionalPensionV283Done === true) return false;

    const benny = state.persons.find((person) => {
      const idKey = normalizeTextKey(person && person.id).replace(/[^a-z0-9]/g, '');
      const nameKey = normalizeTextKey(person && person.name).replace(/[^a-z0-9]/g, '');
      return idKey === 'benny' || nameKey === 'benny';
    });
    if (!benny) return false;

    const existing = state.personalCosts.find((post) => {
      if (!post || post.personId !== benny.id) return false;
      const nameKey = normalizeTextKey(post.name).replace(/[^a-z0-9]/g, '');
      return nameKey.includes('zusatzrente') && nameKey.includes('huk24');
    });

    let created = false;
    if (!existing) {
      const post = {
        id: 'benny_huk24_zusatzrente_2026_10',
        personId: benny.id,
        name: 'Zusatzrente HUK24',
        amount: 25,
        interval: 1,
        startMonth: '2026-10',
        endMonth: '',
        oneTime: false,
        paidMonths: [],
        accountBalanceDebits: {},
        amountTimeline: [],
        amountOverrides: {},
        linkedDebtId: '',
        linkedSavingsGoalId: '',
        accountId: '',
        paidWithIncome: false,
        incomePaidMonths: []
      };
      ensurePostConfig(post);
      state.personalCosts.push(post);
      addChangeLog('Persönliche Ausgaben', 'Benny: Zusatzrente HUK24 mit 25,00 € monatlich ab Oktober 2026 angelegt.', '2026-10');
      created = true;
    }

    state.appMeta.bennyHuk24AdditionalPensionV283Done = true;
    return created;
  }

  function ensureLinkedDebtField(post) {
    if (!post || typeof post !== 'object') return;
    if (typeof post.linkedDebtId !== 'string') post.linkedDebtId = '';
  }

  function migrateKreiskasseToBennyPersonal() {
    if (!state || !Array.isArray(state.commonCosts) || !Array.isArray(state.personalCosts)) return;
    const kreisMatches = state.commonCosts.filter((item) => {
      const name = (item && item.name ? String(item.name) : '').toLowerCase();
      return name.includes('kreiskasse');
    });
    if (kreisMatches.length === 0) return;

    const existingPersonal = state.personalCosts.find((item) => {
      const name = (item && item.name ? String(item.name) : '').toLowerCase();
      const personId = String(item && item.personId ? item.personId : '').toLowerCase();
      return personId === 'benny' && name.includes('kreiskasse');
    });

    const source = kreisMatches[0];
    if (existingPersonal) {
      existingPersonal.amount = Number(source.amount || existingPersonal.amount || 150);
      existingPersonal.interval = Number(source.interval || existingPersonal.interval || 1);
      existingPersonal.startMonth = source.startMonth || existingPersonal.startMonth || '2026-05';
      if (!Array.isArray(existingPersonal.paidMonths)) existingPersonal.paidMonths = [];
    } else {
      state.personalCosts.push({
        id: 'benny_kreiskasse_opr',
        personId: 'benny',
        name: source.name || 'Kreiskasse OPR',
        amount: Number(source.amount || 150),
        interval: Number(source.interval || 1),
        startMonth: source.startMonth || '2026-05',
        paidMonths: Array.isArray(source.paidMonths) ? [...source.paidMonths] : []
      });
    }

    state.commonCosts = state.commonCosts.filter((item) => {
      const name = (item && item.name ? String(item.name) : '').toLowerCase();
      return !name.includes('kreiskasse');
    });
  }

  function migrateKreiskassePayrollPayment() {
    if (!state || !state.appMeta || state.appMeta.kreiskassePayrollPaymentV205Done === true) return false;
    const post = (state.personalCosts || []).find((item) => item && item.personId === 'benny' && normalizeTextKey(item.name).includes('kreiskasse'));
    if (post && typeof post.paidWithIncome !== 'boolean') post.paidWithIncome = true;
    state.appMeta.kreiskassePayrollPaymentV205Done = true;
    return !!post;
  }

  function migrateConfirmedMayDebtProofsV206() {
    if (!state || !state.appMeta || state.appMeta.confirmedMayDebtProofsV206Done === true) return 0;
    const confirmedPosts = new Set(['riverty az1', 'eos', 'kreiskasse opr']);
    let repaired = 0;
    (state.personalCosts || []).forEach((post) => {
      if (!post || !confirmedPosts.has(normalizeTextKey(post.name))) return;
      if (!isPostPaidForMonth(post, '2026-05')) return;
      if (repairMissingDebtPaymentFromPost(post, '2026-05', false)) repaired += 1;
    });
    state.appMeta.confirmedMayDebtProofsV206Done = true;
    return repaired;
  }

  function migrateCommonContributionPaymentsV221() {
    if (!state || typeof state !== 'object') return 0;
    normalizeCommonAccountConfig();
    normalizeAccountTransfersConfig();
    let repaired = 0;

    Object.entries(state.commonAccount.contributionsPaid || {}).forEach(([month, personMap]) => {
      if (!isMonthKey(month) || !personMap || typeof personMap !== 'object') return;
      Object.keys(personMap).forEach((personId) => {
        if (personMap[personId] !== true) return;
        if (getCommonAccountContributionPayment(month, personId)) return;
        const transfer = getContributionTransferForPerson(month, personId);
        const amount = transfer && Number(transfer.amount || 0) > 0
          ? Number(transfer.amount || 0)
          : getCurrentContributionAmountForPerson(month, personId);
        if (lockCommonAccountContributionPayment(month, personId, amount, { source: transfer ? 'transfer' : 'migration' })) repaired += 1;
      });
    });

    (state.accountTransfers || []).forEach((transfer) => {
      if (!transfer || typeof transfer.sourceId !== 'string') return;
      const match = transfer.sourceId.match(/^contribution:([^:]+):(\d{4}-\d{2}):transfer$/);
      if (!match || !isMonthKey(match[2])) return;
      const personId = match[1];
      const month = match[2];
      const explicit = state.commonAccount.contributionPayments
        && state.commonAccount.contributionPayments[month]
        && state.commonAccount.contributionPayments[month][personId];
      if (explicit && Math.abs(Number(explicit.amount || 0) - Number(transfer.amount || 0)) < 0.005 && explicit.transferId) return;
      if (lockCommonAccountContributionPayment(month, personId, Number(transfer.amount || 0), { source: 'transfer', lockedAt: transfer.date || '' })) repaired += 1;
    });

    if (repaired > 0) {
      if (!state.appMeta || typeof state.appMeta !== 'object') state.appMeta = {};
      state.appMeta.commonContributionPaymentsV221LastMigration = new Date().toISOString();
      addChangeLog('Gemeinschaftskonto', `${repaired} Monatsanteil(e) mit festem Zahlbetrag gespeichert.`, DEFAULT_TRANSACTION_MONTH);
    }
    return repaired;
  }

  function migrateAccountLedgerV213() {
    if (!state || typeof state !== 'object') return 0;
    let repaired = 0;
    normalizeAccountsConfig();
    normalizeAccountTransfersConfig();
    (state.accountTransfers || []).forEach((transfer) => {
      if (markAccountTransferTransactionsAsBalanceAffecting(transfer)) repaired += 1;
    });

    const allPosts = [
      ...(state.commonCosts || []),
      ...(state.personalCosts || []),
      ...(state.bufferExpenses || [])
    ];
    allPosts.forEach((post) => {
      if (!post || typeof post !== 'object') return;
      ensurePostConfig(post);
      const months = new Set([
        ...(post.paidMonths || []),
        ...Object.keys(post.accountBalanceDebits || {}),
        ...(post.sharedBalanceDebitedMonths || [])
      ].filter(isMonthKey));
      months.forEach((month) => {
        const sourceId = getPostAccountTransactionSource(post, month);
        const transferSourceId = sourceId ? `${sourceId}:transfer` : '';
        const legacyDebit = getPostAccountBalanceDebit(post, month);
        if (legacyDebit) {
          if (backfillPostAccountTransactionFromLegacy(post, month, legacyDebit)) repaired += 1;
          return;
        }
        if (!isPostPaidForMonth(post, month)) return;
        const shouldAutoTransfer = post.bookingType === 'transfer'
          && monthDiff('2026-06', month) >= 0
          && !(state.accountTransfers || []).some((tr) => tr && tr.sourceId === transferSourceId);
        if (shouldAutoTransfer && applyPostAccountBalanceDebit(post, month, true)) repaired += 1;
      });
    });

    normalizeCommonAccountConfig();
    Object.entries(state.commonAccount.contributionsPaid || {}).forEach(([month, personMap]) => {
      if (!isMonthKey(month) || monthDiff('2026-06', month) < 0 || !personMap || typeof personMap !== 'object') return;
      Object.keys(personMap).forEach((personId) => {
        if (personMap[personId] !== true) return;
        const transferBooked = (state.accountTransfers || []).some((tr) => tr && tr.sourceId === `contribution:${personId}:${month}:transfer`);
        if (transferBooked) return;
        if (applyContributionAccountBooking(month, personId, true)) repaired += 1;
      });
    });

    (state.persons || []).forEach((person) => {
      ensurePersonIncomeConfig(person);
      Object.entries(person.incomeReceived || {}).forEach(([month, entry]) => {
        if (!isMonthKey(month) || !entry || typeof entry !== 'object') return;
        const sourceId = `income:${person.id}:${month}`;
        const found = findAccountTransactionBySource(sourceId);
        if (entry.balanceApplied === true) {
          if (found) {
            found.tx.affectsBalance = true;
            found.tx.balanceMode = 'bank';
            if (!entry.transactionId) entry.transactionId = found.tx.id;
            if (!entry.balanceAppliedAccountId) entry.balanceAppliedAccountId = found.account.id;
            if (!Number(entry.balanceAppliedAmount || 0)) entry.balanceAppliedAmount = Number(entry.amount || found.tx.amount || 0);
            repaired += 1;
          } else if (entry.accountId && getAccountById(entry.accountId) && Number(entry.amount || 0) > 0) {
            const txId = addAccountTransaction(entry.accountId, {
              month,
              type: 'income',
              sourceId,
              label: `Lohn ${person.name || ''} ${formatMonthLabel(month)}`.trim(),
              amount: Number(entry.amount || 0),
              note: 'Aus altem Speicherstand übernommen; der Bankstand war bereits angepasst.',
              affectsBalance: true
            });
            if (txId) {
              entry.transactionId = txId;
              repaired += 1;
            }
          }
        }
      });
    });

    if (repaired > 0) {
      if (!state.appMeta || typeof state.appMeta !== 'object') state.appMeta = {};
      state.appMeta.accountLedgerV213LastMigration = new Date().toISOString();
      addChangeLog('Konten', `${repaired} alte Konto-/Umbuchungsnachweise auf die zentrale Buchungslogik umgestellt.`, DEFAULT_TRANSACTION_MONTH);
    }
    return repaired;
  }

  /**
   * Berechnet den automatischen Rücklagenbeitrag für einen bestimmten
   * Topf in einem gegebenen Monat. Vor dem Start der Verteilung
   * (savingsConfig.startMonth) wird 0 zurückgegeben. Die Berechnung
   * basiert auf dem freien Betrag, der Verteilung auf Rücklagen
   * (reservesRatio) und dem Anteil des jeweiligen Topfs.
   *
   * @param {string} potName Name des Rücklagen-Topfs
   * @param {string} monthKey Monat im Format JJJJ-MM
   * @returns {number} Automatischer Beitrag für den Topf in diesem Monat
   */
  function getReserveContributionForPot(potName, monthKey) {
    // Prüfen, ob der Monat vor dem Start der Verteilung liegt. monthDiff(a,b) gibt die Differenz b - a.
    // Ist monthKey < savingsConfig.startMonth, also monthDiff(monthKey, startMonth) negativ, wird 0 zurückgegeben.
    if (monthDiff(savingsConfig.startMonth, monthKey) < 0) {
      return 0;
    }
    const verteilbar = getDistributableAmountFromFree(computeFreeSumForMonth(monthKey));
    const ruecklagen = verteilbar * savingsConfig.reservesRatio;
    const share = savingsConfig.reservePotShares[potName] || 0;
    return roundMoney(ruecklagen * share);
  }

  /**
   * Berechnet den automatischen Sparbetrag (30 % des verteilbaren
   * Betrags) für einen gegebenen Monat. Vor dem Start der Verteilung
   * wird 0 zurückgegeben.
   *
   * @param {string} monthKey Monat im Format JJJJ-MM
   * @returns {number} Sparbeitrag in diesem Monat
   */
  function getSavingsContribution(monthKey) {
    if (monthDiff(savingsConfig.startMonth, monthKey) < 0) {
      return 0;
    }
    const verteilbar = getDistributableAmountFromFree(computeFreeSumForMonth(monthKey));
    return roundMoney(verteilbar * savingsConfig.savingsRatio);
  }

  function formatMonthLabel(monthKey) {
    return monthKeyToDate(monthKey).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  }

  const euroFormatter = new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  function euro(value) {
    const amount = Number(value || 0);
    return euroFormatter.format(Number.isFinite(amount) ? amount : 0);
  }

  function estimateDebtPaidOffMonth(debt) {
    let open = Number(debt.amountOpen || 0);
    if (open <= 0 || !debt.nextDueMonth) return '';
    let month = debt.nextDueMonth;
    for (let i = 0; i < 240; i += 1) {
      const rate = getDebtRateForMonth(debt, month);
      if (!(rate > 0)) return '';
      open = Math.max(0, open - rate);
      if (open <= 0.005) return month;
      month = nextMonth(month);
    }
    return '';
  }

  function estimateDebtEndMonth(debt) {
    return estimateDebtPaidOffMonth(debt);
  }

  function getDebtMonthAmount(debt, monthKey) {
    const rate = getDebtRateForMonth(debt, monthKey);
    const open = Number(debt.amountOpen || 0);
    if (open <= 0 || rate <= 0) return 0;
    if (!debt.nextDueMonth) return rate;
    return monthDiff(debt.nextDueMonth, monthKey) >= 0 ? Math.min(open, rate) : 0;
  }

  function getLinkedDebtPaidPostAmountForMonth(debt, monthKey) {
    if (!debt || !isMonthKey(monthKey)) return 0;
    return getLinkedPostsForDebt(debt).reduce((sum, item) => {
      const post = item && item.post;
      if (!post) return sum;
      ensurePostConfig(post);
      if (!isDue(post, monthKey) || !isPostPaidForMonth(post, monthKey)) return sum;
      return sum + Number(getEffectiveAmountForMonth(post, monthKey) || 0);
    }, 0);
  }

  function getDebtCoveredAmountForMonth(debt, monthKey) {
    const historyAmount = getDebtPaymentAmountForMonth(debt, monthKey);
    const linkedPostAmount = getLinkedDebtPaidPostAmountForMonth(debt, monthKey);
    return Math.max(Number(historyAmount || 0), Number(linkedPostAmount || 0));
  }

  function getDebtPlannedAmountForMonth(debt, monthKey) {
    const plannedBase = getDebtMonthAmount(debt, monthKey);
    const covered = getDebtCoveredAmountForMonth(debt, monthKey);
    return covered > 0 ? Math.max(plannedBase, covered) : plannedBase;
  }

  function getDebtOpenAmountForMonth(debt, monthKey) {
    const planned = getDebtPlannedAmountForMonth(debt, monthKey);
    const covered = getDebtCoveredAmountForMonth(debt, monthKey);
    return Math.max(planned - covered, 0);
  }

  function isDebtOpenForMonth(debt, monthKey) {
    return getDebtOpenAmountForMonth(debt, monthKey) > 0.005;
  }

  function getDebtPlanForMonth(monthKey) {
    let planned = 0;
    let paid = 0;
    let open = 0;
    (state.debts || []).forEach((debt) => {
      ensureDebtConfig(debt);
      const coveredAmount = getDebtCoveredAmountForMonth(debt, monthKey);
      const plannedBase = getDebtPlannedAmountForMonth(debt, monthKey);
      if (coveredAmount > 0 || plannedBase > 0) {
        planned += plannedBase;
        paid += coveredAmount;
        open += getDebtOpenAmountForMonth(debt, monthKey);
      }
    });
    return { planned, paid, open };
  }


  function getLinkedDebtCostTotalForMonth(monthKey) {
    let total = 0;
    (state.commonCosts || []).forEach((post) => {
      if (post.linkedDebtId && isPostActiveInMonth(post, monthKey)) {
        total += Number(getCommonMonthlyShare(post, monthKey) || 0);
      }
    });
    (state.personalCosts || []).forEach((post) => {
      if (post.linkedDebtId && isDue(post, monthKey)) {
        total += Number(getEffectiveAmountForMonth(post, monthKey) || 0);
      }
    });
    return total;
  }

  function buildDebtForecastProjection(startMonth = currentMonth, horizon = 24, options = {}) {
    const map = {};
    Array.from({ length: horizon }, (_, index) => addMonths(startMonth, index)).forEach((month) => {
      map[month] = { planned: 0, base: 0, snowballExtra: 0, dynamicExtra: 0, poolTopUpReduction: 0, dayMoneyTransfer: 0, creditorPayments: 0, notes: [] };
    });

    const snowball = buildSnowballPlan(startMonth, horizon, { incomeResolver: options.incomeResolver });
    (snowball.rows || []).forEach((row) => {
      if (!map[row.month]) return;
      const deferredAmount = getDebtBudgetDeferredAmountForMonth(row.month, snowball);
      const fixedPool = Number(row.monthlyTarget || 0) > 0
        ? Math.max(0, Number(row.pool || row.monthlyTarget || 0) - deferredAmount)
        : Number(row.total || 0);
      const dayMoneyTransfer = Number(row.debtSavingsDeposit != null
        ? row.debtSavingsDeposit
        : (Number(row.unallocatedBudget || 0)
          + (row.payoffReserve && !row.payoffReserve.canPayoff ? Number(row.payoffReserve.reserveAdded || 0) : 0)));
      map[row.month].planned += fixedPool;
      map[row.month].base += Number(row.base || 0);
      map[row.month].snowballExtra += Math.max(0, Number(row.extra || 0) - deferredAmount);
      map[row.month].dynamicExtra = (Number(map[row.month].dynamicExtra || 0) + Number(row.dynamicExtra || 0));
      map[row.month].poolTopUpReduction = roundMoney(Number(map[row.month].poolTopUpReduction || 0) + Number(row.poolTopUpReduction || 0));
      map[row.month].dayMoneyTransfer += dayMoneyTransfer;
      map[row.month].creditorPayments += Math.max(0, fixedPool - dayMoneyTransfer);
      if (row.notes) map[row.month].notes.push(row.notes);
    });

    // Einmalzahlungen und offene Pläne gehören nicht in den Schneeball, sollen in der Vorschau
    // aber trotzdem nicht endlos als Fixkosten weiterlaufen. Sie werden im Fälligkeitsmonat einmalig berücksichtigt.
    (state.debts || []).forEach((debt) => {
      ensureDebtConfig(debt);
      const open = Math.max(0, Number(debt.amountOpen || 0));
      if (!(open > 0)) return;
      if (isInstallmentDebtForSnowball(debt, startMonth)) return;
      if (debt.paymentType === 'one_time' && isMonthKey(debt.nextDueMonth) && map[debt.nextDueMonth]) {
        const amount = Math.min(open, Math.max(0, getDebtRateForMonth(debt, debt.nextDueMonth) || open));
        if (amount > 0) {
          map[debt.nextDueMonth].planned += amount;
          map[debt.nextDueMonth].base += amount;
          map[debt.nextDueMonth].notes.push(`${debt.name || 'Schuld'}: ${euro(amount)} einmalig`);
        }
      }
    });
    return map;
  }

  function applyDebtProjectionToForecastDetails(details, monthKey, projectionMap) {
    const linkedDebtCosts = getLinkedDebtCostTotalForMonth(monthKey);
    const projected = projectionMap && projectionMap[monthKey] ? projectionMap[monthKey] : { planned: 0, base: 0, snowballExtra: 0, dynamicExtra: 0, poolTopUpReduction: 0, dayMoneyTransfer: 0, creditorPayments: 0, notes: [] };
    const debtPlanned = Number(projected.planned || 0);
    const debtAlreadyReserved = Number(details.debtBudgetReserved != null ? details.debtBudgetReserved : linkedDebtCosts);
    const debtAdjustment = debtAlreadyReserved - debtPlanned;
    const free = roundMoney(Number(details.free || 0) + debtAdjustment);
    const freeCurrent = roundMoney(Number(details.freeCurrent != null ? details.freeCurrent : details.free || 0) + debtAdjustment);
    const freeConservative = free;
    const distributable = getDistributableAmountFromFree(free);
    return {
      ...details,
      linkedDebtCosts,
      debtPlanned,
      debtBase: Number(projected.base || 0),
      debtSnowballExtra: Number(projected.snowballExtra || 0),
      debtDynamicExtra: Number(projected.dynamicExtra || 0),
      debtPoolTopUpReduction: Number(projected.poolTopUpReduction || 0),
      debtDayMoneyTransfer: Number(projected.dayMoneyTransfer || 0),
      debtCreditorPayments: Number(projected.creditorPayments || 0),
      debtNotes: projected.notes || [],
      freeCurrent,
      freeConservative,
      free,
      distributable: roundMoney(distributable),
      reserves: roundMoney(distributable * savingsConfig.reservesRatio),
      savings: roundMoney(distributable * savingsConfig.savingsRatio),
      distributionBuffer: roundMoney(Number(savingsConfig.minFree || 0)),
      keptFreeBuffer: roundMoney(Math.max(0, Math.min(free, Number(savingsConfig.minFree || 0))))
    };
  }

  function estimateNormalPayoffMonthsForPlanDebt(debt, fromMonth, limit = snowballConfig.shortTermSkipMonths) {
    if (!debt || !(debt.open > 0) || !isMonthKey(fromMonth)) return Infinity;
    let open = Math.max(0, Number(debt.open || 0));
    let month = fromMonth;
    for (let i = 1; i <= limit; i += 1) {
      const rate = Math.max(0, Number(getDebtRateForMonth(debt, month) || debt.rate || 0));
      if (monthDiff(debt.nextDueMonth || fromMonth, month) >= 0 && rate > 0) {
        open = Math.max(0, open - Math.min(open, rate));
      }
      if (open <= 0.005) return i;
      month = nextMonth(month);
    }
    return Infinity;
  }

  function isShortTermSnowballTarget(debt, fromMonth, limit = snowballConfig.shortTermSkipMonths) {
    const months = estimateNormalPayoffMonthsForPlanDebt(debt, fromMonth, limit);
    return Number.isFinite(months) && months <= limit;
  }

  function getIncomeLinkedDebtExtraForMonth(monthKey, incomeResolver = null) {
    if (!isMonthKey(monthKey) || monthKey < snowballConfig.incomeLinkedExtraStartMonth) return 0;
    const total = getIncomeLinkedDebtExtraRules().reduce((sum, rule) => {
      if (!rule || !isMonthKey(rule.startMonth) || monthKey < rule.startMonth) return sum;
      const targetName = String(rule.personName || '').trim().toLowerCase();
      if (!targetName && !rule.personId) return sum;
      const person = (state.persons || []).find((entry) => {
        const name = String(entry && entry.name || '').trim().toLowerCase();
        const id = String(entry && entry.id || '').trim().toLowerCase();
        return (rule.personId && id === String(rule.personId).trim().toLowerCase())
          || name === targetName || id === targetName || name.includes(targetName);
      });
      if (!person) return sum;
      // Für Benny enthält das eingetragene Netto auch den direkten
      // Kreiskassen-Lohnabzug. Jede weitere Regel nutzt dasselbe Nettoschema.
      const income = typeof incomeResolver === 'function'
        ? incomeResolver(person, monthKey)
        : getPersonNet(person, monthKey);
      const netAmount = Number(income || 0);
      const threshold = Number(rule.threshold || 0);
      return sum + Math.max(0, (Number.isFinite(netAmount) ? netAmount : 0) - (Number.isFinite(threshold) ? threshold : 0));
    }, 0);
    return roundMoney(total);
  }

  function getMonthlyDebtBudgetForMonth(monthKey, incomeResolver = null) {
    if (!isMonthKey(monthKey) || monthKey < snowballConfig.monthlyTargetStartMonth) return 0;
    return roundMoney(Math.max(0, getFixedMonthlyDebtTargetForMonth(monthKey)
      + getIncomeLinkedDebtExtraForMonth(monthKey, incomeResolver)
      + getHouseholdPoolTopUpReductionForMonth(monthKey).total));
  }

  function getHouseholdPoolTopUpReductionForMonth(monthKey) {
    if (!isMonthKey(monthKey) || monthKey < snowballConfig.incomeLinkedExtraStartMonth) {
      return { groceries: 0, fuel: 0, cashback: 0, total: 0 };
    }

    // Nach Abschluss des Vormonats zählt der tatsächliche fortgeschriebene
    // Kontorest beider Töpfe als geringere Aufstockung. Ein Fehlbetrag beim Einkauf
    // wird mit einem Tankgeldüberschuss verrechnet und umgekehrt. Aktuelle Gutschriften
    // werden genau einmal ergänzt; Girokäufe bleiben Teil des Einkaufsziels.
    const grocery = getGroceryTopUpAllocation(monthKey);
    const fuel = getFuelTopUpAllocation(monthKey);
    const previousMonth = addMonths(monthKey, -1);
    const previousMonthClosed = isMonthClosed(previousMonth);
    const groceries = grocery.active && previousMonthClosed
      ? roundMoney(Number(getGroceryRollingBalanceBefore(monthKey) || 0))
      : 0;
    const fuelAmount = fuel.active && previousMonthClosed
      ? roundMoney(Number(getFuelRollingBalanceBefore(monthKey) || 0))
      : 0;
    const cashback = roundMoney(
      (grocery.active ? getBudgetPoolCreditTotal('groceries', monthKey) : 0)
      + (fuel.active ? getBudgetPoolCreditTotal('fuel', monthKey) : 0)
    );

    return {
      groceries,
      fuel: fuelAmount,
      cashback,
      total: roundMoney(Math.max(0, groceries + fuelAmount + cashback))
    };
  }

  function getFixedMonthlyDebtTargetForMonth(monthKey) {
    if (!isMonthKey(monthKey)) return 0;
    let target = Math.max(0, Number(snowballConfig.monthlyTarget || 0));
    const changes = (Array.isArray(snowballConfig.monthlyTargetChanges) ? snowballConfig.monthlyTargetChanges : [])
      .filter((change) => change && isMonthKey(change.startMonth) && Number.isFinite(Number(change.amount)))
      .sort((a, b) => a.startMonth.localeCompare(b.startMonth));
    changes.forEach((change) => {
      if (monthKey >= change.startMonth) target = Math.max(0, Number(change.amount));
    });
    return roundMoney(target);
  }

  function getDebtBudgetDeferredAmountForMonth(monthKey, plan = null) {
    if (!isMonthKey(monthKey)) return 0;
    const activePlan = plan || buildSnowballPlan(monthKey, 1);
    const row = getDebtPlanRowForMonth(activePlan, monthKey);
    if (!row || !Array.isArray(row.payments)) return 0;
    const grouped = new Map();
    row.payments.forEach((payment) => {
      const name = payment.debt || 'Schuld';
      const debt = (state.debts || []).find((entry) => entry && entry.name === name) || null;
      const key = debt && debt.id ? debt.id : name;
      if (!grouped.has(key)) grouped.set(key, { debt, rate: 0, extra: 0, fullPayoff: 0 });
      const item = grouped.get(key);
      if (payment.type === 'rate') item.rate += Number(payment.amount || 0);
      if (payment.type === 'snowball' || payment.type === 'budget_extra') item.extra += Number(payment.amount || 0);
      if (payment.type === 'full_payoff') {
        item.fullPayoff = Number(payment.amount || 0);
        item.rate += Number(payment.rateAmount || 0);
        item.extra += Number(payment.snowballAmount || 0);
      }
    });

    let deferred = 0;
    grouped.forEach((item) => {
      if (!item.debt || !(item.extra > 0.005)) return;
      const actionType = item.fullPayoff > 0 ? 'full_payoff' : 'planned_payment';
      const actionAmount = item.fullPayoff > 0 ? item.fullPayoff : roundMoney(item.rate + item.extra);
      const actionKey = getDebtAssistantActionKey(monthKey, item.debt.id, actionType, actionAmount);
      if (getDebtAssistantActionStatus(actionKey) === 'later') deferred += item.extra;
    });
    return roundMoney(Math.max(0, deferred));
  }

  function getDebtBudgetReservationForMonth(monthKey, options = {}) {
    const linkedDebtCosts = roundMoney(Math.max(0, getLinkedDebtCostTotalForMonth(monthKey)));
    const householdPoolTopUpReduction = getHouseholdPoolTopUpReductionForMonth(monthKey);
    const hasDebtActivity = (state.debts || []).some((debt) => Number(debt && debt.amountOpen || 0) > 0.005
      || getDebtCompletedMonth(debt) === monthKey
      || getDebtCoveredAmountForMonth(debt, monthKey) > 0.005);
    const monthlyTarget = hasDebtActivity ? getMonthlyDebtBudgetForMonth(monthKey, options.incomeResolver) : 0;
    // Vor dem Start des festen 800-Euro-Pools bleibt die bisherige Haushaltsrechnung
    // unverändert. Ab September zählen bereits in den Kosten enthaltene Raten in die
    // 800 Euro hinein; nur die Differenz wird zusätzlich vom Monatsrest gebunden.
    const requiredDebtPayments = monthlyTarget > 0
      ? roundMoney(Math.max(0, Number(getDebtPlanForMonth(monthKey).planned || 0)))
      : 0;
    const reservedBeforeDeferred = monthlyTarget > 0
      ? roundMoney(Math.max(monthlyTarget, linkedDebtCosts, requiredDebtPayments))
      : linkedDebtCosts;
    const deferredAmount = Math.min(
      Math.max(0, reservedBeforeDeferred - Math.max(linkedDebtCosts, requiredDebtPayments)),
      getDebtBudgetDeferredAmountForMonth(monthKey)
    );
    const reservedTotal = roundMoney(Math.max(
      Math.max(linkedDebtCosts, requiredDebtPayments),
      reservedBeforeDeferred - deferredAmount
    ));
    return {
      monthlyTarget,
      householdPoolTopUpReduction,
      linkedDebtCosts,
      requiredDebtPayments,
      deferredAmount,
      reservedTotal,
      additionalReservation: roundMoney(Math.max(0, reservedTotal - linkedDebtCosts))
    };
  }

  function getFixedDebtBudgetCandidates(debts, options = {}) {
    const skipDebtId = options.skipDebtId || '';
    return (debts || [])
      .filter((debt) => debt && debt.id !== skipDebtId && Number(debt.open || 0) > 0)
      .filter((debt) => debt.paymentType !== 'one_time')
      .filter((debt) => isDebtExtraPaymentAllowed(debt) && isDebtAllowedAsSnowballTarget(debt))
      .sort((a, b) => Number(a.open || 0) - Number(b.open || 0) || String(a.name || '').localeCompare(String(b.name || ''), 'de'));
  }

  function getSmallestDebtBudgetTarget(debts, availableBudget, options = {}) {
    const budget = roundMoney(Math.max(0, Number(availableBudget || 0)));
    const reserveDebtId = options.reserveDebtId || '';
    const reserveAmount = roundMoney(Math.max(0, Number(options.reserveAmount || 0)));
    const sharedReserve = roundMoney(Math.max(0, Number(options.sharedReserve || 0)));
    return getFixedDebtBudgetCandidates(debts).find((debt) => {
      if (!isDebtFullPayoffOnly(debt)) return true;
      const debtReserve = sharedReserve + (debt.id === reserveDebtId ? reserveAmount : 0);
      return Number(debt.open || 0) <= budget + debtReserve + 0.005;
    }) || null;
  }

  function getHoistDebtBudgetCandidate(debts) {
    return (debts || []).find((debt) => {
      const key = normalizeTextKey(debt && debt.name || '');
      return key.includes('hoist') || key.includes('targobank');
    }) || null;
  }

  function findFullPayoffCandidateBeforeSplit(debts, availableBudget, options = {}) {
    const budget = roundMoney(Math.max(0, Number(availableBudget || 0)));
    if (isMonthKey(options.month) && options.month < SMALLEST_DEBT_EXTRA_START_MONTH) {
      const legacyBudget = roundMoney(Math.max(0, Number(options.legacyBudget != null ? options.legacyBudget : budget)));
      if (!(legacyBudget > 0)) return null;
      const reserveDebtId = options.reserveDebtId || '';
      const reserveAmount = roundMoney(Math.max(0, Number(options.reserveAmount || 0)));
      return getFixedDebtBudgetCandidates(debts).find((debt) => {
        const usableReserve = debt.id === reserveDebtId ? reserveAmount : 0;
        return Number(debt.open || 0) <= legacyBudget + usableReserve + 0.005;
      }) || null;
    }
    const sharedReserve = roundMoney(Math.max(0, Number(options.sharedReserve || 0)));
    const reserveAmount = roundMoney(Math.max(0, Number(options.reserveAmount || 0)));
    if (!(budget + sharedReserve + reserveAmount > 0)) return null;
    const target = getSmallestDebtBudgetTarget(debts, budget, options);
    if (!target) return null;
    const reserveDebtId = options.reserveDebtId || '';
    const usableReserve = sharedReserve + (target.id === reserveDebtId ? reserveAmount : 0);
    return Number(target.open || 0) <= budget + usableReserve + 0.005 ? target : null;
  }

  function chooseSnowballTarget(active, month, extraBudget = 0, options = {}) {
    const allowFullPayoff = options.allowFullPayoff === true;
    const candidates = active
      .filter((debt) => debt.open > 0 && monthDiff(debt.nextDueMonth, month) >= 0 && isDebtAllowedAsSnowballTarget(debt))
      .filter((debt) => !isDebtFullPayoffOnly(debt))
      .sort((a, b) => a.open - b.open || a.name.localeCompare(b.name));
    if (!candidates.length) return null;

    // Dynamischer Zusatzbetrag darf nur eingesetzt werden, wenn damit eine Schuld
    // komplett geschlossen werden kann. Normale Schneeball-Umlegungen laufen weiter separat.
    if (allowFullPayoff && extraBudget > 0) {
      const closable = candidates.find((debt) => debt.open <= extraBudget + 0.005);
      if (closable) return closable;
      if (options.fullPayoffOnly) return null;
    }

    // Für die Weitergabe einer ausgelaufenen Standardrate zählt immer die kleinste
    // passende offene Ratenschuld. Eine kurze Restlaufzeit darf den Vorschlag nicht
    // unterdrücken oder hinter eine größere Schuld verschieben.
    if (options.fallbackToShortTerm) return candidates[0];
    const longRunning = candidates.filter((debt) => !isShortTermSnowballTarget(debt, month, snowballConfig.shortTermSkipMonths));
    if (longRunning.length) return longRunning[0];
    return null;
  }

  function getDebtFreedStandardRate(debt, completedMonth) {
    if (!debt || debt.paymentType !== 'installment' || !isMonthKey(completedMonth)) return 0;
    // Eine kleinere Schlussrate darf den festen Schulden-Pool nicht verkleinern.
    // Deshalb bleibt mindestens die vereinbarte Monatsrate erhalten.
    return roundMoney(Math.max(
      0,
      Number(debt.monthlyRate || 0),
      Number(getDebtRateForMonth(debt, completedMonth) || 0)
    ));
  }

  function getAutomaticFullPayoffPlan() {
    // Benny does not build a savings reserve from the freed Pair AZ1 payment.
    // Keep the amount in the regular monthly debt pool so the snowball plan can
    // allocate it to an eligible creditor instead of displaying a Tagesgeld deposit.
    return null;
  }

  function getConfirmedDedicatedDebtReserveBeforeMonth(plan, monthKey) {
    if (!plan || !isMonthKey(plan.firstReserveMonth) || !isMonthKey(monthKey)) return 0;
    const firstMonth = plan.firstReserveMonth < snowballConfig.monthlyTargetStartMonth
      ? snowballConfig.monthlyTargetStartMonth
      : plan.firstReserveMonth;
    let month = firstMonth;
    let confirmed = 0;
    for (let index = 0; index < 120 && month < monthKey; index += 1) {
      const actionKey = getDebtAssistantActionKey(month, plan.targetDebtId, 'reserve', plan.monthlyAmount);
      if (getDebtAssistantActionStatus(actionKey) === 'done') {
        confirmed += Number(plan.monthlyAmount || 0);
      }
      month = nextMonth(month);
    }
    return roundMoney(Math.max(0, confirmed));
  }

  function getHistoricalDebtRollover(startMonth) {
    if (!isMonthKey(startMonth)) return 0;
    return roundMoney((state.debts || []).reduce((sum, debt) => {
      ensureDebtConfig(debt);
      const completedMonth = getDebtCompletedMonth(debt);
      if (!completedMonth || monthDiff(completedMonth, startMonth) <= 0) return sum;
      return sum + getDebtFreedStandardRate(debt, completedMonth);
    }, 0));
  }

  function getDebtStandardRatesCompletedInMonth(monthKey) {
    if (!isMonthKey(monthKey)) return 0;
    return roundMoney((state.debts || []).reduce((sum, debt) => {
      ensureDebtConfig(debt);
      if (getDebtCompletedMonth(debt) !== monthKey) return sum;
      return sum + getDebtFreedStandardRate(debt, monthKey);
    }, 0));
  }

  function buildSnowballPlan(startMonth = currentMonth, maxMonths = 72, options = {}) {
    const sourceDebts = (state.debts || []).map((debt) => {
      ensureDebtConfig(debt);
      return {
        id: debt.id,
        name: debt.name || 'Schuld',
        open: Math.max(0, Number(debt.amountOpen || 0)),
        rate: Math.max(0, getDebtRateForMonth(debt, startMonth)),
        monthlyRate: Math.max(0, Number(debt.monthlyRate || 0)),
        baseRate: Math.max(0, Number(debt.monthlyRate || 0)),
        rateTimeline: Array.isArray(debt.rateTimeline) ? debt.rateTimeline.map((entry) => ({
          month: entry.month,
          amount: Number(entry.amount || 0),
          pending: entry.pending === true
        })) : [],
        nextDueMonth: isMonthKey(debt.nextDueMonth) ? debt.nextDueMonth : startMonth,
        snowballEligible: isInstallmentDebtForSnowball(debt, startMonth),
        paymentType: debt.paymentType,
        paymentRuleMode: debt.paymentRuleMode,
        scheduledMonth: isMonthKey(debt.nextDueMonth) ? debt.nextDueMonth : '',
        creditorRule: debt.creditorRule && typeof debt.creditorRule === 'object' ? { ...debt.creditorRule } : null,
        excludeReason: getSnowballExcludeReason(debt, startMonth)
      };
    }).filter((debt) => debt.open > 0);
    // Nicht eingeplante Schulden sind nur echte offene Pläne/fehlende Raten.
    // Fest terminierte Einmalzahlungen (z. B. Telekom/Riverty AZ2 im Juni)
    // werden als geplante Einmalzahlung behandelt und dürfen die Schuldenfrei-Prognose
    // der Ratenschulden nicht blockieren.
    const noRate = sourceDebts.filter((debt) => debt.excludeReason
      && debt.paymentType !== 'one_time'
      && !getFixedDebtBudgetCandidates([debt]).length);
    const scheduledOneTime = sourceDebts.filter((debt) => debt.paymentType === 'one_time' && debt.open > 0 && isMonthKey(debt.scheduledMonth));
    const active = sourceDebts.filter((debt) => debt.snowballEligible);
    const planDebts = sourceDebts.filter((debt) => debt.paymentType !== 'one_time');
    const rows = [];
    const events = [];
    const automaticPayoffPlan = getAutomaticFullPayoffPlan();
    const payoffPlanActiveAtStart = automaticPayoffPlan
      && monthDiff(automaticPayoffPlan.firstReserveMonth, startMonth) >= 0;
    const dedicatedMonthlyAtStart = payoffPlanActiveAtStart ? Number(automaticPayoffPlan.monthlyAmount || 0) : 0;
    // Frühere Planmonate werden nicht mehr automatisch als wirklich angespart
    // behandelt. Ab dem Neustart im September zählt nur, was im jeweiligen
    // Monatsassistenten ausdrücklich als „Zurückgelegt“ bestätigt wurde.
    let dedicatedReserve = payoffPlanActiveAtStart
      ? getConfirmedDedicatedDebtReserveBeforeMonth(automaticPayoffPlan, startMonth)
      : 0;
    // Allgemeine Tagesgeld-Rücklage innerhalb des Schulden-Pools. Sie entsteht,
    // wenn ein Teil der 800 Euro wegen Zahlungsregeln noch nicht sinnvoll an
    // einen Gläubiger geschickt werden kann, und bleibt in Folgemonaten für
    // eine spätere Gesamtablösung gebunden.
    let debtSavingsReserve = getRecordedDebtSavingsReserveBeforeMonth(startMonth);
    let dedicatedFinished = false;
    const rolloverStart = roundMoney(Math.max(0, getHistoricalDebtRollover(startMonth) - dedicatedMonthlyAtStart));
    let rollover = rolloverStart;
    let month = startMonth;
    let debtFreeMonth = '';

    for (let i = 0; i < maxMonths && planDebts.some((debt) => debt.open > 0); i += 1) {
      let base = 0;
      let extra = 0;
      let budgetExtra = 0;
      let sm…162152 tokens truncated…pakt'));
    box.appendChild(createUiEl('p', 'small muted', 'Eine Tabelle je Monat und Posten: eigentliche Rate, zusätzlicher Vorschlag aus dem festen Monatsziel und geplante Gesamtzahlung.'));

    const table = document.createElement('table');
    table.className = 'list-table compact-table grouped-payment-table';
    table.innerHTML = '<thead><tr><th>Monat</th><th>Posten</th><th>Rate</th><th>+ aus Monatsziel</th><th>+ sonstige Extras</th><th>Geplant gesamt</th><th>Rest danach</th><th>Hinweis</th></tr></thead>';
    const tbody = document.createElement('tbody');
    let rendered = 0;

    (plan.rows || []).slice(0, maxMonths).forEach((row) => {
      const grouped = new Map();
      (Array.isArray(row.payments) ? row.payments : []).forEach((payment) => {
        const name = payment.debt || 'Unbekannt';
        if (!grouped.has(name)) {
          grouped.set(name, {
            debt: name,
            regular: 0,
            snowball: 0,
            dynamic: 0,
            planned: 0,
            remainingAfter: Number(payment.remainingAfter || 0),
            completed: false,
            notes: []
          });
        }
        const item = grouped.get(name);
        const amount = Number(payment.amount || 0);
        item.planned += amount;
        if (payment.type === 'rate') item.regular += amount;
        else if (payment.type === 'snowball' || payment.type === 'budget_extra') item.snowball += amount;
        else if (payment.type === 'dynamic') item.dynamic += amount;
        else if (payment.type === 'full_payoff') {
          item.regular += Number(payment.rateAmount || 0);
          item.snowball += Number(payment.snowballAmount || 0);
        }
        item.remainingAfter = Number(payment.remainingAfter || item.remainingAfter || 0);
        item.completed = item.completed || !!payment.completed;
        if (payment.note) item.notes.push(payment.note);
      });

      const transferNotes = new Map();
      (Array.isArray(row.freedTransfers) ? row.freedTransfers : []).forEach((entry) => {
        const target = entry.targetDebt || 'keine weitere Schuld / wird frei';
        const txt = `${entry.sourceDebt} läuft aus: ${euro(Number(entry.amount || 0))} ab ${formatMonthLabel(entry.transferMonth)} → ${target}`;
        const key = entry.targetDebt || '__free__';
        if (!transferNotes.has(key)) transferNotes.set(key, []);
        transferNotes.get(key).push(txt);
      });

      const items = Array.from(grouped.values()).sort((a, b) => {
        const extraA = Number(a.snowball || 0) + Number(a.dynamic || 0);
        const extraB = Number(b.snowball || 0) + Number(b.dynamic || 0);
        if (extraB !== extraA) return extraB - extraA;
        return a.debt.localeCompare(b.debt);
      });

      if (items.length === 0 && transferNotes.size === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${formatMonthLabel(row.month)}</td><td>keine Schuldenzahlung</td><td>0,00 €</td><td>-</td><td>-</td><td>0,00 €</td><td>${euro(Number(row.remaining || 0))}</td><td>-</td>`;
        tbody.appendChild(tr);
        rendered += 1;
        return;
      }

      items.forEach((item, index) => {
        const tr = document.createElement('tr');
        const notes = [];
        if (item.completed) notes.push('erledigt / läuft aus');
        if (item.notes.length) notes.push(...Array.from(new Set(item.notes)));
        if (transferNotes.has(item.debt)) notes.push(...transferNotes.get(item.debt));
        const hasExtra = Number(item.snowball || 0) > 0 || Number(item.dynamic || 0) > 0;
        tr.innerHTML = `
          <td>${index === 0 ? formatMonthLabel(row.month) : ''}</td>
          <td><strong>${item.debt}</strong></td>
          <td>${euro(Number(item.regular || 0))}</td>
          <td>${Number(item.snowball || 0) > 0 ? '<span class="snowball-pill">+' + euro(Number(item.snowball || 0)) + '</span>' : '-'}</td>
          <td>${Number(item.dynamic || 0) > 0 ? '<span class="dynamic-pill">+' + euro(Number(item.dynamic || 0)) + '</span>' : '-'}</td>
          <td class="${hasExtra ? 'amount-highlight' : ''}"><strong>${euro(Number(item.planned || 0))}</strong></td>
          <td>${euro(Number(item.remainingAfter || 0))}</td>
          <td>${notes.length ? notes.join('<br>') : '-'}</td>`;
        tbody.appendChild(tr);
        rendered += 1;
      });

      if (row.payoffReserve && !row.payoffReserve.canPayoff && Number(row.payoffReserve.reserveAdded || 0) > 0) {
        const reserve = row.payoffReserve;
        const tr = document.createElement('tr');
        tr.className = 'soft-row';
        tr.innerHTML = `
          <td>${items.length === 0 ? formatMonthLabel(row.month) : ''}</td>
          <td><strong>${reserve.targetDebt} · Rücklage</strong></td>
          <td>-</td>
          <td><span class="snowball-pill">+${euro(Number(reserve.reserveAdded || 0))}</span></td>
          <td>-</td>
          <td><strong>${euro(Number(reserve.reserveAdded || 0))}</strong></td>
          <td>${euro(Number(reserve.currentOpenAfterRate || 0))}</td>
          <td>Für spätere Gesamtforderung zurückgelegt · angespart ${euro(Number(reserve.reserveBalance || 0))}</td>`;
        tbody.appendChild(tr);
        rendered += 1;
      }

      if (transferNotes.has('__free__')) {
        transferNotes.get('__free__').forEach((txt, idx) => {
          const tr = document.createElement('tr');
          tr.className = 'soft-row';
          tr.innerHTML = `<td>${items.length === 0 && idx === 0 ? formatMonthLabel(row.month) : ''}</td><td><strong>frei werdend</strong></td><td>-</td><td>-</td><td>-</td><td>0,00 €</td><td>${euro(Number(row.remaining || 0))}</td><td>${txt}</td>`;
          tbody.appendChild(tr);
          rendered += 1;
        });
      }
    });

    if (!rendered) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="8">Keine geplanten Schuldenzahlungen im sichtbaren Zeitraum.</td>';
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    box.appendChild(table);
    return box;
  }

  function renderSnowballPlanCard(monthKey) {
    const plan = buildSnowballPlan(monthKey, 120);
    const suggestions = getDebtRolloverSuggestionsForMonth(monthKey, plan);
    if (!suggestions.length) return null;

    const card = document.createElement('div');
    card.className = 'sub-card debt-rollover-card';
    const h = document.createElement('h3');
    h.textContent = 'Auslaufende Rate bleibt im Schuldenbudget';
    card.appendChild(h);
    const p = document.createElement('p');
    p.className = 'small muted';
    p.textContent = 'Die Schlussrate bleibt noch vollständig in ihrem letzten Monat. Ab dem Folgemonat wird der Betrag innerhalb des festen monatlichen Schuldenziels für die nächste geeignete Schuld vorgeschlagen.';
    card.appendChild(p);
    const list = document.createElement('div');
    list.className = 'debt-rollover-list';
    suggestions.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'debt-rollover-row';
      const source = document.createElement('div');
      source.appendChild(createUiEl('span', 'pill success', entry.status === 'completed' ? 'Schlussrate bezahlt' : 'Letzte Rate in diesem Monat'));
      source.appendChild(createUiEl('strong', '', entry.sourceDebt || 'Schuld'));
      source.appendChild(createUiEl('small', 'muted', `Standardrate: ${euro(Number(entry.amount || 0))}`));

      const transfer = document.createElement('div');
      transfer.appendChild(createUiEl('span', 'debt-rollover-arrow', '→'));
      transfer.appendChild(createUiEl('strong', '', `Frei ab ${formatMonthLabel(entry.transferMonth)}`));
      transfer.appendChild(createUiEl(
        'small',
        'muted',
        entry.targetDebt
          ? (entry.reserveForPayoff
              ? `Plan: ${euro(Number(entry.amount || 0))} monatlich für „${entry.targetDebt}“ zurücklegen. Sobald Rücklage plus Regelrate reichen, die Gesamtforderung bezahlen.`
              : `Vorschlag: ${euro(Number(entry.amount || 0))} monatlich auf „${entry.targetDebt}“ legen.`)
          : 'Keine passende Ratenschuld offen – der Betrag bleibt im Schulden-Pool frei.'
      ));
      row.appendChild(source);
      row.appendChild(transfer);
      list.appendChild(row);
    });
    card.appendChild(list);
    return card;
  }

  function markDebtPaid(debt, plannedAmount, breakdown = {}) {
    ensureDebtConfig(debt);
    const paidMonth = currentMonth;
    if (!isMonthKey(paidMonth)) {
      alert('Bitte zuerst einen gültigen Monat auswählen.');
      return;
    }
    const minimumRate = Number(getDebtRateForMonth(debt, paidMonth) || getDebtRateForMonth(debt, debt.nextDueMonth || paidMonth) || 0);
    const amount = Number(plannedAmount || 0) > 0 ? Number(plannedAmount || 0) : minimumRate;
    if (!(amount > 0)) {
      alert('Für diese Schuld ist in diesem Monat keine Zahlung geplant.');
      return;
    }
    const sourceParts = ['Schuldenbereich'];
    if (Number(breakdown.rate || 0) > 0) sourceParts.push(`Rate ${euro(Number(breakdown.rate || 0))}`);
    if (Number(breakdown.snowball || 0) > 0) sourceParts.push(`zusätzlicher Vorschlag ${euro(Number(breakdown.snowball || 0))}`);
    showDebtPaymentEditor(debt, {
      month: paidMonth,
      amount,
      mode: 'regular',
      source: sourceParts.join(' · '),
      note: `${sourceParts.join(' · ')} · aus dem festen Schuldenbudget`,
      paymentMethod: debt.plannedPaymentMethod || '',
      afterSave: () => saveState()
    });
  }

  function showDebtRateEditor(debt) {
    ensureDebtConfig(debt);
    const refs = {};
    const content = document.createElement('div');
    content.className = 'modal-form';

    const info = document.createElement('p');
    info.className = 'small muted';
    const currentRate = getDebtRateForMonth(debt, currentMonth);
    info.innerHTML = `<strong>${debt.name}</strong><br>Aktuelle Rate in ${formatMonthLabel(currentMonth)}: <strong>${euro(currentRate)}</strong>${getNextDebtRateChangeText(debt) ? `<br>${getNextDebtRateChangeText(debt)}` : ''}`;
    content.appendChild(info);

    const row1 = document.createElement('div');
    row1.className = 'row';
    refs.monthInput = document.createElement('input');
    refs.monthInput.type = 'month';
    refs.monthInput.value = getNextAllowedDebtRateChangeMonth(debt, currentMonth);
    refs.amountInput = createMoneyField(currentRate > 0 ? currentRate : '');
    row1.appendChild(createLabelInput('Gültig ab Monat', refs.monthInput));
    row1.appendChild(createLabelInput('Neue Rate', refs.amountInput));
    content.appendChild(row1);

    const row2 = document.createElement('div');
    row2.className = 'row';
    refs.modeSelect = document.createElement('select');
    refs.modeSelect.innerHTML = `
      <option value="from_month">Ab diesem Monat dauerhaft</option>
      <option value="single_month">Nur dieser Monat</option>
    `;
    row2.appendChild(createLabelInput('Gültigkeit', refs.modeSelect));
    content.appendChild(row2);

    refs.pendingCheck = document.createElement('input');
    refs.pendingCheck.type = 'checkbox';
    refs.pendingCheck.checked = isDebtRatePendingForMonth(debt, refs.monthInput.value);
    refs.monthInput.addEventListener('change', () => {
      refs.pendingCheck.checked = isDebtRatePendingForMonth(debt, refs.monthInput.value);
    });
    const pendingLabel = createUiEl('label', 'check-line');
    pendingLabel.appendChild(refs.pendingCheck);
    pendingLabel.appendChild(document.createTextNode('Beantragt – noch nicht bewilligt'));
    content.appendChild(pendingLabel);

    const rateRuleText = getDebtRateChangeRuleText(debt);
    if (rateRuleText) {
      const ruleInfo = document.createElement('p');
      ruleInfo.className = 'small warning-text';
      ruleInfo.textContent = rateRuleText + ' Wenn du einen anderen Monat auswählst, wird die Änderung nicht gespeichert; Sonderzahlungen kannst du weiterhin über „Zahlung eintragen“ buchen.';
      content.appendChild(ruleInfo);
    }

    const timeline = document.createElement('p');
    timeline.className = 'small muted';
    timeline.innerHTML = `<strong>Ratenverlauf:</strong> ${getDebtRateTimelineText(debt) || 'keine abweichende Rate hinterlegt'}`;
    content.appendChild(timeline);

    const hint = document.createElement('p');
    hint.className = 'small muted';
    hint.textContent = getDebtAnnualRateRule(debt)
      ? 'Reguläre Ratenänderungen sind bei dieser Schuld nur zum erlaubten Prüfmonat möglich. Freiwillige Sonderzahlungen bitte über „Zahlung eintragen“ buchen.'
      : (getDebtExtraPaymentMode(debt) === 'none'
        ? 'Die neue Rate wird im Monatsplan berücksichtigt. Markiere sie als beantragt, solange die Bewilligung noch aussteht. Sondertilgungen bleiben ausgeschlossen.'
        : 'Die neue Rate wird im Monatsplan ab dem gewählten Monat berücksichtigt. Markiere sie als beantragt, solange die Bewilligung noch aussteht.');
    content.appendChild(hint);

    showModal('Rate ändern', content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const month = refs.monthInput.value;
          const amount = parseMoneyInput(refs.amountInput.value);
          if (!isMonthKey(month)) return alert('Bitte einen gültigen Monat wählen.');
          if (!Number.isFinite(amount) || amount < 0) return alert('Bitte eine gültige Rate eingeben.');
          if (!isDebtRateChangeAllowedInMonth(debt, month)) {
            const allowed = getNextAllowedDebtRateChangeMonth(debt, month);
            refs.monthInput.value = allowed;
            return alert(`${debt.name}: Die Rate darf nur jährlich zum 01.${String(getDebtAnnualRateRule(debt).month).padStart(2, '0')}. angepasst werden. Nächster zulässiger Monat: ${formatMonthLabel(allowed)}.`);
          }
          const oldRate = getDebtRateForMonth(debt, month);
          const rateOptions = { manual: true, pending: refs.pendingCheck.checked };
          const pendingLog = refs.pendingCheck.checked ? ' (beantragt – noch nicht bewilligt)' : '';
          if (refs.modeSelect.value === 'single_month') {
            if (!setDebtRateOnlyForMonth(debt, month, amount, rateOptions)) return alert('Die Rate konnte für diesen Monat nicht geändert werden.');
            addChangeLog('Schulden', `${debt.name}: Rate nur ${formatMonthLabel(month)} von ${euro(oldRate)} auf ${euro(amount)} geändert${pendingLog}`, month);
          } else {
            if (!setDebtRateFromMonth(debt, month, amount, rateOptions)) return alert('Die Rate konnte ab diesem Monat nicht geändert werden.');
            addChangeLog('Schulden', `${debt.name}: Rate ab ${formatMonthLabel(month)} von ${euro(oldRate)} auf ${euro(amount)} geändert${pendingLog}`, month);
          }
          if (debt.paymentType === 'open_plan' && amount > 0) debt.paymentType = 'installment';
          saveState();
          render();
          close();
        }
      }
    ]);
  }

  function showDebtPaymentEditor(debt, defaults = {}) {
    ensureDebtConfig(debt);
    const refs = {};
    const paymentMode = getDebtExtraPaymentMode(debt);
    const fullPayoffOnly = paymentMode === 'full_payoff_only';
    const regularOnly = paymentMode === 'none' && defaults.allowUnrestrictedPayment !== true;
    const content = document.createElement('div');
    content.className = 'modal-form';

    const info = document.createElement('p');
    info.className = 'small muted';
    info.innerHTML = `<strong>${debt.name}</strong> · Offen: ${euro(Number(debt.amountOpen || 0))} · Rate: ${euro(Number(getDebtRateForMonth(debt, currentMonth) || 0))}`;
    content.appendChild(info);

    const row1 = document.createElement('div');
    row1.className = 'row';
    refs.monthInput = document.createElement('input');
    refs.monthInput.type = 'month';
    refs.monthInput.value = isMonthKey(defaults.month)
      ? defaults.month
      : (isMonthKey(debt.nextDueMonth) ? debt.nextDueMonth : currentMonth);
    const defaultRate = Number(getDebtRateForMonth(debt, currentMonth) || 0);
    const requestedAmount = Number(defaults.amount || 0) > 0 ? Number(defaults.amount) : 0;
    refs.amountInput = createMoneyField(requestedAmount > 0 ? requestedAmount : (defaultRate > 0 ? defaultRate : ''));
    row1.appendChild(createLabelInput('Zahlungsmonat', refs.monthInput));
    row1.appendChild(createLabelInput('Betrag', refs.amountInput));
    content.appendChild(row1);

    const row2 = document.createElement('div');
    row2.className = 'row';
    refs.typeSelect = document.createElement('select');
    refs.typeSelect.innerHTML = fullPayoffOnly
      ? `
        <option value="regular">Vereinbarte Rate bezahlen</option>
        <option value="extra">Gesamte Forderung vollständig bezahlen</option>
      `
      : (regularOnly
        ? '<option value="regular">Vereinbarte Rate bezahlen</option>'
        : `
        <option value="regular">Regelrate als bezahlt markieren</option>
        <option value="partial">Teilzahlung ohne Monatsabschluss</option>
        <option value="extra">Sonderzahlung ohne Monatsabschluss</option>
      `);
    const allowedPaymentModes = fullPayoffOnly ? ['regular', 'extra'] : (regularOnly ? ['regular'] : ['regular', 'partial', 'extra']);
    if (allowedPaymentModes.includes(defaults.mode)) refs.typeSelect.value = defaults.mode;
    refs.noteInput = document.createElement('input');
    refs.noteInput.type = 'text';
    refs.noteInput.placeholder = 'Notiz optional';
    refs.noteInput.value = defaults.note || '';
    row2.appendChild(createLabelInput('Schuldzahlung', refs.typeSelect));
    row2.appendChild(createLabelInput('Notiz', refs.noteInput));
    content.appendChild(row2);

    const paymentRow = document.createElement('div');
    paymentRow.className = 'row';
    appendHouseholdPaymentMethodField(paymentRow, refs, defaults, { defaultValue: 'transfer' });
    content.appendChild(paymentRow);

    if (fullPayoffOnly) {
      const creditorInfo = document.createElement('div');
      creditorInfo.className = 'notice info';
      creditorInfo.textContent = 'Bei diesem Zahlungsplan sind nur die vereinbarte Rate oder die vollständige Gesamtforderung möglich. Einzelne Sonderzahlungen werden deshalb nicht angeboten.';
      content.appendChild(creditorInfo);
      const syncFullPayoffAmount = () => {
        const total = Math.max(0, Number(debt.amountOpen || 0));
        const rate = Math.min(total, Math.max(0, Number(getDebtRateForMonth(debt, refs.monthInput.value || currentMonth) || defaultRate)));
        refs.amountInput.value = formatNumberInput(refs.typeSelect.value === 'extra' ? total : rate);
        refs.amountInput.readOnly = true;
      };
      refs.typeSelect.addEventListener('change', syncFullPayoffAmount);
      refs.monthInput.addEventListener('change', syncFullPayoffAmount);
      syncFullPayoffAmount();
    } else if (regularOnly) {
      const creditorInfo = document.createElement('div');
      creditorInfo.className = 'notice info';
      creditorInfo.textContent = inferDebtPaymentRuleMode(debt) === 'payment_info_missing'
        ? 'Für diese Schuld ist kein Zahlungsweg für freiwillige Zahlungen hinterlegt. Deshalb kann hier nur die vereinbarte Rate eingetragen werden.'
        : 'Für diese Schuld ist ausschließlich die vereinbarte Rate erlaubt. Teil- und Sonderzahlungen werden deshalb nicht angeboten.';
      content.appendChild(creditorInfo);
      const syncRegularPaymentAmount = () => {
        const total = Math.max(0, Number(debt.amountOpen || 0));
        const rate = Math.min(total, Math.max(0, Number(getDebtRateForMonth(debt, refs.monthInput.value || currentMonth) || defaultRate)));
        refs.amountInput.value = formatNumberInput(rate);
        refs.amountInput.readOnly = true;
      };
      refs.monthInput.addEventListener('change', syncRegularPaymentAmount);
      syncRegularPaymentAmount();
    }

    if (defaults.mode === 'extra' && !regularOnly) {
      const suggestionInfo = document.createElement('div');
      suggestionInfo.className = 'notice success';
      suggestionInfo.textContent = fullPayoffOnly
        ? 'Die vollständige Ablösung ist vorbereitet. Bitte den aktuellen Gesamtbetrag beim Anbieter prüfen; erst mit „Speichern“ wird die Schuld als bezahlt übernommen.'
        : 'Freiwilliger dynamischer Vorschlag: Betrag und Monat sind vorbereitet, werden aber erst mit „Speichern“ als echte Sonderzahlung übernommen.';
      content.appendChild(suggestionInfo);
    }

    if (debt && getDebtRateTimelineText(debt)) {
      const timelineInfo = document.createElement('p');
      timelineInfo.className = 'small muted';
      timelineInfo.innerHTML = `<strong>Aktueller Ratenverlauf:</strong> ${getDebtRateTimelineText(debt)}`;
      content.appendChild(timelineInfo);
    }

    refs.bookAccountCheck = { checked: false };
    const hint = document.createElement('p');
    hint.className = 'small muted';
    hint.textContent = 'Bei einer Regelrate wird der verknüpfte Kostenposten automatisch mit dem Ratenbetrag als bezahlt markiert. Sonderzahlungen bleiben ausschließlich im Schuldenplan. Die Monatsausgabe wird dadurch nicht doppelt abgezogen.';
    content.appendChild(hint);

    showModal('Zahlung eintragen', content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const month = refs.monthInput.value;
          const amount = parseMoneyInput(refs.amountInput.value);
          if (!isMonthKey(month)) return alert('Bitte einen gültigen Monat wählen.');
          if (!Number.isFinite(amount) || amount <= 0) return alert('Bitte einen gültigen Betrag eingeben.');
          const mode = refs.typeSelect.value;
          if ((mode === 'partial' || mode === 'extra') && !isDebtExtraPaymentAllowed(debt) && defaults.allowUnrestrictedPayment !== true) {
            return alert(`${debt.name}: Für diese Schuld sind keine freiwilligen Sonderzahlungen erlaubt.`);
          }
          if (fullPayoffOnly) {
            const open = Number(debt.amountOpen || 0);
            const contractualRate = Math.min(open, Number(getDebtRateForMonth(debt, month) || defaultRate || 0));
            if (mode === 'regular' && Math.abs(amount - contractualRate) > 0.01) {
              return alert(`${debt.name}: Bitte die vereinbarte Rate von ${euro(contractualRate)} verwenden.`);
            }
            if (mode === 'extra' && Math.abs(amount - open) > 0.01) {
              return alert(`${debt.name}: Eine zusätzliche Zahlung ist nur als vollständige Gesamtforderung von ${euro(open)} möglich.`);
            }
          } else if (regularOnly) {
            const open = Number(debt.amountOpen || 0);
            const contractualRate = Math.min(open, Number(getDebtRateForMonth(debt, month) || defaultRate || 0));
            if (mode !== 'regular' || Math.abs(amount - contractualRate) > 0.01) {
              return alert(`${debt.name}: Bitte nur die vereinbarte Rate von ${euro(contractualRate)} verwenden.`);
            }
          }
          const markAsMonthly = mode === 'regular';
          if (markAsMonthly && !(getDebtRateForMonth(debt, currentMonth) > 0)) return alert('Für eine Regelrate muss zuerst eine Monatsrate hinterlegt sein.');
          if (addDebtPayment(debt, {
            month,
            amount,
            source: defaults.source || (mode === 'regular' ? 'Regelrate' : (mode === 'partial' ? 'Teilzahlung' : (fullPayoffOnly ? 'Gesamtablösung' : 'Sonderzahlung'))),
            note: refs.noteInput.value.trim(),
            paymentMethod: normalizeHouseholdPaymentMethod(refs.paymentMethodSelect.value),
            markAsMonthly,
            linkedPostAmount: markAsMonthly
              ? Math.min(amount, Number(getDebtRateForMonth(debt, month) || defaultRate || amount))
              : undefined,
            bookAccountTransaction: ACCOUNTS_ENABLED && refs.bookAccountCheck.checked
          })) {
            if (Number(defaults.debtReserveWithdrawalAmount || 0) > 0) {
              recordDebtSavingsWithdrawal(
                defaults.debtReserveWithdrawalActionKey || `${month}|${debt.id}|reserve-withdrawal`,
                month,
                Number(defaults.debtReserveWithdrawalAmount || 0),
                debt
              );
            }
            if (Number(defaults.debtReserveRemainderAmount || 0) > 0) {
              setRecordedDebtSavingsDeposit(
                defaults.debtReserveRemainderActionKey || `${month}|${debt.id}|reserve-remainder`,
                month,
                Number(defaults.debtReserveRemainderAmount || 0),
                true
              );
            }
            if (typeof defaults.afterSave === 'function') defaults.afterSave();
            saveState();
            render();
            close();
          } else {
            alert('Die Zahlung konnte nicht eingetragen werden.');
          }
        }
      }
    ]);
  }

  function showDebtEditor(editDebt) {
    const refs = {};
    const content = document.createElement('div');
    content.className = 'modal-form';

    const row1 = document.createElement('div');
    row1.className = 'row';
    refs.nameInput = document.createElement('input');
    refs.nameInput.type = 'text';
    if (editDebt) ensureDebtConfig(editDebt);
    refs.nameInput.value = editDebt ? editDebt.name : '';
    refs.openInput = createMoneyField(editDebt ? editDebt.amountOpen : '');
    row1.appendChild(createLabelInput('Name der Schuld', refs.nameInput));
    row1.appendChild(createLabelInput('Offener Betrag', refs.openInput));
    content.appendChild(row1);

    const typeRow = document.createElement('div');
    typeRow.className = 'row';
    refs.paymentTypeSelect = document.createElement('select');
    refs.paymentTypeSelect.innerHTML = `
      <option value="installment">Ratenzahlung</option>
      <option value="one_time">Einmalzahlung</option>
      <option value="open_plan">Ratenplan offen</option>
    `;
    refs.paymentTypeSelect.value = editDebt ? (editDebt.paymentType || inferDebtPaymentType(editDebt)) : 'installment';
    typeRow.appendChild(createLabelInput('Zahlungsart', refs.paymentTypeSelect));
    refs.balanceCheckModeSelect = document.createElement('select');
    refs.balanceCheckModeSelect.innerHTML = `
      <option value="monthly">Monatlich · Stand einsehbar</option>
      <option value="annual">Jährlich · Stand nicht laufend einsehbar</option>
    `;
    refs.balanceCheckModeSelect.value = editDebt && editDebt.balanceCheckMode === 'monthly' ? 'monthly' : 'annual';
    typeRow.appendChild(createLabelInput('Schuldenstand prüfen', refs.balanceCheckModeSelect));
    refs.accountSelect = { value: '' };
    if (ACCOUNTS_ENABLED) {
      refs.accountSelect = createAccountSelect(editDebt ? editDebt.accountId : getDefaultAccountIdForContext('personal', 'benny'), { includeNone: true });
      typeRow.appendChild(createLabelInput('Zahlungskonto', refs.accountSelect));
    }
    content.appendChild(typeRow);

    const paymentRuleRow = document.createElement('div');
    paymentRuleRow.className = 'row';
    refs.paymentRuleSelect = document.createElement('select');
    getDebtPaymentRuleOptions().forEach(([value, label]) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      refs.paymentRuleSelect.appendChild(option);
    });
    refs.paymentRuleSelect.value = editDebt ? inferDebtPaymentRuleMode(editDebt) : 'flexible';
    paymentRuleRow.appendChild(createLabelInput('Zahlungsmöglichkeit', refs.paymentRuleSelect));
    paymentRuleRow.appendChild(createUiEl('p', 'small muted', 'Diese Auswahl steuert automatisch, ob die Schuld für Sonderzahlungen, Gesamtablösung und das zusätzliche monatliche Schuldenbudget verwendet werden darf.'));
    content.appendChild(paymentRuleRow);

    const row2 = document.createElement('div');
    row2.className = 'row';
    refs.rateInput = createMoneyField(editDebt ? editDebt.monthlyRate : '');
    refs.dueInput = document.createElement('input');
    refs.dueInput.type = 'month';
    refs.dueInput.value = editDebt ? editDebt.nextDueMonth : currentMonth;
    row2.appendChild(createLabelInput('Monatsrate', refs.rateInput));
    row2.appendChild(createLabelInput('Nächste Fälligkeit', refs.dueInput));
    content.appendChild(row2);

    const paymentDetailsRow = document.createElement('div');
    paymentDetailsRow.className = 'row';
    refs.plannedPaymentMethodSelect = document.createElement('select');
    refs.plannedPaymentMethodSelect.innerHTML = `
      <option value="">Noch nicht angegeben</option>
      <option value="standing_order">Dauerauftrag</option>
      <option value="direct_debit">Lastschrift</option>
      <option value="transfer">Überweisung</option>
      <option value="transfer_after_notice">Überweisung nach Zahlungsbescheid</option>
    `;
    refs.plannedPaymentMethodSelect.value = editDebt ? (editDebt.plannedPaymentMethod || '') : '';
    paymentDetailsRow.appendChild(createLabelInput('Geplanter Zahlungsweg', refs.plannedPaymentMethodSelect));
    refs.dueDayInput = document.createElement('input');
    refs.dueDayInput.type = 'number';
    refs.dueDayInput.min = '1';
    refs.dueDayInput.max = '31';
    refs.dueDayInput.step = '1';
    refs.dueDayInput.placeholder = 'optional';
    refs.dueDayInput.value = editDebt && Number(editDebt.dueDay) > 0 ? String(editDebt.dueDay) : '';
    paymentDetailsRow.appendChild(createLabelInput('Fälligkeitstag im Monat', refs.dueDayInput));
    content.appendChild(paymentDetailsRow);

    const hint = document.createElement('p');
    hint.className = 'small muted';
    hint.textContent = 'Der geplante Zahlungsweg wird beim Eintragen einer Zahlung vorausgewählt. Der Fälligkeitstag ist optional und kann zwischen 1 und 31 liegen. Die App fragt einsehbare Schuldenstände monatlich ab, alle anderen nur alle zwölf Monate.';
    content.appendChild(hint);

    showModal(editDebt ? 'Schuld bearbeiten' : 'Neue Schuld anlegen', content, [
      {
        label: 'Abbrechen',
        className: 'secondary',
        onClick: (close) => close()
      },
      {
        label: editDebt ? 'Speichern' : 'Anlegen',
        className: 'primary',
        onClick: (close) => {
          const name = refs.nameInput.value.trim();
          const open = parseMoneyInput(refs.openInput.value);
          let rate = parseMoneyInput(refs.rateInput.value);
          const due = refs.dueInput.value;
          const plannedPaymentMethod = ['standing_order', 'direct_debit', 'transfer', 'transfer_after_notice'].includes(refs.plannedPaymentMethodSelect.value)
            ? refs.plannedPaymentMethodSelect.value
            : '';
          const dueDayValue = refs.dueDayInput.value.trim();
          const dueDay = dueDayValue ? Number(dueDayValue) : 0;
          const paymentType = refs.paymentTypeSelect.value;
          const paymentRuleMode = DEBT_PAYMENT_RULE_MODES.includes(refs.paymentRuleSelect.value) ? refs.paymentRuleSelect.value : 'flexible';
          const balanceCheckMode = refs.balanceCheckModeSelect.value === 'monthly' ? 'monthly' : 'annual';
          if (!name) return alert('Name darf nicht leer sein.');
          if (!Number.isFinite(open) || open < 0) return alert('Bitte einen gültigen offenen Betrag eingeben.');
          if (!Number.isFinite(rate)) rate = 0;
          if (rate < 0) return alert('Bitte eine gültige Monatsrate eingeben.');
          if (paymentType === 'installment' && open > 0 && !(rate > 0)) return alert('Bei Ratenzahlung muss eine Monatsrate größer 0 € hinterlegt sein.');
          if (paymentType === 'open_plan') rate = 0;
          if (!due || !/^\d{4}-\d{2}$/.test(due)) return alert('Bitte eine gültige Fälligkeit wählen.');
          if (dueDayValue && (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)) return alert('Bitte einen Fälligkeitstag zwischen 1 und 31 eingeben oder das Feld leer lassen.');
          if (editDebt && getDebtAnnualRateRule(editDebt) && Math.abs(Number(editDebt.monthlyRate || 0) - rate) > 0.01 && !isDebtRateChangeAllowedInMonth(editDebt, currentMonth)) {
            return alert(`${editDebt.name}: Die Monatsrate darf nur zum 01.${String(getDebtAnnualRateRule(editDebt).month).padStart(2, '0')}. geändert werden. Nutze dafür bitte „Rate ändern“ und wähle den Mai des jeweiligen Jahres.`);
          }

          if (editDebt) {
            const wasOpen = Number(editDebt.amountOpen || 0) > 0;
            editDebt.name = name;
            editDebt.amountOpen = open;
            editDebt.monthlyRate = rate;
            editDebt.paymentType = paymentType;
            editDebt.paymentRuleMode = paymentRuleMode;
            editDebt.balanceCheckMode = balanceCheckMode;
            editDebt.nextDueMonth = due;
            editDebt.plannedPaymentMethod = plannedPaymentMethod;
            editDebt.dueDay = dueDay;
            editDebt.accountId = ACCOUNTS_ENABLED ? (refs.accountSelect.value || '') : '';
            if (open <= 0 && wasOpen) editDebt.completedMonth = currentMonth;
            if (open > 0) delete editDebt.completedMonth;
            ensureDebtConfig(editDebt);
            recalculateDebtPlanningAfterBalanceChange(editDebt, currentMonth);
          } else {
            const newDebt = { id: generateId(), name, amountOpen: open, monthlyRate: rate, paymentType, paymentRuleMode, balanceCheckMode, balanceChecks: [], nextDueMonth: due, plannedPaymentMethod, dueDay, paidMonths: [], rateTimeline: [], accountId: ACCOUNTS_ENABLED ? (refs.accountSelect.value || '') : '' };
            if (open <= 0) newDebt.completedMonth = currentMonth;
            state.debts.push(newDebt);
            ensureDebtConfig(newDebt);
            recalculateDebtPlanningAfterBalanceChange(newDebt, currentMonth);
          }
          saveState();
          close();
          render();
        }
      }
    ]);
  }
  function isContractDateKey(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return false;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
    return date.getFullYear() === Number(match[1])
      && date.getMonth() === Number(match[2]) - 1
      && date.getDate() === Number(match[3]);
  }

  function contractDateToKey(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function contractKeyToDate(value) {
    if (!isContractDateKey(value)) return null;
    const [year, month, day] = String(value).split('-').map(Number);
    return new Date(year, month - 1, day, 12, 0, 0, 0);
  }

  function addContractCalendarMonths(date, months) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
    const day = date.getDate();
    const target = new Date(date.getFullYear(), date.getMonth() + Number(months || 0), 1, 12, 0, 0, 0);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0, 12, 0, 0, 0).getDate();
    target.setDate(Math.min(day, lastDay));
    return target;
  }

  function formatContractDate(value) {
    const date = typeof value === 'string' ? contractKeyToDate(value) : value;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString('de-DE') : 'fehlt';
  }

  function getContractCategories() {
    return ['Strom', 'Gas / Heizung', 'Internet', 'Mobilfunk', 'Versicherung', 'Abo', 'Mitgliedschaft', 'Leasing / Finanzierung', 'Sonstiges'];
  }

  function normalizeContractSourceType(value) {
    return value === 'common' || value === 'personal' ? value : '';
  }

  function normalizeContractMatchKey(value) {
    return String(value || '')
      .toLocaleLowerCase('de-DE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function normalizeContractSuggestionDismissals() {
    if (!Array.isArray(state.contractSuggestionDismissals)) state.contractSuggestionDismissals = [];
    state.contractSuggestionDismissals = Array.from(new Set(state.contractSuggestionDismissals
      .map((key) => String(key || '').trim())
      .filter(Boolean)));
  }

  function getContractSourcePost(contract) {
    if (!contract || !contract.sourcePostId) return null;
    const sourceType = normalizeContractSourceType(contract.sourceType);
    const list = sourceType === 'common'
      ? state.commonCosts
      : sourceType === 'personal'
        ? state.personalCosts
        : null;
    return Array.isArray(list) ? list.find((post) => post && String(post.id || '') === String(contract.sourcePostId)) || null : null;
  }

  function getContractSourceReferenceMonth(post) {
    const actualMonth = dateToMonthKey(new Date());
    if (isPostActiveInMonth(post, actualMonth)) return actualMonth;
    if (isMonthKey(post && post.endMonth)) return post.endMonth;
    if (isMonthKey(post && post.startMonth)) return post.startMonth;
    return actualMonth;
  }

  function syncContractFromSource(contract) {
    const post = getContractSourcePost(contract);
    if (!post) return contract;
    ensurePostConfig(post);
    const sourceMonth = getContractSourceReferenceMonth(post);
    contract.amount = roundMoney(Math.max(0, Number(getEffectiveAmountForMonth(post, sourceMonth) || 0)));
    contract.billingIntervalMonths = Math.max(1, Math.round(Number(post.interval || 1)));
    if (!contract.name) contract.name = String(post.name || '').trim();
    return contract;
  }

  function getContractSourceLabel(sourceType, post) {
    if (sourceType === 'common') return 'Gemeinsame Kosten';
    const person = post && post.personId ? getPersonById(post.personId) : null;
    return person ? `Persönliche Ausgaben · ${person.name}` : 'Persönliche Ausgaben';
  }

  function getContractSuggestionKey(sourceType, post) {
    const stableId = String(post && post.id || '').trim();
    if (stableId) return `${sourceType}:${stableId}`;
    return `${sourceType}:${String(post && post.personId || '')}:${normalizeContractMatchKey(post && post.name)}:${String(post && post.startMonth || '')}`;
  }

  function inferContractCategory(name) {
    const key = normalizeContractMatchKey(name);
    if (/strom|energie/.test(key)) return 'Strom';
    if (/gas|heizung|waerme|fernwaerme/.test(key)) return 'Gas / Heizung';
    if (/internet|festnetz|dsl|kabel/.test(key)) return 'Internet';
    if (/mobilfunk|handy|smartphone/.test(key)) return 'Mobilfunk';
    if (/versicherung|haftpflicht|hausrat|rechtsschutz|zahnzusatz|huk/.test(key)) return 'Versicherung';
    if (/fitness|verein|partei|gewerkschaft|mitglied|beitrag|ver di|afd/.test(key)) return 'Mitgliedschaft';
    if (/leasing|finanzierung/.test(key)) return 'Leasing / Finanzierung';
    if (/prime|sky|stream|netflix|spotify|apple|chatgpt|abo/.test(key)) return 'Abo';
    return 'Sonstiges';
  }

  function isLikelyContractPost(post) {
    if (!post || typeof post !== 'object') return false;
    ensurePostConfig(post);
    if (post.oneTime === true || post.linkedDebtId || getLinkedDebtForPost(post)) return false;
    if (post.linkedSavingsGoalId || getLinkedSavingsGoal(post)) return false;
    const actualMonth = dateToMonthKey(new Date());
    if (!isPostActiveInMonth(post, actualMonth)) return false;
    if (!(Number(getEffectiveAmountForMonth(post, actualMonth)) > 0)) return false;
    const nameKey = normalizeContractMatchKey(post.name);
    if (!nameKey) return false;
    return !/(^| )(einkaufsgeld|tankgeld|rauchzeug|friseur|taschengeld|haushaltsgeld|lebensmittel|kraftstoff|benzin|diesel|rucklage|ruecklage|sparen|sparbetrag|sonderausgabe)( |$)/.test(nameKey);
  }

  function getContractSuggestions(options = {}) {
    normalizeContractSuggestionDismissals();
    const includeDismissed = options.includeDismissed === true;
    const linkedKeys = new Set(state.contracts
      .filter((contract) => contract.sourcePostId && normalizeContractSourceType(contract.sourceType))
      .map((contract) => `${contract.sourceType}:${contract.sourcePostId}`));
    const existingNames = new Set(state.contracts
      .filter((contract) => !contract.sourcePostId)
      .map((contract) => normalizeContractMatchKey(contract.name))
      .filter(Boolean));
    const dismissed = new Set(state.contractSuggestionDismissals);
    const seen = new Set();
    const suggestions = [];
    const addSuggestion = (sourceType, post) => {
      if (!isLikelyContractPost(post)) return;
      const key = getContractSuggestionKey(sourceType, post);
      if (linkedKeys.has(key) || (!includeDismissed && dismissed.has(key))) return;
      const nameKey = normalizeContractMatchKey(post.name);
      const personKey = sourceType === 'personal' ? String(post.personId || '') : '';
      const duplicateKey = `${sourceType}:${personKey}:${nameKey}`;
      if (seen.has(duplicateKey) || existingNames.has(nameKey)) return;
      seen.add(duplicateKey);
      const referenceMonth = getContractSourceReferenceMonth(post);
      suggestions.push({
        key,
        sourceType,
        sourcePostId: String(post.id || ''),
        post,
        name: String(post.name || '').trim(),
        category: inferContractCategory(post.name),
        amount: roundMoney(Number(getEffectiveAmountForMonth(post, referenceMonth) || 0)),
        billingIntervalMonths: Math.max(1, Math.round(Number(post.interval || 1))),
        startDate: isMonthKey(post.startMonth) ? `${post.startMonth}-01` : '',
        sourceLabel: getContractSourceLabel(sourceType, post),
        dismissed: dismissed.has(key)
      });
    };
    (state.commonCosts || []).forEach((post) => addSuggestion('common', post));
    (state.personalCosts || []).forEach((post) => addSuggestion('personal', post));
    return suggestions.sort((a, b) => a.sourceLabel.localeCompare(b.sourceLabel, 'de') || a.name.localeCompare(b.name, 'de'));
  }

  function dismissContractSuggestion(suggestion) {
    if (!suggestion || !suggestion.key) return;
    normalizeContractSuggestionDismissals();
    if (!state.contractSuggestionDismissals.includes(suggestion.key)) state.contractSuggestionDismissals.push(suggestion.key);
    addChangeLog('Verträge', `${suggestion.name || 'Kostenposten'} als „Kein Vertrag“ markiert.`, currentMonth);
    saveState();
    render();
  }

  function restoreDismissedContractSuggestions() {
    normalizeContractSuggestionDismissals();
    if (!state.contractSuggestionDismissals.length) return;
    state.contractSuggestionDismissals = [];
    addChangeLog('Verträge', 'Ausgeblendete Vertragsvorschläge wieder eingeblendet.', currentMonth);
    saveState();
    render();
  }

  function normalizeContract(contract) {
    const item = contract && typeof contract === 'object' ? contract : {};
    const numberOr = (value, fallback, min = 0, max = 600) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return fallback;
      return Math.min(max, Math.max(min, parsed));
    };
    const categories = getContractCategories();
    item.id = String(item.id || generateId());
    item.name = String(item.name || '').trim();
    item.provider = String(item.provider || '').trim();
    item.category = categories.includes(item.category) ? item.category : 'Sonstiges';
    item.amount = roundMoney(numberOr(item.amount, 0, 0, 1000000));
    item.billingIntervalMonths = Math.max(1, Math.round(numberOr(item.billingIntervalMonths, 1, 1, 120)));
    item.startDate = isContractDateKey(item.startDate) ? item.startDate : '';
    item.minimumTermMonths = Math.round(numberOr(item.minimumTermMonths, 12, 0, 600));
    item.noticePeriodValue = Math.round(numberOr(item.noticePeriodValue != null ? item.noticePeriodValue : item.noticePeriodMonths, 1, 0, 120));
    item.noticePeriodUnit = ['days', 'weeks', 'months'].includes(item.noticePeriodUnit) ? item.noticePeriodUnit : 'months';
    item.renewalMonths = Math.round(numberOr(item.renewalMonths, 12, 0, 120));
    item.lastReviewedDate = isContractDateKey(item.lastReviewedDate) ? item.lastReviewedDate : '';
    item.reviewIntervalMonths = Math.max(1, Math.round(numberOr(item.reviewIntervalMonths, 12, 1, 120)));
    item.notes = String(item.notes || '').trim();
    item.active = item.active !== false;
    item.sourceType = normalizeContractSourceType(item.sourceType);
    item.sourcePostId = item.sourceType ? String(item.sourcePostId || '').trim() : '';
    item.startDateEstimated = item.startDateEstimated === true;
    return item;
  }

  function normalizeContracts() {
    if (!Array.isArray(state.contracts)) state.contracts = [];
    normalizeContractSuggestionDismissals();
    state.contracts = state.contracts
      .filter((contract) => contract && typeof contract === 'object')
      .map((contract) => syncContractFromSource(normalizeContract(contract)));
  }

  function getContractMonthlyCost(contract) {
    const interval = Math.max(1, Number(contract && contract.billingIntervalMonths || 1));
    return roundMoney(Number(contract && contract.amount || 0) / interval);
  }

  function getContractAnnualCost(contract) {
    return roundMoney(getContractMonthlyCost(contract) * 12);
  }

  function subtractContractNoticePeriod(date, contract) {
    const result = new Date(date.getTime());
    const value = Math.max(0, Number(contract.noticePeriodValue || 0));
    if (contract.noticePeriodUnit === 'days') result.setDate(result.getDate() - value);
    else if (contract.noticePeriodUnit === 'weeks') result.setDate(result.getDate() - value * 7);
    else return addContractCalendarMonths(result, -value);
    return result;
  }

  function getContractSchedule(contract, referenceDate = new Date()) {
    normalizeContract(contract);
    const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 12, 0, 0, 0);
    const start = contractKeyToDate(contract.startDate);
    const monthlyCost = getContractMonthlyCost(contract);
    const annualCost = getContractAnnualCost(contract);
    if (!start) {
      return {
        valid: false,
        monthlyCost,
        annualCost,
        kind: contract.active ? 'warning' : '',
        status: contract.active ? 'Startdatum fehlt' : 'Inaktiv',
        reviewDue: false,
        daysUntilCancellation: null,
        cancellationDeadline: null,
        contractEnd: null,
        nextReview: null
      };
    }

    let contractEnd = addContractCalendarMonths(start, contract.minimumTermMonths);
    let cancellationDeadline = subtractContractNoticePeriod(contractEnd, contract);
    let guard = 0;
    while (contract.renewalMonths > 0 && cancellationDeadline < today && guard < 240) {
      contractEnd = addContractCalendarMonths(contractEnd, contract.renewalMonths);
      cancellationDeadline = subtractContractNoticePeriod(contractEnd, contract);
      guard += 1;
    }

    const reviewBase = contractKeyToDate(contract.lastReviewedDate) || start;
    const nextReview = addContractCalendarMonths(reviewBase, contract.reviewIntervalMonths);
    const reviewDue = contract.active && nextReview <= today;
    const daysUntilCancellation = Math.ceil((cancellationDeadline.getTime() - today.getTime()) / 86400000);
    let kind = 'success';
    let status = 'In Ordnung';
    if (!contract.active) {
      kind = '';
      status = 'Inaktiv';
    } else if (contract.renewalMonths === 0 && daysUntilCancellation < 0) {
      kind = 'danger';
      status = 'Frist abgelaufen';
    } else if (daysUntilCancellation <= 30) {
      kind = 'danger';
      status = 'Kündigung bald entscheiden';
    } else if (reviewDue || daysUntilCancellation <= 90) {
      kind = 'warning';
      status = reviewDue ? 'Prüfung fällig' : 'Frist vormerken';
    }
    return {
      valid: true,
      monthlyCost,
      annualCost,
      kind,
      status,
      reviewDue,
      daysUntilCancellation,
      cancellationDeadline,
      contractEnd,
      nextReview
    };
  }

  function getContractAttentionItems(referenceDate = new Date()) {
    normalizeContracts();
    const items = [];
    state.contracts.filter((contract) => contract.active !== false).forEach((contract) => {
      const schedule = getContractSchedule(contract, referenceDate);
      if (!schedule.valid) {
        items.push({ contract, kind: 'warning', type: 'missing-date', title: `${contract.name || 'Vertrag'}: Startdatum fehlt`, detail: 'Ohne Vertragsbeginn können Kündigung und nächste Prüfung nicht berechnet werden.' });
        return;
      }
      if (schedule.daysUntilCancellation <= 30) {
        const past = schedule.daysUntilCancellation < 0;
        items.push({
          contract,
          kind: 'danger',
          type: 'cancellation',
          title: `${contract.name || 'Vertrag'}: ${past ? 'Kündigungsfrist überschritten' : 'Kündigung bald entscheiden'}`,
          detail: `Voraussichtliche Frist ${formatContractDate(schedule.cancellationDeadline)} · Vertragsende ${formatContractDate(schedule.contractEnd)}.`
        });
      } else if (schedule.daysUntilCancellation <= 90) {
        items.push({
          contract,
          kind: 'warning',
          type: 'cancellation',
          title: `${contract.name || 'Vertrag'}: Kündigungsfrist vormerken`,
          detail: `Noch ${schedule.daysUntilCancellation} Tage bis ${formatContractDate(schedule.cancellationDeadline)}.`
        });
      }
      if (schedule.reviewDue) {
        items.push({
          contract,
          kind: 'warning',
          type: 'review',
          title: `${contract.name || 'Vertrag'}: Vertragsprüfung fällig`,
          detail: `Geplant seit ${formatContractDate(schedule.nextReview)}. Preis und Bedarf kurz prüfen.`
        });
      }
    });
    const rank = { danger: 0, warning: 1, info: 2 };
    return items.sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || String(a.title).localeCompare(String(b.title), 'de'));
  }

  function markContractReviewed(contract) {
    if (!contract) return;
    contract.lastReviewedDate = contractDateToKey(new Date());
    addChangeLog('Verträge', `${contract.name || 'Vertrag'} als geprüft markiert.`, currentMonth);
    saveState();
    render();
  }

  function showContractEditor(contract = null, preset = null) {
    const editing = !!contract;
    const source = normalizeContract(contract ? { ...contract } : (preset ? { ...preset } : {
      category: 'Sonstiges',
      amount: 0,
      billingIntervalMonths: 1,
      startDate: '',
      minimumTermMonths: 12,
      noticePeriodValue: 1,
      noticePeriodUnit: 'months',
      renewalMonths: 12,
      lastReviewedDate: contractDateToKey(new Date()),
      reviewIntervalMonths: 12,
      active: true
    }));
    const linkedSourcePost = getContractSourcePost(source);
    const content = createUiEl('div', 'modal-form contract-editor-form');
    content.appendChild(createGuidedFormIntro(
      editing ? 'Vertrag bearbeiten' : (linkedSourcePost ? 'Erkannten Vertrag prüfen' : 'Vertrag erfassen'),
      linkedSourcePost
        ? 'Name, Betrag und Zahlungsweise wurden aus deinen laufenden Kosten übernommen. Ergänze oder prüfe jetzt die Vertragsdaten.'
        : 'Trage nur die Angaben ein, die du kennst. Der Vertragsbeginn wird für die automatische Fristberechnung benötigt.'
    ));
    if (linkedSourcePost) {
      const sourceNotice = createUiEl('div', 'notice info contract-source-notice');
      sourceNotice.innerHTML = `<strong>Automatisch verknüpft:</strong> ${escapeHtml(getContractSourceLabel(source.sourceType, linkedSourcePost))}. Betrag und Zahlungsweise bleiben mit diesem Kostenposten synchron.`;
      content.appendChild(sourceNotice);
    }

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'z. B. Internet zuhause';
    nameInput.value = source.name;
    const providerInput = document.createElement('input');
    providerInput.type = 'text';
    providerInput.placeholder = 'z. B. Telekom';
    providerInput.value = source.provider;
    const identityRow = createUiEl('div', 'row');
    identityRow.appendChild(createLabelInput('Vertragsname', nameInput));
    identityRow.appendChild(createLabelInput('Anbieter', providerInput));
    content.appendChild(identityRow);

    const categorySelect = document.createElement('select');
    getContractCategories().forEach((category) => categorySelect.appendChild(new Option(category, category)));
    categorySelect.value = source.category;
    const amountInput = createMoneyField(source.amount);
    const billingSelect = createIntervalSelect(source.billingIntervalMonths);
    if (linkedSourcePost) {
      amountInput.disabled = true;
      billingSelect.disabled = true;
    }
    const costRow = createUiEl('div', 'row contract-cost-fields');
    costRow.appendChild(createLabelInput('Kategorie', categorySelect));
    costRow.appendChild(createLabelInput('Betrag in €', amountInput));
    costRow.appendChild(createLabelInput('Zahlungsweise', billingSelect));
    content.appendChild(costRow);

    const startInput = document.createElement('input');
    startInput.type = 'date';
    startInput.value = source.startDate;
    const termInput = document.createElement('input');
    termInput.type = 'number';
    termInput.min = '0';
    termInput.max = '600';
    termInput.step = '1';
    termInput.value = String(source.minimumTermMonths);
    const durationRow = createUiEl('div', 'row');
    durationRow.appendChild(createLabelInput('Vertragsbeginn', startInput));
    durationRow.appendChild(createLabelInput('Mindestlaufzeit in Monaten', termInput));
    content.appendChild(durationRow);
    if (source.startDateEstimated) {
      content.appendChild(createUiEl('p', 'small muted contract-estimated-date-note', 'Der 1. Tag des Startmonats wurde vorläufig eingesetzt. Bitte das genaue Vertragsdatum prüfen und bei Bedarf ändern.'));
    }

    const noticeValueInput = document.createElement('input');
    noticeValueInput.type = 'number';
    noticeValueInput.min = '0';
    noticeValueInput.max = '120';
    noticeValueInput.step = '1';
    noticeValueInput.value = String(source.noticePeriodValue);
    const noticeUnitSelect = document.createElement('select');
    [['months', 'Monate'], ['weeks', 'Wochen'], ['days', 'Tage']].forEach(([value, label]) => noticeUnitSelect.appendChild(new Option(label, value)));
    noticeUnitSelect.value = source.noticePeriodUnit;
    const renewalInput = document.createElement('input');
    renewalInput.type = 'number';
    renewalInput.min = '0';
    renewalInput.max = '120';
    renewalInput.step = '1';
    renewalInput.value = String(source.renewalMonths);
    const noticeRow = createUiEl('div', 'row contract-notice-fields');
    noticeRow.appendChild(createLabelInput('Kündigungsfrist', noticeValueInput));
    noticeRow.appendChild(createLabelInput('Einheit', noticeUnitSelect));
    noticeRow.appendChild(createLabelInput('Verlängerung in Monaten (0 = keine)', renewalInput));
    content.appendChild(noticeRow);

    const reviewedInput = document.createElement('input');
    reviewedInput.type = 'date';
    reviewedInput.value = source.lastReviewedDate;
    const reviewIntervalInput = document.createElement('input');
    reviewIntervalInput.type = 'number';
    reviewIntervalInput.min = '1';
    reviewIntervalInput.max = '120';
    reviewIntervalInput.step = '1';
    reviewIntervalInput.value = String(source.reviewIntervalMonths);
    const reviewRow = createUiEl('div', 'row');
    reviewRow.appendChild(createLabelInput('Zuletzt geprüft', reviewedInput));
    reviewRow.appendChild(createLabelInput('Erneut prüfen nach Monaten', reviewIntervalInput));
    content.appendChild(reviewRow);

    const notesInput = document.createElement('textarea');
    notesInput.rows = 3;
    notesInput.placeholder = 'Optional: Tarif, Kundennummer, Besonderheiten …';
    notesInput.value = source.notes;
    content.appendChild(createLabelInput('Notiz', notesInput));
    content.appendChild(createUiEl('p', 'small muted', 'Die berechneten Termine sind eine Planungshilfe. Maßgeblich bleiben die Fristen im tatsächlichen Vertrag.'));

    showModal(editing ? 'Vertrag bearbeiten' : 'Neuen Vertrag erfassen', content, [
      { label: 'Abbrechen', className: 'secondary' },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const name = String(nameInput.value || '').trim();
          const amount = parseMoneyInput(amountInput.value);
          if (!name) return alert('Bitte einen Namen für den Vertrag eingeben.');
          if (!Number.isFinite(amount) || amount < 0) return alert('Bitte einen gültigen Betrag eingeben.');
          if (startInput.value && !isContractDateKey(startInput.value)) return alert('Bitte ein gültiges Startdatum eingeben.');

          const savedContract = normalizeContract({
            ...source,
            id: editing ? contract.id : generateId(),
            name,
            provider: providerInput.value,
            category: categorySelect.value,
            amount,
            billingIntervalMonths: Number(billingSelect.value || 1),
            startDate: startInput.value,
            minimumTermMonths: Number(termInput.value || 0),
            noticePeriodValue: Number(noticeValueInput.value || 0),
            noticePeriodUnit: noticeUnitSelect.value,
            renewalMonths: Number(renewalInput.value || 0),
            lastReviewedDate: reviewedInput.value,
            reviewIntervalMonths: Number(reviewIntervalInput.value || 12),
            notes: notesInput.value,
            active: editing ? contract.active !== false : true,
            startDateEstimated: false
          });
          if (editing) Object.assign(contract, savedContract);
          else {
            state.contracts.push(savedContract);
            if (savedContract.sourcePostId) {
              const suggestionKey = `${savedContract.sourceType}:${savedContract.sourcePostId}`;
              state.contractSuggestionDismissals = (state.contractSuggestionDismissals || []).filter((key) => key !== suggestionKey);
            }
          }
          addChangeLog('Verträge', `${savedContract.name} ${editing ? 'aktualisiert' : 'angelegt'}.`, currentMonth);
          saveState();
          close();
          render();
        }
      }
    ]);
  }

  function renderContracts() {
    if (!contractsSection) return;
    normalizeContracts();
    contractsSection.innerHTML = '';
    const page = createUiEl('div', 'dashboard-page contracts-page');
    const header = createUiEl('div', 'dashboard-header contracts-header');
    const titleWrap = createUiEl('div', 'dashboard-title-wrap');
    titleWrap.appendChild(createUiEl('h2', '', 'Verträge'));
    titleWrap.appendChild(createUiEl('p', '', 'Kosten prüfen, Kündigungsfristen im Blick behalten und rechtzeitig vergleichen.'));
    header.appendChild(titleWrap);
    const addButton = document.createElement('button');
    addButton.type = 'button';
    addButton.className = 'primary';
    addButton.textContent = 'Vertrag erfassen';
    addButton.addEventListener('click', () => showContractEditor());
    header.appendChild(addButton);
    page.appendChild(header);

    const activeContracts = state.contracts.filter((contract) => contract.active !== false);
    const allSuggestions = getContractSuggestions({ includeDismissed: true });
    const suggestions = allSuggestions.filter((suggestion) => !suggestion.dismissed);
    const dismissedSuggestionCount = allSuggestions.filter((suggestion) => suggestion.dismissed).length;
    const monthlyTotal = activeContracts.reduce((sum, contract) => sum + getContractMonthlyCost(contract), 0);
    const annualTotal = activeContracts.reduce((sum, contract) => sum + getContractAnnualCost(contract), 0);
    const attention = getContractAttentionItems();
    const schedules = activeContracts
      .map((contract) => ({ contract, schedule: getContractSchedule(contract) }))
      .filter((entry) => entry.schedule.valid && entry.schedule.cancellationDeadline)
      .sort((a, b) => a.schedule.cancellationDeadline - b.schedule.cancellationDeadline);
    const nextDeadline = schedules[0];

    page.appendChild(createSummaryMetrics([
      { label: 'Aktive Verträge', value: String(activeContracts.length) },
      { label: 'Kosten pro Monat', value: euro(monthlyTotal), hint: 'Nur Vergleichswert, kein zusätzlicher Abzug.' },
      { label: 'Kosten pro Jahr', value: euro(annualTotal) },
      { label: 'Erkannte Vorschläge', value: String(suggestions.length), kind: suggestions.length ? 'info' : 'success' },
      { label: 'Jetzt prüfen', value: String(attention.length), kind: attention.some((item) => item.kind === 'danger') ? 'danger' : (attention.length ? 'warning' : 'success') },
      { label: 'Nächste Kündigungsfrist', value: nextDeadline ? formatContractDate(nextDeadline.schedule.cancellationDeadline) : '-' }
    ]));

    const budgetNotice = createUiEl('div', 'notice info contract-budget-notice');
    budgetNotice.innerHTML = '<strong>Keine Doppelzählung:</strong> Die Vertragskosten dienen hier nur zur Übersicht. Vom verfügbaren Betrag werden weiterhin ausschließlich die Posten unter „Gemeinsame Kosten“ oder „Persönliche Ausgaben“ abgezogen.';
    page.appendChild(budgetNotice);

    if (suggestions.length || dismissedSuggestionCount) {
      const suggestionCard = createUiEl('div', 'card compact-card contract-suggestions-card');
      const suggestionHead = createUiEl('div', 'compact-section-head contract-suggestion-head');
      const suggestionTitle = createUiEl('div', 'contract-suggestion-title');
      suggestionTitle.appendChild(createUiEl('h3', '', 'Aus laufenden Kosten erkannt'));
      suggestionTitle.appendChild(createUiEl('p', 'small muted', 'Regelmäßige Kosten werden vorgeschlagen. Verknüpfte Schulden, Rücklagen und typische Budgettöpfe sind bereits ausgefiltert.'));
      suggestionHead.appendChild(suggestionTitle);
      suggestionHead.appendChild(createUiEl('span', suggestions.length ? 'pill info' : 'pill success', `${suggestions.length} offen`));
      suggestionCard.appendChild(suggestionHead);

      if (suggestions.length) {
        const suggestionList = createUiEl('div', 'contract-suggestion-list');
        suggestions.forEach((suggestion) => {
          const row = createUiEl('div', 'contract-suggestion-row');
          const copy = createUiEl('div', 'contract-suggestion-copy');
          copy.appendChild(createUiEl('strong', '', suggestion.name));
          const intervalText = suggestion.billingIntervalMonths === 1
            ? 'monatlich'
            : suggestion.billingIntervalMonths === 12
              ? 'jährlich'
              : `alle ${suggestion.billingIntervalMonths} Monate`;
          copy.appendChild(createUiEl('small', 'muted', `${suggestion.sourceLabel} · ${euro(suggestion.amount)} ${intervalText} · ${suggestion.category}`));
          row.appendChild(copy);
          const actions = createUiEl('div', 'contract-suggestion-actions');
          const acceptButton = document.createElement('button');
          acceptButton.type = 'button';
          acceptButton.className = 'primary compact';
          acceptButton.textContent = 'Prüfen & übernehmen';
          acceptButton.addEventListener('click', () => showContractEditor(null, {
            name: suggestion.name,
            provider: '',
            category: suggestion.category,
            amount: suggestion.amount,
            billingIntervalMonths: suggestion.billingIntervalMonths,
            startDate: suggestion.startDate,
            startDateEstimated: !!suggestion.startDate,
            minimumTermMonths: 12,
            noticePeriodValue: 1,
            noticePeriodUnit: 'months',
            renewalMonths: 12,
            lastReviewedDate: contractDateToKey(new Date()),
            reviewIntervalMonths: 12,
            notes: '',
            active: true,
            sourceType: suggestion.sourceType,
            sourcePostId: suggestion.sourcePostId
          }));
          actions.appendChild(acceptButton);
          const dismissButton = document.createElement('button');
          dismissButton.type = 'button';
          dismissButton.className = 'secondary compact';
          dismissButton.textContent = 'Kein Vertrag';
          dismissButton.addEventListener('click', () => dismissContractSuggestion(suggestion));
          actions.appendChild(dismissButton);
          row.appendChild(actions);
          suggestionList.appendChild(row);
        });
        suggestionCard.appendChild(suggestionList);
      } else {
        suggestionCard.appendChild(createUiEl('p', 'muted contract-suggestions-empty', 'Alle erkannten Kosten wurden bereits zugeordnet oder als „Kein Vertrag“ markiert.'));
      }

      if (dismissedSuggestionCount) {
        const restoreRow = createUiEl('div', 'contract-suggestion-restore');
        restoreRow.appendChild(createUiEl('small', 'muted', `${dismissedSuggestionCount} Vorschlag/Vorschläge als „Kein Vertrag“ ausgeblendet.`));
        const restoreButton = document.createElement('button');
        restoreButton.type = 'button';
        restoreButton.className = 'secondary compact';
        restoreButton.textContent = 'Wieder anzeigen';
        restoreButton.addEventListener('click', restoreDismissedContractSuggestions);
        restoreRow.appendChild(restoreButton);
        suggestionCard.appendChild(restoreRow);
      }
      page.appendChild(suggestionCard);
    }

    if (attention.length) {
      const alertCard = createUiEl('div', 'card compact-card contract-attention-card');
      const alertHead = createUiEl('div', 'compact-section-head');
      alertHead.appendChild(createUiEl('h3', '', 'Jetzt prüfen'));
      alertHead.appendChild(createUiEl('span', attention.some((item) => item.kind === 'danger') ? 'pill danger' : 'pill warning', `${attention.length} Hinweis(e)`));
      alertCard.appendChild(alertHead);
      const alertList = createUiEl('div', 'contract-attention-list');
      attention.forEach((item) => {
        const row = createUiEl('div', `contract-attention-row ${item.kind}`);
        const copy = createUiEl('div', 'contract-attention-copy');
        copy.appendChild(createUiEl('strong', '', item.title));
        copy.appendChild(createUiEl('small', 'muted', item.detail));
        row.appendChild(copy);
        const action = document.createElement('button');
        action.type = 'button';
        action.className = item.type === 'review' ? 'success compact' : 'secondary compact';
        action.textContent = item.type === 'review' ? 'Heute geprüft' : 'Bearbeiten';
        action.addEventListener('click', () => item.type === 'review' ? markContractReviewed(item.contract) : showContractEditor(item.contract));
        row.appendChild(action);
        alertList.appendChild(row);
      });
      alertCard.appendChild(alertList);
      page.appendChild(alertCard);
    }

    const listCard = createUiEl('div', 'card contracts-list-card');
    const listHead = createUiEl('div', 'compact-section-head');
    listHead.appendChild(createUiEl('h3', '', 'Vertragsübersicht'));
    listHead.appendChild(createUiEl('span', 'pill', `${state.contracts.length} gespeichert`));
    listCard.appendChild(listHead);

    if (!state.contracts.length) {
      const empty = createUiEl('div', 'empty-state', 'Noch keine Verträge erfasst. Beginne zum Beispiel mit Strom, Internet oder Versicherungen.');
      const emptyButton = document.createElement('button');
      emptyButton.type = 'button';
      emptyButton.className = 'primary compact';
      emptyButton.textContent = 'Ersten Vertrag erfassen';
      emptyButton.addEventListener('click', () => showContractEditor());
      empty.appendChild(emptyButton);
      listCard.appendChild(empty);
    } else {
      const table = document.createElement('table');
      table.className = 'list-table contract-table';
      table.innerHTML = '<thead><tr><th>Vertrag</th><th>Kategorie</th><th>Zahlung</th><th>Monatswert</th><th>Kündigungsfrist</th><th>Vertragsende</th><th>Nächste Prüfung</th><th>Status</th><th>Aktion</th></tr></thead>';
      const body = document.createElement('tbody');
      state.contracts
        .slice()
        .sort((a, b) => Number(b.active !== false) - Number(a.active !== false) || String(a.name).localeCompare(String(b.name), 'de'))
        .forEach((contract) => {
          const schedule = getContractSchedule(contract);
          const row = document.createElement('tr');

          const nameCell = createUiEl('td', 'contract-name-cell');
          nameCell.appendChild(createUiEl('strong', '', contract.name || 'Vertrag'));
          if (contract.provider) nameCell.appendChild(createUiEl('small', 'muted', contract.provider));
          const sourcePost = getContractSourcePost(contract);
          if (sourcePost) nameCell.appendChild(createUiEl('small', 'contract-source-label', `Automatisch aus ${getContractSourceLabel(contract.sourceType, sourcePost)}`));
          else if (contract.sourcePostId) nameCell.appendChild(createUiEl('small', 'contract-source-label missing', 'Verknüpfter Kostenposten fehlt'));
          if (contract.notes) nameCell.appendChild(createUiEl('small', 'muted contract-note', contract.notes));
          row.appendChild(nameCell);
          row.appendChild(createUiEl('td', '', contract.category));
          row.appendChild(createUiEl('td', '', `${euro(contract.amount)} · ${contract.billingIntervalMonths === 1 ? 'monatlich' : contract.billingIntervalMonths === 12 ? 'jährlich' : `alle ${contract.billingIntervalMonths} Monate`}`));
          row.appendChild(createUiEl('td', '', euro(schedule.monthlyCost)));
          row.appendChild(createUiEl('td', '', schedule.valid ? formatContractDate(schedule.cancellationDeadline) : 'Startdatum fehlt'));
          row.appendChild(createUiEl('td', '', schedule.valid ? formatContractDate(schedule.contractEnd) : '-'));
          row.appendChild(createUiEl('td', '', schedule.nextReview ? formatContractDate(schedule.nextReview) : '-'));
          const statusCell = document.createElement('td');
          statusCell.appendChild(createUiEl('span', `pill ${schedule.kind || ''}`.trim(), schedule.status));
          row.appendChild(statusCell);

          const actionCell = document.createElement('td');
          actionCell.appendChild(createActionMenu([
            { label: 'Bearbeiten', className: 'primary', onClick: () => showContractEditor(contract) },
            contract.active !== false ? { label: 'Heute geprüft', className: 'success', onClick: () => markContractReviewed(contract) } : null,
            { label: contract.active === false ? 'Aktivieren' : 'Deaktivieren', className: 'secondary', onClick: () => { contract.active = contract.active === false; addChangeLog('Verträge', `${contract.name || 'Vertrag'} ${contract.active ? 'aktiviert' : 'deaktiviert'}.`, currentMonth); saveState(); render(); } },
            { label: 'Löschen', className: 'danger', onClick: () => { if (confirm(`Vertrag „${contract.name || 'Vertrag'}“ löschen?`)) { state.contracts = state.contracts.filter((item) => item.id !== contract.id); addChangeLog('Verträge', `${contract.name || 'Vertrag'} gelöscht.`, currentMonth); saveState(); render(); } } }
          ]));
          row.appendChild(actionCell);
          body.appendChild(row);
        });
      table.appendChild(body);
      listCard.appendChild(table);
    }
    page.appendChild(listCard);
    contractsSection.appendChild(page);
  }

  function renderSettings() {
    settingsSection.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'card';
    const monthRow = document.createElement('div');
    monthRow.className = 'compact-section-head';
    monthRow.appendChild(createUiEl('h2', '', 'Regeln & Personen'));
    monthRow.appendChild(createUiEl('span', 'pill', formatMonthLabel(currentMonth)));
    card.appendChild(monthRow);

    const hint = document.createElement('p');
    hint.className = 'small muted';
    hint.textContent = 'Bearbeiten öffnet jetzt eine kompakte Maske. So bleibt der Bereich schlanker, und Monatsanpassungen sind trotzdem schnell erreichbar.';
    card.appendChild(hint);

    const totalBaseIncome = state.persons.reduce((sum, p) => sum + Number(p.net || 0), 0);
    const totalActiveIncome = state.persons.reduce((sum, p) => sum + getPersonNet(p, currentMonth), 0);
    const adjustedPersons = state.persons.filter((p) => p.netOverrides && p.netOverrides[currentMonth] != null).length;
    card.appendChild(createSummaryMetrics([
      { label: 'Grundlohn gesamt', value: `${euro(totalBaseIncome)}` },
      { label: `Verwendet in ${formatMonthLabel(currentMonth)}`, value: `${euro(totalActiveIncome)}`, kind: 'success' },
      { label: 'Ist-Auszahlungen erfasst', value: String(adjustedPersons), kind: adjustedPersons > 0 ? 'success' : '' },
      { label: 'Personen gesamt', value: String(state.persons.length) }
    ]));

    state.persons.forEach((p) => {
      ensurePersonIncomeConfig(p);
      const personCard = document.createElement('div');
      personCard.className = 'card';

      const headRow = document.createElement('div');
      headRow.className = 'row';
      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = p.name;
      titleWrap.appendChild(title);

      const sourceLabel = getPersonNetSourceLabel(p, currentMonth);
      const sourceKind = p.netOverrides && p.netOverrides[currentMonth] != null ? 'success' : '';
      const activeShift = getPersonShift(p, currentMonth);
      const hasShiftOverride = p.shiftOverrides && p.shiftOverrides[currentMonth] != null;

      const shiftInfo = document.createElement('p');
      shiftInfo.className = 'small muted';
      shiftInfo.textContent = 'Wichtige Werte sind direkt als Kacheln sichtbar. Details und Änderungen öffnest du weiter über „Bearbeiten“. ';
      titleWrap.appendChild(shiftInfo);

      const btnWrap = document.createElement('div');
      const editBtn = document.createElement('button');
      editBtn.textContent = 'Bearbeiten';
      editBtn.className = 'primary';
      editBtn.addEventListener('click', () => showPersonIncomeEditor(p));
      btnWrap.appendChild(editBtn);

      headRow.appendChild(titleWrap);
      headRow.appendChild(btnWrap);
      personCard.appendChild(headRow);

      personCard.appendChild(createSummaryMetrics([
        { label: 'Grundlohn / Basis', value: `${euro(Number(p.net || 0))}` },
        { label: `Verwendet in ${formatMonthLabel(currentMonth)}`, value: `${euro(getPersonNet(p, currentMonth))}`, kind: sourceKind },
        { label: hasShiftOverride ? 'Verschiebung nur Monat' : 'Verschiebung', value: `${euro(activeShift)}`, kind: hasShiftOverride ? 'warning' : '' },
        { label: 'Quelle', value: sourceLabel, kind: sourceKind }
      ]));

      const nextTimeline = Array.isArray(p.netTimeline)
        ? p.netTimeline
            .filter((entry) => entry && monthDiff(currentMonth, entry.month) >= 0)
            .sort((a, b) => monthDiff(currentMonth, a.month) - monthDiff(currentMonth, b.month))[0]
        : null;

      const timelineHint = document.createElement('p');
      timelineHint.className = 'small muted';
      if (nextTimeline && nextTimeline.month !== currentMonth) {
        timelineHint.textContent = `Nächster bekannter Planwert: ${euro(nextTimeline.amount)} ab ${formatMonthLabel(nextTimeline.month)}.`;
      } else if (getActiveNetTimelineEntry(p, currentMonth)) {
        timelineHint.textContent = `Ein Planwert ist hinterlegt; die tatsächliche Auszahlung kannst du monatlich im Einkommen-Bereich eintragen.`;
      } else {
        timelineHint.textContent = 'Für zukünftige Monate gilt zunächst der hinterlegte Grundlohn.';
      }
      personCard.appendChild(timelineHint);

      card.appendChild(personCard);
    });
    settingsSection.appendChild(card);
  }

  function normalizeSavingsGoalsConfig() {
    if (!Array.isArray(state.savingsGoals)) state.savingsGoals = [];
    state.savingsGoals = state.savingsGoals
      .filter((goal) => goal && typeof goal === 'object')
      .map((goal) => ({
        id: typeof goal.id === 'string' && goal.id ? goal.id : generateId(),
        name: typeof goal.name === 'string' && goal.name.trim() ? goal.name.trim() : 'Rücklagen-Posten',
        targetAmount: Math.max(0, Number(goal.targetAmount || 0)),
        monthlyAmount: Math.max(0, Number(goal.monthlyAmount || 0)),
        balance: Math.max(0, Number(goal.balance || 0)),
        startMonth: isMonthKey(goal.startMonth) ? goal.startMonth : currentMonth,
        dueMonth: isMonthKey(goal.dueMonth) ? goal.dueMonth : '',
        accountId: ACCOUNTS_ENABLED ? (typeof goal.accountId === 'string' && goal.accountId ? goal.accountId : DEFAULT_SHARED_ACCOUNT_ID) : '',
        isActive: goal.isActive !== false,
        note: typeof goal.note === 'string' ? goal.note : '',
        transactions: Array.isArray(goal.transactions) ? goal.transactions.filter((tx) => tx && typeof tx === 'object').map((tx) => ({
          id: typeof tx.id === 'string' && tx.id ? tx.id : generateId(),
          month: isMonthKey(tx.month) ? tx.month : currentMonth,
          type: tx.type === 'withdraw' ? 'withdraw' : 'deposit',
          amount: Math.max(0, Number(tx.amount || 0)),
          note: typeof tx.note === 'string' ? tx.note : '',
          sourceId: typeof tx.sourceId === 'string' ? tx.sourceId : '',
          sourcePostId: typeof tx.sourcePostId === 'string' ? tx.sourcePostId : '',
          createdAt: typeof tx.createdAt === 'string' ? tx.createdAt : ''
        })) : []
      }));
  }

  function getSavingsGoalsActive(monthKey = currentMonth) {
    normalizeSavingsGoalsConfig();
    return state.savingsGoals.filter((goal) => goal.isActive && isMonthKey(monthKey) && monthDiff(goal.startMonth, monthKey) >= 0);
  }

  function getSavingsGoalsMonthlyPlan(monthKey = currentMonth) {
    return getSavingsGoalsActive(monthKey).reduce((sum, goal) => sum + Number(goal.monthlyAmount || 0), 0);
  }

  function getLinkedSavingsPlanForGoal(goalId, monthKey = currentMonth) {
    if (!goalId || !isMonthKey(monthKey)) return 0;
    return [...(state.commonCosts || []), ...(state.personalCosts || []), ...(state.bufferExpenses || [])]
      .filter((post) => post && post.linkedSavingsGoalId === goalId && isPostActiveInMonth(post, monthKey))
      .reduce((sum, post) => sum + Number(getEffectiveAmountForMonth(post, monthKey) || 0) / Number(post.interval || 1), 0);
  }

  function getLinkedSavingsPlanTotal(monthKey = currentMonth) {
    return (state.savingsGoals || []).reduce((sum, goal) => sum + getLinkedSavingsPlanForGoal(goal.id, monthKey), 0);
  }

  function getSavingsGoalBoundForAccount(accountId) {
    if (!accountId || !Array.isArray(state.savingsGoals)) return 0;
    return state.savingsGoals
      .filter((goal) => goal && goal.accountId === accountId)
      .reduce((sum, goal) => sum + Math.max(0, Number(goal.balance || 0)), 0);
  }

  function getSavingsGoalProgress(goal) {
    const target = Number(goal.targetAmount || 0);
    const balance = Number(goal.balance || 0);
    const missing = Math.max(0, target - balance);
    const pct = target > 0 ? Math.min(100, (balance / target) * 100) : 0;
    return { target, balance, missing, pct };
  }

  function applySavingsGoalTransaction(goal, amount, type = 'deposit', note = '', monthKey = currentMonth) {
    normalizeSavingsGoalsConfig();
    const g = state.savingsGoals.find((item) => item.id === goal.id);
    if (!g) return false;
    const value = Math.max(0, Number(amount || 0));
    if (!(value > 0)) return false;
    const txType = type === 'withdraw' ? 'withdraw' : 'deposit';
    if (txType === 'deposit') g.balance = Number(g.balance || 0) + value;
    else g.balance = Math.max(0, Number(g.balance || 0) - value);
    g.transactions.push({
      id: generateId(),
      month: isMonthKey(monthKey) ? monthKey : currentMonth,
      type: txType,
      amount: value,
      note: note || (txType === 'deposit' ? 'Einzahlung' : 'Entnahme'),
      sourceId: '',
      sourcePostId: '',
      createdAt: new Date().toISOString()
    });
    addChangeLog('Rücklagen', `${g.name}: ${txType === 'deposit' ? 'Einzahlung' : 'Entnahme'} ${euro(value)}.`, monthKey);
    return true;
  }

  function showSavingsGoalEditor(goal) {
    const goalId = goal && goal.id ? goal.id : '';
    normalizeSavingsGoalsConfig();
    const isNew = !goalId;
    const item = !isNew
      ? state.savingsGoals.find((entry) => entry.id === goalId)
      : { id: generateId(), name: '', targetAmount: 0, monthlyAmount: 0, balance: 0, startMonth: currentMonth, dueMonth: '', accountId: DEFAULT_SHARED_ACCOUNT_ID, isActive: true, note: '', transactions: [] };
    if (!item) return;
    const content = document.createElement('div');
    content.className = 'modal-form';
    const row1 = document.createElement('div');
    row1.className = 'row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = item.name || '';
    nameInput.placeholder = 'z. B. Auto-Reparatur, Urlaub, Laptop';
    const targetInput = document.createElement('input');
    targetInput.type = 'number';
    targetInput.step = '0.01';
    targetInput.min = '0';
    targetInput.value = item.targetAmount ? Number(item.targetAmount).toFixed(2) : '';
    row1.appendChild(createLabelInput('Posten', nameInput));
    row1.appendChild(createLabelInput('Zielbetrag optional', targetInput));
    content.appendChild(row1);

    const row2 = document.createElement('div');
    row2.className = 'row';
    const monthlyInput = document.createElement('input');
    monthlyInput.type = 'number';
    monthlyInput.step = '0.01';
    monthlyInput.min = '0';
    monthlyInput.value = item.monthlyAmount ? Number(item.monthlyAmount).toFixed(2) : '';
    const balanceInput = document.createElement('input');
    balanceInput.type = 'number';
    balanceInput.step = '0.01';
    balanceInput.min = '0';
    balanceInput.value = item.balance ? Number(item.balance).toFixed(2) : '';
    row2.appendChild(createLabelInput('Feste Monatssumme', monthlyInput));
    row2.appendChild(createLabelInput('Aktuell angespart', balanceInput));
    content.appendChild(row2);
    const monthlyHint = document.createElement('p');
    monthlyHint.className = 'small muted';
    monthlyHint.textContent = 'Kommt die monatliche Einzahlung aus einem verknüpften Kostenposten, lasse „Feste Monatssumme“ leer. So wird der Plan nicht doppelt angezeigt.';
    content.appendChild(monthlyHint);

    const row3 = document.createElement('div');
    row3.className = 'row';
    const startInput = document.createElement('input');
    startInput.type = 'month';
    startInput.value = item.startMonth || currentMonth;
    const dueInput = document.createElement('input');
    dueInput.type = 'month';
    dueInput.value = item.dueMonth || '';
    row3.appendChild(createLabelInput('Startmonat', startInput));
    row3.appendChild(createLabelInput('Zielmonat optional', dueInput));
    content.appendChild(row3);

    const row4 = document.createElement('div');
    row4.className = 'row';
    const accountSelect = ACCOUNTS_ENABLED ? createAccountSelect(item.accountId || DEFAULT_SHARED_ACCOUNT_ID, { includeNone: false }) : { value: '' };
    const activeSelect = document.createElement('select');
    activeSelect.innerHTML = '<option value="true">Aktiv</option><option value="false">Pausiert</option>';
    activeSelect.value = item.isActive === false ? 'false' : 'true';
    if (ACCOUNTS_ENABLED) row4.appendChild(createLabelInput('Konto der Rücklage', accountSelect));
    row4.appendChild(createLabelInput('Status', activeSelect));
    content.appendChild(row4);

    const noteInput = document.createElement('textarea');
    noteInput.rows = 2;
    noteInput.value = item.note || '';
    content.appendChild(createLabelInput('Notiz', noteInput));

    showModal(isNew ? 'Rücklagen-Posten hinzufügen' : 'Rücklagen-Posten bearbeiten', content, [
      { label: 'Abbrechen', className: 'secondary' },
      { label: 'Speichern', className: 'primary', onClick: (close) => {
        const name = nameInput.value.trim();
        if (!name) return alert('Bitte einen Namen eintragen.');
        item.name = name;
        item.targetAmount = Math.max(0, Number(targetInput.value || 0));
        item.monthlyAmount = Math.max(0, Number(monthlyInput.value || 0));
        item.balance = Math.max(0, Number(balanceInput.value || 0));
        item.startMonth = isMonthKey(startInput.value) ? startInput.value : currentMonth;
        item.dueMonth = isMonthKey(dueInput.value) ? dueInput.value : '';
        item.accountId = accountSelect.value || '';
        item.isActive = activeSelect.value !== 'false';
        item.note = noteInput.value || '';
        if (isNew) state.savingsGoals.push(item);
        normalizeSavingsGoalsConfig();
        saveState();
        close();
        render();
      } }
    ]);
  }

  function showSavingsGoalTransactionEditor(goal, type = 'deposit') {
    const content = document.createElement('div');
    content.className = 'modal-form';
    const amountInput = document.createElement('input');
    amountInput.type = 'number';
    amountInput.step = '0.01';
    amountInput.min = '0';
    amountInput.value = type === 'deposit' && goal.monthlyAmount ? Number(goal.monthlyAmount).toFixed(2) : '';
    const noteInput = document.createElement('input');
    noteInput.type = 'text';
    noteInput.placeholder = type === 'deposit' ? 'z. B. feste Monatssumme' : 'z. B. gekauft/bezahlt';
    content.appendChild(createLabelInput(type === 'deposit' ? 'Einzahlung' : 'Entnahme', amountInput));
    content.appendChild(createLabelInput('Notiz', noteInput));
    showModal(`${type === 'deposit' ? 'Einzahlung' : 'Entnahme'} · ${goal.name}`, content, [
      { label: 'Abbrechen', className: 'secondary' },
      { label: type === 'deposit' ? 'Einzahlen' : 'Entnehmen', className: type === 'deposit' ? 'success' : 'danger', onClick: (close) => {
        const amount = Number(amountInput.value || 0);
        if (!(amount > 0)) return alert('Bitte einen Betrag größer als 0 eintragen.');
        if (applySavingsGoalTransaction(goal, amount, type, noteInput.value || '', currentMonth)) {
          saveState();
          close();
          render();
        }
      } }
    ]);
  }

  // Rendert Rücklagenplanung und Töpfe gemeinsam in einem Bereich.
  
function renderSavings() {
    normalizeSavingsGoalsConfig();
    savingsSection.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'card';

    const header = document.createElement('div');
    header.className = 'row';
    const pageTitle = document.createElement('h2');
    pageTitle.textContent = 'Rücklagen & Töpfe';
    pageTitle.style.flex = '1 1 auto';
    const addBtn = document.createElement('button');
    addBtn.className = 'primary';
    addBtn.textContent = '+ Rücklagen-Posten';
    addBtn.addEventListener('click', () => showSavingsGoalEditor());
    header.appendChild(pageTitle);
    header.appendChild(createUiEl('span', 'pill', formatMonthLabel(currentMonth)));
    header.appendChild(addBtn);
    card.appendChild(header);

    const heading = document.createElement('h3');
    heading.textContent = 'Rücklagen planen';
    card.appendChild(heading);

    const intro = document.createElement('p');
    intro.className = 'small muted';
    intro.textContent = 'Oben planst du Rücklagen wie Auto, Urlaub oder Kleidung. Darunter verwaltest du die vorhandenen Töpfe und ihre Ein- oder Auszahlungen. Verknüpfte Kosten zahlen beim Bezahlt-Markieren genau einmal in die passende Rücklage ein.';
    card.appendChild(intro);

    const activeGoals = getSavingsGoalsActive(currentMonth);
    const totalSaved = (state.savingsGoals || []).reduce((sum, goal) => sum + Number(goal.balance || 0), 0);
    const monthlyPlan = getSavingsGoalsMonthlyPlan(currentMonth);
    const linkedMonthlyPlan = getLinkedSavingsPlanTotal(currentMonth);
    const totalTarget = (state.savingsGoals || []).reduce((sum, goal) => sum + Number(goal.targetAmount || 0), 0);
    const missingTotal = (state.savingsGoals || []).reduce((sum, goal) => sum + getSavingsGoalProgress(goal).missing, 0);
    card.appendChild(createSummaryMetrics([
      { label: 'Aktive Posten', value: String(activeGoals.length), kind: activeGoals.length ? 'success' : 'warning' },
      { label: 'Feste Monatssumme', value: euro(monthlyPlan), kind: monthlyPlan > 0 ? 'success' : '' },
      { label: 'Aus Kosten verknüpft', value: euro(linkedMonthlyPlan), kind: linkedMonthlyPlan > 0 ? 'success' : '' },
      { label: 'Angespart gesamt', value: euro(totalSaved), kind: totalSaved > 0 ? 'success' : '' },
      { label: 'Zielsumme', value: totalTarget > 0 ? euro(totalTarget) : 'ohne feste Ziele' },
      { label: 'Noch offen', value: totalTarget > 0 ? euro(missingTotal) : '—', kind: missingTotal > 0 ? 'warning' : 'success' }
    ]));

    if (!state.savingsGoals.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.innerHTML = '<strong>Noch keine Rücklagen-Posten.</strong><br>Lege z. B. „Auto“, „Urlaub“, „MacBook“ oder „Kleidung“ an und hinterlege bei Bedarf eine feste Monatssumme.';
      card.appendChild(empty);
      savingsSection.appendChild(card);
      savingsSection.appendChild(createPotsCard());
      return;
    }

    const grid = document.createElement('div');
    grid.className = 'savings-goals-grid';
    state.savingsGoals.forEach((goal) => {
      const progress = getSavingsGoalProgress(goal);
      const linkedMonthly = getLinkedSavingsPlanForGoal(goal.id, currentMonth);
      const box = document.createElement('div');
      box.className = `savings-goal-card ${goal.isActive ? '' : 'paused'}`;
      const top = document.createElement('div');
      top.className = 'savings-goal-head';
      const titleWrap = document.createElement('div');
      const title = document.createElement('h3');
      title.textContent = goal.name;
      const meta = document.createElement('div');
      meta.className = 'small muted';
      meta.textContent = `${goal.isActive ? 'Aktiv' : 'Pausiert'} · Start ${formatMonthLabel(goal.startMonth)}${goal.dueMonth ? ' · Zielmonat ' + formatMonthLabel(goal.dueMonth) : ''}`;
      titleWrap.appendChild(title);
      titleWrap.appendChild(meta);
      const chip = document.createElement('span');
      chip.className = `pill ${progress.missing > 0 ? 'warning' : 'success'}`;
      chip.textContent = progress.target > 0 ? `${progress.pct.toFixed(0)} %` : euro(progress.balance);
      top.appendChild(titleWrap);
      top.appendChild(chip);
      box.appendChild(top);

      const bar = document.createElement('div');
      bar.className = 'goal-progress-bar';
      const fill = document.createElement('span');
      fill.style.width = `${progress.target > 0 ? progress.pct : 100}%`;
      bar.appendChild(fill);
      box.appendChild(bar);

      box.appendChild(createSummaryMetrics([
        { label: 'Angespart', value: euro(progress.balance), kind: progress.balance > 0 ? 'success' : '' },
        { label: 'Ziel', value: progress.target > 0 ? euro(progress.target) : 'offen' },
        { label: 'Monatssumme', value: goal.monthlyAmount > 0 ? euro(goal.monthlyAmount) : 'keine feste Summe' },
        { label: 'Verknüpfte Kosten', value: linkedMonthly > 0 ? euro(linkedMonthly) : 'keine' },
        { label: 'Fehlt', value: progress.target > 0 ? euro(progress.missing) : '—', kind: progress.missing > 0 ? 'warning' : 'success' }
      ]));

      if (goal.note) {
        const note = document.createElement('p');
        note.className = 'small muted';
        note.textContent = goal.note;
        box.appendChild(note);
      }

      const actions = document.createElement('div');
      actions.className = 'row savings-goal-actions';
      const depositBtn = document.createElement('button');
      depositBtn.className = 'success';
      depositBtn.textContent = goal.monthlyAmount > 0 ? `Monatssumme ${euro(goal.monthlyAmount)} buchen` : 'Einzahlung buchen';
      depositBtn.addEventListener('click', () => showSavingsGoalTransactionEditor(goal, 'deposit'));
      const withdrawBtn = document.createElement('button');
      withdrawBtn.className = 'danger';
      withdrawBtn.textContent = 'Entnahme';
      withdrawBtn.addEventListener('click', () => showSavingsGoalTransactionEditor(goal, 'withdraw'));
      const editBtn = document.createElement('button');
      editBtn.className = 'secondary';
      editBtn.textContent = 'Bearbeiten';
      editBtn.addEventListener('click', () => showSavingsGoalEditor(goal));
      actions.appendChild(depositBtn);
      actions.appendChild(withdrawBtn);
      actions.appendChild(editBtn);
      box.appendChild(actions);

      if (goal.transactions && goal.transactions.length) {
        const details = document.createElement('details');
        details.className = 'compact-details';
        const summary = document.createElement('summary');
        summary.textContent = 'Buchungen anzeigen';
        details.appendChild(summary);
        const table = document.createElement('table');
        table.className = 'list-table compact-table';
        table.innerHTML = '<thead><tr><th>Monat</th><th>Art</th><th>Betrag</th><th>Notiz</th></tr></thead>';
        const tbody = document.createElement('tbody');
        goal.transactions.slice().sort((a, b) => (b.month || '').localeCompare(a.month || '')).slice(0, 8).forEach((tx) => {
          const tr = document.createElement('tr');
          tr.innerHTML = `<td>${formatMonthLabel(tx.month)}</td><td>${tx.type === 'withdraw' ? 'Entnahme' : 'Einzahlung'}</td><td>${euro(tx.amount)}</td><td>${tx.note || '-'}</td>`;
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        details.appendChild(table);
        box.appendChild(details);
      }

      grid.appendChild(box);
    });
    card.appendChild(grid);
    savingsSection.appendChild(card);
    savingsSection.appendChild(createPotsCard());
  }

  function showPotEditor() {
    const content = document.createElement('div');
    content.className = 'modal-form';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.placeholder = 'z. B. Urlaub oder Auto';
    const amountInput = createMoneyField(0);
    content.appendChild(createLabelInput('Name des Topfs', nameInput));
    content.appendChild(createLabelInput('Startbetrag in €', amountInput));
    showModal('Neuen Topf anlegen', content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: 'Anlegen',
        className: 'primary',
        onClick: (close) => {
          const name = nameInput.value.trim();
          const initial = parseMoneyInput(amountInput.value);
          if (!name) return alert('Bitte einen Namen für den Topf eingeben.');
          if (!Number.isFinite(initial)) return alert('Bitte einen gültigen Startbetrag eingeben.');
          const pot = { id: generateId(), name, balance: initial, transactions: [] };
          if (!Array.isArray(state.pots)) state.pots = [];
          state.pots.push(pot);
          selectedPotId = pot.id;
          addChangeLog('Töpfe', `${name} mit ${euro(initial)} angelegt`, currentMonth);
          saveState();
          close();
          render();
        }
      }
    ]);
  }

  function showPotTransactionEditor(pot, type) {
    if (!pot) return;
    const isWithdrawal = type === 'withdraw';
    const content = document.createElement('div');
    content.className = 'modal-form';
    const info = document.createElement('p');
    info.className = 'small muted';
    info.textContent = `${pot.name} · aktueller Saldo ${euro(pot.balance)}`;
    content.appendChild(info);
    const amountInput = createMoneyField('');
    const descriptionInput = document.createElement('input');
    descriptionInput.type = 'text';
    descriptionInput.placeholder = isWithdrawal ? 'z. B. Reparatur' : 'z. B. monatliche Rücklage';
    content.appendChild(createLabelInput(isWithdrawal ? 'Ausgabe in €' : 'Einzahlung in €', amountInput));
    content.appendChild(createLabelInput('Beschreibung (optional)', descriptionInput));

    let allowOverdraftCheck = null;
    if (isWithdrawal) {
      const allowOverdraftLabel = document.createElement('label');
      allowOverdraftLabel.className = 'checkbox-row';
      allowOverdraftCheck = document.createElement('input');
      allowOverdraftCheck.type = 'checkbox';
      allowOverdraftLabel.appendChild(allowOverdraftCheck);
      allowOverdraftLabel.appendChild(document.createTextNode(' Überziehung erlauben, falls die Ausgabe größer als der Saldo ist'));
      content.appendChild(allowOverdraftLabel);
    }

    showModal(isWithdrawal ? `Aus ${pot.name} ausgeben` : `In ${pot.name} einzahlen`, content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: isWithdrawal ? 'Ausgabe buchen' : 'Einzahlung buchen',
        className: isWithdrawal ? 'danger' : 'success',
        onClick: (close) => {
          const amount = parseMoneyInput(amountInput.value);
          if (!Number.isFinite(amount) || amount <= 0) return alert('Bitte einen positiven Betrag eingeben.');
          if (isWithdrawal && amount > Number(pot.balance || 0) && !allowOverdraftCheck.checked) {
            return alert('Der Betrag ist größer als der Saldo. Aktiviere „Überziehung erlauben“, wenn du trotzdem fortfahren möchtest.');
          }
          const signedAmount = isWithdrawal ? -amount : amount;
          pot.balance = Number(pot.balance || 0) + signedAmount;
          if (!Array.isArray(pot.transactions)) pot.transactions = [];
          pot.transactions.push({
            date: currentMonth,
            type: isWithdrawal ? 'withdraw' : 'deposit',
            amount: signedAmount,
            description: descriptionInput.value.trim()
          });
          addChangeLog('Töpfe', `${pot.name}: ${isWithdrawal ? 'Ausgabe' : 'Einzahlung'} ${euro(amount)} gebucht`, currentMonth);
          saveState();
          close();
          render();
        }
      }
    ]);
  }

  // Erstellt die Topf-Verwaltung. Sie wird im gemeinsamen Rücklagen-Bereich
  // eingebettet; die alte Einzelseite bleibt nur als sichere Rückfallroute.
  
function createPotsCard() {
    const card = document.createElement('div');
    card.className = 'card';

    const title = document.createElement('h3');
    title.textContent = 'Töpfe verwalten';
    card.appendChild(title);
    const intro = document.createElement('p');
    intro.className = 'small muted';
    intro.textContent = 'Hier siehst du die vorhandenen Guthaben und buchst Einzahlungen oder Ausgaben. Beträge können mit Komma oder Punkt eingegeben werden.';
    card.appendChild(intro);

    const header = document.createElement('div');
    header.className = 'row';

    const potSelect = document.createElement('select');
    potSelect.setAttribute('aria-label', 'Topf auswählen');
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'Alle Töpfe';
    potSelect.appendChild(allOpt);
    if (!state.pots) state.pots = [];
    state.pots.forEach((pot) => {
      const opt = document.createElement('option');
      opt.value = pot.id;
      opt.textContent = pot.name;
      if (pot.id === selectedPotId) opt.selected = true;
      potSelect.appendChild(opt);
    });
    potSelect.addEventListener('change', (e) => {
      selectedPotId = e.target.value || '';
      render();
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.textContent = '+ Neuer Topf';
    addBtn.className = 'primary';
    addBtn.addEventListener('click', showPotEditor);

    header.appendChild(potSelect);
    header.appendChild(addBtn);
    card.appendChild(header);

    let totalManual = 0;
    let totalReservePlan = 0;
    let monthDeposits = 0;
    let monthWithdrawals = 0;
    state.pots.forEach((p) => {
      totalManual += Number(p.balance || 0);
      monthList.forEach((m) => {
        totalReservePlan += p.name === 'Sparen' ? getSavingsContribution(m.key) : getReserveContributionForPot(p.name, m.key);
      });
      (p.transactions || []).forEach((t) => {
        if (t.date === currentMonth) {
          if (Number(t.amount || 0) >= 0) monthDeposits += Number(t.amount || 0);
          if (Number(t.amount || 0) < 0) monthWithdrawals += Math.abs(Number(t.amount || 0));
        }
      });
    });
    card.appendChild(createSummaryMetrics([
      { label: 'Gesamt in Töpfen', value: `${euro(totalManual)}`, kind: totalManual > 0 ? 'success' : '' },
      { label: 'Plan 12 Monate', value: `${euro(totalReservePlan)}` },
      { label: `Einzahlungen ${formatMonthLabel(currentMonth)}`, value: `${euro(monthDeposits)}`, kind: monthDeposits > 0 ? 'success' : '' },
      { label: `Ausgaben ${formatMonthLabel(currentMonth)}`, value: `${euro(monthWithdrawals)}`, kind: monthWithdrawals > 0 ? 'warning' : '' },
      { label: 'Anzahl Töpfe', value: String(state.pots.length) }
    ]));


    const table = document.createElement('table');
    table.className = 'list-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th>Name</th><th>Saldo</th><th>Plan (12 Monate)</th><th>Aktion</th></tr>';
    table.appendChild(thead);
    const tbody = document.createElement('tbody');

    state.pots.forEach((pot) => {
      if (!pot.transactions) pot.transactions = [];
      if (typeof pot.balance !== 'number') pot.balance = Number(pot.balance || 0);
      const tr = document.createElement('tr');
      let autoSum = 0;
      monthList.forEach((m) => {
        autoSum += pot.name === 'Sparen' ? getSavingsContribution(m.key) : getReserveContributionForPot(pot.name, m.key);
      });

      tr.innerHTML = `<td>${pot.name}</td><td>${euro(pot.balance)}</td><td>${euro(autoSum)}</td><td></td>`;
      const act = tr.children[3];

      act.appendChild(createActionMenu([
        { label: 'Einzahlen', className: 'success', onClick: () => showPotTransactionEditor(pot, 'deposit') },
        { label: 'Ausgeben', className: 'danger', onClick: () => showPotTransactionEditor(pot, 'withdraw') }
      ]));
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    card.appendChild(table);

    if (selectedPotId) {
      const pot = state.pots.find((p) => p.id === selectedPotId);
      if (pot) {
        const detailCard = document.createElement('div');
        detailCard.className = 'card';
        const detailTitle = document.createElement('h3');
        detailTitle.textContent = `Details für ${pot.name}`;
        detailCard.appendChild(detailTitle);

        const detTable = document.createElement('table');
        detTable.className = 'list-table';
        const dHead = document.createElement('thead');
        dHead.innerHTML = '<tr><th>Monat</th><th>Plan</th><th>Einzahlungen</th><th>Auszahlungen</th></tr>';
        detTable.appendChild(dHead);
        const dBody = document.createElement('tbody');

        monthList.forEach((m) => {
          const autoVal = pot.name === 'Sparen' ? getSavingsContribution(m.key) : getReserveContributionForPot(pot.name, m.key);
          let dep = 0;
          let wit = 0;
          (pot.transactions || []).forEach((t) => {
            if (t.date === m.key) {
              if (Number(t.amount) >= 0) dep += Number(t.amount || 0);
              if (Number(t.amount) < 0) wit += Math.abs(Number(t.amount || 0));
            }
          });
          const dRow = document.createElement('tr');
          dRow.innerHTML = `<td>${m.label}</td><td>${euro(autoVal)}</td><td>${euro(dep)}</td><td>${euro(wit)}</td>`;
          dBody.appendChild(dRow);
        });

        detTable.appendChild(dBody);
        detailCard.appendChild(detTable);

        let sumAuto = 0;
        monthList.forEach((m) => {
          sumAuto += pot.name === 'Sparen' ? getSavingsContribution(m.key) : getReserveContributionForPot(pot.name, m.key);
        });
        const summaryDetail = document.createElement('p');
        summaryDetail.innerHTML = `<strong>Plan-Gesamt für 12 Monate:</strong> ${euro(sumAuto)}`;
        detailCard.appendChild(summaryDetail);
        card.appendChild(detailCard);
      }
    }

    return card;
  }

  function renderPots() {
    potsSection.innerHTML = '';
    potsSection.appendChild(createPotsCard());
  }
  // Rendert den Sicherungsbereich

  function openAutomaticBrowserBackupDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (automaticBrowserBackupDbPromise) return automaticBrowserBackupDbPromise;
    automaticBrowserBackupDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(AUTOMATIC_BROWSER_BACKUP_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(AUTOMATIC_BROWSER_BACKUP_STORE_NAME)) {
          db.createObjectStore(AUTOMATIC_BROWSER_BACKUP_STORE_NAME, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Automatische Sicherungen konnten nicht geöffnet werden.'));
    });
    return automaticBrowserBackupDbPromise;
  }

  async function listAutomaticBrowserBackups() {
    const db = await openAutomaticBrowserBackupDb();
    if (!db) return [];
    return new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOMATIC_BROWSER_BACKUP_STORE_NAME, 'readonly');
      const request = tx.objectStore(AUTOMATIC_BROWSER_BACKUP_STORE_NAME).getAll();
      request.onsuccess = () => {
        const rows = Array.isArray(request.result) ? request.result : [];
        rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
        resolve(rows);
      };
      request.onerror = () => reject(request.error || new Error('Automatische Sicherungen konnten nicht gelesen werden.'));
    });
  }

  async function putAutomaticBrowserBackup(record) {
    const db = await openAutomaticBrowserBackupDb();
    if (!db) throw new Error('Der Browser-Speicher für automatische Sicherungen ist nicht verfügbar.');
    await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOMATIC_BROWSER_BACKUP_STORE_NAME, 'readwrite');
      tx.objectStore(AUTOMATIC_BROWSER_BACKUP_STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Automatische Sicherung konnte nicht gespeichert werden.'));
    });

    const all = await listAutomaticBrowserBackups();
    const expired = all.slice(AUTOMATIC_BROWSER_BACKUP_RETENTION);
    if (!expired.length) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(AUTOMATIC_BROWSER_BACKUP_STORE_NAME, 'readwrite');
      const store = tx.objectStore(AUTOMATIC_BROWSER_BACKUP_STORE_NAME);
      expired.forEach((entry) => store.delete(entry.id));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error || new Error('Alte automatische Sicherungen konnten nicht aufgeräumt werden.'));
    });
  }

  async function createAutomaticBrowserBackup(options = {}) {
    normalizeAppMeta();
    if (!('indexedDB' in window)) return { ok: false, status: 'unsupported' };
    const previousTimestamp = state.appMeta.lastAutomaticBrowserBackupAt || '';
    const previousDate = previousTimestamp ? new Date(previousTimestamp) : null;
    const previousAge = previousDate && !Number.isNaN(previousDate.getTime())
      ? Date.now() - previousDate.getTime()
      : Number.POSITIVE_INFINITY;
    if (!options.force && previousAge < AUTOMATIC_BROWSER_BACKUP_INTERVAL_MS) {
      return { ok: true, status: 'fresh', timestamp: previousTimestamp, skipped: true };
    }

    const timestamp = new Date().toISOString();
    state.appMeta.lastAutomaticBrowserBackupAt = timestamp;
    const payload = JSON.stringify(state);
    const record = {
      id: options.id || `daily-${timestamp.slice(0, 10)}`,
      createdAt: timestamp,
      month: currentMonth,
      label: options.label || 'Tägliche Sicherung',
      payload
    };
    try {
      await putAutomaticBrowserBackup(record);
      writeStatePayloadToStorage(payload);
      return { ok: true, status: 'saved', timestamp, record };
    } catch (err) {
      state.appMeta.lastAutomaticBrowserBackupAt = previousTimestamp;
      throw err;
    }
  }

  function queueAutomaticBrowserBackup(options = {}) {
    if (!automaticBrowserBackupInitialized || automaticBrowserBackupQueued || !('indexedDB' in window)) return;
    normalizeAppMeta();
    const last = state.appMeta.lastAutomaticBrowserBackupAt ? new Date(state.appMeta.lastAutomaticBrowserBackupAt) : null;
    if (!options.force && last && !Number.isNaN(last.getTime()) && Date.now() - last.getTime() < AUTOMATIC_BROWSER_BACKUP_INTERVAL_MS) return;
    automaticBrowserBackupQueued = true;
    setTimeout(async () => {
      try {
        await createAutomaticBrowserBackup({ force: options.force === true });
        if (currentSection === 'overview' || currentSection === 'monthstart') render();
      } catch (err) {
        console.warn('Automatische Browser-Sicherung konnte nicht aktualisiert werden', err);
      } finally {
        automaticBrowserBackupQueued = false;
      }
    }, 350);
  }

  async function reconcileAutomaticBrowserBackups() {
    if (!('indexedDB' in window)) return false;
    try {
      normalizeAppMeta();
      const backups = await listAutomaticBrowserBackups();
      if (!backups.length) {
        await createAutomaticBrowserBackup({ force: true });
        return true;
      }
      const latestTimestamp = String(backups[0].createdAt || '');
      if (latestTimestamp && state.appMeta.lastAutomaticBrowserBackupAt !== latestTimestamp) {
        state.appMeta.lastAutomaticBrowserBackupAt = latestTimestamp;
        writeStatePayloadToStorage(JSON.stringify(state));
        return true;
      }
      queueAutomaticBrowserBackup();
      return false;
    } catch (err) {
      console.warn('Status der automatischen Browser-Sicherung konnte nicht geprüft werden', err);
      return false;
    }
  }

  const EXTERNAL_BACKUP_DB_NAME = 'haushaltsplanerExternalBackup';
  const EXTERNAL_BACKUP_STORE_NAME = 'handles';
  const EXTERNAL_BACKUP_HANDLE_KEY = 'backupDirectory';
  const EXTERNAL_BACKUP_FILENAME = 'haushaltsplaner-auto-backup.json';
  const EXTERNAL_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000;
  let externalBackupDbPromise = null;
  let cachedExternalBackupDirectoryHandle = null;
  let externalBackupQueued = false;

  function openExternalBackupDb() {
    if (!('indexedDB' in window)) return Promise.resolve(null);
    if (externalBackupDbPromise) return externalBackupDbPromise;
    externalBackupDbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(EXTERNAL_BACKUP_DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(EXTERNAL_BACKUP_STORE_NAME)) {
          db.createObjectStore(EXTERNAL_BACKUP_STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Sicherungsordner konnte nicht gespeichert werden.'));
    });
    return externalBackupDbPromise;
  }

  async function getExternalBackupDirectoryHandle() {
    const db = await openExternalBackupDb();
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EXTERNAL_BACKUP_STORE_NAME, 'readonly');
      const request = tx.objectStore(EXTERNAL_BACKUP_STORE_NAME).get(EXTERNAL_BACKUP_HANDLE_KEY);
      request.onsuccess = () => {
        cachedExternalBackupDirectoryHandle = request.result || null;
        resolve(cachedExternalBackupDirectoryHandle);
      };
      request.onerror = () => reject(request.error || new Error('Sicherungsordner konnte nicht gelesen werden.'));
    });
  }

  async function storeExternalBackupDirectoryHandle(handle) {
    const db = await openExternalBackupDb();
    if (!db) throw new Error('Dieser Browser kann den ausgewählten Ordner nicht dauerhaft merken.');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EXTERNAL_BACKUP_STORE_NAME, 'readwrite');
      tx.objectStore(EXTERNAL_BACKUP_STORE_NAME).put(handle, EXTERNAL_BACKUP_HANDLE_KEY);
      tx.oncomplete = () => {
        cachedExternalBackupDirectoryHandle = handle;
        resolve(true);
      };
      tx.onerror = () => reject(tx.error || new Error('Sicherungsordner konnte nicht gespeichert werden.'));
    });
  }

  async function removeExternalBackupDirectoryHandle() {
    const db = await openExternalBackupDb();
    if (!db) return false;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(EXTERNAL_BACKUP_STORE_NAME, 'readwrite');
      tx.objectStore(EXTERNAL_BACKUP_STORE_NAME).delete(EXTERNAL_BACKUP_HANDLE_KEY);
      tx.oncomplete = () => {
        cachedExternalBackupDirectoryHandle = null;
        resolve(true);
      };
      tx.onerror = () => reject(tx.error || new Error('Sicherungsordner konnte nicht getrennt werden.'));
    });
  }

  async function getExternalBackupPermission(handle, requestPermission = false) {
    if (!handle) return 'missing';
    const options = { mode: 'readwrite' };
    if (typeof handle.queryPermission === 'function') {
      const current = await handle.queryPermission(options);
      if (current === 'granted' || !requestPermission) return current;
    }
    if (requestPermission && typeof handle.requestPermission === 'function') {
      return handle.requestPermission(options);
    }
    return 'prompt';
  }

  async function writeExternalBackup(options = {}) {
    normalizeAppMeta();
    const handle = options.handle || cachedExternalBackupDirectoryHandle || await getExternalBackupDirectoryHandle();
    if (!handle) return { ok: false, status: 'missing' };
    const permission = await getExternalBackupPermission(handle, options.requestPermission === true);
    if (permission !== 'granted') return { ok: false, status: permission || 'prompt' };

    const timestamp = new Date().toISOString();
    const { blob } = createBackupFile({ filename: EXTERNAL_BACKUP_FILENAME, externalTimestamp: timestamp });
    const fileHandle = await handle.getFileHandle(EXTERNAL_BACKUP_FILENAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();

    state.appMeta.externalBackupFolderName = String(handle.name || state.appMeta.externalBackupFolderName || 'Sicherungsordner');
    state.appMeta.lastExternalBackupAt = timestamp;
    writeStatePayloadToStorage(JSON.stringify(state));
    return { ok: true, status: 'granted', timestamp, folderName: state.appMeta.externalBackupFolderName };
  }

  function queueAutomaticExternalBackup() {
    if (externalBackupQueued || !state.appMeta || !state.appMeta.externalBackupFolderName) return;
    const last = state.appMeta.lastExternalBackupAt ? new Date(state.appMeta.lastExternalBackupAt) : null;
    if (last && !Number.isNaN(last.getTime()) && Date.now() - last.getTime() < EXTERNAL_BACKUP_INTERVAL_MS) return;
    externalBackupQueued = true;
    setTimeout(async () => {
      try {
        await writeExternalBackup({ requestPermission: false });
      } catch (err) {
        console.warn('Automatische externe Sicherung konnte nicht aktualisiert werden', err);
      } finally {
        externalBackupQueued = false;
      }
    }, 500);
  }

  async function reconcileExternalBackupConnection() {
    try {
      normalizeAppMeta();
      const handle = await getExternalBackupDirectoryHandle();
      let changed = false;
      if (!handle && (state.appMeta.externalBackupFolderName || state.appMeta.lastExternalBackupAt)) {
        state.appMeta.externalBackupFolderName = '';
        state.appMeta.lastExternalBackupAt = '';
        changed = true;
      } else if (handle && state.appMeta.externalBackupFolderName !== String(handle.name || 'Sicherungsordner')) {
        state.appMeta.externalBackupFolderName = String(handle.name || 'Sicherungsordner');
        changed = true;
      }
      if (changed) writeStatePayloadToStorage(JSON.stringify(state));
      if (handle) queueAutomaticExternalBackup();
      return changed;
    } catch (err) {
      console.warn('Status der externen Sicherung konnte nicht geprüft werden', err);
      return false;
    }
  }

  function createBackupFilename() {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const hh = String(now.getHours()).padStart(2, '0');
    const mi = String(now.getMinutes()).padStart(2, '0');
    return `haushaltsplaner-backup-${yyyy}-${mm}-${dd}-${hh}${mi}.json`;
  }

  function createBackupFile(options = {}) {
    normalizeAppMeta();
    normalizeSelfEmployment();
    syncAllLinkedDebtRatesFromPosts(currentMonth, 36, { silent: true });
    normalizeAllPersonConfigs();
    normalizeAllPostConfigs();
    normalizeAllDebtConfigs();
    const backupState = JSON.parse(JSON.stringify(state));
    if (!backupState.appMeta || typeof backupState.appMeta !== 'object') backupState.appMeta = {};
    backupState.appMeta.includeApiKeyInBackup = true;
    if (options.externalTimestamp) backupState.appMeta.lastExternalBackupAt = options.externalTimestamp;
    // Der API-Key wird bewusst NICHT entfernt: Benny möchte nur ein Backup, immer mit API-Key.
    const dataStr = JSON.stringify(backupState, null, 2);
    const filename = options.filename || createBackupFilename();
    const blob = new Blob([dataStr], { type: 'application/json' });
    const file = new File([blob], filename, { type: 'application/json' });
    return { blob, file, filename };
  }

  async function saveBackupViaShareSheet() {
    const { blob, file, filename } = createBackupFile();
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: 'Haushaltsplaner Backup',
          text: 'Backup für iCloud Drive oder Dateien sichern'
        });
        return true;
      } catch (err) {
        if (String(err && err.name) === 'AbortError') return false;
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    return true;
  }





  function normalizeTaxRefund(refund) {
    if (!refund || typeof refund !== 'object') return null;
    if (!refund.id) refund.id = generateId();
    const currentYear = new Date().getFullYear();
    const year = Number(refund.year || currentYear);
    refund.year = Number.isFinite(year) ? String(Math.max(2000, Math.min(2100, Math.trunc(year)))) : String(currentYear);
    const amount = parseMoneyInput(refund.amount || 0);
    refund.amount = Number.isFinite(amount) && amount >= 0 ? amount : 0;
    if (typeof refund.receivedDate !== 'string') refund.receivedDate = '';
    if (typeof refund.note !== 'string') refund.note = '';
    if (typeof refund.accountId !== 'string') refund.accountId = '';
    if (typeof refund.transactionId !== 'string') refund.transactionId = '';
    if (!Array.isArray(refund.purchases)) refund.purchases = [];
    refund.purchases = refund.purchases
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        if (!item.id) item.id = generateId();
        if (typeof item.name !== 'string') item.name = '';
        const itemAmount = parseMoneyInput(item.amount || 0);
        item.amount = Number.isFinite(itemAmount) && itemAmount >= 0 ? itemAmount : 0;
        if (typeof item.date !== 'string') item.date = '';
        if (typeof item.note !== 'string') item.note = '';
        item.paymentMethod = normalizeHouseholdPaymentMethod(item.paymentMethod);
        if (typeof item.accountId !== 'string') item.accountId = '';
        if (typeof item.transactionId !== 'string') item.transactionId = '';
        return item;
      })
      .sort((a, b) => {
        const aDate = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || '')) ? a.date : '';
        const bDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : '';
        if (aDate && bDate && aDate !== bDate) return bDate.localeCompare(aDate);
        if (aDate !== bDate) return aDate ? -1 : 1;
        return 0;
      });
    return refund;
  }

  function getTaxRefundAccountSourceId(refund) {
    return refund && refund.id ? `taxrefund:${refund.id}` : '';
  }

  function syncTaxRefundAccountBooking(refund) {
    if (!refund || typeof refund !== 'object') return null;
    const sourceId = getTaxRefundAccountSourceId(refund);
    if (!sourceId) return null;
    const amount = Number(refund.amount || 0);
    if (!(amount > 0)) {
      removeAccountTransactionBySource(sourceId);
      refund.transactionId = '';
      return null;
    }
    const shared = getSharedAccount();
    if (!shared) return null;
    refund.accountId = shared.id;
    const txId = upsertAccountTransaction(shared.id, {
      month: getMonthFromDateString(refund.receivedDate),
      date: refund.receivedDate || '',
      type: 'tax_refund',
      sourceId,
      label: `Steuererstattung ${refund.year || ''}`.trim(),
      amount,
      note: 'Nachweis: Die Erstattung liegt auf dem Gemeinschaftskonto; der eingegebene Bankstand bleibt unverändert.'
    });
    refund.transactionId = txId || '';
    return txId;
  }

  function removeTaxRefundAccountBooking(refund) {
    if (!refund || typeof refund !== 'object') return false;
    const sourceId = getTaxRefundAccountSourceId(refund);
    let removed = false;
    if (sourceId) removed = removeAccountTransactionBySource(sourceId) || removed;
    if (refund.transactionId && refund.accountId) removed = removeAccountLedgerTransaction(refund.accountId, refund.transactionId) || removeAccountTransaction(refund.accountId, refund.transactionId) || removed;
    (refund.purchases || []).forEach((purchase) => { removed = removeTaxRefundPurchaseBooking(refund, purchase) || removed; });
    refund.transactionId = '';
    return removed;
  }

  function getTaxRefundPurchaseSourceId(refund, purchase) {
    return refund && refund.id && purchase && purchase.id ? `taxrefund-purchase:${refund.id}:${purchase.id}` : '';
  }

  function getMonthFromDateString(dateValue) {
    const value = String(dateValue || '');
    const match = value.match(/^(\d{4}-\d{2})-\d{2}$/);
    return match && isMonthKey(match[1]) ? match[1] : DEFAULT_TRANSACTION_MONTH;
  }

  function syncTaxRefundPurchaseBooking(refund, purchase) {
    if (!refund || !purchase) return null;
    const sourceId = getTaxRefundPurchaseSourceId(refund, purchase);
    if (!sourceId) return null;
    const amount = Number(purchase.amount || 0);
    if (!(amount > 0)) {
      removeAccountTransactionBySource(sourceId);
      purchase.transactionId = '';
      return null;
    }
    const shared = getSharedAccount();
    if (!shared) return null;
    refund.accountId = shared.id;
    purchase.accountId = shared.id;
    const txId = upsertAccountTransaction(shared.id, {
      month: getMonthFromDateString(purchase.date),
      date: purchase.date || '',
      type: 'tax_refund_purchase',
      sourceId,
      label: `Steuererstattung: ${purchase.name || 'Kauf'}`,
      amount: -amount,
      note: 'Nachweis: Kauf aus gebundener Steuererstattung; der eingegebene Bankstand bleibt unverändert.'
    });
    purchase.transactionId = txId || '';
    return txId;
  }

  function removeTaxRefundPurchaseBooking(refund, purchase) {
    if (!refund || !purchase) return false;
    const sourceId = getTaxRefundPurchaseSourceId(refund, purchase);
    let removed = false;
    if (sourceId) removed = removeAccountTransactionBySource(sourceId) || removed;
    if (purchase.transactionId && purchase.accountId) removed = removeAccountLedgerTransaction(purchase.accountId, purchase.transactionId) || removeAccountTransaction(purchase.accountId, purchase.transactionId) || removed;
    purchase.transactionId = '';
    return removed;
  }

  function syncTaxRefundPurchaseBookings(refund) {
    if (!refund || typeof refund !== 'object') return;
    const currentSources = new Set();
    (refund.purchases || []).forEach((purchase) => {
      const sourceId = getTaxRefundPurchaseSourceId(refund, purchase);
      if (sourceId) currentSources.add(sourceId);
      syncTaxRefundPurchaseBooking(refund, purchase);
    });
    const prefix = refund && refund.id ? `taxrefund-purchase:${refund.id}:` : '';
    if (!prefix) return;
    (state.accounts || []).forEach((account) => {
      (account.transactions || []).slice().forEach((tx) => {
        if (tx && typeof tx.sourceId === 'string' && tx.sourceId.startsWith(prefix) && !currentSources.has(tx.sourceId)) {
          removeAccountLedgerTransaction(account.id, tx.id) || removeAccountTransaction(account.id, tx.id);
        }
      });
    });
  }

  function normalizeAllTaxRefunds() {
    if (!Array.isArray(state.taxRefunds)) state.taxRefunds = [];
    state.taxRefunds = state.taxRefunds.map(normalizeTaxRefund).filter(Boolean);
    state.taxRefunds.sort((a, b) => {
      const yearOrder = String(b.year).localeCompare(String(a.year));
      if (yearOrder) return yearOrder;
      const aDate = /^\d{4}-\d{2}-\d{2}$/.test(String(a.receivedDate || '')) ? a.receivedDate : '';
      const bDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.receivedDate || '')) ? b.receivedDate : '';
      if (aDate && bDate && aDate !== bDate) return bDate.localeCompare(aDate);
      if (aDate !== bDate) return aDate ? -1 : 1;
      return 0;
    });
    state.taxRefunds.forEach((refund) => {
      (refund.purchases || []).forEach((purchase) => {
        if (purchase.transferMeta && purchase.transferMeta.from === 'bufferExpense' && purchase.transferMeta.postId
            && !(state.bufferExpenses || []).some((post) => post && post.id === purchase.transferMeta.postId)) {
          removeAllPostAccountBookings(purchase.transferMeta.postId);
        }
      });
      syncTaxRefundAccountBooking(refund);
      syncTaxRefundPurchaseBookings(refund);
    });
  }

  function getTaxRefundSummary(year) {
    normalizeAllTaxRefunds();
    const refunds = (state.taxRefunds || []).filter((item) => String(item.year) === String(year));
    const received = refunds.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const spent = refunds.reduce((sum, item) => sum + (item.purchases || []).reduce((s, p) => s + Number(p.amount || 0), 0), 0);
    const remaining = received - spent;
    const boundRemaining = refunds.reduce((sum, item) => {
      const used = (item.purchases || []).reduce((s, p) => s + Number(p.amount || 0), 0);
      return sum + Math.max(Number(item.amount || 0) - used, 0);
    }, 0);
    const purchases = refunds.reduce((sum, item) => sum + (item.purchases || []).length, 0);
    return { refunds, received, spent, remaining, boundRemaining, purchases };
  }

  function renderTaxRefundControlCard(summary, year) {
    const card = createUiEl('div', 'card tax-refund-control-card');
    card.appendChild(createUiEl('h3', '', 'Kontrollrechnung Steuererstattung'));
    card.appendChild(createUiEl('p', 'small muted', 'Käufe aus der Steuererstattung mindern nur den gebundenen Rest. Sie werden als Haushaltsnachweis geführt und nicht als Kontobuchung.'));
    const table = document.createElement('table');
    table.className = 'list-table compact-table';
    table.innerHTML = '<thead><tr><th>Erstattung</th><th>Eingang</th><th>Käufe</th><th>Rest</th><th>Gebundener Rest</th><th>Hinweis</th></tr></thead>';
    const tbody = document.createElement('tbody');
    const suspiciousIds = new Set(getTaxRefundSuspiciousEntries(year).map((entry) => entry.refund && entry.refund.id).filter(Boolean));
    if (!summary.refunds.length) {
      const tr = document.createElement('tr');
      tr.innerHTML = '<td colspan="6" class="muted">Keine Erstattung für dieses Steuerjahr eingetragen.</td>';
      tbody.appendChild(tr);
    } else {
      summary.refunds.forEach((refund) => {
        const spent = (refund.purchases || []).reduce((sum, purchase) => sum + Number(purchase.amount || 0), 0);
        const remaining = Number(refund.amount || 0) - spent;
        const bound = Math.max(remaining, 0);
        const hint = suspiciousIds.has(refund.id)
          ? 'kleiner Einzelbetrag wirkt doppelt'
          : (remaining < -0.005 ? 'mehr ausgegeben als Eingang' : 'Haushaltsnachweis');
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${refund.receivedDate || 'ohne Datum'}<div class="small muted">${refund.note || `Steuerjahr ${refund.year}`}</div></td><td>${euro(Number(refund.amount || 0))}</td><td>${euro(spent)}</td><td class="${remaining < -0.005 ? 'danger-text' : 'success-text'}">${euro(remaining)}</td><td>${euro(bound)}</td><td>${hint}</td>`;
        tbody.appendChild(tr);
      });
      const total = document.createElement('tr');
      total.innerHTML = `<td><strong>Summe ${year}</strong></td><td><strong>${euro(summary.received)}</strong></td><td><strong>${euro(summary.spent)}</strong></td><td><strong>${euro(summary.remaining)}</strong></td><td><strong>${euro(summary.boundRemaining)}</strong></td><td>${summary.boundRemaining > 0.005 ? 'Rest bleibt gebunden' : 'kein gebundener Rest'}</td>`;
      tbody.appendChild(total);
    }
    table.appendChild(tbody);
    card.appendChild(table);
    return card;
  }

  function showTaxRefundEditor(refund) {
    normalizeAllTaxRefunds();
    const isNew = !refund;
    const item = refund || { id: generateId(), year: String(new Date().getFullYear()), amount: 0, receivedDate: '', note: '', purchases: [] };
    const content = document.createElement('div');
    content.className = 'modal-form';

    const row = document.createElement('div');
    row.className = 'row';
    const yearInput = document.createElement('input');
    yearInput.type = 'number';
    yearInput.step = '1';
    yearInput.value = item.year || String(new Date().getFullYear());
    const amountInput = document.createElement('input');
    amountInput.type = 'text';
    amountInput.inputMode = 'decimal';
    amountInput.value = formatNumberInput(item.amount);
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.value = item.receivedDate || '';
    row.appendChild(createLabelInput('Jahr', yearInput));
    row.appendChild(createLabelInput('Erhaltene Erstattung', amountInput));
    row.appendChild(createLabelInput('Eingang am', dateInput));
    content.appendChild(row);

    const noteInput = document.createElement('textarea');
    noteInput.rows = 3;
    noteInput.value = item.note || '';
    noteInput.placeholder = 'z. B. Steuer 2025, Rest bleibt gebunden ...';
    content.appendChild(createLabelInput('Notiz', noteInput));

    showModal(isNew ? 'Steuererstattung eintragen' : 'Steuererstattung bearbeiten', content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const year = Number(yearInput.value || 0);
          const amount = parseMoneyInput(amountInput.value);
          if (!Number.isFinite(year) || year < 2000 || year > 2100) return alert('Bitte ein gültiges Jahr eingeben.');
          if (!Number.isFinite(amount) || amount < 0) return alert('Bitte einen gültigen Betrag eingeben.');
          item.year = String(Math.trunc(year));
          item.amount = amount;
          item.receivedDate = dateInput.value || '';
          item.note = noteInput.value || '';
          if (isNew) state.taxRefunds.push(item);
          selectedTaxRefundYear = item.year;
          normalizeAllTaxRefunds();
          addChangeLog('Steuererstattung', `${isNew ? 'Erstattung eingetragen' : 'Erstattung geändert'}: ${item.year} / ${euro(amount)}`, currentMonth);
          saveState();
          render();
          close();
        }
      }
    ]);
  }

  function showTaxPurchaseEditor(refund, purchase) {
    normalizeTaxRefund(refund);
    const isNew = !purchase;
    const item = purchase || { id: generateId(), name: '', amount: 0, date: '', note: '' };
    const content = document.createElement('div');
    content.className = 'modal-form';

    const row = document.createElement('div');
    row.className = 'row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.value = item.name || '';
    nameInput.placeholder = 'z. B. neue Reifen, Waschmaschine, Schuldenzahlung ...';
    const amountInput = document.createElement('input');
    amountInput.type = 'text';
    amountInput.inputMode = 'decimal';
    amountInput.value = formatNumberInput(item.amount);
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.value = item.date || '';
    row.appendChild(createLabelInput('Gekauft / bezahlt', nameInput));
    row.appendChild(createLabelInput('Betrag', amountInput));
    row.appendChild(createLabelInput('Datum', dateInput));
    const paymentMethodSelect = createHouseholdPaymentMethodSelect(isNew ? 'transfer' : (item.paymentMethod || ''));
    row.appendChild(createLabelInput('Zahlungsweg', paymentMethodSelect));
    content.appendChild(row);

    const noteInput = document.createElement('textarea');
    noteInput.rows = 3;
    noteInput.value = item.note || '';
    noteInput.placeholder = 'optional: warum gekauft, Rechnung, Hinweis ...';
    content.appendChild(createLabelInput('Notiz', noteInput));

    showModal(isNew ? 'Kauf aus Steuererstattung eintragen' : 'Kauf bearbeiten', content, [
      { label: 'Abbrechen', className: 'secondary', onClick: (close) => close() },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const name = nameInput.value.trim();
          const amount = parseMoneyInput(amountInput.value);
          if (!name) return alert('Bitte eine Bezeichnung eingeben.');
          if (!Number.isFinite(amount) || amount < 0) return alert('Bitte einen gültigen Betrag eingeben.');
          item.name = name;
          item.amount = amount;
          item.date = dateInput.value || '';
          item.note = noteInput.value || '';
          item.paymentMethod = normalizeHouseholdPaymentMethod(paymentMethodSelect.value);
          if (isNew) refund.purchases.push(item);
          normalizeAllTaxRefunds();
          addChangeLog('Steuererstattung', `${isNew ? 'Kauf eingetragen' : 'Kauf geändert'}: ${name} / ${euro(amount)} – als Verwendung dokumentiert`, currentMonth);
          saveState();
          render();
          close();
        }
      }
    ]);
  }

  function renderTaxRefund() {
    normalizeAllTaxRefunds();
    taxRefundSection.innerHTML = '';
    const header = document.createElement('div');
    header.className = 'section-heading';
    const title = document.createElement('h2');
    title.textContent = 'Steuererstattung';
    const sub = document.createElement('p');
    sub.textContent = 'Hier trägst du ein, was ihr pro Jahr vom Finanzamt erhalten habt und wofür ihr das Geld verwendet habt.';
    header.appendChild(title);
    header.appendChild(sub);
    taxRefundSection.appendChild(header);

    const years = Array.from(new Set((state.taxRefunds || []).map((r) => String(r.year))));
    if (!years.length) years.push(String(new Date().getFullYear()));
    years.sort((a, b) => b.localeCompare(a));
    if (!years.includes(selectedTaxRefundYear)) selectedTaxRefundYear = years[0];

    const summaryFilter = document.createElement('div');
    summaryFilter.className = 'filter-bar tax-refund-year-filter';
    const yearSelect = document.createElement('select');
    yearSelect.setAttribute('aria-label', 'Steuerjahr für Summen auswählen');
    years.forEach((year) => {
      const option = document.createElement('option');
      option.value = year;
      option.textContent = `Steuerjahr ${year}`;
      if (year === selectedTaxRefundYear) option.selected = true;
      yearSelect.appendChild(option);
    });
    yearSelect.addEventListener('change', () => {
      selectedTaxRefundYear = yearSelect.value;
      render();
    });
    const filterHint = document.createElement('span');
    filterHint.className = 'small muted';
    filterHint.textContent = 'Summen für dieses Steuerjahr anzeigen';
    summaryFilter.appendChild(yearSelect);
    summaryFilter.appendChild(filterHint);
    taxRefundSection.appendChild(summaryFilter);

    const summary = getTaxRefundSummary(selectedTaxRefundYear);
    taxRefundSection.appendChild(createSummaryMetrics([
      { label: `Erhalten ${selectedTaxRefundYear}`, value: euro(summary.received), hint: 'Summe aller eingetragenen Erstattungen' },
      { label: 'Davon gekauft / bezahlt', value: euro(summary.spent), hint: 'Alle eingetragenen Käufe' },
      { label: 'Rest gebunden', value: euro(summary.remaining), kind: summary.remaining < -0.005 ? 'danger' : 'success', hint: 'Erstattung minus Käufe' },
      { label: 'Gebundener Rest', value: euro(summary.boundRemaining), kind: summary.boundRemaining > 0.005 ? 'warning' : 'success', hint: 'Negative Einzelreste werden nicht gegengerechnet' },
      { label: 'Käufe', value: `${summary.purchases}`, hint: `aus ${summary.refunds.length} Erstattung(en)` }
    ]));
    const suspiciousRefunds = getTaxRefundSuspiciousEntries(selectedTaxRefundYear);
    if (suspiciousRefunds.length) {
      const warn = createUiEl('div', 'notice warning tax-refund-warning');
      warn.appendChild(createUiEl('strong', '', 'Steuererstattung prüfen'));
      const list = createUiEl('ul');
      suspiciousRefunds.forEach((entry) => {
        const li = createUiEl('li', '', `${euro(entry.amount)} steht als eigene Erstattung ohne Käufe drin und derselbe Betrag kommt als Kauf „${entry.matchingPurchase.name || 'ohne Namen'}“ vor. Wenn das kein echter zweiter Eingang war, lösche oder bearbeite die kleine Erstattung.`);
        list.appendChild(li);
      });
      warn.appendChild(list);
      taxRefundSection.appendChild(warn);
    }
    taxRefundSection.appendChild(renderTaxRefundControlCard(summary, selectedTaxRefundYear));
    taxRefundSection.appendChild(renderTaxRefundPotCard());

    const actions = document.createElement('div');
    actions.className = 'action-bar';
    const addBtn = document.createElement('button');
    addBtn.className = 'primary';
    addBtn.textContent = '+ Steuererstattung eintragen';
    addBtn.addEventListener('click', () => showTaxRefundEditor(null));
    actions.appendChild(addBtn);
    taxRefundSection.appendChild(actions);

    if (!state.taxRefunds.length) {
      const empty = document.createElement('div');
      empty.className = 'card';
      empty.innerHTML = '<h3>Noch keine Steuererstattung eingetragen</h3><p class="small muted">Sobald ihr eine Erstattung bekommt, kannst du sie hier erfassen und danach die Käufe daraus dokumentieren.</p>';
      taxRefundSection.appendChild(empty);
      return;
    }

    state.taxRefunds.forEach((refund) => {
      normalizeTaxRefund(refund);
      const spent = refund.purchases.reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const remaining = Number(refund.amount || 0) - spent;
      const card = document.createElement('div');
      card.className = 'card tax-refund-card';
      const top = document.createElement('div');
      top.className = 'card-header-row';
      const h = document.createElement('h3');
      h.textContent = `Steuererstattung ${refund.year}`;
      const btns = document.createElement('div');
      btns.className = 'button-row';
      const buyBtn = document.createElement('button');
      buyBtn.textContent = '+ Kauf';
      buyBtn.className = 'secondary';
      buyBtn.addEventListener('click', () => showTaxPurchaseEditor(refund, null));
      const editBtn = document.createElement('button');
      editBtn.textContent = 'Bearbeiten';
      editBtn.className = 'secondary';
      editBtn.addEventListener('click', () => showTaxRefundEditor(refund));
      const delBtn = document.createElement('button');
      delBtn.textContent = 'Löschen';
      delBtn.className = 'danger';
      delBtn.addEventListener('click', () => {
        if (confirm('Steuererstattung mit allen Käufen löschen?')) {
          removeTaxRefundAccountBooking(refund);
          state.taxRefunds = state.taxRefunds.filter((x) => x.id !== refund.id);
          addChangeLog('Steuererstattung', `Erstattung ${refund.year} gelöscht`, currentMonth);
          saveState();
          render();
        }
      });
      btns.appendChild(createActionMenu([
        { label: '+ Kauf', className: 'secondary', onClick: () => showTaxPurchaseEditor(refund, null) },
        { label: 'Bearbeiten', className: 'secondary', onClick: () => showTaxRefundEditor(refund) },
        { label: 'Löschen', className: 'danger', onClick: () => { if (confirm('Steuererstattung mit allen Käufen löschen?')) { removeTaxRefundAccountBooking(refund); state.taxRefunds = state.taxRefunds.filter((x) => x.id !== refund.id); addChangeLog('Steuererstattung', `Erstattung ${refund.year} gelöscht`, currentMonth); saveState(); render(); } } }
      ]));
      top.appendChild(h); top.appendChild(btns); card.appendChild(top);
      card.appendChild(createSummaryMetrics([
        { label: 'Erhalten', value: euro(Number(refund.amount || 0)), hint: refund.receivedDate ? `Eingang: ${refund.receivedDate}` : 'Eingang nicht gesetzt' },
        { label: 'Ausgegeben', value: euro(spent), hint: `${refund.purchases.length} Kauf/Käufe · reduzieren nur den gebundenen Rest` },
        { label: 'Rest gebunden', value: euro(remaining), kind: remaining < -0.005 ? 'danger' : 'success' }
      ]));
      if (refund.note) {
        const note = document.createElement('p'); note.className = 'small muted'; note.textContent = refund.note; card.appendChild(note);
      }
      const table = document.createElement('table');
      table.className = 'list-table';
      table.innerHTML = '<thead><tr><th>Datum · neueste zuerst</th><th>Gekauft / bezahlt</th><th>Betrag</th><th>Zahlungsweg</th><th>Notiz</th><th>Aktion</th></tr></thead>';
      const tbody = document.createElement('tbody');
      if (!refund.purchases.length) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="6" class="muted">Noch keine Käufe eingetragen.</td>';
        tbody.appendChild(tr);
      } else {
        refund.purchases.forEach((purchase) => {
          const tr = document.createElement('tr');
          const dateTd = document.createElement('td'); dateTd.textContent = purchase.date || '—';
          const nameTd = document.createElement('td'); nameTd.textContent = purchase.name || '—';
          const amountTd = document.createElement('td'); amountTd.textContent = euro(Number(purchase.amount || 0));
          const paymentTd = document.createElement('td'); paymentTd.textContent = getHouseholdPaymentMethodLabel(purchase.paymentMethod);
          const noteTd = document.createElement('td'); noteTd.textContent = `${purchase.note || ''}${purchase.transactionId ? (purchase.note ? ' · ' : '') + 'Historiennachweis vorhanden' : ''}`;
          const actionTd = document.createElement('td');
          const editPurchase = document.createElement('button'); editPurchase.className = 'secondary'; editPurchase.textContent = 'Bearbeiten'; editPurchase.addEventListener('click', () => showTaxPurchaseEditor(refund, purchase));
          const deletePurchase = document.createElement('button'); deletePurchase.className = 'danger'; deletePurchase.textContent = 'Löschen'; deletePurchase.addEventListener('click', () => {
            if (confirm('Kauf löschen?')) {
              removeTaxRefundPurchaseBooking(refund, purchase);
              refund.purchases = refund.purchases.filter((x) => x.id !== purchase.id);
              normalizeAllTaxRefunds();
              addChangeLog('Steuererstattung', `Kauf gelöscht: ${purchase.name}`, currentMonth);
              saveState(); render();
            }
          });
          actionTd.appendChild(createActionMenu([
            { label: 'Zu Sonstige Ausgaben verschieben', className: 'primary', onClick: () => showTaxPurchaseToBufferModal(refund, purchase) },
            { label: 'Bearbeiten', className: 'secondary', onClick: () => showTaxPurchaseEditor(refund, purchase) },
            { label: 'Löschen', className: 'danger', onClick: () => { if (confirm('Kauf löschen?')) { removeTaxRefundPurchaseBooking(refund, purchase); refund.purchases = refund.purchases.filter((x) => x.id !== purchase.id); normalizeAllTaxRefunds(); addChangeLog('Steuererstattung', `Kauf gelöscht: ${purchase.name}`, currentMonth); saveState(); render(); } } }
          ]));
          tr.appendChild(dateTd); tr.appendChild(nameTd); tr.appendChild(amountTd); tr.appendChild(paymentTd); tr.appendChild(noteTd); tr.appendChild(actionTd);
          tbody.appendChild(tr);
        });
      }
      table.appendChild(tbody); card.appendChild(table); taxRefundSection.appendChild(card);
    });
  }


  function getBrowserStorageInfo() {
    try {
      const testKey = 'budgetStateStorageTest';
      localStorage.setItem(testKey, 'ok');
      localStorage.removeItem(testKey);
      const stable = localStorage.getItem('budgetStateStable');
      const auto = localStorage.getItem('budgetStateAutoBackup');
      const current = localStorage.getItem(CURRENT_VERSION_STORAGE_KEY);
      const last = localStorage.getItem('budgetStateLastSavedAt') || '';
      return { ok: true, stable: !!stable, auto: !!auto, current: !!current, last };
    } catch (err) {
      return { ok: false, stable: false, auto: false, current: false, last: '', error: err && err.message ? err.message : String(err) };
    }
  }

  function renderSave() {
    saveSection.innerHTML = '';
    const card = document.createElement('div');
    card.className = 'card';

    const h2 = document.createElement('h2');
    h2.textContent = 'Sichern & Wiederherstellen';
    card.appendChild(h2);

    const intro = document.createElement('p');
    intro.textContent = 'Deine Änderungen werden automatisch in diesem Browser gespeichert. Lade regelmäßig eine Sicherungsdatei auf den PC herunter; dieselbe Datei kannst du hier später wieder einspielen.';
    card.appendChild(intro);

    const advancedDetails = document.createElement('details');
    advancedDetails.className = 'compact-details backup-advanced-details';
    const advancedSummary = document.createElement('summary');
    advancedSummary.textContent = 'Automatische Sicherungen und ältere Stände';
    advancedDetails.appendChild(advancedSummary);
    const advancedBody = createUiEl('div', 'backup-advanced-body');
    advancedDetails.appendChild(advancedBody);

    const storageInfo = getBrowserStorageInfo();
    const storageNotice = document.createElement('div');
    storageNotice.className = storageInfo.ok ? 'notice success' : 'notice danger';
    storageNotice.innerHTML = storageInfo.ok
      ? `<strong>Laufendes Speichern aktiv:</strong> Änderungen werden sofort in diesem Browser gesichert und von neuen Versionen automatisch übernommen.${storageInfo.last ? '<br><span class="small muted">Zuletzt gespeichert: ' + new Date(storageInfo.last).toLocaleString('de-DE') + '</span>' : ''}`
      : `<strong>Browser-Speicher nicht verfügbar:</strong> Der Browser blockiert localStorage. Bitte Sicherung herunterladen und Browser-/Privatmodus prüfen.`;
    card.appendChild(storageNotice);

    normalizeAppMeta();
    state.appMeta.includeApiKeyInBackup = true;

    const apiInfo = document.createElement('div');
    apiInfo.className = 'notice success';
    apiInfo.textContent = 'Vollständige Sicherung: Der Tank-API-Key wird in den automatischen und heruntergeladenen Sicherungen mitgesichert.';
    advancedBody.appendChild(apiInfo);

    const automaticCard = createUiEl('div', 'sub-card automatic-browser-backup-card');
    const automaticHead = createUiEl('div', 'compact-section-head');
    automaticHead.appendChild(createUiEl('h3', '', 'Automatische Browser-Sicherung'));
    const automaticSupported = 'indexedDB' in window;
    automaticHead.appendChild(createUiEl('span', automaticSupported ? 'pill success' : 'pill danger', automaticSupported ? 'Aktiv' : 'Nicht verfügbar'));
    automaticCard.appendChild(automaticHead);

    const lastAutomaticDate = state.appMeta.lastAutomaticBrowserBackupAt ? new Date(state.appMeta.lastAutomaticBrowserBackupAt) : null;
    const lastAutomaticValid = lastAutomaticDate && !Number.isNaN(lastAutomaticDate.getTime());
    automaticCard.appendChild(createSummaryMetrics([
      { label: 'Letzte automatische Sicherung', value: lastAutomaticValid ? lastAutomaticDate.toLocaleString('de-DE') : 'wird gerade angelegt', kind: lastAutomaticValid ? 'success' : 'warning' },
      { label: 'Aufbewahrung', value: `Bis zu ${AUTOMATIC_BROWSER_BACKUP_RETENTION} Sicherungen`, hint: 'Ältere Stände werden automatisch aufgeräumt.' },
      { label: 'Speicherort', value: 'Dieser Browser auf diesem PC', hint: 'Funktioniert auch ohne Zugriff auf einen PC-Ordner.' }
    ]));

    const automaticActions = createUiEl('div', 'row automatic-backup-actions');
    const automaticNowButton = document.createElement('button');
    automaticNowButton.type = 'button';
    automaticNowButton.className = 'success';
    automaticNowButton.textContent = 'Jetzt automatisch sichern';
    automaticNowButton.disabled = !automaticSupported;
    automaticNowButton.addEventListener('click', async () => {
      automaticNowButton.disabled = true;
      automaticNowButton.textContent = 'Sicherung läuft …';
      try {
        await createAutomaticBrowserBackup({ force: true });
        render();
      } catch (err) {
        alert('Automatische Sicherung nicht möglich: ' + (err && err.message ? err.message : String(err)));
        automaticNowButton.disabled = false;
        automaticNowButton.textContent = 'Jetzt automatisch sichern';
      }
    });
    automaticActions.appendChild(automaticNowButton);
    automaticCard.appendChild(automaticActions);

    const automaticHistory = document.createElement('details');
    automaticHistory.className = 'automatic-backup-history';
    const automaticHistorySummary = document.createElement('summary');
    automaticHistorySummary.textContent = 'Frühere automatische Sicherung wiederherstellen';
    automaticHistory.appendChild(automaticHistorySummary);
    const automaticHistoryInfo = createUiEl('p', 'small muted', 'Wähle einen Stand aus. Vor der Wiederherstellung sichert die App den jetzigen Stand noch einmal.');
    automaticHistory.appendChild(automaticHistoryInfo);
    const automaticHistoryRow = createUiEl('div', 'row automatic-backup-history-row');
    const automaticHistorySelect = document.createElement('select');
    automaticHistorySelect.setAttribute('aria-label', 'Automatische Sicherung auswählen');
    automaticHistorySelect.disabled = true;
    automaticHistorySelect.appendChild(new Option('Sicherungen werden geladen …', ''));
    automaticHistoryRow.appendChild(automaticHistorySelect);
    const automaticRestoreButton = document.createElement('button');
    automaticRestoreButton.type = 'button';
    automaticRestoreButton.className = 'secondary';
    automaticRestoreButton.textContent = 'Ausgewählten Stand laden';
    automaticRestoreButton.disabled = true;
    automaticHistoryRow.appendChild(automaticRestoreButton);
    automaticHistory.appendChild(automaticHistoryRow);
    automaticCard.appendChild(automaticHistory);
    advancedBody.appendChild(automaticCard);

    let automaticBackupRows = [];
    if (automaticSupported) {
      listAutomaticBrowserBackups().then((rows) => {
        if (!automaticHistorySelect.isConnected) return;
        automaticBackupRows = rows;
        automaticHistorySelect.innerHTML = '';
        if (!rows.length) {
          automaticHistorySelect.appendChild(new Option('Noch keine Sicherung vorhanden', ''));
          return;
        }
        rows.forEach((entry) => {
          const created = new Date(entry.createdAt);
          const dateLabel = Number.isNaN(created.getTime()) ? String(entry.createdAt || '') : created.toLocaleString('de-DE');
          automaticHistorySelect.appendChild(new Option(`${entry.label || 'Automatische Sicherung'} · ${dateLabel}`, entry.id));
        });
        automaticHistorySelect.disabled = false;
        automaticRestoreButton.disabled = false;
      }).catch((err) => {
        if (!automaticHistorySelect.isConnected) return;
        automaticHistorySelect.innerHTML = '';
        automaticHistorySelect.appendChild(new Option('Sicherungen konnten nicht geladen werden', ''));
        console.warn('Automatische Sicherungen konnten nicht angezeigt werden', err);
      });
    }

    automaticRestoreButton.addEventListener('click', async () => {
      const selected = automaticBackupRows.find((entry) => entry.id === automaticHistorySelect.value);
      if (!selected || !selected.payload) return;
      const created = new Date(selected.createdAt);
      const dateLabel = Number.isNaN(created.getTime()) ? 'dem ausgewählten Zeitpunkt' : created.toLocaleString('de-DE');
      if (!confirm(`Den Haushaltsplaner auf den Stand vom ${dateLabel} zurücksetzen? Der jetzige Stand wird vorher automatisch gesichert.`)) return;
      automaticRestoreButton.disabled = true;
      automaticRestoreButton.textContent = 'Stand wird geladen …';
      try {
        const safetyTimestamp = new Date().toISOString();
        await createAutomaticBrowserBackup({
          force: true,
          id: `vor-wiederherstellung-${safetyTimestamp}`,
          label: 'Stand vor Wiederherstellung'
        });
        JSON.parse(selected.payload);
        writeStatePayloadToStorage(selected.payload);
        localStorage.setItem('budgetStateLastSavedAt', new Date().toISOString());
        window.location.reload();
      } catch (err) {
        alert('Die automatische Sicherung konnte nicht wiederhergestellt werden: ' + (err && err.message ? err.message : String(err)));
        automaticRestoreButton.disabled = false;
        automaticRestoreButton.textContent = 'Ausgewählten Stand laden';
      }
    });

    const supportsExternalFolderBackup = typeof window.showDirectoryPicker === 'function';
    const externalCard = createUiEl('div', 'sub-card external-backup-card');
    const externalHead = createUiEl('div', 'compact-section-head');
    externalHead.appendChild(createUiEl('h3', '', 'Automatische PC-Sicherung'));
    const externalReady = !!state.appMeta.externalBackupFolderName;
    externalHead.appendChild(createUiEl('span', externalReady ? 'pill success' : 'pill warning', externalReady ? 'Ordner verbunden' : 'Noch einrichten'));
    externalCard.appendChild(externalHead);

    const lastExternalDate = state.appMeta.lastExternalBackupAt ? new Date(state.appMeta.lastExternalBackupAt) : null;
    const lastExternalLabel = lastExternalDate && !Number.isNaN(lastExternalDate.getTime())
      ? lastExternalDate.toLocaleString('de-DE')
      : 'noch keine externe Sicherung';
    externalCard.appendChild(createSummaryMetrics([
      { label: 'Sicherungsordner', value: externalReady ? escapeHtml(state.appMeta.externalBackupFolderName) : 'Nicht ausgewählt', kind: externalReady ? 'success' : 'warning' },
      { label: 'Letzte externe Sicherung', value: lastExternalLabel, kind: lastExternalDate ? 'success' : 'warning' },
      { label: 'Datei', value: EXTERNAL_BACKUP_FILENAME, hint: 'Wird täglich mit dem aktuellen Stand überschrieben.' }
    ]));

    const externalActions = createUiEl('div', 'row external-backup-actions');
    const folderButton = document.createElement('button');
    folderButton.type = 'button';
    folderButton.className = 'primary';
    folderButton.textContent = externalReady ? 'Anderen Sicherungsordner wählen' : 'Sicherungsordner auswählen';
    folderButton.disabled = !supportsExternalFolderBackup;
    folderButton.addEventListener('click', async () => {
      folderButton.disabled = true;
      const originalText = folderButton.textContent;
      folderButton.textContent = 'Ordner wird verbunden …';
      try {
        const handle = await window.showDirectoryPicker({ id: 'haushaltsplaner-backup', mode: 'readwrite' });
        await storeExternalBackupDirectoryHandle(handle);
        state.appMeta.externalBackupFolderName = String(handle.name || 'Sicherungsordner');
        const result = await writeExternalBackup({ handle, requestPermission: true });
        if (!result.ok) throw new Error('Der Ordner wurde nicht für Schreibzugriff freigegeben.');
        addChangeLog('Sichern', `Automatische PC-Sicherung im Ordner „${result.folderName}“ eingerichtet.`, currentMonth);
        saveState();
        render();
      } catch (err) {
        if (String(err && err.name) !== 'AbortError') {
          alert('Der Sicherungsordner konnte nicht verbunden werden: ' + (err && err.message ? err.message : String(err)));
        }
        folderButton.disabled = false;
        folderButton.textContent = originalText;
      }
    });
    externalActions.appendChild(folderButton);

    if (externalReady) {
      const nowButton = document.createElement('button');
      nowButton.type = 'button';
      nowButton.className = 'success';
      nowButton.textContent = 'Jetzt extern sichern';
      nowButton.addEventListener('click', async () => {
        nowButton.disabled = true;
        nowButton.textContent = 'Sicherung läuft …';
        try {
          let handle = cachedExternalBackupDirectoryHandle;
          if (!handle) {
            handle = await window.showDirectoryPicker({ id: 'haushaltsplaner-backup', mode: 'readwrite' });
            await storeExternalBackupDirectoryHandle(handle);
          }
          const result = await writeExternalBackup({ handle, requestPermission: true });
          if (!result.ok) throw new Error('Bitte die Freigabe des Sicherungsordners erneuern.');
          saveState();
          render();
        } catch (err) {
          alert('Externe Sicherung nicht möglich: ' + (err && err.message ? err.message : String(err)));
          nowButton.disabled = false;
          nowButton.textContent = 'Jetzt extern sichern';
        }
      });
      externalActions.appendChild(nowButton);

      const disconnectButton = document.createElement('button');
      disconnectButton.type = 'button';
      disconnectButton.className = 'secondary';
      disconnectButton.textContent = 'Ordner trennen';
      disconnectButton.addEventListener('click', async () => {
        if (!confirm('Automatische PC-Sicherung trennen? Bereits gespeicherte Sicherungsdateien bleiben im Ordner erhalten.')) return;
        try { await removeExternalBackupDirectoryHandle(); } catch (err) {}
        state.appMeta.externalBackupFolderName = '';
        state.appMeta.lastExternalBackupAt = '';
        addChangeLog('Sichern', 'Automatische PC-Sicherung getrennt.', currentMonth);
        saveState();
        render();
      });
      externalActions.appendChild(disconnectButton);
    }
    externalCard.appendChild(externalActions);

    if (supportsExternalFolderBackup) {
      const externalDetails = document.createElement('details');
      externalDetails.className = 'optional-external-backup';
      externalDetails.open = externalReady;
      const externalSummary = document.createElement('summary');
      externalSummary.textContent = externalReady
        ? `Zusätzlicher Sicherungsordner: ${state.appMeta.externalBackupFolderName}`
        : 'Optional: zusätzlichen Sicherungsordner auf dem PC verbinden';
      externalDetails.appendChild(externalSummary);
      externalDetails.appendChild(externalCard);
      advancedBody.appendChild(externalDetails);
    } else {
      const folderInfo = createUiEl('div', 'notice info');
      folderInfo.innerHTML = '<strong>Zusätzliche Datei auf dem PC:</strong> Die automatische Browser-Sicherung oben ist aktiv. Für eine weitere Sicherung außerhalb des Browsers kannst du unten jederzeit eine Datei herunterladen.';
      advancedBody.appendChild(folderInfo);
    }

    const totalPosts = (state.commonCosts?.length || 0) + (state.personalCosts?.length || 0) + (state.bufferExpenses?.length || 0);
    advancedBody.appendChild(createSummaryMetrics([
      { label: 'Personen', value: String(state.persons.length) },
      { label: 'Posten gesamt', value: String(totalPosts) },
      { label: 'Schulden', value: String(state.debts.length) },
      { label: 'Verträge', value: String((state.contracts || []).length) },
      { label: 'Aktiver Monat', value: formatMonthLabel(currentMonth) },
      { label: 'Zuletzt im Browser gespeichert', value: localStorage.getItem('budgetStateLastSavedAt') ? new Date(localStorage.getItem('budgetStateLastSavedAt')).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-' }
    ]));

    const actionRow = document.createElement('div');
    actionRow.className = 'row';

    let backupDownloadInProgress = false;
    const exportBtn = document.createElement('button');
    exportBtn.textContent = 'Sicherung herunterladen';
    exportBtn.className = 'primary';
    exportBtn.addEventListener('click', () => {
      if (backupDownloadInProgress) return;
      backupDownloadInProgress = true;
      exportBtn.disabled = true;
      const oldText = exportBtn.textContent;
      exportBtn.textContent = 'Sicherung wird erstellt...';
      try {
        state.appMeta.includeApiKeyInBackup = true;
        const { blob, filename } = createBackupFile();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      } catch (err) {
        alert('Fehler beim Backup: ' + err.message);
      } finally {
        setTimeout(() => {
          backupDownloadInProgress = false;
          exportBtn.disabled = false;
          exportBtn.textContent = oldText;
        }, 1200);
      }
    });

    actionRow.appendChild(exportBtn);
    card.appendChild(actionRow);

    const restoreCard = document.createElement('div');
    restoreCard.className = 'sub-card backup-restore-card';
    const restoreTitle = document.createElement('h3');
    restoreTitle.textContent = 'Sicherung einspielen';
    restoreCard.appendChild(restoreTitle);

    const restoreInfo = document.createElement('p');
    restoreInfo.textContent = 'Wähle eine zuvor heruntergeladene JSON-Sicherung aus. Dein jetziger Stand bleibt automatisch als Rückfall-Sicherung erhalten.';
    restoreCard.appendChild(restoreInfo);

    const fileRow = document.createElement('div');
    fileRow.className = 'row';

    const fileWrap = document.createElement('div');
    const restoreLabel = document.createElement('label');
    restoreLabel.textContent = 'Backup-Datei auswählen';
    const importInput = document.createElement('input');
    importInput.type = 'file';
    importInput.accept = '.json,application/json';
    importInput.id = 'backupFileInput';
    restoreLabel.htmlFor = importInput.id;
    fileWrap.appendChild(restoreLabel);
    fileWrap.appendChild(importInput);
    fileRow.appendChild(fileWrap);
    restoreCard.appendChild(fileRow);

    const selectedInfo = document.createElement('p');
    selectedInfo.textContent = 'Noch keine Datei ausgewählt.';
    restoreCard.appendChild(selectedInfo);

    const statusBox = document.createElement('div');
    statusBox.className = 'inline-status';
    statusBox.hidden = true;
    restoreCard.appendChild(statusBox);

    let statusTimeout = null;
    const setInlineStatus = (message, kind = 'success') => {
      if (statusTimeout) {
        clearTimeout(statusTimeout);
        statusTimeout = null;
      }
      statusBox.hidden = false;
      statusBox.className = `inline-status ${kind}`;
      statusBox.textContent = message;
      if (kind === 'success') {
        statusTimeout = setTimeout(() => {
          statusBox.hidden = true;
          statusBox.textContent = '';
        }, 12000);
      }
    };

    if (pendingBackupImportNotice) {
      const notice = pendingBackupImportNotice;
      pendingBackupImportNotice = null;
      setInlineStatus(notice.message, notice.kind);
    }

    const importBtn = document.createElement('button');
    importBtn.textContent = 'Sicherung einspielen';
    importBtn.className = 'primary';
    importBtn.disabled = true;
    restoreCard.appendChild(importBtn);

    let selectedFile = null;

    importInput.addEventListener('change', (e) => {
      selectedFile = e.target.files && e.target.files[0] ? e.target.files[0] : null;
      statusBox.hidden = true;
      if (selectedFile) {
        selectedInfo.textContent = `Ausgewählt: ${selectedFile.name}`;
        importBtn.disabled = false;
      } else {
        selectedInfo.textContent = 'Noch keine Datei ausgewählt.';
        importBtn.disabled = true;
      }
    });

    importBtn.addEventListener('click', () => {
      if (!selectedFile) {
        setInlineStatus('Bitte zuerst eine Backup-Datei auswählen.', 'error');
        return;
      }
      importBtn.disabled = true;
      importBtn.textContent = 'Import läuft ...';
      const reader = new FileReader();
      reader.onload = (ev) => {
        let previousStatePayload = '';
        let importStarted = false;
        let importCommitted = false;
        const localAutomaticBackupAt = state.appMeta && typeof state.appMeta.lastAutomaticBrowserBackupAt === 'string'
          ? state.appMeta.lastAutomaticBrowserBackupAt
          : '';
        const resetImportButton = () => {
          importBtn.disabled = false;
          importBtn.textContent = 'Sicherung einspielen';
        };
        try {
          const rawText = String(ev.target && ev.target.result ? ev.target.result : '').replace(/^\uFEFF/, '').trim();
          if (!rawText) throw new Error('Die Datei ist leer.');
          if (rawText.slice(0, 2) === 'PK') {
            throw new Error('Das ist vermutlich eine ZIP-Datei. Bitte die JSON-Sicherung auswählen, nicht docs.zip.');
          }
          const data = JSON.parse(rawText);
          const importedState = data && data.state && typeof data.state === 'object' ? data.state : data;
          const hasCoreData = importedState && typeof importedState === 'object'
            && Array.isArray(importedState.persons)
            && Array.isArray(importedState.commonCosts)
            && Array.isArray(importedState.personalCosts)
            && Array.isArray(importedState.debts);
          if (!hasCoreData) {
            throw new Error('Ungültiges Datenformat. In der Datei fehlen Personen, gemeinsame Kosten, persönliche Ausgaben oder Schulden.');
          }

          // Wichtig: Import zuerst vollständig übernehmen und dann erst normalisieren.
          // Dadurch werden ältere Sicherungen nicht abgelehnt, nur weil neuere Felder fehlen.
          const safeImportedState = {};
          Object.keys(importedState).forEach((key) => {
            if (Object.prototype.hasOwnProperty.call(defaultState, key)) {
              safeImportedState[key] = importedState[key];
            }
          });
          previousStatePayload = JSON.stringify(state);
          cleanupLegacyStateStorageKeys();
          try {
            localStorage.setItem('budgetStateBeforeImport', previousStatePayload);
            localStorage.setItem('budgetStateBeforeImportAt', new Date().toISOString());
          } catch (recoveryErr) {
            console.warn('Rückfall-Sicherung vor dem Import konnte nicht gespeichert werden', recoveryErr);
          }
          state = Object.assign(JSON.parse(JSON.stringify(defaultState)), safeImportedState);
          importStarted = true;
          sanitizeStateTextValues(state);
          const importedSelectedMonth = state.appMeta && isMonthKey(state.appMeta.selectedMonth) ? state.appMeta.selectedMonth : '';
          const importWarningsInternal = [];
          const runImportStep = (label, fn) => {
            try { fn(); } catch (stepErr) {
              console.warn('Import-Schritt übersprungen:', label, stepErr);
              importWarningsInternal.push(label);
            }
          };

          runImportStep('Grundfelder', () => {
            if (!state.reservesSavedMonths) state.reservesSavedMonths = [];
            if (!state.reserveItemSaved) state.reserveItemSaved = {};
            if (!state.tankCalc) state.tankCalc = JSON.parse(JSON.stringify(defaultState.tankCalc));
            if (!Array.isArray(state.bufferExpenses)) state.bufferExpenses = [];
            if (!Array.isArray(state.taxRefunds)) state.taxRefunds = [];
            if (!Array.isArray(state.groceryExpenses)) state.groceryExpenses = [];
            if (!Array.isArray(state.groceryAdjustments)) state.groceryAdjustments = [];
            if (!Array.isArray(state.budgetPoolCredits)) state.budgetPoolCredits = [];
            if (!Array.isArray(state.smokingExpenses)) state.smokingExpenses = [];
            if (!Array.isArray(state.contracts)) state.contracts = [];
            if (!Array.isArray(state.contractSuggestionDismissals)) state.contractSuggestionDismissals = [];
            if (!state.selfEmployment || typeof state.selfEmployment !== 'object') state.selfEmployment = JSON.parse(JSON.stringify(defaultState.selfEmployment));
            if (!state.monthlyClosings || typeof state.monthlyClosings !== 'object') state.monthlyClosings = {};
            if (!Array.isArray(state.changeLog)) state.changeLog = [];
            if (!state.appMeta || typeof state.appMeta !== 'object') state.appMeta = JSON.parse(JSON.stringify(defaultState.appMeta));
          });
          runImportStep('Steuererstattung', () => normalizeAllTaxRefunds());
          runImportStep('Einkaufsgeld', () => normalizeGroceryExpenses());
          runImportStep('Cashback Einkaufs- und Tankgeld', () => getBudgetPoolCredits());
          runImportStep('Selbständigkeit', () => normalizeSelfEmployment());
          runImportStep('Tankdaten', () => normalizeTankClosedMonths());
          runImportStep('Aufstockungen', () => normalizeBudgetTopUpsConfig());
          runImportStep('Gemeinschaftskonto', () => normalizeCommonAccountConfig());
          runImportStep('Konten', () => normalizeAccountsConfig());
          runImportStep('Umbuchungen', () => normalizeAccountTransfersConfig());
          runImportStep('Umbuchungsvorlagen', () => normalizeAccountTransferTemplatesConfig());
          runImportStep('Rücklagenziele', () => normalizeSavingsGoalsConfig());
          runImportStep('Entfernte Rücklagen und Rauchzeug', () => removeRetiredSavingsAndSmokingData());
          runImportStep('App-Meta', () => normalizeAppMeta());
          if (localAutomaticBackupAt) state.appMeta.lastAutomaticBrowserBackupAt = localAutomaticBackupAt;
          runImportStep('Kreiskasse Migration', () => migrateKreiskasseToBennyPersonal());
          runImportStep('Kreiskasse Lohnabzug', () => migrateKreiskassePayrollPayment());
          runImportStep('Personen', () => normalizeAllPersonConfigs());
          runImportStep('Posten', () => normalizeAllPostConfigs());
          runImportStep('Zusatzrente HUK24', () => ensureBennyHuk24AdditionalPensionFromOctober2026());
          runImportStep('Einkaufsgeld-Ziel', () => ensureGroceryMoneyFromJune2026());
          runImportStep('Schulden', () => normalizeAllDebtConfigs());
          runImportStep('Verträge', () => normalizeContracts());
          runImportStep('Schulden-Verknüpfungen', () => autoLinkMatchingDebtPosts());
          runImportStep('Mai-Nachweise', () => migrateConfirmedMayDebtProofsV206());
          runImportStep('Monatsanteile fixieren', () => migrateCommonContributionPaymentsV221());
          runImportStep('Konten-Migration', () => migrateAccountLedgerV213());

          const targetMonth = importedSelectedMonth || (state.appMeta && isMonthKey(state.appMeta.selectedMonth) ? state.appMeta.selectedMonth : actualMonthKey);
          setCurrentMonth(targetMonth, false);
          if (!state.appMeta || typeof state.appMeta !== 'object') state.appMeta = {};
          state.appMeta.selectedMonth = currentMonth;
          if (!isMonthKey(state.appMeta.lastAutoMonthCheck)) state.appMeta.lastAutoMonthCheck = actualMonthKey;
          monthList = getSelectableMonths(currentMonth);
          runImportStep('Raten-Sync', () => syncAllLinkedDebtRatesFromPosts(currentMonth, 36, { silent: true }));

          const saved = saveState();
          if (!saved) throw new Error('Die Daten konnten nach dem Import nicht gespeichert werden.');
          importCommitted = true;
          // Zusätzlich in die relevanten Versionsschlüssel schreiben, damit ein Reload nicht wieder einen alten Stand nimmt.
          try {
            const payload = JSON.stringify(state);
            writeStatePayloadToStorage(payload);
          } catch (storeErr) {
            console.warn('Zusatzspeicherung nach Import fehlgeschlagen', storeErr);
          }

          let importWarnings = 0;
          try {
            const importCheckItems = getDataCheckItems();
            importWarnings = importCheckItems.filter((item) => item.kind === 'warning' || item.kind === 'danger').length;
          } catch (checkErr) {
            console.warn('Datencheck nach Import übersprungen', checkErr);
            importWarningsInternal.push('Datencheck');
          }
          importInput.value = '';
          selectedFile = null;
          const importedPostCount = (state.commonCosts?.length || 0)
            + (state.personalCosts?.length || 0)
            + (state.bufferExpenses?.length || 0)
            + (state.taxRefunds?.length || 0);
          const extra = importWarningsInternal.length ? ` (${importWarningsInternal.length} technische Normalisierung(en) übersprungen, Daten wurden trotzdem übernommen.)` : '';
          const summary = `${state.persons?.length || 0} Personen, ${importedPostCount} Posten und ${state.debts?.length || 0} Schulden wurden gespeichert.`;
          pendingBackupImportNotice = {
            message: importWarnings > 0
              ? `Import abgeschlossen: ${summary} ${importWarnings} Hinweis(e) im Datencheck gefunden.${extra}`
              : `Import abgeschlossen: ${summary} Die Sicherung bleibt auch nach einem Neuladen erhalten.${extra}`,
            kind: importWarnings > 0 || importWarningsInternal.length ? 'warning' : 'success'
          };
          render();
          return;
        } catch (err) {
          if (importStarted && !importCommitted && previousStatePayload) {
            try {
              state = JSON.parse(previousStatePayload);
              writeStatePayloadToStorage(previousStatePayload);
            } catch (rollbackErr) {
              console.error('Stand vor dem Import konnte nicht vollständig wiederhergestellt werden', rollbackErr);
            }
          }
          console.error('Backup-Import fehlgeschlagen', err);
          setInlineStatus('Fehler beim Import: ' + err.message, 'error');
          resetImportButton();
        }
      };
      reader.onerror = () => {
        setInlineStatus('Die Datei konnte nicht gelesen werden.', 'error');
        importBtn.disabled = false;
        importBtn.textContent = 'Sicherung einspielen';
      };
      reader.readAsText(selectedFile);
    });

    card.appendChild(restoreCard);
    card.appendChild(advancedDetails);
    saveSection.appendChild(card);
  }

  // Hilfsfunktionen zum Erstellen von Monatsauswahl und Label-Input-Paaren

  function parseSortableValue(raw) {
    const text = (raw || '').replace(/ /g, ' ').trim();
    if (!text || text === '-') return { type: 'text', value: '' };
    if (/^\d{4}-\d{2}$/.test(text)) return { type: 'date', value: text };
    const normalized = text
      .replace(/€/g, '')
      .replace(/\s/g, '')
      .replace(/\./g, '')
      .replace(/,/g, '.');
    if (/^-?\d+(?:\.\d+)?$/.test(normalized)) {
      return { type: 'number', value: parseFloat(normalized) };
    }
    return { type: 'text', value: text.toLowerCase() };
  }

  function compareSortableValues(a, b, direction) {
    const dir = direction === 'desc' ? -1 : 1;
    if (a.type === 'number' && b.type === 'number') {
      return (a.value - b.value) * dir;
    }
    if (a.type === 'date' && b.type === 'date') {
      return a.value.localeCompare(b.value) * dir;
    }
    return String(a.value).localeCompare(String(b.value), 'de') * dir;
  }

  function enableTableSorting() {
    document.querySelectorAll('.list-table').forEach((table) => {
      const thead = table.querySelector('thead');
      const tbody = table.querySelector('tbody');
      if (!thead || !tbody) return;
      const headers = Array.from(thead.querySelectorAll('th'));
      headers.forEach((th, index) => {
        const label = (th.textContent || '').trim().toLowerCase();
        if (['aktion', 'bezahlt?', 'status'].includes(label)) {
          th.style.cursor = 'default';
          return;
        }
        th.style.cursor = 'pointer';
        th.title = 'Zum Sortieren antippen';
        th.onclick = () => {
          const currentIndex = Number(table.dataset.sortIndex || -1);
          const currentDir = table.dataset.sortDir || 'asc';
          const nextDir = currentIndex === index && currentDir === 'asc' ? 'desc' : 'asc';
          const rows = Array.from(tbody.querySelectorAll('tr'));
          rows.sort((rowA, rowB) => {
            const aText = rowA.children[index] ? rowA.children[index].innerText : '';
            const bText = rowB.children[index] ? rowB.children[index].innerText : '';
            return compareSortableValues(parseSortableValue(aText), parseSortableValue(bText), nextDir);
          });
          rows.forEach((row) => tbody.appendChild(row));
          table.dataset.sortIndex = String(index);
          table.dataset.sortDir = nextDir;
          headers.forEach((header, i) => {
            const base = (header.dataset.baseLabel || header.textContent || '').replace(/\s[↑↓]$/, '');
            header.dataset.baseLabel = base;
            if (i === index) {
              header.textContent = `${base} ${nextDir === 'asc' ? '↑' : '↓'}`;
            } else {
              header.textContent = base;
            }
          });
        };
      });
    });
  }

  function createMonthSelect() {
    const wrapper = document.createElement('div');
    wrapper.className = 'month-year-picker';

    const fallbackMonth = dateToMonthKey(new Date());
    const [selectedYear, selectedMonthNo] = String(isMonthKey(currentMonth) ? currentMonth : fallbackMonth).split('-');
    const monthSelect = document.createElement('select');
    monthSelect.className = 'month-year-picker-month';
    monthSelect.setAttribute('aria-label', 'Monat auswählen');

    const yearSelect = document.createElement('select');
    yearSelect.className = 'month-year-picker-year';
    yearSelect.setAttribute('aria-label', 'Jahr auswählen');

    const actualKey = dateToMonthKey(new Date());
    const actualYear = actualKey.slice(0, 4);
    const actualMonthNo = actualKey.slice(5, 7);

    const monthNames = Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, '0');
      const label = new Date(2000, index, 1).toLocaleDateString('de-DE', { month: 'long' });
      return { month, label: label.charAt(0).toUpperCase() + label.slice(1) };
    });

    monthNames.forEach(({ month, label }) => {
      const opt = document.createElement('option');
      const optionKey = `${selectedYear}-${month}`;
      opt.value = month;
      opt.textContent = label;
      if (optionKey < APP_FIRST_DATA_MONTH) {
        opt.disabled = true;
        opt.textContent = `${label} · vor App-Start`;
      }
      if (month === selectedMonthNo) opt.selected = true;
      monthSelect.appendChild(opt);
    });

    const years = new Set();
    const minYear = Number(APP_FIRST_DATA_MONTH.slice(0, 4));
    const actualYearNumber = Number(actualYear);
    const selectedYearNumber = Number(selectedYear);
    const maxYear = Math.max(
      actualYearNumber + APP_FUTURE_YEAR_RANGE,
      Number.isFinite(selectedYearNumber) ? selectedYearNumber : actualYearNumber
    );

    for (let year = minYear; year <= maxYear; year += 1) {
      years.add(String(year));
    }
    (monthList || []).forEach((m) => {
      if (m && isMonthKey(m.key)) years.add(m.key.slice(0, 4));
    });
    years.add(selectedYear);
    years.add(actualYear);
    Array.from(years).sort().forEach((year) => {
      const opt = document.createElement('option');
      opt.value = year;
      opt.textContent = year;
      if (year === selectedYear) opt.selected = true;
      yearSelect.appendChild(opt);
    });

    Object.defineProperty(wrapper, 'value', {
      configurable: true,
      get() {
        return `${yearSelect.value}-${monthSelect.value}`;
      }
    });

    const emitCombinedChange = (event) => {
      if (event && typeof event.stopPropagation === 'function') event.stopPropagation();
      if (`${yearSelect.value}-${monthSelect.value}` < APP_FIRST_DATA_MONTH) {
        const [minYear, minMonth] = APP_FIRST_DATA_MONTH.split('-');
        yearSelect.value = minYear;
        monthSelect.value = minMonth;
      }
      wrapper.dispatchEvent(new Event('change', { bubbles: true }));
    };
    monthSelect.addEventListener('change', emitCombinedChange);
    yearSelect.addEventListener('change', emitCombinedChange);

    wrapper.appendChild(monthSelect);
    wrapper.appendChild(yearSelect);
    return wrapper;
  }
  function updateMonthListIfNeeded() {
    if (!monthList.find((m) => m.key === currentMonth)) {
      monthList = getSelectableMonths(currentMonth);
    }
  }

  function setCurrentMonth(monthKey, persist = true) {
    if (!isMonthKey(monthKey)) return;
    if (monthKey < APP_FIRST_DATA_MONTH) monthKey = APP_FIRST_DATA_MONTH;
    currentMonth = monthKey;
    updateMonthListIfNeeded();
    const actualMonth = dateToMonthKey(new Date());
    if (monthKey >= actualMonth && syncIncomeBasedSharedTopUps(monthKey, 36)) saveState();
    if (persist) {
      normalizeAppMeta();
      state.appMeta.selectedMonth = monthKey;
      saveState();
    }
  }

  function syncCurrentMonthToActualDate() {
    const actualMonth = dateToMonthKey(new Date());
    const bookingMonth = isMonthClosed(actualMonth) ? getNextOpenMonth(actualMonth) : actualMonth;
    normalizeAppMeta();
    let changed = false;
    if (state.appMeta.lastAutoMonthCheck !== actualMonth) {
      currentMonth = bookingMonth;
      monthList = getSelectableMonths(currentMonth);
      state.appMeta.lastAutoMonthCheck = actualMonth;
      state.appMeta.selectedMonth = bookingMonth;
      changed = true;
    }
    if (state.appMeta.lastPreparedMonth !== bookingMonth) {
      syncFuelTopUpExpenses(bookingMonth);
      syncGroceryTopUpExpense(bookingMonth);
      syncAllLinkedDebtRatesFromPosts(bookingMonth, 36, { silent: true });
      state.appMeta.lastPreparedMonth = bookingMonth;
      addChangeLog(
        'Monatsstart',
        `${formatMonthLabel(bookingMonth)} automatisch vorbereitet: laufende Kosten, Aufstockungen und verknüpfte Schuldenraten geprüft.`,
        bookingMonth
      );
      changed = true;
    }
    if (changed) saveState();
    return changed;
  }

  function createSummaryMetrics(items) {
    const wrap = document.createElement('div');
    wrap.className = 'summary-metrics';
    items.forEach((item) => {
      const box = document.createElement('div');
      box.className = `summary-metric ${item.kind || ''}`.trim();
      const label = document.createElement('div');
      label.className = 'summary-metric-label';
      label.textContent = item.label;
      const value = document.createElement('div');
      value.className = 'summary-metric-value';
      value.innerHTML = item.value;
      box.appendChild(label);
      box.appendChild(value);
      if (item.hint) {
        const hint = document.createElement('div');
        hint.className = 'summary-metric-hint';
        hint.textContent = item.hint;
        box.appendChild(hint);
      }
      wrap.appendChild(box);
    });
    return wrap;
  }

  let formFieldSequence = 0;

  function createLabelInput(labelText, inputEl) {
    const wrapper = document.createElement('div');
    const lbl = document.createElement('label');
    lbl.textContent = labelText;
    const labelTarget = inputEl && inputEl.matches && inputEl.matches('input, select, textarea, button')
      ? inputEl
      : null;
    if (labelTarget) {
      formFieldSequence += 1;
      if (!labelTarget.id) labelTarget.id = `form-field-${formFieldSequence}`;
      lbl.htmlFor = labelTarget.id;
    }
    wrapper.appendChild(lbl);
    wrapper.appendChild(inputEl);
    return wrapper;
  }

  function showModal(title, contentEl, buttons = []) {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overlay = document.createElement('div');
    overlay.className = 'app-modal-overlay';
    const panel = document.createElement('div');
    panel.className = 'app-modal';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    const header = document.createElement('div');
    header.className = 'app-modal-header';
    const heading = document.createElement('h3');
    const headingId = `modal-title-${generateId()}`;
    heading.id = headingId;
    heading.textContent = title;
    panel.setAttribute('aria-labelledby', headingId);
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'secondary app-modal-close';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Dialog schließen');
    header.appendChild(heading);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'app-modal-body';
    if (contentEl) body.appendChild(contentEl);

    const footer = document.createElement('div');
    footer.className = 'app-modal-footer';

    panel.appendChild(header);
    panel.appendChild(body);
    panel.appendChild(footer);
    overlay.appendChild(panel);

    const close = () => {
      if (!overlay.isConnected) return;
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      if (!document.querySelector('.app-modal-overlay')) document.body.classList.remove('modal-open');
      if (previouslyFocused && previouslyFocused.isConnected) {
        setTimeout(() => previouslyFocused.focus(), 0);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(panel.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      )).filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) close();
    });

    buttons.forEach((config) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = config.label;
      btn.className = config.className || 'secondary';
      btn.addEventListener('click', () => {
        if (typeof config.onClick === 'function') config.onClick(close);
        else close();
      });
      footer.appendChild(btn);
    });

    document.body.appendChild(overlay);
    document.body.classList.add('modal-open');
    document.addEventListener('keydown', onKeyDown);

    const initialFocus = panel.querySelector('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), .app-modal-body button:not([disabled])')
      || closeBtn;
    setTimeout(() => initialFocus.focus(), 0);
    return { overlay, panel, body, footer, close };
  }

  function showPersonIncomeEditor(person) {
    ensurePersonIncomeConfig(person);
    const refs = {};
    const content = document.createElement('div');
    content.className = 'modal-form';

    const activeNetForMonth = getPersonNet(person, currentMonth);
    const payrollDeduction = getPayrollDeductionForPerson(person, currentMonth);
    const sourceLabel = getPersonNetSourceLabel(person, currentMonth);

    const currentInfo = document.createElement('p');
    currentInfo.className = 'small';
    currentInfo.innerHTML = `<strong>Verwendet in ${formatMonthLabel(currentMonth)}:</strong> ${euro(activeNetForMonth)} <span class="muted">(${sourceLabel})</span>`;
    content.appendChild(currentInfo);

    const identityRow = document.createElement('div');
    identityRow.className = 'row';
    refs.nameInput = document.createElement('input');
    refs.nameInput.type = 'text';
    refs.nameInput.value = person.name || '';
    refs.shiftInput = document.createElement('input');
    refs.shiftInput.type = 'text';
    refs.shiftInput.inputMode = 'decimal';
    refs.shiftInput.value = Number(person.shift || 0);
    identityRow.appendChild(createLabelInput('Name', refs.nameInput));
    identityRow.appendChild(createLabelInput('Normale Verschiebung', refs.shiftInput));
    content.appendChild(identityRow);

    const shiftOverrideRow = document.createElement('div');
    shiftOverrideRow.className = 'row';
    refs.monthShiftInput = document.createElement('input');
    refs.monthShiftInput.type = 'text';
    refs.monthShiftInput.inputMode = 'decimal';
    refs.monthShiftInput.placeholder = 'leer = normale Verschiebung';
    if (person.shiftOverrides && person.shiftOverrides[currentMonth] != null) {
      refs.monthShiftInput.value = formatNumberInput(Number(person.shiftOverrides[currentMonth]));
    }
    shiftOverrideRow.appendChild(createLabelInput(`Verschiebung nur ${formatMonthLabel(currentMonth)}`, refs.monthShiftInput));
    content.appendChild(shiftOverrideRow);

    const incomeRow = document.createElement('div');
    incomeRow.className = 'row';
    refs.newNetInput = document.createElement('input');
    refs.newNetInput.type = 'text';
    refs.newNetInput.inputMode = 'decimal';
    refs.newNetInput.value = Math.max(0, activeNetForMonth - payrollDeduction).toFixed(2);
    refs.modeSelect = document.createElement('select');
    refs.modeSelect.innerHTML = `
      <option value="once">Tatsächliche Auszahlung nur dieser Monat</option>
      <option value="future">Grundlohn / Planwert ab diesem Monat</option>
    `;
    refs.modeSelect.value = 'once';
    incomeRow.appendChild(createLabelInput(`Betrag für ${formatMonthLabel(currentMonth)}`, refs.newNetInput));
    incomeRow.appendChild(createLabelInput('Speichern als', refs.modeSelect));
    content.appendChild(incomeRow);
    let incomeEntryMode = 'once';
    refs.modeSelect.addEventListener('change', () => {
      const nextMode = refs.modeSelect.value === 'once' ? 'once' : 'future';
      if (payrollDeduction > 0 && nextMode !== incomeEntryMode) {
        const entered = parseMoneyInput(refs.newNetInput.value);
        if (Number.isFinite(entered)) {
          const adjusted = nextMode === 'future' ? entered + payrollDeduction : entered - payrollDeduction;
          refs.newNetInput.value = Math.max(0, adjusted).toFixed(2);
        }
      }
      incomeEntryMode = nextMode;
    });
    const payrollHelp = document.createElement('p');
    payrollHelp.className = 'small muted';
    payrollHelp.textContent = payrollDeduction > 0
      ? `Bei tatsächlicher Auszahlung gibst du den Kontoeingang ein; die Abtretung von ${euro(payrollDeduction)} wird automatisch ergänzt. Bei einem dauerhaften Planwert wird das vollständige Netto einschließlich Abtretung gespeichert.`
      : 'Bei einer tatsächlichen Auszahlung gibst du den Betrag ein, der auf dem Konto angekommen ist.';
    content.appendChild(payrollHelp);

    const standardBox = document.createElement('details');
    standardBox.className = 'details-box';
    const summary = document.createElement('summary');
    summary.textContent = 'Grundlohn / Basiswert anzeigen';
    standardBox.appendChild(summary);
    const baseRow = document.createElement('div');
    baseRow.className = 'row';
    refs.baseNetInput = document.createElement('input');
    refs.baseNetInput.type = 'text';
    refs.baseNetInput.inputMode = 'decimal';
    refs.baseNetInput.value = Number(person.net || 0).toFixed(2);
    baseRow.appendChild(createLabelInput('Grundlohn / Basis-Netto', refs.baseNetInput));
    standardBox.appendChild(baseRow);
    content.appendChild(standardBox);

    const helper = document.createElement('p');
    helper.className = 'small muted';
    helper.textContent = 'Für wechselnde Zuschläge nutze „Tatsächliche Auszahlung nur dieser Monat“. Den Grundlohn / Planwert änderst du nur, wenn sich das bekannte feste Einkommen wirklich ändert. Die normale Verschiebung bleibt eure 250-€-Regel. Für Sondermonate wie Juli kannst du oben eine Verschiebung nur für diesen Monat eintragen, z. B. 0.';
    content.appendChild(helper);

    showModal(`${person.name || 'Person'} bearbeiten`, content, [
      {
        label: 'Ist-Auszahlung dieses Monats löschen',
        className: 'secondary',
        onClick: (close) => {
          clearPersonNetForMonth(person, currentMonth, 'once');
          syncPersonIncomeReceivedAmount(person, currentMonth);
          syncIncomeBasedSharedTopUps(currentMonth);
          saveState();
          close();
          render();
        }
      },
      {
        label: 'Planwert ab diesem Monat löschen',
        className: 'secondary',
        onClick: (close) => {
          clearPersonNetForMonth(person, currentMonth, 'future');
          syncPersonIncomeReceivedAmount(person, currentMonth);
          syncIncomeBasedSharedTopUps(currentMonth);
          saveState();
          close();
          render();
        }
      },
      {
        label: 'Abbrechen',
        className: 'secondary',
        onClick: (close) => close()
      },
      {
        label: 'Speichern',
        className: 'primary',
        onClick: (close) => {
          const newName = refs.nameInput.value.trim();
          const shift = parseMoneyInput(refs.shiftInput.value);
          const monthShiftRaw = refs.monthShiftInput.value.trim();
          const monthShift = monthShiftRaw ? parseMoneyInput(monthShiftRaw) : null;
          const baseNet = parseMoneyInput(refs.baseNetInput.value);
          const newNet = parseMoneyInput(refs.newNetInput.value);
          if (!newName) return alert('Name darf nicht leer sein.');
          if (Number.isNaN(shift)) return alert('Bitte eine gültige Verschiebung eingeben.');
          if (Math.abs(shift) > 1000) return alert('Die Verschiebung wirkt unplausibel. Bitte nicht das Netto eintragen, sondern z. B. 250 oder -250.');
          if (monthShiftRaw && (Number.isNaN(monthShift) || Math.abs(monthShift) > 1000)) return alert('Bitte eine gültige Monats-Verschiebung eingeben, z. B. 0, 250 oder -250.');
          if (Number.isNaN(baseNet) || baseNet < 0) return alert('Bitte einen gültigen Grundlohn eingeben.');
          if (Number.isNaN(newNet) || newNet < 0) return alert('Bitte ein gültiges Netto eingeben.');

          person.name = newName;
          person.shift = shift;
          person.net = baseNet;
          if (monthShiftRaw) setPersonShiftForMonth(person, currentMonth, monthShift);
          else clearPersonShiftForMonth(person, currentMonth);

          const mode = refs.modeSelect.value === 'once' ? 'once' : 'future';
          const storedNet = mode === 'once' ? roundMoney(newNet + payrollDeduction) : newNet;
          if (!setPersonNetForMonth(person, currentMonth, storedNet, mode)) return alert('Das Netto konnte nicht gespeichert werden.');

          addChangeLog('Einkommen', `${person.name}: ${mode === 'once' ? 'Auszahlung für ' + formatMonthLabel(currentMonth) + ' auf ' + euro(newNet) + (payrollDeduction > 0 ? ` gesetzt; Abtretung ${euro(payrollDeduction)} ergänzt (Plan-Netto ${euro(storedNet)}).` : ' gesetzt.') : 'Grundlohn / Planwert ab ' + formatMonthLabel(currentMonth) + ' auf ' + euro(newNet) + ' gesetzt.'}`);
          syncPersonIncomeReceivedAmount(person, currentMonth);
          syncIncomeBasedSharedTopUps(currentMonth);
          saveState();
          close();
          render();
        }
      }
    ]);
  }

  function generateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 10)}`;
  }
  
  // Kleine Versionsanzeige oben aktualisieren. Wenn per Neu-Laden ein Refresh-Parameter gesetzt wurde,
  // wird kurz "Update geladen" gezeigt.
  const versionChip = document.getElementById('versionChip');
  if (versionChip) {
    const params = new URLSearchParams(window.location.search);
    if (params.has('refresh')) {
      versionChip.textContent = VERSION_UPDATE_TEXT;
      setTimeout(() => {
        versionChip.textContent = VERSION_READY_TEXT;
      }, 2500);
    } else {
      versionChip.textContent = VERSION_READY_TEXT;
    }
  }


  // Zusätzlicher Schutz auf Mac/Safari/iPhone: Wenn der Browser Tabs einfriert,
  // die App minimiert oder die Seite neu lädt, wird der aktuelle Zustand vorher
  // noch einmal in mehreren lokalen Speicher-Schlüsseln gesichert.
  window.addEventListener('beforeunload', () => saveState());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveState();
  });
  window.addEventListener('pagehide', () => saveState());

  if (syncIncomeBasedSharedTopUps(actualMonthKey, 36)) saveState();

  updateSaveStatus();
  // Starte das Rendering
  render();
  automaticBrowserBackupInitialized = true;
  Promise.all([
    reconcileAutomaticBrowserBackups(),
    reconcileExternalBackupConnection()
  ]).then(([automaticChanged, externalChanged]) => {
    if ((automaticChanged || externalChanged) && (currentSection === 'save' || currentSection === 'overview' || currentSection === 'monthstart')) render();
  });
})();
