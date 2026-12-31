export const STORAGE_KEY = 'leilao_pwa_state_v1';
export const DEFAULT_STARTING_BALANCE = 200000; // R$ 2.000,00 in cents

export const AVATAR_COLORS = [
  '#2563EB', // Royal Blue
  '#D97706', // Amber Gold
  '#059669', // Emerald
  '#7C3AED', // Violet
  '#DC2626', // Crimson
  '#0891B2', // Cyan
  '#DB2777', // Pink
  '#4F46E5', // Indigo
  '#EA580C', // Orange
  '#0D9488', // Teal
];

export const ITEM_EMOJIS = [
  '🎁', '🏆', '📱', '🎧', '⌚', '🍾', '🍫', '🎟️', '👜', '🎮', '☕', '💎', '🖼️', '🚲', '🎉', '🛍️',
];

function makeId(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function nowIso() {
  return new Date().toISOString();
}

export function createInitialState() {
  return {
    version: 1,
    auctioneerName: '',
    defaultStartingBalance: DEFAULT_STARTING_BALANCE,
    autoDebitOnBid: false,
    players: [],
    items: [],
    transactions: [],
  };
}

export function cloneState(state) {
  return structuredClone(state);
}

export function loadState(storage = globalThis.localStorage) {
  try {
    if (!storage) return createInitialState();
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    return normalizeState(parsed);
  } catch {
    return createInitialState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    if (!storage) return;
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function normalizeState(raw) {
  const base = createInitialState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: 1,
    auctioneerName: typeof raw.auctioneerName === 'string' ? raw.auctioneerName.trim() : '',
    defaultStartingBalance:
      Number.isInteger(raw.defaultStartingBalance) && raw.defaultStartingBalance >= 0
        ? raw.defaultStartingBalance
        : DEFAULT_STARTING_BALANCE,
    autoDebitOnBid: Boolean(raw.autoDebitOnBid),
    players: Array.isArray(raw.players) ? raw.players : [],
    items: Array.isArray(raw.items) ? raw.items : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
  };
}

// ---------- Selectors ----------

export function getPlayerById(state, playerId) {
  return state.players.find((p) => p.id === playerId) || null;
}

export function getItemById(state, itemId) {
  return state.items.find((i) => i.id === itemId) || null;
}

export function getActiveItem(state) {
  return state.items.find((i) => i.status === 'active') || null;
}

export function getHighestBid(item) {
  if (!item || !Array.isArray(item.bids) || item.bids.length === 0) return null;
  return item.bids.reduce((best, b) => (b.amount > best.amount ? b : best), item.bids[0]);
}

export function getMinimumNextBid(item) {
  if (!item) return 0;
  const highest = getHighestBid(item);
  if (!highest) return item.minBid;
  return highest.amount + 100; // At least +R$ 1,00 above current highest
}

export function getPlayerWonItems(state, playerId) {
  return state.items.filter((i) => i.status === 'sold' && i.winnerPlayerId === playerId);
}

export function getPlayerTransactions(state, playerId) {
  return state.transactions
    .filter((t) => t.playerId === playerId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getPlayerTotalSpent(state, playerId) {
  return state.transactions
    .filter((t) => t.playerId === playerId && (t.type === 'bid_debit' || t.type === 'win_debit' || t.type === 'bid_refund'))
    .reduce((acc, t) => acc - t.amount, 0); // debits are negative, refunds are positive
}

export function getPlayerTotalTopUps(state, playerId) {
  return state.transactions
    .filter((t) => t.playerId === playerId && t.type === 'topup')
    .reduce((acc, t) => acc + t.amount, 0);
}

export function getEventSummary(state) {
  const soldItems = state.items.filter((i) => i.status === 'sold');
  const pendingItems = state.items.filter((i) => i.status === 'pending');
  const activeItem = getActiveItem(state);
  const totalArrematado = soldItems.reduce((sum, i) => sum + (i.winningAmount || 0), 0);
  const totalDebitado = state.transactions
    .filter((t) => t.type === 'bid_debit' || t.type === 'win_debit' || t.type === 'bid_refund')
    .reduce((sum, t) => sum - t.amount, 0);
  const totalRecargas = state.transactions
    .filter((t) => t.type === 'topup')
    .reduce((sum, t) => sum + t.amount, 0);
  const totalSaldoDisponivel = state.players.reduce((sum, p) => sum + p.balance, 0);
  const totalLances = state.items.reduce((sum, i) => sum + (i.bids?.length || 0), 0);

  return {
    totalPlayers: state.players.length,
    totalItems: state.items.length,
    soldCount: soldItems.length,
    pendingCount: pendingItems.length,
    hasActiveItem: Boolean(activeItem),
    totalArrematado,
    totalDebitado,
    totalRecargas,
    totalSaldoDisponivel,
    totalLances,
  };
}

// ---------- Mutations (pure: return { ok, state, error?, ... }) ----------

export function setAuctioneer(state, name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe o nome do leiloeiro.' };
  }
  const next = cloneState(state);
  next.auctioneerName = trimmed;
  return { ok: true, state: next };
}

export function setDefaultStartingBalance(state, cents) {
  if (!Number.isInteger(cents) || cents < 0) {
    return { ok: false, error: 'Informe um valor inicial válido.' };
  }
  const next = cloneState(state);
  next.defaultStartingBalance = cents;
  return { ok: true, state: next };
}

export function setAutoDebitOnBid(state, enabled) {
  const next = cloneState(state);
  next.autoDebitOnBid = Boolean(enabled);
  return { ok: true, state: next };
}

export function addPlayer(state, { name, initialBalance }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe o nome do participante.' };
  }
  const balance =
    initialBalance === undefined || initialBalance === null
      ? state.defaultStartingBalance
      : initialBalance;
  if (!Number.isInteger(balance) || balance < 0) {
    return { ok: false, error: 'Informe um saldo inicial válido.' };
  }

  const next = cloneState(state);
  const exists = next.players.some(
    (p) => p.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (exists) {
    return { ok: false, error: `Já existe um participante chamado "${trimmed}".` };
  }

  const id = makeId('p');
  const createdAt = nowIso();
  const color = AVATAR_COLORS[next.players.length % AVATAR_COLORS.length];

  const player = {
    id,
    name: trimmed,
    color,
    initialBalance: balance,
    balance,
    createdAt,
  };
  next.players.push(player);

  if (balance > 0) {
    next.transactions.push({
      id: makeId('t'),
      playerId: id,
      type: 'initial',
      amount: balance,
      balanceAfter: balance,
      note: 'Saldo inicial do leilão',
      itemId: null,
      bidId: null,
      createdAt,
    });
  }

  return { ok: true, state: next, player };
}

export function updatePlayerName(state, playerId, name) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe o nome do participante.' };
  }
  const next = cloneState(state);
  const player = next.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Participante não encontrado.' };

  const duplicate = next.players.some(
    (p) => p.id !== playerId && p.name.toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: `Já existe um participante chamado "${trimmed}".` };
  }
  player.name = trimmed;
  return { ok: true, state: next, player };
}

