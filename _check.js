
  // تخطيط الموبايل بيتفعّل لما الشاشة تبقى ضيقة (<700px) أو لما نكون جوه تطبيق Mixora Admin.
  // كشف التطبيق: الـUA هو الأساس (ثابت في كل تحميل وتنقّل)، والـ?app=admin احتياطي، والعلم بيتخزن كمان.
  var UA_APP = /MixoraAdmin/i.test(navigator.userAgent);
  // إصدار القشرة المثبَّتة: جاي مع الـUA من التطبيق نفسه (مش إصدار الصفحة)
  var UA_VER = (function () {
    var m = /MixoraAdminApp\/([0-9A-Za-z.\-]+)/i.exec(navigator.userAgent) || /MixoraAdmin\/([0-9A-Za-z.\-]+)/i.exec(navigator.userAgent);
    return m ? m[1] : '';
  })();
  var PARAM_APP = /[?&]app=admin(&|$)/.test(location.search);
  var STORED_APP = false;
  try { STORED_APP = localStorage.getItem('mixora.inapp') === '1'; } catch (e) {}
  if (UA_APP) { try { localStorage.setItem('mixora.inapp', '1'); } catch (e) {} }
  var APP_FORCE = UA_APP || PARAM_APP || STORED_APP;
  var MQ_NARROW = window.matchMedia ? window.matchMedia('(max-width:699px)') : null;
  function applyLayout() {
    var on = APP_FORCE || !!(MQ_NARROW && MQ_NARROW.matches);
    try { document.documentElement.classList.toggle('inapp', on); } catch (e) {}
    return on;
  }
  applyLayout();
  if (MQ_NARROW) {
    var onLayoutChange = function () { applyLayout(); try { if (typeof render === 'function') render(); } catch (e) {} };
    if (MQ_NARROW.addEventListener) MQ_NARROW.addEventListener('change', onLayoutChange);
    else if (MQ_NARROW.addListener) MQ_NARROW.addListener(onLayoutChange);
  }
  var TOKEN = localStorage.getItem('mixora.adminToken') || '';
  var STATE = { programs: [], devices: [], requests: [], tab: '', filter: 'all', lic: {}, view: 'dash', trash: [] };

  function logout() {
    try { localStorage.removeItem('mixora.adminToken'); } catch (e) {}
    TOKEN = '';
    var b = document.getElementById('boot'); if (b) b.style.display = 'none';
    var a = document.getElementById('app'); if (a) a.style.display = 'none';
    var t = document.getElementById('token'); if (t) t.value = '';
    var e2 = document.getElementById('loginErr'); if (e2) e2.textContent = '';
    document.getElementById('login').style.display = 'block';
    window.scrollTo(0, 0);
  }
  function saveToken() {
    var value = (document.getElementById('token').value || '').replace(/\s+/g, '');
    if (!value) return;
    TOKEN = value;
    localStorage.setItem('mixora.adminToken', value);
    document.getElementById('login').style.display = 'none';
    document.getElementById('boot').style.display = 'block';
    load();
  }

  var API_URL = 'https://mixora-licensing.backup1372024.workers.dev';
  var LAST_ERR = '';
  function qs(params) { return params; }
  function buildUrlFor(base, params) { return base + (base.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now() + '&' + params; }
  function buildUrl(params) { return buildUrlFor(API_URL, params); }

  // الطريقة الأساسية: fetch عادي وقراءة النص. لو اترفض (CORS/شبكة) بنرجع لـ JSONP.
  function callOnce(params, ok, fail, base, tmo) {
    var url = buildUrlFor(base || API_URL, params);
    var done = false;
    var timer = setTimeout(function () { if (!done) { done = true; fail('timeout|' + url); } }, tmo || 90000);
    fetch(url, { cache: 'no-store', redirect: 'follow', credentials: 'omit' })
      .then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        return r.text();
      })
      .then(function (txt) {
        if (done) return;
        done = true; clearTimeout(timer);
        var t = (txt || '').trim();
        var open = t.indexOf('(');
        if (t.charAt(0) !== '{' && open > 0) t = t.slice(open + 1, t.lastIndexOf(')'));
        var data;
        try { data = JSON.parse(t); } catch (e) { fail('badjson|' + url + '|' + t.slice(0, 60)); return; }
        ok(data);
      })
      .catch(function (err) {
        if (done) return;
        done = true; clearTimeout(timer);
        fail('fetch|' + url + '|' + (err && err.message ? err.message : String(err)));
      });
  }

  function jsonpOnce(params, ok, fail, base, tmo) {
    var cb = 'ssCb' + Math.floor(Math.random() * 1e9);
    var s = document.createElement('script');
    var done = false;
    var t = setTimeout(function () { finish(); fail('jsonp-timeout|' + buildUrlFor(base || API_URL, params)); }, tmo || 90000);
    function finish() { if (done) return; done = true; clearTimeout(t); try { delete window[cb]; } catch (e) { window[cb] = undefined; } if (s.parentNode) s.parentNode.removeChild(s); }
    window[cb] = function (data) { finish(); ok(data); };
    s.onerror = function () { finish(); fail('jsonp-network|' + buildUrl(params)); };
    s.src = buildUrlFor(base || API_URL, params) + '&callback=' + cb;
    document.body.appendChild(s);
  }

  // مصدر واحد بس: الـWorker. لو وقع بنقول «السيرفر مش متاح» — مفيش تحويل صامت لنسخة تانية من البيانات.
  // المحاولات: fetch ثم JSONP ثم fetch تاني، وسبب آخر فشل بيتسجل عشان يظهر للمستخدم.
  function callApi(params, ok, fail) {
    var plan = [
      function (p, s, f) { callOnce(p, s, f, API_URL, 20000); },
      function (p, s, f) { jsonpOnce(p, s, f, API_URL, 20000); },
      function (p, s, f) { callOnce(p, s, f, API_URL, 20000); }
    ];
    var i = 0;
    function next() {
      if (i >= plan.length) { fail(LAST_ERR || 'unknown'); return; }
      var fn = plan[i++];
      fn(params, ok, function (why) {
        LAST_ERR = why;
        setTimeout(next, 800 * i);
      });
    }
    next();
  }

  function api() {
    var ok = null, fail = null;
    return {
      withSuccessHandler: function (f) { ok = f; return this; },
      withFailureHandler: function (f) { fail = f; return this; },
      adminList: function (token) { callApi('action=adminList&token=' + encodeURIComponent(token), ok, fail); },
      requests: function (token) { callApi('action=requests&token=' + encodeURIComponent(token), ok, fail); },
      requestAction: function (token, requestNumber, action) {
        callApi('action=requestAction&token=' + encodeURIComponent(token) + '&requestNumber=' + encodeURIComponent(requestNumber) + '&do=' + encodeURIComponent(action), ok, fail);
      },
      adminAction: function (token, program, code, action) {
        callApi('action=adminAction&token=' + encodeURIComponent(token) + '&program=' + encodeURIComponent(program)
          + '&deviceCode=' + encodeURIComponent(code) + '&do=' + encodeURIComponent(action), ok, fail);
      }
    };
  }

  function cleanDev(raw) {
    var v = String(raw || '').replace(/[\s\u00A0\u200B\u200E\u200F\-]+/g, '').toUpperCase();
    if (!v) return '';
    if (/^[0-9A-Z]{16}$/.test(v)) return v.slice(0,4) + '-' + v.slice(4,8) + '-' + v.slice(8,12) + '-' + v.slice(12,16);
    if (/^[0-9A-Z]{20}$/.test(v)) return v.slice(0,5) + '-' + v.slice(5,10) + '-' + v.slice(10,15) + '-' + v.slice(15,20);
    return v;
  }
  function genHint() {
    var v = cleanDev(document.getElementById('gdev').value);
    var hint = document.getElementById('ghint');
    if (!v) { hint.textContent = ''; return; }
    var known = STATE.devices.filter(function (d) { return (d.deviceCode || '').toUpperCase() === v; })[0];
    hint.textContent = known ? ('الجهاز موجود: ' + (known.deviceName || 'بدون اسم') + ' — ' + known.status) : 'الجهاز مش مسجل في القايمة (هيشتغل برضه لو الكود صح).';
  }
  /** زرار «كود فك إيقاف» جنب جهاز موقوف: بيفتح المولّد على وضع فك الإيقاف بالكود ده. */
  function genUnblock(code) {
    STATE.view = 'gen'; render();
    var gd = document.getElementById('gdev'); if (gd) gd.value = code;
    var cbx = document.getElementById('gunb'); if (cbx) cbx.checked = true;
    var gp = document.getElementById('gprog'); if (gp) gp.value = 'mixora-clients';
    genCode();
  }
  function genCode() {
    var prog = document.getElementById('gprog').value;
    var dev = cleanDev(document.getElementById('gdev').value);
    document.getElementById('gdev').value = dev;
    var days = document.getElementById('gdays').value;
    if (days === '-1') days = (document.getElementById('gcustom').value || '0');
    var dnum = Number(days); if (isNaN(dnum) || dnum < 0) dnum = 0;
    if (!dev) { alert('اكتب كود الجهاز'); return; }
    var unb = document.getElementById('gunb') && document.getElementById('gunb').checked;
    if (unb) {
      var outU = document.getElementById('gout'); outU.style.display = 'block';
      document.getElementById('gcode').textContent = '…';
      document.getElementById('gmeta').textContent = '';
      var t2 = new Date(Date.now() + 86400000);
      var expU = t2.getFullYear() + '-' + String(t2.getMonth() + 1).padStart(2, '0') + '-' + String(t2.getDate()).padStart(2, '0');
      var kd = STATE.devices.filter(function (d) { return String(d.deviceCode).toUpperCase() === dev; })[0] || {};
      var payloadU = 'u1|' + dev + '|' + expU + '|' + (kd.deviceName || '');
      callApi('a=sign&tok=' + encodeURIComponent(TOKEN) + '&p=' + encodeURIComponent(payloadU), function (r1) {
        if (!r1 || !r1.ok || !r1.s) { document.getElementById('gcode').textContent = 'مش قادر أولّد: ' + ((r1 && (r1.err || r1.error)) || 'رد غير متوقع'); return; }
        document.getElementById('gcode').textContent = r1.s;
        document.getElementById('gmeta').textContent = 'كود فك إيقاف — صالح 24 ساعة (لحد ' + fmtDay(expU) + ') — يستخدم مرة واحدة. الصقه في شاشة التفعيل في التطبيق.';
        logCode('unblock', dev, 1, r1.s);
        callApi('action=adminAction&token=' + encodeURIComponent(TOKEN) + '&program=mixora-clients&deviceCode=' + encodeURIComponent(dev) + '&do=resume', function (res2) {
          var el = document.getElementById('gmeta');
          if (res2 && res2.ok) { el.textContent += ' — واتشال من قايمة الإيقاف على السيرفر.'; load(); }
          else el.textContent += ' — الكود مش مسجّل على السيرفر فمفيش إيقاف يتشال منه.';
        }, function () {});
      }, function (e1) { document.getElementById('gcode').textContent = 'مش قادر أولّد: ' + String(e1); });
      return;
    }
    if (prog === 'mixora-clients') {
      var out2 = document.getElementById('gout');
      out2.style.display = 'block';
      document.getElementById('gcode').textContent = '…';
      document.getElementById('gmeta').textContent = '';
      var cb = function (res) {
        if (!res || !res.ok || !res.code) {
          document.getElementById('gcode').textContent = 'مش قادر أولّد: ' + ((res && (res.error || res.err || res.pushErr)) || 'رد غير متوقع');
          return;
        }
        document.getElementById('gcode').textContent = res.code;
        document.getElementById('gmeta').textContent = 'ترخيص Mixora Clients — الصقه في التطبيق. '
          + ((dnum > 0 && res.expires) ? ('ينتهي ' + fmtDay(res.expires)) : 'بدون انتهاء (مدى الحياة)')
          + (res.pushed === false ? (' — الترخيص اتولّد بس السيرفر رفضه: ' + (res.pushErr || 'سبب غير معروف')) : '');
        logCode(prog, dev, dnum, res.code);
      };
      if (dnum === 0) {
        var kn = STATE.devices.filter(function (d) { return (d.deviceCode || '').toUpperCase() === dev; })[0] || {};
        var nm = kn.deviceName || '';
        var payload = 'v1|' + dev + '|0|' + nm;
        callApi('a=sign&tok=' + encodeURIComponent(TOKEN) + '&p=' + encodeURIComponent(payload), function (r1) {
          if (!r1 || !r1.ok || !r1.s) { cb({ ok: false, error: (r1 && (r1.err || r1.error)) || 'sign failed' }); return; }
          callApi('a=setlic&tok=' + encodeURIComponent(TOKEN) + '&d=' + encodeURIComponent(dev) + '&lic=' + encodeURIComponent(r1.s) + '&n=' + encodeURIComponent(nm), function (r2) {
            cb({ ok: true, code: r1.s, pushed: !!(r2 && r2.ok), pushErr: (r2 && r2.err) || '' });
          }, function (e2) { cb({ ok: true, code: r1.s, pushed: false, pushErr: String(e2) }); });
        }, function (e1) { cb({ ok: false, error: String(e1) }); });
      } else {
        renewApi(dev, 'mixora-clients', '', dnum, cb);
      }
      return;
    }
    var url = API_URL + (API_URL.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now()
      + '&action=adminCode&token=' + encodeURIComponent(TOKEN)
      + '&program=' + encodeURIComponent(prog) + '&deviceCode=' + encodeURIComponent(dev) + '&days=' + encodeURIComponent(dnum);
    var out = document.getElementById('gout');
    out.style.display = 'block';
    document.getElementById('gcode').textContent = '…';
    document.getElementById('gmeta').textContent = '';
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
      var d;
      try { d = JSON.parse(t); } catch (e) { document.getElementById('gcode').textContent = 'رد غير مفهوم'; return; }
      if (!d.ok) { document.getElementById('gcode').textContent = 'مش قادر أولّد: ' + (d.error || ''); return; }
      document.getElementById('gcode').textContent = d.activationCode;
      document.getElementById('gmeta').textContent = (d.days > 0 ? ('ينتهي ' + d.expires) : 'بدون انتهاء');
      logCode(prog, dev, d.days, d.activationCode);
    }).catch(function (e) {
      document.getElementById('gcode').textContent = 'خطأ شبكة: ' + String(e).slice(0, 60);
    });
  }
  function logCode(prog, dev, days, code) {
    var url = API_URL + (API_URL.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now()
      + '&action=adminCodeLog&token=' + encodeURIComponent(TOKEN)
      + '&program=' + encodeURIComponent(prog) + '&deviceCode=' + encodeURIComponent(dev)
      + '&days=' + encodeURIComponent(days) + '&code=' + encodeURIComponent(code);
    fetch(url, { cache: 'no-store' }).then(loadCodes).catch(loadCodes);
  }
  function loadCodes() {
    var url = API_URL + (API_URL.indexOf('?') > -1 ? '&' : '?') + '_=' + Date.now() + '&action=adminCodes&token=' + encodeURIComponent(TOKEN);
    fetch(url, { cache: 'no-store' }).then(function (r) { return r.text(); }).then(function (t) {
      var d;
      try { d = JSON.parse(t); } catch (e) { return; }
      var box = document.getElementById('glog');
      if (!d.ok || !d.codes || !d.codes.length) { box.innerHTML = '<p class="muted" style="font-size:12px">لسه مفيش أكواد اتولدت.</p>'; return; }
      box.innerHTML = '<h3 style="font-size:13px;margin-bottom:4px">آخر الأكواد</h3>' + d.codes.map(function (c) {
        var when = fmtDT(c.at);
        return '<div class="gitem"><span>' + when + ' · ' + (c.program === 'mixora-clients' ? 'Mixora' : 'Super Sale') + ' · ' + c.deviceCode + ' · ' + (c.days > 0 ? c.days + ' يوم' : 'دائم') + '</span>'
          + '<span class="code" dir="ltr" style="cursor:pointer" onclick="navigator.clipboard.writeText(\'' + c.code + '\')">' + c.code + '</span></div>';
      }).join('');
    }).catch(function () {});
  }
  function copyCode() {
    var t = document.getElementById('gcode').textContent;
    if (t && t.indexOf('-') > 0) { navigator.clipboard.writeText(t); alert('اتنسخ'); }
  }
  function retry() {
    var rb = document.getElementById('retryBtn'); if (rb) rb.style.display = 'none';
    var e = document.getElementById('loginErr'); if (e) e.textContent = 'بحاول تاني…';
    load();
  }
  function load() {
    var runner = api();
    if (!runner) return;
    runner.withSuccessHandler(function (res) {
      document.getElementById('boot').style.display = 'none';
      if (!res || !res.ok) {
        if (res && res.err === 'denied') { try { localStorage.removeItem('mixora.adminToken'); } catch (e) {} TOKEN = ''; }
        document.getElementById('loginErr').textContent = 'التوكن مش صح';
        document.getElementById('login').style.display = 'block';
        document.getElementById('app').style.display = 'none';
        return;
      }
      STATE.programs = res.programs || [];
      STATE.devices = res.devices || [];
      if (!STATE.tab) {
        var withDev = STATE.programs.filter(function (p) { return STATE.devices.some(function (d) { return d.program === p.key; }); })[0];
        STATE.tab = (withDev || STATE.programs[0] || {}).key || '';
      }
      document.getElementById('login').style.display = 'none';
      document.getElementById('app').style.display = 'flex';
      document.getElementById('who').textContent = 'متصل';
      loadCodes();
      loadRequests();
      loadLicences();
      var rb2 = document.getElementById('retryBtn'); if (rb2) rb2.style.display = 'none';
      render();
    }).withFailureHandler(function (err) {
      document.getElementById('boot').style.display = 'none';
      document.getElementById('login').style.display = 'block';
      document.getElementById('loginErr').textContent = 'مش قادر أوصل للسيرفر — ' + String(err);
      var rb = document.getElementById('retryBtn'); if (rb) rb.style.display = 'block';
    }).adminList(TOKEN);
  }

  function renewApi(code, program, date, days, cb) {
    var q = 'action=adminRenew&token=' + encodeURIComponent(TOKEN) + '&program=' + encodeURIComponent(program) + '&deviceCode=' + encodeURIComponent(code);
    if (date) q += '&date=' + encodeURIComponent(date); else q += '&days=' + encodeURIComponent(days > 0 ? days : 365);
    callApi(q, function (res) { cb(res || { ok: false, error: 'no response' }); }, function (err) { cb({ ok: false, error: String(err) }); });
  }
  function renewDev(code, program) {
    var d = STATE.devices.filter(function (x) { return x.deviceCode === code && x.program === program; })[0] || {};
    var cur = expOf(d);
    if (!confirm('تجديد سنة للجهاز ' + code + '؟\n' + (cur ? 'الانتهاء الحالي: ' + fmtDay(cur) : 'لسه مفيش انتهاء') + '\nهيتحسب سنة من النهارده.')) return;
    renewApi(code, program, '', 365, function (res) {
      if (!res.ok) { alert('مش قادر أجدّد: ' + (res.error || '')); return; }
      alert('اتجدد لحد ' + fmtDay(res.expires) + (res.pushed === false ? ('\n\nالكود اتولد بس ما وصلش للسيرفر. ابعت الكود ده للعميل يدوي:\n' + (res.code || '(مفيش كود)')) : ''));
      load();
    });
  }
  function setExpDev(code, program) {
    var d = STATE.devices.filter(function (x) { return x.deviceCode === code && x.program === program; })[0] || {};
    var cur = expOf(d);
    var v = prompt('تاريخ الانتهاء الجديد (سنة-شهر-يوم)', cur || '');
    if (!v) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) { alert('التاريخ لازم يكون بالشكل 2027-01-31'); return; }
    var yy = +v.trim().slice(0, 4), mm = +v.trim().slice(5, 7), dd = +v.trim().slice(8, 10);
    var dt = new Date(yy, mm - 1, dd);
    if (isNaN(dt.getTime()) || dt.getFullYear() !== yy || dt.getMonth() + 1 !== mm || dt.getDate() !== dd) { alert('التاريخ ده مش موجود في التقويم — اكتب تاريخ حقيقي'); return; }
    renewApi(code, program, v.trim(), 0, function (res) {
      if (!res.ok) { alert('مش قادر أعدّل: ' + (res.error || '')); return; }
      alert('بقى بينتهي ' + fmtDay(res.expires) + (res.pushed === false ? ('\n\nالكود اتولد بس ما وصلش للسيرفر. ابعت الكود ده للعميل يدوي:\n' + (res.code || '(مفيش كود)')) : ''));
      load();
    });
  }
  function fkeyDev(d) { return d.status === 'active' ? 'ok' : d.status === 'pending' ? 'pend' : 'stop'; }
  function renderFilters(kind) {
    var okv = kind === 'req' ? ['all', 'new', 'done'] : ['all', 'ok', 'pend', 'stop'];
    if (okv.indexOf(STATE.filter) < 0) STATE.filter = 'all';
    var box = document.getElementById('filters');
    var defs = kind === 'req'
      ? [['all', 'الكل'], ['new', 'جديد'], ['done', 'تم']]
      : [['all', 'الكل'], ['ok', 'شغال'], ['pend', 'مستني موافقة'], ['stop', 'موقوف/مقفول']];
    box.innerHTML = defs.map(function (f) {
      return '<div class="fch' + (STATE.filter === f[0] ? ' on' : '') + '" onclick="setFilter(\'' + f[0] + '\')">' + f[1] + '</div>';
    }).join('');

  }
  function setFilter(f) { STATE.filter = f; render(); }
  function showHidden() {
    callApi('action=adminHidden&token=' + encodeURIComponent(TOKEN), function (res) {
      var list = (res && res.ok && res.hidden) ? res.hidden : [];
      var box = document.getElementById('hiddenPanel');
      if (!box) {
        box = document.createElement('div'); box.id = 'hiddenPanel'; box.className = 'card';
        var cards = document.getElementById('cards');
        cards.parentNode.insertBefore(box, cards);
      }
      box.innerHTML = '<div class="row" style="justify-content:space-between;align-items:center"><b>الأجهزة المحذوفة (' + list.length + ')</b>'
        + '<button class="s o" onclick="document.getElementById(\'hiddenPanel\').remove()">إغلاق</button></div>'
        + (list.length ? list.map(function (x) {
            return '<div class="row" style="justify-content:space-between;align-items:center;border-top:1px solid #123243;padding:8px 0">'
              + '<span class="codeln" dir="ltr">' + x.d + (x.n ? ' · ' + x.n : '') + '</span>'
              + '<button onclick="restoreDev(\'' + x.d + '\',this)">رجّع</button></div>';
          }).join('') : '<div class="mut">سلة المحذوفات فاضية</div>');
    }, function (err) { alert('مش قادر أقرأ المحذوفة: ' + err); });
  }
  function restoreDev(code, el) {
    if (el) el.disabled = true;
    callApi('action=adminHide&token=' + encodeURIComponent(TOKEN) + '&deviceCode=' + encodeURIComponent(code) + '&show=1', function (res) {
      if (!res || !res.ok) { alert('مش قادر أرجّع: ' + (res && res.error)); if (el) el.disabled = false; return; }
      STATE.trash = (STATE.trash || []).filter(function (x) { return x.d !== code; }); loadTrash(); load();
      setTimeout(function () { clearRevokeFor(code); }, 1600);
    }, function (err) { alert('مش قادر أرجّع: ' + err); if (el) el.disabled = false; });
  }
  /** بعد الرجوع من سلة المحذوفات: لو الجهاز موبايل ومسجل في قايمة الإيقاف، نشيله منها. */
  function clearRevokeFor(code, program) {
    var up = String(code || '').toUpperCase();
    var d = (STATE.devices || []).filter(function (x) { return String(x.deviceCode).toUpperCase() === up; })[0];
    var prog = (d && d.program) || program || 'mixora-clients';
    if (prog !== 'mixora-clients') return;
    if (!/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(up)) return;   // كود موبايل 4-4-4-4 — الديسكتوب مالوش قايمة إيقاف
    // بنجرب resume مهما كانت الحالة: السيرفر بيرجّع ok لو الكود مش موجود أصلاً، ومش بنعتمد على القايمة بعد الحذف

    callApi('action=adminAction&token=' + encodeURIComponent(TOKEN) + '&program=' + encodeURIComponent(prog)
      + '&deviceCode=' + encodeURIComponent(up) + '&do=resume', function (res) {
        if (res && res.ok) load(); else if (res && res.revErr) alert('الجهاز رجع بس الإيقاف لسه: ' + res.revErr);
      }, function () {});
  }
  function fmtDate(x) { return fmtDT(x); }
  function parseRevoke(p) {
    var out = {};
    var raw = String(p || '').trim();
    if (!raw) return out;
    var txt = raw;
    if (raw.indexOf('|') < 0) {            // نسخ قديمة كانت base64 — بنفكها، وإلا بنقراها زي ما هي
      try {
        var b = raw.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
        while (b.length % 4) b += '=';
        txt = atob(b);
      } catch (e) { return out; }
    }
    var f = String(txt).split('|');
    if (f.length >= 4 && f[0] === 'r1') {
      var list = f.slice(3).join('|').split(',');
      for (var i = 0; i < list.length; i++) {
        var c = String(list[i] || '').trim().toUpperCase();
        if (c) out[c] = 1;
      }
    }
    return out;
  }
  function isRevoked(d) { return !!(STATE.rev || {})[String(d.deviceCode || '').toUpperCase()]; }
  function licExp(d) {
    var raw = (STATE.licPayload || {})[String(d.deviceCode || '').toUpperCase()];
    if (!raw) return '';
    try {
      var b = String(raw).split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      var t = atob(b), f = t.split('|');
      if (f.length >= 3 && f[0] === 'v1') { var x = String(f[2] || ''); return (x === '0' || x === '-') ? '' : x; }
    } catch (e) {}
    return '';
  }
  function expText(d) {
    var fromLic = licExp(d);
    if (fromLic && fromLic !== '0') return fmtDay(fromLic);
    var ex = expOf(d);
    if (ex && ex !== '0') return fmtDay(ex);
    if (STATE.licFailed) return '— (مش قادر أقرأ)';
    if (!STATE.licLoaded) return '…';
    return 'مدى الحياة';
  }
  function expOf(d) { var e = STATE.lic[String(d.deviceCode || '').toUpperCase()]; if (!e || e === '-' || e === '0') return ''; return String(e); }

  function isM() { return document.documentElement.classList.contains('inapp'); }
  function mlist() { return document.getElementById('mlist'); }
  function pairM(k, v, ltr) { return '<span class="pair"><span class="k">' + k + '</span><span class="v"' + (ltr ? ' dir="ltr"' : '') + '>' + v + '</span></span>'; }
  function devCardM(d) {
    var cls = d.status === 'active' ? 'act' : d.status === 'pending' ? 'pend' : (d.status === 'locked' ? 'lock' : 'stop');
    var label = d.status === 'active' ? 'مفعّل' : d.status === 'pending' ? 'معلّق' : 'موقوف';
    var acts = d.status === 'pending'
      ? ibtn(d, 'approve', 'موافقة', 'ok', BI.check) + ibtn(d, 'delete', 'رفض', 'no', BI.x)
      : (d.status === 'active'
          ? (isRevoked(d) ? ibtn(d, 'resume', 'إزالة الإيقاف', 'ok', BI.play) + ibtn(d, 'unblock', 'كود فك إيقاف', 'teal', (BI.key || BI.play)) : ibtn(d, 'stop', 'إيقاف', 'no', BI.pause))
          : ibtn(d, 'resume', 'إعادة تشغيل', 'ok', BI.play))
        + ibtn(d, 'delete', 'حذف', 'no', BI.trash) + idate(d, 'تعديل تاريخ الانتهاء');
    var inapp = document.documentElement.className.indexOf('inapp') > -1;
    if (inapp) {
      var waNum = String(d.phone || '').replace(/[^0-9]/g, '');
      if (waNum) acts += '<a class="ibtn wa" title="واتساب" aria-label="واتساب" target="_blank" href="https://wa.me/' + (waNum.charAt(0) === '0' ? '2' + waNum : waNum) + '">' + BI.wa + '</a>';
    }
    var pr = [];
    if (d.company) pr.push(pairM('المنشأة', esc(d.company)));
    if (d.contact) pr.push(pairM('صاحب المكان', esc(d.contact)));
    if (d.phone) pr.push(pairM('تليفون', d.phone, 1));
    var ident = pr.length ? pr.join('<span class="dot">•</span>') : '<span class="pair"><span class="k">منشأة / صاحب المكان / تليفون</span><span class="v">—</span></span>';
    var actsHtml = '<div class="ics">' + acts + '</div>';
    return '<div class="mrow">'
      + '<div class="l1"><div class="nm">' + esc(d.deviceName || d.company || d.deviceCode) + '</div><span class="chip ' + cls + '">' + label + '</span>'
      + (inapp ? '' : actsHtml) + '</div>'
      + '<div class="idl">' + (isRevoked(d) ? '<span class="chip lock">موقوف من السيرفر</span>' : '') + ident + '</div>'
      + '<div class="l3"><span class="k">كود الجهاز</span><span class="code">' + d.deviceCode + '</span></div>'
      + '<div class="g2"><div class="cell"><b>آخر اتصال</b><span class="num">' + fmtDT2(d.lastSeen) + '</span></div>'
      + '<div class="cell"><b>الانتهاء</b><span class="num">' + expText(d) + '</span></div></div>'
      + (inapp ? actsHtml : '')
      + '</div>';
  }
  function reqCardM(r) {
    var cls = r.status === 'تم' ? 'act' : 'pend';
    var wa = String(r.whatsapp || '').replace(/[^0-9]/g, '');
    var waLink = wa ? ('https://wa.me/' + (wa.charAt(0) === '0' ? '2' + wa : wa)) : '';
    var acts = '<a class="b" href="' + (waLink || '#') + '" target="_blank">واتساب</a>'
      + (r.status === 'تم'
        ? '<button class="b" onclick="reqAct(\'' + r.requestNumber + '\',\'new\',this)">رجّعها جديدة</button>'
        : '<button class="b ok" onclick="reqAct(\'' + r.requestNumber + '\',\'done\',this)">تم</button>')
      + '<button class="b no" onclick="reqAct(\'' + r.requestNumber + '\',\'delete\',this)">حذف</button>';
    return '<div class="mrow">'
      + '<div class="l1"><span class="rid">' + (r.requestNumber || '—') + '</span><div class="nm">' + esc(r.name || '—') + '</div><span class="chip ' + cls + '">' + (r.status || 'جديد') + '</span></div>'
      + '<div class="idl">' + pairM('النشاط', esc(r.business || '—')) + '<span class="dot">•</span>' + pairM('المحافظة', esc(r.governorate || '—')) + '<span class="dot">•</span>' + pairM('الفروع', esc(r.branches || '—')) + '</div>'
      + '<div class="g2"><div class="cell"><b>البرنامج</b><span>' + esc(r.program || '—') + '</span></div><div class="cell"><b>نوع الطلب</b><span>' + esc(r.type || '—') + '</span></div>'
      + '<div class="cell"><b>واتساب</b><span class="num">' + (r.whatsapp || '—') + '</span></div><div class="cell"><b>التاريخ</b><span class="num">' + fmtDT(r.createdAt) + '</span></div></div>'
      + '<div class="brow">' + acts + '</div></div>';
  }
  function paintMobile(list, kind) {
    var box = mlist(); if (!box) return;
    var tw = document.querySelector('.tablewrap');
    if (tw) tw.classList.toggle('m-hide', isM());
    if (!isM()) { box.innerHTML = ''; return; }
    if (!list.length) { box.innerHTML = ''; return; }
    box.innerHTML = list.map(kind === 'req' ? reqCardM : devCardM).join('');
  }

  function renderCards(list, kind) {
    var box = document.getElementById('cards');
    if (box) box.className = 'cards ' + kind;
    if (!list.length) { box.innerHTML = '<div class="empty">مفيش حاجة في القسم ده</div>'; return; }
    box.innerHTML = list.map(function (d) {
      if (kind === 'req') {
        var wa = String(d.whatsapp || '').replace(/[^0-9]/g, '');
        var waCell = wa ? '<a href="https://wa.me/' + (wa.charAt(0) === '0' ? '2' + wa : wa) + '" target="_blank" style="color:#8ff0ff;text-decoration:none" dir="ltr">' + d.whatsapp + '</a>' : '—';
        var cls2 = d.status === 'تم' ? 'act' : 'pend';
        var acts2 = (d.status === 'تم'
          ? '<button onclick="reqAct(\'' + d.requestNumber + '\',\'new\',this)">رجّعها جديدة</button>'
          : '<button class="ok" onclick="reqAct(\'' + d.requestNumber + '\',\'done\',this)">تم</button>')
          + '<button class="no" onclick="reqAct(\'' + d.requestNumber + '\',\'delete\',this)">حذف</button>';
        return '<div class="card"><div class="chd"><div class="cnm">' + esc(d.name || '—') + '</div>'
          + '<span class="chip ' + cls2 + '">' + (d.status || 'جديد') + '</span></div>'
          + '<div class="cgrid">'
          + '<div class="cf"><b>رقم الطلب</b><span class="codeln">' + (d.requestNumber || '—') + '</span></div>'
          + '<div class="cf"><b>النشاط</b><span>' + (d.business || '—') + '</span></div>'
          + '<div class="cf"><b>الواتساب</b><span>' + waCell + '</span></div>'
          + '<div class="cf"><b>المحافظة</b><span>' + (d.governorate || '—') + '</span></div>'
          + '<div class="cf"><b>البرنامج</b><span>' + (d.program || '—') + '</span></div>'
          + '<div class="cf"><b>الفروع</b><span>' + (d.branches || '—') + '</span></div>'
          + '<div class="cf wide"><b>التاريخ</b><span>' + fmtDT(d.createdAt) + '</span></div>'
          + '</div><div class="cacts">' + acts2 + '</div></div>';
      }
      var cls = d.status === 'active' ? 'act' : d.status === 'pending' ? 'pend' : d.status === 'locked' ? 'lock' : 'stop';
      var label = d.status === 'active' ? 'مفعّل' : d.status === 'pending' ? 'معلّق' : d.status === 'locked' ? 'موقوف' : 'موقوف';
      var extra2 = '<button onclick="setExpDev(\'' + d.deviceCode + '\',\'' + d.program + '\')">تعديل التاريخ</button>';
      var acts = d.status === 'pending'
        ? ibtn(d, 'approve', 'موافقة', 'ok', BI.check) + ibtn(d, 'delete', 'رفض', 'no', BI.x)
        : (d.status === 'active' ? ibtn(d, 'stop', 'إيقاف', 'no', BI.pause) : ibtn(d, 'resume', 'إعادة تشغيل', 'ok', BI.play)) + ibtn(d, 'delete', 'حذف', 'no', BI.trash) + extra2;
      var ex = expOf(d);
      var title = d.deviceName || d.company || d.deviceCode;
      return '<div class="card"><div class="chd"><div class="cnm">' + esc(title) + '</div><span class="chip ' + cls + '">' + label + '</span></div>'
        + '<div class="cgrid">'
        + '<div class="cf"><b>صاحب المكان</b><span>' + esc(d.contact || d.company || '—') + '</span></div>'
        + '<div class="cf"><b>التليفون</b><span dir="ltr" style="text-align:right">' + (d.phone || '—') + '</span></div>'
        + '<div class="cf"><b>آخر اتصال</b><span>' + fmtDate(d.lastSeen) + '</span></div>'
        + '<div class="cf"><b>الانتهاء</b><span>' + expText(d) + '</span></div>'
        + '<div class="cf wide"><b>كود الجهاز</b><span class="codeln">' + d.deviceCode + '</span></div>'
        + '</div><div class="cacts">' + acts + '</div></div>';
    }).join('');
  }

  var IC = {
    dash: '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
    devices: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="11.5" rx="2.2"/><path d="M8.5 20h7M12 16v4"/></svg>',
    req: '<svg viewBox="0 0 24 24"><rect x="3" y="5.5" width="18" height="13" rx="2.2"/><path d="M3.6 7.2 12 13l8.4-5.8"/></svg>',
    gen: '<svg viewBox="0 0 24 24"><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18.5 12v3M15.5 12v2"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 13h9.2l.9-13"/></svg>',
    ver: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 7.6v.1"/></svg>'
  };
  function renderNav() {
    var items = [['dash', 'لوحة التحكم', IC.dash, ''], ['devices', 'أجهزتي', IC.devices, STATE.devices.length],
                 ['trial-requests', 'طلبات التجربة', IC.req, (STATE.requests || []).filter(function (r) { return r.status !== 'تم'; }).length],
                 ['gen', 'مولّد أكواد يدوي', IC.gen, ''],
                 ['trash', 'سلة المحذوفات', IC.trash, (STATE.trash || []).length]];
    document.getElementById('nav').innerHTML = items.map(function (it) {
      return '<a data-k="' + it[0] + '" class="' + (STATE.view === it[0] ? 'on' : '') + '" title="' + it[1] + '" aria-label="' + it[1] + '" onclick="' + (it[0] === 'version' ? 'openVersion()' : ('pick(\'' + it[0] + '\')')) + '">'
        + '<span class="ic">' + it[2] + '</span><span class="lbl">' + it[1] + '</span>'
        + (it[3] === '' ? '' : '<span class="cnt">' + it[3] + '</span>') + '</a>';
    }).join('');
  }
  function dtParts(x) {
    var dt = new Date(x);
    if (!x || isNaN(dt.getTime())) return ['—', ''];
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return [p(dt.getDate()) + '/' + p(dt.getMonth() + 1) + '/' + dt.getFullYear(), p(dt.getHours()) + ':' + p(dt.getMinutes())];
  }
  function fmtDay(x) {
    var v = String(x == null ? '' : x).trim();
    var m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return m[3] + '/' + m[2] + '/' + m[1];
    return x;
  }
  function fmtDT(x) { var q = dtParts(x); return q[1] ? q[0] + ' ' + q[1] : q[0]; }
  function fmtDT2(x) { var q = dtParts(x); return '<span class="dt1">' + q[0] + '</span><span class="dt2">' + q[1] + '</span>'; }
  function fmtShort(x) {
    try {
      var dt = new Date(x);
      var p = function (n) { return (n < 10 ? '0' : '') + n; };
      return p(dt.getDate()) + '/' + p(dt.getMonth() + 1) + ' ' + p(dt.getHours()) + ':' + p(dt.getMinutes());
    } catch (e) { return '—'; }
  }
  function devRow(d) {
    var cls = d.status === 'active' ? 'act' : d.status === 'pending' ? 'pend' : d.status === 'locked' ? 'lock' : 'stop';
    var label = d.status === 'active' ? 'مفعّل' : d.status === 'pending' ? 'معلّق' : 'موقوف';
    var extra = idate(d, 'تعديل تاريخ الانتهاء');
    var actions = d.status === 'pending'
      ? ibtn(d, 'approve', 'موافقة', 'ok', BI.check) + ibtn(d, 'delete', 'رفض', 'no', BI.x)
      : (d.status === 'active'
          ? (isRevoked(d) ? ibtn(d, 'resume', 'إزالة الإيقاف', 'ok', BI.play) + ibtn(d, 'unblock', 'كود فك إيقاف', 'teal', (BI.key || BI.play)) : ibtn(d, 'stop', 'إيقاف', 'no', BI.pause))
          : ibtn(d, 'resume', 'إعادة تشغيل', 'ok', BI.play)) + ibtn(d, 'delete', 'حذف', 'no', BI.trash) + extra;
    var exv = expText(d);
    var exHtml = (exv === 'مدى الحياة') ? '<span class="chip life">مدى الحياة</span>' : exv;
    return '<tr id="row-' + d.deviceCode + '">'
      + '<td data-l="المنشأة" class="' + (d.company ? '' : 'dash') + '">' + esc(d.company || '—') + '</td>'
      + '<td data-l="صاحب المكان" class="' + (d.contact ? '' : 'dash') + '">' + esc(d.contact || '—') + '</td>'
      + '<td data-l="التليفون" dir="ltr" class="' + (d.phone ? '' : 'dash') + '">' + (d.phone || '—') + '</td>'
      + '<td data-l="الجهاز" class="devname">' + esc(d.deviceName || '—') + '<span class="csm">' + d.deviceCode + '</span></td>'
      + '<td data-l="كود الجهاز"><span class="code">' + d.deviceCode + '</span></td>'
      + '<td data-l="الحالة"><span class="chip ' + cls + '">' + label + '</span>' + (isRevoked(d) ? ' <span class="chip lock">موقوف من السيرفر</span>' : '') + '</td>'
      + '<td data-l="الانتهاء" class="muted">' + exHtml + '</td>'
      + '<td data-l="آخر اتصال" class="muted">' + fmtDT2(d.lastSeen) + '</td>'
      + '<td class="acts"><div class="btns">' + actions + '</div></td></tr>';
  }
  function renderDash() {
    var devs = STATE.devices || [];
    var active = devs.filter(function (d) { return d.status === 'active'; }).length;
    var pend = devs.filter(function (d) { return d.status === 'pending'; }).length;
    var stop = devs.filter(function (d) { return d.status === 'stopped' || d.status === 'locked'; }).length;
    document.getElementById('stats').innerHTML = stat(devs.length, 'أجهزة') + stat(active, 'مفعّل') + stat(pend, 'مستني موافقة') + stat(stop, 'موقوف/مقفول');
    document.getElementById('filters').innerHTML = '';
    document.querySelector('.tablewrap').style.display = 'none';
    document.getElementById('rows').innerHTML = '';
    var cb = document.getElementById('cards'); if (cb) { cb.className = 'cards'; cb.innerHTML = ''; }
    var per = (STATE.programs || []).map(function (p) {
      var n = devs.filter(function (d) { return d.program === p.key; }).length;
      return '<div class="drowsum"><span>' + esc(p.name) + '</span><b>' + n + '</b></div>';
    }).join('');
    var reqs = STATE.requests || [];
    var fresh = reqs.filter(function (r) { return r.status !== 'تم'; }).length;
    var ds = document.getElementById('dashsum');
    if (ds) {
      ds.innerHTML = '<div class="sumcard"><div class="sumhd">الأجهزة حسب البرنامج</div>' + (per || '<div class="drowsum"><span>مفيش برامج</span><b>0</b></div>') + '</div>'
        + '<div class="sumcard"><div class="sumhd">طلبات التجربة</div>'
        + '<div class="drowsum"><span>لسه جديدة</span><b>' + fresh + '</b></div>'
        + '<div class="drowsum"><span>تم التواصل</span><b>' + (reqs.length - fresh) + '</b></div></div>';
      ds.style.display = 'block';
    }
  }
  function showGen(on) {
    var g = document.getElementById('gen'); if (g) g.style.display = on ? '' : 'none';
    var st = document.getElementById('stats'); if (st) st.style.display = on ? 'none' : '';
    var fl = document.getElementById('flt'); if (fl && fl.parentNode) fl.parentNode.style.display = on ? 'none' : '';
    var fi = document.getElementById('filters'); if (fi) fi.style.display = on ? 'none' : '';
    var tw = document.querySelector('.tablewrap'); if (tw && on) tw.style.display = 'none';
  }
  function render() {
    document.body.setAttribute('data-view', STATE.view || '');
    var _te=document.getElementById("tempty"); if(_te) _te.style.display="none";
    var _ds=document.getElementById("dashsum"); if(_ds) _ds.style.display="none";
    var _cb=document.getElementById("cards"); if(_cb && STATE.view!=="trial-requests"){ _cb.className="cards"; _cb.innerHTML=""; }
    if(STATE.view!=="devices" && STATE.view!=="trial-requests"){ var _ml=document.getElementById("mlist"); if(_ml) _ml.innerHTML=""; var _tw=document.querySelector('.tablewrap'); if(_tw) _tw.classList.remove('m-hide'); }
    document.body.setAttribute('data-view', STATE.view || 'dash');
    renderWarn();
    renderNav();
    showGen(STATE.view === 'gen');
    var _fl=document.getElementById("flt"), _sw=_fl?_fl.parentNode:null;
    if(_sw) _sw.style.display = (STATE.view==="dash" || STATE.view==="gen") ? "none" : "";
    var title = document.getElementById('ptitle'), sub = document.getElementById('psub');
    var progsw = document.getElementById('progsw');
    progsw.innerHTML = '';
    if (STATE.view === 'gen') { title.textContent = 'مولّد أكواد يدوي'; sub.textContent = 'كود تفعيل لجهاز أوفلاين — من غير ما يتصل بالسيرفر'; document.querySelector('.tablewrap').style.display = 'none'; document.getElementById('cards').innerHTML = ''; return; }
    if (STATE.view === 'trash') { title.textContent = 'سلة المحذوفات'; sub.textContent = 'الأجهزة المحذوفة — تقدر ترجّع أي واحد'; renderTrash(); return; }
    if (STATE.view === 'trial-requests') { title.textContent = 'طلبات التجربة'; sub.textContent = 'طلبات النسخة التجريبية'; renderRequests(); return; }
    if (STATE.view !== 'devices') { title.textContent = 'لوحة التحكم'; sub.textContent = 'نظرة سريعة على الأجهزة والطلبات'; renderDash(); return; }
    title.textContent = 'أجهزتي'; sub.textContent = 'إدارة أجهزة كل برنامج';
    document.querySelector('.tablewrap').style.display = '';
    progsw.innerHTML = STATE.programs.map(function (p) {
      var count = STATE.devices.filter(function (d) { return d.program === p.key; }).length;
      var nm = p.name;
      if (document.documentElement.classList.contains('inapp')) nm = String(nm).split('—')[0].trim();
      return '<div class="fch' + (STATE.tab === p.key ? ' on' : '') + '" onclick="pickProgram(\'' + p.key + '\')">' + nm + ' <span style="opacity:.7">(' + count + ')</span></div>';
    }).join('');
    setDeviceHead();

    var q = ((document.getElementById('flt') || {}).value || '').trim().toLowerCase();
    var mine = STATE.devices.filter(function (d) {
      if (d.program !== STATE.tab) return false;
      if (!q) return true;
      return [d.deviceName, d.deviceCode, d.company, d.contact, d.phone].join(' ').toLowerCase().indexOf(q) > -1;
    });
    renderFilters('dev');
    var tabDevs = STATE.devices.filter(function (d) { return d.program === STATE.tab; });
    if (STATE.filter !== 'all') mine = mine.filter(function (d) { return fkeyDev(d) === STATE.filter; });
    var pending = tabDevs.filter(function (d) { return d.status === 'pending'; }).length;
    var active = tabDevs.filter(function (d) { return d.status === 'active'; }).length;
    var stopped = tabDevs.filter(function (d) { return d.status === 'stopped' || d.status === 'locked'; }).length;
    document.getElementById('stats').innerHTML =
      stat(tabDevs.length, 'أجهزة') + stat(pending, 'مستني موافقة') + stat(active, 'مفعّل') + stat(stopped, 'موقوف/مقفول');

    renderCards(mine, 'dev');
    paintMobile(mine, 'dev');
    var rows = document.getElementById('rows');
    if (!mine.length) { rows.innerHTML = ''; var _e3 = document.getElementById('tempty'); if (_e3) { _e3.textContent = 'لا توجد أجهزة في القسم ده'; _e3.style.display = 'block'; } return; }
    rows.innerHTML = mine.map(devRow).join('');
    var tw = document.querySelector('.tablewrap table');
    if (tw) tw.classList.toggle('no-org', mine.every(function (d) { return !d.company && !d.contact && !d.phone; }));
  }

  function esc(x) {
    return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function revMsg(action) {
    if (action === 'stop') return 'الإيقاف اتسجل في القايمة بس مش وصل لسيرفر الأجهزة — التطبيق على الجهاز ممكن يفضل شغال.';
    if (action === 'delete') return 'الجهاز اتشال من القايمة بس الإيقاف مش وصل لسيرفر الأجهزة — هيرجع يبان أول ما يتصل بالإنترنت.';
    if (action === 'approve') return 'الموافقة اتسجلت بس مش وصلت لسيرفر الأجهزة — التطبيق ممكن يفضل على شاشة التفعيل.';
    return 'التغيير اتسجل بس مش وصل لسيرفر الأجهزة.';
  }
  function renderWarn() {
    var w = document.getElementById('warn');
    if (!w) return;
    var v = STATE.revWarn;
    if (!v) { w.style.display = 'none'; w.innerHTML = ''; return; }
    w.style.display = 'block';
    var retry = (v.action === 'stop' || v.action === 'approve' || v.action === 'resume')
      ? '<button onclick="retryRev()" style="margin-top:8px">جرّب تاني</button> ' : '';
    w.innerHTML = '<div style="background:rgba(255,122,102,.12);border:1px solid rgba(255,122,102,.55);border-radius:12px;padding:10px 12px;margin:0 0 12px;font-size:12.5px;line-height:1.7">'
      + '<b style="color:#ff9d8f">تحذير:</b> ' + esc(v.msg)
      + (v.err ? '<br><span style="color:#ffb3a6;font-size:11.5px">' + esc(v.err) + '</span>' : '')
      + '<br>' + retry
      + '<button onclick="STATE.revWarn=null;render()" style="margin-top:8px">إخفاء</button></div>';
  }
  function retryRev() {
    var v = STATE.revWarn;
    if (!v) return;
    var runner = api();
    if (!runner) return;
    runner.withSuccessHandler(function (res) {
      if (res && res.ok && res.revPushed !== false) { STATE.revWarn = null; alert('تم'); load(); }
      else { STATE.revWarn.err = (res && (res.revErr || res.error)) || 'لسه فاشل'; render(); }
    }).withFailureHandler(function (e) { STATE.revWarn.err = String(e); render(); })
      .adminAction(TOKEN, v.program, v.code, v.action);
  }
  function stat(value, label) { return '<div class="stat"><b>' + value + '</b><span>' + label + '</span></div>'; }
  var BI = {
    pause: '<svg viewBox="0 0 24 24"><rect x="7" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.4" y="5" width="3.6" height="14" rx="1.2" fill="currentColor" stroke="none"/></svg>',
    play: '<svg viewBox="0 0 24 24"><path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l.9 13h9.2l.9-13"/></svg>',
    ver: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v6M12 7.6v.1"/></svg>',
    cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5.2" width="17" height="15" rx="2.6"/><path d="M8 3.2v4M16 3.2v4M3.5 10.2h17"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.4l4.6 4.6L19 7.4"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6.2 6.2l11.6 11.6M17.8 6.2L6.2 17.8"/></svg>',
    wa: '<svg viewBox="0 0 24 24"><path d="M12.04 2.5c-5.23 0-9.48 4.24-9.48 9.47 0 1.67.44 3.3 1.27 4.74L2.5 21.5l4.93-1.29a9.46 9.46 0 0 0 4.61 1.18c5.22 0 9.47-4.25 9.47-9.48 0-2.53-.99-4.91-2.78-6.7a9.4 9.4 0 0 0-6.69-2.71zm5.5 13.4c-.23.65-1.35 1.25-1.86 1.32-.5.08-.97.11-1.66-.1-.42-.13-.96-.31-1.65-.61-2.9-1.25-4.79-4.17-4.94-4.37-.14-.2-1.18-1.57-1.18-3s.75-2.13 1.01-2.42c.27-.29.58-.36.77-.36l.56.01c.18 0 .42-.07.65.5.23.56.8 1.95.87 2.09.07.14.12.3.02.49-.1.2-.15.32-.29.49-.15.17-.31.38-.44.51-.15.14-.3.3-.13.59.17.29.75 1.23 1.6 1.99 1.1.98 2.02 1.28 2.31 1.43.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.15.48.22.55.34.07.13.07.73-.16 1.38z"/></svg>'
  };
  function ibtn(d, action, title, cls, icon) {
    return '<button class="ibtn ' + cls + '" title="' + title + '" aria-label="' + title + '" onclick="act(\'' + d.deviceCode + '\',\'' + action + '\',this)">' + icon + '</button>';
  }
  function idate(d, title) {
    return '<button class="ibtn teal" title="' + title + '" aria-label="' + title + '" onclick="setExpDev(\'' + d.deviceCode + '\',\'' + d.program + '\')">' + BI.cal + '</button>';
  }
  function openVersion() {
    if (window.MixoraNative && window.MixoraNative.version) {
      try { window.MixoraNative.version(); return; } catch (e) {}
    }
    webVersion();
  }
  /** نفس شاشة الإصدار بالويب — بتشتغل لو الجسر الأصلي مش موجود (متصفح، أو نسخة قديمة من التطبيق). */
  function webVersion() {
    var old = document.getElementById('verBox'); if (old) { old.remove(); return; }
    var box = document.createElement('div');
    box.id = 'verBox';
    box.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(3,14,20,.72);display:flex;align-items:center;justify-content:center;padding:18px';
    box.innerHTML = '<div style="background:#0b2431;border:1px solid #17465a;border-radius:16px;padding:16px;max-width:360px;width:100%;box-shadow:0 18px 40px rgba(0,0,0,.45)">'
      + '<div style="font-weight:700;font-size:15px;margin-bottom:8px">الإصدار</div>'
      + '<div id="verBody" style="font-size:13px;line-height:1.9;color:#9dbdcd">بيفحص دلوقتي…</div>'
      + '<div style="display:flex;gap:8px;margin-top:14px">'
      + '<button class="btn" style="flex:1;height:42px" onclick="document.getElementById(\'verBox\').remove()">إغلاق</button>'
      + '<a id="verDl" class="btn btn-primary" style="flex:1;height:42px;display:none;align-items:center;justify-content:center;text-decoration:none;background:#2ad8d8;color:#04222e;border:1px solid #2ad8d8;border-radius:10px;font-weight:700;font-size:12.5px" target="_blank" rel="noopener">تنزيل التحديث</a>'
      + '</div></div>';
    document.body.appendChild(box);
    var body = document.getElementById('verBody'), dl = document.getElementById('verDl');
    fetch('appver.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
      var o = (j && j.apps) ? j.apps['mixora-admin'] : j;
      if (!o || !o.versionName) { body.textContent = 'مفيش نسخة منشورة على السيرفر'; return; }
      var mine = UA_VER;
      try { if (!mine && window.MixoraNative && window.MixoraNative.shell) mine = String(window.MixoraNative.shell()).split('|')[0]; } catch (e) {}
      var head = mine
        ? 'المثبَّت → الأحدث: <b>' + mine + ' → ' + o.versionName + '</b>'
        : 'آخر إصدار منشور: <b>' + o.versionName + '</b>';
      body.innerHTML = head + ' (' + o.versionCode + ')'
        + '<br>الحجم: ' + Math.round((o.size || 0) / 1024) + ' كيلوبايت'
        + '<br><span style="font-size:11.5px;color:#7fa9bb">لو إنت جوه التطبيق، استخدم زرار «الإصدار» جوه التطبيق نفسه عشان ينزّل ويثبّت لوحده.</span>';
      if (o.url) { dl.href = o.url; dl.style.display = 'flex'; }
    }).catch(function () { body.textContent = 'مش قادر أفحص — اتأكد من النت وجرّب تاني'; });
  }
  function pick(key) {
    STATE.view = key; STATE.filter = 'all';
    var f = document.getElementById('flt'); if (f) f.value = '';
    if (key === 'trash') loadTrash();
    render();
  }
  function pickProgram(key) { STATE.tab = key; STATE.filter = 'all'; render(); }
  function loadTrash() {
    callApi('action=adminHidden&token=' + encodeURIComponent(TOKEN), function (res) {
      STATE.trash = (res && res.ok && res.hidden) ? res.hidden : [];
      STATE.trashErr = (res && !res.ok) ? (res.error || '') : '';
      render();
    }, function (err) { STATE.trashErr = String(err); render(); });
  }
  function renderTrash() {
    var th = document.querySelector('.tablewrap table thead');
    if (th) { th.innerHTML = '<tr><th>الجهاز</th><th>كود الجهاز</th><th>تاريخ الحذف</th><th></th></tr>'; th.setAttribute('data-kind', 'trash'); }
    var g = document.getElementById('gen'); if (g) g.style.display = 'none';
    var cards = document.getElementById('cards');
    var rows = document.getElementById('rows');
    var list = STATE.trash || [];
    var te = document.getElementById('tempty');
    if (!list.length) {
      cards.innerHTML = '';
      rows.innerHTML = '';
      if (te) { te.textContent = 'سلة المحذوفات فاضية'; te.style.display = 'block'; }
      return;
    }
    if (te) te.style.display = 'none';
    var when = function (t) { return fmtDT(t); };
    cards.innerHTML = list.map(function (x) {
      return '<div class="card"><div class="chd"><div class="cnm">' + esc(x.n || 'بدون اسم') + '</div><span class="chip stop">محذوف</span></div>'
        + '<div class="cgrid">'
        + '<div class="cf wide"><b>كود الجهاز</b><span class="codeln">' + x.d + '</span></div>'
        + '<div class="cf"><b>تاريخ الحذف</b><span>' + when(x.t) + '</span></div>'
        + '</div><div class="cacts"><button onclick="restoreDev(\'' + x.d + '\',this)">رجّع</button></div></div>';
    }).join('');
    rows.innerHTML = list.map(function (x) {
      return '<tr><td data-l="الجهاز">' + esc(x.n || '—') + '</td>'
        + '<td data-l="كود الجهاز"><span class="code">' + x.d + '</span></td>'
        + '<td data-l="تاريخ الحذف" class="muted">' + when(x.t) + '</td>'
        + '<td class="acts"><div class="btns"><button onclick="restoreDev(\'' + x.d + '\',this)">رجّع</button></div></td></tr>';
    }).join('');
  }

  // التحديث فوري في الشاشة (optimistic) والنداء للسيرفر في نفس اللحظة، ولو فشل بيرجع الحالة.
  function act(code, action, el) {
    var device = STATE.devices.filter(function (d) { return d.deviceCode === code && d.program === STATE.tab; })[0];
    if (!device) return;
    if (action === 'unblock') { genUnblock(code); return; }
    if (action === 'delete') {
      var nm = device.deviceName || device.company || device.deviceCode;
      if (!confirm('حذف الجهاز «' + nm + '» من القايمة؟\nكود: ' + code + '\n\nلو الجهاز لسه شغال هيرجع يظهر «معلّق» أول ما يتصل بالإنترنت.')) return;
    }
    var before = device.status;
    if (action === 'delete') STATE.devices = STATE.devices.filter(function (d) { return !(d.deviceCode === code && d.program === STATE.tab); });
    else if (action === 'approve' || action === 'resume') device.status = 'active';
    else if (action === 'stop') device.status = 'stopped';
    if (el) el.disabled = true;
    render();

    var runner = api();
    if (!runner) return;
    function undo() {
      if (action === 'delete') STATE.devices.push(device);
      else device.status = before;
      render();
    }
    runner.withSuccessHandler(function (res) {
      if (!res || !res.ok) { undo(); alert('مش قادر أنفذ: ' + (res && res.error)); return; }
      if (res.revPushed === false) {
        STATE.revWarn = { code: code, program: STATE.tab, action: action, err: res.revErr || '', msg: revMsg(action) };
      } else {
        STATE.revWarn = null;
      }
      render();
      loadLicences();
    }).withFailureHandler(function (err) {
      undo(); alert('مش قادر أنفذ: ' + err);
    }).adminAction(TOKEN, STATE.tab, code, action);
  }

  var REQ_HEAD = '<tr><th>رقم الطلب</th><th>الاسم</th><th>النشاط</th><th>الواتساب</th><th>المحافظة</th><th>الفروع</th><th>البرنامج</th><th>نوع الطلب</th><th>التاريخ</th><th>الحالة</th><th></th></tr>';
  var DEV_HEAD = '<tr><th>المنشأة</th><th>صاحب المكان</th><th>التليفون</th><th>الجهاز</th><th>كود الجهاز</th><th>الحالة</th><th>الانتهاء</th><th>آخر اتصال</th><th></th></tr>';

  function setDeviceHead() {
    var tb = document.querySelector('.tablewrap table');
    if (tb) { tb.classList.remove('req'); tb.classList.add('dev'); }
    var th = document.querySelector('.tablewrap table thead');
    if (th && th.getAttribute('data-kind') !== 'dev') { th.innerHTML = DEV_HEAD; th.setAttribute('data-kind', 'dev'); }
    var f = document.getElementById('flt'); if (f) f.placeholder = 'ابحث بالاسم أو المنشأة أو التليفون أو كود الجهاز';
  }

  function loadLicences() {
    callApi('a=list&tok=' + encodeURIComponent(TOKEN), function (res) {
      if (!res || !res.ok || !res.devices) { STATE.licFailed = true; render(); return; }
      STATE.licFailed = false;
      STATE.licLoaded = true;
      STATE.licPayload = {};
      STATE.rev = parseRevoke(res.p);
      res.devices.forEach(function (x) {
        var k = String(x.d || '').toUpperCase();
        STATE.lic[k] = String(x.e || '');
        if (x.lic) STATE.licPayload[k] = String(x.lic);
      });
      render();
    }, function () { STATE.licFailed = true; render(); });
  }

  function loadRequests() {
    var runner = api();
    if (!runner) return;
    runner.withSuccessHandler(function (res) {
      STATE.requests = (res && res.ok && res.requests) ? res.requests : [];
      STATE.requestsError = (res && !res.ok) ? (res.error || 'خطأ') : '';
      render();
    }).withFailureHandler(function () { STATE.requestsError = 'مش قادر أقرأ الطلبات'; }).requests(TOKEN);
  }

  function renderRequests() {
    var _te=document.getElementById("tempty"); if(_te) _te.style.display="none";
    var tb = document.querySelector('.tablewrap table');
    if (tb) { tb.classList.remove('dev', 'no-org'); tb.classList.add('req'); }
    var th = document.querySelector('.tablewrap table thead');
    if (th) { th.innerHTML = REQ_HEAD; th.setAttribute('data-kind', 'req'); }
    var g = document.getElementById('gen'); if (g) g.style.display = 'none';
    var f = document.getElementById('flt'); if (f) f.placeholder = 'ابحث بالاسم أو النشاط أو الواتساب أو المحافظة';
    var q = ((document.getElementById('flt') || {}).value || '').trim().toLowerCase();
    var all = STATE.requests || [];
    var list = all.filter(function (r) {
      if (!q) return true;
      return [r.requestNumber, r.name, r.business, r.whatsapp, r.governorate, r.program, r.type].join(' ').toLowerCase().indexOf(q) > -1;
    });
    if (STATE.filter !== 'all') list = list.filter(function (r) { return (r.status === 'تم' ? 'done' : 'new') === STATE.filter; });
    renderFilters('req');
    renderCards(list, 'req');
    paintMobile(list, 'req');
    var fresh = all.filter(function (r) { return r.status !== 'تم'; }).length;
    document.getElementById('stats').innerHTML = stat(all.length, 'طلبات') + stat(fresh, 'لسه جديدة') + stat(all.length - fresh, 'تم التواصل');
    var rows = document.getElementById('rows');
    if (STATE.requestsError) { rows.innerHTML = '<tr><td colspan="11" class="empty">قسم الطلبات لسه مش متفعّل على السيرفر — ' + STATE.requestsError + '</td></tr>'; return; }
    if (!list.length) { rows.innerHTML = ''; var _e4 = document.getElementById('tempty'); if (_e4) { _e4.textContent = 'لا توجد طلبات تجربة لسه'; _e4.style.display = 'block'; } return; }
    rows.innerHTML = list.map(function (r) {
      var when = fmtDT(r.createdAt);
      var cls = r.status === 'تم' ? 'act' : 'pend';
      var wa = String(r.whatsapp || '').replace(/[^0-9]/g, '');
      var waCell = wa ? '<a href="https://wa.me/' + (wa.charAt(0) === '0' ? '2' + wa : wa) + '" target="_blank" style="color:#8ff0ff;text-decoration:none" dir="ltr">' + r.whatsapp + '</a>' : '—';
      var acts = (r.status === 'تم'
        ? '<button onclick="reqAct(\'' + r.requestNumber + '\',\'new\',this)">رجّعها جديدة</button>'
        : '<button class="ok" onclick="reqAct(\'' + r.requestNumber + '\',\'done\',this)">تم</button>')
        + '<button class="no" onclick="reqAct(\'' + r.requestNumber + '\',\'delete\',this)">حذف</button>';
      return '<tr><td data-l="رقم الطلب"><span class="code">' + (r.requestNumber || '—') + '</span></td><td data-l="الاسم">' + (r.name || '—') + '</td><td data-l="النشاط">' + (r.business || '—') + '</td>'
        + '<td data-l="الواتساب">' + waCell + '</td><td data-l="المحافظة">' + (r.governorate || '—') + '</td><td data-l="الفروع">' + (r.branches || '—') + '</td><td data-l="البرنامج">' + (r.program || '—') + '</td>'
        + '<td data-l="نوع الطلب">' + (r.type || '—') + '</td><td data-l="التاريخ" class="muted">' + when + '</td><td data-l="الحالة"><span class="chip ' + cls + '">' + (r.status || 'جديد') + '</span></td>'
        + '<td class="acts"><div class="btns">' + acts + '</div></td></tr>';
    }).join('');
  }

  function reqAct(num, action, el) {
    if (el) el.disabled = true;
    var runner = api();
    if (!runner) return;
    runner.withSuccessHandler(function (res) {
      if (!res || !res.ok) { if (el) el.disabled = false; alert('مش قادر أنفذ: ' + (res && res.error)); return; }
      loadRequests();
    }).withFailureHandler(function (err) { if (el) el.disabled = false; alert('مش قادر أنفذ: ' + err); }).requestAction(TOKEN, num, action);
  }

  function softRefresh() {
    var a = document.activeElement;
    if (a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) return;
    if (document.getElementById('app').style.display === 'none') return;
    load();
  }
  var _lastM = null;
  window.addEventListener('resize', function () {
    if (STATE.view === 'devices' || STATE.view === 'trial-requests') render();
  });
  setInterval(softRefresh, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) softRefresh(); });

  if (TOKEN) {
    load();
  } else {
    document.getElementById('boot').style.display = 'none';
    document.getElementById('login').style.display = 'block';
  }
