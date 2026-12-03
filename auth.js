/* See See Trading AI v0.5 account UI. Authentication is enabled only after Supabase is configured. */
(() => {
  const $ = id => document.getElementById(id);
  const gate = $('authGate'); if (!gate) return;
  let mode = 'signup';
  const configured = !!(window.SEESEE_SUPABASE_URL && window.SEESEE_SUPABASE_PUBLISHABLE_KEY && window.supabase?.createClient);
  const client = configured ? window.supabase.createClient(window.SEESEE_SUPABASE_URL, window.SEESEE_SUPABASE_PUBLISHABLE_KEY) : null;
  window.SEESEE_SUPABASE_CLIENT = client;
  const msg = (text, good=false) => { $('authMessage').textContent=text; $('authMessage').style.color=good?'#7ce5c1':'#ffd58b'; };
  const setMode = next => {
    mode=next;
    document.querySelectorAll('[data-auth-mode]').forEach(b=>b.classList.toggle('active',b.dataset.authMode===mode));
    $('authTitle').textContent=mode==='signup'?'Join See See Trading AI':'Welcome back';
    $('nameWrap').hidden=mode!=='signup'; $('authName').required=mode==='signup';
    $('authPassword').autocomplete=mode==='signup'?'new-password':'current-password';
    $('authSubmit').textContent=mode==='signup'?'Create account':'Sign in';
  };
  document.querySelectorAll('[data-auth-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.authMode)));
  const showGate=()=>gate.classList.remove('hidden');
  const hideGate=()=>gate.classList.add('hidden');
  $('previewDemo').addEventListener('click',()=>{hideGate();msg('You are using the local demo preview. Your demo data is stored in this browser only.');});
  $('accountBtn')?.addEventListener('click',showGate);
  $('forgotPassword').addEventListener('click',async()=>{
    if(!configured){msg('Password recovery is unavailable until the Supabase project is configured.');return;}
    const email=$('authEmail').value.trim(); if(!email){msg('Enter your account email first.');return;}
    const {error}=await client.auth.resetPasswordForEmail(email,{redirectTo:location.origin});
    msg(error?error.message:'Password reset instructions sent if the account exists.',!error);
  });
  $('authForm').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!configured){msg('Registration is not activated yet. The platform owner must connect a Supabase project and apply the included database schema.');return;}
    const email=$('authEmail').value.trim(),password=$('authPassword').value;
    const result=mode==='signup'
      ? await client.auth.signUp({email,password,options:{data:{full_name:$('authName').value.trim()}}})
      : await client.auth.signInWithPassword({email,password});
    if(result.error){msg(result.error.message);return;}
    if(mode==='signup'&&!result.data.session){msg('Account created. Check your email to confirm your address.',true);return;}
    msg('Signed in successfully. This beta still uses local demo trading; cloud account synchronization must be configured separately.',true);
    $('accountBtn').textContent=email; hideGate();
  });
  if(configured){
    client.auth.getSession().then(({data})=>{
      if(data.session){$('accountBtn').textContent=data.session.user.email;hideGate();}
      else showGate();
    });
    client.auth.onAuthStateChange((_event,session)=>{
      if(session){$('accountBtn').textContent=session.user.email;hideGate();}
      else {$('accountBtn').textContent='Sign in / Register';showGate();}
    });
  } else {
    showGate(); msg('Setup required: connect Supabase and apply supabase/schema.sql to activate secure registration and login.');
  }
  setMode('signup');
})();