export function removePlayer(state, playerId) {
  const next = cloneState(state);
  const player = next.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Participante não encontrado.' };

  const hasWins = next.items.some((i) => i.winnerPlayerId === playerId);
  if (hasWins) {
    return {
      ok: false,
      error: 'Não é possível remover um participante que já arrematou brindes.',
    };
  }
  const hasBids = next.items.some((i) =>
    (i.bids || []).some((b) => b.playerId === playerId)
  );
  if (hasBids) {
    return {
      ok: false,
      error: 'Não é possível remover um participante que já possui lances registrados.',
    };
  }

  next.players = next.players.filter((p) => p.id !== playerId);
  next.transactions = next.transactions.filter((t) => t.playerId !== playerId);
  return { ok: true, state: next };
}

export function topUpPlayer(state, { playerId, amount, note }) {
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, error: 'Informe um valor de recarga maior que zero.' };
  }
  const next = cloneState(state);
  const player = next.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Participante não encontrado.' };

  player.balance += amount;
  const tx = {
    id: makeId('t'),
    playerId,
    type: 'topup',
    amount,
    balanceAfter: player.balance,
    note: String(note || '').trim() || 'Aquisição de mais saldo',
    itemId: null,
    bidId: null,
    createdAt: nowIso(),
  };
  next.transactions.push(tx);
  return { ok: true, state: next, player, transaction: tx };
}

