/* Initial shell and offline status; independent of map startup. */
(function(){'use strict';const VERSION='2.66.7';const t=(k,p)=>window.KampTrailI18n?.t(k,p)??k;
  // Localize initial shell labels before live counts and statuses are rendered.
  window.KampTrailI18n?.apply();
  let toastTimer;
  window.escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  window.showToast = function (message, type = 'info', duration = 6000) {
    const el = document.getElementById('toast');
    clearTimeout(toastTimer);
    el.textContent = message;
    el.className = `toast show ${type}`;
    if (duration > 0) toastTimer = setTimeout(() => el.classList.remove('show'), duration);
  };
  window.setLoading = on => { document.getElementById('loading').hidden = !on; };
  // The browser's offline flag can be wrong behind some proxies, VPNs and hosted browsers.
  // When it reports offline, one small same-origin request decides. If that request fails,
  // every offline path behaves as before. A browser that reports online is never probed.
  const netSource = document.currentScript?.src || location.href;
  const net = {flagWrong:false, probe:null, checkedAt:0, offline:navigator.onLine === false};
  // The app's own judgment. It can change with no browser event, so features that are showing
  // live or offline state listen for kamptrail:connectivity (detail.offline) as well as the
  // browser's online and offline events.
  function judge(native) {
    const offline = navigator.onLine === false && !net.flagWrong;
    const changed = offline !== net.offline;
    net.offline = offline;
    updateOnline();
    if (changed && !native) window.dispatchEvent(new CustomEvent('kamptrail:connectivity', {detail:{offline}}));
  }
  // A failed page fetch is logged by the browser even when caught. A controlled
  // shell can ask its worker to check the origin without touching its caches.
  async function probeStatus(signal) {
    const worker = navigator.serviceWorker?.controller;
    if (!worker) {
      const response = await fetch(new URL('release.json?net=' + Date.now(), netSource),
        {method:'HEAD', cache:'no-store', credentials:'omit', signal});
      return response.status;
    }
    const channel = new MessageChannel();
    try {
      return await new Promise(resolve => {
        signal.addEventListener('abort', () => resolve(0), {once:true});
        channel.port1.onmessage = event => resolve(event.data);
        worker.postMessage('CHECK_ORIGIN', [channel.port2]);
      });
    } finally { channel.port1.close(); }
  }
  function probeNetwork() {
    if (net.probe) return net.probe;
    net.checkedAt = Date.now();
    net.probe = (async () => {
      let reached = false;
      const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 5000);
      try {
        const status = await probeStatus(stop.signal);
        if (status >= 500) console.error('KampTrail origin check failed: HTTP ' + status);
        reached = status > 0 && status < 500;
      } catch (error) {
        if (!(error instanceof TypeError) && !['AbortError','NetworkError'].includes(error.name)) console.error(error);
      }
      clearTimeout(timer);
      net.probe = null;
      net.flagWrong = reached && navigator.onLine === false;
      judge(false);
      return net.offline;
    })();
    return net.probe;
  }
  window.KampTrailNet = {
    // True only when the browser reports offline and the last check could not reach this site.
    offline() {
      if (navigator.onLine !== false) return false;
      if (Date.now() - net.checkedAt > 15000) probeNetwork();
      return !net.flagWrong;
    }
  };
  // While the browser reports offline, nothing announces a later change in either direction:
  // a wrongly flagged connection can drop, and a real outage can end. Recheck on a timer.
  setInterval(() => { if (navigator.onLine === false && !document.hidden) probeNetwork(); }, 15000);
  function updateOnline() {
    const offline = navigator.onLine === false && !net.flagWrong;
    document.getElementById('status-dot').style.color = offline ? '#b06719' : '#287d45';
    document.getElementById('status-text').textContent = offline ? t("Offline: viewed listings, saved stops and saved Topo maps work") : t("Online");
  }
  // A browser event is news in itself. Features already hear it, so no second announcement is sent.
  addEventListener('online', () => { net.flagWrong = false; judge(true); });
  addEventListener('offline', () => { net.flagWrong = false; judge(true); probeNetwork(); });
  updateOnline();
  if (navigator.onLine === false) probeNetwork();

  if ('serviceWorker' in navigator) {
    let refreshing = false;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (refreshing) return;
      const editing=[...document.querySelectorAll('dialog[open] input,dialog[open] textarea,[role="dialog"]:not([hidden]) input,[role="dialog"]:not([hidden]) textarea')].some(input=>input.getClientRects().length>0&&!['checkbox','radio','hidden','file'].includes(input.type)&&input.value!==input.defaultValue);
      if(hadController&&editing&&!window.ktReloadForUpdate){
        showToast(t('Update ready. Finish or back up your changes, then reload.'),'info',0);
        const reload=document.createElement('button');reload.textContent=t('Reload update');reload.onclick=()=>{window.ktReloadForUpdate=true;location.reload();};document.getElementById('toast').append(reload);return;
      }
      // First install controls this page without a reload. Reload only on request.
      if (hadController || window.ktReloadForUpdate) { refreshing = true; location.reload(); }
    });
    navigator.serviceWorker.register('service-worker.js', {updateViaCache:'none'}).then(reg => {
      function offer(sw) {
        const toast = document.getElementById('toast');
        showToast(t("An updated KampTrail is ready."), 'info', 0);
        const button = document.createElement('button');button.textContent = t("Reload update");
        button.onclick = () => {window.ktReloadForUpdate = true;sw.postMessage('SKIP_WAITING');};toast.append(button);
      }
      if (reg.waiting) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing;
        sw?.addEventListener('statechange', () => {if (sw.state === 'installed' && navigator.serviceWorker.controller) offer(sw);});
      });
    }).catch(() => {showToast(t("Offline saving is unavailable. You can still use the map online."));});
  }


  window.KampTrailShell={version:VERSION};
  const pwa=new URLSearchParams(location.search).get('source')==='pwa'||!!window.KampTrailBeta?.entry.mode||matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
  document.body.classList.toggle('kt-workspace',pwa);
  const view=document.getElementById('kt-full-site');
  if(view){view.hidden=!pwa;view.onclick=()=>{document.body.classList.toggle('kt-workspace');view.textContent=t(document.body.classList.contains('kt-workspace')?'Full website':'Map workspace');};}
  document.addEventListener('click',event=>{const link=event.target.closest('a[href^="#"]');if(!link||!document.body.classList.contains('kt-workspace'))return;const target=document.getElementById(link.getAttribute('href').slice(1));if(target&&(target.classList.contains('kt-home-section')||target.classList.contains('kt-site-feedback'))){document.body.classList.remove('kt-workspace');if(view)view.textContent=t('Map workspace');}});
})();
