import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = (s) => document.querySelector(s);
const landingView = $('#landingView'), authView = $('#authView'), appView = $('#appView');
let mode = 'login', user = null, profile = null, activeConversation = null, messageChannel = null, messageSubscription = null, profileChannel = null;
let conversations = [], friends = [], conversationMembers = [];
let personalTasks=[],taskFilter='all',editingTaskId=null,taskChannel=null;
let projects=[],projectMembers=[],projectPeople={},activeProject='all',editingProjectId=null,projectsSupported=true,showArchived=false;
let pendingChatId = new URLSearchParams(location.search).get('chat');
if(pendingChatId)try{history.replaceState(null,'',location.pathname+location.hash);}catch(_){}
let pendingPanel = new URLSearchParams(location.search).get('panel');
if(pendingPanel)try{history.replaceState(null,'',location.pathname+location.hash);}catch(_){}
function openPendingPanel(){if(!pendingPanel||!user)return;const p=pendingPanel;pendingPanel=null;hubPanel(p);}
async function consumeClick(){try{const c=await caches.open('balbul-click');const r=await c.match('click');if(!r)return;await c.delete('click');const d=await r.json();if(Date.now()-d.t>90000)return;
  if(d.chat){pendingChatId=d.chat;if(user){if(conversations.some(x=>x.id===d.chat))openPendingChat();else await loadConversations();}}
  else if(d.panel){pendingPanel=d.panel;openPendingPanel();}}catch(_){}}

consumeClick();document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')consumeClick();});
function openPendingChat(){if(!pendingChatId)return;const c=conversations.find(x=>x.id===pendingChatId);if(!c)return;pendingChatId=null;hubPanel('chats');openConversation(c);}
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data?.type==='open-panel'&&e.data.panel){pendingPanel=e.data.panel;openPendingPanel();}if(e.data?.type==='open-chat'&&e.data.chat){pendingChatId=e.data.chat;if(conversations.some(x=>x.id===pendingChatId))openPendingChat();else loadConversations().catch(()=>{});}});
const openingDirectIds = new Set();
let unreadChats = {}, soundEnabled = localStorage.getItem('balbul-chat-sound') !== 'off', audioContext = null, globalMessageChannel = null;
const seenMessageIds = new Set();
let receiptChannel = null;
function unreadStorageKey(){return 'balbul-unread-'+(user?.id||'guest');}
function loadUnread(){try{unreadChats=JSON.parse(localStorage.getItem(unreadStorageKey())||'{}')||{};}catch(_){unreadChats={};}}
function saveUnread(){localStorage.setItem(unreadStorageKey(),JSON.stringify(unreadChats));}
function setUnread(id,on){if(on)unreadChats[id]=true;else delete unreadChats[id];saveUnread();renderConversations();updateChatNavDot();}
function updateChatNavDot(){const nav=document.querySelector('.nav[data-panel="chats"]');if(!nav)return;let dot=nav.querySelector('.unread-dot');const hasUnread=Object.keys(unreadChats).length>0;if(hasUnread&&!dot){dot=document.createElement('i');dot.className='unread-dot';dot.setAttribute('aria-label','Pesan belum dibaca');nav.append(dot);}else if(!hasUnread&&dot)dot.remove();}
function playIncomingSound(){if(!soundEnabled)return;try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;audioContext ||= new Ctx();if(audioContext.state==='suspended')audioContext.resume();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type='sine';osc.frequency.setValueAtTime(880,audioContext.currentTime);osc.frequency.exponentialRampToValueAtTime(660,audioContext.currentTime+.12);gain.gain.setValueAtTime(.0001,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.08,audioContext.currentTime+.015);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.2);osc.connect(gain);gain.connect(audioContext.destination);osc.start();osc.stop(audioContext.currentTime+.21);}catch(_){}}
function toggleChatSound(){soundEnabled=!soundEnabled;localStorage.setItem('balbul-chat-sound',soundEnabled?'on':'off');updateSoundButton();if(soundEnabled)playIncomingSound();}
function updateSoundButton(){const b=$('#chatSoundToggle');if(b){b.textContent=soundEnabled?'♫ Bunyi aktif':'♫ Bunyi mati';b.classList.toggle('sound-off',!soundEnabled);b.setAttribute('aria-pressed',String(soundEnabled));}}
function receiveIncomingMessage(message){if(!message?.id||seenMessageIds.has(message.id))return;seenMessageIds.add(message.id);if(seenMessageIds.size>500)seenMessageIds.delete(seenMessageIds.values().next().value);if(message.sender_id===user?.id)return;playIncomingSound();if(activeConversation?.id===message.conversation_id&&!appView.classList.contains('hidden')&&!$('#activeChat').classList.contains('hidden')){appendMessage(message);return;}setUnread(message.conversation_id,true);}

async function explainNetworkFailure() {
  if (!navigator.onLine) return 'Koneksi internet browser sedang offline. Sambungkan internet lalu coba lagi.';
  try {
    const response = await fetch(`${SUPABASE_URL}/auth/v1/health`, { method: 'GET', cache: 'no-store', headers: { apikey: SUPABASE_PUBLISHABLE_KEY } });
    if (response.ok) return 'Server Supabase bisa dijangkau, tetapi permintaan akun gagal. Coba muat ulang halaman; jika berulang, kirim screenshot Console/Network agar penyebab CORS atau browser bisa dipastikan.';
    return `Koneksi ke Supabase berhasil, tetapi endpoint pemeriksaan merespons HTTP ${response.status}. Coba daftar sekali lagi; jika gagal, pesan error asli akan ditampilkan.`;
  } catch (_) {
    return 'Browser tidak dapat menjangkau server Supabase. Cek koneksi internet, VPN, DNS, atau ekstensi pemblokir iklan/privacy. Ini bukan error password atau database.';
  }
}

function notice(message, error = false) {
  const el = $('#authMessage'); el.textContent = message; el.classList.toggle('error', error);
}
function setMode(next) {
  mode = next;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === next));
  $('#authTitle').textContent = next === 'login' ? 'Welcome back!' : 'Join the circle!';
  $('#authSubtitle').textContent = next === 'login' ? 'Masuk lagi dan lanjutkan progresmu.' : 'Buat akun dan mulai perjalanan produktifmu.';
  $('#nameWrap').classList.toggle('hidden', next !== 'signup');
  $('#forgotBtn').classList.toggle('hidden', next !== 'login');
  $('#authSubmit').innerHTML = next === 'login' ? 'Masuk ke balBul <span>↗</span>' : 'Buat akun <span>↗</span>';
  $('#password').autocomplete = next === 'login' ? 'current-password' : 'new-password';
  notice('');
}
document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setMode(b.dataset.tab)));
function showLanding() { landingView.classList.remove('hidden'); authView.classList.add('hidden'); appView.classList.add('hidden'); window.scrollTo(0,0); }
function showAuthMode(next='login') { landingView.classList.add('hidden'); appView.classList.add('hidden'); authView.classList.remove('hidden'); setMode(next); window.scrollTo(0,0); }
document.querySelectorAll('[data-open-auth]').forEach(b => b.addEventListener('click', () => showAuthMode(b.dataset.openAuth)));
$('#backHome').addEventListener('click', showLanding);
$('#menuToggle').addEventListener('click', () => $('.main-nav').classList.toggle('open'));
document.querySelectorAll('.main-nav a').forEach(a => a.addEventListener('click', () => $('.main-nav').classList.remove('open')));

$('#authForm').addEventListener('submit', async e => {
  e.preventDefault(); notice('Sebentar, sedang memproses...');
  const email = $('#email').value.trim(), password = $('#password').value;
  try {
    if (mode === 'signup') {
      const display_name = $('#displayName').value.trim() || 'BalBul User';
      const { data, error } = await supabase.auth.signUp({
        email, password, options: {
          data: { display_name },
          emailRedirectTo: window.location.href.split('#')[0]
        }
      });
      if (error) throw error;
      if (data.session) await enterApp(data.session.user);
      else notice('Akun berhasil dibuat! Cek email kamu dan klik tautan verifikasi sebelum masuk.');
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (!data.user.email_confirmed_at) { await supabase.auth.signOut(); throw new Error('Email belum diverifikasi. Cek inbox atau kirim ulang email verifikasi.'); }
      await enterApp(data.user);
    }
  } catch (err) {
    const message = /failed to fetch|networkerror|load failed/i.test(err.message || '')
      ? await explainNetworkFailure()
      : (err.message || 'Terjadi kesalahan.');
    notice(message, true);
  }
});

$('#forgotBtn').addEventListener('click', async () => {
  const email = $('#email').value.trim();
  if (!email) return notice('Isi email kamu dulu, lalu klik Lupa password.', true);
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.href.split('#')[0] });
  notice(error ? error.message : 'Link reset password dikirim jika email terdaftar.');
});
$('#signOut').addEventListener('click', async () => { await supabase.auth.signOut(); });
$('#goHome')?.addEventListener('click',()=>{appView.classList.add('hidden');landingView.classList.remove('hidden');window.scrollTo(0,0);});

