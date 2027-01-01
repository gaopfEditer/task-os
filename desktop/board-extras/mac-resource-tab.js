(function (global) {
  'use strict';

  function $(id) {
    return document.getElementById(id);
  }

  function hasTauri() {
    return !!(global.__TAURI__ && global.__TAURI__.core && global.__TAURI__.core.invoke);
  }

  function invoke(cmd, payload) {
    return global.__TAURI__.core.invoke(cmd, payload || {});
  }

  function formatBytes(n) {
    var v = Number(n);
    if (!isFinite(v) || v < 0) return '—';
    if (v < 1024) return v + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'];
    var i = 0;
    v /= 1024;
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i += 1;
    }
    return v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2) + ' ' + u[i];
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/"/g, '&quot;');
  }

  function parseLatest(body) {
    if (!body) return null;
    var data = JSON.parse(body);
    return data;
  }

  function parseHourlyLines(body) {
    if (!body) return [];
    return body
      .split('\n')
      .map(function (l) {
        return l.trim();
      })
      .filter(Boolean)
      .map(function (l) {
        try {
          return JSON.parse(l);
        } catch (e) {
          return null;
        }
      })
      .filter(Boolean);
  }

  function mergeHourly(latest, hourlyBody) {
    var rows = (latest && latest.hourlyRecent) || [];
    if (hourlyBody) {
      var extra = parseHourlyLines(hourlyBody);
      var seen = {};
      rows.concat(extra).forEach(function (r) {
        if (r && r.hourKey) seen[r.hourKey] = r;
      });
      rows = Object.keys(seen)
        .sort()
        .map(function (k) {
          return seen[k];
        });
    }
    return rows.slice(-48);
  }

  function barRow(label, value, max, suffix) {
    var pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
    return (
      '<div class="mr-row"><span class="mr-label">' +
      esc(label) +
      '</span><span class="mr-bar"><span style="width:' +
      pct +
      '%"></span></span><span class="mr-val">' +
      esc(suffix || formatBytes(value)) +
      '</span></div>'
    );
  }

  function renderVpn(vpn) {
    if (!vpn) return '<p class="hint">暂无 vpn_guard 数据</p>';
    var cur = vpn.currentProxy || {};
    var st = vpn.state || {};
    var html = '<p class="mr-kv"><strong>代理</strong> 端口 <code>' + esc(cur.port || cur.proxy_port || '—') + '</code> · owner <code>' + esc(cur.owner || '—') + '</code> · ok <strong>' + esc(String(cur.ok != null ? cur.ok : '—')) + '</strong></p>';
    if (cur.node) html += '<p class="hint">节点：' + esc(cur.node) + '</p>';
    if (Array.isArray(cur.blocked_sites) && cur.blocked_sites.length) {
      html += '<p class="hint">blocked：' + esc(cur.blocked_sites.slice(0, 8).join(', ')) + '</p>';
    }
    html +=
      '<p class="mr-kv"><strong>state</strong> last_action <code>' +
      esc(st.last_action || '—') +
      '</code> · fail_since <code>' +
      esc(st.fail_since || '—') +
      '</code> · last_health <code>' +
      esc(st.last_health || '—') +
      '</code></p>';
    var ev = vpn.hourEvents || [];
    if (ev.length) {
      html += '<ul class="mr-ev">';
      ev.slice(-12).forEach(function (e) {
        html += '<li><code>' + esc(e.ts || '') + '</code> ' + esc(e.type || '') + '</li>';
      });
      html += '</ul>';
    }
    return html;
  }

  function renderMausbot(mb) {
    if (!mb) return '<p class="hint">结论尚未生成</p>';
    if (mb.status === 'pending') {
      return '<p class="hint">MausBot 已触发，等待写回 <code>mausbot-latest.json</code>…</p>';
    }
    if (mb.status === 'missing' || !mb.conclusion) {
      return '<p class="hint">本小时结论缺失（采集与 VPN 仍可用）。</p>';
    }
    return '<blockquote class="mr-bot">' + esc(mb.conclusion) + '</blockquote><p class="hint">生成于 ' + esc(mb.generatedAt || '') + '</p>';
  }

  function renderTrend(rows) {
    if (!rows.length) return '<p class="hint">尚无已结束小时记录；整点后会写入 hourly.jsonl。</p>';
    var maxD = 1;
    rows.forEach(function (r) {
      maxD = Math.max(maxD, r.diskWriteBytes || 0);
    });
    var html = '<section class="mr-panel"><h3 class="sec">近若干小时 SSD 写入</h3>';
    rows.slice(-24).forEach(function (r) {
      html += barRow(r.hourKey || '—', r.diskWriteBytes || 0, maxD);
    });
    html += '</section>';
    return html;
  }

  function renderTopApps(title, list) {
    var html = '<section class="mr-panel"><h3 class="sec">' + esc(title) + '</h3>';
    if (!list || !list.length) {
      html += '<p class="hint">暂无</p></section>';
      return html;
    }
    var max = list[0].diskWriteDelta != null ? list[0].diskWriteDelta : list[0].memBytes;
    list.forEach(function (r) {
      var v = r.diskWriteDelta != null ? r.diskWriteDelta : r.memBytes;
      html += barRow(r.app, v, max || 1);
    });
    html += '</section>';
    return html;
  }

  function renderDesktop(host, latest, hourlyBody) {
    var hour = (latest && latest.currentHour) || {};
    var mem = (latest && latest.currentSnapshot && latest.currentSnapshot.memory) || {};
    var hourly = mergeHourly(latest, hourlyBody);
    var html = '<p class="hint">更新于 <code>' + esc(latest.updatedAt || '') + '</code> · 当前小时 <strong>' + esc(hour.hourKey || '—') + '</strong>（上海） · 本小时 SSD 增量 <strong>' + formatBytes(hour.diskWriteBytes) + '</strong></p>';
    html += '<div class="mr-grid">';
    html += renderTopApps('本小时写入最多应用', hour.topDiskApps);
    html += renderTopApps('本小时内存最高应用', hour.topMemApps);
    html += '</div>';
    html += renderTrend(hourly);
    html += '<section class="mr-panel"><h3 class="sec">MausBot 结论（本小时）</h3>' + renderMausbot(latest.mausbot || hour.mausbot) + '</section>';
    html += '<section class="mr-panel"><h3 class="sec">vpn_guard 网络状态</h3>' + renderVpn(latest.vpn || hour.vpn) + '</section>';
    html += '<section class="mr-panel"><h3 class="sec">内存快照</h3><p class="mr-kv">active ' + formatBytes(mem.activeBytes) + ' · wired ' + formatBytes(mem.wiredBytes) + ' · compressed ' + formatBytes(mem.compressedBytes) + '</p><p class="hint">' + esc(mem.pressureSnippet || '') + '</p><p class="hint"><code>' + esc(mem.swap || '') + '</code></p></section>';
    host.innerHTML = html;
  }

  function renderWebFallback(host) {
    host.innerHTML =
      '<p class="nodata">「mac资源占用」仅在本机 <strong>Task OS 桌面版（macOS）</strong> 可用。</p>' +
      '<p class="hint">网页版不访问本机监控目录。请在本机安装 launchd 采集任务并重新打开桌面应用，详见仓库 <code>desktop/mac-resource-monitor/README.md</code>。</p>';
  }

  var state = { status: '', error: '', latest: null, hourlyBody: '' };

  function render() {
    var host = $('macResourceHost');
    if (!host) return;
    if (!hasTauri()) {
      renderWebFallback(host);
      return;
    }
    if (state.status === 'loading') {
      host.innerHTML = '<div class="nodata">加载中…</div>';
      return;
    }
    if (state.status === 'error') {
      host.innerHTML = '<div class="nodata">' + esc(state.error) + '</div>';
      return;
    }
    if (!state.latest) {
      host.innerHTML = '<div class="nodata">尚无监控数据。请在 Mac 上运行 install-launchd 或手动执行 collect.py。</div>';
      return;
    }
    renderDesktop(host, state.latest, state.hourlyBody);
  }

  function load(force) {
    if (!hasTauri()) {
      render();
      return Promise.resolve();
    }
    if (state.status === 'loading' && !force) return Promise.resolve();
    state.status = 'loading';
    state.error = '';
    render();
    return invoke('read_mac_resource_monitor', { file: 'latest' })
      .then(function (res) {
        state.latest = parseLatest(res && res.body);
        return invoke('read_mac_resource_monitor', { file: 'hourly' }).catch(function () {
          return { body: '' };
        });
      })
      .then(function (hourRes) {
        state.hourlyBody = (hourRes && hourRes.body) || '';
        state.status = 'ok';
        render();
      })
      .catch(function (e) {
        state.status = 'error';
        state.error = (e && e.message) || String(e) || '读取失败';
        render();
      });
  }

  global.TaskOsMacResource = {
    formatBytes: formatBytes,
    renderDesktopPayload: renderDesktop,
    renderWebFallback: renderWebFallback,
    mergeHourly: mergeHourly,
    load: load,
    render: render,
    _state: state,
  };
})(typeof window !== 'undefined' ? window : globalThis);