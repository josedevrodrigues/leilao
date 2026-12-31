import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_STARTING_BALANCE,
  addItem,
  addPlayer,
  closeItemAuction,
  createInitialState,
  debitBid,
  getEventSummary,
  getHighestBid,
  getPlayerById,
  getPlayerWonItems,
  placeBid,
  refundBidDebit,
  resetAuctionKeepPeople,
  setAuctioneer,
  setAutoDebitOnBid,
  setDefaultStartingBalance,
  startItemAuction,
  startNewGame,
  topUpPlayer,
  undoLastBid,
} from '../public/js/store.js';

import { formatBRL, parseBRLToCents } from '../public/js/format.js';

test('parseBRLToCents and formatBRL handle pt-BR currency inputs', () => {
  assert.equal(parseBRLToCents('2.000,00'), 200000);
  assert.equal(parseBRLToCents('2000'), 200000);
  assert.equal(parseBRLToCents('R$ 150,50'), 15050);
  assert.equal(parseBRLToCents('2.000'), 200000);
  assert.equal(parseBRLToCents(''), null);
  assert.match(formatBRL(200000), /2\.000,00/);
});

test('full auction flow covering all 7 requirements', () => {
  // 1. Cadastro do Leiloeiro (só o nome)
  let state = createInitialState();
  assert.equal(state.defaultStartingBalance, DEFAULT_STARTING_BALANCE); // R$ 2.000,00

  let res = setAuctioneer(state, '   ');
  assert.equal(res.ok, false);

  res = setAuctioneer(state, 'João Leiloeiro');
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.auctioneerName, 'João Leiloeiro');

  // 2 & 3. Cadastro das pessoas e valor padrão R$ 2.000,00
  res = addPlayer(state, { name: 'Ana' });
  assert.equal(res.ok, true);
  const anaId = res.player.id;
  state = res.state;
  assert.equal(getPlayerById(state, anaId).balance, 200000);

  res = addPlayer(state, { name: 'Bruno' });
  assert.equal(res.ok, true);
  const brunoId = res.player.id;
  state = res.state;
  assert.equal(getPlayerById(state, brunoId).balance, 200000);

  // Change default balance for future players
  res = setDefaultStartingBalance(state, 300000);
  assert.equal(res.ok, true);
  state = res.state;

  res = addPlayer(state, { name: 'Carla' });
  assert.equal(res.ok, true);
  const carlaId = res.player.id;
  state = res.state;
  assert.equal(getPlayerById(state, carlaId).balance, 300000);

  // 4. Item a ser leiloado e lance mínimo
  res = addItem(state, { name: 'Fone Bluetooth', minBid: 50000, emoji: '🎧' });
  assert.equal(res.ok, true);
  const item1Id = res.item.id;
  state = res.state;

  res = startItemAuction(state, item1Id);
  assert.equal(res.ok, true);
  state = res.state;

  // Bid below minimum is rejected
  res = placeBid(state, { itemId: item1Id, playerId: anaId, amount: 40000, debitNow: false });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'BELOW_MIN');

  // 5. Lances com opção de debitar o valor do lance (manual e automático)
  // Ana bids R$ 500,00 without auto-debit
  res = placeBid(state, { itemId: item1Id, playerId: anaId, amount: 50000, debitNow: false });
  assert.equal(res.ok, true);
  const anaBidId = res.bid.id;
  state = res.state;
  assert.equal(getPlayerById(state, anaId).balance, 200000);

  // Manually debit Ana's bid (Req 5)
  res = debitBid(state, { itemId: item1Id, bidId: anaBidId });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(getPlayerById(state, anaId).balance, 150000);

  // Enable auto-debit on bid and Bruno bids R$ 800,00
  state = setAutoDebitOnBid(state, true).state;
  res = placeBid(state, { itemId: item1Id, playerId: brunoId, amount: 80000 });
  assert.equal(res.ok, true);
  assert.equal(res.bid.debited, true);
  state = res.state;
  assert.equal(getPlayerById(state, brunoId).balance, 120000);

  // Carla bids R$ 1.200,00 without immediate debit
  res = placeBid(state, { itemId: item1Id, playerId: carlaId, amount: 120000, debitNow: false });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(getPlayerById(state, carlaId).balance, 300000);

  // 6. Quem der o maior lance leva o brinde e tem o valor debitado do saldo
  res = closeItemAuction(state, { itemId: item1Id });
  assert.equal(res.ok, true);
  assert.equal(res.winner.id, carlaId);
  assert.equal(res.alreadyDebited, false);
  state = res.state;
  assert.equal(getPlayerById(state, carlaId).balance, 180000); // 3000 - 1200 = 1800
  assert.equal(getPlayerWonItems(state, carlaId).length, 1);

  // 7. Adquirir mais valores para jogar (Recarga)
  res = topUpPlayer(state, { playerId: brunoId, amount: 100000, note: 'Compra de fichas' });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(getPlayerById(state, brunoId).balance, 220000); // 1200 + 1000

  const summary = getEventSummary(state);
  assert.equal(summary.soldCount, 1);
  assert.equal(summary.totalArrematado, 120000);
  assert.equal(summary.totalRecargas, 100000);
  assert.equal(summary.totalDebitado, 50000 + 80000 + 120000);
});

