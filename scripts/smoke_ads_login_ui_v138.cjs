/* Regression: a submit Event.currentTarget is nulled after an async listener yields.
 * Test the actual ADS Center browser script with simulated DOM/fetch, not just text.
 * Run: node scripts/smoke_ads_login_ui_v138.cjs
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  return {
    hidden: false, disabled: false, textContent: '', value: '',
    listeners: {}, children: [],
    addEventListener(type, fn) { this.listeners[type] = fn; },
    querySelector() { return this.button || null; },
    reset() { this.resets = (this.resets || 0) + 1; },
    replaceChildren(...children) { this.children = children; },
    add(item) { this.children.push(item); },
    append(...children) { this.children.push(...children); },
    setAttribute() {},
    classList: { toggle() {} },
  };
}

async function main() {
  const elements = new Map();
  function get(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
  const login = get('login-form');
  login.button = element();
  login.credentials = { username: 'demo_ads', password: 'test_password_not_real' };
  get('workspace').hidden = true;
  get('logout').hidden = true;

  const store = new Map();
  const requests = [];
  const context = {
    document: {
      getElementById: get,
      querySelectorAll: () => [],
      createElement: () => element(),
    },
    FormData: class {
      constructor(form) { this.form = form; }
      *[Symbol.iterator]() { yield* Object.entries(this.form.credentials || {}); }
    },
    Option: class {
      constructor(label, value) { this.label = label; this.value = value; }
    },
    sessionStorage: {
      getItem: k => store.get(k) || null,
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k),
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      let body;
      if (url === '/api/ads/admin/login') {
        const provided = JSON.parse(options.body);
        assert.equal(provided.username, login.credentials.username);
        assert.equal(provided.password, login.credentials.password);
        body = { token: 'synthetic_token_from_test_only', role: 'ads_admin' };
      } else if (url === '/api/ads/admin/dashboard') {
        body = { revenue_som: 0, expenses_som: 0, profit_som: 0,
                 campaigns_active: 0, views: 0, clicks: 0 };
      } else if (['advertisers', 'campaigns', 'payments', 'expenses'].some(
                   key => url === '/api/ads/admin/' + key)) {
        body = [];
      } else {
        throw new Error('Unexpected request: ' + url);
      }
      return { ok: true, status: 200,
        headers: { get: key => key === 'content-type' ? 'application/json' : null },
        json: async () => body };
    },
    setInterval: () => 1,
    console,
  };

  const filename = path.join(__dirname, '..', 'web', 'ads-admin-v138.js');
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), context, { filename });
  assert.equal(typeof login.listeners.submit, 'function', 'submit listener missing');

  const event = { currentTarget: login, preventDefault() {} };
  const submitted = login.listeners.submit(event);
  // Real browser sets currentTarget=null as soon as dispatch completes; the
  // async login handler must NOT read it again after its first await.
  event.currentTarget = null;
  await submitted;

  assert.equal(requests.filter(r => r.url === '/api/ads/admin/login').length, 1);
  assert.equal(store.get('bino_ads_v138_token'), 'synthetic_token_from_test_only');
  assert.equal(login.resets, 1, 'Form must reset after successful async login');
  assert.equal(get('login-panel').hidden, true, 'Login form must be hidden');
  assert.equal(get('workspace').hidden, false, 'Dashboard must be visible');
  assert.equal(get('logout').hidden, false, 'Logout must be visible when logged in');
  assert.equal(get('notice').textContent, 'Xush kelibsiz');
  assert.equal(login.button.disabled, false);
  console.log('ADS V138 LOGIN UI: PASS');
}

main().catch(err => { console.error(err); process.exitCode = 1; });