async function enterApp(currentUser) {
  if(taskChannel){await supabase.removeChannel(taskChannel);taskChannel=null;}
  if(profileChannel){await supabase.removeChannel(profileChannel);profileChannel=null;}
  user = currentUser;
  loadUnread();
  const { data, error } = await supabase.from('profiles').select('*').eq('id', user.id).single();
  if (error) throw error;
  profile = data;
  landingView.classList.add('hidden'); authView.classList.add('hidden'); appView.classList.remove('hidden');
  $('#helloName').textContent = profile.display_name || 'teman';
  $('#myName').textContent = profile.display_name || 'BalBul User';
  $('#myEmail').textContent = user.email || '';
  $('#myCode').textContent = profile.friend_code || '—';
  $('#myAvatar').textContent = (profile.display_name || 'b').slice(0,1).toUpperCase();
  $('#myAvatar').dataset.color = profile.color || '';
  if($('#myColor'))$('#myColor').value = profile.color || '#35e0ff';
  profileChannel=supabase.channel('balbul-profile-'+user.id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'profiles',filter:'id=eq.'+user.id},payload=>{
    const c=window.balbulColor?.normalizeHex(payload.new?.color);if(!c)return;
    profile={...profile,...payload.new};if($('#myColor'))$('#myColor').value=c;
    const my=$('#myAvatar');if(my)my.dataset.color=c;const large=$('#profileAvatarLarge');if(large)large.dataset.color=c;
    requestAnimationFrame(paintAvatars);
  }).subscribe();
  await loadFriends(); await loadConversations();
  if(globalMessageChannel)await supabase.removeChannel(globalMessageChannel);
  globalMessageChannel=supabase.channel('balbul-incoming-'+user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>receiveIncomingMessage(payload.new)).subscribe();
  updateChatNavDot();updateSoundButton();
  maybeStartTour();
}
function showAuth() { showLanding(); activeConversation = null; if (messageChannel) supabase.removeChannel(messageChannel);if(profileChannel){supabase.removeChannel(profileChannel);profileChannel=null;}if(taskChannel){supabase.removeChannel(taskChannel);taskChannel=null;}if(globalMessageChannel){supabase.removeChannel(globalMessageChannel);globalMessageChannel=null;} }
// ---- Pemulihan password: tampilkan form password baru setelah klik tautan email ----
let recovering = /(^|[#&?])type=recovery/.test(location.hash);
function setRecoveryUi(on) {
  $('#recoveryForm').classList.toggle('hidden', !on);
  $('#authForm').classList.toggle('hidden', on);
  $('#forgotBtn').classList.toggle('hidden', on);
  document.querySelector('.tabs').classList.toggle('hidden', on);
}
function startRecovery() {
  recovering = true;
  showAuthMode('login');
  setRecoveryUi(true);
  $('#authTitle').textContent = 'Buat password baru';
  $('#authSubtitle').textContent = 'Masukkan password baru untuk akun kamu.';
  notice('');
  history.replaceState(null, '', location.pathname + location.search);
}
$('#recoveryForm').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('#newPassword').value, pw2 = $('#newPassword2').value;
  if (pw.length < 8) return notice('Password minimal 8 karakter.', true);
  if (pw !== pw2) return notice('Kedua password tidak sama.', true);
  notice('Menyimpan password baru...');
  const { data, error } = await supabase.auth.updateUser({ password: pw });
  if (error) return notice(error.message || 'Gagal menyimpan password.', true);
  recovering = false;
  setRecoveryUi(false);
  $('#recoveryForm').reset();
  try {
    if (data.user?.email_confirmed_at) await enterApp(data.user);
    else { showAuthMode('login'); notice('Password diperbarui. Silakan masuk.'); }
  } catch (err) { notice(err.message, true); }
});
supabase.auth.onAuthStateChange(async (event, session) => {
  if (event === 'PASSWORD_RECOVERY') { startRecovery(); return; }
  if (recovering) return;
  if (session?.user && session.user.email_confirmed_at) {
    if (!user || user.id !== session.user.id) { try { await enterApp(session.user); } catch (e) { notice(e.message, true); } }
  } else if (!session) { user = null; profile = null; showAuth(); }
});
const { data: initial } = await supabase.auth.getSession();
if (recovering) { startRecovery(); }
else if (initial.session?.user?.email_confirmed_at) { try { await enterApp(initial.session.user); } catch (e) { notice(e.message, true); } }
if (location.hash.includes('error_description')) { const expired=/error_code=otp_expired/.test(location.hash); showAuthMode('login'); notice(expired ? 'Link verifikasi sudah kedaluwarsa atau sudah pernah dipakai. Coba langsung Masuk; kalau belum terverifikasi, daftar ulang untuk dapat link baru.' : decodeURIComponent(location.hash.split('error_description=')[1]?.split('&')[0].replaceAll('+',' ') || 'Verifikasi gagal.'), true); try{history.replaceState(null,'',location.pathname);}catch(_){} }

$('#copyCode').addEventListener('click', async () => { await navigator.clipboard.writeText(profile.friend_code); $('#copyCode').textContent='✓'; setTimeout(()=>{$('#copyCode').innerHTML=ICON_COPY;},1200); });

document.querySelectorAll('.nav').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.nav').forEach(x=>x.classList.toggle('active',x===b));
  const friendsMode=b.dataset.panel==='friends';
  $('#friendsPanel').classList.toggle('hidden',!friendsMode);
  $('#chatPanel').classList.toggle('hidden',friendsMode);
}));
$('#chatSoundToggle')?.addEventListener('click',toggleChatSound);
$('#newChat').addEventListener('click', showFriendsPanel);
$('#emptyNewChat').addEventListener('click', showFriendsPanel);
function showFriendsPanel(){ document.querySelector('[data-panel="friends"]').click(); }

async function loadFriends() {
  const [{data: reqs,error:rErr},{data: links,error:lErr}] = await Promise.all([
    supabase.from('friend_requests').select('*').eq('receiver_id',user.id).eq('status','pending'),
    supabase.from('friendships').select('*').or(`user_low.eq.${user.id},user_high.eq.${user.id}`)
  ]);
  if (rErr) throw rErr; if (lErr) throw lErr;
  const ids=[...new Set([...(reqs||[]).map(x=>x.sender_id),...(links||[]).map(x=>x.user_low===user.id?x.user_high:x.user_low)])];
  const {data: people,error}=ids.length?await supabase.from('profiles').select('id,display_name,username,avatar_url,friend_code,color').in('id',ids):{data:[],error:null};
  if(error)throw error;
  const byId=Object.fromEntries((people||[]).map(p=>[p.id,p]));
  friends=(links||[]).map(x=>byId[x.user_low===user.id?x.user_high:x.user_low]).filter(Boolean);
  $('#incomingList').replaceChildren(...(reqs||[]).map(req=>friendRequestRow(req,byId[req.sender_id])));
  $('#friendsList').replaceChildren(...friends.map(p=>friendRow(p)));
  $('#requestCount').textContent=reqs?.length||0; $('#requestCount').classList.toggle('hidden',!reqs?.length);
}
function friendRow(p){const row=document.createElement('div');row.className='list-row';row.innerHTML='<div class="avatar"></div><div class="details"><strong></strong><small></small></div><button class="ghost chat-action" type="button">Chat</button>';row.querySelector('.avatar').textContent=(p.display_name||'b')[0].toUpperCase();row.querySelector('.avatar').dataset.color=p.color||'';row.querySelector('strong').textContent=p.display_name||'Teman';row.querySelector('small').textContent=p.username?'@'+p.username:p.friend_code;const button=row.querySelector('button');button.onclick=()=>openDirect(p,button);return row;}
function friendRequestRow(req,p){const row=document.createElement('div');row.className='list-row';row.innerHTML='<div class="avatar"></div><div class="details"><strong></strong><small>Ingin berteman</small></div><div class="friend-actions"><button class="accept">Terima</button><button class="reject">Tolak</button></div>';row.querySelector('.avatar').textContent=(p?.display_name||'?')[0].toUpperCase();row.querySelector('.avatar').dataset.color=p?.color||'';row.querySelector('strong').textContent=p?.display_name||'Pengguna balBul';row.querySelector('.accept').onclick=()=>respondRequest(req,p,true);row.querySelector('.reject').onclick=()=>respondRequest(req,p,false);return row;}
async function respondRequest(req,p,accept){let error;if(accept){({error}=await supabase.rpc('accept_friend_request',{p_request_id:req.id}));}else{({error}=await supabase.from('friend_requests').update({status:'rejected',responded_at:new Date().toISOString()}).eq('id',req.id));}if(error)return alert(error.message);await loadFriends();if(accept&&p)await openDirect(p);}
$('#friendForm').addEventListener('submit',async e=>{e.preventDefault();const code=$('#friendCode').value.trim().toUpperCase();const {data:target,error}=await supabase.from('profiles').select('id,display_name,friend_code').eq('friend_code',code).maybeSingle();if(error)return alert(error.message);if(!target)return alert('Kode teman tidak ditemukan.');if(target.id===user.id)return alert('Itu kode kamu sendiri 😄');const {error:err}=await supabase.from('friend_requests').insert({sender_id:user.id,receiver_id:target.id});if(err)return alert(err.code==='23505'?'Permintaan sudah pernah dikirim.':err.message);$('#friendCode').value='';alert('Permintaan pertemanan dikirim!');});

