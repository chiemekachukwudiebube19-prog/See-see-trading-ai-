/* See See Trading AI v0.5 authentication, profile and navigation */
(() => {
  const $ = id => document.getElementById(id);
  const gate = $('authGate');
  const configured = !!(
    window.SEESEE_SUPABASE_URL &&
    window.SEESEE_SUPABASE_PUBLISHABLE_KEY &&
    window.supabase?.createClient
  );
  const client = configured
    ? window.supabase.createClient(
        window.SEESEE_SUPABASE_URL,
        window.SEESEE_SUPABASE_PUBLISHABLE_KEY
      )
    : null;

  window.SEESEE_SUPABASE_CLIENT = client;
  window.SEESEE_AUTH_SESSION = null;

  const msg = (text, good = false) => {
    const el = $('authMessage');
    if (!el) return;
    el.textContent = text;
    el.style.color = good ? '#7ce5c1' : '#ffd58b';
  };
  const showGate = () => gate?.classList.remove('hidden');
  const hideGate = () => gate?.classList.add('hidden');

  let mode = 'signup';
  const setMode = next => {
    mode = next;
    document.querySelectorAll('[data-auth-mode]').forEach(button =>
      button.classList.toggle('active', button.dataset.authMode === mode)
    );
    if ($('authTitle')) $('authTitle').textContent =
      mode === 'signup' ? 'Join See See Trading AI' : 'Welcome back';
    if ($('nameWrap')) {
      $('nameWrap').hidden = mode !== 'signup';
      $('authName').required = mode === 'signup';
    }
    if ($('authPassword')) {
      $('authPassword').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    }
    if ($('authSubmit')) $('authSubmit').textContent =
      mode === 'signup' ? 'Create account' : 'Sign in';
  };

  document.querySelectorAll('[data-auth-mode]').forEach(button =>
    button.addEventListener('click', () => setMode(button.dataset.authMode))
  );

  $('togglePassword')?.addEventListener('click', () => {
    const input = $('authPassword');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    $('togglePassword').textContent = reveal ? 'Hide' : 'Show';
    $('togglePassword').setAttribute('aria-label', reveal ? 'Hide password' : 'Show password');
  });

  document.querySelectorAll('[data-page]').forEach(button => {
    button.addEventListener('click', () => showPage(button.dataset.page));
  });
  function showPage(pageId) {
    document.querySelectorAll('.page-section').forEach(section => {
      const active = section.id === pageId;
      section.hidden = !active;
      section.classList.toggle('active', active);
    });
    document.querySelectorAll('[data-page]').forEach(button =>
      button.classList.toggle('active', button.dataset.page === pageId)
    );
    if (pageId === 'profilePage') loadProfile();
    if (pageId === 'tradingBotPage') window.dispatchEvent(new Event('resize'));
  }
  window.SEESEE_SHOW_PAGE = showPage;

  $('previewDemo')?.addEventListener('click', () => {
    hideGate();
    showPage('liveMarketPage');
    msg('You are using local demo preview. Sign in to save a separate account workspace.');
  });

  $('accountBtn')?.addEventListener('click', () => {
    if (window.SEESEE_AUTH_SESSION) showPage('profilePage');
    else showGate();
  });

  $('forgotPassword')?.addEventListener('click', async () => {
    if (!client) return msg('Password recovery is unavailable until Supabase is configured.');
    const email = $('authEmail').value.trim();
    if (!email) return msg('Enter your account email first.');
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin
    });
    msg(error ? error.message : 'Password reset instructions sent if the account exists.', !error);
  });

  $('authForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    if (!client) return msg('Registration is not activated. The platform owner must configure Supabase.');
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    $('authSubmit').disabled = true;
    try {
      const result = mode === 'signup'
        ? await client.auth.signUp({
            email,
            password,
            options: { data: { full_name: $('authName').value.trim() } }
          })
        : await client.auth.signInWithPassword({ email, password });

      if (result.error) return msg(result.error.message);
      if (mode === 'signup' && !result.data.session) {
        msg('Account created. Check your email to confirm your address.', true);
        return;
      }
      msg('Signed in. Opening your personal workspace…', true);
      if (result.data.session) location.reload();
    } catch (error) {
      msg(error.message || 'Unable to sign in right now.');
    } finally {
      $('authSubmit').disabled = false;
    }
  });

  async function loadProfile() {
    const session = window.SEESEE_AUTH_SESSION;
    const note = $('profileAccessMessage');
    const form = $('profileForm');
    const feedbackForm = $('feedbackForm');
    if (!session || !client) {
      if (note) note.textContent = 'You are viewing the local demo preview. Sign in to edit your profile or send account-linked feedback.';
      form?.querySelectorAll('input,button').forEach(el => el.disabled = true);
      feedbackForm?.querySelectorAll('select,textarea,button').forEach(el => el.disabled = true);
      if ($('logoutBtn')) $('logoutBtn').hidden = true;
      return;
    }

    if (note) note.textContent = 'Your account information is private to your sign-in.';
    if ($('profileEmail')) $('profileEmail').value = session.user.email || '';
    if ($('profileName')) $('profileName').value =
      session.user.user_metadata?.full_name || '';

    try {
      const { data, error } = await client
        .from('profiles')
        .select('full_name')
        .eq('id', session.user.id)
        .maybeSingle();
      if (!error && data?.full_name && $('profileName')) $('profileName').value = data.full_name;
    } catch (_) {}

    try {
      const { data } = await client
        .from('platform_admins')
        .select('user_id')
        .eq('user_id', session.user.id)
        .maybeSingle();
      if ($('ownerPanel')) $('ownerPanel').hidden = !data;
    } catch (_) {
      if ($('ownerPanel')) $('ownerPanel').hidden = true;
    }

    form?.querySelectorAll('input,button').forEach(el => el.disabled = false);
    feedbackForm?.querySelectorAll('select,textarea,button').forEach(el => el.disabled = false);
    if ($('logoutBtn')) $('logoutBtn').hidden = false;
  }

  $('profileForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const session = window.SEESEE_AUTH_SESSION;
    if (!client || !session) return;
    const fullName = $('profileName').value.trim();
    if (!fullName) {
      $('profileMessage').textContent = 'Please enter your name.';
      return;
    }
    $('saveProfileBtn').disabled = true;
    const { error } = await client.from('profiles')
      .update({ full_name: fullName })
      .eq('id', session.user.id);
    $('profileMessage').textContent = error
      ? 'Could not save profile: ' + error.message
      : 'Profile updated successfully.';
    $('saveProfileBtn').disabled = false;
  });

  $('feedbackForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const session = window.SEESEE_AUTH_SESSION;
    if (!client || !session) {
      $('feedbackMessage').textContent = 'Please sign in before sending feedback.';
      return;
    }
    const message = $('feedbackText').value.trim();
    if (!message) return;
    const { error } = await client.from('user_feedback').insert({
      user_id: session.user.id,
      category: $('feedbackCategory').value,
      message
    });
    $('feedbackMessage').textContent = error
      ? 'Feedback could not be sent: ' + error.message
      : 'Thank you. Your feedback has been submitted.';
    if (!error) $('feedbackText').value = '';
  });

  $('logoutBtn')?.addEventListener('click', async () => {
    if (!client) return;
    $('logoutBtn').disabled = true;
    try {
      if (window.SEESEE_FLUSH_DEMO_STATE) await window.SEESEE_FLUSH_DEMO_STATE();
    } catch (saveError) {
      $('profileMessage').textContent = 'Your latest demo changes could not be synchronized: ' + saveError.message;
      $('logoutBtn').disabled = false;
      return;
    }
    const { error } = await client.auth.signOut();
    if (error) {
      $('profileMessage').textContent = 'Could not log out: ' + error.message;
      $('logoutBtn').disabled = false;
    } else {
      window.SEESEE_AUTH_SESSION = null;
      location.reload();
    }
  });

  if (client) {
    window.SEESEE_AUTH_READY = client.auth.getSession().then(({ data, error }) => {
      if (error) console.error('Supabase session check failed:', error.message);
      window.SEESEE_AUTH_SESSION = data?.session || null;
      if (window.SEESEE_AUTH_SESSION) {
        $('accountBtn').textContent = 'My account';
        hideGate();
      } else {
        $('accountBtn').textContent = 'Sign in / Register';
        showGate();
      }
      return window.SEESEE_AUTH_SESSION;
    });

    let initialUserId = null;
    window.SEESEE_AUTH_READY.then(session => {
      initialUserId = session?.user?.id || null;
    });

    client.auth.onAuthStateChange((event, session) => {
      const nextUserId = session?.user?.id || null;
      window.SEESEE_AUTH_SESSION = session || null;
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') {
        if (nextUserId !== initialUserId) location.reload();
      }
    });
  } else {
    window.SEESEE_AUTH_READY = Promise.resolve(null);
    showGate();
    msg('Setup required: add your Supabase Project URL and publishable key to supabase-config.js.');
  }

  setMode('signup');
})();
