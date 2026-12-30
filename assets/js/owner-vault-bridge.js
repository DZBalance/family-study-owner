(() => {
  'use strict';
  // 网页管理员版：用本浏览器专属保险库中的密钥在本机生成授权码，不上传密钥或申请码。
  const ENTRY = 'https://dzbalance.github.io/family-study-journal/';
  const REQUEST_PATTERN = /^SQ1\.([A-Za-z0-9_-]{342})$/;
  const realFetch = window.fetch.bind(window);
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

  function decode(value) {
    const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }

  function base64url(bytes) {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function openVault() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('family-study-owner:vault', 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('access')) request.result.createObjectStore('access');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function readMaster() {
    if (!window.crypto || !crypto.subtle || !window.indexedDB) return null;
    const db = await openVault();
    try {
      const value = await new Promise((resolve, reject) => {
        const request = db.transaction('access', 'readonly').objectStore('access').get('master');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return value instanceof Uint8Array && value.length === 32 ? Uint8Array.from(value) : null;
    } finally {
      db.close();
    }
  }

  async function issueGrant(master, requestCode) {
    const found = REQUEST_PATTERN.exec(requestCode);
    if (!found) throw Object.assign(new Error('request'), { status: 400 });
    const modulus = decode(found[1]);
    if (modulus.length !== 256) throw Object.assign(new Error('request'), { status: 400 });
    let key;
    try {
      const publicJwk = { kty: 'RSA', n: found[1], e: 'AQAB', ext: true, key_ops: ['encrypt'], alg: 'RSA-OAEP-256' };
      key = await crypto.subtle.importKey('jwk', publicJwk, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt']);
    } catch {
      throw Object.assign(new Error('request'), { status: 400 });
    }
    const wrapped = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, master);
    return 'SQ2.' + base64url(new Uint8Array(wrapped));
  }

  window.fetch = async (input, init = {}) => {
    const raw = typeof input === 'string' ? input : input.url;
    const path = new URL(raw, location.href).pathname.replace(/^\/family-study-owner\//, '/');
    if (path === '/api/owner/status') {
      const master = await readMaster().catch(() => null);
      const available = Boolean(master);
      if (master) master.fill(0);
      return reply({ available, entry: ENTRY });
    }
    if (path === '/api/owner/grant') {
      let master = null;
      try {
        const headers = new Headers(init.headers || {});
        if (headers.get('x-owner-admin') !== 'issue' || !String(headers.get('content-type') || '').startsWith('application/json')) return reply({ error: 'BAD_REQUEST' }, 400);
        let body;
        try { body = JSON.parse(String(init.body || '{}')); } catch { return reply({ error: 'BAD_REQUEST' }, 400); }
        const normalized = typeof body.request === 'string' ? body.request.replace(/\s+/g, '') : '';
        if (!REQUEST_PATTERN.test(normalized)) return reply({ error: 'INVALID_REQUEST' }, 400);
        master = await readMaster();
        if (!master) return reply({ error: 'OWNER_UNAVAILABLE' }, 503);
        return reply({ grant: await issueGrant(master, normalized) });
      } catch (error) {
        return reply({ error: error && error.status === 400 ? 'INVALID_REQUEST' : 'OWNER_UNAVAILABLE' }, error && error.status === 400 ? 400 : 503);
      } finally {
        if (master) master.fill(0);
      }
    }
    return realFetch(input, init);
  };
})();