async function loadConversations(){
  const {data: memberships,error}=await supabase.from('conversation_members').select('conversation_id').eq('user_id',user.id);
  if(error)throw error;
  const ids=[...new Set((memberships||[]).map(x=>x.conversation_id))];
  if(!ids.length){conversations=[];renderConversations();return;}
  const {data: rows,error:e}=await supabase.from('conversations').select('*').in('id',ids).order('created_at',{ascending:false});
  if(e)throw e;
  const {data: members,error:mErr}=await supabase.from('conversation_members').select('conversation_id,user_id').in('conversation_id',ids);
  if(mErr)throw mErr;
  // Chat langsung yang ditinggal temannya: pasangan tetap bisa dikenali dari direct_key.
  const keyOther=c=>c.kind==='direct'&&c.direct_key?c.direct_key.split(':').find(x=>x!==user.id):null;
  const otherIds=[...new Set([...(members||[]).filter(x=>x.user_id!==user.id).map(x=>x.user_id),...(rows||[]).map(keyOther).filter(Boolean)])];
  const {data: people,error:pErr}=otherIds.length?await supabase.from('profiles').select('id,display_name,color').in('id',otherIds):{data:[],error:null};
  if(pErr)throw pErr;
  const byId=Object.fromEntries((people||[]).map(p=>[p.id,p]));
  const mapped=(rows||[]).map(conv=>{let other=(members||[]).filter(m=>m.conversation_id===conv.id&&m.user_id!==user.id).map(m=>byId[m.user_id]).filter(Boolean);if(!other.length&&keyOther(conv)&&byId[keyOther(conv)])other=[byId[keyOther(conv)]];return {...conv,other};});
  // Existing duplicate direct threads are represented by one row per friend.
  const seen=new Set();
  conversations=mapped.filter(conv=>{
    if(conv.kind!=='direct')return true;
    const otherId=conv.other[0]?.id;
    if(!otherId)return true;
    if(seen.has(otherId))return false;
    seen.add(otherId);return true;
  });
  if(activeConversation&&!conversations.some(x=>x.id===activeConversation.id))activeConversation=null;
  renderConversations();
  openPendingChat();
}
function groupEmoji(c){const m=String(c?.title||'').match(/^(\p{Extended_Pictographic}\uFE0F?)/u);return m?m[1]:'👥';}
function convName(c){if(c?.kind==='group')return String(c.title||'Grup proyek').replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u,'')||'Grup proyek';return c?.other?.[0]?.display_name||'Percakapan';}
function renderConversations(){const list=$('#conversationList');list.replaceChildren();if(!conversations.length){const p=document.createElement('p');p.className='muted';p.textContent='Belum ada percakapan. Tambah teman dulu, yuk.';list.append(p);return;}for(const c of conversations){const p=c.kind==='group'?null:c.other[0];const row=document.createElement('div');row.className='list-row'+(c.kind==='group'?' is-group':'')+(activeConversation?.id===c.id?' selected':'')+(unreadChats[c.id]?' has-unread':'');row.innerHTML='<div class="avatar"></div><div class="details"><strong></strong><small>'+(c.kind==='group'?'Grup proyek · '+(c.other.length+1)+' anggota':'Mulai ngobrol')+'</small></div>'+(unreadChats[c.id]?'<i class="unread-dot" aria-label="Pesan belum dibaca"></i>':'');const av=row.querySelector('.avatar');if(c.kind==='group')paintGroupAvatar(av,c);else{av.textContent=(p?.display_name||'b')[0].toUpperCase();av.dataset.color=p?.color||'';}row.querySelector('strong').textContent=convName(c);row.onclick=()=>openConversation(c);list.append(row);}}
async function openDirect(p,button){
  if(openingDirectIds.has(p.id))return;
  openingDirectIds.add(p.id);
  const original=button?.textContent;
  if(button){button.disabled=true;button.textContent='Membuka…';button.classList.add('is-loading');}
  try{
    const {data:conversationId,error}=await supabase.rpc('open_direct_conversation',{p_friend_id:p.id});
    if(error)throw error;
    await loadConversations();
    const conversation=conversations.find(x=>x.id===conversationId)||conversations.find(x=>x.kind==='direct'&&x.other.some(y=>y.id===p.id));
    hubPanel('chats');if(conversation)await openConversation(conversation);
  }catch(err){alert(err.message||'Gagal membuka chat.');}
  finally{openingDirectIds.delete(p.id);if(button){button.disabled=false;button.textContent=original||'Chat';button.classList.remove('is-loading');}}
}
async function openConversation(c){
  activeConversation=c;setUnread(c.id,false);openChatRoomUi();
  $('#emptyChat').classList.add('hidden');$('#activeChat').classList.remove('hidden');
  const p=c.kind==='group'?null:c.other[0];$('#chatTitle').textContent=convName(c);$('#chatStatus').textContent=c.kind==='group'?['Kamu',...c.other.map(x=>x.display_name||'Teman')].join(', '):'Percakapan balBul';if(c.kind==='group')paintGroupAvatar($('#chatAvatar'),c);else{$('#chatAvatar').classList.remove('has-photo');$('#chatAvatar').style.backgroundImage='';$('#chatAvatar').textContent=(p?.display_name||'b')[0].toUpperCase();}if(c.kind!=='group')$('#chatAvatar').dataset.color=p?.color||'#35e0ff';
  let leave=$('#leaveChat');if(leave)leave.classList.toggle('hidden',c.kind==='group');if(!leave&&c.kind!=='group'){leave=document.createElement('button');leave.id='leaveChat';leave.className='chat-leave-btn';leave.type='button';leave.textContent='Hapus chat';$('#activeChat .room-head').append(leave);leave.onclick=leaveCurrentConversation;}
  renderConversations();
  if(messageChannel){await supabase.removeChannel(messageChannel);messageChannel=null;}
  if(receiptChannel){await supabase.removeChannel(receiptChannel);receiptChannel=null;}
  const {data: members,error:memberError}=await supabase.from('conversation_members').select('user_id,last_read_at').eq('conversation_id',c.id);
  if(memberError)console.warn('Gagal memuat status baca:',memberError.message);
  conversationMembers=members||[];
  await loadMessages(c.id);
  await markConversationRead(c.id);
  messageChannel=supabase.channel('web-chat-'+c.id+'-'+user.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+c.id},payload=>receiveConversationMessage(payload.new))
    .subscribe();
  receiptChannel=supabase.channel('web-receipts-'+c.id+'-'+user.id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'conversation_members',filter:'conversation_id=eq.'+c.id},async payload=>{
      const idx=conversationMembers.findIndex(x=>x.user_id===payload.new.user_id);
      if(idx>=0)conversationMembers[idx]=payload.new;else conversationMembers.push(payload.new);
      renderAllReadStatuses();
    }).subscribe();
}
async function leaveCurrentConversation(){
  if(!activeConversation||!confirm('Hapus chat ini dari daftar kamu? Riwayat pesan temanmu tidak akan dihapus.'))return;
  const id=activeConversation.id;
  const {error}=await supabase.from('conversation_members').delete().eq('conversation_id',id).eq('user_id',user.id);
  if(error){alert(error.message);return;}
  if(messageChannel){await supabase.removeChannel(messageChannel);messageChannel=null;}
  if(receiptChannel){await supabase.removeChannel(receiptChannel);receiptChannel=null;}
  conversationMembers=[];activeConversation=null;closeChatRoomUi();$('#activeChat').classList.add('hidden');$('#emptyChat').classList.remove('hidden');
  await loadConversations();
}
async function loadMessages(id){
  const {data,error}=await supabase.from('messages').select('*').eq('conversation_id',id).order('created_at',{ascending:true}).limit(150);
  if(error)return alert(error.message);
  $('#messages').replaceChildren();(data||[]).forEach(appendMessage);renderAllReadStatuses();$('#messages').scrollTop=$('#messages').scrollHeight;
}
// Pembatas tanggal di chat: "Hari ini", "Kemarin", lalu "Senin, 8 Desember 2026".
function chatDayKey(iso){const d=new Date(iso);return Number.isNaN(d.getTime())?'':d.getFullYear()+'-'+d.getMonth()+'-'+d.getDate();}
function chatDayLabel(iso){
  const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';
  const midnight=x=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((midnight(new Date())-midnight(d))/86400000);
  if(diff===0)return 'Hari ini';
  if(diff===1)return 'Kemarin';
  return d.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
}
function ensureChatDay(iso){
  const box=$('#messages');if(!box||!iso)return;
  const key=chatDayKey(iso);if(!key)return;
  const bubbles=box.querySelectorAll('.bubble');
  const last=bubbles[bubbles.length-1];
  if(last&&chatDayKey(last.dataset.createdAt)===key)return;
  if(!last&&box.querySelector('.chat-day[data-day="'+key+'"]'))return;
  const sep=document.createElement('div');sep.className='chat-day';sep.dataset.day=key;
  const span=document.createElement('span');span.textContent=chatDayLabel(iso);sep.append(span);box.append(sep);
}
function getPeerReadAt(){const peers=conversationMembers.filter(m=>m.user_id!==user?.id);if(!peers.length||peers.some(m=>!m.last_read_at))return null;return peers.map(m=>m.last_read_at).sort()[0]||null;}
function setMessageStatus(el,status){
  if(!el)return;el.dataset.status=status;
  let meta=el.querySelector('.message-meta');
  if(!meta){meta=document.createElement('div');meta.className='message-meta';el.append(meta);}
  const time=el.dataset.timeLabel||'';
  const labels={pending:'◷ Mengirim',failed:'Gagal · klik untuk coba lagi',sent:'✓ Terkirim',read:'✓✓ Dibaca'};
  meta.innerHTML='<time></time><span class="delivery-status"></span>';
  meta.querySelector('time').textContent=time;
  const mark=meta.querySelector('.delivery-status');mark.textContent=labels[status]||'';
  mark.className='delivery-status '+status;
}
function renderAllReadStatuses(){
  const readAt=getPeerReadAt();
  document.querySelectorAll('#messages .bubble.mine[data-status="sent"],#messages .bubble.mine[data-status="read"]').forEach(el=>{
    const created=Date.parse(el.dataset.createdAt||'');
    setMessageStatus(el,readAt&&created&&Date.parse(readAt)>=created?'read':'sent');
  });
}
  function renderChatBody(text){
    const body=document.createElement('div');body.className='message-body';
    const links=window.BalbulShareCard?.links(text)||[];let at=0;
    for(const item of links){if(item.start>at)body.append(document.createTextNode(text.slice(at,item.start)));const anchor=document.createElement('a');anchor.href=item.url;anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.textContent=item.url;body.append(anchor);at=item.end;}
    if(at<text.length)body.append(document.createTextNode(text.slice(at)));
    if(links.length){const item=links[0],card=document.createElement('a');card.className='share-link-preview';card.href=item.url;card.target='_blank';card.rel='noopener noreferrer';const thumb=document.createElement('span');thumb.className='share-link-thumb';thumb.textContent=item.host.slice(0,1).toUpperCase();const copy=document.createElement('span');copy.className='share-link-copy';const host=document.createElement('strong');host.textContent=item.host;const url=document.createElement('small');url.textContent=item.url;copy.append(host,url);card.append(thumb,copy);body.append(card);}
    return body;
  }
  function appendMessage(m){
  if(!activeConversation||m.conversation_id!==activeConversation.id)return;
    let existing=$('#messages').querySelector('[data-id="'+m.id+'"]');
  if(!existing&&m.sender_id===user.id){
      existing=[...$('#messages').querySelectorAll('.bubble.mine[data-status="pending"]')].find(el=>el.dataset.rawBody===m.body);
    if(existing){existing.dataset.id=m.id;existing.dataset.createdAt=m.created_at;existing.dataset.timeLabel=new Date(m.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});setMessageStatus(existing,'sent');renderAllReadStatuses();return;}
  }
  if(existing)return;
    const el=document.createElement('div');el.className='bubble'+(m.sender_id===user.id?' mine':'');el.dataset.id=m.id;el.dataset.createdAt=m.created_at;el.dataset.rawBody=m.body;
  el.dataset.timeLabel=new Date(m.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
    if(activeConversation?.kind==='group'&&m.sender_id!==user.id){const who=document.createElement('b');who.className='bubble-sender';who.textContent=activeConversation.other.find(x=>x.id===m.sender_id)?.display_name||'Teman';el.append(who);}
    let body;
    const share=window.BalbulShareCard?.parse(m.body);
    if(share){
      body=document.createElement('div');body.className='message-body';
      const card=document.createElement('article');card.className='share-message-card';
      const heading=document.createElement('strong');heading.textContent=`Ada File dari ${share.sender} !!`;
      const scan=document.createElement('b');scan.textContent='Scan me!';
      const name=document.createElement('small');name.textContent=share.name;
      const size=document.createElement('small');size.textContent=window.BalbulShareCard.formatSize(share.size);
      const qr=document.createElement('img');qr.src=share.qr;qr.alt='QR untuk mengunduh file';
      const link=document.createElement('a');link.href=share.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Download file';
      const expires=document.createElement('small');expires.textContent=`Link aktif 10 menit · sampai ${new Date(share.expiresAt).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}`;
      card.append(heading,scan,name,size,qr,link,expires);body.append(card);
    }else body=renderChatBody(m.body);
    el.append(body);
  ensureChatDay(m.created_at);
  $('#messages').append(el);
  if(m.sender_id===user.id)setMessageStatus(el,'sent');else{setMessageStatus(el,'received');markConversationRead(m.conversation_id);}
  $('#messages').scrollTop=$('#messages').scrollHeight;
  renderAllReadStatuses();
}
function receiveConversationMessage(message){
  if(!message?.id||seenMessageIds.has(message.id))return;
  seenMessageIds.add(message.id);if(seenMessageIds.size>500)seenMessageIds.delete(seenMessageIds.values().next().value);
  if(message.sender_id===user.id){appendMessage(message);return;}
  if(appView.classList.contains('hidden')||$('#activeChat').classList.contains('hidden')){setUnread(message.conversation_id,true);playIncomingSound();return;}
  appendMessage(message);playIncomingSound();
}
async function markConversationRead(conversationId){
  if(!user||!conversationId||document.visibilityState==='hidden'||appView.classList.contains('hidden')||$('#activeChat').classList.contains('hidden')||activeConversation?.id!==conversationId)return;
  const now=new Date().toISOString();
  const {error}=await supabase.from('conversation_members').update({last_read_at:now}).eq('conversation_id',conversationId).eq('user_id',user.id);
  if(!error){const me=conversationMembers.find(m=>m.user_id===user.id);if(me)me.last_read_at=now;}
  else console.warn('Gagal memperbarui status baca:',error.message);
}
async function retryWebMessage(el,body,conversationId){
  if(!el||el.dataset.status!=='failed')return;
  setMessageStatus(el,'pending');
  const {data,error}=await supabase.from('messages').insert({conversation_id:conversationId,sender_id:user.id,body}).select().single();
  if(error){setMessageStatus(el,'failed');return;}
  el.dataset.id=data.id;el.dataset.createdAt=data.created_at;el.dataset.timeLabel=new Date(data.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});setMessageStatus(el,'sent');renderAllReadStatuses();
}
$('#messageForm').addEventListener('submit',async e=>{
  e.preventDefault();if(!activeConversation)return;
  const input=$('#messageInput'),body=input.value.trim();if(!body)return;
  const conversationId=activeConversation.id,tempId='pending-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  input.value='';
  const el=document.createElement('div');el.className='bubble mine';el.dataset.id=tempId;el.dataset.createdAt=new Date().toISOString();el.dataset.timeLabel=new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
  el.dataset.rawBody=body;el.append(renderChatBody(body));ensureChatDay(el.dataset.createdAt);$('#messages').append(el);setMessageStatus(el,'pending');$('#messages').scrollTop=$('#messages').scrollHeight;input.focus();
  const {data,error}=await supabase.from('messages').insert({conversation_id:conversationId,sender_id:user.id,body}).select().single();
  if(error){setMessageStatus(el,'failed');el.querySelector('.delivery-status').addEventListener('click',()=>retryWebMessage(el,body,conversationId));el.querySelector('.delivery-status').title=error.message;return;}
  el.dataset.id=data.id;el.dataset.createdAt=data.created_at;el.dataset.timeLabel=new Date(data.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});setMessageStatus(el,'sent');renderAllReadStatuses();
});

