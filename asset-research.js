/* global window */
(function () {
  var VOL_PATH = 'data/asset-research/vol-2026-12-07-1032.json';
  var OI_PATH = 'data/asset-research/oi-anomaly.json';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function $(id) { return document.getElementById(id); }

  function num(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number' && isFinite(v)) return String(v);
    return String(v);
  }

  function pct(v) {
    if (v == null || v === '' || !isFinite(Number(v))) return '';
    var n = Number(v);
    var s = (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
    return s;
  }

  function fmtRes(arr) {
    if (!arr || !arr.length) return '—';
    return arr.join(',');
  }

  function tableHtml(cols, rows, opts) {
    opts = opts || {};
    var align = opts.align || [];
    var h = '<div class="ar-table-wrap"><table class="ar-table"><thead><tr>';
    cols.forEach(function (c, i) {
      h += '<th' + (align[i] === 'end' ? ' class="num"' : '') + '>' + esc(c) + '</th>';
    });
    h += '</tr></thead><tbody>';
    if (!rows || !rows.length) {
      h += '<tr><td colspan="' + cols.length + '" class="ar-empty">暂无行</td></tr>';
    } else {
      rows.forEach(function (r) {
        h += '<tr>';
        r.forEach(function (cell, i) {
          var classes = [];
          if (align[i] === 'end') classes.push('num');
          if (typeof cell === 'object' && cell && cell.text != null) {
            if (cell.tone) classes.push('ar-' + cell.tone);
            cell = cell.text;
          }
          h += '<td' + (classes.length ? ' class="' + classes.join(' ') + '"' : '') + '>' + esc(cell) + '</td>';
        });
        h += '</tr>';
      });
    }
    h += '</tbody></table></div>';
    return h;
  }

  function segHtml(name, value, options) {
    var h = '<div class="ar-seg" role="group" data-ar-seg="' + esc(name) + '">';
    options.forEach(function (o) {
      var on = o.value === value;
      h += '<button type="button" class="ar-seg-btn' + (on ? ' on' : '') + '" data-ar-seg-val="' + esc(o.value) + '"' + (on ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(o.label) + '</button>';
    });
    h += '</div>';
    return h;
  }

  function sortRows(rows, key, dir) {
    var mul = dir === 'asc' ? 1 : -1;
    return rows.slice().sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mul;
      var as = String(av), bs = String(bv);
      var an = Number(as.replace(/[+%,]/g, '')), bn = Number(bs.replace(/[+%,]/g, ''));
      if (isFinite(an) && isFinite(bn) && /[%+\-0-9.]/.test(as) && /[%+\-0-9.]/.test(bs)) return (an - bn) * mul;
      return as.localeCompare(bs, 'zh') * mul;
    });
  }

  var api = {
    VOL_PATH: VOL_PATH,
    OI_PATH: OI_PATH,
    openPane: function (pane) {
      var p = pane === 'oi' ? 'oi' : 'vol';
      document.querySelectorAll('[data-ar-pane]').forEach(function (a) {
        var on = a.getAttribute('data-ar-pane') === p;
        a.classList.toggle('on', on);
        a.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      var vp = $('arVolPane'), op = $('arOiPane');
      if (vp) vp.hidden = p !== 'vol';
      if (op) op.hidden = p !== 'oi';
      return p;
    },

    renderVol: function (state) {
      var el = $('arVolHost');
      if (!el) return;
      var S = state.assetResearch;
      var V = S.vol;
      if (V.status === 'loading') { el.innerHTML = '<div class="nodata">加载中…</div>'; return; }
      if (V.status === 'error') { el.innerHTML = '<div class="msg error">' + esc(V.error) + '</div>'; return; }
      if (V.status === 'missing') { el.innerHTML = '<div class="nodata">尚无 <code>' + esc(VOL_PATH) + '</code>。</div>'; return; }
      var d = V.data;
      if (!d) { el.innerHTML = '<div class="nodata">（空）</div>'; return; }

      var view = S.volView || 'reversal';
      var tf = S.volTf || '1h';
      var uni = S.volUni || 'crypto';

      var h = '';
      h += '<div class="ar-callout">' + esc(d.caveat || '样本频率不是期望值，不构成可操作交易建议。') + '</div>';
      h += '<p class="hint">冻结快照 <code>' + esc(d.archive_id || '') + '</code> · 币种 ' + esc(d.captured_at_hkt || '') + ' · 主要资产 ' + esc(d.majors_fetched_at_hkt || '') + '（香港时间）。' + esc(d.lookback || '') + '。大波：' + esc(d.large_bar_def || '') + '</p>';
      h += '<p class="hint">梯队：' + esc(d.tier_source || '') + ' · assignmentMode=' + esc(d.assignmentMode || '') + ' · t1=' + esc(d.t1 || '') + ' · t2=' + esc(String(d.t2_count || '')) + '。缺数：' + esc(d.omit || '') + '</p>';
      if (d.highlights && d.highlights.length) {
        h += '<p class="hint">最新会话波动较大：' + esc(d.highlights.join('；')) + '</p>';
      }

      h += segHtml('volView', view, [
        { value: 'reversal', label: '反转报告' },
        { value: 'session', label: '最新会话' },
        { value: 'majors', label: '主要资产均值' },
        { value: 'crypto', label: '一二梯队币' },
      ]);
      if (view !== 'session') {
        h += segHtml('volTf', tf, [
          { value: '15m', label: '15m' },
          { value: '1h', label: '1h' },
          { value: '4h', label: '4h' },
          { value: '1d', label: '日线' },
        ]);
      }
      if (view === 'reversal') {
        h += segHtml('volUni', uni, [
          { value: 'crypto', label: '一二梯队池' },
          { value: 'majors', label: '主要资产池' },
        ]);
      }

      if (view === 'session') {
        var srows = (d.session_rows || []).map(function (r) {
          return [r[0], r[1], r[2], r[3], r[4], r[5], r[6] === '偏大' ? { text: '偏大', tone: 'warn' } : (r[6] || '—')];
        });
        h += tableHtml(['资产', '会话日', '口径', '收盘/最新', '涨跌', '波幅', '相对常态'], srows, { align: ['start','start','start','end','end','end','start'] });
      } else if (view === 'majors' || view === 'crypto') {
        var cols = view === 'majors'
          ? ['资产', '样本K', '均波幅', '均上冲', '均下探', '|涨跌|均', '大涨后延续', '大跌后延续']
          : ['梯队', '币种', '样本K', '均波幅', '均上冲', '均下探', '|涨跌|均', '大涨后延续', '大跌后延续'];
        var src = view === 'majors' ? (d.major_tf || {}) : (d.crypto_tf || {});
        var rows = (src[tf] || []).slice();
        var q = (S.volQ || '').trim().toLowerCase();
        if (q) {
          rows = rows.filter(function (r) {
            return r.join(' ').toLowerCase().indexOf(q) >= 0;
          });
        }
        h += '<div class="ar-bar"><input id="arVolQ" type="search" placeholder="筛选标的…" value="' + esc(S.volQ || '') + '" autocomplete="off"><span class="res-info">' + rows.length + ' 行 · ' + esc(tf) + '</span></div>';
        var agg = (d.meta && d.meta.agg && d.meta.agg[tf]) || '';
        if (agg) h += '<p class="hint">' + esc(agg) + '</p>';
        h += tableHtml(cols, rows, { align: view === 'majors' ? ['start','end','end','end','end','end','start','start'] : ['start','start','end','end','end','end','end','start','start'] });
      } else {
        var rm = (d.rev && d.rev.meta) || {};
        var rt = (d.rev && d.rev.tables) || {};
        var block = ((rt[uni] || {})[tf]) || {};
        h += '<p class="hint">资产池：' + (uni === 'crypto' ? '一二梯队' : '主要资产') + ' · 周期 ' + esc(tf) + ' · 参与标的 ' + esc(String(block.n_sym || '—')) + '。' + esc(block.note || '') + ' ' + esc(rm.ohlc_note || '') + '</p>';
        h += '<p class="hint">' + esc(rm.pnl_sign || '') + ' 盈亏未计手续费与滑点。反转补算时点：' + esc(rm.computed_at_hkt || '') + '（香港时间）。</p>';
        h += '<h3 class="ar-h3">延续长度（含触发根）</h3>';
        h += tableHtml(['方向', '大波n', '止于1根', '恰2根', '3根+'], block.cont || [], { align: ['start','end','end','end','end'] });
        h += '<h3 class="ar-h3">反转进场样本</h3>';
        h += tableHtml(['进场规则', '触发', 'n', '下一根胜率', '下一根均盈亏', '触及失效', '再下一根胜率', '再下一根均盈亏', '备注'], block.rev || [], { align: ['start','start','end','end','end','end','end','end','start'] });
        if (rm.setups) {
          h += '<h3 class="ar-h3">进场定义</h3><ul class="ar-ul">';
          Object.keys(rm.setups).forEach(function (k) {
            h += '<li><strong>' + esc(k) + '</strong>：' + esc(rm.setups[k]) + '</li>';
          });
          h += '</ul>';
        }
      }
      el.innerHTML = h;
    },

    renderOi: function (state) {
      var el = $('arOiHost');
      if (!el) return;
      var S = state.assetResearch;
      var O = S.oi;
      if (O.status === 'loading') { el.innerHTML = '<div class="nodata">加载中…</div>'; return; }
      if (O.status === 'error') { el.innerHTML = '<div class="msg error">' + esc(O.error) + '</div>'; return; }
      if (O.status === 'missing') { el.innerHTML = '<div class="nodata">尚无 <code>' + esc(OI_PATH) + '</code>。</div>'; return; }
      var d = O.data;
      if (!d) { el.innerHTML = '<div class="nodata">（空）</div>'; return; }

      var view = S.oiView || 'anomalies';
      var boardSet = S.oiBoard || 'afternoon_1h';
      var kind = S.oiKind || 'all';
      var q = (S.oiQ || '').trim().toLowerCase();
      var sortKey = S.oiSort || (view === 'anomalies' ? 'ts' : 'strength');
      var sortDir = S.oiSortDir || 'desc';

      var h = '';
      h += '<div class="ar-callout">' + esc(d.caveat || '') + '</div>';
      var kou = d['口径'] || {};
      h += '<p class="hint">口径：' + esc(kou.repo || '') + ' · ' + esc(kou.market || '') + ' · 异动类型 ' + esc((kou.anomaly_types || []).join('/')) + ' · 山寨主池 ' + esc(kou.alt_main_pool || '') + ' · ' + esc(kou.watchlist_api || '') + '</p>';
      var aft = (d.captures && d.captures.afternoon_smart_boards) || {};
      var live = (d.captures && d.captures.live_api) || {};
      h += '<p class="hint">下午热榜快照：' + esc(aft.file_mtime_hkt || '') + '（香港时间）· ' + esc(String(aft.row_count || 0)) + ' 行。' + esc(aft.note || '') + '</p>';
      h += '<p class="hint">Live API 补拉：' + esc(live.captured_at_hkt || '') + '（香港时间）· anomalies ' + esc(String(live.anomalies_count || 0)) + ' · oi-moves ' + esc(String(live.oi_moves_count || 0)) + ' · watchlist ' + esc(live.watchlist || '') + ' · dataSource=' + esc(((live.config || {}).dataSource) || ((live.anomalies_meta || {}).dataSource) || '') + '</p>';
      if (d.anomaly_kind_counts) {
        h += '<p class="hint">异动 kind 计数：' + esc(JSON.stringify(d.anomaly_kind_counts)) + '</p>';
      }
      if (d.notes && d.notes.length) {
        h += '<ul class="ar-ul">' + d.notes.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>';
      }

      h += segHtml('oiView', view, [
        { value: 'anomalies', label: '异动流（live）' },
        { value: 'boards', label: '热榜板' },
      ]);

      if (view === 'boards') {
        h += segHtml('oiBoard', boardSet, [
          { value: 'afternoon_1h', label: '下午1h热榜' },
          { value: 'live_15m', label: 'live 15m' },
          { value: 'live_1h', label: 'live 1h' },
          { value: 'live_4h', label: 'live 4h' },
        ]);
      } else {
        h += segHtml('oiKind', kind, [
          { value: 'all', label: '全部' },
          { value: 'price', label: 'price' },
          { value: 'oi', label: 'oi' },
          { value: 'resonance', label: 'resonance' },
          { value: 'state', label: 'state' },
        ]);
      }

      h += '<div class="ar-bar"><input id="arOiQ" type="search" placeholder="筛选 symbol / 标题 / 板…" value="' + esc(S.oiQ || '') + '" autocomplete="off"><span class="res-info" id="arOiInfo"></span></div>';

      if (view === 'anomalies') {
        var rows = (d.anomalies || []).slice();
        if (kind !== 'all') rows = rows.filter(function (r) { return String(r.eventKind || '') === kind; });
        if (q) {
          rows = rows.filter(function (r) {
            return (String(r.symbol || '') + ' ' + String(r.eventLabel || '') + ' ' + String(r.lastLine || '')).toLowerCase().indexOf(q) >= 0;
          });
        }
        rows = sortRows(rows, sortKey, sortDir);
        var trows = rows.map(function (r) {
          return [
            r.timeLabel || '',
            r.symbol || '',
            r.eventLabel || r.event || '',
            r.eventKind || '',
            r.side || '',
            r.window || '',
            r.pricePct != null ? pct(r.pricePct) : '',
            r.oiDeltaPct != null ? pct(r.oiDeltaPct) : '',
            r.oiDeltaAbsDisplay || '',
            r.lastLine || '',
          ];
        });
        h += '<p class="hint">点击表头排序。当前按 <code>' + esc(sortKey) + '</code> ' + esc(sortDir) + '。</p>';
        h += '<div class="ar-table-wrap"><table class="ar-table" id="arOiAnomTable"><thead><tr>';
        var cols = [
          ['ts', '时间'], ['symbol', 'Symbol'], ['eventLabel', '事件'], ['eventKind', 'Kind'],
          ['side', '方向'], ['window', '窗口'], ['pricePct', '价格%'], ['oiDeltaPct', 'OI%'],
          ['oiDeltaAbsDisplay', 'OI变动'], ['lastLine', '摘要'],
        ];
        cols.forEach(function (c) {
          h += '<th class="ar-sortable" data-ar-sort="' + c[0] + '">' + esc(c[1]) + '</th>';
        });
        h += '</tr></thead><tbody>';
        if (!trows.length) h += '<tr><td colspan="10" class="ar-empty">暂无匹配行</td></tr>';
        else trows.forEach(function (r) {
          h += '<tr>' + r.map(function (c, i) {
            var cls = (i >= 6 && i <= 8) ? ' class="num"' : '';
            return '<td' + cls + '>' + esc(c) + '</td>';
          }).join('') + '</tr>';
        });
        h += '</tbody></table></div>';
        h = h.replace('id="arOiInfo"></span>', 'id="arOiInfo">' + rows.length + ' / ' + (d.anomalies || []).length + ' 条</span>');
      } else {
        var brows = (((d.board_rows || {})[boardSet]) || []).slice();
        if (q) {
          brows = brows.filter(function (r) {
            return (String(r.symbol || '') + ' ' + String(r.boardTitle || '') + ' ' + String(r.boardKey || '')).toLowerCase().indexOf(q) >= 0;
          });
        }
        brows = sortRows(brows, sortKey === 'ts' ? 'strength' : sortKey, sortDir);
        h += '<p class="hint">点击表头排序。当前板：' + esc(boardSet) + '。</p>';
        h += '<div class="ar-table-wrap"><table class="ar-table" id="arOiBoardTable"><thead><tr>';
        var bcols = [
          ['rank', '#'], ['symbol', 'Symbol'], ['boardTitle', '板'], ['window', '窗口'],
          ['display', '数值'], ['auxDisplay', '辅助'], ['strength', '强度'], ['pct', 'pct'],
          ['resonance', '共振'], ['side', '方向'],
        ];
        bcols.forEach(function (c) {
          h += '<th class="ar-sortable" data-ar-sort="' + c[0] + '">' + esc(c[1]) + '</th>';
        });
        h += '</tr></thead><tbody>';
        if (!brows.length) h += '<tr><td colspan="10" class="ar-empty">暂无匹配行</td></tr>';
        else brows.forEach(function (r) {
          h += '<tr>' +
            '<td class="num">' + esc(num(r.rank)) + '</td>' +
            '<td>' + esc(r.symbol || '') + '</td>' +
            '<td>' + esc(r.boardTitle || r.boardKey || '') + '</td>' +
            '<td>' + esc(r.window || '') + '</td>' +
            '<td class="num">' + esc(r.display || num(r.value)) + '</td>' +
            '<td class="num">' + esc(r.auxDisplay || '') + '</td>' +
            '<td class="num">' + esc(num(r.strength)) + '</td>' +
            '<td class="num">' + esc(r.pct != null ? pct(r.pct) : '') + '</td>' +
            '<td>' + esc(fmtRes(r.resonance)) + '</td>' +
            '<td>' + esc(r.side || '') + '</td>' +
          '</tr>';
        });
        h += '</tbody></table></div>';
        h = h.replace('id="arOiInfo"></span>', 'id="arOiInfo">' + brows.length + ' 行</span>');
      }
      el.innerHTML = h;
    },

    bind: function (root, state, onChange) {
      if (!root || root.getAttribute('data-ar-bound') === '1') return;
      root.setAttribute('data-ar-bound', '1');
      root.addEventListener('click', function (ev) {
        var segBtn = ev.target.closest('[data-ar-seg-val]');
        if (segBtn) {
          var group = segBtn.closest('[data-ar-seg]');
          var name = group && group.getAttribute('data-ar-seg');
          var val = segBtn.getAttribute('data-ar-seg-val');
          if (name && onChange) onChange({ type: 'seg', name: name, value: val });
          return;
        }
        var th = ev.target.closest('[data-ar-sort]');
        if (th) {
          var key = th.getAttribute('data-ar-sort');
          if (onChange) onChange({ type: 'sort', key: key });
        }
      });
      root.addEventListener('input', function (ev) {
        if (ev.target && ev.target.id === 'arVolQ') {
          if (onChange) onChange({ type: 'volQ', value: ev.target.value });
        }
        if (ev.target && ev.target.id === 'arOiQ') {
          if (onChange) onChange({ type: 'oiQ', value: ev.target.value });
        }
      });
    },
  };

  window.TaskAssetResearch = api;
})();
