// Dispatch AI's own 24/7 support chat bubble ("Need help?").
// Shown on pages listed in server.js (serveStaticFile). Talks to
// /api/help-chat (see lib/supportChat.js). Inside the client portal it also
// sends the client's private portal token, so the assistant can see a safe
// summary of their account and troubleshoot their real situation.
(function () {
  if (window.__dispatchSupportChat) return;
  window.__dispatchSupportChat = true;
  // The sign-up form already has its own help bubble (same brain) -- don't
  // show two.
  if (document.getElementById('helpChatWidget')) return;

  var STORAGE_KEY = 'dispatchSupportChat.v1';
  var GREETING = "Hi! I'm Dispatch AI's support assistant. Ask me anything about Dispatch AI, or tell me what's going wrong and I'll help you fix it.";

  var params = new URLSearchParams(window.location.search);
  var portalToken = /client-portal/.test(window.location.pathname) ? params.get('token') : null;

  var history = [];
  try { history = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]') || []; } catch (e) { history = []; }
  function save() { try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-30))); } catch (e) {} }

  var css =
    '.dsc-root{position:fixed;right:18px;bottom:18px;z-index:9000;font-family:Inter,system-ui,-apple-system,sans-serif;}' +
    '.dsc-toggle{display:flex;align-items:center;gap:8px;background:#2F5BFF;color:#FFFFFF;border:none;border-radius:999px;min-height:48px;padding:0 18px;font-weight:600;font-size:14px;cursor:pointer;box-shadow:0 2px 6px rgba(16,24,40,.12),0 8px 20px rgba(16,24,40,.10);font-family:inherit;}' +
    '.dsc-toggle:hover{background:#2449D8;}' +
    '.dsc-dot{width:8px;height:8px;border-radius:50%;background:#067647;}' +
    '.dsc-panel{position:fixed;right:18px;bottom:18px;width:370px;height:540px;max-height:calc(100vh - 36px);background:#FFFFFF;border:1px solid #E4E7EC;border-radius:18px;box-shadow:0 2px 4px rgba(16,24,40,.06),0 12px 28px rgba(16,24,40,.12);display:none;flex-direction:column;overflow:hidden;color:#0B0D12;}' +
    '.dsc-open .dsc-panel{display:flex;}.dsc-open .dsc-toggle{display:none;}' +
    '.dsc-head{display:flex;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid #E4E7EC;background:#F2F4F7;}' +
    '.dsc-title{font-weight:600;font-size:14.5px;}.dsc-sub{font-size:12px;color:#4A5160;margin-top:2px;display:flex;align-items:center;gap:6px;}' +
    '.dsc-close{background:none;border:none;color:#4A5160;font-size:24px;line-height:1;cursor:pointer;min-width:44px;min-height:44px;margin:-10px -10px -10px 0;}' +
    '.dsc-log{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;}' +
    '.dsc-msg{max-width:85%;padding:9px 12px;border-radius:14px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word;}' +
    '.dsc-ai{background:#F2F4F7;border:1px solid #E4E7EC;align-self:flex-start;border-bottom-left-radius:4px;}' +
    '.dsc-user{background:#2F5BFF;color:#FFFFFF;align-self:flex-end;border-bottom-right-radius:4px;}' +
    '.dsc-msg a{color:#2449D8;text-decoration:underline;}.dsc-user a{color:#FFFFFF;}' +
    '.dsc-typing{color:#4A5160;font-style:italic;}' +
    '.dsc-form{display:flex;gap:8px;padding:12px;border-top:1px solid #E4E7EC;}' +
    '.dsc-input{flex:1;resize:none;background:#FFFFFF;color:#0B0D12;border:1px solid #E4E7EC;border-radius:10px;padding:10px 12px;font-size:16px;font-family:inherit;max-height:110px;}' +
    '.dsc-input:focus{outline:2px solid #2F5BFF;outline-offset:1px;border-color:#2F5BFF;}' +
    '.dsc-send{background:#2F5BFF;color:#FFFFFF;border:none;border-radius:10px;min-height:44px;padding:0 16px;font-weight:600;font-size:14px;cursor:pointer;font-family:inherit;}' +
    '.dsc-send:disabled{opacity:.5;cursor:default;}' +
    '.dsc-root button:focus-visible{outline:2px solid #2F5BFF;outline-offset:2px;}' +
    '.dsc-foot{font-size:11px;color:#4A5160;text-align:center;padding:0 12px 10px;}' +
    '@media (max-width:520px){.dsc-root{right:14px;bottom:14px;}.dsc-label{display:none;}.dsc-toggle{padding:0 14px;}' +
    '.dsc-panel{right:0;bottom:0;left:0;width:auto;height:85vh;max-height:85vh;border-radius:18px 18px 0 0;}}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var root = document.createElement('div');
  root.className = 'dsc-root';
  root.innerHTML =
    '<button class="dsc-toggle" type="button" aria-label="Open support chat"><span class="dsc-dot"></span><span class="dsc-label">Need help?</span>' +
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg></button>' +
    '<div class="dsc-panel" role="dialog" aria-label="Dispatch AI support chat">' +
    '<div class="dsc-head"><div><div class="dsc-title">Dispatch AI Support</div><div class="dsc-sub"><span class="dsc-dot"></span>AI assistant - online 24/7</div></div>' +
    '<button class="dsc-close" type="button" aria-label="Close">&times;</button></div>' +
    '<div class="dsc-log" aria-live="polite"></div>' +
    '<form class="dsc-form"><textarea class="dsc-input" rows="1" placeholder="Type your question..." aria-label="Your message"></textarea><button class="dsc-send" type="submit">Send</button></form>' +
    '<div class="dsc-foot">AI assistant -- can pass anything it can\'t solve to the team.</div>' +
    '</div>';
  document.body.appendChild(root);

  var log = root.querySelector('.dsc-log');
  var input = root.querySelector('.dsc-input');
  var sendBtn = root.querySelector('.dsc-send');

  // Turns emails and site paths like /client-login into links, safely
  // (text is never inserted as HTML).
  function addText(el, text) {
    var re = /([\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/[^\s)]+|\/(?:client-login|onboard|widget-guide|privacy|terms)\b)/g;
    var last = 0, m;
    while ((m = re.exec(text))) {
      var t = m[0].replace(/[.,]+$/, '');
      // Only link a bare path like /onboard when it starts a word.
      if (t.charAt(0) === '/' && m.index > 0 && !/[\s(]/.test(text.charAt(m.index - 1))) continue;
      if (m.index > last) el.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.textContent = t;
      a.href = t.indexOf('@') > 0 && t.indexOf('http') !== 0 ? 'mailto:' + t : t;
      if (/^https?:/.test(t)) { a.target = '_blank'; a.rel = 'noopener'; }
      el.appendChild(a);
      last = m.index + t.length;
    }
    if (last < text.length) el.appendChild(document.createTextNode(text.slice(last)));
  }

  function bubble(role, text, extraClass) {
    var div = document.createElement('div');
    div.className = 'dsc-msg ' + (role === 'user' ? 'dsc-user' : 'dsc-ai') + (extraClass ? ' ' + extraClass : '');
    addText(div, text);
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }

  function renderAll() {
    log.innerHTML = '';
    bubble('ai', GREETING);
    history.forEach(function (m) { bubble(m.role, m.content); });
  }

  var rendered = false;
  function open() {
    if (!rendered) { renderAll(); rendered = true; }
    root.classList.add('dsc-open');
    setTimeout(function () { input.focus(); }, 50);
  }
  function close() { root.classList.remove('dsc-open'); }

  root.querySelector('.dsc-toggle').addEventListener('click', open);
  root.querySelector('.dsc-close').addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  input.addEventListener('input', function () { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 110) + 'px'; });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); root.querySelector('.dsc-form').requestSubmit(); }
  });

  var busy = false;
  root.querySelector('.dsc-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text || busy) return;
    busy = true; sendBtn.disabled = true;
    input.value = ''; input.style.height = 'auto';
    history.push({ role: 'user', content: text });
    save();
    bubble('user', text);
    var typing = bubble('ai', 'Typing...', 'dsc-typing');

    fetch('/api/help-chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ messages: history, portalToken: portalToken, page: window.location.pathname })
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        typing.remove();
        var reply = (data && data.text) || 'Sorry, something went wrong on my side. You can email hello@dispatchai.uk and the team will help.';
        bubble('ai', reply);
        if (data && data.text && !data.rateLimited) { history.push({ role: 'assistant', content: data.text }); save(); }
      })
      .catch(function () {
        typing.remove();
        bubble('ai', "Sorry, I couldn't connect just now. Check your internet and try again, or email hello@dispatchai.uk.");
      })
      .then(function () { busy = false; sendBtn.disabled = false; input.focus(); });
  });

  // Lets any page open the chat from its own button: <a href="#support">
  if (window.location.hash === '#support') open();
  window.openDispatchSupport = open;
})();