test('winning bid already debited via per-bid debit is not double-charged on close', () => {
  let state = createInitialState();
  state = setAuctioneer(state, 'Maria').state;
  const p = addPlayer(state, { name: 'Lucas', initialBalance: 200000 });
  state = p.state;
  const itemRes = addItem(state, { name: 'Relógio', minBid: 100000 });
  state = itemRes.state;
  state = startItemAuction(state, itemRes.item.id).state;

  // Bid with debitNow = true
  const bidRes = placeBid(state, {
    itemId: itemRes.item.id,
    playerId: p.player.id,
    amount: 100000,
    debitNow: true,
  });
  assert.equal(bidRes.ok, true);
  state = bidRes.state;
  assert.equal(getPlayerById(state, p.player.id).balance, 100000);

  // Close auction -> should NOT charge another R$ 1.000,00
  const closeRes = closeItemAuction(state, { itemId: itemRes.item.id });
  assert.equal(closeRes.ok, true);
  assert.equal(closeRes.alreadyDebited, true);
  state = closeRes.state;
  assert.equal(getPlayerById(state, p.player.id).balance, 100000);
});

test('refund bid debit, undo last bid, and reset keep people work cleanly', () => {
  let state = createInitialState();
  state = setAuctioneer(state, 'Pedro').state;
  const p = addPlayer(state, { name: 'Sofia', initialBalance: 200000 });
  state = p.state;
  const it = addItem(state, { name: 'Cesta', minBid: 50000 });
  state = it.state;
  state = startItemAuction(state, it.item.id).state;

  const b1 = placeBid(state, { itemId: it.item.id, playerId: p.player.id, amount: 60000, debitNow: true });
  state = b1.state;
  assert.equal(getPlayerById(state, p.player.id).balance, 140000);

  // Refund debit
  const rf = refundBidDebit(state, { itemId: it.item.id, bidId: b1.bid.id });
  assert.equal(rf.ok, true);
  state = rf.state;
  assert.equal(getPlayerById(state, p.player.id).balance, 200000);

  // Debit again then undo last bid -> automatically refunds
  state = debitBid(state, { itemId: it.item.id, bidId: b1.bid.id }).state;
  assert.equal(getPlayerById(state, p.player.id).balance, 140000);
  const undo = undoLastBid(state, { itemId: it.item.id });
  assert.equal(undo.ok, true);
  state = undo.state;
  assert.equal(getPlayerById(state, p.player.id).balance, 200000);
  assert.equal(getHighestBid(state.items[0]), null);

  // Reset keep people
  const rst = resetAuctionKeepPeople(state);
  assert.equal(rst.ok, true);
  assert.equal(rst.state.players.length, 1);
  assert.equal(rst.state.players[0].balance, 200000);
});

test('startNewGame supports keep_all, keep_players, and fresh modes with custom balance', () => {
  let state = createInitialState();
  state = setAuctioneer(state, 'Carlos').state;
  const p = addPlayer(state, { name: 'Rafa', initialBalance: 200000 });
  state = p.state;
  const it = addItem(state, { name: 'Brinde 1', minBid: 50000 });
  state = it.state;
  state = startItemAuction(state, it.item.id).state;
  state = placeBid(state, { itemId: it.item.id, playerId: p.player.id, amount: 80000, debitNow: false }).state;
  state = closeItemAuction(state, { itemId: it.item.id }).state;
  assert.equal(getPlayerById(state, p.player.id).balance, 120000);

  // Mode 1: keep_all with new starting balance R$ 3.000,00
  const m1 = startNewGame(state, { mode: 'keep_all', startingBalance: 300000 });
  assert.equal(m1.ok, true);
  assert.equal(m1.state.auctioneerName, 'Carlos');
  assert.equal(m1.state.players.length, 1);
  assert.equal(m1.state.players[0].balance, 300000);
  assert.equal(m1.state.items.length, 1);
  assert.equal(m1.state.items[0].status, 'pending');
  assert.equal(m1.state.items[0].bids.length, 0);

  // Mode 2: keep_players clears items and resets balances
  const m2 = startNewGame(state, { mode: 'keep_players', startingBalance: 150000 });
  assert.equal(m2.ok, true);
  assert.equal(m2.state.auctioneerName, 'Carlos');
  assert.equal(m2.state.players.length, 1);
  assert.equal(m2.state.players[0].balance, 150000);
  assert.equal(m2.state.items.length, 0);

  // Mode 3: fresh wipes everything
  const m3 = startNewGame(state, { mode: 'fresh', startingBalance: 200000 });
  assert.equal(m3.ok, true);
  assert.equal(m3.state.auctioneerName, '');
  assert.equal(m3.state.players.length, 0);
  assert.equal(m3.state.items.length, 0);
  assert.equal(m3.state.transactions.length, 0);
});
