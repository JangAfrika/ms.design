(function () {
  const MS = window.MS;
  const { $ } = MS;
  const cfg = window.APP_CONFIG || {};

  MS.theme.floatingButton();
  document.querySelectorAll('[data-app-name]').forEach((el) => { el.textContent = cfg.APP_NAME || 'M.S Designs & Printing'; });
  document.querySelectorAll('[data-app-sub]').forEach((el) => { el.textContent = cfg.APP_SUB || 'Business Management System'; });
  document.querySelectorAll('[data-app-logo]').forEach((el) => { if (cfg.APP_LOGO) el.src = cfg.APP_LOGO; else el.remove(); });
  document.querySelectorAll('[data-app-mark]').forEach((el) => { if (cfg.APP_LOGO) el.remove(); });

  const approved = (u) => !u || !u.approval_status || u.approval_status === 'APPROVED';
  const clientInfo = () => navigator.userAgent.slice(0, 200);

  function home() {
    const next = MS.param('next');
    location.replace(next && /^(?:[\w-]+\/)?[\w-]+\.html(\?[^#]*)?$/.test(next) ? next : 'dashboard.html');
  }

  const CARDS = ['loginForm', 'signupForm', 'sentCard', 'waitCard', 'changeForm', 'forgotForm', 'resetForm'];
  function show(id, focus) {
    CARDS.forEach((f) => { $(f).hidden = f !== id; });
    if (googleReady) drawGoogle();
    if (focus) $(focus).focus();
  }
  let googleReady = false;
  function drawGoogle() {
    document.querySelectorAll('[data-google-btn]').forEach((el) => {
      if (el.dataset.drawn || el.offsetParent === null) return;
      const w = Math.max(200, Math.min(400, Math.round(el.getBoundingClientRect().width || 340)));
      google.accounts.id.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', shape: 'rectangular', text: el.dataset.googleBtn, logo_alignment: 'left', width: w });
      el.dataset.drawn = '1';
    });
  }
  function note(el, text, good) { $(el).classList.toggle('ok', !!good); $(el).textContent = text || ''; }
  function backToSignIn(text) {
    show('loginForm', 'loginUser');
    $('resendBox').hidden = true;
    note('loginError', text, !!text);
  }
  function showChange(current) {
    show('changeForm');
    if (current) $('chCur').value = current;
    $('chNew').focus();
  }

  function showWaiting(user) {
    const u = user || {};
    const rejected = u.approval_status === 'REJECTED';
    $('waitTitle').textContent = rejected ? 'Your account was not approved' : 'Waiting for approval';
    $('waitWho').textContent = (u.display_name ? 'Hello ' + String(u.display_name).split(' ')[0] + '. ' : '') + (u.email ? 'Signed in as ' + u.email + '.' : '');
    $('waitText').textContent = rejected
      ? 'The System Administrator did not approve this account' + (u.approval_note ? ': ' + u.approval_note : '') + '. If you think this is a mistake, please contact the office.'
      : 'Your email address is confirmed. The System Administrator now checks your account and gives you the right access for your job. We will email you when it is ready.';
    $('waitCheck').hidden = rejected;
    note('waitError', '');
    show('waitCard');
  }

  function signedIn(out, password) {
    const user = Object.assign({}, out.user, { must_change_password: !!out.must_change_password });
    MS.store.save({ token: out.token, user, expires_at: out.expires_at, me_at: 0 }, $('loginKeep').checked);
    MS.store.dropRef();
    if (!approved(user)) { showWaiting(user); return; }
    if (out.must_change_password) { showChange(password); return; }
    home();
  }

  function setupGoogle() {
    const id = String(cfg.GOOGLE_CLIENT_ID || '').trim();
    if (!id) return;
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      if (!window.google || !google.accounts || !google.accounts.id) return;
      google.accounts.id.initialize({ client_id: id, callback: onGoogle, ux_mode: 'popup', auto_select: false, cancel_on_tap_outside: true });
      document.querySelectorAll('[data-google]').forEach((box) => { box.hidden = false; });
      googleReady = true;
      drawGoogle();
    };
    document.head.appendChild(s);
  }
  async function onGoogle(resp) {
    const signup = !$('signupForm').hidden;
    const target = signup ? 'signupError' : 'loginError';
    if (!signup) {
      note(target, 'Signing in with Google…', true);
      try {
        signedIn(await MS.call('AUTH_GOOGLE', { credential: resp && resp.credential, client_info: clientInfo() }));
      } catch (err) { note(target, err.message); }
      return;
    }
    note(target, 'Checking your Google account…', true);
    try {
      const r = await MS.call('AUTH_GOOGLE_CHECK', { credential: resp && resp.credential });
      googleCred = resp.credential;
      $('suName').value = r.full_name || '';
      $('suEmail').value = r.email; $('suEmail').readOnly = true;
      $('suPassBox').hidden = true; $('suPass').required = false; $('suPass2').required = false;
      $('suPhoneOpt').textContent = '(required)';
      document.querySelectorAll('#signupForm [data-google]').forEach((b) => { b.hidden = true; });
      $('signupBtn').textContent = 'Finish sign-up';
      note(target, 'Google confirmed ' + r.email + '. Check your name, add your contact number and finish.', true);
      $('suPhone').focus();
    } catch (err) { note(target, err.message); }
  }
  let googleCred = '';
  function resetSignupForm() {
    googleCred = '';
    $('suEmail').readOnly = false; $('suPassBox').hidden = false; $('suPass').required = true; $('suPass2').required = true;
    $('suPhoneOpt').textContent = '(optional)';
    document.querySelectorAll('#signupForm [data-google]').forEach((b) => { b.hidden = !googleReady; });
    $('signupBtn').textContent = 'Create account';
  }

  /** Fingerprint sign-in. Only a device that has fingerprint turned on (flag set on this device) pops the prompt up, when the person touches the email or
   *  password box; the icon at the right of the password box asks again. Nothing is asked of the server about an email, so no account can be guessed. */
  function setupFingerprint() {
    const P = MS.passkeys, btn = $('fpBtn');
    if (!P || !P.supported() || !btn) return;
    let busy = false, touched = false, lastAsk = 0, usable = false;
    const ask = async (manual) => {
      if (busy) return;
      if (!manual && Date.now() - lastAsk < 30000) return;   // after a cancel do not pop up again straight away
      busy = true; lastAsk = Date.now();
      btn.classList.add('busy'); note('loginError', '');
      try { signedIn(await P.signIn()); }
      catch (err) { if (manual || !err || err.name !== 'NotAllowedError') note('loginError', P.friendly(err, 'login')); btn.classList.toggle('here', P.enabledHere()); }
      finally { busy = false; btn.classList.remove('busy'); }
    };
    P.available().then((yes) => {
      if (!yes) return;
      usable = true; btn.hidden = false;   // the icon always works; the automatic pop-up needs the flag on this device (checked below)
      btn.classList.toggle('here', P.enabledHere());
    });
    ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, () => { touched = true; }, { once: true, capture: true }));
    const auto = () => { if (usable && touched && P.enabledHere()) ask(false); };
    ['loginUser', 'loginPass'].forEach((id) => { $(id).addEventListener('focus', auto); $(id).addEventListener('click', auto); });
    btn.addEventListener('click', () => ask(true));
  }

  const resetCode = MS.param('reset');
  const verifyCode = MS.param('verify');
  if (resetCode || verifyCode) {
    history.replaceState(null, '', 'index.html');
    MS.store.clear();
  }
  setupGoogle();
  setupFingerprint();

  if (resetCode) show('resetForm', 'rsNew');
  else if (verifyCode) {
    show('loginForm');
    note('loginError', 'Checking your link…', true);
    MS.call('AUTH_VERIFY_EMAIL', { token: verifyCode }).then((r) => {
      $('loginUser').value = (r && r.email) || '';
      backToSignIn('Thank you, your email address is confirmed. Log in now' + (r && r.pending ? '; you will see your work once the System Administrator has approved your account.' : '.'));
      if ($('loginUser').value) $('loginPass').focus();
    }).catch((err) => { backToSignIn(''); note('loginError', err.message); });
  } else {
    const existing = MS.store.read();
    if (existing && existing.token && existing.user) {
      if (!approved(existing.user)) {
        showWaiting(existing.user);
        MS.call('AUTH_ME').then((me) => {
          const user = Object.assign({}, existing.user, me);
          MS.store.update({ user, me_at: 0 });
          if (approved(user)) home(); else showWaiting(user);
        }).catch(() => {});
        return;
      }
      if (MS.param('change') || existing.user.must_change_password) showChange('');
      else { home(); return; }
    }
    const msg = MS.param('msg');
    if (msg) $('loginError').textContent = msg;
    if (MS.param('signup')) show('signupForm', 'suName');
    else if ($('loginForm').hidden === false) $('loginUser').focus();
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('loginUser').value.trim();
    const password = $('loginPass').value;
    $('resendBox').hidden = true;
    if (!username || !password) { note('loginError', 'Enter your email (or username) and password.'); return; }
    const btn = $('loginBtn');
    MS.busy(btn, true, 'Logging in…');
    note('loginError', '');
    try {
      signedIn(await MS.call('AUTH_LOGIN', { username, password, client_info: clientInfo() }), password);
    } catch (err) {
      note('loginError', err.message);
      if (err.code === 'EMAIL_NOT_VERIFIED') $('resendBox').hidden = false;
      $('loginPass').value = '';
      $('loginPass').focus();
    } finally { MS.busy(btn, false); }
  });

  async function resend(email, msgEl, btn) {
    MS.busy(btn, true, 'Sending…');
    try {
      const r = await MS.call('AUTH_RESEND_VERIFICATION', { email });
      note(msgEl, 'If that account still needs it, a new VERIFY link is on its way (it works for ' + ((r && r.hours) || 24) + ' hours). Check your inbox and spam folder.', true);
    } catch (err) { note(msgEl, err.message); } finally { MS.busy(btn, false); }
  }
  $('resendBtn').addEventListener('click', () => resend($('loginUser').value.trim(), 'loginError', $('resendBtn')));

  let sentTo = '';
  $('signupOpen').addEventListener('click', () => {
    if ($('loginUser').value.indexOf('@') > 0) $('suEmail').value = $('loginUser').value.trim();
    note('signupError', '');
    resetSignupForm();
    show('signupForm', 'suName');
  });
  $('signupBack').addEventListener('click', () => { resetSignupForm(); backToSignIn(''); });
  $('signupForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (googleCred) {
      const full_name = $('suName').value.trim(), phone = $('suPhone').value.trim();
      if (!full_name || !phone) { note('signupError', 'Enter your full name and your contact phone number.'); return; }
      const gb = $('signupBtn');
      MS.busy(gb, true, 'Creating…');
      note('signupError', '');
      try {
        signedIn(await MS.call('AUTH_GOOGLE_SIGNUP', { credential: googleCred, full_name, phone, client_info: clientInfo() }));
      } catch (err) { note('signupError', err.message); } finally { MS.busy(gb, false); }
      return;
    }
    const d = { full_name: $('suName').value.trim(), email: $('suEmail').value.trim(), phone: $('suPhone').value.trim(), password: $('suPass').value, password_confirm: $('suPass2').value };
    if (!d.full_name || !d.email || !d.password) { note('signupError', 'Enter your full name, email address and a password.'); return; }
    if (d.password !== d.password_confirm) { note('signupError', 'The two passwords do not match.'); return; }
    const btn = $('signupBtn');
    MS.busy(btn, true, 'Creating…');
    note('signupError', '');
    try {
      const r = await MS.call('AUTH_SIGNUP', d);
      sentTo = (r && r.email) || d.email;
      $('suPass').value = ''; $('suPass2').value = '';
      $('sentText').textContent = 'We sent a VERIFY link to ' + sentTo + '.';
      note('sentError', '');
      show('sentCard');
    } catch (err) { note('signupError', err.message); } finally { MS.busy(btn, false); }
  });
  $('sentResend').addEventListener('click', () => resend(sentTo, 'sentError', $('sentResend')));
  $('sentBack').addEventListener('click', () => { $('loginUser').value = sentTo; backToSignIn(''); });

  $('waitCheck').addEventListener('click', async () => {
    MS.busy($('waitCheck'), true, 'Checking…');
    try {
      const me = await MS.call('AUTH_ME');
      const s = MS.store.read();
      const user = Object.assign({}, s ? s.user : {}, me);
      MS.store.update({ user, me_at: 0 });
      if (approved(user)) { home(); return; }
      showWaiting(user);
      note('waitError', 'Not approved yet. We will email you when it is ready.');
    } catch (err) { note('waitError', err.message); } finally { MS.busy($('waitCheck'), false); }
  });
  $('waitOut').addEventListener('click', () => MS.signOut(''));

  $('changeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const np = $('chNew').value, np2 = $('chNew2').value;
    if (np !== np2) { $('changeError').textContent = 'The new passwords do not match.'; return; }
    const btn = $('changeBtn');
    MS.busy(btn, true, 'Saving…');
    $('changeError').textContent = '';
    try {
      await MS.call('AUTH_CHANGE_PASSWORD', { current_password: $('chCur').value, new_password: np });
      MS.store.clear();
      backToSignIn('Password changed. Sign in with your new password.');
    } catch (err) { $('changeError').textContent = err.message; } finally { MS.busy(btn, false); }
  });
  $('changeCancel').addEventListener('click', () => { MS.store.clear(); location.replace('index.html'); });

  $('forgotOpen').addEventListener('click', () => {
    $('forgotUser').value = $('loginUser').value.trim();
    note('forgotError', '');
    show('forgotForm', 'forgotUser');
  });
  $('forgotBack').addEventListener('click', () => backToSignIn(''));
  $('resetBack').addEventListener('click', () => backToSignIn(''));

  $('forgotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const login = $('forgotUser').value.trim();
    if (!login) { note('forgotError', 'Enter your username or email address.'); return; }
    const btn = $('forgotBtn');
    MS.busy(btn, true, 'Sending…');
    note('forgotError', '');
    try {
      const r = await MS.call('AUTH_FORGOT_PASSWORD', { login });
      note('forgotError', 'If that account has an email address, a reset link is on its way. Check your inbox (and spam folder). The link works for ' +
        ((r && r.minutes) || 60) + ' minutes.', true);
    } catch (err) { note('forgotError', err.message); } finally { MS.busy(btn, false); }
  });

  $('resetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const np = $('rsNew').value, np2 = $('rsNew2').value;
    if (np !== np2) { $('resetError').textContent = 'The new passwords do not match.'; return; }
    const btn = $('resetBtn');
    MS.busy(btn, true, 'Saving…');
    $('resetError').textContent = '';
    try {
      const r = await MS.call('AUTH_RESET_PASSWORD', { token: resetCode, new_password: np });
      $('loginUser').value = (r && r.username) || '';
      backToSignIn('Password changed. Sign in with your new password.');
      if ($('loginUser').value) $('loginPass').focus();
    } catch (err) { $('resetError').textContent = err.message; } finally { MS.busy(btn, false); }
  });
})();