// When the user returns to the active conversation, refresh the read receipt.
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&activeConversation)markConversationRead(activeConversation.id);});
window.addEventListener('focus',()=>{if(activeConversation)markConversationRead(activeConversation.id);});


// Di HP, ruang chat dibuka layar penuh supaya kolom ketik tidak tertutup toolbar browser.
const phoneChat=()=>window.matchMedia('(max-width:650px)').matches;
function openChatRoomUi(){if(!phoneChat())return;$('#chatPanel').classList.add('chat-open');document.body.classList.add('chat-open');}
function closeChatRoomUi(){$('#chatPanel').classList.remove('chat-open');document.body.classList.remove('chat-open');}
$('#chatBack')?.addEventListener('click',closeChatRoomUi);
const ICON_COPY=$('#copyCode')?.innerHTML||'';
function hubPanel(name){closeChatRoomUi();if(name==='profile')refreshPushUi();for(const [k,s] of Object.entries({tasks:'#tasksPanel',ai:'#aiPanel',chats:'#chatPanel',friends:'#friendsPanel',profile:'#profilePanel'}))$(s).classList.toggle('hidden',k!==name);document.querySelectorAll('.nav[data-panel]').forEach(b=>b.classList.toggle('active',b.dataset.panel===name));if(name==='tasks')loadHubTasks();if(name==='profile')renderHubProfile();if(name==='ai')openAIPanel();}
document.querySelectorAll('.nav[data-panel]').forEach(b=>b.addEventListener('click',()=>hubPanel(b.dataset.panel)));
function renderHubProfile(){if(!profile)return;const n=profile.display_name||'BalBul User';$('#profileDisplayName').textContent=n;$('#profileEmail').textContent=user.email||'';$('#profileFriendCode').textContent=profile.friend_code||'';const largeAvatar=$('#profileAvatarLarge');largeAvatar.textContent=n[0].toUpperCase();largeAvatar.dataset.color=profile.color||'#35e0ff';$('#profileNameInput').value=n;$('#profileUsernameInput').value=profile.username||'';requestAnimationFrame(paintAvatars);}
$('#profileForm').addEventListener('submit',async e=>{e.preventDefault();const display_name=$('#profileNameInput').value.trim(),username=$('#profileUsernameInput').value.trim().toLowerCase()||null,msg=$('#profileMessage');if(username&&!/^[a-z0-9_]{3,24}$/.test(username)){msg.textContent='Username 3–24 karakter: huruf, angka, underscore.';return;}const {data,error}=await supabase.from('profiles').update({display_name,username}).eq('id',user.id).select().single();if(error){msg.textContent=error.code==='23505'?'Username sudah dipakai.':error.message;return;}profile=data;$('#helloName').textContent=display_name;$('#myName').textContent=display_name;$('#myAvatar').textContent=display_name[0].toUpperCase();msg.textContent='Profil diperbarui.';});
function toLocalDateTime(value){if(!value)return '';const d=new Date(new Date(value).getTime()-new Date(value).getTimezoneOffset()*60000);return d.toISOString().slice(0,16);}
function taskWhen(t){return t.kind==='reminder'?(t.reminder_at||null):(t.due_at||null);}
function openHubTask(t=null){editingTaskId=t?.id||null;$('#taskForm').classList.remove('hidden');$('#taskFormTitle').textContent=t?'Edit tugas / pengingat':'Tugas atau pengingat baru';$('#taskTitle').value=t?.title||'';$('#taskDescription').value=t?.description||'';$('#taskKind').value=t?.kind||'reminder';$('#taskRepeat').value=t?.repeat||'none';$('#taskRepeat').disabled=$('#taskKind').value!=='reminder';$('#taskDue').value=toLocalDateTime(taskWhen(t||{}));$('#taskPriority').value=t?.priority||'medium';fillTaskProjectSelect(t?t.project_id:(projectById(activeProject)?activeProject:''));$('#saveTask').textContent=t?'Simpan perubahan':'Simpan';}
$('#taskKind').onchange=()=>{$('#taskRepeat').disabled=$('#taskKind').value!=='reminder';if($('#taskKind').value==='task')$('#taskRepeat').value='none';};
$('#addTaskBtn').onclick=()=>openHubTask();$('#cancelTask').onclick=()=>{$('#taskForm').reset();$('#taskForm').classList.add('hidden');editingTaskId=null;};
document.querySelectorAll('.task-filter').forEach(b=>b.onclick=()=>{taskFilter=b.dataset.filter;document.querySelectorAll('.task-filter').forEach(x=>x.classList.toggle('active',x===b));renderHubTasks();});
$('#taskForm').addEventListener('submit',async e=>{e.preventDefault();const when=$('#taskDue').value,kind=$('#taskKind').value,stamp=when?new Date(when).toISOString():null,p={title:$('#taskTitle').value.trim(),description:$('#taskDescription').value.trim()||null,kind,repeat:kind==='reminder'?$('#taskRepeat').value:'none',due_at:kind==='task'?stamp:null,reminder_at:kind==='reminder'?stamp:null,priority:$('#taskPriority').value,updated_at:new Date().toISOString()};if(projectsSupported&&projects.length)p.project_id=$('#taskProject').value||null;if(kind==='reminder'&&!stamp){alert('Pilih tanggal dan waktu pengingat.');return;}$('#saveTask').disabled=true;let r=editingTaskId?await supabase.from('tasks').update(p).eq('id',editingTaskId):await supabase.from('tasks').insert({...p,owner_id:user.id,created_by:user.id,status:'pending',visibility:'personal'});$('#saveTask').disabled=false;if(r.error){alert(r.error.message);return;}$('#cancelTask').click();await loadHubTasks();});
// Proyek (folder) — tugas milik sendiri + tugas teman di proyek yang dibagi.
const projectById=id=>projects.find(p=>p.id===id);
const PROJECT_PHOTO_MAX=12*1024*1024; // batas file yang boleh dipilih (sebelum dikompres)
const PROJECT_PHOTO_SIZE=512;         // foto disimpan 512x512, cukup untuk avatar folder & grup
// Foto dikompres di browser sebelum diunggah: dipotong persegi (bagian tengah), dikecilkan
// ke 512px, lalu disimpan sebagai WebP. Hasilnya biasanya di bawah 100 KB.
async function compressProjectPhoto(file){
  const fallbackExt=()=>(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,4)||'jpg';
  try{
    const bitmap=await createImageBitmap(file);
    const side=Math.min(bitmap.width,bitmap.height);
    const sx=(bitmap.width-side)/2,sy=(bitmap.height-side)/2;
    const size=Math.min(PROJECT_PHOTO_SIZE,side);
    const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;
    canvas.getContext('2d').drawImage(bitmap,sx,sy,side,side,0,0,size,size);
    bitmap.close?.();
    const toBlob=(type,q)=>new Promise(res=>canvas.toBlob(res,type,q));
    const blob=(await toBlob('image/webp',0.82))||(await toBlob('image/jpeg',0.82));
    if(!blob)return{blob:file,ext:fallbackExt()};
    return{blob,ext:blob.type==='image/webp'?'webp':'jpg'};
  }catch(_){return{blob:file,ext:fallbackExt()};}
}
// Avatar proyek: foto kalau ada, kalau tidak emoji-nya.
function projectAvatarEl(p,cls=''){
  const el=document.createElement('span');el.className='project-avatar'+(cls?' '+cls:'');
  if(p?.image_url){el.classList.add('has-photo');el.style.backgroundImage='url("'+p.image_url+'")';}
  else el.textContent=p?.emoji||'📁';
  return el;
}
function projectForConversation(c){return c?.project_id?projects.find(x=>x.id===c.project_id)||null:null;}
// Foto grup chat memakai foto proyeknya.
function paintGroupAvatar(el,c){
  if(!el)return;
  const project=projectForConversation(c);
  el.dataset.color='';
  if(project?.image_url){el.classList.add('has-photo');el.style.backgroundImage='url("'+project.image_url+'")';el.textContent='';}
  else{el.classList.remove('has-photo');el.style.backgroundImage='';el.textContent=project?.emoji||groupEmoji(c);}
}
// Unggah/hapus foto proyek di bucket publik 'project-photos'.
async function saveProjectPhoto(projectId,file,cleared){
  try{
    let imageUrl=null;
    if(file){
      const {blob,ext}=await compressProjectPhoto(file);
      if(blob.size>3*1024*1024)return{ok:false,message:'Foto terlalu besar dan gagal dikompres. Coba foto lain.'};
      const path=projectId+'/'+Date.now()+'.'+ext;
      const {error}=await supabase.storage.from('project-photos').upload(path,blob,{contentType:blob.type||'image/jpeg',upsert:true});
      if(error)return{ok:false,message:error.message};
      imageUrl=supabase.storage.from('project-photos').getPublicUrl(path).data.publicUrl;
    }else if(!cleared)return{ok:true};
    const {error}=await supabase.from('projects').update({image_url:imageUrl,updated_at:new Date().toISOString()}).eq('id',projectId);
    if(error)return{ok:false,message:error.message};
    return{ok:true};
  }catch(err){return{ok:false,message:err?.message||'Gagal menyimpan foto.'};}
}
async function loadHubTasks(){if(!user)return;$('#taskSyncStatus').textContent='● Memuat…';
  const [own,proj]=await Promise.all([supabase.from('tasks').select('*').eq('owner_id',user.id).eq('visibility','personal').order('created_at',{ascending:false}),projectsSupported?supabase.from('projects').select('*').order('created_at',{ascending:true}):Promise.resolve({data:[],error:null})]);
  if(own.error){$('#taskSyncStatus').textContent='● Gagal sinkron';$('#taskList').textContent=own.error.message;return;}
  if(proj.error){projectsSupported=false;projects=[];}else projects=proj.data||[];
  let others=[],members=[];
  const ids=projects.map(p=>p.id);
  if(ids.length){const [o,m]=await Promise.all([supabase.from('tasks').select('*').in('project_id',ids).neq('owner_id',user.id).order('created_at',{ascending:false}),supabase.from('project_members').select('*').in('project_id',ids)]);others=o.data||[];members=m.data||[];}
  projectMembers=members;
  const need=[...new Set([...members.map(m=>m.user_id),...projects.map(p=>p.owner_id),...others.map(t=>t.owner_id)])].filter(id=>id!==user.id&&!projectPeople[id]);
  if(need.length){const {data}=await supabase.from('profiles').select('id,display_name,color').in('id',need);for(const p of data||[])projectPeople[p.id]=p;}
  personalTasks=[...(own.data||[]),...others];
  if(activeProject!=='all'&&activeProject!=='none'&&!projectById(activeProject))activeProject='all';
  renderHubTasks();$('#taskSyncStatus').textContent='● Tersinkron';}