export function addItem(state, { name, minBid, emoji = '🎁', description = '' }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe o nome do item a ser leiloado.' };
  }
  if (!Number.isInteger(minBid) || minBid <= 0) {
    return { ok: false, error: 'Informe um lance mínimo maior que zero.' };
  }

  const next = cloneState(state);
  const item = {
    id: makeId('i'),
    name: trimmed,
    description: String(description || '').trim(),
    emoji: emoji || '🎁',
    minBid,
    status: 'pending',
    bids: [],
    winnerPlayerId: null,
    winningBidId: null,
    winningAmount: 0,
    soldAt: null,
    soldBy: '',
    createdAt: nowIso(),
  };
  next.items.push(item);
  return { ok: true, state: next, item };
}

export function updateItem(state, itemId, { name, minBid, emoji, description }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Informe o nome do item.' };
  }
  if (!Number.isInteger(minBid) || minBid <= 0) {
    return { ok: false, error: 'Informe um lance mínimo maior que zero.' };
  }

  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status === 'sold') {
    return { ok: false, error: 'Itens já arrematados não podem ser editados.' };
  }
  if (item.bids.length > 0 && minBid > getHighestBid(item).amount) {
    return {
      ok: false,
      error: 'O lance mínimo não pode ser maior que o lance atual já registrado.',
    };
  }

  item.name = trimmed;
  item.minBid = minBid;
  if (emoji) item.emoji = emoji;
  if (description !== undefined) item.description = String(description).trim();
  return { ok: true, state: next, item };
}

export function removeItem(state, itemId) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status === 'sold') {
    return { ok: false, error: 'Não é possível excluir um item já arrematado.' };
  }
  if (item.bids.length > 0) {
    return {
      ok: false,
      error: 'Cancele ou encerre os lances deste item antes de excluí-lo.',
    };
  }
  next.items = next.items.filter((i) => i.id !== itemId);
  return { ok: true, state: next };
}

export function startItemAuction(state, itemId) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status === 'sold') {
    return { ok: false, error: 'Este item já foi arrematado.' };
  }

  const currentActive = next.items.find((i) => i.status === 'active' && i.id !== itemId);
  if (currentActive) {
    if (currentActive.bids.length > 0) {
      return {
        ok: false,
        error: `O item "${currentActive.name}" já tem lances em andamento. Arremate ou pause-o antes de trocar.`,
      };
    }
    currentActive.status = 'pending';
  }

  item.status = 'active';
  return { ok: true, state: next, item };
}

export function pauseActiveItem(state, itemId) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item || item.status !== 'active') {
    return { ok: false, error: 'Item não está em pregão.' };
  }
  item.status = 'pending';
  return { ok: true, state: next, item };
}

