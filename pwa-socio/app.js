/* GymSync Socio — PWA */
(() => {
  'use strict';

  const DEFAULT_API = 'http://localhost:3000/api/v1';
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
      const [memberships, plans, routines, assignments, products, aforo] = await Promise.all([
        api(`/members/memberships/user/${uid}`),
        api(`/members/plans?gym_id=${gym}`),
        api(`/routines/routines?gym_id=${gym}`),
        api(`/routines/my?user_id=${uid}`).catch(() => ({ routine_ids: [] })),
        api(`/marketplace/products?gym_id=${gym}`),
        api('/access/aforo').catch(() => ({ aforo: null })),
      ]);

      const list = memberships.memberships || [];
      const membership = list.find((m) => m.status === 'ACTIVE') || list[0] || null;
      const plan = membership ? (plans.plans || []).find((p) => p.id === membership.plan_id) || null : null;

      const ids = assignments.routine_ids || [];
      const allRoutines = routines.routines || [];
      const mine = ids.length ? allRoutines.filter((r) => ids.includes(r.id)) : [];

      state.data = {
        membership,
        plan,
        routines: mine.length ? mine : allRoutines,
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

  function methodOption(id, icon, title, subtitle, tone) {
    return `
      <button class="method" type="button" data-method="${id}">
        <span class="method-ico ${tone}"><span data-icon="${icon}"></span></span>
        <span class="method-copy">
          <strong>${title}</strong>
          <small>${subtitle}</small>
        </span>
        <span class="method-arrow"><span data-icon="chevron-forward"></span></span>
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

  function renderLoginHome() {
    const account = lastAccount();
    const firstName = account?.name ? account.name.split(' ')[0] : '';
    const bioReady = !!(localStorage.getItem(CRED_KEY) && localStorage.getItem(BIO_SESSION_KEY));

    viewEl.innerHTML = `
      <section class="bank">
        <header class="bank-head">
          <span class="bank-pattern" aria-hidden="true"></span>
          <div class="bank-brand">
            <span class="bank-logo">GS</span>
            <div class="bank-brand-copy">
              <strong>GymSync</strong>
              <small>App del socio</small>
            </div>
            <span class="bank-secure"><span data-icon="shield-checkmark-outline"></span>Seguro</span>
          </div>

          <div class="bank-welcome">
            <span class="bank-tag">Acceso del socio</span>
            <h1>${firstName ? `Hola, ${esc(firstName)}` : 'Bienvenido'}</h1>
            <p>${account ? 'Nos alegra verte de nuevo. Elige cómo quieres ingresar.' : 'Tu pase QR, rutinas y membresía en un solo lugar.'}</p>
          </div>
        </header>

        <div class="bank-sheet">
          <div class="bank-sheet-head">
            <h2>Ingresa a tu cuenta</h2>
            <p>Selecciona tu método de acceso.</p>
          </div>

          <div class="method-list">
            ${methodOption('password', 'person-outline', 'Usuario y contraseña', 'Ingresa con tu celular y tu clave', 'tone-teal')}
            ${methodOption('biometric', 'finger-print-outline', 'Huella / Face ID', bioReady ? 'Acceso rápido y seguro' : 'Configúralo en tu perfil', 'tone-moss')}
            ${methodOption('pin', 'keypad-outline', 'PIN de 4 dígitos', account ? 'Acceso rápido a tu cuenta' : 'Ingresa solo con tu clave', 'tone-coral')}
          </div>

          <button class="bank-demo" id="demo-btn" type="button">
            <span data-icon="sparkles-outline"></span>
            <span>Explorar sin cuenta</span>
            <span data-icon="arrow-forward"></span>
          </button>

          <div class="bank-security">
            <span data-icon="shield-checkmark-outline"></span>
            <span>Acceso protegido. Nunca compartas tu clave con nadie.</span>
          </div>

          <details class="bank-advanced">
            <summary><span data-icon="settings-outline"></span>Opciones avanzadas</summary>
            <div class="field">
              <label for="api">URL de la API</label>
              <div class="input-wrap">
                <span data-icon="settings-outline"></span>
                <input id="api" type="url" value="${esc(state.api)}" />
              </div>
            </div>
            <button class="btn ghost sm block" id="save-api-login" type="button">
              <span data-icon="checkmark-circle-outline"></span>
              <span>Guardar conexión</span>
            </button>
          </details>

          <p class="bank-foot">GymSync · Acceso seguro para socios</p>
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

    viewEl.querySelector('#save-api-login').addEventListener('click', () => {
      state.api = viewEl.querySelector('#api').value.trim() || DEFAULT_API;
      localStorage.setItem(API_KEY, state.api);
      toast('Conexión guardada');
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
          <span class="bank-pattern" aria-hidden="true"></span>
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
          <div class="avatar">${esc(initials(state.user))}</div>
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
    viewEl.querySelectorAll('[data-goto]').forEach((el) =>
      el.addEventListener('click', () => go(el.dataset.goto))
    );
  }

  // —— Rutinas ———————————————————————————————————————————————
  function renderRoutines() {
    const routines = state.data.routines || [];
    const diff = {
      BEGINNER: ['Principiante', 'ok'],
      INTERMEDIATE: ['Intermedio', 'info'],
      ADVANCED: ['Avanzado', 'warn'],
    };

    viewEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="eyebrow"><span data-icon="barbell-outline"></span>Entrenamiento</span>
          <h2>Mis rutinas</h2>
        </div>
        <span class="count">${routines.length} ${routines.length === 1 ? 'programa' : 'programas'}</span>
      </div>

      ${routines.length ? `<div class="card">${routines.map((r) => {
        const [label, cls] = diff[r.difficulty] || [r.difficulty || 'General', 'info'];
        return `
          <div class="routine">
            <span class="routine-ico"><span data-icon="fitness-outline"></span></span>
            <div class="routine-body">
              <strong>${esc(r.name)}</strong>
              <p>${esc(r.description || 'Rutina asignada por tu entrenador.')}</p>
              <div class="tags">
                <span class="badge ${cls}">${esc(label)}</span>
                <span class="badge info">${esc(r.duration_weeks || 4)} semanas</span>
              </div>
            </div>
          </div>`;
      }).join('')}</div>` : `
      <div class="card empty">
        <strong>Sin rutinas todavía</strong>
        Tu entrenador asignará tu programa muy pronto.
      </div>`}

      <div class="card">
        <h2>Recomendación</h2>
        <div class="kv"><span>Antes de entrenar</span><strong>Calienta 8–10 min</strong></div>
        <div class="kv"><span>Hidratación</span><strong>500 ml por sesión</strong></div>
        <div class="kv"><span>Progreso</span><strong>Regístralo en recepción</strong></div>
      </div>
    `;

    hydrateIcons(viewEl);
  }

  // —— Tienda ————————————————————————————————————————————————
  function renderShop() {
    const products = state.data.products || [];

    viewEl.innerHTML = `
      <div class="section-head">
        <div>
          <span class="eyebrow"><span data-icon="storefront-outline"></span>Marketplace</span>
          <h2>Tienda del gym</h2>
        </div>
        <span class="count">${products.length} productos</span>
      </div>

      ${state.lastOrder ? `
      <div class="card order-token">
        <span class="token-label"><span data-icon="checkmark-circle"></span>Pedido confirmado</span>
        <div class="token-code">${esc(state.lastOrder)}</div>
        <p>Retira tu pedido en mostrador mostrando este código.</p>
      </div>` : ''}

      <div class="card">
        ${products.length ? products.map((p) => `
          <div class="product">
            <span class="product-ico"><span data-icon="bag-handle-outline"></span></span>
            <div class="name">
              <strong>${esc(p.name)}</strong>
              <small>${p.stock > 0 ? `${esc(p.stock)} disponibles` : 'Sin stock'}</small>
            </div>
            <span class="price">${money(p.price)}</span>
            <button class="btn sm" data-buy="${esc(p.id)}" type="button" ${p.stock > 0 ? '' : 'disabled'}>Comprar</button>
          </div>`).join('') : `
          <div class="empty">
            <strong>Tienda en preparación</strong>
            Muy pronto habrá suplementos y accesorios.
          </div>`}
      </div>

      <div class="card">
        <h2>Cómo retirar tu pedido</h2>
        <div class="list-item">
          <div class="bullet coral"><span data-icon="cart-outline"></span></div>
          <div class="body">
            <strong>Compra desde la app</strong>
            <p>Confirma el producto y se genera un código de retiro.</p>
          </div>
        </div>
        <div class="list-item">
          <div class="bullet wheat"><span data-icon="ticket-outline"></span></div>
          <div class="body">
            <strong>Recoge en mostrador</strong>
            <p>Paga y retira en recepción con tu código.</p>
          </div>
        </div>
      </div>
    `;

    hydrateIcons(viewEl);
    viewEl.querySelectorAll('[data-buy]').forEach((btn) =>
      btn.addEventListener('click', () => buy(btn.dataset.buy))
    );
  }

  async function buy(productId) {
    if (isDemo()) {
      state.lastOrder = String(Math.floor(1000 + Math.random() * 9000));
      render();
      toast('Pedido demo generado');
      return;
    }
    try {
      const data = await api('/marketplace/orders', {
        method: 'POST',
        body: { gym_id: state.user.gym_id, user_id: state.user.id, product_id: productId, quantity: 1 },
      });
      state.lastOrder = data.order?.token || '';
      await refresh();
      render();
      toast('Pedido registrado');
    } catch (e) {
      toast(e.message || 'No se pudo comprar');
    }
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