function personName(id){if(id===user?.id)return 'Kamu';return projectPeople[id]?.display_name||friends.find(f=>f.id===id)?.display_name||'Teman';}
function projectStats(id){const list=personalTasks.filter(t=>t.project_id===id);const todos=list.filter(t=>t.kind==='task');const base=todos.length?todos:list;return {done:base.filter(t=>t.status==='completed').length,total:base.length,reminders:list.filter(t=>t.kind==='reminder').length};}
function deadlineText(iso){if(!iso)return '';const ms=new Date(iso)-Date.now(),day=86400000;const when=new Date(iso).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'});if(ms<0)return '⚠️ Lewat deadline · '+when;const d=Math.floor(ms/day);if(d===0){const h=Math.max(1,Math.round(ms/3600000));return '⏰ Tinggal '+h+' jam · '+when;}return '⏳ Tinggal '+d+' hari · '+when;}
function renderProjectBar(){const bar=$('#projectBar');if(!bar)return;bar.replaceChildren();if(!projectsSupported){bar.classList.add('hidden');return;}bar.classList.remove('hidden');
  const chip=(key,label,sub,cls='',project=null)=>{const b=document.createElement('button');b.type='button';b.className='project-chip'+(activeProject===key?' active':'')+(cls?' '+cls:'');if(project)b.append(projectAvatarEl(project,'tiny'));const l=document.createElement('span');l.textContent=label;b.append(l);if(sub){const sm=document.createElement('small');sm.textContent=sub;b.append(sm);}b.onclick=()=>{activeProject=key;$('#projectForm').classList.add('hidden');renderHubTasks();};return b;};
  bar.append(chip('all','Semua',''),chip('none','Umum',''));
  const visible=projects.filter(p=>showArchived||!p.archived);
  for(const p of visible){const st=projectStats(p.id);const late=p.deadline&&new Date(p.deadline)<Date.now()&&st.done<st.total;const soon=p.deadline&&!late&&new Date(p.deadline)-Date.now()<3*86400000;bar.append(chip(p.id,p.image_url?p.title:p.emoji+' '+p.title,st.total?st.done+'/'+st.total:'',(p.archived?'archived ':'')+(late?'late':soon?'soon':''),p.image_url?p:null));}
  const archivedCount=projects.filter(p=>p.archived).length;
  if(archivedCount){const a=document.createElement('button');a.type='button';a.className='project-chip ghosty';a.textContent=showArchived?'Sembunyikan arsip':'Arsip ('+archivedCount+')';a.onclick=()=>{showArchived=!showArchived;renderHubTasks();};bar.append(a);}
  const add=document.createElement('button');add.type='button';add.className='project-chip add';add.textContent='＋ Proyek';add.onclick=()=>openProjectForm();bar.append(add);}
function openProjectForm(p=null){editingProjectId=p?.id||null;setProjectPhotoPreview(p?.image_url||null,false);$('#projectForm').classList.remove('hidden');$('#projectFormTitle').textContent=p?'Edit proyek':'Proyek baru';$('#projectTitle').value=p?.title||'';$('#projectEmoji').value=p?.emoji||'📁';$('#projectDeadline').value=toLocalDateTime(p?.deadline);$('#saveProject').textContent=p?'Simpan':'Buat proyek';setTimeout(()=>$('#projectTitle').focus(),30);}
let projectPhotoFile=null,projectPhotoUrl=null,projectPhotoCleared=false;
function setProjectPhotoPreview(url,cleared){
  if(projectPhotoUrl&&projectPhotoUrl.startsWith('blob:'))URL.revokeObjectURL(projectPhotoUrl);
  projectPhotoFile=null;projectPhotoUrl=url||null;projectPhotoCleared=!!cleared;
  const btn=$('#projectPhotoBtn');if(!btn)return;
  btn.classList.toggle('has-photo',!!projectPhotoUrl);
  btn.style.backgroundImage=projectPhotoUrl?'url("'+projectPhotoUrl+'")':'';
  btn.textContent=projectPhotoUrl?'':'📷';
  if(projectPhotoUrl){const x=document.createElement('i');x.className='photo-x';x.title='Hapus foto';x.textContent='×';x.onclick=e=>{e.stopPropagation();setProjectPhotoPreview(null,true);};btn.append(x);}
}
$('#projectPhotoBtn')?.addEventListener('click',()=>$('#projectPhotoInput').click());
// Tampilan HP: tombol Home & Keluar ada di Profil, meneruskan ke tombol aslinya di topbar.
$('#profileGoHome')?.addEventListener('click',()=>$('#goHome')?.click());
$('#profileSignOut')?.addEventListener('click',()=>$('#signOut')?.click());
$('#projectPhotoInput')?.addEventListener('change',()=>{
  const input=$('#projectPhotoInput'),file=input.files?.[0];input.value='';
  if(!file)return;
  if(file.size>PROJECT_PHOTO_MAX){alert('Foto terlalu besar. Maksimal 12 MB.');return;}
  setProjectPhotoPreview(URL.createObjectURL(file),false);projectPhotoFile=file;
});
$('#cancelProject').onclick=()=>{$('#projectForm').reset();$('#projectForm').classList.add('hidden');editingProjectId=null;setProjectPhotoPreview(null,false);};
$('#projectForm').addEventListener('submit',async e=>{e.preventDefault();const title=$('#projectTitle').value.trim();if(!title)return;const dl=$('#projectDeadline').value;const row={title,emoji:$('#projectEmoji').value||'📁',deadline:dl?new Date(dl).toISOString():null,updated_at:new Date().toISOString()};$('#saveProject').disabled=true;const r=editingProjectId?await supabase.from('projects').update(row).eq('id',editingProjectId).select().single():await supabase.from('projects').insert({...row,owner_id:user.id}).select().single();if(r.error){$('#saveProject').disabled=false;alert(r.error.message);return;}if(projectPhotoFile||projectPhotoCleared){const photo=await saveProjectPhoto(r.data.id,projectPhotoFile,projectPhotoCleared);if(!photo.ok)alert('Proyek tersimpan, tapi fotonya gagal: '+photo.message);}$('#saveProject').disabled=false;$('#cancelProject').click();activeProject=r.data.id;await loadHubTasks();});
function renderProjectHead(){const head=$('#projectHead');if(!head)return;const p=projectById(activeProject);if(!p){head.classList.add('hidden');head.replaceChildren();return;}head.classList.remove('hidden');head.replaceChildren();
  const mine=p.owner_id===user.id;const st=projectStats(p.id);const pct=st.total?Math.round(st.done/st.total*100):0;
  const top=document.createElement('div');top.className='project-head-top';const ttl=document.createElement('div');ttl.className='project-head-title';const em=projectAvatarEl(p,'big');const tx=document.createElement('div');const h=document.createElement('h3');h.textContent=p.title+(p.archived?' (arsip)':'');const dl=document.createElement('small');dl.textContent=p.deadline?deadlineText(p.deadline):'Tanpa deadline';tx.append(h,dl);ttl.append(em,tx);
  const acts=document.createElement('div');acts.className='project-head-actions';const btn=(t,f,cls='')=>{const b=document.createElement('button');b.type='button';b.textContent=t;if(cls)b.className=cls;b.onclick=f;acts.append(b);};
  const grp=conversations.find(c=>c.project_id===p.id);if(grp)btn('Chat grup',()=>{hubPanel('chats');openConversation(grp);},'primary');
  btn('Edit',()=>openProjectForm(p));
  btn(p.archived?'Aktifkan':'Arsipkan',async()=>{const {error}=await supabase.from('projects').update({archived:!p.archived,updated_at:new Date().toISOString()}).eq('id',p.id);if(error)alert(error.message);else loadHubTasks();});
  if(mine)btn('Hapus',async()=>{if(!confirm('Hapus proyek "'+p.title+'"? To-do & reminder di dalamnya tidak ikut terhapus, pindah ke Umum.'))return;const {error}=await supabase.from('projects').delete().eq('id',p.id);if(error)alert(error.message);else{activeProject='all';loadHubTasks();}},'danger');
  else btn('Keluar',async()=>{if(!confirm('Keluar dari proyek "'+p.title+'"?'))return;const {error}=await supabase.from('project_members').delete().eq('project_id',p.id).eq('user_id',user.id);if(error)alert(error.message);else{activeProject='all';loadHubTasks();}},'danger');
  top.append(ttl,acts);
  const prog=document.createElement('div');prog.className='project-progress';const barEl=document.createElement('div');barEl.className='project-progress-bar';const fill=document.createElement('i');fill.style.width=pct+'%';barEl.append(fill);const lbl=document.createElement('small');lbl.textContent=st.total?(st.done+' dari '+st.total+' selesai · '+pct+'%'+(st.reminders?' · '+st.reminders+' reminder':'')):'Belum ada to-do. Tambahkan lewat tombol di atas atau BalBul AI.';prog.append(barEl,lbl);
  const mem=document.createElement('div');mem.className='project-members';const ids=[p.owner_id,...projectMembers.filter(m=>m.project_id===p.id).map(m=>m.user_id)];
  for(const id of ids){const chip=document.createElement('span');chip.className='member-chip';const av=document.createElement('div');av.className='avatar tiny';av.textContent=personName(id)[0].toUpperCase();av.dataset.color=(id===user.id?profile?.color:(projectPeople[id]?.color||friends.find(f=>f.id===id)?.color))||'#35e0ff';const nm=document.createElement('span');nm.textContent=personName(id)+(id===p.owner_id?' 👑':'');chip.append(av,nm);
    if(mine&&id!==user.id){const x=document.createElement('button');x.type='button';x.className='member-x';x.textContent='×';x.title='Keluarkan';x.onclick=async()=>{if(!confirm('Keluarkan '+personName(id)+' dari proyek?'))return;const {error}=await supabase.from('project_members').delete().eq('project_id',p.id).eq('user_id',id);if(error)alert(error.message);else loadHubTasks();};chip.append(x);}mem.append(chip);}
  if(mine){const can=friends.filter(f=>!ids.includes(f.id));if(can.length){const sel=document.createElement('select');sel.className='invite-select';const o0=document.createElement('option');o0.value='';o0.textContent='＋ Ajak teman…';sel.append(o0);for(const f of can){const o=document.createElement('option');o.value=f.id;o.textContent=f.display_name||'Teman';sel.append(o);}sel.onchange=async()=>{const id=sel.value;if(!id)return;sel.disabled=true;const {error}=await supabase.from('project_members').insert({project_id:p.id,user_id:id,added_by:user.id});sel.disabled=false;if(error)alert(error.code==='42501'?'Hanya bisa mengajak teman yang sudah berteman.':error.message);else loadHubTasks();};mem.append(sel);}else if(!friends.length){const sm=document.createElement('small');sm.className='muted';sm.textContent='Tambah teman dulu untuk kerja bareng.';mem.append(sm);}}
  head.append(top,prog,mem);requestAnimationFrame(paintAvatars);}
function fillTaskProjectSelect(selected){const wrap=$('#taskProjectWrap'),sel=$('#taskProject');if(!wrap||!sel)return;wrap.classList.toggle('hidden',!projectsSupported||!projects.length);sel.replaceChildren();const o=document.createElement('option');o.value='';o.textContent='Umum (tanpa proyek)';sel.append(o);for(const p of projects.filter(p=>!p.archived||p.id===selected)){const op=document.createElement('option');op.value=p.id;op.textContent=p.emoji+' '+p.title;sel.append(op);}sel.value=selected||'';}
function renderHubTasks(){renderProjectBar();renderProjectHead();const inView=personalTasks.filter(t=>activeProject==='all'||(activeProject==='none'?!t.project_id:t.project_id===activeProject));const pending=inView.filter(t=>t.status!=='completed'&&t.status!=='cancelled'),today=new Date().toDateString();$('#pendingTaskCount').textContent=pending.length;$('#todayTaskCount').textContent=pending.filter(t=>taskWhen(t)&&new Date(taskWhen(t)).toDateString()===today).length;$('#doneTaskCount').textContent=inView.filter(t=>t.status==='completed').length;{const allPending=personalTasks.filter(t=>t.status!=='completed'&&t.status!=='cancelled').length;$('#taskCount').textContent=allPending;$('#taskCount').classList.toggle('hidden',!allPending);}const rows=inView.filter(t=>taskFilter==='all'||(taskFilter==='completed'?t.status==='completed':t.status!=='completed'&&t.status!=='cancelled')),list=$('#taskList');list.replaceChildren();if(!rows.length){const e=document.createElement('div');e.className='task-empty';e.textContent=projectById(activeProject)?'Proyek ini masih kosong. Klik “Tambah reminder” atau minta BalBul AI.':'Belum ada tugas atau pengingat. Klik “Tambah reminder” untuk mencatat sesuatu.';list.append(e);return;}for(const t of rows){const card=document.createElement('article');card.className='task-card'+(t.status==='completed'?' is-complete':'');const done=document.createElement('button');done.className='task-check';done.textContent=t.status==='completed'?'✓':'';done.onclick=async()=>{const completed=t.status!=='completed';const {error}=await supabase.from('tasks').update({status:completed?'completed':'pending',completed_at:completed?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq('id',t.id);if(error)alert(error.message);else loadHubTasks();};const body=document.createElement('div');body.className='task-card-body';const title=document.createElement('strong');title.textContent=t.title;const desc=document.createElement('p');desc.textContent=t.description||'';const meta=document.createElement('div');meta.className='task-meta';const when=taskWhen(t),repeat={daily:' · tiap hari',weekdays:' · hari kerja',weekly:' · tiap minggu'}[t.repeat]||'';meta.textContent=(t.kind==='task'?'Tugas':'Pengingat')+' · '+(when?new Date(when).toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'}):'Tanpa jadwal')+repeat+' · '+({low:'Santai',medium:'Normal',high:'Penting',urgent:'Mendesak'}[t.priority]||'Normal');body.append(title);if(t.description)body.append(desc);if((activeProject==='all'&&t.project_id&&projectById(t.project_id))||t.owner_id!==user.id){const tag=document.createElement('div');tag.className='task-tags';if(activeProject==='all'&&t.project_id&&projectById(t.project_id)){const pt=document.createElement('button');pt.type='button';pt.className='task-project-tag';const pp=projectById(t.project_id);pt.textContent=pp.emoji+' '+pp.title;pt.onclick=()=>{activeProject=pp.id;renderHubTasks();};tag.append(pt);}if(t.owner_id!==user.id){const by=document.createElement('span');by.className='task-owner-tag';by.textContent='oleh '+personName(t.owner_id);tag.append(by);}body.append(tag);}body.append(meta);const actions=document.createElement('div');actions.className='task-actions';const edit=document.createElement('button');edit.textContent='Edit';edit.onclick=()=>openHubTask(t);const del=document.createElement('button');del.textContent='Hapus';del.onclick=async()=>{if(!confirm('Hapus tugas/pengingat ini?'))return;const {error}=await supabase.from('tasks').delete().eq('id',t.id).eq('owner_id',user.id);if(error)alert(error.message);else loadHubTasks();};actions.append(edit);if(t.owner_id===user.id)actions.append(del);card.append(done,body,actions);list.append(card);}}
async function startPersonalHubSync(){if(!user)return;await loadHubTasks();openPendingPanel();if(taskChannel)supabase.removeChannel(taskChannel);let reloadT=null;const reload=()=>{clearTimeout(reloadT);reloadT=setTimeout(()=>{loadHubTasks();loadConversations().catch(()=>{});},250);};taskChannel=supabase.channel('balbul-tasks-'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'tasks'},reload).on('postgres_changes',{event:'*',schema:'public',table:'projects'},reload).on('postgres_changes',{event:'*',schema:'public',table:'project_members'},reload).subscribe();}supabase.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_IN'&&session?.user){setTimeout(()=>startPersonalHubSync(),0);}});
if(user)startPersonalHubSync();


// ---- Web Push (notifikasi chat + reminder di HP / browser) ----
const VAPID_PUBLIC='BJDJ-z0pniySysQodWexW7ApIBMIY5izAZE-tTe5ZiIkLr7FCiqA1FhAopfjkJAnM8x8tFgN9IuNSRy-6yL5nwA';
const pushKey=()=>{const p='='.repeat((4-VAPID_PUBLIC.length%4)%4),b=(VAPID_PUBLIC+p).replace(/-/g,'+').replace(/_/g,'/'),r=atob(b);return Uint8Array.from(r,c=>c.charCodeAt(0));};
const isStandalone=()=>window.navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;
const isIOS=()=>/iphone|ipad|ipod/i.test(navigator.userAgent);
async function currentPushSub(){try{const reg=await navigator.serviceWorker.ready;return await reg.pushManager.getSubscription();}catch(_){return null;}}
async function refreshPushUi(){
  const hint=$('#pushHint'),btn=$('#pushToggle');if(!hint||!btn)return;
  btn.disabled=false;
  if(!('serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window)){
    btn.classList.add('hidden');
    hint.textContent=isIOS()?'Di iPhone: buka web ini lewat Safari, tekan Share → Add to Home Screen, lalu buka balBul dari ikon di Home Screen. Setelah itu tombol notifikasi muncul di sini.':'Browser ini belum mendukung notifikasi.';return;}
  btn.classList.remove('hidden');
  if(Notification.permission==='denied'){btn.disabled=true;hint.textContent='Notifikasi diblokir. Aktifkan lagi lewat Pengaturan → Notifikasi → balBul.';btn.textContent='Notifikasi diblokir';return;}
  const sub=await currentPushSub();
  btn.textContent=sub?'Matikan notifikasi':'Aktifkan notifikasi';
  hint.textContent=sub?'Notifikasi aktif di perangkat ini: pesan chat dan reminder akan masuk walau web ditutup.':'Dapat notifikasi pesan chat dan reminder di perangkat ini.';
}
$('#pushToggle')?.addEventListener('click',async()=>{
  const btn=$('#pushToggle'),hint=$('#pushHint');btn.disabled=true;
  try{
    const existing=await currentPushSub();
    if(existing){await supabase.from('push_subscriptions').delete().eq('endpoint',existing.endpoint);await existing.unsubscribe();}
    else{
      if(await Notification.requestPermission()!=='granted')throw new Error('Izin notifikasi tidak diberikan.');
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:pushKey()});
      await supabase.from('push_subscriptions').delete().eq('endpoint',sub.endpoint);
      const {error}=await supabase.from('push_subscriptions').insert({user_id:user.id,endpoint:sub.endpoint,subscription:sub.toJSON(),device_label:(isIOS()?'iPhone':'Browser')+(isStandalone()?' (app)':'')});
      if(error)throw error;
    }
  }catch(e){hint.textContent='Gagal: '+(e.message||e);}
  await refreshPushUi();
});

// ---- Warna balBul: avatar mengikuti warna pilihan masing-masing user ----
const avatarUrls={};
function avatarFor(color){return new Promise(res=>{
  const B=window.balbulColor,c=B&&B.normalizeHex(color)||'#35e0ff';
  if(avatarUrls[c])return res(avatarUrls[c]);
  const img=new Image();
  img.onload=()=>{try{const cv=document.createElement('canvas');cv.width=img.naturalWidth;cv.height=img.naturalHeight;const x=cv.getContext('2d');x.drawImage(img,0,0);const d=x.getImageData(0,0,cv.width,cv.height);if(c!==B.DEFAULT)B.recolorPixels(d.data,c,'rgba');x.putImageData(d,0,0);avatarUrls[c]=cv.toDataURL();res(avatarUrls[c]);}catch(_){res(null);}};
  img.onerror=()=>res(null);img.src='./assets/avatar.png';});}
function paintAvatars(){
  const B=window.balbulColor;if(!B)return;
  document.querySelectorAll('.avatar[data-color],.profile-avatar-large[data-color]').forEach(el=>{
    const c=B.normalizeHex(el.dataset.color);if(!c||el.dataset.painted===c)return;el.dataset.painted=c;
    el.style.borderColor=B.theme(c).accent;
    avatarFor(c).then(url=>{if(url)el.style.backgroundImage='url("'+url+'")';});
  });
}
new MutationObserver(()=>requestAnimationFrame(paintAvatars)).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-color']});
$('#myColor')?.addEventListener('change',async e=>{
  const c=window.balbulColor?.normalizeHex(e.target.value);if(!c||!user)return;
  const {error}=await supabase.from('profiles').update({color:c}).eq('id',user.id);
  if(error){$('#colorMsg').textContent='Gagal menyimpan warna.';return;}
  profile.color=c;$('#colorMsg').textContent='Warna tersimpan. Temanmu akan melihat balBul-mu dengan warna ini.';
  const my=$('#myAvatar');if(my)my.dataset.color=c;const large=$('#profileAvatarLarge');if(large)large.dataset.color=c;
});

// ---- Tur awal untuk user baru ----
const TOUR_STEPS=[
  {panel:'tasks',nav:'tasks',title:'Selamat datang di balBul! 👋',text:'Ini tur singkat (30 detik). balBul membantu kamu mengingat tugas dan ngobrol dengan teman, di HP, Windows, dan Mac.'},
  {panel:'tasks',nav:'tasks',title:'Reminder',text:'Tambahkan tugas dan atur waktunya di sini. Saat jatuh tempo, balBul mengingatkanmu lewat notifikasi.'},
  {panel:'friends',nav:'friends',title:'Teman',text:'Bagikan kode temanmu (BUL-XXXXXX) yang ada di Profil, atau masukkan kode temanmu di sini untuk saling terhubung.'},
  {panel:'chats',nav:'chats',title:'Pesan',text:'Ngobrol langsung dengan teman. Pesan baru muncul seketika, dan notifikasi masuk walau app ditutup.'},
  {panel:'profile',nav:'profile',title:'Profil & notifikasi',text:'Ganti nama dan aktifkan notifikasi di sini. ',ios:true},
];
let tourIdx=0;
function tourKey(){return 'balbul-tour-'+(user?.id||'x');}
function tourEl(){return $('#tour');}
function tourClear(){document.querySelectorAll('.tour-hl').forEach(e=>e.classList.remove('tour-hl'));}
function tourRender(){
  const st=TOUR_STEPS[tourIdx],el=tourEl();if(!el)return;
  if(st.panel)hubPanel(st.panel);
  tourClear();const nav=document.querySelector('.nav[data-panel="'+st.nav+'"]');if(nav&&tourIdx>0)nav.classList.add('tour-hl');
  let text=st.text;
  if(st.ios&&isIOS()&&!isStandalone())text+='Di iPhone: tekan Share → Add to Home Screen, lalu buka balBul dari ikon di Home Screen supaya notifikasi bisa aktif.';
  else if(st.ios)text+='Tekan "Aktifkan notifikasi" lalu pilih Izinkan.';
  $('#tourTitle').textContent=st.title;$('#tourText').textContent=text;
  $('#tourDots').textContent=TOUR_STEPS.map((_,i)=>i===tourIdx?'●':'○').join(' ');
  $('#tourNext').textContent=tourIdx===TOUR_STEPS.length-1?'Selesai':'Lanjut';
  el.classList.remove('hidden');
}
function endTour(){tourClear();tourEl()?.classList.add('hidden');try{localStorage.setItem(tourKey(),'1');}catch(_){};hubPanel('tasks');}
function startTour(){tourIdx=0;tourRender();}
$('#tourNext')?.addEventListener('click',()=>{if(tourIdx>=TOUR_STEPS.length-1)endTour();else{tourIdx++;tourRender();}});
$('#tourSkip')?.addEventListener('click',endTour);
$('#tourAgain')?.addEventListener('click',startTour);
function maybeStartTour(){try{if(localStorage.getItem(tourKey()))return;}catch(_){return;}setTimeout(startTour,600);}

// Install lightweight PWA service worker for Home Screen and incoming push events.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' })
      .catch(error => console.warn('balBul service worker:', error));
  }, { once: true });
}


// ---------- Tanya BalBul (AI) di web app ----------
// Memakai Supabase Edge Function `balbul-chat` yang sama dengan desktop (sesi akun yang login).
// Riwayat disimpan di perangkat ini saja (localStorage), maksimal 40 pesan.
let aiMessages=[],aiBusy=false;
const aiKey=()=>'balbul-web-ai-v1-'+(user?.id||'anon');
function aiPlain(text){return String(text||'').replace(/\*\*(.+?)\*\*/gs,'$1').replace(/__(.+?)__/gs,'$1').replace(/^#{1,6}\s+/gm,'').trim();}
function aiLoad(){try{const v=JSON.parse(localStorage.getItem(aiKey())||'[]');aiMessages=Array.isArray(v)?v.filter(m=>m&&typeof m.content==='string'&&['user','assistant'].includes(m.role)).slice(-40):[];}catch(_){aiMessages=[];}}
function aiSave(){try{localStorage.setItem(aiKey(),JSON.stringify(aiMessages.slice(-40)));}catch(_){}}
function aiRender(){
  const log=$('#aiLog');if(!log)return;log.replaceChildren();
  const list=aiMessages.length?aiMessages:[{role:'assistant',content:'Halo! Aku BalBul 😊 Mau dicatat apa hari ini? Contoh: "ingatkan aku meeting besok jam 9".'}];
  for(const m of list){
    const el=document.createElement('div');el.className='ai-msg '+m.role+(m.error?' error':'');el.textContent=m.role==='assistant'?aiPlain(m.content):m.content;
    if(m.created){const tag=document.createElement('button');tag.type='button';tag.className='ai-created';tag.textContent='✅ '+m.created+' · Lihat';tag.onclick=()=>{if(m.projectId)activeProject=m.projectId;hubPanel('tasks');renderHubTasks();};el.append(tag);}
    log.append(el);
  }
  if(aiBusy){const t=document.createElement('div');t.className='ai-msg assistant thinking';t.textContent='BalBul lagi mikir…';log.append(t);}
  $('#aiChips')?.classList.toggle('hidden',aiMessages.length>0);
  $('#aiSend').disabled=aiBusy;
  log.scrollTop=log.scrollHeight;
}
function openAIPanel(){aiLoad();aiRender();if(!phoneChat())setTimeout(()=>$('#aiInput')?.focus(),30);}
function aiHistory(len){const picked=[];let total=len;for(let i=aiMessages.length-1;i>=0&&picked.length<10;i--){const m=aiMessages[i];if(m.error)continue;const c=String(m.content||'').trim().slice(0,4000);if(!c)continue;if(total+c.length>12000)break;total+=c.length;picked.unshift({role:m.role,content:c});}return picked;}
async function aiSend(text){
  const message=String(text||'').trim().slice(0,4000);if(!message||aiBusy||!user)return;
  if(/^(hapus|bersihkan|clear|reset)\s*(semua\s*)?(chat|chattan|obrolan|percakapan|riwayat)/i.test(message)){aiMessages=[];aiSave();aiRender();return;}
  const history=aiHistory(message.length);
  aiMessages.push({role:'user',content:message});aiBusy=true;aiRender();
  try{
    const {data,error}=await supabase.functions.invoke('balbul-chat',{body:{message,history,tz_offset_minutes:new Date().getTimezoneOffset(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||''}});
    if(error){let msg='';try{msg=(await error.context?.json?.())?.error||'';}catch(_){}const st=error?.context?.status;throw new Error(st===401?'Sesi akun berakhir. Silakan masuk ulang.':(st===502||st===503)?'BalBul lagi susah dihubungi. Coba lagi sebentar ya.':(msg||'Balasan gagal dimuat. Periksa koneksi lalu coba lagi.'));}
    if(typeof data?.reply!=='string'||!data.reply.trim())throw new Error('BalBul belum memberi balasan. Coba lagi.');
    const created=Array.isArray(data.created)?data.created:[];
    const rem=created.filter(c=>c.kind==='reminder').length,todo=created.length-rem;
    const label=[rem?rem+' pengingat':'',todo?todo+' to-do':''].filter(Boolean).join(' & ');
    const proj=data.project&&data.project.id?data.project:null;
    const chg=Number(data.changed)||0;const tagText=(chg&&!label&&!proj)?chg+' item diperbarui':(proj?(proj.created?'📁 Proyek '+proj.title+' dibuat':'📁 '+proj.title)+(label?' · ':''):'')+(label?label+' ditambahkan':'');
    aiMessages.push({role:'assistant',content:aiPlain(data.reply),...(tagText?{created:tagText,projectId:proj?.id||null}:{})});
    if(created.length||proj||Number(data.changed)>0)loadHubTasks().catch(()=>{});
  }catch(err){aiMessages.push({role:'assistant',content:err?.message||'Balasan gagal dimuat.',error:true});}
  finally{aiBusy=false;aiSave();aiRender();}
}
$('#aiForm')?.addEventListener('submit',e=>{e.preventDefault();const i=$('#aiInput');const v=i.value;i.value='';i.style.height='';aiSend(v);});
$('#aiInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!phoneChat()){e.preventDefault();$('#aiForm').requestSubmit();}});
$('#aiInput')?.addEventListener('input',e=>{const t=e.target;t.style.height='';t.style.height=Math.min(t.scrollHeight,120)+'px';});
document.querySelectorAll('#aiChips button').forEach(b=>b.addEventListener('click',()=>aiSend(b.dataset.q)));
