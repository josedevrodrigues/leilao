import {
  ITEM_EMOJIS,
  addItem,
  addPlayer,
  closeItemAuction,
  createInitialState,
  debitBid,
  getActiveItem,
  getEventSummary,
  getHighestBid,
  getItemById,
  getPlayerById,
  getPlayerTotalSpent,
  getPlayerTotalTopUps,
  getPlayerTransactions,
  getPlayerWonItems,
  loadState,
  pauseActiveItem,
  placeBid,
  refundBidDebit,
  removeItem,
  removePlayer,
  resetAuctionKeepPeople,
  saveState,
  setAuctioneer,
  setAutoDebitOnBid,
  setDefaultStartingBalance,
  startItemAuction,
  startNewGame,
  topUpPlayer,
  undoLastBid,
  updateItem,
  updatePlayerName,
} from './store.js';

import {
  escapeHtml,
  formatBRL,
  formatCurrencyInput,
  formatDateTime,
  formatTime,
  getInitials,
  parseBRLToCents,
} from './format.js';

// ---------- App State & Ephemeral UI State ----------

let state = loadState();

const ui = {
  tab: 'pregao', // 'pregao' | 'itens' | 'jogadores' | 'resumo'
  selectedBidderId: null,
  bidAmountCents: 0,
  lastActiveItemId: null,
  lastHighestBidId: null,
  itemFilter: 'all', // 'all' | 'pending' | 'sold'
  newItemEmoji: '🎁',
  expandedPlayers: new Set(),
  deferredInstallPrompt: null,
};

// ---------- DOM References ----------

const els = {
  main: document.getElementById('main-content'),
  bottomNav: document.getElementById('bottom-nav'),
  auctioneerChip: document.getElementById('auctioneer-chip'),
  auctioneerLabel: document.getElementById('auctioneer-label'),
  navCountItems: document.getElementById('nav-count-items'),
  navCountPlayers: document.getElementById('nav-count-players'),
  navBadgeLive: document.getElementById('nav-badge-live'),
  modalRoot: document.getElementById('modal-root'),
  toastRoot: document.getElementById('toast-root'),
  btnNewGame: document.getElementById('btn-new-game'),
  btnInstallPwa: document.getElementById('btn-install-pwa'),
  iosInstallBanner: document.getElementById('ios-install-banner'),
  btnDismissIos: document.getElementById('btn-dismiss-ios'),
  offlineBadge: document.getElementById('offline-badge'),
};

// ---------- Helpers ----------

function commit(nextState) {
  state = nextState;
  saveState(state);
  render();
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  const icon =
    type === 'success' ? '✅' : type === 'error' ? '⚠️' : type === 'warning' ? '💡' : '🔨';
  toast.innerHTML = `<span>${icon}</span><span>${escapeHtml(message)}</span>`;
  els.toastRoot.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(-8px)';
    toast.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
    setTimeout(() => toast.remove(), 220);
  }, 3000);
}

function openModal(html, { celebration = false } = {}) {
  els.modalRoot.innerHTML = `<div class="modal-sheet ${celebration ? 'celebration-sheet' : ''}">${html}</div>`;
  els.modalRoot.classList.remove('hidden');
  const firstInput = els.modalRoot.querySelector('input:not([type="hidden"])');
  if (firstInput) setTimeout(() => firstInput.focus(), 60);
}

function closeModal() {
  els.modalRoot.classList.add('hidden');
  els.modalRoot.innerHTML = '';
}

function suggestNextBidCents(item) {
  if (!item) return 0;
  const highest = getHighestBid(item);
  if (!highest) return item.minBid;
  const step = highest.amount >= 100000 ? 10000 : highest.amount >= 20000 ? 5000 : 1000;
  return highest.amount + step;
}

function syncActiveBidDefaults() {
  const activeItem = getActiveItem(state);
  if (!activeItem) {
    ui.lastActiveItemId = null;
    ui.lastHighestBidId = null;
    ui.bidAmountCents = 0;
    return;
  }

  const highest = getHighestBid(activeItem);
  const highestId = highest ? highest.id : null;

  if (ui.lastActiveItemId !== activeItem.id || ui.lastHighestBidId !== highestId) {
    ui.lastActiveItemId = activeItem.id;
    ui.lastHighestBidId = highestId;
    ui.bidAmountCents = suggestNextBidCents(activeItem);
  }

  if (state.players.length === 0) {
    ui.selectedBidderId = null;
  } else if (!state.players.some((p) => p.id === ui.selectedBidderId)) {
    // Prefer a player who is not currently the highest bidder if multiple exist
    const alternative = state.players.find((p) => !highest || p.id !== highest.playerId);
    ui.selectedBidderId = (alternative || state.players[0]).id;
  }
}

function setTab(tab) {
  ui.tab = tab;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ---------- Rendering: Shell & Navigation ----------

function renderShell() {
  const hasAuctioneer = Boolean(state.auctioneerName);
  els.auctioneerLabel.textContent = hasAuctioneer
    ? `Leiloeiro: ${state.auctioneerName}`
    : 'Definir leiloeiro';

  els.bottomNav.classList.toggle('hidden', !hasAuctioneer);
  els.btnNewGame.classList.toggle('hidden', !hasAuctioneer);

  const activeItem = getActiveItem(state);
  els.navBadgeLive.classList.toggle('hidden', !activeItem);
  els.navCountItems.textContent = String(state.items.length);
  els.navCountPlayers.textContent = String(state.players.length);

  els.bottomNav.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ui.tab);
  });
}

// ---------- Rendering: Onboarding (Req 1: Cadastro do Leiloeiro - só o nome) ----------

function renderOnboarding() {
  return `
    <section class="onboarding-card">
      <div class="onboarding-hero" aria-hidden="true">🔨</div>
      <h2>Bem-vindo ao LeilãoApp</h2>
      <p>Para começar o pregão, informe o nome do <strong>Leiloeiro</strong>.</p>

      <form id="form-onboarding" class="form-stack">
        <div class="field">
          <label for="input-auctioneer-name">Nome do Leiloeiro</label>
          <input
            id="input-auctioneer-name"
            name="auctioneerName"
            type="text"
            class="input"
            placeholder="Ex.: Carlos Eduardo"
            autocomplete="name"
            required
          />
        </div>
        <button type="submit" class="btn btn-gold btn-block">
          🔨 Iniciar Leilão
        </button>
      </form>

      <div class="onboarding-features">
        <div>👥 <strong>Jogadores</strong> com saldo configurável (padrão ${formatBRL(state.defaultStartingBalance)})</div>
        <div>🎁 <strong>Itens & Brindes</strong> com lance mínimo</div>
        <div>💳 <strong>Debitar cada lance</strong> na hora ou no arremate</div>
        <div>💰 <strong>Recarga de saldo</strong> para adquirir mais valores</div>
      </div>
    </section>
  `;
}

// ---------- Rendering: Tab 1 — Pregão (Live Auction) ----------