export function placeBid(state, { itemId, playerId, amount, debitNow }) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status !== 'active') {
    return { ok: false, error: 'Inicie o pregão deste item antes de registrar lances.' };
  }

  const player = next.players.find((p) => p.id === playerId);
  if (!player) return { ok: false, error: 'Selecione um participante válido.' };

  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, error: 'Informe um valor de lance válido.' };
  }

  const highest = getHighestBid(item);
  if (!highest) {
    if (amount < item.minBid) {
      return {
        ok: false,
        code: 'BELOW_MIN',
        error: `O primeiro lance deve ser de pelo menos o lance mínimo.`,
      };
    }
  } else if (amount <= highest.amount) {
    return {
      ok: false,
      code: 'NOT_HIGHEST',
      error: `O lance deve ser maior que o maior lance atual.`,
    };
  }

  if (player.balance < amount) {
    return {
      ok: false,
      code: 'INSUFFICIENT_BALANCE',
      missing: amount - player.balance,
      playerId: player.id,
      error: `${player.name} não possui saldo suficiente para este lance.`,
    };
  }

  const shouldDebit = debitNow === undefined ? next.autoDebitOnBid : Boolean(debitNow);
  const createdAt = nowIso();
  const bid = {
    id: makeId('b'),
    playerId: player.id,
    amount,
    debited: false,
    debitedAt: null,
    createdAt,
  };

  if (shouldDebit) {
    player.balance -= amount;
    bid.debited = true;
    bid.debitedAt = createdAt;
    next.transactions.push({
      id: makeId('t'),
      playerId: player.id,
      type: 'bid_debit',
      amount: -amount,
      balanceAfter: player.balance,
      note: `Lance debitado — ${item.name}`,
      itemId: item.id,
      bidId: bid.id,
      createdAt,
    });
  }

  item.bids.push(bid);
  return { ok: true, state: next, bid, player, item };
}

export function debitBid(state, { itemId, bidId }) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };

  const bid = item.bids.find((b) => b.id === bidId);
  if (!bid) return { ok: false, error: 'Lance não encontrado.' };
  if (bid.debited) {
    return { ok: false, error: 'Este lance já foi debitado.' };
  }

  const player = next.players.find((p) => p.id === bid.playerId);
  if (!player) return { ok: false, error: 'Participante não encontrado.' };

  if (player.balance < bid.amount) {
    return {
      ok: false,
      code: 'INSUFFICIENT_BALANCE',
      missing: bid.amount - player.balance,
      playerId: player.id,
      error: `${player.name} não possui saldo suficiente para debitar este lance.`,
    };
  }

  const now = nowIso();
  player.balance -= bid.amount;
  bid.debited = true;
  bid.debitedAt = now;

  next.transactions.push({
    id: makeId('t'),
    playerId: player.id,
    type: 'bid_debit',
    amount: -bid.amount,
    balanceAfter: player.balance,
    note: `Lance debitado — ${item.name}`,
    itemId: item.id,
    bidId: bid.id,
    createdAt: now,
  });

  return { ok: true, state: next, bid, player };
}

export function refundBidDebit(state, { itemId, bidId }) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status === 'sold' && item.winningBidId === bidId) {
    return { ok: false, error: 'Não é possível estornar o lance vencedor de um item já arrematado.' };
  }

  const bid = item.bids.find((b) => b.id === bidId);
  if (!bid) return { ok: false, error: 'Lance não encontrado.' };
  if (!bid.debited) {
    return { ok: false, error: 'Este lance não está debitado.' };
  }

  const player = next.players.find((p) => p.id === bid.playerId);
  if (!player) return { ok: false, error: 'Participante não encontrado.' };

  player.balance += bid.amount;
  bid.debited = false;
  bid.debitedAt = null;

  next.transactions.push({
    id: makeId('t'),
    playerId: player.id,
    type: 'bid_refund',
    amount: bid.amount,
    balanceAfter: player.balance,
    note: `Estorno de lance — ${item.name}`,
    itemId: item.id,
    bidId: bid.id,
    createdAt: nowIso(),
  });

  return { ok: true, state: next, bid, player };
}

export function undoLastBid(state, { itemId }) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item || item.status !== 'active') {
    return { ok: false, error: 'Item não está em pregão.' };
  }
  if (item.bids.length === 0) {
    return { ok: false, error: 'Não há lances para desfazer.' };
  }

  const removed = item.bids.pop();
  if (removed.debited) {
    const player = next.players.find((p) => p.id === removed.playerId);
    if (player) {
      player.balance += removed.amount;
      next.transactions.push({
        id: makeId('t'),
        playerId: player.id,
        type: 'bid_refund',
        amount: removed.amount,
        balanceAfter: player.balance,
        note: `Lance desfeito — ${item.name}`,
        itemId: item.id,
        bidId: removed.id,
        createdAt: nowIso(),
      });
    }
  }
  return { ok: true, state: next, removed };
}

