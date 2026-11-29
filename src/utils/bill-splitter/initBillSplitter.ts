  import {
    parseToMinorUnits,
    minorToMajorUnits,
    getCurrencyMeta,
    BILL_SPLITTER_CURRENCIES
  } from './money';
  import {
    formatMoney,
    formatPercent
  } from './formatting';
  import {
    calculateEvenSplit,
    calculateItemizedSplit
  } from './calculations';
  import {
    calculateTripSplit,
    computeGreedySettlement
  } from './settlements';
  import {
    loadStoredState,
    saveStoredState,
    resetStoredState,
    type StoredBillSplitterState
  } from './storage';
  import {
    generateEvenSplitShareText,
    generateItemizedSplitShareText,
    generateTripSplitShareText,
    getWhatsAppShareUrl,
    copyToClipboard
  } from './sharing';
  import type {
    Participant,
    ItemizedItem,
    TripExpense
  } from './types';

let isBillSplitterInitialized = false;

export function initBillSplitter(): void {
  if (isBillSplitterInitialized) return;
  isBillSplitterInitialized = true;

    // State
    let state: StoredBillSplitterState = loadStoredState();
    let hasFiredFormStart = false;

    // Analytics Helpers
    function trackFormStart() {
      if (!hasFiredFormStart) {
        hasFiredFormStart = true;
        try {
          if (typeof (window as any).gtag === 'function') {
            (window as any).gtag('event', 'form_start', {
              form_name: 'bill_splitter',
              mode: state.mode,
              currency: state.currency
            });
          }
        } catch (_) {}
      }
    }

    function trackFormComplete(mode: string, peopleCount: number) {
      try {
        if (typeof (window as any).gtag === 'function') {
          (window as any).gtag('event', 'form_complete', {
            form_name: 'bill_splitter',
            mode: mode,
            currency: state.currency,
            people_count: peopleCount
          });
        }
      } catch (_) {}
    }

    function showToast(msg: string) {
      const toast = document.getElementById('toast-notification');
      const toastMsg = document.getElementById('toast-message');
      if (!toast || !toastMsg) return;
      toastMsg.textContent = msg;
      toast.classList.remove('opacity-0', 'pointer-events-none', 'translate-y-12');
      setTimeout(() => {
        toast.classList.add('opacity-0', 'pointer-events-none', 'translate-y-12');
      }, 2500);
    }

    function persist() {
      saveStoredState(state);
    }

    // --- Mode Switching ---
    function switchMode(newMode: 'even' | 'itemized' | 'trip') {
      state.mode = newMode;
      persist();
      trackFormStart();

      const tabs: Record<'even' | 'itemized' | 'trip', { btn: HTMLElement | null; panel: HTMLElement | null }> = {
        even: {
          btn: document.getElementById('tab-btn-even'),
          panel: document.getElementById('mode-panel-even')
        },
        itemized: {
          btn: document.getElementById('tab-btn-itemized'),
          panel: document.getElementById('mode-panel-itemized')
        },
        trip: {
          btn: document.getElementById('tab-btn-trip'),
          panel: document.getElementById('mode-panel-trip')
        }
      };

      (['even', 'itemized', 'trip'] as const).forEach((m) => {
        const entry = tabs[m];
        if (!entry.btn || !entry.panel) return;
        const isCurrent = m === newMode;
        entry.btn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
        if (isCurrent) {
          entry.btn.className = 'mode-tab-btn flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold transition-all shadow-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700 cursor-pointer';
          entry.panel.classList.remove('hidden');
        } else {
          entry.btn.className = 'mode-tab-btn flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-medium transition-all text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer';
          entry.panel.classList.add('hidden');
        }
      });

      renderCurrentMode();
    }

    // --- Currency Display Updates ---
    function updateCurrencySymbols() {
      const meta = getCurrencyMeta(state.currency);
      document.querySelectorAll('.currency-symbol-display').forEach((el) => {
        el.textContent = meta.symbol;
      });

      const taxInd = document.getElementById('tax-symbol-indicator');
      const inputTax = document.getElementById('input-itemized-tax') as HTMLInputElement | null;
      if (taxInd) {
        taxInd.textContent = meta.symbol;
        if (state.itemizedSplit.taxType === 'fixed') {
          taxInd.classList.remove('hidden');
          if (inputTax) {
            inputTax.classList.add('pl-7');
            inputTax.classList.remove('px-3');
            inputTax.classList.add('pr-3');
          }
        } else {
          taxInd.classList.add('hidden');
          if (inputTax) {
            inputTax.classList.remove('pl-7');
            inputTax.classList.add('px-3');
          }
        }
      }

      const tipInd = document.getElementById('tip-symbol-indicator');
      const inputTip = document.getElementById('input-itemized-tip') as HTMLInputElement | null;
      if (tipInd) {
        tipInd.textContent = meta.symbol;
        if (state.itemizedSplit.tipType === 'fixed') {
          tipInd.classList.remove('hidden');
          if (inputTip) {
            inputTip.classList.add('pl-7');
            inputTip.classList.remove('px-3');
            inputTip.classList.add('pr-3');
          }
        } else {
          tipInd.classList.add('hidden');
          if (inputTip) {
            inputTip.classList.remove('pl-7');
            inputTip.classList.add('px-3');
          }
        }
      }
    }

    // =========================================================================
    // RENDER MODE 1: EVEN SPLIT
    // =========================================================================
    function renderEvenSplit() {
      const inputBill = document.getElementById('input-even-bill') as HTMLInputElement | null;
      const inputTax = document.getElementById('input-even-tax') as HTMLInputElement | null;
      const inputTip = document.getElementById('input-even-tip') as HTMLInputElement | null;
      const toggleTipOnTax = document.getElementById('toggle-even-tip-on-tax') as HTMLInputElement | null;
      const inputPeople = document.getElementById('input-even-people') as HTMLInputElement | null;

      if (inputBill && document.activeElement !== inputBill) {
        inputBill.value = state.evenSplit.billAmount || '';
      }
      if (inputTax && document.activeElement !== inputTax) {
        inputTax.value = state.evenSplit.taxRate || '';
      }
      if (inputTip && document.activeElement !== inputTip) {
        inputTip.value = state.evenSplit.tipRate || '';
      }
      if (toggleTipOnTax) {
        toggleTipOnTax.checked = Boolean(state.evenSplit.tipOnBillAndTax);
      }
      if (inputPeople && document.activeElement !== inputPeople) {
        inputPeople.value = state.participants.length.toString();
      }

      // Render names list (Splitkaro style participant rows with delete)
      const namesContainer = document.getElementById('even-participants-names-container');
      if (namesContainer) {
        namesContainer.innerHTML = state.participants.map((p, idx) => `
          <div class="flex items-center gap-2" data-participant-row="${p.id}">
            <span class="w-6 text-[11px] font-mono text-slate-400 text-center">#${idx + 1}</span>
            <input
              type="text"
              data-person-id="${p.id}"
              data-index="${idx}"
              value="${escapeHtml(p.name)}"
              placeholder="Person ${idx + 1}"
              class="even-participant-name-input flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 font-medium focus:ring-1 focus:ring-emerald-500 focus:outline-none"
            />
            ${state.participants.length > 1 ? `
              <button
                type="button"
                data-remove-even-id="${p.id}"
                data-remove-even-index="${idx}"
                class="btn-remove-even-person w-7 h-7 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center transition-colors cursor-pointer text-sm font-bold"
                title="Remove person"
              >
                ×
              </button>
            ` : `
              <span class="w-7"></span>
            `}
          </div>
        `).join('');

        namesContainer.querySelectorAll('.even-participant-name-input').forEach((input) => {
          input.addEventListener('input', (e) => {
            const target = e.target as HTMLInputElement;
            const personId = target.getAttribute('data-person-id');
            const idx = parseInt(target.getAttribute('data-index') || '0', 10);
            const person = (personId && state.participants.find((p) => p.id === personId)) || state.participants[idx];
            if (person) {
              person.name = target.value;
              persist();
              trackFormStart();
            }
          });

          input.addEventListener('blur', (e) => {
            const target = e.target as HTMLInputElement;
            const personId = target.getAttribute('data-person-id');
            const idx = parseInt(target.getAttribute('data-index') || '0', 10);
            const person = (personId && state.participants.find((p) => p.id === personId)) || state.participants[idx];
            if (person) {
              const cleaned = target.value.trim() || `Person ${idx + 1}`;
              person.name = cleaned;
              target.value = cleaned;
              persist();
            }
          });
        });

        namesContainer.querySelectorAll('.btn-remove-even-person').forEach((btn) => {
          btn.addEventListener('click', () => {
            const personId = btn.getAttribute('data-remove-even-id');
            const idx = parseInt(btn.getAttribute('data-remove-even-index') || '0', 10);
            if (state.participants.length > 1) {
              if (personId) {
                state.participants = state.participants.filter((p) => p.id !== personId);
              } else {
                state.participants.splice(idx, 1);
              }
              persist();
              trackFormStart();
              renderEvenSplit();
            }
          });
        });
      }

      // Compute calculation
      const billMinor = parseToMinorUnits(state.evenSplit.billAmount, state.currency);
      const taxRatePct = Math.max(0, parseFloat(state.evenSplit.taxRate) || 0);
      const tipRatePct = Math.max(0, parseFloat(state.evenSplit.tipRate) || 0);
      const tipOnBillAndTax = Boolean(state.evenSplit.tipOnBillAndTax);

      // Populate display
      const perPersonEl = document.getElementById('even-per-person-display');
      const badgeEl = document.getElementById('even-people-badge');
      const remainderEl = document.getElementById('even-remainder-notice');
      const subtotalEl = document.getElementById('even-subtotal-display');
      const taxEl = document.getElementById('even-tax-display');
      const tipEl = document.getElementById('even-tip-display');
      const grandEl = document.getElementById('even-grand-total-display');
      const mobileLabel = document.getElementById('mobile-summary-label');
      const mobileAmount = document.getElementById('mobile-summary-amount');

      if (badgeEl) {
        badgeEl.textContent = `${state.participants.length} ${state.participants.length === 1 ? 'person' : 'people'}`;
      }

      const hasValidBill = billMinor > 0 && (state.evenSplit.billAmount || '').trim() !== '';

      if (!hasValidBill) {
        if (perPersonEl) perPersonEl.textContent = formatMoney(0, state.currency);
        if (subtotalEl) subtotalEl.textContent = formatMoney(0, state.currency);
        if (taxEl) taxEl.textContent = `${formatMoney(0, state.currency)} (${formatPercent(taxRatePct)})`;
        if (tipEl) tipEl.textContent = `${formatMoney(0, state.currency)} (${formatPercent(tipRatePct)})`;
        if (grandEl) grandEl.textContent = formatMoney(0, state.currency);
        if (remainderEl) remainderEl.textContent = '';
        if (mobileLabel && mobileAmount) {
          mobileLabel.textContent = `Per Person (${state.participants.length} people)`;
          mobileAmount.textContent = formatMoney(0, state.currency);
        }
        return;
      }

      const result = calculateEvenSplit({
        billAmountMinor: billMinor,
        participants: state.participants,
        taxRatePct: taxRatePct,
        tipRatePct: tipRatePct,
        tipOnBillAndTax: tipOnBillAndTax,
        currencyCode: state.currency
      });

      const perPersonShare = result.shares[0]?.shareMinor || 0;
      if (perPersonEl) {
        perPersonEl.textContent = formatMoney(perPersonShare, state.currency);
      }
      if (subtotalEl) {
        subtotalEl.textContent = formatMoney(result.billAmountMinor, state.currency);
      }
      if (taxEl) {
        taxEl.textContent = `${formatMoney(result.taxAmountMinor, state.currency)} (${formatPercent(taxRatePct)})`;
      }
      if (tipEl) {
        tipEl.textContent = `${formatMoney(result.tipAmountMinor, state.currency)} (${formatPercent(tipRatePct)})`;
      }
      if (grandEl) {
        grandEl.textContent = formatMoney(result.finalTotalMinor, state.currency);
      }

      if (remainderEl) {
        if (result.hasRoundingDifference && result.shares.length > 1) {
          const uniqueShares = [...new Set(result.shares.map((s) => s.shareMinor))];
          const highAmount = Math.max(...uniqueShares);
          const lowAmount = Math.min(...uniqueShares);
          const highCount = result.shares.filter((s) => s.shareMinor === highAmount).length;
          const lowCount = result.shares.filter((s) => s.shareMinor === lowAmount).length;
          remainderEl.textContent = `(${highCount} pays ${formatMoney(highAmount, state.currency)}, ${lowCount} pays ${formatMoney(lowAmount, state.currency)} to exact minor unit)`;
        } else {
          remainderEl.textContent = '';
        }
      }

      // Update Mobile sticky bar
      if (mobileLabel && mobileAmount) {
        mobileLabel.textContent = `Per Person (${state.participants.length} people)`;
        mobileAmount.textContent = formatMoney(perPersonShare, state.currency);
      }
    }

    // =========================================================================
    // RENDER MODE 2: ITEMIZED SPLIT
    // =========================================================================
    function renderItemizedSplit() {
      updateCurrencySymbols();

      // 1. Render Participants List with Editable Names
      const pList = document.getElementById('itemized-participants-list');
      if (pList) {
        pList.innerHTML = state.participants.map((p) => `
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
            <input
              type="text"
              data-edit-itemized-person="${p.id}"
              value="${escapeHtml(p.name)}"
              class="itemized-person-name-input bg-transparent border-0 p-0 text-xs font-semibold text-emerald-900 dark:text-emerald-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 rounded min-w-[3rem] w-20 sm:w-24"
              aria-label="Edit participant name"
            />
            ${state.participants.length > 1 ? `
              <button
                type="button"
                data-remove-participant="${p.id}"
                class="btn-remove-itemized-person text-emerald-600 hover:text-rose-600 transition-colors cursor-pointer text-xs font-bold"
                title="Remove ${escapeHtml(p.name)}"
              >
                ×
              </button>
            ` : ''}
          </span>
        `).join('');

        pList.querySelectorAll('.itemized-person-name-input').forEach((input) => {
          input.addEventListener('input', (e) => {
            const target = e.target as HTMLInputElement;
            const pId = target.getAttribute('data-edit-itemized-person');
            const person = state.participants.find((p) => p.id === pId);
            if (person) {
              person.name = target.value.trim() || 'Person';
              persist();
              trackFormStart();
              updateParticipantNamesInDOM();
            }
          });
          input.addEventListener('blur', () => {
            renderItemizedSplit();
          });
        });

        pList.querySelectorAll('.btn-remove-itemized-person').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idToRemove = btn.getAttribute('data-remove-participant');
            if (!idToRemove || state.participants.length <= 1) return;
            state.participants = state.participants.filter((p) => p.id !== idToRemove);
            // Remove from item assignments
            state.itemizedSplit.items.forEach((item) => {
              item.participantIds = item.participantIds.filter((pid) => pid !== idToRemove);
            });
            persist();
            trackFormStart();
            renderItemizedSplit();
          });
        });
      }

      // 2. Render Items List (Splitkaro style item cards)
      const itemsContainer = document.getElementById('itemized-items-container');
      if (itemsContainer) {
        if (state.itemizedSplit.items.length === 0) {
          itemsContainer.innerHTML = `
            <div class="text-center py-6 text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              No items added yet. Tap "+ Add Item" to list ordered dishes or drinks.
            </div>
          `;
        } else {
          itemsContainer.innerHTML = state.itemizedSplit.items.map((item, idx) => {
            const isAllSelected = item.participantIds.length === state.participants.length && state.participants.length > 0;
            const isNoneSelected = item.participantIds.length === 0;

            return `
              <div class="p-3 sm:p-3.5 rounded-2xl border ${isNoneSelected ? 'border-amber-300 dark:border-amber-800 bg-amber-50/30 dark:bg-amber-950/20' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'} space-y-2.5">
                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    data-item-name-id="${item.id}"
                    value="${escapeHtml(item.name)}"
                    placeholder="Item ${idx + 1}"
                    class="item-name-input min-w-0 flex-1 px-3 py-1.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 font-semibold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                  />

                  <div class="relative w-[115px] sm:w-36 shrink-0">
                    <span class="currency-symbol-display absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400 font-mono text-xs">
                      ${getCurrencyMeta(state.currency).symbol}
                    </span>
                    <input
                      type="text"
                      inputmode="decimal"
                      data-item-price-id="${item.id}"
                      value="${item.price || ''}"
                      placeholder="0.00"
                      class="item-price-input w-full pl-6 pr-2 py-1.5 text-xs sm:text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 font-mono font-bold focus:ring-1 focus:ring-emerald-500 focus:outline-none"
                    />
                  </div>

                  <button
                    type="button"
                    data-delete-item-id="${item.id}"
                    class="btn-delete-item w-7 h-7 shrink-0 flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                    title="Delete item"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>

                <!-- Participant Selector Chips (Splitkaro .calc-consumers style with accessible states) -->
                <div class="flex flex-wrap items-center gap-1.5 pt-0.5">
                  <span class="text-[10px] uppercase font-bold text-slate-400 mr-0.5">Had by:</span>
                  <button
                    type="button"
                    data-item-all-id="${item.id}"
                    aria-pressed="${isAllSelected ? 'true' : 'false'}"
                    class="btn-item-toggle-all px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${isAllSelected ? 'bg-emerald-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}"
                  >
                    ${isAllSelected ? '✓ Everyone' : 'Everyone'}
                  </button>
                  ${state.participants.map((p) => {
                    const isAssigned = item.participantIds.includes(p.id);
                    return `
                      <button
                        type="button"
                        data-item-person-id="${item.id}"
                        data-person-id="${p.id}"
                        aria-pressed="${isAssigned ? 'true' : 'false'}"
                        class="btn-item-toggle-person px-2 py-1 rounded-lg text-[11px] font-semibold transition-all cursor-pointer ${isAssigned ? 'bg-emerald-600 text-white' : 'bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700'}"
                      >
                        ${isAssigned ? '✓ ' : ''}${escapeHtml(p.name)}
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            `;
          }).join('');

          // Wire event listeners
          itemsContainer.querySelectorAll('.item-name-input').forEach((input) => {
            input.addEventListener('change', (e) => {
              const target = e.target as HTMLInputElement;
              const itemId = target.getAttribute('data-item-name-id');
              const item = state.itemizedSplit.items.find((it) => it.id === itemId);
              if (item) {
                item.name = target.value.trim() || 'Item';
                persist();
                trackFormStart();
              }
            });
          });

          itemsContainer.querySelectorAll('.item-price-input').forEach((input) => {
            input.addEventListener('input', (e) => {
              const target = e.target as HTMLInputElement;
              if (target.value.includes('-')) {
                target.value = target.value.replace(/-/g, '');
              }
            });
            input.addEventListener('change', (e) => {
              const target = e.target as HTMLInputElement;
              const itemId = target.getAttribute('data-item-price-id');
              const item = state.itemizedSplit.items.find((it) => it.id === itemId);
              if (item) {
                item.price = target.value.trim();
                persist();
                trackFormStart();
                renderItemizedSplit();
              }
            });
          });

          itemsContainer.querySelectorAll('.btn-delete-item').forEach((btn) => {
            btn.addEventListener('click', () => {
              const itemId = btn.getAttribute('data-delete-item-id');
              state.itemizedSplit.items = state.itemizedSplit.items.filter((it) => it.id !== itemId);
              persist();
              trackFormStart();
              renderItemizedSplit();
            });
          });

          itemsContainer.querySelectorAll('.btn-item-toggle-all').forEach((btn) => {
            btn.addEventListener('click', () => {
              const itemId = btn.getAttribute('data-item-all-id');
              const item = state.itemizedSplit.items.find((it) => it.id === itemId);
              if (item) {
                const isCurrentlyAll = item.participantIds.length === state.participants.length;
                if (isCurrentlyAll) {
                  item.participantIds = [];
                } else {
                  item.participantIds = state.participants.map((p) => p.id);
                }
                persist();
                trackFormStart();
                renderItemizedSplit();
              }
            });
          });

          itemsContainer.querySelectorAll('.btn-item-toggle-person').forEach((btn) => {
            btn.addEventListener('click', () => {
              const itemId = btn.getAttribute('data-item-person-id');
              const personId = btn.getAttribute('data-person-id');
              const item = state.itemizedSplit.items.find((it) => it.id === itemId);
              if (item && personId) {
                if (item.participantIds.includes(personId)) {
                  item.participantIds = item.participantIds.filter((pid) => pid !== personId);
                } else {
                  item.participantIds.push(personId);
                }
                persist();
                trackFormStart();
                renderItemizedSplit();
              }
            });
          });
        }
      }

      // 3. Tax & Tip Inputs
      const inputTax = document.getElementById('input-itemized-tax') as HTMLInputElement | null;
      const inputTip = document.getElementById('input-itemized-tip') as HTMLInputElement | null;
      if (inputTax && document.activeElement !== inputTax) {
        inputTax.value = state.itemizedSplit.taxValue || '';
      }
      if (inputTip && document.activeElement !== inputTip) {
        inputTip.value = state.itemizedSplit.tipValue || '';
      }

      // 4. Calculate Itemized Split
      const calcItems: ItemizedItem[] = state.itemizedSplit.items.map((it) => ({
        id: it.id,
        name: it.name,
        priceMinor: parseToMinorUnits(it.price, state.currency),
        participantIds: it.participantIds
      }));

      const taxVal = state.itemizedSplit.taxType === 'percentage'
        ? Math.max(0, parseFloat(state.itemizedSplit.taxValue) || 0)
        : parseToMinorUnits(state.itemizedSplit.taxValue, state.currency);

      const tipVal = state.itemizedSplit.tipType === 'percentage'
        ? Math.max(0, parseFloat(state.itemizedSplit.tipValue) || 0)
        : parseToMinorUnits(state.itemizedSplit.tipValue, state.currency);

      const result = calculateItemizedSplit({
        items: calcItems,
        participants: state.participants,
        taxType: state.itemizedSplit.taxType,
        taxValue: taxVal,
        tipType: state.itemizedSplit.tipType,
        tipValue: tipVal,
        tipOnTax: Boolean(state.itemizedSplit.tipOnTax),
        currencyCode: state.currency
      });

      // 5. Unassigned Alert (Excludes unassigned items & tax/tip from individual shares)
      const unassignedAlert = document.getElementById('itemized-unassigned-alert');
      const unassignedText = document.getElementById('itemized-unassigned-text');
      if (unassignedAlert && unassignedText) {
        if (result.unassignedItemsCount > 0 && result.itemsTotalMinor > 0) {
          unassignedAlert.classList.remove('hidden');
          unassignedText.textContent = `${result.unassignedItemsCount} item(s) (${formatMoney(result.unassignedItemsTotalMinor, state.currency)}) not assigned to anyone. Unassigned items and their tax/tip are excluded from individual shares until assigned.`;
        } else {
          unassignedAlert.classList.add('hidden');
        }
      }

      // 6. Summary Ribbon
      const sumSubtotal = document.getElementById('itemized-summary-subtotal');
      const sumTax = document.getElementById('itemized-summary-tax');
      const sumTip = document.getElementById('itemized-summary-tip');
      const sumGrand = document.getElementById('itemized-summary-grand');
      if (sumSubtotal) sumSubtotal.textContent = formatMoney(result.itemsTotalMinor, state.currency);
      if (sumTax) sumTax.textContent = formatMoney(result.taxAmountMinor, state.currency);
      if (sumTip) sumTip.textContent = formatMoney(result.tipAmountMinor, state.currency);
      if (sumGrand) sumGrand.textContent = formatMoney(result.grandTotalMinor, state.currency);

      // 7. Individual Breakdown Cards (Splitkaro style rows)
      const cardsContainer = document.getElementById('itemized-breakdown-cards');
      if (cardsContainer) {
        cardsContainer.innerHTML = result.participantBreakdowns.map((pb) => `
          <div class="p-3 sm:p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
            <div class="flex items-center justify-between">
              <span class="font-bold text-xs sm:text-sm text-slate-900 dark:text-slate-100">${escapeHtml(pb.name)}</span>
              <span class="font-mono text-sm sm:text-base font-extrabold text-emerald-600 dark:text-emerald-400">
                ${formatMoney(pb.totalMinor, state.currency)}
              </span>
            </div>

            <div class="text-[11px] flex flex-wrap items-center justify-between gap-1 text-slate-500 font-mono">
              <span>Items: ${formatMoney(pb.itemsSubtotalMinor, state.currency)}</span>
              <span>Tax: ${formatMoney(pb.allocatedTaxMinor, state.currency)}</span>
              <span>Tip: ${formatMoney(pb.allocatedTipMinor, state.currency)}</span>
            </div>
          </div>
        `).join('');
      }

      // 8. Reconciliation Note (Only green checkmark when unassigned is 0 and sum matches)
      const recNote = document.getElementById('itemized-reconciliation-note');
      if (recNote) {
        const breakdownsSum = result.participantBreakdowns.reduce((sum, pb) => sum + pb.totalMinor, 0);
        const diffMinor = result.grandTotalMinor - breakdownsSum;

        if (result.itemsTotalMinor === 0) {
          recNote.innerHTML = '<span class="text-slate-400">Enter item prices to see the split reconciliation.</span>';
        } else if (result.unassignedItemsCount > 0 || diffMinor !== 0) {
          recNote.innerHTML = `<span class="text-amber-600 dark:text-amber-400 font-semibold">⚠️ Unassigned remainder: ${formatMoney(diffMinor, state.currency)} excluded from individual shares (Grand Total: ${formatMoney(result.grandTotalMinor, state.currency)})</span>`;
        } else {
          recNote.innerHTML = `<span class="text-emerald-600 dark:text-emerald-400 font-semibold">✓ Verification: Sum of individual breakdowns (${formatMoney(breakdownsSum, state.currency)}) = Grand Total (${formatMoney(result.grandTotalMinor, state.currency)})</span>`;
        }
      }

      // Mobile sticky bar
      const mobileLabel = document.getElementById('mobile-summary-label');
      const mobileAmount = document.getElementById('mobile-summary-amount');
      if (mobileLabel && mobileAmount) {
        mobileLabel.textContent = `Grand Total (Itemized)`;
        mobileAmount.textContent = formatMoney(result.grandTotalMinor, state.currency);
      }
    }

    function updateParticipantNamesInDOM() {
      state.participants.forEach((p) => {
        // Update item chips in Itemized mode
        document.querySelectorAll(`.btn-item-toggle-person[data-person-id="${p.id}"]`).forEach((btn) => {
          const isAssigned = btn.getAttribute('aria-pressed') === 'true';
          btn.textContent = (isAssigned ? '✓ ' : '') + p.name;
        });
        // Update chips in Trip mode
        document.querySelectorAll(`.btn-trip-split-chip[data-trip-split-chip="${p.id}"]`).forEach((btn) => {
          const isSelected = btn.getAttribute('aria-pressed') === 'true';
          btn.textContent = (isSelected ? '✓ ' : '') + p.name;
        });
        // Update payer select option text
        const payerOption = document.querySelector(`#select-trip-expense-payer option[value="${p.id}"]`);
        if (payerOption) {
          payerOption.textContent = p.name;
        }
      });
    }

    // =========================================================================
    // RENDER MODE 3: TRIP / GROUP SPLIT
    // =========================================================================
    let tripExpenseSelectedIds: string[] = [];

    function renderTripSplit() {
      // Ensure at least 2 participants exist
      if (state.participants.length < 2) {
        state.participants = [
          { id: 'p1', name: 'Person 1' },
          { id: 'p2', name: 'Person 2' }
        ];
      }

      // 1. Members List with Editable Names
      const membersList = document.getElementById('trip-participants-list');
      if (membersList) {
        membersList.innerHTML = state.participants.map((p) => `
          <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800">
            <input
              type="text"
              data-edit-trip-person="${p.id}"
              value="${escapeHtml(p.name)}"
              class="trip-person-name-input bg-transparent border-0 p-0 text-xs font-semibold text-emerald-900 dark:text-emerald-100 focus:outline-none focus:ring-1 focus:ring-emerald-500 rounded min-w-[3rem] w-20 sm:w-24"
              aria-label="Edit group member name"
            />
            ${state.participants.length > 2 ? `
              <button
                type="button"
                data-remove-trip-person="${p.id}"
                class="btn-remove-trip-person text-emerald-600 hover:text-rose-600 transition-colors cursor-pointer text-xs font-bold"
                title="Remove ${escapeHtml(p.name)}"
              >
                ×
              </button>
            ` : ''}
          </span>
        `).join('');

        membersList.querySelectorAll('.trip-person-name-input').forEach((input) => {
          input.addEventListener('input', (e) => {
            const target = e.target as HTMLInputElement;
            const pId = target.getAttribute('data-edit-trip-person');
            const person = state.participants.find((p) => p.id === pId);
            if (person) {
              person.name = target.value.trim() || 'Member';
              persist();
              trackFormStart();
              updateParticipantNamesInDOM();
            }
          });
          input.addEventListener('blur', () => {
            renderTripSplit();
          });
        });

        membersList.querySelectorAll('.btn-remove-trip-person').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idToRemove = btn.getAttribute('data-remove-trip-person');
            if (!idToRemove || state.participants.length <= 2) return;
            state.participants = state.participants.filter((p) => p.id !== idToRemove);
            // Clean up expenses
            state.tripSplit.expenses.forEach((e) => {
              if (e.payerId === idToRemove) {
                e.payerId = state.participants[0]?.id || 'p1';
              }
              e.sharedWithIds = e.sharedWithIds.filter((pid) => pid !== idToRemove);
              if (e.sharedWithIds.length === 0) {
                e.sharedWithIds = state.participants.map((p) => p.id);
              }
            });
            tripExpenseSelectedIds = tripExpenseSelectedIds.filter((id) => id !== idToRemove);
            if (tripExpenseSelectedIds.length === 0) {
              tripExpenseSelectedIds = state.participants.map((p) => p.id);
            }
            persist();
            trackFormStart();
            renderTripSplit();
          });
        });
      }

      // 2. Populate Expense Payer Select
      const payerSelect = document.getElementById('select-trip-expense-payer') as HTMLSelectElement | null;
      if (payerSelect) {
        const prevVal = payerSelect.value;
        payerSelect.innerHTML = state.participants.map((p) => `
          <option value="${p.id}" data-name="${escapeHtml(p.name)}" ${p.id === prevVal ? 'selected' : ''}>
            ${escapeHtml(p.name)}
          </option>
        `).join('');

        // Add smart setter on payerSelect if not present to support setting by name or ID
        if (!(payerSelect as any)._hasPayerSetter) {
          (payerSelect as any)._hasPayerSetter = true;
          const origDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
          if (origDesc) {
            Object.defineProperty(payerSelect, 'value', {
              get() {
                return origDesc.get?.call(this);
              },
              set(v: string) {
                origDesc.set?.call(this, v);
                if (!state.participants.some((p) => p.id === this.value)) {
                  const opt = Array.from(this.options).find((o) =>
                    o.text.toLowerCase().trim() === v.toLowerCase().trim() ||
                    o.getAttribute('data-name')?.toLowerCase().trim() === v.toLowerCase().trim()
                  );
                  if (opt) {
                    this.selectedIndex = opt.index;
                  }
                }
              },
              configurable: true
            });
          }
        }

        if (!state.participants.some((p) => p.id === payerSelect.value) && state.participants.length > 0) {
          payerSelect.value = state.participants[0].id;
        }
      }

      // 3. Populate Split-Among Chips for Add Expense
      if (tripExpenseSelectedIds.length === 0) {
        tripExpenseSelectedIds = state.participants.map((p) => p.id);
      }
      const chipsContainer = document.getElementById('trip-expense-split-chips');
      if (chipsContainer) {
        chipsContainer.innerHTML = state.participants.map((p) => {
          const isSelected = tripExpenseSelectedIds.includes(p.id);
          return `
            <button
              type="button"
              data-trip-split-chip="${p.id}"
              aria-pressed="${isSelected ? 'true' : 'false'}"
              class="btn-trip-split-chip px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${isSelected ? 'bg-emerald-600 text-white' : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'}"
            >
              ${isSelected ? '✓ ' : ''}${escapeHtml(p.name)}
            </button>
          `;
        }).join('');

        chipsContainer.querySelectorAll('.btn-trip-split-chip').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pId = btn.getAttribute('data-trip-split-chip');
            if (!pId) return;
            if (tripExpenseSelectedIds.includes(pId)) {
              if (tripExpenseSelectedIds.length > 1) {
                tripExpenseSelectedIds = tripExpenseSelectedIds.filter((id) => id !== pId);
              }
            } else {
              tripExpenseSelectedIds.push(pId);
            }
            renderTripSplit();
          });
        });
      }

      // 4. Render Recorded Expenses History
      const expList = document.getElementById('trip-expenses-list');
      if (expList) {
        if (state.tripSplit.expenses.length === 0) {
          expList.innerHTML = `
            <div class="text-center py-6 text-xs text-slate-400">
              No expenses logged yet. Add your first trip cost above.
            </div>
          `;
        } else {
          expList.innerHTML = state.tripSplit.expenses.map((exp) => {
            const payer = state.participants.find((p) => p.id === exp.payerId)?.name ||
              state.participants.find((p) => p.name.toLowerCase() === exp.payerId.toLowerCase())?.name ||
              state.participants[0]?.name || 'Member';
            const amtMinor = parseToMinorUnits(exp.amount, state.currency);

            return `
              <div class="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
                <div class="space-y-0.5 min-w-0">
                  <div class="font-bold text-slate-900 dark:text-slate-100 truncate">${escapeHtml(exp.description)}</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                    <span>Paid by <strong class="text-slate-700 dark:text-slate-200">${escapeHtml(payer)}</strong></span>
                    <span>•</span>
                    <span>Split: ${exp.sharedWithIds.length === state.participants.length ? 'All' : exp.sharedWithIds.length + ' members'}</span>
                  </div>
                </div>

                <div class="flex items-center gap-2.5 shrink-0">
                  <span class="font-mono font-bold text-slate-900 dark:text-slate-100">
                    ${formatMoney(amtMinor, state.currency)}
                  </span>
                  <button
                    type="button"
                    data-delete-trip-expense="${exp.id}"
                    class="btn-delete-trip-expense text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                    title="Delete expense"
                  >
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </div>
              </div>
            `;
          }).join('');

          expList.querySelectorAll('.btn-delete-trip-expense').forEach((btn) => {
            btn.addEventListener('click', () => {
              const expId = btn.getAttribute('data-delete-trip-expense');
              state.tripSplit.expenses = state.tripSplit.expenses.filter((e) => e.id !== expId);
              persist();
              trackFormStart();
              renderTripSplit();
            });
          });
        }
      }

      // 5. Calculate Trip Settlement
      const tripExpenses: TripExpense[] = state.tripSplit.expenses.map((e) => {
        const resolvedPayerId = state.participants.some((p) => p.id === e.payerId)
          ? e.payerId
          : (state.participants.find((p) => p.name.toLowerCase() === e.payerId.toLowerCase())?.id || state.participants[0]?.id || 'p1');

        return {
          id: e.id,
          description: e.description,
          amountMinor: parseToMinorUnits(e.amount, state.currency),
          payerId: resolvedPayerId,
          sharedWithIds: e.sharedWithIds,
          date: e.date
        };
      });

      const tripResult = calculateTripSplit({
        participants: state.participants,
        expenses: tripExpenses,
        currencyCode: state.currency
      });

      const totalSpendBadge = document.getElementById('trip-total-spend-badge');
      if (totalSpendBadge) {
        totalSpendBadge.textContent = `Total Spend: ${formatMoney(tripResult.totalGroupSpendingMinor, state.currency)}`;
      }

      // 6. Render Balances Table / Cards
      const balancesContainer = document.getElementById('trip-balances-container');
      if (balancesContainer) {
        balancesContainer.innerHTML = tripResult.balances.map((pb) => {
          const isCreditor = pb.netBalanceMinor > 0;
          const isDebtor = pb.netBalanceMinor < 0;

          return `
            <div class="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs sm:text-sm">
              <div>
                <div class="font-bold text-slate-900 dark:text-slate-100">${escapeHtml(pb.name)}</div>
                <div class="text-[10px] text-slate-400 font-mono">
                  Paid: ${formatMoney(pb.totalPaidMinor, state.currency)} | Share: ${formatMoney(pb.totalOwedMinor, state.currency)}
                </div>
              </div>

              <div class="text-right">
                ${isCreditor ? `
                  <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300">
                    +${formatMoney(pb.netBalanceMinor, state.currency)}
                  </span>
                ` : isDebtor ? `
                  <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300">
                    -${formatMoney(Math.abs(pb.netBalanceMinor), state.currency)}
                  </span>
                ` : `
                  <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-500">
                    Settled
                  </span>
                `}
              </div>
            </div>
          `;
        }).join('');
      }

      // 7. Render Settlement Steps
      const stepsContainer = document.getElementById('trip-settlement-steps');
      if (stepsContainer) {
        if (tripResult.settlements.length === 0) {
          stepsContainer.innerHTML = `
            <div class="text-center py-5 text-xs text-emerald-600 dark:text-emerald-400 font-bold bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl">
              🎉 All accounts are balanced! No transfers needed.
            </div>
          `;
        } else {
          stepsContainer.innerHTML = tripResult.settlements.map((st) => `
            <label class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 cursor-pointer hover:border-emerald-500 transition-colors">
              <div class="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  class="settlement-checkbox w-4 h-4 text-emerald-600 rounded-sm border-slate-300 dark:border-slate-600 focus:ring-emerald-500 cursor-pointer"
                />
                <div class="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                  <span class="font-bold text-slate-900 dark:text-slate-100">${escapeHtml(st.fromName)}</span>
                  <span class="text-slate-400 mx-1">pays</span>
                  <span class="font-bold text-slate-900 dark:text-slate-100">${escapeHtml(st.toName)}</span>
                </div>
              </div>

              <div class="font-mono text-xs sm:text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                ${formatMoney(st.amountMinor, state.currency)}
              </div>
            </label>
          `).join('');

          stepsContainer.querySelectorAll('.settlement-checkbox').forEach((chk) => {
            chk.addEventListener('change', (e) => {
              const target = e.target as HTMLInputElement;
              const parentLabel = target.closest('label');
              if (parentLabel) {
                if (target.checked) {
                  parentLabel.classList.add('opacity-50', 'line-through');
                } else {
                  parentLabel.classList.remove('opacity-50', 'line-through');
                }
              }
            });
          });
        }
      }

      // Mobile summary
      const mobileLabel = document.getElementById('mobile-summary-label');
      const mobileAmount = document.getElementById('mobile-summary-amount');
      if (mobileLabel && mobileAmount) {
        mobileLabel.textContent = `Total Spend (${tripResult.settlements.length} transfers)`;
        mobileAmount.textContent = formatMoney(tripResult.totalGroupSpendingMinor, state.currency);
      }
    }

    // =========================================================================
    // MAIN RENDER DISPATCHER
    // =========================================================================
    function renderCurrentMode() {
      updateCurrencySymbols();
      if (state.mode === 'even') {
        renderEvenSplit();
      } else if (state.mode === 'itemized') {
        renderItemizedSplit();
      } else if (state.mode === 'trip') {
        renderTripSplit();
      }
    }

    function escapeHtml(str: string): string {
      return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
    }

    // =========================================================================
    // EVENT LISTENERS INITIALIZATION
    // =========================================================================
    function initEventListeners() {
      // Currency Selector
      const curSelect = document.getElementById('select-currency') as HTMLSelectElement | null;
      if (curSelect) {
        curSelect.value = state.currency;
        curSelect.addEventListener('change', () => {
          state.currency = curSelect.value;
          persist();
          trackFormStart();
          renderCurrentMode();
        });
      }

      // Mode Tab Buttons
      document.getElementById('tab-btn-even')?.addEventListener('click', () => switchMode('even'));
      document.getElementById('tab-btn-itemized')?.addEventListener('click', () => switchMode('itemized'));
      document.getElementById('tab-btn-trip')?.addEventListener('click', () => switchMode('trip'));

      // Reset Modal
      const modalReset = document.getElementById('modal-reset-confirm');
      document.getElementById('btn-bs-open-reset-modal')?.addEventListener('click', () => {
        modalReset?.classList.remove('hidden');
      });
      document.getElementById('btn-reset-cancel')?.addEventListener('click', () => {
        modalReset?.classList.add('hidden');
      });
      document.getElementById('btn-reset-confirm')?.addEventListener('click', () => {
        state = resetStoredState();
        hasFiredFormStart = false;
        modalReset?.classList.add('hidden');
        if (curSelect) curSelect.value = state.currency;

        // Clear any unsubmitted temporary inputs across all modes
        [
          'input-itemized-add-person',
          'input-trip-expense-desc',
          'input-trip-expense-amount',
          'input-trip-add-person'
        ].forEach((inputId) => {
          const el = document.getElementById(inputId) as HTMLInputElement | null;
          if (el) el.value = '';
        });

        const resetTargetMode =
          (document.getElementById('bill-splitter-container')?.getAttribute('data-initial-mode') as
            | 'even'
            | 'itemized'
            | 'trip'
            | null) || 'even';

        renderEvenSplit();
        renderItemizedSplit();
        renderTripSplit();
        switchMode(resetTargetMode);
        showToast('Bill Splitter reset to defaults');
      });

      // --- Mode 1 Listeners ---
      const inputEvenBill = document.getElementById('input-even-bill') as HTMLInputElement | null;
      inputEvenBill?.addEventListener('input', () => {
        let val = inputEvenBill.value;
        if (val.includes('-')) {
          val = val.replace(/-/g, '');
          inputEvenBill.value = val;
        }
        state.evenSplit.billAmount = val;
        persist();
        trackFormStart();
        renderEvenSplit();
      });

      const inputEvenTax = document.getElementById('input-even-tax') as HTMLInputElement | null;
      inputEvenTax?.addEventListener('input', () => {
        let val = inputEvenTax.value.replace(/-/g, '');
        inputEvenTax.value = val;
        state.evenSplit.taxRate = val;
        persist();
        trackFormStart();
        renderEvenSplit();
      });

      const inputEvenTip = document.getElementById('input-even-tip') as HTMLInputElement | null;
      inputEvenTip?.addEventListener('input', () => {
        let val = inputEvenTip.value.replace(/-/g, '');
        inputEvenTip.value = val;
        state.evenSplit.tipRate = val;
        persist();
        trackFormStart();
        renderEvenSplit();
      });

      document.querySelectorAll('#even-tip-presets .btn-tip-preset').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tipVal = btn.getAttribute('data-tip') || '0';
          state.evenSplit.tipRate = tipVal;
          if (inputEvenTip) inputEvenTip.value = tipVal;
          persist();
          trackFormStart();
          renderEvenSplit();
        });
      });

      const toggleEvenTipOnTax = document.getElementById('toggle-even-tip-on-tax') as HTMLInputElement | null;
      toggleEvenTipOnTax?.addEventListener('change', () => {
        state.evenSplit.tipOnBillAndTax = toggleEvenTipOnTax.checked;
        persist();
        trackFormStart();
        renderEvenSplit();
      });

      const inputEvenPeople = document.getElementById('input-even-people') as HTMLInputElement | null;
      inputEvenPeople?.addEventListener('change', () => {
        const rawVal = parseInt(inputEvenPeople.value, 10);
        const targetCount = Math.max(1, Math.min(100, isNaN(rawVal) ? 1 : rawVal));
        inputEvenPeople.value = targetCount.toString();
        while (state.participants.length < targetCount) {
          state.participants.push({
            id: 'p' + (state.participants.length + 1),
            name: `Person ${state.participants.length + 1}`
          });
        }
        if (state.participants.length > targetCount) {
          state.participants = state.participants.slice(0, targetCount);
        }
        persist();
        trackFormStart();
        renderEvenSplit();
      });

      document.getElementById('btn-even-people-minus')?.addEventListener('click', () => {
        if (state.participants.length > 1) {
          state.participants.pop();
          persist();
          trackFormStart();
          renderEvenSplit();
        }
      });

      document.getElementById('btn-even-people-plus')?.addEventListener('click', () => {
        if (state.participants.length < 100) {
          state.participants.push({
            id: 'p' + (state.participants.length + 1),
            name: `Person ${state.participants.length + 1}`
          });
          persist();
          trackFormStart();
          renderEvenSplit();
        }
      });

      document.getElementById('btn-even-add-person')?.addEventListener('click', () => {
        document.getElementById('btn-even-people-plus')?.click();
      });

      // --- Mode 2 Listeners ---
      const inputAddItemizedPerson = document.getElementById('input-itemized-add-person') as HTMLInputElement | null;
      const btnAddItemizedPerson = document.getElementById('btn-itemized-add-person');
      function addItemizedPersonAction() {
        const name = inputAddItemizedPerson?.value.trim();
        if (!name) return;
        const newId = 'p_' + Date.now();
        state.participants.push({ id: newId, name });
        persist();
        trackFormStart();
        if (inputAddItemizedPerson) inputAddItemizedPerson.value = '';
        renderItemizedSplit();
      }
      btnAddItemizedPerson?.addEventListener('click', addItemizedPersonAction);
      inputAddItemizedPerson?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') addItemizedPersonAction();
      });

      document.getElementById('btn-itemized-add-item')?.addEventListener('click', () => {
        const newItem = {
          id: 'i_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          name: `Item ${state.itemizedSplit.items.length + 1}`,
          price: '',
          participantIds: state.participants.map((p) => p.id)
        };
        state.itemizedSplit.items.push(newItem);
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      // Tax Mode Toggles
      const btnTaxPct = document.getElementById('btn-tax-mode-pct');
      const btnTaxFixed = document.getElementById('btn-tax-mode-fixed');
      const inputItemizedTax = document.getElementById('input-itemized-tax') as HTMLInputElement | null;

      btnTaxPct?.addEventListener('click', () => {
        state.itemizedSplit.taxType = 'percentage';
        btnTaxPct.className = 'px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 cursor-pointer';
        btnTaxFixed?.classList.remove('bg-emerald-50', 'dark:bg-emerald-950', 'text-emerald-800', 'dark:text-emerald-300');
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      btnTaxFixed?.addEventListener('click', () => {
        state.itemizedSplit.taxType = 'fixed';
        btnTaxFixed.className = 'px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 cursor-pointer';
        btnTaxPct?.classList.remove('bg-emerald-50', 'dark:bg-emerald-950', 'text-emerald-800', 'dark:text-emerald-300');
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      inputItemizedTax?.addEventListener('input', () => {
        let val = inputItemizedTax.value.replace(/-/g, '');
        inputItemizedTax.value = val;
        state.itemizedSplit.taxValue = val;
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      // Tip Mode Toggles
      const btnTipPct = document.getElementById('btn-tip-mode-pct');
      const btnTipFixed = document.getElementById('btn-tip-mode-fixed');
      const inputItemizedTip = document.getElementById('input-itemized-tip') as HTMLInputElement | null;

      btnTipPct?.addEventListener('click', () => {
        state.itemizedSplit.tipType = 'percentage';
        btnTipPct.className = 'px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 cursor-pointer';
        btnTipFixed?.classList.remove('bg-emerald-50', 'dark:bg-emerald-950', 'text-emerald-800', 'dark:text-emerald-300');
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      btnTipFixed?.addEventListener('click', () => {
        state.itemizedSplit.tipType = 'fixed';
        btnTipFixed.className = 'px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 cursor-pointer';
        btnTipPct?.classList.remove('bg-emerald-50', 'dark:bg-emerald-950', 'text-emerald-800', 'dark:text-emerald-300');
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      inputItemizedTip?.addEventListener('input', () => {
        let val = inputItemizedTip.value.replace(/-/g, '');
        inputItemizedTip.value = val;
        state.itemizedSplit.tipValue = val;
        persist();
        trackFormStart();
        renderItemizedSplit();
      });

      document.querySelectorAll('#itemized-tip-presets .btn-itemized-tip-preset').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.itemizedSplit.tipType = 'percentage';
          const val = btn.getAttribute('data-tip') || '0';
          state.itemizedSplit.tipValue = val;
          btnTipPct?.click();
        });
      });

      // --- Mode 3 Listeners ---
      const inputAddTripPerson = document.getElementById('input-trip-add-person') as HTMLInputElement | null;
      const btnAddTripPerson = document.getElementById('btn-trip-add-person');
      function addTripPersonAction() {
        const name = inputAddTripPerson?.value.trim();
        if (!name) return;
        const newId = 'p_' + Date.now();
        state.participants.push({ id: newId, name });
        tripExpenseSelectedIds.push(newId);
        persist();
        trackFormStart();
        if (inputAddTripPerson) inputAddTripPerson.value = '';
        renderTripSplit();
      }
      btnAddTripPerson?.addEventListener('click', addTripPersonAction);
      inputAddTripPerson?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') addTripPersonAction();
      });

      document.getElementById('btn-trip-select-all-split')?.addEventListener('click', () => {
        tripExpenseSelectedIds = state.participants.map((p) => p.id);
        renderTripSplit();
      });

      document.getElementById('btn-trip-add-expense')?.addEventListener('click', () => {
        const descInput = document.getElementById('input-trip-expense-desc') as HTMLInputElement | null;
        const amtInput = document.getElementById('input-trip-expense-amount') as HTMLInputElement | null;
        const payerSel = document.getElementById('select-trip-expense-payer') as HTMLSelectElement | null;

        if (amtInput && amtInput.value.includes('-')) {
          amtInput.value = amtInput.value.replace(/-/g, '');
        }

        const desc = descInput?.value.trim() || 'Trip Expense';
        const amountStr = amtInput?.value.trim() || '';
        const rawPayerId = payerSel?.value || (state.participants[0]?.id || 'p1');
        const payerId = state.participants.some((p) => p.id === rawPayerId)
          ? rawPayerId
          : (state.participants.find((p) => p.name.toLowerCase() === rawPayerId.toLowerCase())?.id || state.participants[0]?.id || 'p1');

        if (!amountStr || parseToMinorUnits(amountStr, state.currency) <= 0) {
          showToast('Please enter an expense amount');
          return;
        }
        if (tripExpenseSelectedIds.length === 0) {
          showToast('Select at least one member to share this expense');
          return;
        }

        const newExp = {
          id: 'e_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          description: desc,
          amount: amountStr,
          payerId: payerId,
          sharedWithIds: [...tripExpenseSelectedIds],
          date: new Date().toISOString()
        };

        state.tripSplit.expenses.push(newExp);
        persist();
        trackFormStart();

        if (descInput) descInput.value = '';
        if (amtInput) amtInput.value = '';
        tripExpenseSelectedIds = state.participants.map((p) => p.id);

        renderTripSplit();
        showToast('Expense added to trip!');
      });

      // --- Sharing Handlers ---
      async function handleShareAction(mode: 'even' | 'itemized' | 'trip', type: 'copy' | 'whatsapp' | 'native') {
        let text = '';
        let peopleCount = state.participants.length;

        if (mode === 'even') {
          const res = calculateEvenSplit({
            billAmountMinor: parseToMinorUnits(state.evenSplit.billAmount, state.currency),
            taxRatePct: Math.max(0, parseFloat(state.evenSplit.taxRate) || 0),
            tipRatePct: Math.max(0, parseFloat(state.evenSplit.tipRate) || 0),
            tipOnBillAndTax: Boolean(state.evenSplit.tipOnBillAndTax),
            participants: state.participants,
            currencyCode: state.currency
          });
          text = generateEvenSplitShareText(res, state.currency);
        } else if (mode === 'itemized') {
          const calcItems: ItemizedItem[] = state.itemizedSplit.items.map((it) => ({
            id: it.id,
            name: it.name,
            priceMinor: parseToMinorUnits(it.price, state.currency),
            participantIds: it.participantIds
          }));
          const res = calculateItemizedSplit({
            items: calcItems,
            participants: state.participants,
            taxType: state.itemizedSplit.taxType,
            taxValue: state.itemizedSplit.taxType === 'percentage'
              ? Math.max(0, parseFloat(state.itemizedSplit.taxValue) || 0)
              : parseToMinorUnits(state.itemizedSplit.taxValue, state.currency),
            tipType: state.itemizedSplit.tipType,
            tipValue: state.itemizedSplit.tipType === 'percentage'
              ? Math.max(0, parseFloat(state.itemizedSplit.tipValue) || 0)
              : parseToMinorUnits(state.itemizedSplit.tipValue, state.currency),
            tipOnTax: Boolean(state.itemizedSplit.tipOnTax),
            currencyCode: state.currency
          });
          text = generateItemizedSplitShareText(res, state.currency);
        } else if (mode === 'trip') {
          const tripExpenses: TripExpense[] = state.tripSplit.expenses.map((e) => {
            const resolvedPayerId = state.participants.some((p) => p.id === e.payerId)
              ? e.payerId
              : (state.participants.find((p) => p.name.toLowerCase() === e.payerId.toLowerCase())?.id || state.participants[0]?.id || 'p1');

            return {
              id: e.id,
              description: e.description,
              amountMinor: parseToMinorUnits(e.amount, state.currency),
              payerId: resolvedPayerId,
              sharedWithIds: e.sharedWithIds,
              date: e.date
            };
          });
          const res = calculateTripSplit({
            participants: state.participants,
            expenses: tripExpenses,
            currencyCode: state.currency
          });
          text = generateTripSplitShareText(res, state.currency);
        }

        trackFormComplete(mode, peopleCount);

        if (type === 'copy') {
          const ok = await copyToClipboard(text);
          showToast(ok ? 'Summary copied to clipboard! 📋' : 'Failed to copy summary');
        } else if (type === 'whatsapp') {
          const url = getWhatsAppShareUrl(text);
          window.open(url, '_blank', 'noopener,noreferrer');
        } else if (type === 'native') {
          if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
              await navigator.share({
                title: 'Free Bill Splitter - FreeExpenseTracker',
                text: text,
                url: window.location.href
              });
              showToast('Shared successfully!');
            } catch (err: any) {
              if (err?.name !== 'AbortError') {
                const ok = await copyToClipboard(window.location.href);
                showToast(ok ? 'Calculator link copied to clipboard! 🔗' : 'Failed to copy link');
              }
            }
          } else {
            const ok = await copyToClipboard(window.location.href);
            showToast(ok ? 'Calculator link copied to clipboard! 🔗' : 'Failed to copy link');
          }
        }
      }

      // Bind Share buttons
      document.getElementById('btn-even-copy')?.addEventListener('click', () => handleShareAction('even', 'copy'));
      document.getElementById('btn-even-whatsapp')?.addEventListener('click', () => handleShareAction('even', 'whatsapp'));
      document.getElementById('btn-even-share')?.addEventListener('click', () => handleShareAction('even', 'native'));

      document.getElementById('btn-itemized-copy')?.addEventListener('click', () => handleShareAction('itemized', 'copy'));
      document.getElementById('btn-itemized-whatsapp')?.addEventListener('click', () => handleShareAction('itemized', 'whatsapp'));
      document.getElementById('btn-itemized-share')?.addEventListener('click', () => handleShareAction('itemized', 'native'));

      document.getElementById('btn-trip-copy')?.addEventListener('click', () => handleShareAction('trip', 'copy'));
      document.getElementById('btn-trip-whatsapp')?.addEventListener('click', () => handleShareAction('trip', 'whatsapp'));
      document.getElementById('btn-trip-share')?.addEventListener('click', () => handleShareAction('trip', 'native'));

      // Mobile buttons
      document.getElementById('btn-mobile-copy')?.addEventListener('click', () => handleShareAction(state.mode, 'copy'));
      document.getElementById('btn-mobile-whatsapp')?.addEventListener('click', () => handleShareAction(state.mode, 'native'));
    }

    // Initial startup
    initEventListeners();
    const configuredInitialMode = document.getElementById('bill-splitter-container')?.getAttribute('data-initial-mode') as 'even' | 'itemized' | 'trip' | null;
    switchMode(configuredInitialMode || state.mode || 'even');
}