function renderPregaoTab() {
  syncActiveBidDefaults();
  const activeItem = getActiveItem(state);

  if (!activeItem) {
    return renderNoActiveItemStage();
  }

  const highest = getHighestBid(activeItem);
  const leader = highest ? getPlayerById(state, highest.playerId) : null;
  const selectedPlayer = getPlayerById(state, ui.selectedBidderId);
  const insufficient = selectedPlayer && ui.bidAmountCents > selectedPlayer.balance;
  const bidsNewestFirst = [...activeItem.bids].reverse();

  const quickChips = !highest
    ? [
        { label: `Mínimo (${formatBRL(activeItem.minBid)})`, amount: activeItem.minBid },
        { label: '+R$ 50', amount: activeItem.minBid + 5000 },
        { label: '+R$ 100', amount: activeItem.minBid + 10000 },
        { label: '+R$ 200', amount: activeItem.minBid + 20000 },
      ]
    : [
        { label: '+R$ 20', amount: highest.amount + 2000 },
        { label: '+R$ 50', amount: highest.amount + 5000 },
        { label: '+R$ 100', amount: highest.amount + 10000 },
        { label: '+R$ 200', amount: highest.amount + 20000 },
        { label: '+R$ 500', amount: highest.amount + 50000 },
      ];

  return `
    <!-- Active Auction Stage -->
    <section class="stage-card">
      <div class="stage-top">
        <span class="live-pill">EM PREGÃO</span>
        <div class="stage-actions-mini">
          ${
            activeItem.bids.length > 0
              ? `<button type="button" class="btn-ghost-dark" data-action="undo-last-bid" data-item-id="${activeItem.id}">↩ Desfazer</button>`
              : ''
          }
          <button type="button" class="btn-ghost-dark" data-action="pause-item" data-item-id="${activeItem.id}">⏸ Pausar</button>
        </div>
      </div>

      <div class="stage-item-header">
        <div class="stage-emoji">${escapeHtml(activeItem.emoji)}</div>
        <div>
          <h2 class="stage-item-title">${escapeHtml(activeItem.name)}</h2>
          ${
            activeItem.description
              ? `<p class="stage-item-desc">${escapeHtml(activeItem.description)}</p>`
              : ''
          }
        </div>
      </div>

      <div class="stage-bid-box">
        <div class="stage-bid-metrics">
          <div>
            <div class="stage-bid-label">${highest ? 'Maior lance atual' : 'Aguardando 1º lance'}</div>
            <div class="stage-bid-value">${formatBRL(highest ? highest.amount : activeItem.minBid)}</div>
          </div>
          <span class="stage-min-pill">Lance mín.: ${formatBRL(activeItem.minBid)}</span>
        </div>

        ${
          leader
            ? `
          <div class="leader-strip">
            <div class="leader-info">
              <div class="avatar avatar-sm" style="background:${leader.color}">${escapeHtml(getInitials(leader.name))}</div>
              <div>
                <div class="leader-name">👑 ${escapeHtml(leader.name)}</div>
                <div class="leader-sub">${highest.debited ? 'Lance já debitado do saldo' : 'Líder atual — será debitado no arremate'}</div>
              </div>
            </div>
            <span class="badge badge-active">${activeItem.bids.length} ${activeItem.bids.length === 1 ? 'lance' : 'lances'}</span>
          </div>
        `
            : `<div class="leader-strip"><span class="small-muted" style="color:#cbd5e1">Escolha um jogador abaixo para abrir os lances.</span></div>`
        }
      </div>
    </section>

    <!-- Bid Placement Card -->
    ${
      state.players.length === 0
        ? `
        <div class="empty-state">
          <div class="empty-state-icon">👥</div>
          <h3>Nenhum jogador cadastrado</h3>
          <p>Cadastre os participantes antes de registrar os lances do leilão.</p>
          <button type="button" class="btn btn-primary" data-go-tab="jogadores">Cadastrar Jogadores</button>
        </div>
      `
        : `
        <section class="card">
          <div class="card-title-row">
            <h3 class="card-title">🙋 Quem está dando o lance?</h3>
            ${
              selectedPlayer
                ? `<button type="button" class="btn btn-emerald-soft btn-xs" data-action="open-topup" data-player-id="${selectedPlayer.id}">+ Adquirir Saldo</button>`
                : ''
            }
          </div>

          <div class="bidder-grid" style="margin-bottom: 14px">
            ${state.players
              .map((p) => {
                const isSelected = p.id === ui.selectedBidderId;
                const isLow = p.balance < (ui.bidAmountCents || activeItem.minBid);
                return `
                  <button
                    type="button"
                    class="bidder-card ${isSelected ? 'selected' : ''} ${isLow ? 'low-balance' : ''}"
                    data-action="select-bidder"
                    data-player-id="${p.id}"
                  >
                    <div class="avatar avatar-sm" style="background:${p.color}">${escapeHtml(getInitials(p.name))}</div>
                    <div class="bidder-meta">
                      <div class="bidder-name">${escapeHtml(p.name)}</div>
                      <div class="bidder-balance">${formatBRL(p.balance)}</div>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>

          <form id="form-place-bid" class="form-stack" data-item-id="${activeItem.id}">
            <div class="field">
              <label for="input-bid-amount">Valor do lance</label>
              <div class="input-currency-wrap">
                <span class="input-currency-prefix">R$</span>
                <input
                  id="input-bid-amount"
                  name="amount"
                  type="text"
                  inputmode="decimal"
                  class="input input-currency"
                  value="${formatCurrencyInput(ui.bidAmountCents)}"
                  required
                />
              </div>
            </div>

            <div class="chip-row">
              ${quickChips
                .map(
                  (c) => `
                <button
                  type="button"
                  class="chip ${ui.bidAmountCents === c.amount ? 'active' : ''}"
                  data-action="set-bid-amount"
                  data-amount="${c.amount}"
                >${c.label}</button>
              `
                )
                .join('')}
            </div>

            <!-- Req 5: Opção de debitar o valor a cada lance -->
            <label class="toggle-box ${state.autoDebitOnBid ? '' : 'off'}">
              <div class="toggle-copy">
                <strong>Debitar cada lance do saldo na hora</strong>
                <span>${
                  state.autoDebitOnBid
                    ? 'Ativado: ao registrar este lance, o valor já é descontado do saldo do jogador.'
                    : 'Desativado: você pode debitar cada lance manualmente abaixo ou só no arremate.'
                }</span>
              </div>
              <span class="switch">
                <input
                  type="checkbox"
                  id="toggle-auto-debit"
                  ${state.autoDebitOnBid ? 'checked' : ''}
                />
                <span class="slider"></span>
              </span>
            </label>

            ${
              insufficient
                ? `
              <div class="alert-box">
                <span>${escapeHtml(selectedPlayer.name)} tem apenas ${formatBRL(selectedPlayer.balance)} de saldo.</span>
                <button type="button" class="btn btn-emerald btn-xs" data-action="open-topup" data-player-id="${selectedPlayer.id}">
                  + Recarregar
                </button>
              </div>
            `
                : ''
            }

            <button
              type="submit"
              class="btn btn-gold btn-block"
              ${!selectedPlayer || insufficient ? 'disabled' : ''}
            >
              ${
                state.autoDebitOnBid
                  ? `💳 Registrar e Debitar Lance (${formatBRL(ui.bidAmountCents)})`
                  : `✋ Registrar Lance (${formatBRL(ui.bidAmountCents)})`
              }
            </button>
          </form>
        </section>
      `
    }

    <!-- Req 6: Arrematar / Vendido CTA -->
    ${
      highest && leader
        ? `
        <section class="card" style="border-color: #a7f3d0; background: #ecfdf5;">
          <div style="display:flex; flex-direction:column; gap:8px;">
            <div style="font-size:13px; color:#065f46; font-weight:700;">
              🏆 <strong>${escapeHtml(leader.name)}</strong> está levando <strong>${escapeHtml(activeItem.name)}</strong> por <strong>${formatBRL(highest.amount)}</strong>.
              <div style="font-size:11px; font-weight:600; opacity:0.85; margin-top:2px;">
                ${
                  highest.debited
                    ? 'Este lance vencedor já foi debitado do saldo (não haverá cobrança duplicada).'
                    : `Ao arrematar, ${formatBRL(highest.amount)} será debitado do saldo de ${escapeHtml(leader.name)}.`
                }
              </div>
            </div>
            <button
              type="button"
              class="btn btn-emerald btn-block"
              data-action="close-auction"
              data-item-id="${activeItem.id}"
            >
              🔨 Arrematar! Vendido para ${escapeHtml(leader.name)}
            </button>
          </div>
        </section>
      `
        : ''
    }

    <!-- Live Bid History (with Req 5 per-bid manual debit / refund) -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">📜 Lances deste item (${activeItem.bids.length})</h3>
        <span class="small-muted">Debite qualquer lance</span>
      </div>

      ${
        bidsNewestFirst.length === 0
          ? `<p class="small-muted" style="margin:0">Nenhum lance registrado ainda para este item.</p>`
          : `
          <div class="list-stack">
            ${bidsNewestFirst
              .map((bid) => {
                const bidder = getPlayerById(state, bid.playerId);
                const isHighest = highest && bid.id === highest.id;
                return `
                  <div class="bid-row ${isHighest ? 'highest' : ''}">
                    <div class="bid-row-left">
                      <div class="avatar avatar-sm" style="background:${bidder?.color || '#64748b'}">
                        ${escapeHtml(getInitials(bidder?.name || '?'))}
                      </div>
                      <div class="bid-row-info">
                        <div class="bid-row-name">
                          <span>${escapeHtml(bidder?.name || 'Participante')}</span>
                          ${isHighest ? `<span class="badge badge-active">👑 Maior lance</span>` : ''}
                        </div>
                        <div class="bid-row-time">${formatTime(bid.createdAt)} · Saldo atual: ${formatBRL(bidder?.balance || 0)}</div>
                      </div>
                    </div>

                    <div class="bid-row-right">
                      <div class="bid-amount">${formatBRL(bid.amount)}</div>
                      ${
                        bid.debited
                          ? `
                            <div style="display:flex; align-items:center; gap:5px;">
                              <span class="badge badge-debited">✓ Debitado</span>
                              <button
                                type="button"
                                class="btn btn-secondary btn-xs"
                                data-action="refund-bid"
                                data-item-id="${activeItem.id}"
                                data-bid-id="${bid.id}"
                                title="Estornar débito deste lance"
                              >Estornar</button>
                            </div>
                          `
                          : `
                            <button
                              type="button"
                              class="btn btn-danger-soft btn-xs"
                              data-action="debit-bid"
                              data-item-id="${activeItem.id}"
                              data-bid-id="${bid.id}"
                            >💳 Debitar</button>
                          `
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
      }
    </section>
  `;
}

function renderNoActiveItemStage() {
  const pendingItems = state.items.filter((i) => i.status === 'pending');
  const soldItems = state.items.filter((i) => i.status === 'sold');

  return `
    <section class="stage-card" style="text-align:center;">
      <div style="font-size:40px; margin-bottom:6px;">🔨</div>
      <h2 style="margin:0 0 6px; font-size:20px; font-weight:900;">Pronto para o Pregão!</h2>
      <p style="margin:0 0 14px; font-size:13px; color:#cbd5e1; line-height:1.4;">
        Leiloeiro <strong>${escapeHtml(state.auctioneerName)}</strong> · ${state.players.length} ${state.players.length === 1 ? 'jogador' : 'jogadores'} · ${pendingItems.length} ${pendingItems.length === 1 ? 'item na fila' : 'itens na fila'}
      </p>
      <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
        <button type="button" class="btn btn-gold btn-sm" data-go-tab="itens">🎁 Cadastrar Item</button>
        <button type="button" class="btn btn-ghost-dark" style="min-height:36px; padding:6px 12px; font-size:12px;" data-go-tab="jogadores">👥 Gerenciar Jogadores</button>
      </div>
    </section>

    ${
      state.players.length === 0
        ? `
        <div class="card">
          <div class="card-title-row">
            <h3 class="card-title">1️⃣ Passo 1: Cadastre os Jogadores</h3>
          </div>
          <p class="section-subtitle">Adicione as pessoas que vão participar do leilão. Cada participante começa com <strong>${formatBRL(state.defaultStartingBalance)}</strong> (configurável).</p>
          <button type="button" class="btn btn-primary btn-block" data-go-tab="jogadores">👥 Cadastrar Jogadores</button>
        </div>
      `
        : ''
    }

    ${
      pendingItems.length > 0
        ? `
        <section class="card">
          <div class="card-title-row">
            <h3 class="card-title">🎁 Itens aguardando pregão (${pendingItems.length})</h3>
          </div>
          <div class="list-stack">
            ${pendingItems
              .map(
                (item) => `
              <div class="bid-row">
                <div class="bid-row-left">
                  <div class="item-emoji-box" style="width:40px; height:40px; font-size:20px;">${escapeHtml(item.emoji)}</div>
                  <div>
                    <div class="bid-row-name">${escapeHtml(item.name)}</div>
                    <div class="bid-row-time">Lance mínimo: <strong>${formatBRL(item.minBid)}</strong></div>
                  </div>
                </div>
                <button type="button" class="btn btn-gold btn-sm" data-action="start-item" data-item-id="${item.id}">
                  ▶ Iniciar
                </button>
              </div>
            `
              )
              .join('')}
          </div>
        </section>
      `
        : `
        <div class="empty-state">
          <div class="empty-state-icon">🎁</div>
          <h3>${soldItems.length > 0 ? 'Todos os itens foram arrematados!' : 'Nenhum item cadastrado ainda'}</h3>
          <p>${
            soldItems.length > 0
              ? 'Cadastre novos brindes para continuar o leilão ou confira o resumo geral.'
              : 'Cadastre os brindes que serão leiloados e defina o lance mínimo de cada um.'
          }</p>
          <div style="display:flex; gap:8px; flex-wrap:wrap; justify-content:center; margin-top:4px;">
            <button type="button" class="btn btn-gold" data-go-tab="itens">➕ Cadastrar Novo Item</button>
            ${
              soldItems.length > 0
                ? `<button type="button" class="btn btn-primary" data-action="open-new-game">🔄 Iniciar Novo Jogo</button>`
                : ''
            }
          </div>
        </div>
      `
    }
  `;
}

// ---------- Rendering: Tab 2 — Itens (Req 4) ----------

function renderItensTab() {
  const filtered = state.items.filter((item) => {
    if (ui.itemFilter === 'pending') return item.status !== 'sold';
    if (ui.itemFilter === 'sold') return item.status === 'sold';
    return true;
  });

  return `
    <!-- Add Item Form -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">🎁 Cadastrar Item / Brinde</h3>
      </div>
      <form id="form-add-item" class="form-stack">
        <div class="field">
          <label>Ícone do brinde</label>
          <div class="emoji-picker">
            ${ITEM_EMOJIS.map(
              (emoji) => `
              <button
                type="button"
                class="emoji-btn ${ui.newItemEmoji === emoji ? 'selected' : ''}"
                data-action="pick-emoji"
                data-emoji="${emoji}"
              >${emoji}</button>
            `
            ).join('')}
          </div>
        </div>

        <div class="field">
          <label for="input-item-name">Nome do item a ser leiloado</label>
          <input
            id="input-item-name"
            name="name"
            type="text"
            class="input"
            placeholder="Ex.: Fone Bluetooth, Cesta de Chocolates..."
            required
          />
        </div>

        <div class="form-row">
          <div class="field">
            <label for="input-item-minbid">Lance mínimo</label>
            <div class="input-currency-wrap">
              <span class="input-currency-prefix">R$</span>
              <input
                id="input-item-minbid"
                name="minBid"
                type="text"
                inputmode="decimal"
                class="input input-currency"
                placeholder="100,00"
                required
              />
            </div>
          </div>

          <div class="field">
            <label for="input-item-desc">Observação (opcional)</label>
            <input
              id="input-item-desc"
              name="description"
              type="text"
              class="input"
              placeholder="Cor, detalhes..."
            />
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-block">➕ Adicionar Item ao Leilão</button>
      </form>
    </section>

    <!-- Filter Chips -->
    <div class="filter-row">
      <button type="button" class="chip ${ui.itemFilter === 'all' ? 'active' : ''}" data-action="filter-items" data-filter="all">
        Todos (${state.items.length})
      </button>
      <button type="button" class="chip ${ui.itemFilter === 'pending' ? 'active' : ''}" data-action="filter-items" data-filter="pending">
        Na fila (${state.items.filter((i) => i.status !== 'sold').length})
      </button>
      <button type="button" class="chip ${ui.itemFilter === 'sold' ? 'active' : ''}" data-action="filter-items" data-filter="sold">
        Arrematados (${state.items.filter((i) => i.status === 'sold').length})
      </button>
    </div>

    <!-- Items List -->
    ${
      filtered.length === 0
        ? `
        <div class="empty-state">
          <div class="empty-state-icon">📦</div>
          <h3>Nenhum item nesta lista</h3>
          <p>Use o formulário acima para cadastrar itens com seu lance mínimo.</p>
        </div>
      `
        : `
        <div class="list-stack">
          ${filtered
            .map((item) => {
              const winner = item.winnerPlayerId ? getPlayerById(state, item.winnerPlayerId) : null;
              const statusBadge =
                item.status === 'active'
                  ? `<span class="badge badge-active">🔴 Em Pregão</span>`
                  : item.status === 'sold'
                  ? `<span class="badge badge-sold">🏆 Arrematado</span>`
                  : `<span class="badge badge-pending">⏳ Aguardando</span>`;

              return `
                <article class="item-card ${item.status === 'active' ? 'is-active' : ''}">
                  <div class="item-card-top">
                    <div class="item-emoji-box">${escapeHtml(item.emoji)}</div>
                    <div class="item-card-info">
                      <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:8px;">
                        <h4 class="item-card-name">${escapeHtml(item.name)}</h4>
                        ${statusBadge}
                      </div>
                      ${
                        item.description
                          ? `<p class="item-card-desc">${escapeHtml(item.description)}</p>`
                          : ''
                      }
                      <div class="item-card-meta">
                        <span>Lance mín.: <strong>${formatBRL(item.minBid)}</strong></span>
                        ${
                          item.status === 'sold' && winner
                            ? `<span>· Vencedor: <strong>${escapeHtml(winner.name)} (${formatBRL(item.winningAmount)})</strong></span>`
                            : item.bids.length > 0
                            ? `<span>· ${item.bids.length} ${item.bids.length === 1 ? 'lance' : 'lances'}</span>`
                            : ''
                        }
                      </div>
                    </div>
                  </div>

                  <div class="item-card-actions">
                    ${
                      item.status === 'pending'
                        ? `
                          <button type="button" class="btn btn-gold btn-sm" style="flex:1" data-action="start-item" data-item-id="${item.id}">
                            ▶ Iniciar Pregão
                          </button>
                          <button type="button" class="btn btn-secondary btn-sm" data-action="edit-item" data-item-id="${item.id}">✎ Editar</button>
                          ${
                            item.bids.length === 0
                              ? `<button type="button" class="btn btn-danger-soft btn-sm" data-action="delete-item" data-item-id="${item.id}">🗑</button>`
                              : ''
                          }
                        `
                        : item.status === 'active'
                        ? `
                          <button type="button" class="btn btn-primary btn-sm" style="flex:1" data-go-tab="pregao">
                            🔨 Ir ao Pregão ao Vivo
                          </button>
                        `
                        : `
                          <span class="small-muted">Arrematado em ${formatDateTime(item.soldAt)}${item.soldBy ? ` por ${escapeHtml(item.soldBy)}` : ''}</span>
                        `
                    }
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      `
    }
  `;
}

// ---------- Rendering: Tab 3 — Jogadores (Reqs 2, 3, 7) ----------

function renderJogadoresTab() {
  return `
    <!-- Req 3: Valor padrão para cada pessoa no Leilão -->
    <section class="default-balance-bar">
      <div>
        <small>Valor padrão por pessoa no leilão</small>
        <strong>${formatBRL(state.defaultStartingBalance)}</strong>
      </div>
      <button type="button" class="btn btn-gold btn-sm" data-action="open-default-balance">
        ✎ Alterar Valor
      </button>
    </section>

    <!-- Req 2: Cadastro das pessoas que vão jogar -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">👥 Cadastrar Participante</h3>
      </div>
      <form id="form-add-player" class="form-stack">
        <div class="field">
          <label for="input-player-name">Nome do participante</label>
          <input
            id="input-player-name"
            name="name"
            type="text"
            class="input"
            placeholder="Ex.: Maria Clara"
            required
          />
        </div>

        <div class="field">
          <label for="input-player-balance">Valor inicial para este jogador</label>
          <div class="input-currency-wrap">
            <span class="input-currency-prefix">R$</span>
            <input
              id="input-player-balance"
              name="initialBalance"
              type="text"
              inputmode="decimal"
              class="input input-currency"
              value="${formatCurrencyInput(state.defaultStartingBalance)}"
              required
            />
          </div>
        </div>

        <button type="submit" class="btn btn-primary btn-block">➕ Adicionar ao Leilão</button>
      </form>
    </section>

    <!-- Players List -->
    ${
      state.players.length === 0
        ? `
        <div class="empty-state">
          <div class="empty-state-icon">🙋</div>
          <h3>Nenhum jogador cadastrado</h3>
          <p>Adicione as pessoas que vão dar lances. Cada uma começa com ${formatBRL(state.defaultStartingBalance)}.</p>
        </div>
      `
        : `
        <div class="list-stack">
          ${state.players
            .map((player) => {
              const wonItems = getPlayerWonItems(state, player.id);
              const totalSpent = getPlayerTotalSpent(state, player.id);
              const totalTopUps = getPlayerTotalTopUps(state, player.id);
              const isExpanded = ui.expandedPlayers.has(player.id);
              const txs = isExpanded ? getPlayerTransactions(state, player.id) : [];

              return `
                <article class="player-card">
                  <div class="player-top">
                    <div class="player-id">
                      <div class="avatar" style="background:${player.color}">${escapeHtml(getInitials(player.name))}</div>
                      <div style="min-width:0">
                        <h4 class="player-name">${escapeHtml(player.name)}</h4>
                        <div class="player-stats-line">
                          🏆 ${wonItems.length} ${wonItems.length === 1 ? 'brinde' : 'brindes'} · Gasto: ${formatBRL(totalSpent)}${
                            totalTopUps > 0 ? ` · Recargas: +${formatBRL(totalTopUps)}` : ''
                          }
                        </div>
                      </div>
                    </div>

                    <div class="player-balance-block">
                      <div class="player-balance-label">Saldo</div>
                      <div class="player-balance-val ${player.balance <= 0 ? 'zero' : ''}">${formatBRL(player.balance)}</div>
                    </div>
                  </div>

                  <div class="player-actions">
                    <!-- Req 7: Adquirir mais valores para jogar -->
                    <button
                      type="button"
                      class="btn btn-emerald-soft btn-sm"
                      style="flex:1"
                      data-action="open-topup"
                      data-player-id="${player.id}"
                    >💰 + Adquirir Saldo</button>

                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      data-action="toggle-player-details"
                      data-player-id="${player.id}"
                    >${isExpanded ? '▲ Fechar' : '▼ Extrato'}</button>
                  </div>

                  ${
                    isExpanded
                      ? `
                      <div class="player-details">
                        ${
                          wonItems.length > 0
                            ? `
                            <div>
                              <div class="small-muted" style="font-weight:700; margin-bottom:6px;">🎁 Brindes arrematados</div>
                              <div class="won-chips">
                                ${wonItems
                                  .map(
                                    (it) =>
                                      `<span class="won-chip">${escapeHtml(it.emoji)} ${escapeHtml(it.name)} (${formatBRL(it.winningAmount)})</span>`
                                  )
                                  .join('')}
                              </div>
                            </div>
                          `
                            : ''
                        }

                        <div>
                          <div class="small-muted" style="font-weight:700; margin-bottom:6px;">🧾 Extrato de movimentações</div>
                          ${
                            txs.length === 0
                              ? `<p class="small-muted" style="margin:0">Sem movimentações.</p>`
                              : `
                              <div class="tx-list">
                                ${txs
                                  .map(
                                    (tx) => `
                                  <div class="tx-row">
                                    <div>
                                      <div class="tx-note">${escapeHtml(tx.note)}</div>
                                      <div class="tx-date">${formatDateTime(tx.createdAt)} · Saldo após: ${formatBRL(tx.balanceAfter)}</div>
                                    </div>
                                    <div class="tx-amount ${tx.amount >= 0 ? 'credit' : 'debit'}">
                                      ${tx.amount >= 0 ? '+' : ''}${formatBRL(tx.amount)}
                                    </div>
                                  </div>
                                `
                                  )
                                  .join('')}
                              </div>
                            `
                          }
                        </div>

                        <div style="display:flex; gap:8px;">
                          <button type="button" class="btn btn-secondary btn-xs" style="flex:1" data-action="edit-player" data-player-id="${player.id}">✎ Renomear</button>
                          <button type="button" class="btn btn-danger-soft btn-xs" data-action="delete-player" data-player-id="${player.id}">🗑 Remover</button>
                        </div>
                      </div>
                    `
                      : ''
                  }
                </article>
              `;
            })
            .join('')}
        </div>
      `
    }
  `;
}

// ---------- Rendering: Tab 4 — Resumo ----------

function renderResumoTab() {
  const summary = getEventSummary(state);
  const soldItems = state.items.filter((i) => i.status === 'sold');
  const rankedPlayers = [...state.players].sort((a, b) => {
    const winsDiff = getPlayerWonItems(state, b.id).length - getPlayerWonItems(state, a.id).length;
    if (winsDiff !== 0) return winsDiff;
    return getPlayerTotalSpent(state, b.id) - getPlayerTotalSpent(state, a.id);
  });

  return `
    <!-- Auctioneer Info (Req 1) -->
    <section class="card">
      <div class="card-title-row" style="margin-bottom:0">
        <div>
          <div class="small-muted" style="font-weight:700;">LEILOEIRO RESPONSÁVEL</div>
          <div style="font-size:18px; font-weight:900; color:var(--navy); margin-top:2px;">🔨 ${escapeHtml(state.auctioneerName)}</div>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-action="open-edit-auctioneer">✎ Editar</button>
      </div>
    </section>

    <!-- KPI Grid -->
    <section class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Total Arrematado</div>
        <div class="kpi-value gold">${formatBRL(summary.totalArrematado)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Debitado</div>
        <div class="kpi-value">${formatBRL(summary.totalDebitado)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Recargas Adquiridas</div>
        <div class="kpi-value emerald">${formatBRL(summary.totalRecargas)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Brindes Entregues</div>
        <div class="kpi-value">${summary.soldCount} / ${summary.totalItems}</div>
      </div>
    </section>

    <!-- Leaderboard -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">🏆 Ranking de Participantes</h3>
        <span class="small-muted">${summary.totalLances} lances</span>
      </div>
      ${
        rankedPlayers.length === 0
          ? `<p class="small-muted" style="margin:0">Nenhum participante cadastrado.</p>`
          : `
          <div class="list-stack">
            ${rankedPlayers
              .map((p, idx) => {
                const wins = getPlayerWonItems(state, p.id);
                const spent = getPlayerTotalSpent(state, p.id);
                return `
                  <div class="bid-row">
                    <div class="bid-row-left">
                      <span style="font-weight:900; color:var(--text-muted); width:20px;">#${idx + 1}</span>
                      <div class="avatar avatar-sm" style="background:${p.color}">${escapeHtml(getInitials(p.name))}</div>
                      <div>
                        <div class="bid-row-name">${escapeHtml(p.name)}</div>
                        <div class="bid-row-time">🏆 ${wins.length} ${wins.length === 1 ? 'brinde' : 'brindes'} · Debitado: ${formatBRL(spent)}</div>
                      </div>
                    </div>
                    <div class="bid-row-right">
                      <div class="bid-amount" style="color:var(--emerald)">${formatBRL(p.balance)}</div>
                      <span class="small-muted">saldo</span>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
      }
    </section>

    <!-- Sold Prizes History -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">🎁 Brindes Arrematados (${soldItems.length})</h3>
      </div>
      ${
        soldItems.length === 0
          ? `<p class="small-muted" style="margin:0">Nenhum brinde foi arrematado ainda.</p>`
          : `
          <div class="list-stack">
            ${soldItems
              .map((item) => {
                const winner = getPlayerById(state, item.winnerPlayerId);
                return `
                  <div class="bid-row">
                    <div class="bid-row-left">
                      <span style="font-size:22px;">${escapeHtml(item.emoji)}</span>
                      <div>
                        <div class="bid-row-name">${escapeHtml(item.name)}</div>
                        <div class="bid-row-time">Vencedor: <strong>${escapeHtml(winner?.name || '—')}</strong> · ${formatDateTime(item.soldAt)}</div>
                      </div>
                    </div>
                    <div class="bid-amount" style="color:var(--gold)">${formatBRL(item.winningAmount)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
      }
    </section>

    <!-- Event Controls & Backup -->
    <section class="card">
      <div class="card-title-row">
        <h3 class="card-title">⚙️ Opções do Leilão</h3>
      </div>
      <div class="form-stack">
        <button type="button" class="btn btn-gold btn-block" data-action="open-new-game">
          🔄 Iniciar Novo Jogo
        </button>
        <button type="button" class="btn btn-secondary btn-block" data-action="open-install-guide">
          📲 Instalar App no Celular (Android / iPhone)
        </button>
        <button type="button" class="btn btn-secondary btn-block" data-action="copy-summary">
          📋 Copiar Resumo do Leilão
        </button>
        <button type="button" class="btn btn-secondary btn-block" data-action="export-json">
          💾 Exportar Backup (JSON)
        </button>
      </div>
    </section>
  `;
}

// ---------- Modals ----------

function openAuctioneerModal() {
  openModal(`
    <div class="modal-header">
      <h3>🔨 Cadastro do Leiloeiro</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <form id="form-edit-auctioneer" class="form-stack">
      <div class="field">
        <label for="modal-auctioneer-name">Nome do Leiloeiro</label>
        <input
          id="modal-auctioneer-name"
          name="name"
          type="text"
          class="input"
          value="${escapeHtml(state.auctioneerName)}"
          placeholder="Ex.: Carlos Eduardo"
          required
        />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal>Cancelar</button>
        <button type="submit" class="btn btn-gold" style="flex:1">Salvar Nome</button>
      </div>
    </form>
  `);
}

function openDefaultBalanceModal() {
  openModal(`
    <div class="modal-header">
      <h3>💵 Valor Padrão por Pessoa</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <p class="section-subtitle">Este valor será preenchido automaticamente ao cadastrar novos participantes (ex.: R$ 2.000,00).</p>
    <form id="form-default-balance" class="form-stack">
      <div class="field">
        <label for="modal-default-balance">Valor padrão</label>
        <div class="input-currency-wrap">
          <span class="input-currency-prefix">R$</span>
          <input
            id="modal-default-balance"
            name="amount"
            type="text"
            inputmode="decimal"
            class="input input-currency"
            value="${formatCurrencyInput(state.defaultStartingBalance)}"
            required
          />
        </div>
      </div>
      <div class="chip-row">
        ${[50000, 100000, 200000, 500000]
          .map(
            (val) =>
              `<button type="button" class="chip" data-fill-input="modal-default-balance" data-cents="${val}">${formatBRL(val)}</button>`
          )
          .join('')}
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal>Cancelar</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Salvar Valor</button>
      </div>
    </form>
  `);
}

function openTopUpModal(playerId) {
  const player = getPlayerById(state, playerId);
  if (!player) return;

  const initialTopUp = 100000; // R$ 1.000,00 preset
  openModal(`
    <div class="modal-header">
      <h3>💰 Adquirir Mais Valores</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <div style="display:flex; align-items:center; gap:10px; margin-bottom:12px;">
      <div class="avatar" style="background:${player.color}">${escapeHtml(getInitials(player.name))}</div>
      <div>
        <div style="font-weight:800; color:var(--navy)">${escapeHtml(player.name)}</div>
        <div class="small-muted">Saldo atual: <strong>${formatBRL(player.balance)}</strong></div>
      </div>
    </div>

    <form id="form-topup" class="form-stack" data-player-id="${player.id}" data-current-balance="${player.balance}">
      <div class="chip-row">
        ${[20000, 50000, 100000, 200000, 500000]
          .map(
            (val) =>
              `<button type="button" class="chip" data-fill-topup="${val}">+${formatBRL(val)}</button>`
          )
          .join('')}
      </div>

      <div class="field">
        <label for="modal-topup-amount">Valor a adicionar</label>
        <div class="input-currency-wrap">
          <span class="input-currency-prefix">R$</span>
          <input
            id="modal-topup-amount"
            name="amount"
            type="text"
            inputmode="decimal"
            class="input input-currency"
            value="${formatCurrencyInput(initialTopUp)}"
            required
          />
        </div>
      </div>

      <div class="field">
        <label for="modal-topup-note">Motivo / Observação (opcional)</label>
        <input
          id="modal-topup-note"
          name="note"
          type="text"
          class="input"
          placeholder="Ex.: Compra de fichas, Pix, Bônus..."
        />
      </div>

      <div class="preview-strip">
        <span>Novo saldo após recarga:</span>
        <strong id="topup-preview-total">${formatBRL(player.balance + initialTopUp)}</strong>
      </div>

      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal>Cancelar</button>
        <button type="submit" class="btn btn-emerald" style="flex:1">✅ Confirmar Recarga</button>
      </div>
    </form>
  `);
}

function openEditItemModal(itemId) {
  const item = getItemById(state, itemId);
  if (!item) return;

  openModal(`
    <div class="modal-header">
      <h3>✎ Editar Item</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <form id="form-edit-item" class="form-stack" data-item-id="${item.id}">
      <div class="field">
        <label for="edit-item-name">Nome do item</label>
        <input id="edit-item-name" name="name" type="text" class="input" value="${escapeHtml(item.name)}" required />
      </div>
      <div class="field">
        <label for="edit-item-minbid">Lance mínimo</label>
        <div class="input-currency-wrap">
          <span class="input-currency-prefix">R$</span>
          <input id="edit-item-minbid" name="minBid" type="text" inputmode="decimal" class="input input-currency" value="${formatCurrencyInput(item.minBid)}" required />
        </div>
      </div>
      <div class="field">
        <label for="edit-item-desc">Observação</label>
        <input id="edit-item-desc" name="description" type="text" class="input" value="${escapeHtml(item.description)}" />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal>Cancelar</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Salvar Alterações</button>
      </div>
    </form>
  `);
}

function openEditPlayerModal(playerId) {
  const player = getPlayerById(state, playerId);
  if (!player) return;

  openModal(`
    <div class="modal-header">
      <h3>✎ Renomear Participante</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <form id="form-edit-player" class="form-stack" data-player-id="${player.id}">
      <div class="field">
        <label for="edit-player-name">Nome</label>
        <input id="edit-player-name" name="name" type="text" class="input" value="${escapeHtml(player.name)}" required />
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" style="flex:1" data-close-modal>Cancelar</button>
        <button type="submit" class="btn btn-primary" style="flex:1">Salvar</button>
      </div>
    </form>
  `);
}

function isIosDevice() {
  const ua = navigator.userAgent || '';
  return (
    /iphone|ipad|ipod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIosInAppOrNonSafari() {
  const ua = navigator.userAgent || '';
  return isIosDevice() && /CriOS|FxiOS|EdgiOS|WhatsApp|Instagram|FBAN|FBAV|Line/i.test(ua);
}

function openInstallGuideModal() {
  const ios = isIosDevice();
  const nonSafariIos = isIosInAppOrNonSafari();
  const shareSvg = `<span class="ios-inline-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg></span>`;
  const plusSvg = `<span class="ios-inline-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8"/><path d="M8 12h8"/></svg></span>`;

  openModal(`
    <div class="modal-header">
      <h3>📲 Instalar LeilãoApp</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>

    ${
      ios
        ? `
      <p class="section-subtitle">No iPhone e iPad, a Apple não mostra um botão automático — a instalação é feita direto pelo menu de compartilhamento do <strong>Safari</strong>:</p>
      ${
        nonSafariIos
          ? `<div class="ios-warning" style="margin-bottom:12px;">
              <strong>Atenção:</strong> parece que você abriu este link fora do Safari (ex.: WhatsApp, Instagram ou Chrome). Toque em <strong>Abrir no Safari</strong> primeiro para ver a opção de instalar!
            </div>`
          : ''
      }
      <div class="ios-steps">
        <div class="ios-step">
          <span class="ios-step-num">1</span>
          <div class="ios-step-text">Abra este site no <strong>Safari</strong> e toque no botão <strong>Compartilhar</strong> ${shareSvg} na barra inferior (ou no menu <strong>•••</strong> em iOS mais recentes).</div>
        </div>
        <div class="ios-step">
          <span class="ios-step-num">2</span>
          <div class="ios-step-text">Role a lista para baixo e toque em <strong>Adicionar à Tela de Início</strong> ${plusSvg}.</div>
        </div>
        <div class="ios-step">
          <span class="ios-step-num">3</span>
          <div class="ios-step-text">Deixe a opção <strong>Abrir como App da Web</strong> ativada (se aparecer) e toque em <strong>Adicionar</strong> no canto superior direito.</div>
        </div>
      </div>
    `
        : `
      <p class="section-subtitle">Instale o <strong>LeilãoApp</strong> como aplicativo em tela cheia com funcionamento offline:</p>
      <div class="ios-steps">
        <div class="ios-step">
          <span class="ios-step-num">1</span>
          <div class="ios-step-text"><strong>Android (Chrome):</strong> toque no menu <strong>⋮</strong> (canto superior direito) e escolha <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.</div>
        </div>
        <div class="ios-step">
          <span class="ios-step-num">2</span>
          <div class="ios-step-text"><strong>iPhone / iPad (Safari):</strong> toque em <strong>Compartilhar</strong> ${shareSvg} → role para baixo → <strong>Adicionar à Tela de Início</strong> ${plusSvg} → <strong>Adicionar</strong>.</div>
        </div>
      </div>
    `
    }

    <div class="modal-footer">
      <button type="button" class="btn btn-primary btn-block" data-close-modal>Entendi</button>
    </div>
  `);
}

function openNewGameModal() {
  openModal(`
    <div class="modal-header">
      <h3>🔄 Iniciar Novo Jogo</h3>
      <button type="button" class="modal-close" data-close-modal>✕</button>
    </div>
    <p class="section-subtitle">Escolha como deseja começar a nova partida de leilão:</p>

    <div class="form-stack">
      <div class="field">
        <label for="modal-newgame-balance">Saldo inicial por jogador para a nova partida</label>
        <div class="input-currency-wrap">
          <span class="input-currency-prefix">R$</span>
          <input
            id="modal-newgame-balance"
            type="text"
            inputmode="decimal"
            class="input input-currency"
            value="${formatCurrencyInput(state.defaultStartingBalance)}"
          />
        </div>
      </div>

      <button type="button" class="option-card" data-start-new-game="keep_all">
        <span class="option-card-icon">🔁</span>
        <div>
          <div class="option-card-title">Mesmo grupo e mesmos itens</div>
          <div class="option-card-desc">Mantém o leiloeiro, os ${state.players.length} jogadores e os ${state.items.length} itens. Zera lances/arremates e restaura o saldo inicial.</div>
        </div>
      </button>

      <button type="button" class="option-card" data-start-new-game="keep_players">
        <span class="option-card-icon">🎁</span>
        <div>
          <div class="option-card-title">Mesmos jogadores, novos itens</div>
          <div class="option-card-desc">Mantém o leiloeiro e os jogadores com saldo restaurado, mas limpa a lista de itens para cadastrar novos brindes.</div>
        </div>
      </button>

      <button type="button" class="option-card danger" data-start-new-game="fresh">
        <span class="option-card-icon">✨</span>
        <div>
          <div class="option-card-title">Começar totalmente do zero</div>
          <div class="option-card-desc">Limpa leiloeiro, jogadores, itens e histórico para cadastrar um jogo completamente novo.</div>
        </div>
      </button>

      <button type="button" class="btn btn-secondary btn-block" data-close-modal>Cancelar</button>
    </div>
  `);
}

function openSoldCelebrationModal({ item, winner, winningBid, alreadyDebited }) {
  const nextPending = state.items.find((i) => i.status === 'pending');
  openModal(
    `
    <div class="celebration-badge">🔨 VENDIDO!</div>
    <div class="celebration-emoji">${escapeHtml(item.emoji)}</div>
    <h3 class="celebration-title">${escapeHtml(item.name)}</h3>
    <p class="celebration-winner">Arrematado por <strong>${escapeHtml(winner.name)}</strong></p>
    <div class="celebration-price">${formatBRL(winningBid.amount)}</div>
    <p class="celebration-note">
      ${
        alreadyDebited
          ? `Valor já debitado no lance · Novo saldo de ${escapeHtml(winner.name)}: ${formatBRL(winner.balance)}`
          : `Valor debitado do saldo · Novo saldo de ${escapeHtml(winner.name)}: ${formatBRL(winner.balance)}`
      }
      <br />Leiloeiro: ${escapeHtml(state.auctioneerName)}
    </p>
    <div class="form-stack">
      ${
        nextPending
          ? `<button type="button" class="btn btn-gold btn-block" data-action="start-next-after-sold" data-item-id="${nextPending.id}">▶ Próximo Item: ${escapeHtml(nextPending.name)}</button>`
          : ''
      }
      <button type="button" class="btn btn-secondary btn-block" data-close-modal>Continuar</button>
    </div>
  `,
    { celebration: true }
  );
}

// ---------- Main Render ----------

function render() {
  renderShell();

  if (!state.auctioneerName) {
    els.main.innerHTML = renderOnboarding();
    return;
  }

  switch (ui.tab) {
    case 'itens':
      els.main.innerHTML = renderItensTab();
      break;
    case 'jogadores':
      els.main.innerHTML = renderJogadoresTab();
      break;
    case 'resumo':
      els.main.innerHTML = renderResumoTab();
      break;
    case 'pregao':
    default:
      els.main.innerHTML = renderPregaoTab();
      break;
  }
}

// ---------- Summary Export Helpers ----------

function buildTextSummary() {
  const s = getEventSummary(state);
  const soldItems = state.items.filter((i) => i.status === 'sold');
  const lines = [
    `🔨 RESUMO DO LEILÃO`,
    `Leiloeiro: ${state.auctioneerName}`,
    `Total Arrematado: ${formatBRL(s.totalArrematado)}`,
    `Total Debitado (lances + arremates): ${formatBRL(s.totalDebitado)}`,
    `Recargas Adquiridas: ${formatBRL(s.totalRecargas)}`,
    `Brindes Entregues: ${s.soldCount}/${s.totalItems}`,
    ``,
    `🎁 BRINDES ARREMATADOS:`,
    ...(soldItems.length
      ? soldItems.map((i) => {
          const w = getPlayerById(state, i.winnerPlayerId);
          return `- ${i.emoji} ${i.name}: ${w?.name || '—'} (${formatBRL(i.winningAmount)})`;
        })
      : ['- Nenhum brinde arrematado ainda.']),
    ``,
    `👥 SALDOS DOS PARTICIPANTES:`,
    ...(state.players.length
      ? state.players.map(
          (p) =>
            `- ${p.name}: Saldo ${formatBRL(p.balance)} | Brindes: ${getPlayerWonItems(state, p.id).length} | Gasto: ${formatBRL(getPlayerTotalSpent(state, p.id))}`
        )
      : ['- Nenhum participante cadastrado.']),
  ];
  return lines.join('\n');
}

function downloadJsonBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `leilao-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- Event Listeners ----------

els.auctioneerChip.addEventListener('click', () => {
  openAuctioneerModal();
});

els.btnNewGame.addEventListener('click', () => {
  openNewGameModal();
});

els.bottomNav.addEventListener('click', (e) => {
  const btn = e.target.closest('.nav-tab');
  if (!btn) return;
  setTab(btn.dataset.tab);
});

els.modalRoot.addEventListener('click', (e) => {
  if (e.target === els.modalRoot || e.target.closest('[data-close-modal]')) {
    closeModal();
    return;
  }

  const fillBtn = e.target.closest('[data-fill-input]');
  if (fillBtn) {
    const input = document.getElementById(fillBtn.dataset.fillInput);
    if (input) input.value = formatCurrencyInput(Number(fillBtn.dataset.cents));
    return;
  }

  const topupChip = e.target.closest('[data-fill-topup]');
  if (topupChip) {
    const cents = Number(topupChip.dataset.fillTopup);
    const input = document.getElementById('modal-topup-amount');
    const form = document.getElementById('form-topup');
    const preview = document.getElementById('topup-preview-total');
    if (input) input.value = formatCurrencyInput(cents);
    if (form && preview) {
      preview.textContent = formatBRL(Number(form.dataset.currentBalance) + cents);
    }
    return;
  }

  const newGameBtn = e.target.closest('[data-start-new-game]');
  if (newGameBtn) {
    const mode = newGameBtn.dataset.startNewGame;
    const balanceInput = document.getElementById('modal-newgame-balance');
    const parsedBalance = balanceInput ? parseBRLToCents(balanceInput.value) : state.defaultStartingBalance;
    if (parsedBalance === null || parsedBalance < 0) {
      showToast('Informe um saldo inicial válido.', 'error');
      return;
    }

    const res = startNewGame(state, { mode, startingBalance: parsedBalance });
    if (!res.ok) {
      showToast(res.error, 'error');
      return;
    }
    closeModal();
    ui.expandedPlayers.clear();
    ui.selectedBidderId = null;
    ui.lastActiveItemId = null;
    ui.lastHighestBidId = null;
    ui.tab = mode === 'keep_players' ? 'itens' : 'pregao';
    commit(res.state);

    const msg =
      mode === 'fresh'
        ? 'Novo jogo iniciado do zero!'
        : mode === 'keep_players'
        ? `Novo jogo iniciado! Cadastre os novos itens (saldo ${formatBRL(parsedBalance)}).`
        : `Novo jogo iniciado com saldo de ${formatBRL(parsedBalance)} por jogador!`;
    showToast(msg, 'success');
    return;
  }

  const nextSoldBtn = e.target.closest('[data-action="start-next-after-sold"]');
  if (nextSoldBtn) {
    const res = startItemAuction(state, nextSoldBtn.dataset.itemId);
    closeModal();
    if (res.ok) {
      commit(res.state);
      showToast(`Pregão iniciado: ${res.item.name}`, 'success');
    } else {
      showToast(res.error, 'error');
    }
  }
});

els.modalRoot.addEventListener('input', (e) => {
  if (e.target.id === 'modal-topup-amount') {
    const form = document.getElementById('form-topup');
    const preview = document.getElementById('topup-preview-total');
    if (form && preview) {
      const parsed = parseBRLToCents(e.target.value) || 0;
      preview.textContent = formatBRL(Number(form.dataset.currentBalance) + parsed);
    }
  }
});

els.modalRoot.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.id === 'form-edit-auctioneer') {
    const res = setAuctioneer(state, form.name.value);
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    commit(res.state);
    showToast(`Leiloeiro atualizado: ${res.state.auctioneerName}`, 'success');
    return;
  }

  if (form.id === 'form-default-balance') {
    const cents = parseBRLToCents(form.amount.value);
    if (cents === null) return showToast('Informe um valor válido.', 'error');
    const res = setDefaultStartingBalance(state, cents);
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    commit(res.state);
    showToast(`Valor padrão atualizado para ${formatBRL(cents)}`, 'success');
    return;
  }

  if (form.id === 'form-topup') {
    const cents = parseBRLToCents(form.amount.value);
    if (cents === null || cents <= 0) return showToast('Informe um valor de recarga válido.', 'error');
    const res = topUpPlayer(state, {
      playerId: form.dataset.playerId,
      amount: cents,
      note: form.note.value,
    });
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    commit(res.state);
    showToast(`+${formatBRL(cents)} adicionados para ${res.player.name}!`, 'success');
    return;
  }

  if (form.id === 'form-edit-item') {
    const minBid = parseBRLToCents(form.minBid.value);
    if (minBid === null || minBid <= 0) return showToast('Informe um lance mínimo válido.', 'error');
    const res = updateItem(state, form.dataset.itemId, {
      name: form.name.value,
      minBid,
      description: form.description.value,
    });
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    commit(res.state);
    showToast('Item atualizado com sucesso!', 'success');
    return;
  }

  if (form.id === 'form-edit-player') {
    const res = updatePlayerName(state, form.dataset.playerId, form.name.value);
    if (!res.ok) return showToast(res.error, 'error');
    closeModal();
    commit(res.state);
    showToast('Nome atualizado!', 'success');
  }
});

// Main Content Delegated Clicks
els.main.addEventListener('click', async (e) => {
  const goTab = e.target.closest('[data-go-tab]');
  if (goTab) {
    setTab(goTab.dataset.goTab);
    return;
  }

  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'select-bidder': {
      ui.selectedBidderId = target.dataset.playerId;
      render();
      break;
    }
    case 'set-bid-amount': {
      ui.bidAmountCents = Number(target.dataset.amount);
      render();
      break;
    }
    case 'open-topup': {
      openTopUpModal(target.dataset.playerId);
      break;
    }
    case 'open-default-balance': {
      openDefaultBalanceModal();
      break;
    }
    case 'open-edit-auctioneer': {
      openAuctioneerModal();
      break;
    }
    case 'open-new-game': {
      openNewGameModal();
      break;
    }
    case 'open-install-guide': {
      if (ui.deferredInstallPrompt) {
        els.btnInstallPwa.click();
      } else {
        openInstallGuideModal();
      }
      break;
    }
    case 'pick-emoji': {
      ui.newItemEmoji = target.dataset.emoji;
      els.main.querySelectorAll('.emoji-btn').forEach((b) => {
        b.classList.toggle('selected', b.dataset.emoji === ui.newItemEmoji);
      });
      break;
    }
    case 'filter-items': {
      ui.itemFilter = target.dataset.filter;
      render();
      break;
    }
    case 'start-item': {
      const res = startItemAuction(state, target.dataset.itemId);
      if (!res.ok) return showToast(res.error, 'error');
      ui.tab = 'pregao';
      commit(res.state);
      showToast(`Pregão iniciado: ${res.item.name}`, 'success');
      break;
    }
    case 'pause-item': {
      const res = pauseActiveItem(state, target.dataset.itemId);
      if (!res.ok) return showToast(res.error, 'error');
      commit(res.state);
      showToast('Pregão pausado. Item voltou para a fila.', 'info');
      break;
    }
    case 'undo-last-bid': {
      const res = undoLastBid(state, { itemId: target.dataset.itemId });
      if (!res.ok) return showToast(res.error, 'error');
      commit(res.state);
      showToast(
        res.removed.debited
          ? 'Último lance desfeito e saldo estornado.'
          : 'Último lance desfeito.',
        'warning'
      );
      break;
    }
    case 'debit-bid': {
      const res = debitBid(state, {
        itemId: target.dataset.itemId,
        bidId: target.dataset.bidId,
      });
      if (!res.ok) {
        showToast(res.error, 'error');
        if (res.code === 'INSUFFICIENT_BALANCE') {
          openTopUpModal(res.playerId);
        }
        return;
      }
      commit(res.state);
      showToast(`${formatBRL(res.bid.amount)} debitado de ${res.player.name}!`, 'success');
      break;
    }
    case 'refund-bid': {
      const res = refundBidDebit(state, {
        itemId: target.dataset.itemId,
        bidId: target.dataset.bidId,
      });
      if (!res.ok) return showToast(res.error, 'error');
      commit(res.state);
      showToast(`${formatBRL(res.bid.amount)} estornado para ${res.player.name}.`, 'warning');
      break;
    }
    case 'close-auction': {
      const res = closeItemAuction(state, { itemId: target.dataset.itemId });
      if (!res.ok) {
        showToast(res.error, 'error');
        if (res.code === 'INSUFFICIENT_BALANCE') {
          openTopUpModal(res.playerId);
        }
        return;
      }
      commit(res.state);
      openSoldCelebrationModal(res);
      break;
    }
    case 'edit-item': {
      openEditItemModal(target.dataset.itemId);
      break;
    }
    case 'delete-item': {
      const res = removeItem(state, target.dataset.itemId);
      if (!res.ok) return showToast(res.error, 'error');
      commit(res.state);
      showToast('Item removido.', 'info');
      break;
    }
    case 'toggle-player-details': {
      const pid = target.dataset.playerId;
      if (ui.expandedPlayers.has(pid)) ui.expandedPlayers.delete(pid);
      else ui.expandedPlayers.add(pid);
      render();
      break;
    }
    case 'edit-player': {
      openEditPlayerModal(target.dataset.playerId);
      break;
    }
    case 'delete-player': {
      const res = removePlayer(state, target.dataset.playerId);
      if (!res.ok) return showToast(res.error, 'error');
      ui.expandedPlayers.delete(target.dataset.playerId);
      commit(res.state);
      showToast('Participante removido.', 'info');
      break;
    }
    case 'copy-summary': {
      const text = buildTextSummary();
      try {
        await navigator.clipboard.writeText(text);
        showToast('Resumo copiado para a área de transferência!', 'success');
      } catch {
        showToast('Não foi possível copiar automaticamente.', 'warning');
      }
      break;
    }
    case 'export-json': {
      downloadJsonBackup();
      showToast('Backup JSON baixado!', 'success');
      break;
    }
    case 'reset-keep-people': {
      if (
        !window.confirm(
          `Reiniciar o leilão? Todos os itens voltarão para a fila e os jogadores receberão novamente ${formatBRL(state.defaultStartingBalance)}.`
        )
      ) {
        return;
      }
      const res = resetAuctionKeepPeople(state);
      commit(res.state);
      showToast('Novo leilão pronto!', 'success');
      break;
    }
    case 'clear-all': {
      if (
        !window.confirm(
          'Apagar TODOS os dados (leiloeiro, jogadores, itens e histórico)? Esta ação não pode ser desfeita.'
        )
      ) {
        return;
      }
      ui.expandedPlayers.clear();
      ui.selectedBidderId = null;
      ui.tab = 'pregao';
      commit(createInitialState());
      showToast('Todos os dados foram apagados.', 'warning');
      break;
    }
  }
});

// Delegated Input & Change Events in Main
els.main.addEventListener('change', (e) => {
  if (e.target.id === 'toggle-auto-debit') {
    const res = setAutoDebitOnBid(state, e.target.checked);
    commit(res.state);
    showToast(
      e.target.checked
        ? 'Débito automático por lance ativado.'
        : 'Débito manual/no arremate ativado.',
      'info'
    );
  }
});

els.main.addEventListener('input', (e) => {
  if (e.target.id === 'input-bid-amount') {
    const parsed = parseBRLToCents(e.target.value);
    if (parsed !== null) {
      ui.bidAmountCents = parsed;
      // Update button text smoothly without re-rendering full DOM while typing
      const form = document.getElementById('form-place-bid');
      const submitBtn = form?.querySelector('button[type="submit"]');
      const selectedPlayer = getPlayerById(state, ui.selectedBidderId);
      if (submitBtn && selectedPlayer) {
        const insufficient = parsed > selectedPlayer.balance;
        submitBtn.disabled = insufficient || parsed <= 0;
        submitBtn.textContent = state.autoDebitOnBid
          ? `💳 Registrar e Debitar Lance (${formatBRL(parsed)})`
          : `✋ Registrar Lance (${formatBRL(parsed)})`;
      }
    }
  }
});

// Delegated Form Submissions in Main
els.main.addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;

  if (form.id === 'form-onboarding') {
    const res = setAuctioneer(state, form.auctioneerName.value);
    if (!res.ok) return showToast(res.error, 'error');
    commit(res.state);
    showToast(`Bem-vindo, ${res.state.auctioneerName}!`, 'success');
    return;
  }

  if (form.id === 'form-add-player') {
    const cents = parseBRLToCents(form.initialBalance.value);
    if (cents === null) return showToast('Informe um valor inicial válido.', 'error');
    const res = addPlayer(state, {
      name: form.name.value,
      initialBalance: cents,
    });
    if (!res.ok) return showToast(res.error, 'error');
    commit(res.state);
    showToast(`${res.player.name} entrou com ${formatBRL(res.player.balance)}!`, 'success');
    return;
  }

  if (form.id === 'form-add-item') {
    const minBid = parseBRLToCents(form.minBid.value);
    if (minBid === null || minBid <= 0) return showToast('Informe um lance mínimo válido.', 'error');
    const res = addItem(state, {
      name: form.name.value,
      minBid,
      emoji: ui.newItemEmoji,
      description: form.description.value,
    });
    if (!res.ok) return showToast(res.error, 'error');
    commit(res.state);
    showToast(`Item "${res.item.name}" cadastrado!`, 'success');
    return;
  }

  if (form.id === 'form-place-bid') {
    const amount = parseBRLToCents(form.amount.value);
    if (amount === null || amount <= 0) {
      return showToast('Informe um valor de lance válido.', 'error');
    }
    const res = placeBid(state, {
      itemId: form.dataset.itemId,
      playerId: ui.selectedBidderId,
      amount,
      debitNow: state.autoDebitOnBid,
    });
    if (!res.ok) {
      showToast(res.error, 'error');
      if (res.code === 'INSUFFICIENT_BALANCE') {
        openTopUpModal(res.playerId);
      }
      return;
    }
    commit(res.state);
    showToast(
      res.bid.debited
        ? `Lance de ${formatBRL(res.bid.amount)} por ${res.player.name} (debitado!)`
        : `Lance de ${formatBRL(res.bid.amount)} registrado para ${res.player.name}!`,
      'success'
    );
  }
});

// ---------- PWA Install (Android & iOS) + Offline Indicator + SW ----------

function setupPwa() {
  // Register Service Worker
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Android / Chrome Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    ui.deferredInstallPrompt = e;
    els.btnInstallPwa.classList.remove('hidden');
  });

  els.btnInstallPwa.addEventListener('click', async () => {
    if (ui.deferredInstallPrompt) {
      ui.deferredInstallPrompt.prompt();
      const { outcome } = await ui.deferredInstallPrompt.userChoice;
      ui.deferredInstallPrompt = null;
      els.btnInstallPwa.classList.add('hidden');
      if (outcome === 'accepted') {
        showToast('Aplicativo instalado com sucesso!', 'success');
      }
      return;
    }
    openInstallGuideModal();
  });

  window.addEventListener('appinstalled', () => {
    els.btnInstallPwa.classList.add('hidden');
    ui.deferredInstallPrompt = null;
  });

  // iOS Safari Standalone Hint & Topbar Install Button
  const isIos = isIosDevice();
  const isStandalone = isStandaloneMode();
  const dismissed = localStorage.getItem('leilao_ios_hint_dismissed') === '1';

  if (isIos && !isStandalone) {
    els.btnInstallPwa.classList.remove('hidden');
    if (!dismissed) {
      els.iosInstallBanner.classList.remove('hidden');
    }
  }

  els.iosInstallBanner.addEventListener('click', (e) => {
    if (e.target.closest('#btn-dismiss-ios')) return;
    openInstallGuideModal();
  });

  els.btnDismissIos.addEventListener('click', () => {
    els.iosInstallBanner.classList.add('hidden');
    localStorage.setItem('leilao_ios_hint_dismissed', '1');
  });

  // Online / Offline indicator
  const syncOnline = () => {
    els.offlineBadge.classList.toggle('hidden', navigator.onLine);
  };
  window.addEventListener('online', syncOnline);
  window.addEventListener('offline', syncOnline);
  syncOnline();
}

// ---------- Boot ----------

setupPwa();
render();
