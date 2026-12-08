/* GymSync Socio — PWA */
(() => {
  'use strict';

  // La API corre en esta misma computadora, puerto 3000: se arma con el host
  // desde el que se abrió la PWA para que funcione igual en la PC
  // (localhost) y desde el celular en la red local (192.168.x.x).
  const API_ORIGIN =
    location.protocol === 'http:' || location.protocol === 'https:'
      ? `${location.protocol}//${location.hostname}`
      : 'http://localhost';
  // Detrás de un túnel HTTPS (puerto estándar) la API se sirve en este mismo
  // origen bajo /api/v1. Si es un túnel temporal (loca.lt/cloudflared) se usa
  // la URL de la API tunelizada, o ?api=... para sobreescribirla.
  const TUNNEL_API = 'https://true-oranges-lead.loca.lt/api/v1';
  const isTunnelHost = /\.(loca\.lt|trycloudflare\.com|ngrok-free\.app|ngrok\.io)$/i.test(location.hostname);
  const urlApi = new URLSearchParams(location.search).get('api');
  if (urlApi) {
    try { localStorage.setItem('gymsync-api', urlApi.replace(/\/$/, '')); } catch {}
  }
  // En túnel temporal: usar la API tunelizada (evita localhost/ mismo origen).
  if (isTunnelHost && !urlApi) {
    try { localStorage.setItem('gymsync-api', TUNNEL_API); } catch {}
  }
  const DEFAULT_API = isTunnelHost
    ? (localStorage.getItem('gymsync-api') || TUNNEL_API)
    : (location.port
      ? `${API_ORIGIN}:3000/api/v1`
      : `${location.origin}/api/v1`);
  const SESSION_KEY = 'gymsync-session';
  const CACHE_KEY = 'gymsync-cache';
  const CRED_KEY = 'gymsync-cred';
  const BIO_SESSION_KEY = 'gymsync-bio-session';
  const API_KEY = 'gymsync-api';

  const state = {
    api: localStorage.getItem(API_KEY) || DEFAULT_API,
    token: '',
    user: null,
    view: 'home',
    locked: false,
    offline: false,
    data: { membership: null, plan: null, routines: [], products: [], aforo: null },
    lastOrder: null,
    installPrompt: null,
    lastScreen: null,
    bankAccounts: [],
    myPayments: [],
    plans: [],
    payModal: false,
    payForm: { concept: 'MEMBERSHIP', plan_id: '', amount: '', bank_account_id: '', notes: '', receipt_url: '', receiptName: '' },
    cart: {},
    shopModal: null, // { items: [{product, qty}], receipt_url, receiptName, bank_account_id, notes, step: 'checkout'|'done', tokens: [] }
    routineDifficulty: 'BEGINNER',
    logs: [],
    logForm: { exercise: '', sets: 3, reps: 12, weight: '' },
  };

  const viewEl = document.getElementById('view');
  const tabbar = document.getElementById('tabbar');
  const offlineBanner = document.getElementById('offline-banner');
  const toastEl = document.getElementById('toast');
  let toastTimer;

  // ── Utilidades ────────────────────────────────────────────────
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const ico = (name) => (window.gsIcon ? window.gsIcon(name) : '');

  function hydrateIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      if (!el.firstElementChild) el.innerHTML = ico(el.dataset.icon);
    });
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toastEl.hidden = true), 3200);
  }

  const money = (n) =>
    Number(n || 0).toLocaleString('es-EC', { style: 'currency', currency: 'USD' });

  function fmtDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return esc(value);
    return d.toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function initials(user) {
    if (!user) return 'GS';
    return `${(user.first_name || 'G')[0]}${(user.last_name || '')[0] || ''}`.toUpperCase();
  }

  const isDemo = () => state.token === 'demo-session';

  function saveSession() {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ token: state.token, user: state.user }));
  }

  function clearSession() {
    state.token = '';
    state.user = null;
    localStorage.removeItem(SESSION_KEY);
  }

  // ── API ───────────────────────────────────────────────────────
  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (state.token && opts.auth !== false) headers.Authorization = 'Bearer ' + state.token;
    const res = await fetch(state.api + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || `Error ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ── Biometría (WebAuthn) ──────────────────────────────────────
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));

  async function biometricSupported() {
    try {
      return !!(
        window.PublicKeyCredential &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
      );
    } catch {
      return false;
    }
  }

  async function registerBiometric() {
    if (!state.user) return;
    try {
      const cred = await navigator.credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { name: 'GymSync', id: location.hostname },
          user: {
            id: new TextEncoder().encode(String(state.user.id)).slice(0, 64),
            name: state.user.phone || 'socio@gymsync',
            displayName: `${state.user.first_name || ''} ${state.user.last_name || ''}`.trim() || 'Socio GymSync',
          },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'preferred',
          },
          timeout: 60000,
          attestation: 'none',
        },
      });
      if (!cred) throw new Error('No se creó la credencial');
      localStorage.setItem(CRED_KEY, b64(cred.rawId));
      localStorage.setItem(BIO_SESSION_KEY, JSON.stringify({ token: state.token, user: state.user }));
      toast('Acceso biométrico activado');
      render();
    } catch (e) {
      toast('No se pudo activar la biometría: ' + (e.message || 'cancelado'));
    }
  }

  async function loginWithBiometric() {
    const id = localStorage.getItem(CRED_KEY);
    const raw = localStorage.getItem(BIO_SESSION_KEY);
    if (!id || !raw) {
      toast('Primero activa la huella desde tu perfil');
      return;
    }
    let saved;
    try {
      saved = JSON.parse(raw);
    } catch {
      saved = null;
    }
    if (!saved || !saved.token || !saved.user) {
      toast('No hay una sesión guardada para la huella');
      return;
    }
    try {
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [{ type: 'public-key', id: unb64(id) }],
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (!assertion) throw new Error('No verificado');
      state.token = saved.token;
      state.user = saved.user;
      state.locked = false;
      saveSession();
      await refresh();
      render();
    } catch (e) {
      toast('No se pudo verificar la biometría');
    }
  }

  async function unlockWithBiometric() {
    const id = localStorage.getItem(CRED_KEY);
    if (!id) return;
    try {
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          allowCredentials: [{ type: 'public-key', id: unb64(id) }],
          userVerification: 'required',
          timeout: 60000,
        },
      });
      if (!assertion) throw new Error('No verificado');
      state.locked = false;
      await refresh();
      render();
    } catch (e) {
      toast('No se pudo verificar la biometría');
    }
  }

  // ── Datos ─────────────────────────────────────────────────────
  function demoData() {
    return {
      aforo: 37,
      membership: { status: 'ACTIVE', end_date: new Date(Date.now() + 14 * 864e5).toISOString() },
      plan: { name: 'Mensual Full', price: 45 },
      routines: [
        { id: 'r1', name: 'Fuerza — Tren inferior', description: 'Sentadilla, prensa, peso muerto', difficulty: 'INTERMEDIATE', duration_weeks: 4 },
        { id: 'r2', name: 'Full body express', description: 'Circuito de 30 minutos', difficulty: 'BEGINNER', duration_weeks: 3 },
      ],
      products: [
        { id: 'p1', name: 'Whey Protein 2lb', price: 32, stock: 8, category: 'SUPPLEMENT' },
        { id: 'p2', name: 'Camiseta GymSync', price: 18, stock: 12, category: 'CLOTHING' },
        { id: 'p3', name: 'Shaker 600ml', price: 9, stock: 3, category: 'ACCESSORY' },
      ],
    };
  }

  function cacheData() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(state.data));
    } catch {
      /* cuota llena */
    }
  }

  function loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  async function refresh() {
    if (!state.user) return;
    if (isDemo()) {
      state.data = demoData();
      state.offline = false;
      return;
    }
    try {
      const uid = encodeURIComponent(state.user.id);
      const gym = encodeURIComponent(state.user.gym_id || '');
      const [memberships, plans, routines, assignments, products, aforo, bankAccounts, myPayments, logs] = await Promise.all([
        api(`/members/memberships/user/${uid}`),
        api(`/members/plans?gym_id=${gym}`),
        api(`/routines/routines?gym_id=${gym}`),
        api(`/routines/routines/my?user_id=${uid}`).catch(() => ({ routine_ids: [] })),
        api(`/marketplace/products?gym_id=${gym}`),
        api('/access/aforo').catch(() => ({ aforo: null })),
        api(`/finance/bank-accounts?gym_id=${gym}`).catch(() => ({ bank_accounts: [] })),
        api(`/finance/payments/my?user_id=${uid}&gym_id=${gym}`).catch(() => ({ payments: [] })),
        api(`/routines/logs/my?user_id=${uid}`).catch(() => ({ logs: [] })),
      ]);

      const list = memberships.memberships || [];
      const membership = list.find((m) => m.status === 'ACTIVE') || list[0] || null;
      const plan = membership ? (plans.plans || []).find((p) => p.id === membership.plan_id) || null : null;

      const ids = assignments.routine_ids || [];
      const allRoutines = routines.routines || [];
      const assignedRoutines = assignments.routines || [];
      const mine = assignedRoutines.length ? assignedRoutines : (ids.length ? allRoutines.filter((r) => ids.includes(r.id)) : []);

      state.plans = plans.plans || [];
      state.bankAccounts = bankAccounts.bank_accounts || [];
      state.myPayments = myPayments.payments || [];
      state.logs = logs.logs || [];
      state.data = {
        membership,
        plan,
        routines: mine.length ? mine : allRoutines,
        allRoutines,
        products: products.products || [],
        aforo: aforo.aforo ?? null,
      };
      state.offline = false;
      cacheData();
    } catch (e) {
      if (e.status === 401) {
        clearSession();
        localStorage.removeItem(BIO_SESSION_KEY);
        state.locked = false;
        render();
        toast('La sesión expiró, ingresá de nuevo');
        return;
      }
      state.offline = true;
      const cached = loadCache();
      if (cached) state.data = cached;
    }
  }

  // -- Login ------------------------------------------------
  const LAST_USER_KEY = 'gymsync-last-user';
  let loginMethod = null;

  function lastAccount() {
    try {
      return JSON.parse(localStorage.getItem(LAST_USER_KEY) || 'null');
    } catch {
      return null;
    }
  }

  function saveLastAccount(phone, user) {
    const name = `${user?.first_name || ''} ${user?.last_name || ''}`.trim();
    try {
      localStorage.setItem(LAST_USER_KEY, JSON.stringify({ phone, name }));
    } catch {
      /* almacenamiento lleno */
    }
  }

  function maskPhone(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length < 4) return esc(phone || '');
    return `•••• ${digits.slice(-4)}`;
  }

  function methodOption(id, icon, title, subtitle, tone, label) {
    return `
      <button class="method" type="button" data-method="${id}" aria-label="${esc(label || title)}">
        <span class="method-ico ${tone}"><span data-icon="${icon}"></span></span>
        <span class="method-copy">
          <strong>${title}</strong>
          <small>${subtitle}</small>
        </span>
      </button>`;
  }

  async function demoLogin() {
    loginMethod = null;
    state.token = 'demo-session';
    state.user = {
      id: 'demo-member',
      first_name: 'Ana',
      last_name: 'Torres',
      phone: '+593999000002',
      role_id: 4,
      gym_id: '001',
    };
    saveSession();
    await refresh();
    render();
    toast('Modo demo: datos de ejemplo');
  }

  async function authenticate(phone, pin, btn) {
    if (btn) {
      btn.disabled = true;
      btn.classList.add('loading');
    }
    try {
      const data = await api('/auth/login-pin', {
        method: 'POST',
        auth: false,
        body: { phone, pin },
      });
      state.token = data.token;
      state.user = data.user;
      state.locked = false;
      saveSession();
      saveLastAccount(phone, data.user);

      // El acceso rápido con huella solo se conserva para la misma cuenta.
      const bioRaw = localStorage.getItem(BIO_SESSION_KEY);
      if (bioRaw) {
        try {
          const bio = JSON.parse(bioRaw);
          if (bio?.user?.id && bio.user.id !== data.user.id) {
            localStorage.removeItem(BIO_SESSION_KEY);
            localStorage.removeItem(CRED_KEY);
          }
        } catch {
          localStorage.removeItem(BIO_SESSION_KEY);
        }
      }
      if (localStorage.getItem(CRED_KEY)) {
        localStorage.setItem(BIO_SESSION_KEY, JSON.stringify({ token: data.token, user: data.user }));
      }

      loginMethod = null;
      await refresh();
      render();
      toast(`Hola, ${data.user.first_name || 'socio'}`);
      return true;
    } catch (e) {
      toast(e.message || 'No se pudo iniciar sesión');
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('loading');
      }
      return false;
    }
  }

  function wirePinBoxes(pinBoxes, onSubmit) {
    pinBoxes.forEach((box, index) => {
      box.addEventListener('input', () => {
        box.value = box.value.replace(/\D/g, '').slice(0, 1);
        box.classList.toggle('filled', !!box.value);
        if (box.value && index < pinBoxes.length - 1) pinBoxes[index + 1].focus();
      });
      box.addEventListener('keydown', (event) => {
        if (event.key === 'Backspace' && !box.value && index > 0) {
          pinBoxes[index - 1].focus();
        }
        if (event.key === 'ArrowLeft' && index > 0) pinBoxes[index - 1].focus();
        if (event.key === 'ArrowRight' && index < pinBoxes.length - 1) pinBoxes[index + 1].focus();
        if (event.key === 'Enter') onSubmit();
      });
      box.addEventListener('paste', (event) => {
        event.preventDefault();
        const digits = (event.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 4);
        digits.split('').forEach((digit, offset) => {
          const target = pinBoxes[index + offset];
          if (target) {
            target.value = digit;
            target.classList.add('filled');
          }
        });
        const next = Math.min(index + digits.length, pinBoxes.length - 1);
        pinBoxes[next].focus();
      });
    });
  }

  function renderLogin() {
    tabbar.hidden = true;
    if (!loginMethod) return renderLoginHome();
    return renderLoginMethod(loginMethod);
  }

  function loginMethodCard(id, icon, title, subtitle, tone, label) {
    return `
      <button class="login-method-card" type="button" data-method="${id}" aria-label="${esc(label || title)}">
        <span class="login-method-ico ${tone}"><span data-icon="${icon}"></span></span>
        <span class="login-method-label"><strong>${title}</strong><small>${subtitle}</small></span>
      </button>`;
  }

  function renderLoginHome() {
    viewEl.innerHTML = `
      <section class="bank login-home">
        <header class="bank-head login-home-head">
          <div class="login-brand">
            <img class="login-brand-logo" src="./logo-gymsync-dark.png" alt="GymSync" width="662" height="481" />
            <span class="login-brand-sub">App del socio</span>
          </div>
        </header>

        <div class="bank-sheet login-home-sheet">
          <div class="login-hero">
            <p class="login-context">
              <span class="login-context-ico" data-icon="shield-checkmark-outline"></span>
              <span>Accede de forma segura a tu cuenta GymSync.</span>
            </p>
          </div>

          <div class="login-methods-block">
            <div class="login-method-cards">
              ${loginMethodCard('password', 'person-outline', 'Usuario', 'y contraseña', 'tone-teal', 'Usuario y contraseña')}
              ${loginMethodCard('biometric', 'finger-print-outline', 'Huella', 'o Face ID', 'tone-moss', 'Huella o Face ID')}
              ${loginMethodCard('pin', 'keypad-outline', 'PIN', '4 dígitos', 'tone-coral', 'PIN de 4 dígitos')}
            </div>
          </div>

          <div class="login-secondary-actions">
            <button class="login-secondary-btn" id="demo-btn" type="button">
              <span class="login-secondary-ico" data-icon="sparkles-outline"></span>
              <span class="login-secondary-text">Explorar sin cuenta</span>
            </button>
            <button class="login-secondary-btn" id="help-btn" type="button">
              <span class="login-secondary-ico" data-icon="help-circle-outline"></span>
              <span class="login-secondary-text">Ayuda y soporte</span>
            </button>
          </div>

          <div class="login-bottom-meta">
            <button class="login-text-link" id="login-help-link" type="button">¿Necesitas ayuda para ingresar?</button>
            <p class="login-meta-row"><span>Versión 1.0.0</span><span class="login-meta-dot" aria-hidden="true"></span><span>Acceso seguro</span></p>
          </div>
        </div>
      </section>
    `;

    hydrateIcons(viewEl);

    viewEl.querySelectorAll('[data-method]').forEach((btn) =>
      btn.addEventListener('click', () => {
        loginMethod = btn.dataset.method;
        render();
      })
    );

    viewEl.querySelector('#demo-btn').addEventListener('click', demoLogin);

    viewEl.querySelector('#help-btn').addEventListener('click', () => {
      toast('Para ayuda, acércate a recepción o escribe al WhatsApp de tu gimnasio.');
    });
    viewEl.querySelector('#login-help-link')?.addEventListener('click', () => {
      toast('Para ayuda, acércate a recepción o escribe al WhatsApp de tu gimnasio.');
    });
  }

  function renderLoginMethod(method) {
    const account = lastAccount();
    const remembered = account && account.phone ? account : null;
    const hasCred = !!localStorage.getItem(CRED_KEY);
    const bioReady = hasCred && !!localStorage.getItem(BIO_SESSION_KEY);

    const meta = {
      password: {
        title: 'Usuario y contraseña',
        subtitle: 'Ingresa con el celular de tu cuenta y tu clave GymSync.',
      },
      biometric: {
        title: 'Huella / Face ID',
        subtitle: bioReady
          ? 'Confirma tu identidad con la biometría de este dispositivo.'
          : 'Activa la biometría después de tu primer ingreso.',
      },
      pin: {
        title: 'PIN de 4 dígitos',
        subtitle: remembered
          ? 'Ingresa tu clave para volver a tu cuenta.'
          : 'Ingresa tu celular y tu PIN de 4 dígitos.',
      },
    }[method];

    if (!meta) {
      loginMethod = null;
      return renderLoginHome();
    }

    let body = '';

    if (method === 'password') {
      body = `
        <form class="bank-form" id="password-form" novalidate>
          <div class="field">
            <label for="login-user">Usuario</label>
            <div class="input-wrap">
              <span data-icon="person-outline"></span>
              <input id="login-user" type="text" inputmode="tel" autocomplete="username" placeholder="Número de celular" value="${esc(remembered?.phone || '')}" />
            </div>
          </div>

          <div class="field">
            <label for="login-pass">Contraseña</label>
            <div class="input-wrap">
              <span data-icon="lock-closed-outline"></span>
              <input id="login-pass" class="has-action" type="password" inputmode="numeric" maxlength="4" autocomplete="current-password" placeholder="Tu clave de 4 dígitos" />
              <button class="input-action" id="toggle-pass" type="button" aria-label="Mostrar contraseña">
                <span data-icon="eye-outline"></span>
              </button>
            </div>
          </div>

          <p class="bank-note">
            <span data-icon="information-circle-outline"></span>
            <span>Tu clave GymSync son los 4 dígitos que te entregó el gimnasio.</span>
          </p>

          <button class="btn block" id="password-submit" type="submit">
            <span>Ingresar</span>
            <span data-icon="arrow-forward"></span>
          </button>
          <button class="bank-link" id="password-demo" type="button">Probar con la cuenta demo</button>
        </form>
      `;
    }

    if (method === 'pin') {
      body = `
        <form class="bank-form" id="pin-form" novalidate>
          ${
            remembered
              ? `<div class="bank-account">
                  <span class="bank-account-ico"><span data-icon="person"></span></span>
                  <span class="bank-account-copy">
                    <strong>${esc(remembered.name || 'Tu cuenta GymSync')}</strong>
                    <small>${maskPhone(remembered.phone)}</small>
                  </span>
                  <button class="bank-link sm" id="switch-account" type="button">Cambiar</button>
                </div>`
              : `<div class="field">
                  <label for="login-phone">Celular</label>
                  <div class="input-wrap">
                    <span data-icon="call-outline"></span>
                    <input id="login-phone" type="tel" inputmode="tel" maxlength="16" autocomplete="username" placeholder="+593 99 900 0002" />
                  </div>
                </div>`
          }

          <div class="field">
            <label id="pin-label">PIN de 4 dígitos</label>
            <div class="pin-row" id="pin-row" role="group" aria-labelledby="pin-label">
              ${[0, 1, 2, 3].map((i) => `<input class="pin-box" data-pin="${i}" type="password" inputmode="numeric" maxlength="1" autocomplete="${i === 0 ? 'current-password' : 'off'}" aria-label="Dígito ${i + 1}" />`).join('')}
            </div>
          </div>

          <p class="bank-note">
            <span data-icon="information-circle-outline"></span>
            <span>¿No recuerdas tu PIN? Solicítalo en recepción.</span>
          </p>

          <button class="btn block" id="pin-submit" type="submit">
            <span>Ingresar</span>
            <span data-icon="arrow-forward"></span>
          </button>
          <button class="bank-link" id="pin-demo" type="button">Probar con la cuenta demo</button>
        </form>
      `;
    }

    if (method === 'biometric') {
      body = `
        <div class="bio-stage">
          <span class="bio-ring ${bioReady ? '' : 'off'}"><span data-icon="finger-print-outline"></span></span>
          <h2>${bioReady ? 'Acceso con huella' : 'Activa tu huella'}</h2>
          <p>${
            bioReady
              ? 'Toca el sensor y confirma tu identidad. También puedes usar Face ID.'
              : 'Primero ingresa con tu usuario y contraseña. Después podrás activar la huella o Face ID desde tu perfil.'
          }</p>

          ${
            bioReady
              ? `<button class="btn block" id="bio-login" type="button">
                  <span data-icon="finger-print-outline"></span>
                  <span>Ingresar con huella</span>
                </button>`
              : `<button class="btn block" id="bio-password" type="button">
                  <span data-icon="person-outline"></span>
                  <span>Ingresar con usuario</span>
                </button>`
          }

          <button class="bank-link" id="bio-pin" type="button">Usar mi PIN de 4 dígitos</button>
        </div>
      `;
    }

    viewEl.innerHTML = `
      <section class="bank bank-detail">
        <header class="bank-head compact">
          <div class="bank-topbar">
            <button class="bank-back" id="bank-back" type="button" aria-label="Volver">
              <span data-icon="chevron-back"></span>
            </button>
            <span class="bank-topbar-title">GymSync</span>
            <span class="bank-topbar-lock"><span data-icon="shield-checkmark-outline"></span></span>
          </div>

          <div class="bank-welcome">
            <span class="bank-tag">Ingreso seguro</span>
            <h1>${meta.title}</h1>
            <p>${meta.subtitle}</p>
          </div>
        </header>

        <div class="bank-sheet">
          ${body}
          <p class="bank-foot">GymSync · Acceso seguro para socios</p>
        </div>
      </section>
    `;

    hydrateIcons(viewEl);

    viewEl.querySelector('#bank-back').addEventListener('click', () => {
      loginMethod = null;
      render();
    });

    if (method === 'password') {
      const form = viewEl.querySelector('#password-form');
      const userInput = viewEl.querySelector('#login-user');
      const passInput = viewEl.querySelector('#login-pass');
      const toggle = viewEl.querySelector('#toggle-pass');

      toggle.addEventListener('click', () => {
        const show = passInput.type === 'password';
        passInput.type = show ? 'text' : 'password';
        toggle.innerHTML = ico(show ? 'eye-off-outline' : 'eye-outline');
        toggle.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
      });

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        const user = userInput.value.trim();
        const pass = passInput.value.trim();
        if (!user) {
          toast('Ingresa tu usuario o celular');
          userInput.focus();
          return;
        }
        if (!/^\d{4}$/.test(pass)) {
          toast('La contraseña debe tener 4 dígitos');
          passInput.focus();
          return;
        }
        authenticate(user, pass, viewEl.querySelector('#password-submit'));
      });

      viewEl.querySelector('#password-demo').addEventListener('click', demoLogin);
    }

    if (method === 'pin') {
      const form = viewEl.querySelector('#pin-form');
      const phoneInput = viewEl.querySelector('#login-phone');
      const pinBoxes = Array.from(viewEl.querySelectorAll('[data-pin]'));
      const getPin = () => pinBoxes.map((box) => box.value).join('');
      const phoneValue = () => (phoneInput ? phoneInput.value.trim() : remembered?.phone || '');

      const submit = () => {
        const phone = phoneValue();
        const pin = getPin();
        if (!phone) {
          toast('Ingresa tu celular');
          phoneInput?.focus();
          return;
        }
        if (!/^\d{4}$/.test(pin)) {
          toast('Ingresa un PIN de 4 dígitos');
          const empty = pinBoxes.find((box) => !box.value);
          if (empty) empty.focus();
          return;
        }
        authenticate(phone, pin, viewEl.querySelector('#pin-submit'));
      };

      wirePinBoxes(pinBoxes, submit);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        submit();
      });

      viewEl.querySelector('#pin-demo').addEventListener('click', demoLogin);

      viewEl.querySelector('#switch-account')?.addEventListener('click', () => {
        loginMethod = 'password';
        render();
      });
    }

    if (method === 'biometric') {
      viewEl.querySelector('#bio-login')?.addEventListener('click', loginWithBiometric);
      viewEl.querySelector('#bio-password')?.addEventListener('click', () => {
        loginMethod = 'password';
        render();
      });
      viewEl.querySelector('#bio-pin').addEventListener('click', () => {
        loginMethod = 'pin';
        render();
      });
    }

    hydrateIcons(viewEl);
  }

  // —— Bloqueo ———————————————————————————————————————————————
  function renderLock() {
    tabbar.hidden = true;
    const name = state.user?.first_name || 'Hola';
    viewEl.innerHTML = `
      <section class="auth compact">
        <div class="auth-hero">
          <span class="auth-grid" aria-hidden="true"></span>
          <span class="orb orb-a" aria-hidden="true"></span>

          <div class="auth-brand">
            <span class="logo">GS</span>
            <div>
              <strong>GymSync</strong>
              <small>App del socio</small>
            </div>
          </div>

          <div class="auth-copy">
            <span class="eyebrow">
              <span data-icon="shield-checkmark-outline"></span>
              Sesión protegida
            </span>
            <h1>Hola, ${esc(name)}</h1>
            <p>Confirma tu identidad para volver a tu entrenamiento.</p>
          </div>
        </div>

        <div class="auth-sheet">
          <div class="sheet-handle" aria-hidden="true"></div>
          <span class="lock-ico"><span data-icon="finger-print-outline"></span></span>
          <h2 style="text-align:center">Desbloquea tu app</h2>
          <p class="sub" style="text-align:center">Usa huella o Face ID. También puedes volver a ingresar tu PIN.</p>

          <button class="btn block" id="unlock-btn" type="button">
            <span data-icon="finger-print-outline"></span>
            <span>Desbloquear ahora</span>
          </button>
          <button class="btn ghost block" id="pin-btn" type="button">
            <span data-icon="keypad-outline"></span>
            <span>Usar mi PIN</span>
          </button>

          <p class="foot">Sesión guardada en este dispositivo.</p>
        </div>
      </section>
    `;

    hydrateIcons(viewEl);
    viewEl.querySelector('#unlock-btn').addEventListener('click', unlockWithBiometric);
    viewEl.querySelector('#pin-btn').addEventListener('click', () => {
      clearSession();
      state.locked = false;
      render();
    });
  }

  function membershipBadge(status) {
    const map = {
      ACTIVE: ['ok', 'Activa'],
      EXPIRED: ['bad', 'Vencida'],
      OVERDUE: ['warn', 'En mora'],
      FROZEN: ['info', 'Congelada'],
      CANCELLED: ['bad', 'Cancelada'],
    };
    const [cls, label] = map[status] || ['warn', 'Sin membresía'];
    return `<span class="badge ${cls}">${label}</span>`;
  }

  function renderPass() {
    return `
      <div class="pass card">
        <div class="pass-head">
          <div>
            <small>Pase de acceso</small>
            <strong>Tu QR personal</strong>
          </div>
          ${membershipBadge(state.data.membership?.status)}
        </div>
        <div class="qr" id="qr-box"></div>
        <p class="hint">Presenta este código en recepción para ingresar.</p>
        <p class="member">${esc(`${state.user?.first_name || ''} ${state.user?.last_name || ''}`.trim())}</p>
      </div>
    `;
  }

  function drawQr() {
    const box = viewEl.querySelector('#qr-box');
    if (!box) return;
    const uid = state.user?.id || '';
    const gym = state.user?.gym_id || '';
    const payload = `gymsync://access?user_id=${encodeURIComponent(uid)}&gym_id=${encodeURIComponent(gym)}`;
    try {
      const qr = qrcode(0, 'M');
      qr.addData(payload);
      qr.make();
      box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 1 });
    } catch {
      box.textContent = 'QR no disponible';
    }
  }

  // —— Inicio ————————————————————————————————————————————————
  function renderHome() {
    const { membership, plan, routines, products, aforo } = state.data;
    const today = new Date().toLocaleDateString('es-EC', { weekday: 'long', day: 'numeric', month: 'long' });
    const firstName = state.user?.first_name || 'socio';

    viewEl.innerHTML = `
      <div class="home-hero">
        <div class="home-top">
          <button class="avatar avatar-btn" id="profile-avatar-btn" type="button" aria-label="Ver perfil">
            ${esc(initials(state.user))}
          </button>
          <div class="hello">
            <small>${esc(today)}</small>
            <strong>Hola, ${esc(firstName)}</strong>
          </div>
          <button class="icon-btn" id="refresh-btn" type="button" aria-label="Actualizar datos">
            <span data-icon="refresh-outline"></span>
          </button>
        </div>

        <div class="hero-status">
          ${membershipBadge(membership?.status)}
          <span class="hero-meta">${plan ? esc(plan.name) : 'Sin plan activo'}${membership?.end_date ? ` · vence ${esc(fmtDate(membership.end_date))}` : ''}</span>
        </div>

        <div class="hero-stats">
          <div><small>Aforo hoy</small><strong>${aforo ?? '—'}</strong></div>
          <div><small>Rutinas</small><strong>${routines.length}</strong></div>
          <div><small>Tienda</small><strong>${products.length}</strong></div>
        </div>
      </div>

      ${state.offline ? `
      <div class="notice">
        <span data-icon="cloud-offline-outline"></span>
        <span>Sin conexión. Mostrando la última información guardada en tu celular.</span>
      </div>` : ''}

      ${renderPass()}

      <div class="grid2">
        <button class="mini" data-goto="routines" type="button">
          <span class="mini-ico"><span data-icon="barbell-outline"></span></span>
          <small>Tu rutina</small>
          <strong>${esc(routines[0]?.name || 'Sin asignar')}</strong>
        </button>
        <button class="mini" data-goto="shop" type="button">
          <span class="mini-ico coral"><span data-icon="bag-handle-outline"></span></span>
          <small>Tienda</small>
          <strong>${products.length} productos</strong>
        </button>
        <button class="mini" data-goto="profile" type="button">
          <span class="mini-ico wheat"><span data-icon="ribbon-outline"></span></span>
          <small>Tu plan</small>
          <strong>${esc(plan?.name || 'Sin plan')}</strong>
        </button>
        <div class="mini" style="cursor:default">
          <span class="mini-ico moss"><span data-icon="pulse-outline"></span></span>
          <small>Aforo ahora</small>
          <strong>${aforo ?? '—'} personas</strong>
        </div>
      </div>

      <div class="card">
        <h2>Estado de tu membresía</h2>
        <div class="kv"><span>Estado</span><strong>${membershipBadge(membership?.status)}</strong></div>
        <div class="kv"><span>Plan</span><strong>${esc(plan?.name || '—')}</strong></div>
        <div class="kv"><span>Vence</span><strong>${membership ? esc(fmtDate(membership.end_date)) : '—'}</strong></div>
      </div>

      <div class="card">
        <h2>Cómo funciona tu pase</h2>
        <div class="list-item">
          <div class="bullet"><span data-icon="qr-code-outline"></span></div>
          <div class="body">
            <strong>Un QR, un ingreso</strong>
            <p>Presenta tu pase en recepción. El equipo valida tu membresía al instante.</p>
          </div>
        </div>
        <div class="list-item">
          <div class="bullet moss"><span data-icon="cloud-offline-outline"></span></div>
          <div class="body">
            <strong>Funciona sin conexión</strong>
            <p>Tu pase, rutinas y membresía quedan guardados en el celular.</p>
          </div>
        </div>
      </div>
    `;

    hydrateIcons(viewEl);
    drawQr();
    viewEl.querySelector('#refresh-btn').addEventListener('click', async () => {
      await refresh();
      render();
      toast('Datos actualizados');
    });
    viewEl.querySelector('#profile-avatar-btn')?.addEventListener('click', () => go('profile'));
    viewEl.querySelectorAll('[data-goto]').forEach((el) =>
      el.addEventListener('click', () => go(el.dataset.goto))
    );
  }

  // -- Rutinas -----------------------------------------------
  function routineIntensity(diff) {
    if (diff === 'ADVANCED') return 5;
    if (diff === 'INTERMEDIATE') return 3;
    return 2;
  }
  function routineMuscle(name) {
    const n = String(name || '').toLowerCase();
    if (/(pecho|press banca|push)/.test(n)) return 'Pecho';
    if (/(espalda|remo|jalón|jalon|domin)/.test(n)) return 'Espalda';
    if (/(pierna|sentadilla|prensa|cuádr|cuadr|glúte|glute|femoral)/.test(n)) return 'Piernas';
    if (/(hombro|militar|lateral)/.test(n)) return 'Hombros';
    if (/(bíceps|biceps|curl)/.test(n)) return 'Bíceps';
    if (/(tríceps|triceps|extensión|extension)/.test(n)) return 'Tríceps';
    if (/(abd|core|plancha)/.test(n)) return 'Core';
    if (/(cardio|correr|bici)/.test(n)) return 'Cardio';
    return 'General';
  }
  function routineActivation(r, i) {
    const base = r.difficulty === 'ADVANCED' ? 72 : r.difficulty === 'INTERMEDIATE' ? 48 : 28;
    return Math.min(95, base + (i * 7));
  }
  function svgData(svg) {
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg.trim());
  }
  const SVG_ICONS = {
    squat: svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="18" fill="#EFF5FF"/>
      <circle cx="48" cy="20" r="7" fill="#334155"/>
      <path d="M40 30h16l6 16-8 4 4 18-6 10-4-14-4 14-6-10 4-18-8-4 6-16Z" fill="#60A5FA"/>
      <path d="M36 46 26 56l4 4 10-8-4-6Z" fill="#2563EB"/>
      <path d="M60 46l10 10-4 4-10-8 4-6Z" fill="#2563EB"/>
      <path d="M24 74h48" stroke="#94A3B8" stroke-width="4" stroke-linecap="round"/>
    </svg>`),
    cable: svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="18" fill="#EFF5FF"/>
      <circle cx="48" cy="18" r="7" fill="#334155"/>
      <path d="M41 28h14l5 14-6 5v13l-6 4-6-4V47l-6-5 5-14Z" fill="#60A5FA"/>
      <path d="M34 42 18 34" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
      <path d="M62 42l16-8" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
      <path d="M18 30v36M78 30v36" stroke="#94A3B8" stroke-width="4" stroke-linecap="round"/>
      <path d="M42 60l-8 18M54 60l8 18" stroke="#334155" stroke-width="4" stroke-linecap="round"/>
    </svg>`),
    bench: svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="18" fill="#EFF5FF"/>
      <path d="M18 56h60" stroke="#94A3B8" stroke-width="5" stroke-linecap="round"/>
      <path d="M28 56v16M68 56v16" stroke="#94A3B8" stroke-width="4" stroke-linecap="round"/>
      <circle cx="48" cy="44" r="6" fill="#334155"/>
      <path d="M38 50h20l4 6H34l4-6Z" fill="#60A5FA"/>
      <path d="M24 34h48" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
      <path d="M24 28v12M72 28v12" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
    </svg>`),
    deadlift: svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="18" fill="#EFF5FF"/>
      <circle cx="50" cy="18" r="7" fill="#334155"/>
      <path d="M43 28h14l4 18-5 8 2 20h-6l-2-16-2 16h-6l2-20-5-8 4-18Z" fill="#60A5FA"/>
      <path d="M28 66h40" stroke="#2563EB" stroke-width="5" stroke-linecap="round"/>
      <path d="M28 60v12M68 60v12" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
    </svg>`),
    generic: svgData(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
      <rect width="96" height="96" rx="18" fill="#EFF5FF"/>
      <circle cx="48" cy="22" r="7" fill="#334155"/>
      <path d="M40 32h16l5 16-7 5v12l-6 3-6-3V53l-7-5 5-16Z" fill="#60A5FA"/>
      <path d="M34 48 24 42M62 48l10-6" stroke="#2563EB" stroke-width="4" stroke-linecap="round"/>
      <path d="M42 68l-6 12M54 68l6 12" stroke="#334155" stroke-width="4" stroke-linecap="round"/>
    </svg>`),
  };

  function routineImage(name) {
    const n = String(name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/(sentadilla|squat|prensa|zancada|lunge|leg press)/.test(n)) return SVG_ICONS.squat;
    if (/(apertura|polea|cable|crossover|fly|peck deck|pector|jalon|jalón|pulldown|remo|row)/.test(n)) return SVG_ICONS.cable;
    if (/(press banca|bench|pecho|push up|flexion)/.test(n)) return SVG_ICONS.bench;
    if (/(peso muerto|deadlift|hip thrust|glute|gluteo)/.test(n)) return SVG_ICONS.deadlift;
    if (/(curl|biceps|triceps|hombro|militar|shoulder|extension|dominada|plancha|abdominal)/.test(n)) return SVG_ICONS.generic;
    return SVG_ICONS.generic;
  }

  function routineThumb(letter, imgUrl) {
    const l = esc((letter || 'G').charAt(0).toUpperCase());
    const safe = esc(imgUrl || SVG_ICONS.generic);
    return `<div class="rt-thumb has-img"><img src="${safe}" alt="Ejercicio" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'"><span class="rt-thumb-fallback">${l}</span></div>`;
  }

  function renderRoutines() {
    const all = state.data.allRoutines || state.data.routines || [];
    const diff = state.routineDifficulty || 'BEGINNER';
    const labels = { BEGINNER: 'Principiante', INTERMEDIATE: 'Intermedio', ADVANCED: 'Avanzado' };
    const filtered = all.filter((r) => (r.difficulty || 'BEGINNER') === diff);
    const activeName = `Plan ${labels[diff]}`;
    const hero = filtered[0] || null;
    const rest = filtered.slice(1);
    const intensity = routineIntensity(diff);

    const renderItem = (r, i, heroMode) => {
      const weight = (r.target_weight_kg !== null && r.target_weight_kg !== undefined && r.target_weight_kg !== '') ? `${esc(r.target_weight_kg)} kg` : 'Peso corporal';
      const sets = esc(r.sets_count ?? r.sets ?? '-');
      const reps = esc(r.reps_count ?? r.reps ?? '-');
      const weeks = esc(r.duration_weeks ?? 4);
      const muscle = routineMuscle(`${r.name || ''} ${r.exercise || ''}`);
      const act = routineActivation(r, i);
      const blocks = Array.from({length:5}, (_,b) => `<i class="rt-lvl ${b < intensity ? 'on' : ''}"></i>`).join('');
      const titleText = esc(r.exercise || r.name || 'Ejercicio');
      const subText = esc(r.name || 'Rutina');
      const img = routineImage(`${r.exercise || ''} ${r.name || ''}`);
      return `
        <article class="rt-item ${heroMode ? 'rt-item-hero' : ''}">
          ${routineThumb(r.exercise || r.name, img)}
          <div class="rt-mid">
            <div class="rt-level" aria-label="Intensidad">${blocks}<span class="rt-help" title="Guía">?</span></div>
            <strong class="rt-name">${titleText}</strong>
            <small class="rt-meta">${sets} series × ${reps} reps · ${weight} · ${weeks} sem</small>
            <p class="rt-ex"><span data-icon="barbell-outline"></span><span>${subText}</span></p>
          </div>
          <div class="rt-right">
            <span class="rt-muscle">${esc(muscle)}</span>
            <div class="rt-body">
              <svg viewBox="0 0 24 36" aria-hidden="true">
                <path d="M12 2c2 0 3.5 1.6 3.5 3.5S14 9 12 9 8.5 7.4 8.5 5.5 10 2 12 2Z" fill="#33445f"/>
                <path d="M8 10h8l2 6-2 2v8l-2 8h-1l-1-8-1 8h-1l-2-8v-8l-2-2 2-6Z" fill="#33445f"/>
                <path d="M8.5 11.5 7 17l1.8 1.5 1.7-5.5L8.5 11.5Z" fill="#F472B6"/>
                <path d="M15.5 11.5 17 17l-1.8 1.5-1.7-5.5 2-1.5Z" fill="#F472B6"/>
              </svg>
            </div>
            <span class="rt-act">v ${act}%</span>
          </div>
        </article>`;
    };

    viewEl.innerHTML = `
      <div class="routines-dark">
        <div class="rt-top">
          <div class="rt-brand">
            <span class="rt-brand-mark">⚡</span>
            <div>
              <small>GymSync</small>
              <strong>Rutinas</strong>
            </div>
          </div>
          <div class="rt-plan-pill">
            <span class="rt-plan-ico" data-icon="flash-outline"></span>
            <div>
              <small>Plan activo</small>
              <strong>${esc(activeName)}</strong>
            </div>
            <button class="rt-plan-btn" id="rt-plans" type="button">Planes</button>
          </div>
        </div>

        <div class="rt-hero-card">
          <div class="rt-hero-head">
            <div>
              <small class="rt-kicker">RUTINA ACTIVA</small>
              <h2>${esc(hero ? (hero.exercise || hero.name) : `Rutinas ${labels[diff]}`)}</h2>
              <p>${hero ? esc(hero.name || '') : (filtered.length ? `${filtered.length} ejercicio${filtered.length === 1 ? '' : 's'} · ${esc(labels[diff]).toLowerCase()}` : 'Selecciona una dificultad para ver tus rutinas')}</p>
            </div>
            <div class="rt-hero-actions">
              <button class="rt-icon-btn" type="button" id="rt-help" aria-label="Ayuda">?</button>
              <button class="rt-icon-btn" type="button" id="rt-filter" aria-label="Dificultad"><span data-icon="options-outline"></span></button>
            </div>
          </div>

          <div class="rt-diffs" id="rt-diffs">
            ${['BEGINNER','INTERMEDIATE','ADVANCED'].map((d) => `
              <button class="rt-diff ${diff === d ? 'active' : ''}" data-diff="${d}" type="button">${labels[d]}</button>
            `).join('')}
          </div>

          ${hero ? renderItem(hero, 0, true) : `
            <div class="rt-empty">
              <strong>Sin rutinas para esta dificultad</strong>
              <span>No hay rutinas registradas en ${esc(labels[diff]).toLowerCase()}.</span>
            </div>`}
        </div>

        ${rest.length ? `
          <div class="rt-next-head">
            <span>Siguientes ejercicios</span>
            <small>${rest.length} más</small>
          </div>
          <div class="rt-list">
            ${rest.map((r, idx) => renderItem(r, idx + 1, false)).join('')}
          </div>` : ''}

        <div class="rt-start-wrap">
          <button class="rt-start" id="rt-start" type="button">
            <span data-icon="flash"></span>
            <span>Comenzar</span>
          </button>
        </div>
      </div>
    `;

    hydrateIcons(viewEl);

    viewEl.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.routineDifficulty = btn.dataset.diff;
        renderRoutines();
      });
    });
    viewEl.querySelector('#rt-plans')?.addEventListener('click', () => {
      viewEl.querySelector('#rt-diffs')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    viewEl.querySelector('#rt-filter')?.addEventListener('click', () => {
      viewEl.querySelector('#rt-diffs')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    viewEl.querySelector('#rt-help')?.addEventListener('click', () => {
      toast('Selecciona la dificultad y revisa series, reps y peso de cada ejercicio.');
    });
    viewEl.querySelector('#rt-ai')?.addEventListener('click', () => {
      toast('Sugerencia: mantén técnica controlada y sube peso progresivamente.');
    });
    viewEl.querySelector('#rt-start')?.addEventListener('click', () => {
      if (!filtered.length) { toast('No hay rutinas en esta dificultad'); return; }
      toast(`Rutina ${labels[diff]} lista. ¡Buen entrenamiento!`);
    });
  }

  // -- Tienda ------------------------------------------------
  function cartCount() {
    return Object.values(state.cart).reduce((a, b) => a + (Number(b) || 0), 0);
  }
  function cartDistinct() {
    return Object.entries(state.cart).filter(([, q]) => Number(q) > 0).length;
  }
  function cartItems() {
    const products = state.data.products || [];
    return Object.entries(state.cart)
      .map(([id, qty]) => ({ product: products.find((p) => p.id === id), qty: Number(qty) || 0 }))
      .filter((x) => x.product && x.qty > 0);
  }
  function setCartQty(productId, qty) {
    const p = (state.data.products || []).find((x) => x.id === productId);
    const max = Math.max(0, Number(p?.stock || 0));
    const next = Math.max(0, Math.min(max, Math.floor(Number(qty) || 0)));
    if (next <= 0) delete state.cart[productId];
    else state.cart[productId] = next;
  }

  function openShopCheckout(items) {
    const valid = (items || []).filter((x) => x.product && x.qty > 0);
    if (!valid.length) return toast('Selecciona al menos un producto');
    state.shopModal = {
      items: valid.map((x) => ({ product: x.product, qty: x.qty })),
      receipt_url: '',
      receiptName: '',
      bank_account_id: state.bankAccounts[0]?.id || '',
      notes: '',
      step: 'checkout',
      tokens: [],
      submitting: false,
    };
    render();
  }

  function closeShopModal() {
    state.shopModal = null;
    render();
  }

  async function submitShopCheckout() {
    const m = state.shopModal;
    if (!m || m.submitting) return;
    if (!m.bank_account_id) return toast('Selecciona una cuenta bancaria');
    if (!m.receipt_url) return toast('Sube la foto del comprobante');
    if (isDemo()) {
      m.tokens = m.items.map(() => String(Math.floor(1000 + Math.random() * 9000)));
      m.step = 'done';
      state.lastOrder = m.tokens.join(', ');
      m.items.forEach((it) => { delete state.cart[it.product.id]; });
      render();
      toast('Pedido demo generado');
      return;
    }
    m.submitting = true;
    render();
    try {
      const tokens = [];
      let total = 0;
      const names = [];
      for (const it of m.items) {
        const data = await api('/marketplace/orders', {
          method: 'POST',
          body: { gym_id: state.user.gym_id, user_id: state.user.id, product_id: it.product.id, quantity: it.qty },
        });
        const token = data.order?.token || data.order?.pickup_token || '';
        if (token) tokens.push(token);
        total += Number(it.product.price || 0) * it.qty;
        names.push(`${it.product.name} x${it.qty}`);
      }
      try {
        await api('/finance/payments', {
          method: 'POST',
          body: {
            user_id: state.user.id,
            gym_id: state.user.gym_id,
            amount: total,
            method: 'TRANSFER',
            bank_account_id: m.bank_account_id,
            receipt_url: m.receipt_url,
            notes: `Compra tienda: ${names.join(', ')}. PIN: ${tokens.join(', ')}`.slice(0, 240),
          },
        });
      } catch (e) {
        console.warn('pago tienda no registrado', e);
        toast('Pedido creado, pero no se pudo registrar el comprobante');
      }

      m.tokens = tokens;
      m.step = 'done';
      state.lastOrder = tokens.join(', ');
      m.items.forEach((it) => { delete state.cart[it.product.id]; });
      await refresh();
      render();
      toast('Compra registrada');
    } catch (e) {
      m.submitting = false;
      render();
      toast(e.message || 'No se pudo completar la compra');
    }
  }

  function renderShop() {
    const products = state.data.products || [];
    const totalCount = cartCount();
    const distinct = cartDistinct();
    const m = state.shopModal;

    viewEl.innerHTML = `
      <div class="section-head shop-head">
        <div>
          <span class="eyebrow"><span data-icon="storefront-outline"></span>Marketplace</span>
          <h2>Tienda del gym</h2>
          <div class="shop-subrow">
            <span class="count">${products.length} productos</span>
            ${distinct >= 2 ? `<button class="btn sm shop-buy-all" id="buy-cart-btn" type="button">COMPRAR</button>` : ''}
          </div>
        </div>
        <button class="cart-icon-btn" id="open-cart-btn" type="button" aria-label="Carrito">
          <span data-icon="cart-outline"></span>
          ${totalCount > 0 ? `<span class="cart-badge">${totalCount}</span>` : ''}
        </button>
      </div>

      ${state.lastOrder ? `
      <div class="card order-token">
        <span class="token-label"><span data-icon="checkmark-circle"></span>Pedido confirmado</span>
        <div class="token-code">${esc(state.lastOrder)}</div>
        <p>Retira tu pedido en mostrador mostrando este código.</p>
      </div>` : ''}

      <div class="card">
        ${products.length ? `<div class="product-grid">${products.map((p) => {
          const qty = Number(state.cart[p.id] || 0);
          return `
          <div class="product-card">
            <div class="product-photo">
              ${p.image_url
                ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy" />`
                : `<div class="product-photo-fallback"><span data-icon="bag-handle-outline"></span></div>`}
            </div>
            <div class="product-body">
              <strong>${esc(p.name)}</strong>
              <small>${p.stock > 0 ? `${esc(p.stock)} disponibles` : 'Sin stock'}</small>
              <div class="qty-row">
                <button class="qty-btn" data-qty-dec="${esc(p.id)}" type="button" ${p.stock > 0 ? '' : 'disabled'}>-</button>
                <span class="qty-val">${qty}</span>
                <button class="qty-btn" data-qty-inc="${esc(p.id)}" type="button" ${p.stock > 0 ? '' : 'disabled'}>+</button>
              </div>
              <div class="product-foot">
                <span class="price">${money(p.price)}</span>
                <button class="btn sm" data-buy="${esc(p.id)}" type="button" ${p.stock > 0 ? '' : 'disabled'}>Comprar</button>
              </div>
            </div>
          </div>`; }).join('')}</div>` : `
          <div class="empty">
            <strong>Tienda en preparación</strong>
            Muy pronto habrá suplementos y accesorios.
          </div>`}
      </div>

      ${m ? renderShopModal(m) : ''}
    `;

    hydrateIcons(viewEl);

    viewEl.querySelectorAll('[data-qty-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.qtyInc;
        setCartQty(id, Number(state.cart[id] || 0) + 1);
        renderShop();
      });
    });
    viewEl.querySelectorAll('[data-qty-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.qtyDec;
        setCartQty(id, Number(state.cart[id] || 0) - 1);
        renderShop();
      });
    });
    viewEl.querySelectorAll('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buy;
        const qty = Number(state.cart[id] || 0) || 1;
        const product = (state.data.products || []).find((p) => p.id === id);
        if (!product) return;
        openShopCheckout([{ product, qty }]);
      });
    });

    document.getElementById('open-cart-btn')?.addEventListener('click', () => {
      const items = cartItems();
      if (!items.length) return toast('Tu carrito está vacío');
      openShopCheckout(items);
    });
    document.getElementById('buy-cart-btn')?.addEventListener('click', () => {
      const items = cartItems();
      if (items.length < 2) return toast('Selecciona al menos 2 productos diferentes');
      openShopCheckout(items);
    });

    bindShopModal();
  }

  function renderShopModal(m) {
    const banks = state.bankAccounts || [];
    const total = m.items.reduce((sum, it) => sum + Number(it.product.price || 0) * it.qty, 0);
    const names = m.items.map((it) => `${esc(it.product.name)} x${it.qty}`).join(', ');

    if (m.step === 'done') {
      return `
      <div class="pay-modal-backdrop" id="shop-backdrop">
        <div class="pay-modal" role="dialog" aria-modal="true">
          <div class="pay-modal-head">
            <div>
              <h2>Compra registrada</h2>
              <p class="muted" style="margin:4px 0 0;color:var(--muted);font-size:12px;">Tu comprobante fue enviado. Retira en mostrador con tu PIN.</p>
            </div>
            <button class="btn ghost sm" id="close-shop-modal" type="button">Cerrar</button>
          </div>
          <div class="token-block">
            <span class="token-label">PIN / Código de retiro</span>
            <div class="token-code">${esc(m.tokens.join(' - ') || '—')}</div>
          </div>
          <div class="list-item"><div class="body"><strong>Productos</strong><p>${names}</p></div></div>
          <div class="list-item"><div class="body"><strong>Total</strong><p>${money(total)}</p></div></div>
          <div class="modal-actions-row">
            <button class="btn" id="close-shop-modal2" type="button">Listo</button>
          </div>
        </div>
      </div>`;
    }

    return `
      <div class="pay-modal-backdrop" id="shop-backdrop">
        <div class="pay-modal" role="dialog" aria-modal="true" aria-label="Confirmar compra">
          <div class="pay-modal-head">
            <div>
              <h2>Confirmar compra</h2>
              <p class="muted" style="margin:4px 0 0;color:var(--muted);font-size:12px;">Revisa el pedido, selecciona la cuenta y sube el comprobante.</p>
            </div>
            <button class="btn ghost sm" id="close-shop-modal" type="button">Cerrar</button>
          </div>

          <div class="checkout-items">
            ${m.items.map((it) => `
              <div class="checkout-item">
                <div class="body">
                  <strong>${esc(it.product.name)}</strong>
                  <p>Cantidad: ${it.qty} · ${money(it.product.price)} c/u</p>
                </div>
                <strong>${money(Number(it.product.price || 0) * it.qty)}</strong>
              </div>`).join('')}
            <div class="checkout-total"><span>Total</span><strong>${money(total)}</strong></div>
          </div>

          <label class="field-label" for="shop-bank">Cuenta bancaria</label>
          <select id="shop-bank" class="input">
            <option value="">Selecciona una cuenta</option>
            ${banks.map((b) => `<option value="${esc(b.id)}" ${m.bank_account_id === b.id ? 'selected' : ''}>${esc(b.bank_name)} - ${esc(b.account_number)} (${esc(accountTypeLabel(b.account_type))})</option>`).join('')}
          </select>
          ${!banks.length ? `<p class="photo-hint" style="color:#b45309;">No hay cuentas bancarias disponibles. Pide al administrador que registre una.</p>` : ''}

          <label class="field-label" for="shop-notes">Nota (opcional)</label>
          <input id="shop-notes" class="input" type="text" placeholder="Referencia de transferencia" value="${esc(m.notes || '')}" />

          <label class="field-label">Foto del comprobante</label>
          <div class="receipt-box ${m.receipt_url ? 'has-image' : ''}">
            ${m.receipt_url
              ? `<img src="${m.receipt_url}" alt="Comprobante" />`
              : `<div class="receipt-empty"><span data-icon="image-outline"></span><strong>Sin comprobante</strong><small>Formato 4:5 (1080 x 1350 px)</small></div>`}
          </div>
          <p class="photo-hint">Cualquier imagen se ajusta automáticamente a 4:5 (1080 x 1350 px).</p>
          <div class="photo-actions">
            <label class="btn ghost sm file-btn" for="shop-receipt">Subir foto</label>
            <input id="shop-receipt" type="file" accept="image/*" class="file-input" />
            ${m.receipt_url ? `<button class="btn danger sm" id="remove-shop-receipt" type="button">Quitar</button>` : ''}
          </div>
          ${m.receiptName ? `<small class="photo-name">${esc(m.receiptName)}</small>` : ''}

          <div class="modal-actions-row">
            <button class="btn ghost" id="cancel-shop" type="button">Cancelar</button>
            <button class="btn" id="confirm-shop" type="button" ${m.submitting ? 'disabled' : ''}>${m.submitting ? 'Procesando...' : 'Confirmar compra'}</button>
          </div>
        </div>
      </div>`;
  }

  function bindShopModal() {
    const m = state.shopModal;
    if (!m) return;
    document.getElementById('close-shop-modal')?.addEventListener('click', closeShopModal);
    document.getElementById('close-shop-modal2')?.addEventListener('click', closeShopModal);
    document.getElementById('cancel-shop')?.addEventListener('click', closeShopModal);
    document.getElementById('shop-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'shop-backdrop') closeShopModal();
    });
    if (m.step === 'done') return;

    document.getElementById('shop-bank')?.addEventListener('change', (e) => { m.bank_account_id = e.target.value; });
    document.getElementById('shop-notes')?.addEventListener('input', (e) => { m.notes = e.target.value; });
    document.getElementById('shop-receipt')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) { toast('Selecciona una imagen válida'); return; }
      try {
        m.receipt_url = await fitImageToPortrait(file, 1080, 1350);
        m.receiptName = file.name;
        render();
      } catch { toast('No se pudo procesar la imagen'); }
    });
    document.getElementById('remove-shop-receipt')?.addEventListener('click', () => { m.receipt_url = ''; m.receiptName = ''; render(); });
    document.getElementById('confirm-shop')?.addEventListener('click', submitShopCheckout);
  }

  // —— Perfil ————————————————————————————————————————————————
  function renderProfile() {
    const { membership, plan } = state.data;
    const hasBio = !!localStorage.getItem(CRED_KEY);
    const fullName = `${state.user?.first_name || ''} ${state.user?.last_name || ''}`.trim() || 'Socio GymSync';

    viewEl.innerHTML = `
      <div class="profile-hero">
        <div class="avatar">${esc(initials(state.user))}</div>
        <div class="hello">
          <small>Tu perfil</small>
          <strong>${esc(fullName)}</strong>
          <p>${esc(state.user?.phone || '')}</p>
        </div>
      </div>

      <div class="card">
        <h2>Membresía</h2>
        <div class="kv"><span>Estado</span><strong>${membershipBadge(membership?.status)}</strong></div>
        <div class="kv"><span>Plan</span><strong>${esc(plan?.name || '—')}</strong></div>
        <div class="kv"><span>Vence</span><strong>${membership ? esc(fmtDate(membership.end_date)) : '—'}</strong></div>
        <div class="kv"><span>Gym ID</span><strong>${esc(state.user?.gym_id || '—')}</strong></div>
      </div>

      <div class="card">
        <h2>Seguridad</h2>
        <div class="switch-row">
          <div class="switch-copy">
            <span data-icon="finger-print-outline"></span>
            <div>
              <strong>Acceso biométrico</strong>
              <small>${hasBio ? 'Huella o Face ID activado.' : 'Entra sin escribir tu PIN.'}</small>
            </div>
          </div>
          <button class="switch ${hasBio ? 'on' : ''}" id="bio-toggle" type="button" role="switch" aria-checked="${hasBio}"></button>
        </div>
        <div class="switch-row">
          <div class="switch-copy">
            <span data-icon="qr-code-outline"></span>
            <div>
              <strong>Pase QR personal</strong>
              <small>Disponible en la pestaña Inicio.</small>
            </div>
          </div>
          <span class="badge ok">Activo</span>
        </div>
      </div>

      <div class="card">
        <h2>Registrar progreso (bitácora)</h2>
        <p class="muted" style="margin:0 0 12px;color:var(--muted);font-size:12px;">Registra tu avance para seguir tu progreso.</p>
        <div class="field">
          <label for="log-ex">Ejercicio</label>
          <div class="input-wrap"><span data-icon="barbell-outline"></span><input id="log-ex" type="text" placeholder="Ej. Sentadilla" value="${esc(state.logForm.exercise || '')}" /></div>
        </div>
        <div class="form-row-2">
          <div class="field">
            <label for="log-sets">Series</label>
            <input id="log-sets" class="input" type="number" min="1" value="${esc(state.logForm.sets)}" />
          </div>
          <div class="field">
            <label for="log-reps">Reps</label>
            <input id="log-reps" class="input" type="number" min="1" value="${esc(state.logForm.reps)}" />
          </div>
        </div>
        <div class="field">
          <label for="log-weight">Peso (kg)</label>
          <input id="log-weight" class="input" type="number" min="0" step="0.5" placeholder="0" value="${esc(state.logForm.weight)}" />
        </div>
        <button class="btn block" id="save-log" type="button" style="margin-top:12px;">Registrar progreso</button>

        ${(state.logs || []).length ? `
          <div style="margin-top:14px;">
            <strong style="font-size:13px;color:#2f3d38;">Últimos registros</strong>
            ${(state.logs || []).slice(0,5).map((l) => `
              <div class="kv"><span>${esc(l.exercise || '-')}${l.weight ? ' · ' + esc(l.weight) + ' kg' : ''}</span><strong>${esc(l.sets || 0)}x${esc(l.reps || 0)}</strong></div>
            `).join('')}
          </div>` : ''}
      </div>

      <div class="card">
        <h2>Preferencias</h2>
        <div class="field">
          <label for="api-url">URL de la API</label>
          <div class="input-wrap">
            <span data-icon="settings-outline"></span>
            <input id="api-url" type="url" value="${esc(state.api)}" />
          </div>
        </div>
        <button class="btn ghost sm block" id="save-api" type="button" style="margin-top:12px">
          <span data-icon="checkmark-circle-outline"></span>
          <span>Guardar conexión</span>
        </button>
      </div>

      <button class="btn ghost block" id="install-btn" type="button" hidden>
        <span data-icon="download-outline"></span>
        <span>Instalar app en el celular</span>
      </button>
      <button class="btn danger block" id="logout-btn" type="button">
        <span data-icon="log-out-outline"></span>
        <span>Cerrar sesión</span>
      </button>
      <p class="version">GymSync Socio · v1.0</p>
    `;

    hydrateIcons(viewEl);

    viewEl.querySelector('#bio-toggle').addEventListener('click', async () => {
      if (localStorage.getItem(CRED_KEY)) {
        localStorage.removeItem(CRED_KEY);
        localStorage.removeItem(BIO_SESSION_KEY);
        toast('Biometría desactivada');
        render();
      } else {
        if (!(await biometricSupported())) {
          toast('Este dispositivo no soporta biometría');
          return;
        }
        await registerBiometric();
      }
    });

    viewEl.querySelector('#save-api').addEventListener('click', () => {
      const value = viewEl.querySelector('#api-url').value.trim() || DEFAULT_API;
      state.api = value;
      localStorage.setItem(API_KEY, value);
      toast('Conexión guardada');
    });

    const installBtn = viewEl.querySelector('#install-btn');
    if (state.installPrompt) {
      installBtn.hidden = false;
      installBtn.addEventListener('click', async () => {
        state.installPrompt.prompt();
        await state.installPrompt.userChoice;
        state.installPrompt = null;
        render();
      });
    }

    viewEl.querySelector('#save-log')?.addEventListener('click', async () => {
      const exercise = String(viewEl.querySelector('#log-ex')?.value || '').trim();
      const sets = Number(viewEl.querySelector('#log-sets')?.value || 0);
      const reps = Number(viewEl.querySelector('#log-reps')?.value || 0);
      const weight = Number(viewEl.querySelector('#log-weight')?.value || 0);
      if (!exercise) { toast('Escribe el ejercicio'); return; }
      if (!sets || sets < 1 || !reps || reps < 1) { toast('Series y reps deben ser mayores a 0'); return; }
      const btn = viewEl.querySelector('#save-log');
      if (btn) { btn.disabled = true; btn.textContent = 'Guardando...'; }
      try {
        await api('/routines/logs', {
          method: 'POST',
          body: { user_id: state.user.id, gym_id: state.user.gym_id, exercise, sets, reps, weight },
        });
        state.logForm = { exercise: '', sets: 3, reps: 12, weight: '' };
        const logs = await api(`/routines/logs/my?user_id=${encodeURIComponent(state.user.id)}`).catch(() => ({ logs: [] }));
        state.logs = logs.logs || [];
        toast('Progreso registrado');
        renderProfile();
      } catch (e) {
        toast(e.message || 'No se pudo registrar el progreso');
        if (btn) { btn.disabled = false; btn.textContent = 'Registrar progreso'; }
      }
    });

    viewEl.querySelector('#logout-btn').addEventListener('click', () => {
      clearSession();
      loginMethod = null;
      state.view = 'home';
      state.locked = false;
      render();
      toast('Sesión cerrada');
    });
  }

  // —— Router ————————————————————————————————————————————————
  function go(view) {
    state.view = view;
    render();
    viewEl.scrollTop = 0;
  }

  function updateTabs() {
    tabbar.querySelectorAll('.tab').forEach((tab) =>
      tab.classList.toggle('active', tab.dataset.view === state.view)
    );
  }

  // -- Pagos ------------------------------------------------
  function paymentStatusLabel(status) {
    const map = { PENDING: 'En espera', IN_REVIEW: 'En espera', APPROVED: 'Aprobado', REJECTED: 'Rechazado' };
    return map[status] || status || 'En espera';
  }
  function paymentStatusClass(status) {
    if (status === 'APPROVED') return 'ok';
    if (status === 'REJECTED') return 'bad';
    return 'warn';
  }
  function accountTypeLabel(t) {
    return t === 'CHECKING' ? 'Corriente' : 'Ahorros';
  }

  function openPayModal() {
    state.payModal = true;
    // prefill sensible defaults
    const pf = state.payForm;
    if (!pf.bank_account_id && state.bankAccounts[0]) pf.bank_account_id = state.bankAccounts[0].id;
    if (pf.concept === 'MEMBERSHIP' && !pf.plan_id && state.plans[0]) {
      pf.plan_id = state.plans[0].id;
      pf.amount = String(state.plans[0].price ?? '');
    }
    render();
  }
  function closePayModal() {
    state.payModal = false;
    render();
  }
  function resetPayForm() {
    state.payForm = { concept: 'MEMBERSHIP', plan_id: '', amount: '', bank_account_id: state.bankAccounts[0]?.id || '', notes: '', receipt_url: '', receiptName: '' };
  }

  function fitImageToPortrait(file, targetW, targetH) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('img'));
        img.onload = () => {
          const targetRatio = targetW / targetH;
          const srcRatio = img.width / img.height;
          let sx = 0, sy = 0, sw = img.width, sh = img.height;
          if (srcRatio > targetRatio) {
            sh = img.height; sw = Math.round(sh * targetRatio); sx = Math.round((img.width - sw) / 2);
          } else {
            sw = img.width; sh = Math.round(sw / targetRatio); sy = Math.round((img.height - sh) / 2);
          }
          const canvas = document.createElement('canvas');
          canvas.width = targetW; canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('ctx'));
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  async function submitPayment() {
    const pf = state.payForm;
    const gym = state.user?.gym_id;
    const uid = state.user?.id;
    if (!gym || !uid) return toast('Sesión inválida');
    if (!pf.amount || Number(pf.amount) <= 0) return toast('Ingresa un monto válido');
    if (!pf.receipt_url) return toast('Sube la foto del comprobante');
    if (!pf.bank_account_id) return toast('Selecciona una cuenta bancaria');
    try {
      await api('/finance/payments', {
        method: 'POST',
        body: {
          user_id: uid,
          gym_id: gym,
          plan_id: pf.concept === 'MEMBERSHIP' ? (pf.plan_id || null) : null,
          amount: Number(pf.amount),
          method: 'TRANSFER',
          bank_account_id: pf.bank_account_id,
          receipt_url: pf.receipt_url,
          notes: pf.concept === 'DAILY' ? ('Acceso diario. ' + (pf.notes || '')).trim() : (pf.notes || null),
        },
      });
      toast('Comprobante enviado');
      resetPayForm();
      state.payModal = false;
      await refresh();
      render();
    } catch (e) {
      toast(e.message || 'No se pudo enviar el pago');
    }
  }

  function renderPayments() {
    const banks = state.bankAccounts || [];
    const payments = state.myPayments || [];
    const plans = state.plans || [];
    const pf = state.payForm;

    viewEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="eyebrow"><span data-icon="card-outline"></span>Pagos</span>
          <h2>Membresías y acceso diario</h2>
        </div>
        <span class="count">${payments.length} registro${payments.length === 1 ? '' : 's'}</span>
      </div>

      <div class="card">
        <div class="card-head-row">
          <div>
            <h2>Cuentas bancarias</h2>
            <p class="muted" style="margin:4px 0 0;color:var(--muted);font-size:12px;">Realiza la transferencia y sube tu comprobante.</p>
          </div>
        </div>
        ${banks.length ? banks.map((b) => `
          <div class="list-item bank-item">
            <div class="bullet moss"><span data-icon="business-outline"></span></div>
            <div class="body">
              <strong>${esc(b.bank_name)}</strong>
              <p>${esc(accountTypeLabel(b.account_type))} · Nro. ${esc(b.account_number)}</p>
              <p>Titular: ${esc(b.account_holder)}${b.id_number ? ' · CI/RUC: ' + esc(b.id_number) : ''}</p>
            </div>
          </div>`).join('') : `
          <div class="empty">
            <strong>Sin cuentas registradas</strong>
            El gimnasio aún no ha publicado cuentas bancarias.
          </div>`}
        <div style="margin-top:14px;">
          <button class="btn" id="open-pay-modal" type="button"><span data-icon="cloud-upload-outline"></span> Subir foto</button>
        </div>
      </div>

      <div class="card">
        <h2>Mis pagos</h2>
        ${payments.length ? payments.map((p) => `
          <div class="list-item payment-item">
            <div class="bullet ${p.status === 'APPROVED' ? 'green' : p.status === 'REJECTED' ? 'coral' : 'gold'}">
              <span data-icon="${p.status === 'APPROVED' ? 'checkmark-circle-outline' : p.status === 'REJECTED' ? 'close-circle-outline' : 'time-outline'}"></span>
            </div>
            <div class="body">
              <strong>${esc(p.plan_name || (String(p.notes || '').toLowerCase().includes('acceso diario') ? 'Acceso diario' : 'Pago'))}</strong>
              <p>${money(p.amount)} · ${esc(p.bank_name || 'Transferencia')} · ${fmtDate(p.created_at)}</p>
            </div>
            <span class="badge ${paymentStatusClass(p.status)}">${esc(paymentStatusLabel(p.status))}</span>
          </div>`).join('') : `
          <div class="empty">
            <strong>Aún no tienes pagos</strong>
            Cuando envíes un comprobante, verás aquí su estado.
          </div>`}
      </div>

      ${state.payModal ? `
      <div class="pay-modal-backdrop" id="pay-backdrop">
        <div class="pay-modal" role="dialog" aria-modal="true" aria-label="Subir comprobante">
          <div class="pay-modal-head">
            <div>
              <h2>Subir comprobante</h2>
              <p class="muted" style="margin:4px 0 0;color:var(--muted);font-size:12px;">Envía tu comprobante para validar el pago.</p>
            </div>
            <button class="btn ghost sm" id="close-pay-modal" type="button">Cerrar</button>
          </div>

          <label class="field-label" for="pay-concept">Concepto</label>
          <select id="pay-concept" class="input">
            <option value="MEMBERSHIP" ${pf.concept === 'MEMBERSHIP' ? 'selected' : ''}>Membresía</option>
            <option value="DAILY" ${pf.concept === 'DAILY' ? 'selected' : ''}>Acceso diario</option>
          </select>

          ${pf.concept === 'MEMBERSHIP' ? `
          <label class="field-label" for="pay-plan">Plan</label>
          <select id="pay-plan" class="input">
            <option value="">Selecciona un plan</option>
            ${plans.map((pl) => `<option value="${esc(pl.id)}" ${pf.plan_id === pl.id ? 'selected' : ''}>${esc(pl.name)} - ${money(pl.price)}</option>`).join('')}
          </select>` : ''}

          <label class="field-label" for="pay-amount">Monto (USD)</label>
          <input id="pay-amount" class="input" type="number" min="0" step="0.01" placeholder="0.00" value="${esc(pf.amount)}" />

          <label class="field-label" for="pay-bank">Cuenta bancaria</label>
          <select id="pay-bank" class="input">
            <option value="">Selecciona una cuenta</option>
            ${banks.map((b) => `<option value="${esc(b.id)}" ${pf.bank_account_id === b.id ? 'selected' : ''}>${esc(b.bank_name)} - ${esc(b.account_number)}</option>`).join('')}
          </select>

          <label class="field-label" for="pay-notes">Referencia / nota (opcional)</label>
          <input id="pay-notes" class="input" type="text" placeholder="Ej. transferencia #1234" value="${esc(pf.notes)}" />

          <label class="field-label">Foto del comprobante</label>
          <div class="receipt-box ${pf.receipt_url ? 'has-image' : ''}">
            ${pf.receipt_url
              ? `<img src="${pf.receipt_url}" alt="Comprobante" />`
              : `<div class="receipt-empty"><span data-icon="image-outline"></span><strong>Sin comprobante</strong><small>Formato 4:5 (1080 x 1350 px)</small></div>`}
          </div>
          <p class="photo-hint">Cualquier imagen se ajusta automáticamente a 4:5 (1080 x 1350 px).</p>
          <div class="photo-actions">
            <label class="btn ghost sm file-btn" for="pay-receipt">Subir foto</label>
            <input id="pay-receipt" type="file" accept="image/*" class="file-input" />
            ${pf.receipt_url ? `<button class="btn danger sm" id="remove-receipt" type="button">Quitar</button>` : ''}
          </div>
          ${pf.receiptName ? `<small class="photo-name">${esc(pf.receiptName)}</small>` : ''}

          <div class="modal-actions-row">
            <button class="btn ghost" id="cancel-pay" type="button">Cancelar</button>
            <button class="btn" id="submit-pay" type="button">Enviar comprobante</button>
          </div>
        </div>
      </div>` : ''}
    `;

    hydrateIcons(viewEl);

    document.getElementById('open-pay-modal')?.addEventListener('click', openPayModal);
    document.getElementById('close-pay-modal')?.addEventListener('click', closePayModal);
    document.getElementById('cancel-pay')?.addEventListener('click', closePayModal);
    document.getElementById('pay-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'pay-backdrop') closePayModal();
    });

    const conceptEl = document.getElementById('pay-concept');
    conceptEl?.addEventListener('change', (e) => {
      pf.concept = e.target.value;
      if (pf.concept === 'MEMBERSHIP' && !pf.plan_id && plans[0]) {
        pf.plan_id = plans[0].id;
        pf.amount = String(plans[0].price ?? '');
      }
      if (pf.concept === 'DAILY') {
        pf.plan_id = '';
        if (!pf.amount) pf.amount = '';
      }
      renderPayments(); // re-render modal
    });

    const planEl = document.getElementById('pay-plan');
    planEl?.addEventListener('change', (e) => {
      pf.plan_id = e.target.value;
      const pl = plans.find((x) => x.id === pf.plan_id);
      if (pl) pf.amount = String(pl.price ?? '');
      // no full render needed, but keep in sync
    });

    document.getElementById('pay-amount')?.addEventListener('input', (e) => { pf.amount = e.target.value; });
    document.getElementById('pay-bank')?.addEventListener('change', (e) => { pf.bank_account_id = e.target.value; });
    document.getElementById('pay-notes')?.addEventListener('input', (e) => { pf.notes = e.target.value; });

    document.getElementById('pay-receipt')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith('image/')) { toast('Selecciona una imagen válida'); return; }
      try {
        const dataUrl = await fitImageToPortrait(file, 1080, 1350);
        pf.receipt_url = dataUrl;
        pf.receiptName = file.name;
        renderPayments();
      } catch {
        toast('No se pudo procesar la imagen');
      }
    });

    document.getElementById('remove-receipt')?.addEventListener('click', () => {
      pf.receipt_url = '';
      pf.receiptName = '';
      renderPayments();
    });

    document.getElementById('submit-pay')?.addEventListener('click', submitPayment);
  }


  function render() {
    const screen = !state.user ? 'auth' : state.locked ? 'lock' : state.view;
    if (state.lastScreen !== screen) {
      state.lastScreen = screen;
      window.scrollTo(0, 0);
    }

    viewEl.classList.toggle('auth-view', !state.user || state.locked);
    offlineBanner.hidden = !state.offline;

    if (!state.user) return renderLogin();
    if (state.locked) return renderLock();

    tabbar.hidden = false;
    updateTabs();
    if (state.view === 'routines') renderRoutines();
    else if (state.view === 'shop') renderShop();
    else if (state.view === 'payments') renderPayments();
    else if (state.view === 'profile') renderProfile();
    else renderHome();

    hydrateIcons(viewEl);
  }

  async function init() {
    hydrateIcons(document);

    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        state.token = saved.token || '';
        state.user = saved.user || null;
      }
    } catch {
      clearSession();
    }

    if (state.user) {
      state.locked = !!localStorage.getItem(CRED_KEY);
      await refresh();
    }
    render();

    tabbar.querySelectorAll('.tab').forEach((tab) =>
      tab.addEventListener('click', () => go(tab.dataset.view))
    );

    window.addEventListener('online', async () => {
      await refresh();
      render();
    });
    window.addEventListener('offline', () => {
      state.offline = true;
      render();
    });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.installPrompt = e;
      if (state.user && state.view === 'profile') render();
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
