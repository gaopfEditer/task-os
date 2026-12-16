import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  DEFAULT_BASE_URL,
  DEFAULT_SOURCES,
  QUEUE_LIMIT,
  QUEUE_LIMIT_MAX,
  QUEUE_LIMIT_BY_RANGE,
  queueLimitForRange,
  STORAGE_KEYS,
  describeItem,
  splitCopyOpenNotionalMultipleLine,
  resolveFeedOrigin,
  isCdpRunSummary,
  isCdpFeedFragment,
  parseCdpItemId,
  enrichCdpSignalFields,
  formatCdpRunMainLine,
  buildCdpPlatformSummary,
  cdpSignalMissingHint,
  displayBaseUrl,
  footerRows,
  formatTime,
  clearDateTimeFormatCache,
  dateTimeFormatCacheSize,
  ingestPriorityFrame,
  isTradeCard,
  isSignalCard,
  latestSignalCard,
  truncateChannelName,
  compactHintSymbol,
  compactHintDirection,
  compactHintPrice,
  formatLatestCardHint,
  autoscriptOrderIdentityId,
  markSeen,
  mergeItems,
  normalizeBaseUrl,
  noticeForPriorityArrival,
  noticesForPriorityItems,
  shouldNotifyPriorityItem,
  consolidatePriorityNotices,
  PRIORITY_NOTIFY_SOURCE_GAP_MS,
  PRIORITY_LIVE_RENDER_COALESCE_MS,
  planPriorityLiveRender,
  parseNotifyFlag,
  parseOiReportQueue,
  parseQueueItems,
  parseSources,
  mapOiReportItem,
  withOiReportSource,
  arrangePrioritySources,
  arrangeSourcesForFooterTab,
  resolveFeedSourceDisplayName,
  copyLeadFavoriteFromItem,
  buildCopyLeadFavoriteIndex,
  withCopyLeadFavoriteStar,
  COPY_LEAD_FAVORITE_MARK,
  prioritySourceTab,
  parseFooterTabKey,
  PRIORITY_FOOTER_TABS,
  isLocalPrioritySourceId,
  isExtendedAutoscriptFeedSourceId,
  AUTOSCRIPT_CARD_SOURCE,
  AUTOSCRIPT_ORDER_SOURCE,
  AUTOSCRIPT_CDP_SOURCE,
  KOLVIP_AUTOTRADE_SOURCES,
  DISPLAY_TIME_ZONE,
  DEFAULT_ITEM_RANGE,
  LIST_FOLD_LIMIT,
  parseRangeKey,
  rangeOptionLabel,
  startOfHongKongDay,
  rangeStartMs,
  itemInRange,
  filterItemsByRange,
  parseTradeNumber,
  tradeRMultipleValue,
  isSettledEvaluatedTrade,
  isSettledTradeWin,
  sourceSettledTradeStats,
  parseFeedSourceCatalogStats,
  resolveSourceDisplayStats,
  dedupeCopyTradingItems,
  COPY_TRADING_DISPLAY_MERGE_WINDOW_MS,
  copyTradingDisplayMergeKey,
  mergeNearbyCopyTradingForDisplay,
  formatCopyTradingAddOnMarker,
  COPY_POSITION_REMAINING_FULL_THRESHOLD,
  computeCopyTradingPositionStateByItemId,
  computeCopyTradingLegDepthByItemId,
  formatCopyOpenMultipleLabel,
  copyTradingLegDepthForDisplayItem,
  copyDirectionPnlPct,
  formatCopyPnlPctDisplay,
  formatCopyContentRefForDisplay,
  resolveCopyCloseDisplayMetrics,
  mergeFeedCatalogSources,
  formatSourceStatsSuffix,
  formatSourceNameWithStats,
  foldList,
  autoscriptFeedSourcesUrl,
  autoscriptFeedWebSocketUrl,
  OI_REPORT_SOURCE,
  oiReportQueueUrl,
  priorityNotice,
  queueUrl,
  reconcilePriorityStore,
  replaceSourceItems,
  resolvePriorityConfig,
  seenSet,
  sourceCounts,
  buildSourceCountIndex,
  displayFeedItems,
  sourceCountsFromIndex,
  footerTabUnseenCounts,
  footerTabUnseenCount,
  itemBelongsToFeedSource,
  BINANCE_COPY_ROOT_SOURCE_ID,
  sourceLabelText,
  sourcesUrl,
  toWebSocketUrl,
  AUTOSCRIPT_FEED_BASE_CANDIDATES,
  AUTOSCRIPT_FEED_FRP_FALLBACK,
  AUTOSCRIPT_FEED_WS_RECONNECT_MS,
  preferRemoteAutoscriptFeed,
  buildAutoscriptFeedBaseCandidates,
  mergeRelayQueueWithLocalItems,
  mergeAutoscriptFeedSnapshot,
  buildAutoscriptFeedPollMergeOptions,
  itemSurvivesRelayKnownSources,
} from './priority-footer.js';

const trade = {
  id: 'c1',
  source: 'pangmao',
  createdAt: '2026-11-17T07:30:00.000Z',
  card: { symbol: 'BTC', direction: '多', title: '突破', body: '短线看多' },
  meta: { via: 'ocr', yield_pct: 1.25 },
};

const plain = {
  id: 'm1',
  source: 'pangmao',
  createdAt: '2026-11-17T07:31:00.000Z',
  card: { note: '不是卡片' },
  meta: {},
};

test('storage keys match the main-window crypto panel', () => {
  const src = readFileSync(new URL('./taskos-desktop.js', import.meta.url), 'utf8');
  assert.match(src, new RegExp(STORAGE_KEYS.baseUrl.replace(/\./g, '\\.')));
  assert.match(src, new RegExp(STORAGE_KEYS.secret.replace(/\./g, '\\.')));
});

test('normalizeBaseUrl keeps http(s) origin and path, drops secrets in the URL', () => {
  assert.equal(normalizeBaseUrl(' https://op.g.ezcoin.ink/ '), 'https://op.g.ezcoin.ink');
  assert.equal(normalizeBaseUrl('http://127.0.0.1:3000/'), 'http://127.0.0.1:3000');
  assert.equal(normalizeBaseUrl('https://example.com/relay/'), 'https://example.com/relay');
  assert.equal(normalizeBaseUrl('javascript:alert(1)'), '');
  assert.equal(normalizeBaseUrl('https://user:secret@example.com'), '');
  assert.equal(normalizeBaseUrl(''), '');
});

test('queue and websocket URLs follow the priority protocol', () => {
  assert.equal(
    sourcesUrl('https://op.g.ezcoin.ink/'),
    'https://op.g.ezcoin.ink/queue/priority/sources'
  );
  const page = new URL(queueUrl('https://example.com/relay/', 'pangmao', 500));
  assert.equal(page.origin + page.pathname, 'https://example.com/relay/queue/priority');
  assert.equal(page.searchParams.get('source'), 'pangmao');
  assert.equal(page.searchParams.get('limit'), '500');
  const clamped = new URL(queueUrl('https://example.com/relay/', 'pangmao', 99999));
  assert.equal(clamped.searchParams.get('limit'), String(QUEUE_LIMIT_MAX));
  assert.equal(queueLimitForRange('today'), 200);
  assert.equal(queueLimitForRange('24h'), 2000);
  assert.equal(queueLimitForRange('week'), 2500);
  assert.equal(queueLimitForRange('30d'), 3000);
  // parseRangeKey maps 'all' to 'week'
  assert.equal(queueLimitForRange('all'), 2500);
  assert.equal(QUEUE_LIMIT_BY_RANGE.today, QUEUE_LIMIT);
  const todayUrl = new URL(queueUrl('https://example.com/relay/', 'copy_lead_x', queueLimitForRange('today')));
  assert.equal(todayUrl.searchParams.get('limit'), '200');
  const monthUrl = new URL(queueUrl('https://example.com/relay/', 'copy_lead_x', queueLimitForRange('30d')));
  assert.equal(monthUrl.searchParams.get('limit'), '3000');

  const ws = new URL(toWebSocketUrl('https://op.g.ezcoin.ink', 'local-secret'));
  assert.equal(ws.protocol, 'wss:');
  assert.equal(ws.pathname, '/ws/priority');
  assert.equal(ws.searchParams.get('token'), 'local-secret');
  assert.equal(ws.searchParams.get('source'), null);
  assert.equal(ws.searchParams.get('replay'), null);
  assert.equal(ws.searchParams.get('since'), null);
  assert.equal(toWebSocketUrl('http://127.0.0.1:3000', 't').startsWith('ws://127.0.0.1:3000/ws/priority?'), true);
});

test('trade cards are counted separately from plain messages', () => {
  assert.equal(isTradeCard(trade), true);
  assert.equal(isTradeCard({ ...plain, meta: { via: 'text' } }), true);
  assert.equal(isTradeCard({ id: 'x', source: 'pangmao', card: { symbol: 'ETH' }, meta: {} }), true);
  assert.equal(isTradeCard(plain), false);

  const counts = sourceCounts(
    [trade, plain, { ...trade, id: 'c2' }],
    'pangmao',
    { pangmao: ['c1'] },
  );
  assert.deepEqual(counts, { messages: 3, newCards: 1 });
});

test('copy lead footer row uses channel name not copy_lead id', () => {
  const item = {
    id: 'copy:copy_lead_demo:1',
    source: 'copy_lead_demo',
    createdAt: new Date().toISOString(),
    card: { channel: '妍持带单', title: '妍持带单', symbol: 'BTCUSDT' },
    meta: { kind: 'card', via: 'copy_trading' },
  };
  assert.equal(resolveFeedSourceDisplayName('copy_lead_demo', item), '妍持带单');
  assert.equal(resolveFeedSourceDisplayName('copy_lead_demo', null), '带单员');
  const rows = arrangeSourcesForFooterTab('copy', [], [item]);
  const lead = rows.find((r) => r.id === 'copy_lead_demo');
  assert.ok(lead);
  assert.equal(lead.name, '妍持带单');
  const footerLead = footerRows(
    arrangeSourcesForFooterTab('copy', [], [item]),
    [item],
    {},
    true,
    { copy_lead_demo: true, binance_copy_trading: true },
  ).find((r) => r.id === 'copy_lead_demo');
  assert.equal(footerLead.name, '妍持带单');
});

test('binance copy aggregate counts copy_lead rows', () => {
  const copyItem = {
    id: 'copy:copy_lead_a:1',
    source: 'copy_lead_a',
    createdAt: new Date().toISOString(),
    card: { symbol: 'BTCUSDT', direction: 'LONG', text: '开仓' },
    meta: { kind: 'card', via: 'copy_trading' },
  };
  assert.equal(itemBelongsToFeedSource(copyItem, BINANCE_COPY_ROOT_SOURCE_ID), true);
  const counts = sourceCounts([copyItem], BINANCE_COPY_ROOT_SOURCE_ID, {});
  assert.equal(counts.messages, 1);
  assert.equal(counts.newCards, 1);
});

test('parseSources keeps optional catalog win_rate and nested stats', () => {
  assert.deepEqual(parseSources({
    sources: [
      {
        id: 'copy_lead_alpha',
        name: '爽翻翻',
        win_rate: 0.76,
        total_r: 12.3,
      },
    ],
  }), [{
    id: 'copy_lead_alpha',
    name: '爽翻翻',
    win_rate: 0.76,
    total_r: 12.3,
  }]);

  const catalog = parseFeedSourceCatalogStats({
    stats: { '30d': { win_rate: 68, total_r: 4.2, settled: 25, wins: 17 } },
  }, '30d');
  assert.equal(catalog.winRatePct, 68);
  assert.equal(catalog.totalR, 4.2);
  assert.equal(catalog.settled, 25);
});

test('footer copy lead uses catalog win_rate when queue has no settled rows', () => {
  const catalog = [
    { id: BINANCE_COPY_ROOT_SOURCE_ID, name: '全部' },
    { id: 'copy_lead_alpha', name: '爽翻翻', win_rate: 76, total_r: 8.4 },
  ];
  const rows = arrangeSourcesForFooterTab('copy', catalog, []);
  assert.ok(rows.some((r) => r.id === 'copy_lead_alpha' && r.name === '爽翻翻'));
  const openOnly = [{
    id: 'copy:open',
    source: 'copy_lead_alpha',
    createdAt: new Date().toISOString(),
    card: { symbol: 'BTCUSDT', direction: 'LONG' },
    meta: { via: 'copy_trading' },
  }];
  const footerLead = footerRows(
    rows,
    openOnly,
    {},
    true,
    { copy_lead_alpha: true, [BINANCE_COPY_ROOT_SOURCE_ID]: true },
    null,
    '30d',
    new Date(),
    catalog,
  ).find((r) => r.id === 'copy_lead_alpha');
  assert.ok(footerLead);
  assert.equal(footerLead.name, '爽翻翻（76%|8.4R）');
});

test('resolveSourceDisplayStats prefers catalog win_rate over short queue sample', () => {
  const stats = resolveSourceDisplayStats(
    [{
      id: 'copy:settled',
      source: 'copy_lead_a',
      createdAt: '2026-11-24T17:00:00.000Z',
      card: { symbol: 'BTC' },
      meta: { via: 'copy_trading', settled: true, outcome: 'win', rMultiple: 1.2 },
    }],
    'copy_lead_a',
    '30d',
    new Date('2026-11-24T18:30:00.000Z'),
    { id: 'copy_lead_a', win_rate: 80, total_r: 15.5 },
    [],
  );
  assert.equal(stats.winRatePct, 80);
  assert.equal(stats.totalR, 15.5);
  assert.equal(formatSourceStatsSuffix(stats), '（80%|15.5R）');
});

