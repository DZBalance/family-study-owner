(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const requestInput = $('requestCode');
  const grantCode = $('grantCode');
  const entryInput = $('entryUrl');
  const generateButton = $('generateGrant');
  const copyEntryButton = $('copyEntry');
  const copyInviteButton = $('copyInvite');
  const copyGrantButton = $('copyGrant');
  const grantPanel = $('grantPanel');
  const unavailable = $('unavailable');
  const requestState = $('requestState');
  const entryFeedback = $('entryFeedback');
  const toastNode = $('toast');
  const REQUEST_PATTERN = /^SQ1\.[A-Za-z0-9_-]{342}$/;
  const GRANT_PATTERN = /^SQ2\.[A-Za-z0-9_-]{342}$/;
  const THEME_KEY = 'family-journal.display.theme';
  const ICONS = {
    moon: '<path d="M20.8 14.3A9.1 9.1 0 0 1 9.7 3.2 9 9 0 1 0 20.8 14.3Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'
  };
  let entry = '';
  let available = false;
  let busy = false;
  let grant = '';
  let grantFor = '';
  let toastTimer = 0;
  let entryFeedbackTimer = 0;

  function toast(message) {
    clearTimeout(toastTimer);
    toastNode.textContent = message;
    toastNode.classList.add('show');
    toastTimer = setTimeout(() => toastNode.classList.remove('show'), 2600);
  }

  function applyTheme(theme, persist) {
    const dark = theme === 'dark';
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const themeButton = $('themeToggle');
    const label = dark ? '切换到浅色模式' : '切换到深色模式';
    themeButton.innerHTML = `<svg class="theme-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${dark ? ICONS.sun : ICONS.moon}</svg>`;
    themeButton.title = label;
    themeButton.setAttribute('aria-label', label);
    document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#111629' : '#f3f3fb');
    if (persist) {
      try { localStorage.setItem(THEME_KEY, dark ? 'dark' : 'light'); } catch {}
    }
  }

  function storedTheme() {
    try {
      const value = localStorage.getItem(THEME_KEY);
      if (value === 'light' || value === 'dark') return value;
    } catch {}
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function normalizedRequest() {
    return requestInput.value.replace(/\s+/g, '');
  }

  function clearGrant() {
    grant = '';
    grantFor = '';
    grantCode.value = '';
    grantPanel.hidden = true;
  }

  function updateRequestState() {
    const normalized = normalizedRequest();
    const state = !normalized ? 'empty' : REQUEST_PATTERN.test(normalized) ? 'valid' : 'invalid';
    requestInput.dataset.state = state === 'invalid' ? 'invalid' : '';
    requestState.dataset.state = state;
    requestState.textContent = state === 'empty' ? '等待粘贴' : state === 'valid' ? '格式正确 · 可生成' : '申请码不完整';
    generateButton.disabled = !available || busy || state !== 'valid';
  }

  function onRequestEdit() {
    if (grant && normalizedRequest() !== grantFor) clearGrant();
    updateRequestState();
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    const scratch = document.createElement('textarea');
    scratch.value = text;
    scratch.setAttribute('readonly', '');
    scratch.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(scratch);
    scratch.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    scratch.remove();
    return copied;
  }

  const labelSnapshots = new WeakMap();
  function flashLabel(button, text, duration = 1800) {
    let state = labelSnapshots.get(button);
    if (!state) {
      const target = button.querySelector('.button-label') || button;
      state = { target, html: target.innerHTML };
      labelSnapshots.set(button, state);
    }
    clearTimeout(button._labelTimer);
    state.target.textContent = text;
    button._labelTimer = setTimeout(() => {
      state.target.innerHTML = state.html;
      labelSnapshots.delete(button);
    }, duration);
  }

  async function copyWithFeedback(text, success, failure) {
    const ok = await copyText(text);
    toast(ok ? success : failure);
    return ok;
  }

  function showUnavailable() {
    available = false;
    unavailable.hidden = false;
    if (!entry) entryInput.value = '专属凭证尚未解锁';
    entryFeedback.textContent = '';
    copyEntryButton.disabled = true;
    copyInviteButton.disabled = true;
    updateRequestState();
  }

  function invitationMessage() {
    return [
      '请用常用浏览器的普通窗口打开我的「家庭学习手记」受邀入口：',
      entry,
      '',
      '打开后点「复制申请码」，把整段文字发给我。收到授权码后，回到刚才的浏览器，粘贴并点「验证并进入」。',
      '每台设备、每个浏览器单独申请，不用发孩子的信息。'
    ].join('\n');
  }

  async function api(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(path, {
        ...options,
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
        signal: controller.signal
      });
      let data = null;
      try { data = await response.json(); } catch {}
      return { ok: response.ok, status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadStatus() {
    try {
      const result = await api('/api/owner/status');
      if (!result.ok || !result.data) throw new Error('status');
      const candidate = new URL(result.data.entry);
      if (candidate.protocol !== 'https:') throw new Error('entry');
      entry = candidate.href;
      entryInput.value = entry;
      available = result.data.available === true;
      if (!available) { showUnavailable(); return; }
      unavailable.hidden = true;
      copyEntryButton.disabled = false;
      copyInviteButton.disabled = false;
      updateRequestState();
    } catch {
      showUnavailable();
    }
  }

  copyEntryButton.addEventListener('click', async () => {
    if (!entry) return;
    const ok = await copyWithFeedback(entry, '入口已复制，可以单独发给受邀的人。', '未能自动复制，请选中地址后手动复制。');
    if (ok) {
      entryFeedback.textContent = '已复制，可以私信发出';
      clearTimeout(entryFeedbackTimer);
      entryFeedbackTimer = setTimeout(() => { entryFeedback.textContent = ''; }, 5000);
      flashLabel(copyEntryButton, '已复制');
    }
  });

  copyInviteButton.addEventListener('click', async () => {
    if (!entry) return;
    const ok = await copyWithFeedback(invitationMessage(), '邀请说明和入口已复制，可以私信发送。', '未能读取剪贴板，请复制入口后手动补充说明。');
    if (ok) flashLabel(copyInviteButton, '已复制邀请说明');
  });

  requestInput.addEventListener('input', onRequestEdit);

  $('pasteRequest').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.readText) throw new Error('unsupported');
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) { toast('剪贴板里没有可粘贴的文字。'); return; }
      requestInput.value = text.trim();
      onRequestEdit();
      requestInput.focus();
      requestInput.setSelectionRange(requestInput.value.length, requestInput.value.length);
      if (normalizedRequest().length === 346 && REQUEST_PATTERN.test(normalizedRequest())) toast('已粘贴，格式正确。');
    } catch {
      requestInput.focus();
      toast('请点击输入框后按 Ctrl+V 粘贴申请码。');
    }
  });

  $('clearRequest').addEventListener('click', () => {
    requestInput.value = '';
    clearGrant();
    updateRequestState();
    requestInput.focus();
  });

  generateButton.addEventListener('click', async () => {
    const code = normalizedRequest();
    if (!available || busy || !REQUEST_PATTERN.test(code)) return;
    busy = true;
    clearGrant();
    generateButton.classList.add('is-busy');
    const label = generateButton.querySelector('.button-label');
    label.textContent = '正在生成…';
    updateRequestState();
    try {
      const result = await api('/api/owner/grant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Owner-Admin': 'issue' },
        body: JSON.stringify({ request: code })
      });
      if (!result.ok || !result.data || !GRANT_PATTERN.test(result.data.grant || '')) {
        if (result.status === 503) {
          showUnavailable();
          toast('专属凭证不可用，请使用保存了专属凭证的原浏览器打开。');
        } else if (result.status === 400) {
          toast('申请码不完整或格式不正确，请让对方重新复制。');
        } else {
          toast('没有成功生成授权码，请重试。');
        }
        return;
      }
      grant = result.data.grant;
      grantFor = code;
      grantCode.value = grant;
      grantPanel.hidden = false;
      grantPanel.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      toast('专属授权码已生成，只对这台浏览器有效。');
    } catch {
      toast('专属凭证读取失败，请重新打开完整保存的专属网址。');
    } finally {
      busy = false;
      label.textContent = '生成专属授权码';
      generateButton.classList.remove('is-busy');
      updateRequestState();
    }
  });

  copyGrantButton.addEventListener('click', async () => {
    if (!grant) return;
    const ok = await copyWithFeedback(grant, '授权码已复制，请单独发给申请人。', '未能自动复制，请点授权码文本框后全选复制。');
    if (ok) flashLabel(copyGrantButton, '已复制，发给对方');
    else { grantCode.focus(); grantCode.select(); }
  });

  $('nextDevice').addEventListener('click', () => {
    requestInput.value = '';
    clearGrant();
    updateRequestState();
    requestInput.focus();
    requestInput.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  $('themeToggle').addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_KEY && (event.newValue === 'dark' || event.newValue === 'light')) applyTheme(event.newValue, false);
  });

  applyTheme(storedTheme(), false);
  updateRequestState();
  loadStatus();
})();