export function closeItemAuction(state, { itemId }) {
  const next = cloneState(state);
  const item = next.items.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'Item não encontrado.' };
  if (item.status !== 'active') {
    return { ok: false, error: 'Este item não está em pregão.' };
  }

  const winningBid = getHighestBid(item);
  if (!winningBid) {
    return { ok: false, error: 'Registre pelo menos um lance antes de arrematar o item.' };
  }

  const winner = next.players.find((p) => p.id === winningBid.playerId);
  if (!winner) return { ok: false, error: 'Vencedor não encontrado.' };

  const now = nowIso();
  const alreadyDebited = Boolean(winningBid.debited);

  if (!alreadyDebited) {
    if (winner.balance < winningBid.amount) {
      return {
        ok: false,
        code: 'INSUFFICIENT_BALANCE',
        missing: winningBid.amount - winner.balance,
        playerId: winner.id,
        error: `${winner.name} não possui saldo suficiente para concluir o arremate. Faça uma recarga primeiro.`,
      };
    }
    winner.balance -= winningBid.amount;
    winningBid.debited = true;
    winningBid.debitedAt = now;

    next.transactions.push({
      id: makeId('t'),
      playerId: winner.id,
      type: 'win_debit',
      amount: -winningBid.amount,
      balanceAfter: winner.balance,
      note: `Arremate do brinde — ${item.name}`,
      itemId: item.id,
      bidId: winningBid.id,
      createdAt: now,
    });
  }

  item.status = 'sold';
  item.winnerPlayerId = winner.id;
  item.winningBidId = winningBid.id;
  item.winningAmount = winningBid.amount;
  item.soldAt = now;
  item.soldBy = next.auctioneerName;

  return {
    ok: true,
    state: next,
    item,
    winner,
    winningBid,
    alreadyDebited,
  };
}

export function resetAuctionKeepPeople(state) {
  return startNewGame(state, { mode: 'keep_all' });
}

/**
 * Starts a new auction game with one of three modes:
 * - 'keep_all': keeps auctioneer, players (resetting balances) and items (resetting to pending)
 * - 'keep_players': keeps auctioneer and players (resetting balances), clears items
 * - 'fresh': clears everything (auctioneer, players, items, transactions)
 */
export function startNewGame(state, { mode = 'keep_all', startingBalance } = {}) {
  if (mode === 'fresh') {
    const fresh = createInitialState();
    if (Number.isInteger(startingBalance) && startingBalance >= 0) {
      fresh.defaultStartingBalance = startingBalance;
    } else if (Number.isInteger(state.defaultStartingBalance)) {
      fresh.defaultStartingBalance = state.defaultStartingBalance;
    }
    return { ok: true, state: fresh };
  }

  const next = cloneState(state);
  if (startingBalance !== undefined && startingBalance !== null) {
    if (!Number.isInteger(startingBalance) || startingBalance < 0) {
      return { ok: false, error: 'Informe um valor inicial válido.' };
    }
    next.defaultStartingBalance = startingBalance;
  }

  const now = nowIso();
  next.transactions = [];
  next.players = next.players.map((p) => {
    const balance = next.defaultStartingBalance;
    if (balance > 0) {
      next.transactions.push({
        id: makeId('t'),
        playerId: p.id,
        type: 'initial',
        amount: balance,
        balanceAfter: balance,
        note: 'Saldo inicial (novo jogo)',
        itemId: null,
        bidId: null,
        createdAt: now,
      });
    }
    return {
      ...p,
      initialBalance: balance,
      balance,
    };
  });

  if (mode === 'keep_players') {
    next.items = [];
  } else {
    next.items = next.items.map((item) => ({
      ...item,
      status: 'pending',
      bids: [],
      winnerPlayerId: null,
      winningBidId: null,
      winningAmount: 0,
      soldAt: null,
      soldBy: '',
    }));
  }

  return { ok: true, state: next };
}