test('tradeRMultipleValue reads actual_r from copy settled payload', () => {
  assert.equal(tradeRMultipleValue({ meta: { via: 'copy_trading', actual_r: 2.5 } }), 2.5);
  assert.equal(tradeRMultipleValue({ meta: { via: 'copy_trading', actualR: -1.1 } }), -1.1);
});

test('dedupeCopyTradingItems keeps settled row over parallel open card', () => {
  const open = {
    id: 'copy:old',
    source: 'copy_lead_a',
    createdAt: '2026-11-24T17:00:00.000Z',
    card: { symbol: 'BTCUSDT', direction: 'LONG' },
    meta: { via: 'copy_trading', cardId: 'round-9' },
  };
  const settled = {
    id: 'copy:new',
    source: 'copy_lead_a',
    createdAt: '2026-11-24T17:05:00.000Z',
    card: { symbol: 'BTCUSDT', direction: 'LONG' },
    meta: { via: 'copy_trading', cardId: 'round-9', event: 'copy_settled', settled: true, actual_r: 1.3 },
  };
  const merged = dedupeCopyTradingItems([open, settled]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'copy:new');
});

test('mergeNearbyCopyTradingForDisplay clusters PEPE close legs within 1h with （+1） marker', () => {
  const lead = 'copy_lead_5075281354358777856';
  const mk = (tail, iso, entry) => ({
    id: 'copy:' + lead + ':' + tail,
    source: lead,
    createdAt: iso,
    card: {
      channel: '熬鹰资本',
      symbol: 'PEPEUSDT',
      direction: '做多',
      entry: String(entry),
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', cardId: tail },
  });
  const older = mk('c3038e5f9c5b0ddd1e23', '2026-12-01T13:38:00.000Z', '0.0035915');
  const newer = mk('8dfc611e763bc8c0e841', '2026-12-01T13:39:00.000Z', '0.0035893');
  const packed = mergeNearbyCopyTradingForDisplay([newer, older]);
  assert.equal(packed.items.length, 1);
  assert.equal(packed.items[0].id, older.id);
  const meta = packed.mergeById[older.id];
  assert.ok(meta);
  assert.equal(meta.extraLegs, 1);
  assert.equal(
    formatCopyTradingAddOnMarker(meta),
    formatCopyTradingAddOnMarker({ extraLegs: 1, latestAtMs: Date.parse('2026-12-01T13:39:00.000Z') }),
  );
  assert.match(formatCopyTradingAddOnMarker(meta), /^（\+1）12-01 21:39$/);
  assert.equal(copyTradingDisplayMergeKey(older), copyTradingDisplayMergeKey(newer));
});

test('copy trading leg depth labels open adds and close reduces stack', () => {
  const lead = 'copy_lead_alpha';
  const mkOpen = (id, iso) => ({
    id,
    source: lead,
    createdAt: iso,
    card: { symbol: 'TRUSTUSDT', direction: '做多', text: '倍数：0.45（本笔开仓价值 100 / 平均 220）' },
    meta: { via: 'copy_trading' },
  });
  const mkClose = (id, iso) => ({
    id,
    source: lead,
    createdAt: iso,
    card: { symbol: 'TRUSTUSDT', direction: '做多', text: '倍数：0.13（本笔开仓价值 30 / 平均 220）' },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close' },
  });
  const o1 = mkOpen('o1', '2026-12-11T09:00:00.000Z');
  const o2 = mkOpen('o2', '2026-12-11T09:10:00.000Z');
  const c1 = mkClose('c1', '2026-12-11T09:15:00.000Z');
  const depths = computeCopyTradingLegDepthByItemId([o1, o2, c1]);
  assert.equal(depths.o1, 1);
  assert.equal(depths.o2, 2);
  assert.equal(depths.c1, 1);
  assert.equal(formatCopyOpenMultipleLabel('0.45', depths.o2, false), '0.45 (2)');
  assert.equal(formatCopyOpenMultipleLabel('0.13', depths.c1, true), '0.13 (1)');
  const packed = mergeNearbyCopyTradingForDisplay([o2, o1]);
  packed.itemById = { o1, o2 };
  const shown = packed.items[0];
  const legN = copyTradingLegDepthForDisplayItem(shown, depths, packed.mergeById, packed.itemById);
  assert.equal(legN, 2);
});

test('copy trading position state tracks weighted avg and partial vs full close', () => {
  const lead = 'copy_lead_trust';
  const mkOpen = (id, iso, entry, mult) => ({
    id,
    source: lead,
    createdAt: iso,
    card: {
      symbol: 'TRUSTUSDT',
      direction: '做多',
      entry: String(entry),
      text: `倍数：${mult}（本笔开仓价值 100 / 平均 220）`,
    },
    meta: { via: 'copy_trading' },
  });
  const mkClose = (id, iso, exit, mult, extraMeta = {}) => ({
    id,
    source: lead,
    createdAt: iso,
    card: {
      symbol: 'TRUSTUSDT',
      direction: '做多',
      entry: String(exit),
      text: `倍数：${mult}（本笔开仓价值 30 / 平均 220）`,
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', closePx: exit, ...extraMeta },
  });
  const o1 = mkOpen('o1', '2026-12-11T09:00:00.000Z', 0.08, 0.45);
  const o2 = mkOpen('o2', '2026-12-11T09:10:00.000Z', 0.082, 0.45);
  const c1 = mkClose('c1', '2026-12-11T09:15:00.000Z', 0.08059, 0.13);
  const states = computeCopyTradingPositionStateByItemId([o1, o2, c1]);
  assert.ok(states.o2.avgEntryPx > 0.08 && states.o2.avgEntryPx < 0.082);
  assert.equal(states.o2.legCount, 2);
  assert.equal(states.c1.closeKind, 'partial');
  assert.equal(states.c1.exitPx, 0.08059);
  assert.ok(states.c1.avgEntryPx > 0);
  const pnl = copyDirectionPnlPct('做多', states.c1.avgEntryPx, states.c1.exitPx);
  assert.ok(pnl != null);
  assert.equal(formatCopyPnlPctDisplay(pnl).includes('%'), true);
  const viewClose = describeItem(c1, '');
  assert.equal(viewClose.entry, '');
  const oOnly = mkOpen('o', '2026-12-11T09:00:00.000Z', 0.08, 0.45);
  const cBig = mkClose('c', '2026-12-11T09:15:00.000Z', 0.081, 0.4);
  const stFull = computeCopyTradingPositionStateByItemId([oOnly, cBig]);
  assert.equal(stFull.c.closeKind, 'full');
  assert.equal(stFull.c.legCount, 0);
  assert.equal(COPY_POSITION_REMAINING_FULL_THRESHOLD, 0.2);
});

test('copy close without open legs in queue still shows entry exit and pnl from feed meta', () => {
  const closeOnly = {
    id: 'c-trust',
    source: 'copy_lead_alpha',
    createdAt: '2026-12-11T09:15:00.000Z',
    card: {
      symbol: 'TRUSTUSDT',
      direction: '做多',
      entry: '0.08059',
      title: 'Alpha猎手2026 【平仓】TRUSTUSDT 做多 → 平 0.08059',
      text: '📈 TRUSTUSDT 做多\n出场：0.08059 USDT',
      cardId: 'dfe1afdcdf9919f9ebba',
    },
    meta: {
      via: 'copy_trading',
      isClose: true,
      event: 'copy_close',
      avgEntryPx: 0.0812,
      closePx: 0.08059,
      yield_pct: -0.75,
      cardId: 'dfe1afdcdf9919f9ebba',
    },
  };
  const m = resolveCopyCloseDisplayMetrics(closeOnly, null);
  assert.equal(m.exitPx, 0.08059);
  assert.equal(m.avgEntryPx, 0.0812);
  assert.ok(m.pnlPct != null && Math.abs(m.pnlPct - -0.75) < 0.02);
  assert.equal(formatCopyContentRefForDisplay('dfe1afdcdf9919f9ebba'), '…f9ebba');
});

test('Sky-style close without open leg in queue shows exit but no fabricated PnL', () => {
  const closeOnly = {
    id: 'sky-close-alone',
    source: 'copy_lead_sky_demo',
    createdAt: '2026-12-16T07:31:00.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      title: 'Sky株式会社【平仓】SUIUSDT 做空 → 平 0.53',
      text: '📉 SUIUSDT 做空\n出场：0.53 USDT\n开单价值：150.467 USDT',
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', closePx: 0.53 },
  };
  const m = resolveCopyCloseDisplayMetrics(closeOnly, null);
  assert.equal(m.exitPx, 0.53);
  assert.equal(m.avgEntryPx, null);
  assert.equal(m.pnlPct, null);
});

test('Sky copy_close does not reuse prior copy_settled leg avgEntryPx for PnL', () => {
  const lead = 'copy_lead_4532994172262753536';
  const priorSettle = {
    id: 'sui-settle-dec3',
    source: lead,
    createdAt: '2026-12-03T08:00:00.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      title: 'Sky株式会社【结算】SUIUSDT 做空',
    },
    meta: {
      via: 'copy_trading',
      event: 'copy_settled',
      avgEntryPx: 1.13,
      closePx: 1.05,
    },
  };
  const close = {
    id: 'copy:copy_lead_4532994172262753536:d10062f62198399962ac',
    source: lead,
    createdAt: '2026-12-15T23:31:51.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      entry: '0.53',
      close_px: '0.53',
      title: 'Sky株式会社【平仓】SUIUSDT 做空 → 平 0.53',
      text: '📉 SUIUSDT 做空\n入场：0.53 USDT\n开单价值：150.467 USDT',
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close' },
  };
  const states = computeCopyTradingPositionStateByItemId([priorSettle, close]);
  const m = resolveCopyCloseDisplayMetrics(close, states[close.id]);
  assert.equal(m.exitPx, 0.53);
  assert.equal(m.avgEntryPx, null);
  assert.equal(m.pnlPct, null);
});

test('real Sky stored queue item shows +48.47% only after enrich adds meta.avgCost (1240e79)', () => {
  const skyStored = {
    id: 'copy:copy_lead_4532994172262753536:d10062f62198399962ac',
    source: 'copy_lead_4532994172262753536',
    createdAt: '2025-12-15T23:31:51.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      entry: '0.53',
      close_px: '0.53',
      title: 'Sky株式会社【平仓】SUIUSDT 做空 → 平 0.53',
      text: '📉 SUIUSDT 做空\n入场：0.53 USDT',
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', closePx: 0.53 },
  };
  const bare = resolveCopyCloseDisplayMetrics(skyStored, null);
  assert.equal(bare.avgEntryPx, null);
  assert.equal(bare.pnlPct, null);
  const enriched = {
    ...skyStored,
    meta: { ...skyStored.meta, avgCost: 1.0285349, positionAvgEntryPx: 1.0285349 },
  };
  const m = resolveCopyCloseDisplayMetrics(enriched, null);
  assert.equal(m.avgEntryPx, 1.0285349);
  assert.equal(m.exitPx, 0.53);
  assert.ok(m.pnlPct != null && Math.abs(m.pnlPct - 48.47) < 0.1);
  assert.equal(formatCopyPnlPctDisplay(m.pnlPct), '+48.47%');
});

test('copy_close uses feed avgCost on close row when queue simulation has no open legs', () => {
  const lead = 'copy_lead_4532994172262753536';
  const close = {
    id: 'copy:close-with-avgcost',
    source: lead,
    createdAt: '2026-12-15T23:31:51.000Z',
    card: {
      symbol: 'SUIUSDT',
      direction: '做空',
      entry: '0.53',
      close_px: '0.53',
      title: 'Sky株式会社【平仓】SUIUSDT 做空 → 平 0.53',
      text: '📉 SUIUSDT 做空\n入场：0.53 USDT',
    },
    meta: {
      via: 'copy_trading',
      isClose: true,
      event: 'copy_close',
      avgCost: 1.0285349,
    },
  };
  const states = computeCopyTradingPositionStateByItemId([close]);
  const m = resolveCopyCloseDisplayMetrics(close, states[close.id]);
  assert.equal(m.avgEntryPx, 1.0285349);
  assert.ok(m.pnlPct != null && Math.abs(m.pnlPct - 48.47) < 0.1);
  assert.equal(formatCopyPnlPctDisplay(m.pnlPct), '+48.47%');
});

test('when close text has both entry and exit lines, exit price uses 出场 not 入场', () => {
  const item = {
    id: 'both-lines',
    source: 'copy_lead_demo',
    createdAt: '2026-12-16T08:00:00.000Z',
    card: {
      symbol: 'BTCUSDT',
      direction: '做多',
      text: '📈 BTCUSDT 做多\n入场：100 USDT\n出场：102 USDT',
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close' },
  };
  const exit = resolveCopyCloseDisplayMetrics(item, null).exitPx;
  assert.equal(exit, 102);
});

test('Sky SUIUSDT close with matching open leg in queue uses open-record entry for PnL (fixture)', () => {
  const lead = 'copy_lead_sky_demo';
  const open = {
    id: 'sky-open',
    source: lead,
    createdAt: '2026-12-15T23:00:00.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      text: '📉 SUIUSDT 做空\n入场：0.54 USDT\n开单价值：150.467 USDT',
    },
    meta: { via: 'copy_trading' },
  };
  const close = {
    id: 'sky-close',
    source: lead,
    createdAt: '2026-12-16T07:31:00.000Z',
    card: {
      channel: 'Sky株式会社',
      symbol: 'SUIUSDT',
      direction: '做空',
      title: 'Sky株式会社【平仓】SUIUSDT 做空 → 平 0.53',
      text: '📉 SUIUSDT 做空\n出场：0.53 USDT\n开单价值：150.467 USDT',
    },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', closePx: 0.53 },
  };
  const states = computeCopyTradingPositionStateByItemId([open, close]);
  const m = resolveCopyCloseDisplayMetrics(close, states['sky-close']);
  assert.equal(m.avgEntryPx, 0.54);
  assert.equal(m.exitPx, 0.53);
  assert.equal(m.closeKind, 'full');
  assert.equal(formatCopyPnlPctDisplay(m.pnlPct), '+1.85%');
  const pct = copyDirectionPnlPct('做空', 0.54, 0.53);
  assert.ok(Math.abs(pct - m.pnlPct) < 0.01);
});

test('telegram partial settle computes PnL from channel-scoped opens only', () => {
  const tg = 'tg_1003790448483';
  const mkOpen = (id, iso, entry) => ({
    id,
    source: tg,
    createdAt: iso,
    card: {
      symbol: 'SOXLUSDT',
      direction: '做空',
      text: `**开仓**\n📉 SOXLUSDT 做空\n入场：${entry} USDT`,
    },
    meta: {},
  });
  const partial = {
    id: 'tg-partial',
    source: tg,
    createdAt: '2026-12-11T10:00:00.000Z',
    card: {
      symbol: 'SOXLUSDT',
      direction: '做空',
      text: '**部分结算**\n📉 SOXLUSDT 做空\n入场：35.94 USDT',
    },
    meta: {},
  };
  const states = computeCopyTradingPositionStateByItemId([mkOpen('tg-o', '2026-12-11T09:00:00.000Z', 36.17), partial]);
  const m = resolveCopyCloseDisplayMetrics(partial, states['tg-partial']);
  assert.equal(m.exitPx, 35.94);
  assert.equal(m.avgEntryPx, 36.17);
  assert.equal(m.closeKind, 'partial');
  assert.equal(formatCopyPnlPctDisplay(copyDirectionPnlPct('做空', 36.17, 35.94)), '+0.64%');
  assert.ok(m.pnlPct != null && m.pnlPct > 0);
});

test('mergeNearbyCopyTradingForDisplay merges same key when another lead sits between', () => {
  const leadAoying = 'copy_lead_5075281354358777856';
  const leadOther = 'copy_lead_other_demo';
  const mkAoying = (tail, iso) => ({
    id: 'copy:' + leadAoying + ':' + tail,
    source: leadAoying,
    createdAt: iso,
    card: { channel: '熬鹰资本', symbol: 'PEPEUSDT', direction: '做多', entry: '0.0035915' },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', cardId: tail },
  });
  const older = mkAoying('c3038e5f9c5b0ddd1e23', '2026-12-01T13:38:00.000Z');
  const newer = mkAoying('8dfc611e763bc8c0e841', '2026-12-01T13:39:00.000Z');
  const sandwiched = {
    id: 'copy:' + leadOther + ':mid',
    source: leadOther,
    createdAt: '2026-12-01T13:38:30.000Z',
    card: { channel: '其他带单', symbol: 'BTCUSDT', direction: '做多' },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', cardId: 'mid' },
  };
  const packed = mergeNearbyCopyTradingForDisplay([newer, sandwiched, older]);
  assert.equal(packed.items.length, 2);
  assert.ok(packed.items.some((it) => it.id === older.id));
  assert.ok(packed.items.some((it) => it.id === sandwiched.id));
  assert.match(formatCopyTradingAddOnMarker(packed.mergeById[older.id]), /^（\+1）12-01 21:39$/);
});

test('mergeNearbyCopyTradingForDisplay splits legs beyond merge window', () => {
  const lead = 'copy_lead_demo';
  const base = {
    source: lead,
    card: { symbol: 'PEPEUSDT', direction: '做多' },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close' },
  };
  const a = {
    ...base,
    id: 'copy:a',
    createdAt: '2026-12-01T10:00:00.000Z',
    meta: { ...base.meta, cardId: 'a' },
  };
  const b = {
    ...base,
    id: 'copy:b',
    createdAt: '2026-12-01T11:30:01.000Z',
    meta: { ...base.meta, cardId: 'b' },
  };
  const packed = mergeNearbyCopyTradingForDisplay([a, b], { windowMs: COPY_TRADING_DISPLAY_MERGE_WINDOW_MS });
  assert.equal(packed.items.length, 2);
  assert.equal(Object.keys(packed.mergeById).length, 0);
});

test('mergeNearbyCopyTradingForDisplay keeps long and short separate', () => {
  const lead = 'copy_lead_demo';
  const t = '2026-12-01T13:39:00.000Z';
  const longLeg = {
    id: 'copy:long',
    source: lead,
    createdAt: t,
    card: { symbol: 'PEPEUSDT', direction: '做多' },
    meta: { via: 'copy_trading', cardId: 'long' },
  };
  const shortLeg = {
    id: 'copy:short',
    source: lead,
    createdAt: t,
    card: { symbol: 'PEPEUSDT', direction: '做空' },
    meta: { via: 'copy_trading', cardId: 'short' },
  };
  const packed = mergeNearbyCopyTradingForDisplay([longLeg, shortLeg]);
  assert.equal(packed.items.length, 2);
  assert.notEqual(copyTradingDisplayMergeKey(longLeg), copyTradingDisplayMergeKey(shortLeg));
});

test('mergeNearbyCopyTradingForDisplay uses （+2） for three legs', () => {
  const lead = 'copy_lead_demo';
  const mk = (id, iso) => ({
    id: 'copy:' + id,
    source: lead,
    createdAt: iso,
    card: { symbol: 'BTCUSDT', direction: '做多' },
    meta: { via: 'copy_trading', isClose: true, event: 'copy_close', cardId: id },
  });
  const legs = [
    mk('l1', '2026-12-01T13:00:00.000Z'),
    mk('l2', '2026-12-01T13:20:00.000Z'),
    mk('l3', '2026-12-01T13:40:00.000Z'),
  ];
  const packed = mergeNearbyCopyTradingForDisplay(legs);
  assert.equal(packed.items.length, 1);
  assert.equal(packed.mergeById[packed.items[0].id].extraLegs, 2);
  assert.match(formatCopyTradingAddOnMarker(packed.mergeById[packed.items[0].id]), /^（\+2）/);
});

test('copy tab pins favorite copy leads above others and shows star prefix', () => {
  const favoriteId = 'copy_lead_5241753281755337728';
  const normalId = 'copy_lead_other';
  const catalog = [
    { id: BINANCE_COPY_ROOT_SOURCE_ID, name: '全部' },
    { id: favoriteId, name: '短线的king', favorite: true },
    { id: normalId, name: '普通带单' },
  ];
  const favItem = {
    id: 'copy:1',
    source: favoriteId,
    createdAt: new Date().toISOString(),
    card: { channel: '短线的king', symbol: 'BTCUSDT' },
    meta: { via: 'copy_trading' },
  };
  const normalItem = {
    id: 'copy:2',
    source: normalId,
    createdAt: new Date().toISOString(),
    card: { channel: '普通带单', symbol: 'ETHUSDT' },
    meta: { via: 'copy_trading' },
  };
  const arranged = arrangeSourcesForFooterTab('copy', catalog, [favItem, normalItem]);
  const leadIds = arranged.filter((r) => r.id !== BINANCE_COPY_ROOT_SOURCE_ID).map((r) => r.id);
  assert.deepEqual(leadIds, [favoriteId, normalId]);
  assert.equal(copyLeadFavoriteFromItem({ meta: { favorite: true } }), true);
  assert.equal(copyLeadFavoriteFromItem({ card: { favorite: 1 } }), true);
  assert.equal(copyLeadFavoriteFromItem({ meta: { lead: { favorite: true } } }), true);
  const footerFav = footerRows(
    arranged,
    [favItem, normalItem],
    {},
    true,
    { [BINANCE_COPY_ROOT_SOURCE_ID]: true, [favoriteId]: true, [normalId]: true },
    undefined,
    'today',
    new Date(),
    catalog,
  ).find((r) => r.id === favoriteId);
  assert.ok(footerFav);
  assert.equal(footerFav.name.indexOf(COPY_LEAD_FAVORITE_MARK), 0);
  assert.match(footerFav.name, /^🌟 短线的king/);
  const footerNormal = footerRows(
    arranged,
    [favItem, normalItem],
    {},
    true,
    { [BINANCE_COPY_ROOT_SOURCE_ID]: true, [favoriteId]: true, [normalId]: true },
    undefined,
    'today',
    new Date(),
    catalog,
  ).find((r) => r.id === normalId);
  assert.ok(footerNormal);
  assert.equal(footerNormal.name.startsWith(COPY_LEAD_FAVORITE_MARK), false);
  assert.equal(
    withCopyLeadFavoriteStar('阿哲实记', 'copy_lead_x', buildCopyLeadFavoriteIndex([{ id: 'copy_lead_x', favorite: true }], [])),
    '🌟 阿哲实记',
  );
});

test('copy favorite can be inferred from queue item when catalog omits flag', () => {
  const leadId = 'copy_lead_5221328836951983617';
  const item = {
    id: 'copy:eth',
    source: leadId,
    createdAt: new Date().toISOString(),
    card: { channel: 'Eth孙满仓', symbol: 'BTCUSDT' },
    meta: { via: 'copy_trading', favorite: true },
  };
  const rows = arrangeSourcesForFooterTab(
    'copy',
  [{ id: leadId, name: 'Eth孙满仓' }, { id: 'copy_lead_b', name: '乙带单' }],
  [item],
  );
  const leads = rows.filter((r) => r.id !== BINANCE_COPY_ROOT_SOURCE_ID);
  assert.equal(leads[0].id, leadId);
  const idx = buildCopyLeadFavoriteIndex([], [item]);
  assert.equal(idx[leadId], true);
});

test('parseSources keeps favorite on copy lead catalog rows', () => {
  const parsed = parseSources({
    sources: [{ id: 'copy_lead_demo', name: 'Demo', favorite: true }],
  });
  assert.equal(parsed[0].favorite, true);
});

test('source counts match opened list after nearby copy-leg merge', () => {
  const lead = 'copy_lead_aoying';
  const base = Date.parse('2026-12-01T14:48:31.000Z');
  const legs = [];
  for (let i = 0; i < 4; i++) {
    legs.push({
      id: 'copy:close:' + i,
      source: lead,
      createdAt: new Date(base + i * 60 * 1000).toISOString(),
      card: { symbol: 'PEPEUSDT', direction: '做多', channel: '熬鹰资本', title: '熬鹰资本', cardId: 'leg-' + i },
      meta: { kind: 'card', via: 'copy_trading', event: 'copy_close', isClose: true, contentId: 'leg-' + i },
    });
  }
  const other = {
    id: 'copy:open:soxl',
    source: 'copy_lead_king',
    createdAt: '2026-12-01T15:04:40.000Z',
    card: { symbol: 'SOXLUSDT', direction: '做多', channel: '短线的king' },
    meta: { kind: 'card', via: 'copy_trading', event: 'copy_open' },
  };
  const far = {
    id: 'copy:close:far',
    source: lead,
    createdAt: '2026-12-01T12:00:00.000Z',
    card: { symbol: 'PEPEUSDT', direction: '做多', channel: '熬鹰资本', cardId: 'leg-far' },
    meta: { kind: 'card', via: 'copy_trading', event: 'copy_close', isClose: true, contentId: 'leg-far' },
  };
  const pool = [...legs, other, far];
  assert.equal(displayFeedItems(pool, lead).items.length, 2);
  assert.deepEqual(sourceCounts(pool, lead, {}), { messages: 2, newCards: 2 });
  assert.deepEqual(sourceCounts(pool, BINANCE_COPY_ROOT_SOURCE_ID, {}), { messages: 3, newCards: 3 });
  assert.deepEqual(sourceCountsFromIndex(buildSourceCountIndex(pool, {}), lead), { messages: 2, newCards: 2 });
  assert.equal(sourceCounts(legs, lead, { [lead]: [legs[0].id] }).newCards, 1);
  assert.deepEqual(sourceCounts(legs, lead, { [lead]: legs.map((row) => row.id) }), { messages: 1, newCards: 0 });
  const tab = footerTabUnseenCounts(pool, {});
  assert.equal(tab.copy, 3);
});

test('copy tab lists binance aggregate as 全部 first with stats label', () => {
  const item = {
    id: 'copy:copy_lead_a:1',
    source: 'copy_lead_a',
    createdAt: new Date().toISOString(),
    card: { channel: '妍持带单', symbol: 'BTCUSDT', direction: 'LONG', text: '开仓' },
    meta: { kind: 'card', via: 'copy_trading', settled: true, win: true, rMultiple: 1.2 },
  };
  assert.equal(resolveFeedSourceDisplayName(BINANCE_COPY_ROOT_SOURCE_ID, null), '全部');
  const rows = arrangeSourcesForFooterTab(
    'copy',
    [{ id: BINANCE_COPY_ROOT_SOURCE_ID, name: '币安带单' }],
    [item],
  );
  assert.equal(rows.length >= 1, true);
  assert.equal(rows[0].id, BINANCE_COPY_ROOT_SOURCE_ID);
  assert.equal(rows[0].name, '全部');
  const footerAll = footerRows(
    rows,
    [item],
    {},
    true,
    { [BINANCE_COPY_ROOT_SOURCE_ID]: true, copy_lead_a: true },
    undefined,
    'today',
    new Date(),
  ).find((r) => r.id === BINANCE_COPY_ROOT_SOURCE_ID);
  assert.ok(footerAll);
  assert.match(footerAll.name, /^全部（\d+%\|/);
});

test('opening the list marks trade cards seen and the new-card count drops', () => {
  const seen = markSeen({}, 'pangmao', ['c1']);
  assert.equal(seenSet(seen, 'pangmao').c1, true);
  const rows = footerRows(
    DEFAULT_SOURCES,
    [trade, plain],
    seen,
    true
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, '胖猫社区');
  assert.equal(rows[0].messages, 2);
  assert.equal(rows[0].newCards, 0);
  assert.equal(rows[0].unconfigured, false);
});

test('missing config renders the source with zero counts', () => {
  const rows = footerRows(DEFAULT_SOURCES, [trade], {}, false);
  assert.deepEqual(rows, [{
    id: 'pangmao',
    name: '胖猫社区',
    messages: 0,
    newCards: 0,
    unconfigured: true,
  }]);
});

test('multiple sources stay independent when the queue page is replaced', () => {
  const other = { ...trade, id: 'o1', source: 'other' };
  const replaced = replaceSourceItems([trade, other], 'pangmao', [
    { ...trade, id: 'c3', card: { symbol: 'SOL' } },
  ]);
  assert.deepEqual(replaced.map((item) => item.id), ['o1', 'c3']);
  const rows = footerRows(
    [{ id: 'pangmao', name: '胖猫社区' }, { id: 'other', name: '其他' }],
    replaced,
    {},
    true
  );
  assert.deepEqual(rows.map((row) => [row.name, row.messages, row.newCards]), [
    ['胖猫社区', 1, 1],
    ['其他', 1, 1],
  ]);
});

test('live frames append without duplicating ids; connected frames are ignored', () => {
  const first = ingestPriorityFrame([], {
    type: 'priority_card',
    id: 'c1',
    source: 'pangmao',
    card: trade.card,
    meta: trade.meta,
    createdAt: trade.createdAt,
  });
  const again = ingestPriorityFrame(first, {
    type: 'priority_card',
    id: 'c1',
    source: 'pangmao',
    card: { symbol: 'BTC' },
    meta: { via: 'text', yield_pct: null },
    createdAt: trade.createdAt,
  });
  assert.equal(again.length, 1);
  assert.equal(again[0].meta.via, 'text');
  assert.equal(ingestPriorityFrame(first, { type: 'connected', channel: 'priority' }).length, 1);
  const merged = mergeItems(again, [plain]);
  assert.deepEqual(merged.map((item) => item.id), ['c1', 'm1']);
});

test('HTTP queue payload parses and describeItem keeps card fields', () => {
  const items = parseQueueItems({
    items: [trade, { id: '', source: 'pangmao' }, { foo: 1 }],
  });
  assert.equal(items.length, 1);
  const view = describeItem(items[0], '胖猫社区');
  assert.equal(view.symbol, 'BTC');
  assert.equal(view.direction, '多');
  assert.equal(view.yieldValue, '1.25%');
  assert.equal(view.text, '突破 短线看多');
  assert.equal(view.via, 'ocr');
  assert.equal(view.sourceName, '胖猫社区');
});

test('sources endpoint ignores blank ids and keeps later sources', () => {
  assert.deepEqual(parseSources({
    sources: [
      { id: 'pangmao', name: '胖猫社区' },
      { id: ' pangmao ', name: '重复' },
      { id: 'vip', name: ' 会员群 ' },
      { id: '   ' },
    ],
  }), [
    { id: 'pangmao', name: '胖猫社区' },
    { id: 'vip', name: '会员群' },
  ]);
});

test('seen ids are capped per source without dropping the newest', () => {
  const seen = markSeen({ pangmao: ['a'] }, 'pangmao', ['a', 'b', 'c'], 2);
  assert.deepEqual(seen.pangmao, ['b', 'c']);
});

test('formatTime uses Asia/Hong_Kong', () => {
  assert.equal(DISPLAY_TIME_ZONE, 'Asia/Hong_Kong');
  clearDateTimeFormatCache();
  assert.equal(formatTime('2026-11-16T23:05:00.000Z'), '11-17 07:05');
  assert.equal(formatTime('not-a-date'), 'not-a-date');
});

test('formatTime reuses cached Intl.DateTimeFormat on hot path', () => {
  clearDateTimeFormatCache();
  assert.equal(dateTimeFormatCacheSize(), 0);
  assert.equal(formatTime('2026-11-16T23:05:00.000Z'), '11-17 07:05');
  assert.equal(dateTimeFormatCacheSize(), 1);
  for (var i = 0; i < 200; i++) {
    assert.equal(formatTime('2026-11-16T23:05:00.000Z'), '11-17 07:05');
  }
  assert.equal(dateTimeFormatCacheSize(), 1);
  formatTime('2026-11-16T23:05:00.000Z', 'UTC');
  assert.equal(dateTimeFormatCacheSize(), 2);
});

test('source names are gray read-only labels', () => {
  const css = readFileSync(new URL('./price-bubble.css', import.meta.url), 'utf8');
  const panelCss = readFileSync(new URL('./taskos-desktop.css', import.meta.url), 'utf8');
  const html = readFileSync(new URL('./price-bubble.html', import.meta.url), 'utf8');
  const desktop = readFileSync(new URL('./taskos-desktop.js', import.meta.url), 'utf8');
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');

  assert.match(css, /\.priority-name\s*,\s*\.priority-source-name\s*\{[^}]*color:\s*#8b949e/s);
  assert.doesNotMatch(css, /\.priority-name\s*\{[^}]*#ffb86c/s);
  assert.match(css, /\.priority-panel input\.priority-source-name:disabled\s*\{[^}]*color:\s*#8b949e/s);
  assert.match(panelCss, /#tcRelaySources:disabled|input\.tc-source-name:disabled/);
  assert.match(panelCss, /input\.tc-source-name:disabled\s*\{[^}]*color:\s*#8b949e/s);

  assert.match(html, /id="prioritySourceNames"[^>]*value="胖猫社区"/);
  assert.match(html, /id="prioritySourceNames"[^>]*\bdisabled\b/);
  assert.match(html, /id="prioritySourceNames"[^>]*\breadonly\b/);
  assert.doesNotMatch(html, /<input(?![^>]*\bdisabled\b)[^>]*胖猫社区/);

  assert.match(desktop, /id="tcRelaySources"[^>]*value="胖猫社区"/);
  assert.match(desktop, /id="tcRelaySources"[^>]*\bdisabled\b/);
  assert.match(desktop, /id="tcRelaySources"[^>]*\breadonly\b/);
  assert.match(desktop, /el\.disabled = true/);
  assert.match(desktop, /el\.readOnly = true/);

  assert.match(footer, /name\.className = 'priority-name priority-source-name'/);
  assert.match(footer, /el\.disabled = true/);
  assert.match(footer, /el\.readOnly = true/);
  const saveFn = footer.slice(footer.indexOf('function onSave'), footer.indexOf('function closest'));
  assert.doesNotMatch(saveFn, /prioritySourceNames|tcRelaySources/);

  assert.equal(sourceLabelText(null), '胖猫社区');
  assert.equal(sourceLabelText([]), '胖猫社区');
  assert.equal(sourceLabelText(DEFAULT_SOURCES), '胖猫社区');
  assert.equal(
    sourceLabelText([
      { id: 'pangmao', name: '胖猫社区' },
      { id: 'vip', name: '会员群' },
    ]),
    '胖猫社区、会员群'
  );
});

test('unset base URL defaults to the public relay and auto-connects when a secret is saved', () => {
  assert.equal(DEFAULT_BASE_URL, 'https://op.g.ezcoin.ink');
  assert.equal(displayBaseUrl(null), DEFAULT_BASE_URL);
  assert.equal(displayBaseUrl(''), DEFAULT_BASE_URL);
  assert.equal(displayBaseUrl(' https://example.com/relay/ '), 'https://example.com/relay');

  const fresh = resolvePriorityConfig(null, '');
  assert.equal(fresh.base, 'https://op.g.ezcoin.ink');
  assert.equal(fresh.usedDefault, true);
  assert.equal(fresh.connect, false);

  const ready = resolvePriorityConfig(undefined, 'local-secret');
  assert.equal(ready.base, 'https://op.g.ezcoin.ink');
  assert.equal(ready.usedDefault, true);
  assert.equal(ready.connect, true);
  assert.equal(
    toWebSocketUrl(ready.base, ready.secret),
    'wss://op.g.ezcoin.ink/ws/priority?token=local-secret'
  );

  const saved = resolvePriorityConfig('https://example.com/relay/', 'local-secret');
  assert.equal(saved.base, 'https://example.com/relay');
  assert.equal(saved.usedDefault, false);
  assert.equal(saved.connect, true);
  assert.equal(saved.base.includes('op.g.ezcoin.ink'), false);

  const blank = resolvePriorityConfig('   ', 'local-secret');
  assert.equal(blank.base, DEFAULT_BASE_URL);
  assert.equal(blank.connect, true);

  const invalid = resolvePriorityConfig('javascript:alert(1)', 'local-secret');
  assert.equal(invalid.connect, false);
  assert.equal(invalid.usedDefault, false);

  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const desktop = readFileSync(new URL('./taskos-desktop.js', import.meta.url), 'utf8');
  assert.match(footer, /state\.networkConfigured = !!cfg\.connect/);
  assert.match(desktop, /RELAY_DEFAULT_BASE = 'https:\/\/op\.g\.ezcoin\.ink'/);
  assert.match(desktop, /if \(!raw\) return RELAY_DEFAULT_BASE/);
  // 45.207.196.71 is the existing Mac FRP path for auto-script /oi, not the msg-relay default.
  assert.doesNotMatch(DEFAULT_BASE_URL, /149\.88\.80\.60/);
  assert.doesNotMatch(desktop, /149\.88\.80\.60/);
  assert.doesNotMatch(footer, /localStorage\.setItem\(STORAGE_KEYS\.baseUrl,\s*DEFAULT_BASE_URL\)/);
});

test('shared keychain config wins; localStorage migrates only while the store is empty', () => {
  assert.equal(STORAGE_KEYS.notify, 'taskos.desktop.priority.notify');
  assert.equal(parseNotifyFlag(null), true);
  assert.equal(parseNotifyFlag(''), true);
  assert.equal(parseNotifyFlag('1'), true);
  assert.equal(parseNotifyFlag('0'), false);
  assert.equal(parseNotifyFlag('off'), false);

  const migrated = reconcilePriorityStore(
    { present: false, baseUrl: '', secret: '', notify: true },
    { baseUrl: 'https://example.com/relay', secret: 'local-secret', notify: true }
  );
  assert.equal(migrated.migrate, true);
  assert.equal(migrated.storePresent, false);
  assert.equal(migrated.secret, 'local-secret');
  assert.equal(migrated.baseUrl, 'https://example.com/relay');
  assert.equal(migrated.notify, true);

  const shared = reconcilePriorityStore(
    { present: true, baseUrl: '', secret: 'shared-secret', notify: false },
    { baseUrl: 'https://stale.example', secret: 'stale-secret', notify: true }
  );
  assert.equal(shared.migrate, false);
  assert.equal(shared.storePresent, true);
  assert.equal(shared.secret, 'shared-secret');
  assert.equal(shared.baseUrl, '');
  assert.equal(shared.notify, false);

  const cleared = reconcilePriorityStore(
    { present: true, baseUrl: '', secret: '', notify: true },
    { baseUrl: 'https://example.com/relay', secret: 'local-secret', notify: true }
  );
  assert.equal(cleared.migrate, false);
  assert.equal(cleared.storePresent, true);
  assert.equal(cleared.secret, '');

  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const desktop = readFileSync(new URL('./taskos-desktop.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('./price-bubble.html', import.meta.url), 'utf8');
  for (const src of [footer, desktop]) {
    assert.match(src, /load_priority_config/);
    assert.match(src, /save_priority_config/);
    assert.match(src, /taskos\.desktop\.priority\.notify/);
  }
  assert.match(desktop, /reconcilePriorityStore/);
  assert.match(desktop, /import\('\.\/priority-footer\.js'\)/);
  assert.match(html, /id="priorityNotify"/);
  assert.match(html, /id="priorityAutoscriptFeedBase"/);
  assert.match(desktop, /id="tcRelayNotify"/);
  assert.match(footer, /localStorage\.setItem\(STORAGE_KEYS\.baseUrl/);
  assert.match(footer, /localStorage\.setItem\(STORAGE_KEYS\.secret/);
});

test('plain channel chat does not trigger system notify; trade cards still do', () => {
  const chat = {
    id: 'tg:1',
    source: 'tg_1003790448483',
    card: { text: '闲聊不停', channel: '胖猫社区' },
    meta: { kind: 'message', via: 'message' },
  };
  assert.equal(shouldNotifyPriorityItem(chat), false);
  assert.equal(noticeForPriorityArrival('live', chat, { notify: true, sourceName: '胖猫社区' }), null);
  const live = noticesForPriorityItems('live', [chat, trade], {
    notify: true,
    sourceNameFor: (item) => (item.id === 'c1' ? '胖猫社区' : ''),
  });
  assert.equal(live.length, 1);
  assert.equal(live[0].id, 'c1');
});

test('consolidatePriorityNotices merges burst and respects source gap', () => {
  const last = Object.create(null);
  const now = Date.now();
  const notes = [
    { id: 'a', source: 'kolvip_huajie', title: 'Task OS · 华尔街', body: '第一条' },
    { id: 'b', source: 'kolvip_huajie', title: 'Task OS · 华尔街', body: '第二条' },
  ];
  const merged = consolidatePriorityNotices(notes, { now: now, lastBySource: last });
  assert.equal(merged.length, 1);
  assert.match(merged[0].body, /2 条新动态/);
  assert.equal(consolidatePriorityNotices(notes, { now: now + 1000, lastBySource: last }).length, 0);
  assert.equal(
    consolidatePriorityNotices(notes, { now: now + PRIORITY_NOTIFY_SOURCE_GAP_MS + 1, lastBySource: last }).length,
    1,
  );
});

test('live priority cards notify; snapshot and historical rows do not', () => {
  const note = priorityNotice(trade, '胖猫社区');
  assert.equal(note.title, 'Task OS · 胖猫社区');
  assert.match(note.body, /BTC/);
  assert.match(note.body, /多/);
  assert.equal(note.title.includes('local-secret'), false);
  assert.equal(note.body.includes('local-secret'), false);

  const symbolOnly = priorityNotice(
    { id: 'c9', source: 'pangmao', card: { symbol: 'ETH' }, meta: {} },
    '胖猫社区'
  );
  assert.match(symbolOnly.body, /ETH/);
  assert.equal(symbolOnly.body.includes('多'), false);

  const live = noticesForPriorityItems('live', [trade], {
    notify: true,
    sourceName: '胖猫社区',
  });
  assert.equal(live.length, 1);
  assert.equal(live[0].id, 'c1');
  assert.equal(live[0].title, 'Task OS · 胖猫社区');
  assert.match(live[0].body, /BTC/);
  assert.match(live[0].body, /多/);

  const historical = parseQueueItems({ items: [trade, plain] });
  assert.deepEqual(noticesForPriorityItems('snapshot', historical, { notify: true, sourceName: '胖猫社区' }), []);
  assert.deepEqual(noticesForPriorityItems('backfill', historical, { notify: true }), []);
  assert.equal(noticeForPriorityArrival('snapshot', trade, { sourceName: '胖猫社区' }), null);
  assert.equal(noticeForPriorityArrival('live', trade, { knownIds: { c1: true }, sourceName: '胖猫社区' }), null);
  assert.equal(noticeForPriorityArrival('live', trade, { seenIds: { c1: true }, sourceName: '胖猫社区' }), null);
  assert.equal(noticeForPriorityArrival('live', trade, { notify: false, sourceName: '胖猫社区' }), null);

  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const noticeFn = footer.slice(footer.indexOf('export function priorityNotice'), footer.indexOf('export function noticeForPriorityArrival'));
  assert.doesNotMatch(noticeFn, /secret|STORAGE_KEYS|token/);
  const showFn = footer.slice(footer.indexOf('function showSystemNotice'), footer.indexOf('function publishNotices'));
  const permissionFn = footer.slice(footer.indexOf('function requestNotificationPermission'), footer.indexOf('export function sourceLabelText'));
  assert.match(showFn, /requestNotificationPermission/);
  assert.match(permissionFn, /Notification\.requestPermission/);
  assert.match(showFn, /show_price_alert/);
  assert.match(showFn, /title: note\.title/);
  assert.match(showFn, /body: note\.body/);
  assert.doesNotMatch(showFn, /secret/);

  const syncFn = footer.slice(footer.indexOf('function syncOnce'), footer.indexOf('function openSocket'));
  assert.match(syncFn, /publishNotices\('snapshot'/);
  assert.match(syncFn, /publishNotices\('live'/);
  const rememberFn = footer.slice(footer.indexOf('function rememberFrame'), footer.indexOf('function syncOnce'));
  assert.match(rememberFn, /publishNotices\('live'/);
  assert.doesNotMatch(rememberFn, /publishNotices\('snapshot'/);
  const applyFn = footer.slice(footer.indexOf('function applySnapshot'), footer.indexOf('function onSave'));
  assert.doesNotMatch(applyFn, /publishNotices|showSystemNotice|show_price_alert/);
});

test('oi report queue sits above channel sources', () => {
  const sources = withOiReportSource(DEFAULT_SOURCES);
  assert.deepEqual(sources.map((row) => row.id), ['oi_report', 'pangmao']);
  assert.equal(sources[0].name, 'BTC/ETH 5m 放量影线');
  const again = withOiReportSource(sources);
  assert.deepEqual(again.map((row) => row.id), ['oi_report', 'pangmao']);
  assert.equal(oiReportQueueUrl('http://127.0.0.1:8765/'), 'http://127.0.0.1:8765/api/report-queue?kind=st_vol_wick&symbols=BTCUSDT,ETHUSDT');
});

test('oi report items expose interval, volume and pattern', () => {
  const items = parseOiReportQueue({
    pending: {
      windowEndMs: 1795005600000,
      items: [{
        id: 'st_vol_wick:BTCUSDT:5m:1',
        kind: 'st_vol_wick',
        symbol: 'BTCUSDT',
        interval: '5m',
        sideLabel: '空',
        pattern: '放量射击之星',
        volumeSurgeLabel: '是',
        volumeSurge: 'yes',
        timeMs: 1795005300000,
        oiAnomaly: false,
      }],
    },
    reports: [{
      windowEndMs: 1795005300000,
      items: [{
        id: 'pattern:AAPLUSDT:4h:double_bottom:1',
        kind: 'pattern',
        symbol: 'AAPLUSDT',
        interval: '4h',
        sideLabel: '多',
        pattern: '底部二次探底确认',
        volumeSurgeLabel: '是',
        volumeSurge: 'yes',
        timeMs: 1795005000000,
        oiAnomaly: false,
      }, {
        id: 'st_vol_wick:ETHUSDT:5m:2',
        kind: 'st_vol_wick',
        symbol: 'ETHUSDT',
        interval: '5m',
        sideLabel: '空',
        pattern: '放量射击之星',
        volumeSurgeLabel: '否',
        volumeSurge: 'no',
        timeMs: 1795005000000,
        oiAnomaly: false,
      }],
    }],
  });
  assert.equal(items.length, 2);
  assert.equal(items[0].source, 'oi_report');
  assert.equal(items[0].card.symbol, 'BTCUSDT');
  assert.equal(items[1].card.symbol, 'ETHUSDT');
  assert.equal(isTradeCard(items[0]), true);
  const view = describeItem(items[0], OI_REPORT_SOURCE.name);
  assert.equal(view.symbol, 'BTCUSDT');
  assert.equal(view.direction, '空');
  assert.equal(view.interval, '5m');
  assert.equal(view.volumeSurge, '是');
  assert.equal(view.pattern, '放量射击之星');
  const rows = footerRows(
    withOiReportSource(DEFAULT_SOURCES),
    items,
    {},
    false,
    { oi_report: true }
  );
  assert.equal(rows[0].id, 'oi_report');
  assert.equal(rows[0].unconfigured, false);
  assert.equal(rows[0].messages, 2);
  assert.equal(rows[1].id, 'pangmao');
  assert.equal(rows[1].unconfigured, true);
});

test('oi report fetch uses the local shell command', () => {
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const fn = footer.slice(footer.indexOf('function fetchOiReportQueue'), footer.indexOf('function syncOiReports'));
  assert.match(fn, /oi_report_queue_get/);
  const syncFn = footer.slice(footer.indexOf('function syncOiReports'), footer.indexOf('function startOiPoll'));
  assert.match(syncFn, /fetchOiReportQueue/);
  assert.doesNotMatch(syncFn, /fetch\(url, \{ headers: \{ Accept: 'application\/json' \} \}/);
});

test('autoscript and kolvip rows sit around 胖猫社区', () => {
  const sources = arrangePrioritySources(DEFAULT_SOURCES);
  const ids = sources.map((row) => row.id);
  assert.deepEqual(ids.slice(0, 5), ['oi_report', 'autoscript_cards', 'autoscript_orders', 'autoscript_cdp', 'pangmao']);
  assert.deepEqual(ids.slice(5), KOLVIP_AUTOTRADE_SOURCES.map((row) => row.id));
  assert.equal(ids.includes('kolvip_huajie'), true);
  assert.equal(sources.find((row) => row.id === 'kolvip_lingxia').name, '零下二度VIP禁言群');
  assert.equal(isLocalPrioritySourceId('autoscript_orders'), true);
  assert.equal(isLocalPrioritySourceId('pangmao'), false);
  assert.equal(autoscriptFeedSourcesUrl('http://127.0.0.1:3852/'), 'http://127.0.0.1:3852/queue/priority/sources');
  assert.equal(autoscriptFeedWebSocketUrl('http://127.0.0.1:3852', ''), 'ws://127.0.0.1:3852/ws/priority');
  const again = arrangePrioritySources(sources);
  assert.deepEqual(again.map((row) => row.id), ids);
});

test('parseCdpItemId keeps colonful content_ref job ids and prefers meta.jobId', () => {
  const fromBody = parseCdpItemId('cdp:run_end:body:3913295ed88c:all');
  assert.equal(fromBody.event, 'run_end');
  assert.equal(fromBody.jobId, 'body:3913295ed88c');
  assert.equal(fromBody.tail, 'all');
  const plat = parseCdpItemId('cdp:platform_ok:body:3913295ed88c:gate');
  assert.equal(plat.event, 'platform_ok');
  assert.equal(plat.jobId, 'body:3913295ed88c');
  assert.equal(plat.tail, 'gate');
  const hex = parseCdpItemId('cdp:run_end:791282228fe147959a99977a4d0f65bc:all');
  assert.equal(hex.jobId, '791282228fe147959a99977a4d0f65bc');
  assert.equal(hex.tail, 'all');
  const preferred = parseCdpItemId('cdp:run_end:body-3913295ed88c:all', {
    id: 'cdp:run_end:body-3913295ed88c:all',
    meta: { jobId: 'body:3913295ed88c' }
  });
  assert.equal(preferred.jobId, 'body:3913295ed88c');
});

test('cdp run_end shows signal line and per-platform publish summary', () => {
  const job = '791282228fe147959a99977a4d0f65bc';
  const runEnd = {
    id: 'cdp:run_end:' + job + ':all',
    source: AUTOSCRIPT_CDP_SOURCE.id,
    createdAt: '2026-11-27T02:57:19.000Z',
    card: { title: '发布结束', text: '发布结束 成功 2/4', status: 'ok' },
    meta: {
      kind: 'cdp',
      via: 'cdp',
      event: 'run_end',
      channel: 'FX-黄金信号',
      symbol: 'XAU',
      direction: '做空',
      cardOpenedAt: '2026-11-27T02:50:00.000Z',
      successCount: 2,
      total: 4,
    },
  };
  const siblings = [
    runEnd,
    {
      id: 'cdp:platform_ok:' + job + ':gate',
      source: AUTOSCRIPT_CDP_SOURCE.id,
      createdAt: '2026-11-27T02:55:00.000Z',
      card: { platform: 'gate', text: '发布成功' },
      meta: { kind: 'cdp', event: 'platform_ok' },
    },
    {
      id: 'cdp:platform_fail:' + job + ':bitget',
      source: AUTOSCRIPT_CDP_SOURCE.id,
      createdAt: '2026-11-27T02:56:00.000Z',
      card: { platform: 'bitget', text: '未发出', reason: '编辑区仍在' },
      meta: { kind: 'cdp', event: 'platform_fail' },
    },
  ];
  assert.equal(isCdpRunSummary(runEnd), true);
  const sig = enrichCdpSignalFields(runEnd, siblings);
  assert.equal(sig.channel, 'FX-黄金信号');
  assert.equal(sig.symbol, 'XAU');
  assert.equal(sig.direction, '做空');
  assert.match(formatCdpRunMainLine(sig), /FX-黄金/);
  assert.match(formatCdpRunMainLine(sig), /XAU/);
  assert.match(formatCdpRunMainLine(sig), /做空/);
  assert.match(formatCdpRunMainLine(sig), /开单/);
  assert.match(formatCdpRunMainLine({ ...sig, cardId: '3229' }), /#3229/);
  const summary = buildCdpPlatformSummary(runEnd, siblings);
  assert.match(summary, /发布汇总 · 成功 2\/4/);
  assert.match(summary, /✓ Gate：done/);
  assert.match(summary, /✗ Bitget：error/);
  assert.doesNotMatch(summary, /发布结束 发布结束/);
  assert.equal(isCdpFeedFragment(siblings[1]), true);
  assert.equal(isCdpFeedFragment(siblings[2]), true);
  assert.equal(isCdpFeedFragment(runEnd), false);
  assert.match(cdpSignalMissingHint({}), /待补：/);
  assert.match(formatCdpRunMainLine({}), /— · — · — · 开单 —/);
});

test('cdp body content_ref ids still group platform rows onto the same run_end', () => {
  const job = 'body:3913295ed88c';
  const runEnd = {
    id: 'cdp:run_end:' + job + ':all',
    source: 'autoscript_cdp',
    createdAt: '2026-11-27T03:50:52.000Z',
    card: { title: '发布结束', text: '发布结束 成功 2/4', status: 'ok' },
    meta: { kind: 'cdp', event: 'run_end', successCount: 2, total: 4, jobId: job }
  };
  const siblings = [
    runEnd,
    {
      id: 'cdp:platform_ok:' + job + ':gate',
      source: 'autoscript_cdp',
      createdAt: '2026-11-27T03:49:55.000Z',
      card: { platform: 'gate', text: '发布成功' },
      meta: { kind: 'cdp', event: 'platform_ok', jobId: job }
    },
    {
      id: 'cdp:platform_fail:' + job + ':bitget',
      source: 'autoscript_cdp',
      createdAt: '2026-11-27T03:50:52.000Z',
      card: { platform: 'bitget', text: '未发出', reason: 'error' },
      meta: { kind: 'cdp', event: 'platform_fail', jobId: job }
    },
    {
      id: 'cdp:platform_ok:body:aaaa1111bbbb:okx',
      source: 'autoscript_cdp',
      createdAt: '2026-11-27T02:29:00.000Z',
      card: { platform: 'okx', text: '发布成功' },
      meta: { kind: 'cdp', event: 'platform_ok', jobId: 'body:aaaa1111bbbb' }
    }
  ];
  const summary = buildCdpPlatformSummary(runEnd, siblings);
  assert.match(summary, /发布汇总 · 成功 2\/4/);
  assert.match(summary, /✓ Gate：done/);
  assert.match(summary, /✗ Bitget：error/);
  assert.doesNotMatch(summary, /OKX/);
});

test('order and cdp items describe status and count as new cards', () => {
  const order = parseQueueItems({
    items: [{
      id: 'tlog:weex:3134:1',
      source: AUTOSCRIPT_ORDER_SOURCE.id,
      createdAt: '2026-11-24T18:42:52.261Z',
      card: {
        symbol: 'XAUUSDT',
        direction: 'SHORT',
        title: 'WEEX failed',
        text: 'invalid_symbol_or_direction',
        status: 'failed',
        exchange: 'weex',
        reason: 'invalid_symbol_or_direction',
        cardId: '3134'
      },
      meta: { kind: 'order', via: 'order' }
    }]
  })[0];
  assert.equal(isTradeCard(order), true);
  const view = describeItem(order, AUTOSCRIPT_ORDER_SOURCE.name);
  assert.equal(view.exchange, 'weex');
  assert.equal(view.status, 'failed');
  assert.equal(view.reason, 'invalid_symbol_or_direction');
  assert.equal(view.cardId, '3134');
  const cardWithOrigin = parseQueueItems({
    items: [{
      id: 'card:99',
      source: 'autoscript_cards',
      createdAt: '2026-11-29T10:00:00.000Z',
      card: { symbol: 'BTCUSDT', direction: 'LONG', channel: '熬鹰', cardId: '99' },
      meta: { kind: 'card', signalOrigin: 'kolvip', channelId: 'kolvip-scan-27' }
    }]
  })[0];
  const cardView = describeItem(cardWithOrigin, '信号卡片');
  assert.equal(cardView.feedOrigin, 'KOLVIP');
  assert.equal(cardView.channel, '熬鹰');
  assert.equal(resolveFeedOrigin({ source: 'tg_1001720924085', meta: {} }), 'Telegram');
  const cdp = parseQueueItems({
    items: [{
      id: 'cdp:platform_fail:j1:x',
      source: AUTOSCRIPT_CDP_SOURCE.id,
      createdAt: '2026-11-24T15:06:09.000Z',
      card: { title: 'X / Twitter 失败', text: 'chrome-error', status: 'fail', platform: 'X / Twitter' },
      meta: { kind: 'cdp', via: 'cdp' }
    }]
  })[0];
  assert.equal(describeItem(cdp).platform, 'X / Twitter');
  assert.equal(isTradeCard(cdp), true);
  const message = parseQueueItems({
    items: [{
      id: 'msg:kolvip_huajie:1',
      source: 'kolvip_huajie',
      createdAt: '2026-11-25T01:00:00.000Z',
      card: { title: '消息', text: 'Coin: #XAUUSDT' },
      meta: { kind: 'message', via: 'message' }
    }]
  })[0];
  assert.equal(isTradeCard(message), false);
  const rows = footerRows(
    arrangePrioritySources(DEFAULT_SOURCES),
    [order, cdp, message],
    {},
    false,
    { autoscript_orders: true, autoscript_cdp: true, kolvip_huajie: true, oi_report: true }
  );
  const orderRow = rows.find((row) => row.id === AUTOSCRIPT_ORDER_SOURCE.id);
  const pangmao = rows.find((row) => row.id === 'pangmao');
  const queen = rows.find((row) => row.id === 'kolvip_huajie');
  assert.equal(orderRow.unconfigured, false);
  assert.equal(orderRow.messages, 1);
  assert.equal(orderRow.newCards, 1);
  assert.ok(rows.indexOf(orderRow) < rows.indexOf(pangmao));
  assert.ok(rows.indexOf(pangmao) < rows.indexOf(queen));
  assert.equal(queen.messages, 1);
  assert.equal(queen.newCards, 0);
});

test('source count index matches per-source tally', () => {
  const items = [
    trade,
    plain,
    {
      id: 'copy:1',
      source: 'copy_lead_a',
      createdAt: trade.createdAt,
      card: { symbol: 'ETH' },
      meta: { kind: 'card', via: 'copy_trading' },
    },
  ];
  const seen = { pangmao: ['c1'] };
  const index = buildSourceCountIndex(items, seen);
  assert.deepEqual(sourceCountsFromIndex(index, 'pangmao'), sourceCounts(items, 'pangmao', seen));
  assert.deepEqual(sourceCountsFromIndex(index, 'copy_lead_a'), sourceCounts(items, 'copy_lead_a', seen));
  assert.deepEqual(sourceCountsFromIndex(index, BINANCE_COPY_ROOT_SOURCE_ID), sourceCounts(items, BINANCE_COPY_ROOT_SOURCE_ID, seen));
});

test('footer tab unseen counts in one pass', () => {
  const items = [
    { ...trade, id: 'c-new' },
    { id: 'copy:1', source: 'copy_lead_a', card: { symbol: 'BTC' }, meta: { kind: 'card', via: 'copy_trading' } },
    { id: 'tg:1', source: 'tg_1001720924085', card: { symbol: 'SOL' }, meta: { kind: 'card', via: 'card' } },
  ];
  const all = footerTabUnseenCounts(items, {});
  assert.equal(all.main, 1);
  assert.equal(all.copy, 1);
  assert.equal(all.telegram, 1);
  assert.equal(footerTabUnseenCount('copy', items, {}), all.copy);
});

test('footer tabs partition local feed sources', () => {
  assert.equal(PRIORITY_FOOTER_TABS.length, 4);
  assert.equal(parseFooterTabKey('telegram'), 'telegram');
  assert.equal(prioritySourceTab('tg_1001720924085'), 'telegram');
  assert.equal(prioritySourceTab('strategy_dabiaoke'), 'strategy');
  assert.equal(prioritySourceTab('copy_lead_abc'), 'copy');
  assert.equal(prioritySourceTab('kolvip_huajie'), 'main');
  assert.equal(isExtendedAutoscriptFeedSourceId('tg_1001720924085'), true);
  const sources = DEFAULT_SOURCES.concat([
    { id: 'tg_1001720924085', name: 'Leo' },
    { id: 'strategy_dabiaoke', name: '大镖客' },
    { id: 'kolvip_huajie', name: '华尔街女王' },
  ]);
  const telegramRows = arrangeSourcesForFooterTab('telegram', sources, []);
  assert.equal(telegramRows.some((r) => r.id === 'tg_1001720924085'), true);
  const telegramCatalogOnly = arrangeSourcesForFooterTab('telegram', DEFAULT_SOURCES, []);
  assert.equal(telegramCatalogOnly.some((r) => r.id === 'tg_1001908181865'), true);
  assert.equal(telegramCatalogOnly.some((r) => r.id === 'pangmao'), false);
  const mainRows = arrangeSourcesForFooterTab('main', sources, []);
  assert.equal(mainRows.some((r) => r.id === 'pangmao'), true);
  assert.equal(mainRows.some((r) => r.id === 'kolvip_huajie'), true);
  assert.equal(mainRows.some((r) => r.id === 'tg_1001720924085'), false);
  assert.equal(arrangeSourcesForFooterTab('strategy', sources, []).some((r) => r.id === 'strategy_dabiaoke'), true);
});

test('default item range is today from Hong Kong midnight', () => {
  assert.equal(DEFAULT_ITEM_RANGE, 'today');
  assert.equal(parseRangeKey(''), 'today');
  assert.equal(parseRangeKey(null), 'today');
  assert.equal(parseRangeKey('12h'), 'today');
  assert.equal(parseRangeKey('24h'), '24h');
  assert.equal(parseRangeKey('week'), 'week');
  assert.equal(parseRangeKey('30d'), '30d');
  assert.equal(parseRangeKey('all'), 'week');
  assert.equal(rangeOptionLabel('today'), '今天');
  assert.equal(rangeOptionLabel('30d'), '近30天');
  const now = new Date('2026-11-24T18:30:00.000Z'); // 2026-11-25 02:30 +08
  assert.equal(startOfHongKongDay(now), Date.parse('2026-11-24T16:00:00.000Z'));
  assert.equal(rangeStartMs('today', now), Date.parse('2026-11-24T16:00:00.000Z'));
  assert.equal(rangeStartMs('24h', now), Date.parse('2026-11-23T18:30:00.000Z'));
  assert.equal(itemInRange({ createdAt: '2026-11-24T15:59:59.000Z' }, 'today', now), false);
  assert.equal(itemInRange({ createdAt: '2026-11-24T16:00:00.000Z' }, 'today', now), true);
  assert.equal(itemInRange({ createdAt: '' }, 'today', now), false);
  assert.equal(itemInRange({ createdAt: '2026-11-24T15:59:59.000Z' }, 'week', now), true);
  assert.equal(itemInRange({ createdAt: Date.parse('2026-11-24T16:00:00.000Z') }, 'today', now), true);
  assert.equal(itemInRange({ created_at: '2026-11-24T16:00:00.000Z' }, 'today', now), true);
  const rows = filterItemsByRange([
    { id: 'old', createdAt: '2026-11-24T15:59:59.000Z' },
    { id: 'new', createdAt: '2026-11-24T16:00:01.000Z' }
  ], 'today', now);
  assert.deepEqual(rows.map((row) => row.id), ['new']);
});

test('source row stats suffix uses settled trades in range with exact label format', () => {
  const now = new Date('2026-11-24T18:30:00.000Z');
  const inTodayWin = {
    id: 'win-1',
    source: 'pangmao',
    createdAt: '2026-11-24T17:00:00.000Z',
    card: { symbol: 'BTC', direction: '多' },
    meta: { settled: true, outcome: 'win', rMultiple: 8.5 },
  };
  const inTodayLoss = {
    id: 'loss-1',
    source: 'pangmao',
    createdAt: '2026-11-24T17:30:00.000Z',
    card: { symbol: 'ETH', direction: '空' },
    meta: { settled: true, outcome: 'loss', rMultiple: -2.4 },
  };
  const pending = {
    id: 'pend-1',
    source: 'pangmao',
    createdAt: '2026-11-24T17:15:00.000Z',
    card: { symbol: 'SOL', direction: 'long', status: 'tpsl_set', exchange: 'bitget' },
    meta: { kind: 'order', via: 'order' },
  };
  const openSignal = {
    id: 'open-1',
    source: 'pangmao',
    createdAt: '2026-11-24T17:20:00.000Z',
    card: { symbol: 'BTC', direction: '多' },
    meta: { via: 'ocr', yield_pct: 1.25 },
  };
  const outOfToday = {
    id: 'old-1',
    source: 'pangmao',
    createdAt: '2026-11-23T12:00:00.000Z',
    card: { symbol: 'BTC' },
    meta: { settled: true, outcome: 'win', rMultiple: 6.2 },
  };
  const pool = [inTodayWin, inTodayLoss, pending, openSignal, outOfToday];
  assert.equal(isSettledEvaluatedTrade(pending), false);
  assert.equal(isSettledEvaluatedTrade(openSignal), false);
  assert.equal(isSettledEvaluatedTrade(inTodayWin), true);
  assert.equal(isSettledTradeWin(inTodayWin), true);
  assert.equal(isSettledTradeWin(inTodayLoss), false);

  const todayStats = sourceSettledTradeStats(pool, 'pangmao', 'today', now);
  assert.equal(todayStats.settled, 2);
  assert.equal(todayStats.wins, 1);
  assert.equal(todayStats.totalR, 6.1);
  assert.equal(formatSourceStatsSuffix(todayStats), '（50%|6.1R）');
  assert.equal(
    formatSourceNameWithStats('胖猫社区', todayStats),
    '胖猫社区（50%|6.1R）',
  );

  const weekStats = sourceSettledTradeStats(pool, 'pangmao', 'week', now);
  assert.equal(weekStats.settled, 3);
  assert.equal(formatSourceStatsSuffix(weekStats), '（67%|12.3R）');

  const rowsToday = footerRows(DEFAULT_SOURCES, filterItemsByRange(pool, 'today', now), {}, true, null, null, 'today', now);
  assert.equal(rowsToday[0].name, '胖猫社区（50%|6.1R）');
  const rowsWeek = footerRows(DEFAULT_SOURCES, filterItemsByRange(pool, 'week', now), {}, true, null, null, 'week', now);
  assert.equal(rowsWeek[0].name, '胖猫社区（67%|12.3R）');

  assert.equal(formatSourceNameWithStats('胖猫社区', { settled: 0, wins: 0, totalR: null }), '胖猫社区');
  assert.equal(tradeRMultipleValue({ meta: { realizedPnl: 120, initialRisk: 40 } }), 3);
  assert.equal(parseTradeNumber('12.3%'), 12.3);

  const noRStats = { settled: 2, wins: 1, totalR: null };
  assert.equal(formatSourceStatsSuffix(noRStats), '（50%）');
  assert.equal(formatSourceNameWithStats('胖猫社区', noRStats), '胖猫社区（50%）');

  const outcomeOnlyPool = [
    {
      id: 'w-out',
      source: 'pangmao',
      createdAt: '2026-11-24T17:00:00.000Z',
      card: { symbol: 'BTC' },
      meta: { settled: true, outcome: 'win' },
    },
    {
      id: 'l-out',
      source: 'pangmao',
      createdAt: '2026-11-24T17:05:00.000Z',
      card: { symbol: 'ETH' },
      meta: { settled: true, outcome: 'loss' },
    },
  ];
  const outcomeStats = sourceSettledTradeStats(outcomeOnlyPool, 'pangmao', 'today', now);
  assert.equal(outcomeStats.totalR, null);
  assert.equal(formatSourceStatsSuffix(outcomeStats), '（50%）');

  assert.equal(tradeRMultipleValue({
    meta: { settled: true, pnlPct: 4.5, riskPct: 1.5 },
  }), 3);
  assert.equal(tradeRMultipleValue({
    meta: { settled: true, yield_pct: 3 },
    card: { entryPrice: 100, stopPrice: 97 },
  }), 1);
  assert.equal(tradeRMultipleValue({
    meta: { settled: true, yield_pct: 2.5, riskPct: 5 },
  }), 0.5);
  assert.equal(tradeRMultipleValue({
    meta: { settled: true, realizedPnl: 10, yield_pct: 99, riskPct: 1 },
  }), null);
});

test('item range 30d uses rolling 30-day window from now', () => {
  const now = new Date('2026-11-24T18:30:00.000Z');
  const start30 = Date.parse('2026-10-25T18:30:00.000Z');
  assert.equal(rangeStartMs('30d', now), start30);
  assert.equal(itemInRange({ createdAt: '2026-10-25T18:29:59.000Z' }, '30d', now), false);
  assert.equal(itemInRange({ createdAt: '2026-10-25T18:30:00.000Z' }, '30d', now), true);
  assert.equal(itemInRange({ createdAt: '2026-11-24T18:30:00.000Z' }, '30d', now), true);
  const rows = filterItemsByRange([
    { id: 'outside', createdAt: '2026-10-25T18:29:59.000Z' },
    { id: 'inside', createdAt: '2026-10-25T18:30:00.000Z' }
  ], '30d', now);
  assert.deepEqual(rows.map((row) => row.id), ['inside']);
});

test('long lists fold after four rows until expanded', () => {
  assert.equal(LIST_FOLD_LIMIT, 4);
  const rows = [1, 2, 3, 4, 5].map((n) => ({ id: String(n) }));
  const folded = foldList(rows, 4, false);
  assert.deepEqual(folded.items.map((row) => row.id), ['1', '2', '3', '4']);
  assert.equal(folded.hidden, 1);
  assert.equal(folded.folded, true);
  const open = foldList(rows, 4, true);
  assert.equal(open.items.length, 5);
  assert.equal(open.folded, false);
  assert.equal(foldList(rows.slice(0, 4), 4, false).folded, false);
});

test('bubble settings offer a fetch range and four-line text fold styles', () => {
  const html = readFileSync(new URL('./price-bubble.html', import.meta.url), 'utf8');
  const css = readFileSync(new URL('./price-bubble.css', import.meta.url), 'utf8');
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  assert.match(html, /id="priorityRangeBar"/);
  assert.match(html, /id="priorityFooterTabs"/);
  assert.match(html, /id="priorityFooterRange"/);
  assert.match(html, /id="prioritySettingsRange"/);
  assert.match(html, /拉取范围/);
  assert.match(footer, /priorityFooterRange/);
  assert.match(css, /priority-item-text\.is-folded[^}]*-webkit-line-clamp:\s*4/s);
  assert.match(footer, /writeRangeKey/);
  assert.match(footer, /prepareTextFolds/);
  assert.match(footer, /展开其余/);
  assert.match(footer, /function wireTextFold/);
  assert.doesNotMatch(footer, /save_priority_config[\s\S]{0,120}range/);
});

test('autoscript and oi feed candidates prefer localhost then the Mac FRP path', () => {
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  assert.match(footer, /AUTOSCRIPT_FEED_BASE_CANDIDATES/);
  assert.match(footer, /45\.207\.196\.71:39137/);
  assert.match(footer, /OI_WEB_BASE_CANDIDATES/);
  assert.match(footer, /45\.207\.196\.71:39134/);
  assert.match(footer, /priorityFooterError/);
  assert.equal(AUTOSCRIPT_FEED_FRP_FALLBACK, 'http://45.207.196.71:39137');
  assert.equal(preferRemoteAutoscriptFeed('Mozilla/5.0 Windows NT 10.0'), true);
  assert.equal(preferRemoteAutoscriptFeed('Mozilla/5.0 Macintosh'), false);
  const macOrder = buildAutoscriptFeedBaseCandidates('', { preferRemote: false });
  assert.deepEqual(macOrder.slice(0, 2), AUTOSCRIPT_FEED_BASE_CANDIDATES);
  const winOrder = buildAutoscriptFeedBaseCandidates('', { preferRemote: true });
  assert.equal(winOrder[0], AUTOSCRIPT_FEED_FRP_FALLBACK);
  assert.equal(winOrder[winOrder.length - 1], 'http://127.0.0.1:3852');
  assert.match(footer, new RegExp('AUTOSCRIPT_FEED_WS_RECONNECT_MS = ' + AUTOSCRIPT_FEED_WS_RECONNECT_MS));
});

test('mergeAutoscriptFeedSnapshot keeps prior extended rows on transient empty polls', () => {
  const pangmao = { id: 'p1', source: 'pangmao', card: {}, meta: {} };
  const copyRow = {
    id: 'copy:1',
    source: 'copy_lead_demo',
    createdAt: '2026-11-30T00:00:00.000Z',
    card: { symbol: 'BTCUSDT' },
    meta: { via: 'copy_trading' },
  };
  const existing = [pangmao, copyRow];
  assert.deepEqual(mergeAutoscriptFeedSnapshot(existing, []), existing);
  const cleared = mergeAutoscriptFeedSnapshot(existing, [], { confirmedEmpty: true });
  assert.deepEqual(cleared, [pangmao]);
});

test('buildAutoscriptFeedPollMergeOptions marks confirmedEmpty only when every source polls ok-empty', () => {
  const partialOk = buildAutoscriptFeedPollMergeOptions(
    [{ sourceId: 'copy_lead_a', ok: true, items: [] }, { sourceId: 'copy_lead_b', ok: false, items: [] }],
    [],
    2,
  );
  // ok-empty is not authoritative; do not schedule a replace that would flash empty.
  assert.deepEqual(partialOk.replaceSourceIds, []);
  assert.equal(partialOk.confirmedEmpty, false);

  const allOkEmpty = buildAutoscriptFeedPollMergeOptions(
    [{ sourceId: 'copy_lead_a', ok: true, items: [] }, { sourceId: 'copy_lead_b', ok: true, items: [] }],
    [],
    2,
  );
  assert.deepEqual(allOkEmpty.replaceSourceIds, []);
  assert.equal(allOkEmpty.confirmedEmpty, true);

  const withRows = buildAutoscriptFeedPollMergeOptions(
    [
      { sourceId: 'copy_lead_a', ok: true, items: [{ id: 'copy:a', source: 'copy_lead_a' }] },
      { sourceId: 'copy_lead_b', ok: true, items: [] },
    ],
    [{ id: 'copy:a', source: 'copy_lead_a' }],
    2,
  );
  assert.deepEqual(withRows.replaceSourceIds, ['copy_lead_a']);
  assert.equal(withRows.confirmedEmpty, false);
});

test('ok-empty copy poll keeps last-good lead rows instead of flashing empty', () => {
  const keep = {
    id: 'copy:old',
    source: 'copy_lead_alpha',
    card: { symbol: 'ETH' },
    meta: { via: 'copy_trading' },
  };
  const fresh = {
    id: 'copy:new',
    source: 'copy_lead_beta',
    card: { symbol: 'BTC' },
    meta: { via: 'copy_trading' },
  };
  const opts = buildAutoscriptFeedPollMergeOptions(
    [
      { sourceId: 'copy_lead_alpha', ok: true, items: [] },
      { sourceId: 'copy_lead_beta', ok: true, items: [fresh] },
    ],
    [fresh],
    2,
  );
  const merged = mergeAutoscriptFeedSnapshot([keep, fresh], [fresh], opts);
  assert.ok(merged.some((it) => it.id === 'copy:old'));
  assert.ok(merged.some((it) => it.id === 'copy:new'));
});

test('itemSurvivesRelayKnownSources keeps copy_lead rows missing from the relay catalog', () => {
  const known = { pangmao: true, binance_copy_trading: true };
  assert.equal(itemSurvivesRelayKnownSources({ id: 'p1', source: 'pangmao' }, known), true);
  assert.equal(itemSurvivesRelayKnownSources({ id: 'x1', source: 'unknown_relay' }, known), false);
  assert.equal(
    itemSurvivesRelayKnownSources({ id: 'copy:1', source: 'copy_lead_demo' }, known),
    true,
  );
});

test('syncOnce filters relay snapshot items with itemSurvivesRelayKnownSources', () => {
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  assert.match(
    footer,
    /state\.items = nextItems\.filter\(function \(item\) \{\s*return itemSurvivesRelayKnownSources\(item, knownSources\);/,
  );
});

test('partial autoscript poll does not drop rows for sources that failed to refresh', () => {
  const keep = {
    id: 'copy:old',
    source: 'copy_lead_beta',
    card: { symbol: 'ETH' },
    meta: { via: 'copy_trading' },
  };
  const fresh = {
    id: 'copy:new',
    source: 'copy_lead_alpha',
    card: { symbol: 'BTC' },
    meta: { via: 'copy_trading' },
  };
  const existing = [keep, fresh];
  const opts = buildAutoscriptFeedPollMergeOptions(
    [{ sourceId: 'copy_lead_alpha', ok: true }],
    [fresh],
    2,
  );
  const merged = mergeAutoscriptFeedSnapshot(existing, [fresh], opts);
  assert.ok(merged.some((it) => it.id === 'copy:old'));
  assert.ok(merged.some((it) => it.id === 'copy:new'));
});

test('pullAutoscriptFeed applies partial merge options on poll success', () => {
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  assert.match(
    footer,
    /applyAutoscriptItems\(\s*next,\s*'snapshot',\s*buildAutoscriptFeedPollMergeOptions\(groups, next, catalog\.length\)\s*\)/,
  );
  assert.match(footer, /listScrollPreserve/);
});

test('mergeAutoscriptFeedSnapshot patches only sources that succeeded on partial polls', () => {
  const keep = {
    id: 'copy:old',
    source: 'copy_lead_alpha',
    card: { symbol: 'ETH' },
    meta: { via: 'copy_trading' },
  };
  const fresh = {
    id: 'copy:new',
    source: 'copy_lead_beta',
    card: { symbol: 'BTC' },
    meta: { via: 'copy_trading' },
  };
  const existing = [keep, fresh];
  const partial = mergeAutoscriptFeedSnapshot(
    existing,
  [{ id: 'copy:beta2', source: 'copy_lead_beta', card: { symbol: 'SOL' }, meta: {} }],
    { replaceSourceIds: ['copy_lead_beta'] },
  );
  assert.ok(partial.some((it) => it.id === 'copy:old'));
  assert.ok(partial.some((it) => it.id === 'copy:beta2'));
  assert.ok(!partial.some((it) => it.id === 'copy:new'));
});

test('mergeRelayQueueWithLocalItems keeps relay copy rows when autoscript feed is down', () => {
  const copyFromRelay = {
    id: 'copy:relay:1',
    source: 'copy_lead_demo',
    createdAt: '2026-11-30T00:00:00.000Z',
    card: { symbol: 'BTCUSDT' },
    meta: { via: 'copy_trading' },
  };
  const pangmao = { id: 'p1', source: 'pangmao', card: {}, meta: {} };
  const localCopy = { id: 'copy:local:1', source: 'copy_lead_local', card: {}, meta: { via: 'copy_trading' } };
  const mergedDown = mergeRelayQueueWithLocalItems(
    [copyFromRelay, pangmao],
    [localCopy],
    false,
  );
  assert.ok(mergedDown.some((it) => it.id === 'copy:relay:1'));
  assert.ok(mergedDown.some((it) => it.id === 'p1'));
  const mergedUp = mergeRelayQueueWithLocalItems([copyFromRelay, pangmao], [localCopy], true);
  assert.ok(!mergedUp.some((it) => it.id === 'copy:relay:1'));
  assert.ok(mergedUp.some((it) => it.id === 'copy:local:1'));
});

test('expanded list panel is not crushed by the compact bubble and uses a thin scrollbar', () => {
  const css = readFileSync(new URL('./price-bubble.css', import.meta.url), 'utf8');
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  assert.match(footer, /classList\.add\('priority-expanded'\)/);
  assert.match(css, /body\.priority-expanded \.bubble-stage\s*\{[^}]*display:\s*none/s);
  assert.match(css, /body\.priority-expanded \.priority-panel\s*\{[^}]*min-height:\s*280px/s);
  assert.match(css, /body\.priority-expanded \.priority-panel-list\s*\{[^}]*min-height:\s*200px/s);
  assert.match(css, /body\.priority-expanded \.priority-footer\s*\{[^}]*max-height:\s*132px/s);
  assert.match(css, /\.priority-footer::-webkit-scrollbar\s*,\s*\.priority-panel-list::-webkit-scrollbar\s*\{[^}]*width:\s*6px/s);
  assert.match(css, /scrollbar-width:\s*thin/);
});

test('latest signal-card hint summarizes channel, symbol, price, direction and Hong Kong time', () => {
  const card = {
    id: 'card:3148',
    source: AUTOSCRIPT_CARD_SOURCE.id,
    createdAt: '2026-11-24T19:46:26.622Z',
    card: {
      channel: '币安杀手',
      symbol: 'NEAR',
      entry: '2.780 - 2.800',
      direction: '做多',
      title: 'NEAR · 做多',
      text: 'ENTRY: 2.780 - 2.800',
    },
    meta: { kind: 'card', via: 'card' },
  };
  const laterMessage = {
    id: 'msg:1',
    source: 'kolvip_huajie',
    createdAt: '2026-11-25T02:00:00.000Z',
    card: { title: '消息', text: 'hello', channel: '华尔街女王' },
    meta: { kind: 'message', via: 'message' },
  };
  const olderCard = {
    id: 'card:3143',
    source: AUTOSCRIPT_CARD_SOURCE.id,
    createdAt: '2026-11-24T19:13:20.428Z',
    card: { channel: 'FX-黄金信号', symbol: 'XAU', entry: '3568', direction: '做空' },
    meta: { kind: 'card', via: 'card' },
  };
  const order = {
    id: 'tlog:1',
    source: AUTOSCRIPT_ORDER_SOURCE.id,
    createdAt: '2026-11-25T03:00:00.000Z',
    card: { symbol: 'XAUUSDT', direction: 'SHORT', entry: '3568' },
    meta: { kind: 'order', via: 'order' },
  };

  assert.equal(isSignalCard(card), true);
  assert.equal(isSignalCard({ ...card, source: 'kolvip_binance_killer' }), true);
  assert.equal(isSignalCard(laterMessage), false);
  assert.equal(isSignalCard(order), false);
  assert.equal(isSignalCard(plain), false);
  assert.equal(isTradeCard(trade), true);
  assert.equal(isSignalCard(trade), false);

  const view = describeItem(card);
  assert.equal(view.channel, '币安杀手');
  assert.equal(view.symbol, 'NEAR');
  assert.equal(view.entry, '2.780 - 2.800');
  assert.equal(view.price, '');
  assert.equal(view.direction, '做多');

  assert.equal(truncateChannelName('币安杀手'), '币安杀手');
  assert.equal(truncateChannelName('华尔街女王'), '华尔街女王');
  assert.equal(truncateChannelName('零下二度VIP禁言群'), '零下二度V...');
  assert.equal(truncateChannelName(''), '');
  assert.equal(truncateChannelName(null), '');

  assert.equal(
    formatLatestCardHint(card),
    '币安杀手 · NEAR · 2.780 - 2.800 · 做多 · 11-25 03:46'
  );
  assert.equal(
    formatLatestCardHint({
      ...card,
      card: { ...card.card, channel: '华尔街女王' },
    }),
    '华尔街女王 · NEAR · 2.780 - 2.800 · 做多 · 11-25 03:46'
  );
  assert.equal(
    formatLatestCardHint({
      ...card,
      card: { ...card.card, channel: '零下二度VIP禁言群' },
    }),
    '零下二度V... · NEAR · 2.780 - 2.800 · 做多 · 11-25 03:46'
  );

  const priced = {
    ...card,
    card: { ...card.card, price: '2.791', entry: '2.780 - 2.800' },
  };
  assert.equal(
    formatLatestCardHint(priced),
    '币安杀手 · NEAR · 2.791 · 做多 · 11-25 03:46'
  );

  const sparse = {
    id: 'card:3135',
    source: AUTOSCRIPT_CARD_SOURCE.id,
    createdAt: '2026-11-25T01:15:12.222Z',
    card: { symbol: 'BTCUSDT', direction: '做多', title: '卡片 #3135' },
    meta: { kind: 'card', via: 'card' },
  };
  assert.equal(formatLatestCardHint(sparse), 'BTCUSDT · 做多 · 11-25 09:15');
  assert.equal(formatLatestCardHint(null), '');

  const latest = latestSignalCard([laterMessage, olderCard, order, sparse, card]);
  assert.equal(latest.id, 'card:3135');
  assert.equal(formatLatestCardHint(latest), 'BTCUSDT · 做多 · 11-25 09:15');
  assert.doesNotMatch(formatLatestCardHint(card), /最近卡片/);
  const footerSrc = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const hintFn = footerSrc.slice(
    footerSrc.indexOf('export function formatLatestCardHint'),
    footerSrc.indexOf('export function itemInRange')
  );
  assert.doesNotMatch(hintFn, /最近卡片/);

  const tiedKolvip = {
    ...sparse,
    id: 'chcard:kolvip:3135',
    source: 'kolvip_huajie',
  };
  assert.equal(latestSignalCard([tiedKolvip, sparse]).source, AUTOSCRIPT_CARD_SOURCE.id);

  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const hintFnSrc = footer.slice(
    footer.indexOf('function updatePriorityFilterHint'),
    footer.indexOf('function renderRangeBars')
  );
  assert.match(hintFnSrc, /formatLatestCardHint\(latestSignalCard\(state\.items/);
  assert.match(hintFnSrc, /classList\.add\('is-latest'\)/);
  assert.match(hintFnSrc, /该时段暂无消息/);
  const css = readFileSync(new URL('./price-bubble.css', import.meta.url), 'utf8');
  assert.match(css, /\.priority-filter-hint\.is-latest\s*\{[^}]*color:\s*#c9d1d9/s);
  assert.match(footer, /该时段暂无消息[\s\S]{0,80}已隐藏/);
});

test('latest-card hint stays a short summary and hides unparsed symbol/direction', () => {
  assert.equal(compactHintSymbol('BTC'), 'BTC');
  assert.equal(compactHintSymbol('ETHUSDT'), 'ETHUSDT');
  assert.equal(compactHintSymbol('比特币 方向：做多 入场：当前5.84-5.89附近'), '');
  assert.equal(compactHintDirection('做多'), '做多');
  assert.equal(compactHintDirection('SHORT'), 'SHORT');
  assert.equal(compactHintDirection('做多 入场：当前5.84-5.89附近 信心度：中 倍数：5倍 仓位：10% 止盈：点位1：6.05万附近（求稳） 点位2：6.22万附近 点位3：6.4万 止损：小幅跌破5.78万一点。 理由：'), '做多');
  assert.equal(compactHintDirection('当前5.84-5.89附近 信心度：中 倍数：5倍'), '');
  assert.equal(compactHintPrice('2.780 - 2.800'), '2.780 - 2.800');
  assert.equal(compactHintPrice('3568'), '3568');
  assert.equal(
    compactHintPrice('当前5.84-5.89附近 信心度：中 倍数：5倍 仓位：10% 止盈：点位1：6.05万附近（求稳） 点位2：6.22万附近 点位3：6.4万 止损：小幅跌破5.78万一点。 理由：'),
    '5.84-5.89'
  );
  assert.doesNotMatch(compactHintPrice('当前5.84-5.89附近 信心度：中 仓位：10% 止盈：6.05万 止损：5.78万 理由：支撑'), /止盈|止损|理由|仓位|信心度/);

  const shuqin = {
    id: 'card:3155',
    source: AUTOSCRIPT_CARD_SOURCE.id,
    createdAt: '2026-11-25T02:47:28.912Z',
    card: {
      channel: '淑琴',
      symbol: 'BTC',
      direction: '做多 入场：当前5.84-5.89附近 信心度：中 倍数：5倍 仓位：10% 止盈：点位1：6.05万附近（求稳） 点位2：6.22万附近 点位3：6.4万 止损：小幅跌破5.78万一点。 理由：',
      entry: '当前5.84-5.89附近 信心度：中 倍数：5倍 仓位：10% 止盈：点位1：6.05万附近（求稳） 点位2：6.22万附近 点位3：6.4万 止损：小幅跌破5.78万一点。 理由：',
      title: '比特币信号',
      text: '比特币 方向：做多 入场：当前5.84-5.89附近 信心度：中 倍数：5倍 仓位：10%',
    },
    meta: { kind: 'card', via: 'card' },
  };
  assert.equal(formatLatestCardHint(shuqin), '淑琴 · BTC · 5.84-5.89 · 做多 · 11-25 10:47');
  assert.doesNotMatch(formatLatestCardHint(shuqin), /止盈|止损|理由|仓位|信心度|倍数|点位|入场/);

  const noDirection = {
    ...shuqin,
    card: { ...shuqin.card, direction: '当前5.84-5.89附近 信心度：中 仓位：10%' },
  };
  assert.equal(formatLatestCardHint(noDirection), '');

  const noSymbol = {
    ...shuqin,
    card: { ...shuqin.card, symbol: '比特币可以在前低附近挂一单，还是老样子' },
  };
  assert.equal(formatLatestCardHint(noSymbol), '');
});

test('autoscript order snapshots and live frames upsert the same venue+card instead of appending', () => {
  const first = {
    id: 'tlog:bitget:3141:2026-11-25T05:12:34.899Z',
    source: AUTOSCRIPT_ORDER_SOURCE.id,
    createdAt: '2026-11-25T05:12:34.899Z',
    card: { symbol: 'MMT', direction: 'long', status: 'tpsl_set', exchange: 'bitget', cardId: '3141' },
    meta: { kind: 'order', via: 'order', event: 'order_persist' },
  };
  const later = {
    id: 'tlog:bitget:3141:2026-11-25T10:44:53.536Z',
    source: AUTOSCRIPT_ORDER_SOURCE.id,
    createdAt: '2026-11-25T10:44:53.536Z',
    card: { symbol: 'MMT', direction: 'long', status: 'tpsl_set', exchange: 'bitget', cardId: '3141' },
    meta: { kind: 'order', via: 'order', event: 'order_persist' },
  };
  const filled = {
    id: 'tlog:bitget:3141:2026-11-25T10:45:00.000Z',
    source: AUTOSCRIPT_ORDER_SOURCE.id,
    createdAt: '2026-11-25T10:45:00.000Z',
    card: { symbol: 'MMT', direction: 'long', status: 'filled', exchange: 'bitget', cardId: '3141' },
    meta: { kind: 'order', via: 'order', event: 'order_persist' },
  };
  assert.equal(autoscriptOrderIdentityId(first), 'order:bitget:3141');
  const parsed = parseQueueItems({ items: [first, later, filled] });
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 'order:bitget:3141');
  assert.equal(parsed[0].card.status, 'filled');

  let items = ingestPriorityFrame([], { type: 'priority_card', ...first });
  items = ingestPriorityFrame(items, { type: 'priority_card', ...later });
  items = ingestPriorityFrame(items, { type: 'priority_card', ...filled });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'order:bitget:3141');
  assert.equal(items[0].card.status, 'filled');

  const weex = {
    id: 'tlog:weex:3141:2026-11-25T05:12:34.899Z',
    source: AUTOSCRIPT_ORDER_SOURCE.id,
    createdAt: '2026-11-25T05:12:34.899Z',
    card: { symbol: 'MMT', direction: 'long', status: 'failed', exchange: 'weex', cardId: '3141' },
    meta: { kind: 'order', via: 'order' },
  };
  const both = parseQueueItems({ items: [first, weex] });
  assert.deepEqual(both.map((row) => row.id).sort(), ['order:bitget:3141', 'order:weex:3141']);
});

test('planPriorityLiveRender coalesces bursts and honors an active timer', () => {
  const interval = PRIORITY_LIVE_RENDER_COALESCE_MS;
  assert.equal(interval, 300);
  assert.deepEqual(
    planPriorityLiveRender({ now: 1000, lastFlushAt: 0, timerActive: false, intervalMs: interval }),
    { action: 'flush' }
  );
  assert.deepEqual(
    planPriorityLiveRender({ now: 1100, lastFlushAt: 1000, timerActive: false, intervalMs: interval }),
    { action: 'scheduled', delayMs: 200 }
  );
  assert.deepEqual(
    planPriorityLiveRender({ now: 1100, lastFlushAt: 0, timerActive: true, intervalMs: interval }),
    { action: 'wait' }
  );
});

test('live priority_card schedules coalesced footer render instead of immediate full render', () => {
  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const remember = footer.slice(
    footer.indexOf('function rememberFrame'),
    footer.indexOf('function syncOnce')
  );
  assert.match(remember, /scheduleCoalescedRender\(\)/);
  assert.doesNotMatch(remember, /\brender\(\);\s*\n\s*\}\s*\n\s*function syncOnce/);
  const autoscriptWs = footer.slice(
    footer.indexOf('function openAutoscriptSocket'),
    footer.indexOf('function startAutoscriptFeed')
  );
  assert.match(autoscriptWs, /scheduleCoalescedRender\(\)/);
});

test('跟单气泡：倍数行从正文移除，数值放到 priority-item-meta 末尾', () => {
  const body = [
    '📈 SNDKUSDT 做多',
    '入场：90.5 USDT',
    '开单价值：543000.00 USDT',
    '倍数：3.27（本笔开仓价值 543000 / 平均开仓价值 165803.8 USDT，上月日历月）',
  ].join('\n');
  const item = {
    id: 'copy:close:copy_lead_liuyuan:1',
    source: 'copy_lead_liuyuan',
    createdAt: '2026-12-10T06:00:00.000Z',
    card: { title: '鎏渊 【平仓】SNDKUSDT 做多 → 平 90.5', text: body },
    meta: { kind: 'card', via: 'copy_trading', event: 'copy_close', isClose: true },
  };
  const view = describeItem(item, '鎏渊');
  // 标题与正文之间沿用原有的空格拼接（shortText 一直是 title + ' ' + body）
  assert.equal(view.text, [
    '鎏渊 【平仓】SNDKUSDT 做多 → 平 90.5' + ' ' + '📈 SNDKUSDT 做多',
    '出场：90.5 USDT',
    '开单价值：543000.00 USDT',
  ].join('\n'));
  assert.equal(view.openNotionalMultiple, '3.27');

  const noMultiple = describeItem({ ...item, card: { title: item.card.title, text: '📈 SNDKUSDT 做多' } }, '鎏渊');
  assert.equal(noMultiple.openNotionalMultiple, '');

  // 其它以「倍数：」开头、但不是 auto-script 倍数行的内容不删
  const other = splitCopyOpenNotionalMultipleLine('倍数：2 倍杠杆');
  assert.deepEqual(other, { text: '倍数：2 倍杠杆', multiple: '' });

  // 超过 160 字的正文：先去掉倍数行再截断，倍数仍能取到
  const long = 'x'.repeat(170) + '\n倍数：0.08（本笔开仓价值 305.2 / 平均开仓价值 3598.8 USDT，上月日历月）';
  const longSplit = splitCopyOpenNotionalMultipleLine(long);
  assert.equal(longSplit.multiple, '0.08');
  assert.equal(longSplit.text, 'x'.repeat(170));

  const footer = readFileSync(new URL('./priority-footer.js', import.meta.url), 'utf8');
  const render = footer.slice(footer.indexOf('function renderList()'), footer.indexOf('function prepareTextFolds('));
  assert.doesNotMatch(render, /\bcopyFeedItems\b/);
  assert.match(render, /computeCopyTradingLegDepthByItemId\(positionFeedItems\)/);
  assert.match(render, /computeCopyTradingPositionStateByItemId\(positionFeedItems\)/);
  const multipleAt = render.indexOf("openMultiple.className = 'priority-copy-multiple'");
  const metaAppendAt = render.indexOf('article.appendChild(meta);');
  assert.ok(multipleAt > 0 && metaAppendAt > multipleAt, '倍数数值应在 meta 追加到 article 之前加入 meta');
});
