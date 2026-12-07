'use strict';
const api = window.balbul;
const SPRITES = [
  'idle', 'happy', 'reminder', 'urgent', 'marah', 'thinking', 'working', 'proud',
  'encourage', 'wait', 'sleep', 'afk', 'overtime', 'error', 'offline',
  'share_hover', 'share_receive', 'share_carry', 'share_deliver_done', 'share_error',
];
const SPRITE_ALIASES = { share_hover: 'happy', share_receive: 'happy', share_carry: 'proud', share_deliver_done: 'happy', share_error: 'error' };

const stage = document.getElementById('stage');
const wrap = document.getElementById('char-wrap');
const body = document.getElementById('body');
const img = document.getElementById('char');
const eyeEls = [document.getElementById('eye-0'), document.getElementById('eye-1')];
const bubble = document.getElementById('bubble');
const bubbleText = document.getElementById('bubble-text');
const bubbleActions = document.getElementById('bubble-actions');
const btnDone = document.getElementById('btn-done');
const shareContent = document.getElementById('share-content');
const shareName = document.getElementById('share-name');
const shareSize = document.getElementById('share-size');
const shareQr = document.getElementById('share-qr');
const shareLoading = document.getElementById('share-loading');
const shareError = document.getElementById('share-error');
const shareErrorMessage = document.getElementById('share-error-message');
const shareFriend = document.getElementById('share-friend');
const shareDownload = document.getElementById('share-download');
const shareSender = document.getElementById('share-sender');
const shareCountdown = document.getElementById('share-countdown');
const shareBox = document.getElementById('share-box');
const shareTitle = document.getElementById('share-title');
const shareWarning = document.getElementById('share-warning');
let bubbleTimer = null;
let shareCountdownTimer = null;
let shareCloseTimer = null;
let shareExpiresAt = 0;
let shareMode = 'idle';
let lastSharePath = '';
let shareUrl = '';
let shareOwner = false;
let latestShare = null;
let bubbleInfo = null; // { taskId, kind }
let incomingChat = null;
const replyForm = document.getElementById('bubble-reply');
const replyInput = document.getElementById('bubble-reply-input');

// kondisi tampilan saat ini
let size = 150;
let tracking = false;
let currentState = 'idle';
let look = { x: 0, y: 0 }; // arah kursor, -1..1

// ---------- gerakan mata & badan mengikuti kursor ----------
function applyLook() {
  // badan condong sedikit ke arah kursor
  wrap.style.transform = tracking
    ? `translate(${(look.x * size * 0.04).toFixed(1)}px, ${(look.y * size * 0.02).toFixed(1)}px) rotate(${(look.x * 4).toFixed(1)}deg)`
    : '';
  // mata (hanya ekspresi yang matanya terlihat utuh)
  const data = window.EYES && window.EYES[SPRITE_ALIASES[currentState] || currentState];
  if (!tracking || !data) return;
  const r = data.range;
  const dx = look.x >= 0 ? look.x * r.r : look.x * r.l;
  const dy = look.y >= 0 ? look.y * r.d : look.y * r.u;
  eyeEls.forEach((el) => {
    el.style.transform = `translate(${(dx * size).toFixed(1)}px, ${(dy * size).toFixed(1)}px)`;
  });
}

// ---------- ekspresi ----------
let spriteToken = 0;
let happyEyesUntil = 0;
let happyTimer = null;
const happyEls = [document.getElementById('happy-0'), document.getElementById('happy-1')];
// Mata jadi ^ ^ sebentar (dipakai saat BalBul selesai menjawab)
function showHappyEyes(ms = 2600) {
  happyEyesUntil = Date.now() + ms;
  const back = ['thinking', 'idle'].includes(currentState) ? 'idle' : currentState;
  setState(back === 'idle' ? 'idle' : back);
  clearTimeout(happyTimer);
  happyTimer = setTimeout(() => { happyEyesUntil = 0; setState(currentState); }, ms);
}
let curColor = null;
function setState(state) {
  currentState = SPRITES.includes(state) ? state : 'idle';
  const spriteName = SPRITE_ALIASES[currentState] || currentState;
  const data = window.EYES && window.EYES[spriteName];
  const happy = happyEyesUntil > Date.now() && !!data;
  const useEyes = (tracking || happy || document.body.classList.contains('lifted')) && !!data;
  const token = ++spriteToken;
  const fallback = `../../assets/sprites/${spriteName}${useEyes ? '-noeyes' : ''}.png`;
  api.getSprite(spriteName, useEyes).then((url) => {
    if (token === spriteToken) img.src = url || fallback;
  }).catch(() => { if (token === spriteToken) img.src = fallback; });
  body.className = `st-${currentState.replaceAll('_', '-')}`;
  happyEls.forEach((el, i) => {
    const e = happy ? data.eyes[i] : null;
    if (!e) { el.classList.remove('on'); return; }
    // mata senyum ^ ^: lengkung lembut, sedikit lebih lebar dari mata biasa
    const w = e.w * 2.1; const h = e.h * 0.62;
    el.style.left = `${((e.cx - w / 2) * 100).toFixed(2)}%`;
    el.style.top = `${((e.cy - h / 2) * 100).toFixed(2)}%`;
    el.style.width = `${(w * 100).toFixed(2)}%`;
    el.style.height = `${(h * 100).toFixed(2)}%`;
    el.style.borderTopWidth = `${Math.max(2, e.w * size * 0.42).toFixed(1)}px`;
    el.classList.add('on');
  });
  eyeEls.forEach((el, i) => {
    const e = useEyes && !happy ? data.eyes[i] : null;
    if (!e) {
      el.classList.remove('on');
      return;
    }
    el.style.left = `${((e.cx - e.w / 2) * 100).toFixed(2)}%`;
    el.style.top = `${((e.cy - e.h / 2) * 100).toFixed(2)}%`;
    el.style.width = `${(e.w * 100).toFixed(2)}%`;
    el.style.height = `${(e.h * 100).toFixed(2)}%`;
    el.classList.add('on');
  });
  applyLook();
}

// kedip acak (hanya terlihat kalau mata buatan aktif)
function scheduleBlink() {
  setTimeout(() => {
    eyeEls.forEach((el) => {
      el.classList.remove('blink');
      void el.offsetWidth; // restart animasi
      el.classList.add('blink');
    });
    scheduleBlink();
  }, 2500 + Math.random() * 3500);
}
scheduleBlink();

function applySettings(s) {
  window.balbulSfx?.setEnabled(s.uiSound !== false);
  size = s.size;
  document.documentElement.style.setProperty('--size', `${s.size}px`);
  stage.style.opacity = String(s.opacity / 100);
  const was = tracking;
  tracking = !!s.trackCursor;
  const colorChanged = s.color && s.color !== curColor;
  if (s.color && window.balbulColor) {
    const t = window.balbulColor.theme(s.color);
    const st = document.documentElement.style;
    st.setProperty('--accent', t.accent); st.setProperty('--accent-2', t.accent2);
    st.setProperty('--eye', t.eye); st.setProperty('--glow', t.glow);
    curColor = s.color;
  }
  document.body.classList.toggle('tracking', tracking);
  if (typeof isDocked !== 'undefined' && isDocked) fitDocked();
  if (!tracking) look = { x: 0, y: 0 };
  if (was !== tracking || colorChanged) setState(currentState);
  else applyLook();
}

// ---------- bubble ----------
function hideBubble() {
  if (shareMode !== 'idle') { closeShare(); return; }
  bubble.classList.add('hidden');
  replyForm.classList.add('hidden');
  incomingChat = null;
  bubbleActions.classList.add('hidden');
  bubbleInfo = null;
  clearTimeout(bubbleTimer);
}

function setShareAnimation(mode) {
  document.body.classList.remove('share-hover', 'share-receive', 'share-carry', 'share-deliver-done', 'share-error');
  if (mode) document.body.classList.add(mode);
}

function resetShareBubble() {
  clearTimeout(shareCloseTimer); clearInterval(shareCountdownTimer); clearTimeout(bubbleTimer);
  shareMode = 'idle'; shareUrl = ''; shareExpiresAt = 0; lastSharePath = ''; shareOwner = false; latestShare = null;
  bubble.classList.remove('share-bubble'); bubble.classList.add('hidden');
  shareContent.classList.add('hidden'); shareQr.classList.add('hidden'); shareLoading.classList.add('hidden');
  shareError.classList.add('hidden'); shareFriend.classList.add('hidden'); shareDownload.classList.add('hidden'); shareSender.classList.add('hidden'); shareCountdown.classList.add('hidden');
  document.getElementById('share-toast').classList.add('hidden');
  shareBox.classList.add('hidden'); shareTitle.textContent = 'Scan me!'; shareWarning.classList.remove('hidden');
  setShareAnimation(''); setState('idle'); setInteractive(false);
}

function closeShare() {
  if (shareMode === 'idle' || shareMode === 'closing') return;
  shareMode = 'closing';
  clearInterval(shareCountdownTimer); clearTimeout(bubbleTimer);
  setShareAnimation('share-deliver-done');
  setState('share_deliver_done');
  if (shareOwner) api.stopShare().catch(() => {});
  clearTimeout(shareCloseTimer);
  shareCloseTimer = setTimeout(resetShareBubble, 520);
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`;
}

function middleEllipsis(name, limit = 34) {
  if (name.length <= limit) return name;
  const extIndex = name.lastIndexOf('.');
  const ext = extIndex > 0 ? name.slice(extIndex) : '';
  const base = ext ? name.slice(0, extIndex) : name;
  const room = Math.max(10, limit - ext.length - 1);
  const left = Math.ceil(room / 2); const right = Math.floor(room / 2);
  return `${base.slice(0, left)}…${base.slice(-right)}${ext}`;
}

function shareLabel(paths) {
  const list = Array.isArray(paths) ? paths : [paths];
  if (list.length === 1) return list[0].split(/[\\/]/).pop() || 'File';
  return `${list.length} file`;
}

function showShareLoading(filePaths) {
  shareMode = 'loading'; lastSharePath = filePaths; shareUrl = '';
  clearTimeout(bubbleTimer); clearInterval(shareCountdownTimer);
  bubbleInfo = null; incomingChat = null;
  bubble.classList.add('share-bubble'); bubble.classList.remove('hidden');
  bubbleText.textContent = ''; bubbleActions.classList.add('hidden'); replyForm.classList.add('hidden');
  shareContent.classList.remove('hidden'); shareLoading.classList.remove('hidden');
  shareQr.classList.add('hidden'); shareError.classList.add('hidden'); shareFriend.classList.add('hidden'); shareCountdown.classList.add('hidden');
  const label = shareLabel(filePaths);
  shareTitle.textContent = 'Scan me!'; shareName.textContent = middleEllipsis(label);
  shareName.title = (Array.isArray(filePaths) ? filePaths : [filePaths]).map((p) => p.split(/[\\/]/).pop()).join('\n'); shareSize.textContent = '';
  shareWarning.classList.remove('hidden'); shareBox.classList.remove('hidden');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  setShareAnimation(reduced ? 'share-carry' : 'share-receive');
  setState(reduced ? 'share_carry' : 'share_receive');
}

function showShareError(message) {
  shareMode = 'error'; clearInterval(shareCountdownTimer);
  bubble.classList.add('share-bubble'); bubble.classList.remove('hidden');
  shareContent.classList.remove('hidden'); shareLoading.classList.add('hidden'); shareQr.classList.add('hidden');
  shareFriend.classList.add('hidden'); shareCountdown.classList.add('hidden'); shareWarning.classList.add('hidden');
  shareErrorMessage.textContent = message || 'Fitur share belum bisa jalan'; shareError.classList.remove('hidden');
  setShareAnimation('share-error'); setState('share_error');
}

function updateShareCountdown() {
  const seconds = Math.max(0, Math.ceil((shareExpiresAt - Date.now()) / 1000));
  shareCountdown.textContent = `Aktif ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  if (seconds <= 0 && (shareMode === 'ready' || shareMode === 'received')) showShareExpired();
}

function showShareExpired() {
  if (shareMode === 'expired' || shareMode === 'idle') return;
  shareMode = 'expired'; clearInterval(shareCountdownTimer);
  shareTitle.textContent = 'Link sudah kedaluwarsa';
  shareQr.classList.add('hidden'); shareLoading.classList.add('hidden'); shareError.classList.add('hidden');
  shareFriend.classList.add('hidden'); shareCountdown.classList.add('hidden'); shareWarning.classList.add('hidden');
  setShareAnimation('share-error'); setState('share_error');
  clearTimeout(shareCloseTimer);
  shareCloseTimer = setTimeout(() => { if (shareOwner) api.stopShare().catch(() => {}); resetShareBubble(); }, 2000);
}

function receiveDrop(files) {
  if (!files || !files.length) return;
  const list = [...files].slice(0, 20);
  const paths = [];
  for (const file of list) {
    let filePath = '';
    try { filePath = api.getPathForFile(file); } catch (_) { /* dilewati */ }
    if (filePath) paths.push(filePath);
  }
  if (!paths.length) { showShareError('File-nya lagi dipakai app lain'); return; }
  showShareLoading(paths);
  api.startShare(paths).then((result) => {
    if (!result?.ok && shareMode === 'loading') showShareError('Fitur share belum bisa jalan');
  }).catch(() => { if (shareMode === 'loading') showShareError('Fitur share belum bisa jalan'); });
  if (files.length > 20) setTimeout(() => { if (shareMode !== 'idle') shareWarning.textContent = 'Maksimal 20 file sekali kirim, sisanya tidak ikut.'; }, 50);
}

function showBubble(text, ttl, taskId, kind) {
  clearTimeout(bubbleTimer);
  bubbleText.textContent = text;
  bubbleInfo = taskId ? { taskId, kind } : null;
  btnDone.textContent = kind === 'reminder' ? 'Oke' : 'Selesai';
  bubbleActions.classList.toggle('hidden', !taskId);
  replyForm.classList.add('hidden');
  bubble.classList.remove('hidden');
  bubbleTimer = setTimeout(hideBubble, Math.max(2500,Math.min(Number(ttl)||8000,30000)));
}

// ---------- suara ----------
const sfx = (name, opts) => window.balbulSfx?.play(name, opts);
// Bunyi pengingat/notifikasi: diatur saklar "Suara notifikasi", jadi selalu diputar di sini.
function beep(name = 'notification') { sfx(name, { force: true }); }

// ---------- event dari main.js ----------
api.on('character:state', (p) => {
  if (shareMode !== 'idle') { if (p.sound) beep(); return; }
  if (isDocked) {
    // Di Dashboard: balon tidak muncul (pengingat tetap lewat notifikasi Windows/Mac).
    dockBase = p.state === 'working' ? 'idle' : p.state;
    if (!dockMood) setState(dockBase);
    if (p.sound) beep();
    return;
  }
  setState(p.state);
  if (p.text) showBubble(p.text, p.ttl, p.taskId, p.kind);
  else hideBubble();
  if (p.sound) beep();
});
api.on('character:cursor', (v) => {
  look = { x: v.x, y: v.y };
  applyLook();
});
api.on('settings-changed', applySettings);
api.on('character:chat-message', (message) => {
  if (shareMode !== 'idle') return;
  incomingChat = message; clearTimeout(bubbleTimer); setState('thinking');
  // ikon pesan dibuat lebih besar dari teks; nama pengirim tebal
  const chatLine = document.createElement('div'); chatLine.className = 'chat-line';
  const chatIcon = document.createElement('span'); chatIcon.className = 'chat-ico'; chatIcon.textContent = '✉';
  const chatTxt = document.createElement('span'); chatTxt.className = 'chat-txt';
  const chatWho = document.createElement('strong'); chatWho.textContent = message.sender;
  chatTxt.append(chatWho, `: ${message.body}`);
  chatLine.append(chatIcon, chatTxt);
  bubbleText.replaceChildren(chatLine);
  bubbleActions.classList.add('hidden'); replyForm.classList.remove('hidden'); bubble.classList.remove('hidden');
  look = { x: 0, y: -0.85 }; applyLook(); beep('mention');
  bubbleTimer = setTimeout(hideBubble, 30000);
});
api.on('share:ready', (share) => {
  if (shareMode !== 'loading') return;
  shareMode = 'ready'; shareOwner = true; shareUrl = share.url || '';
  latestShare = { sender: 'Saya', name: share.name, size: Number(share.size), url: share.url, qr: share.qr, expiresAt: Number(share.expiresAt) || Date.now()+600000 };
  shareTitle.textContent = 'Scan me!';
  shareName.textContent = middleEllipsis(share.name || 'File');
  const names = Array.isArray(share.files) ? share.files.map((f) => f.name) : [share.name || 'File'];
  shareName.title = names.join('\n');
  shareSize.textContent = names.length > 1
    ? `${formatFileSize(Number(share.size) || 0)} · ${names.slice(0, 2).map((n) => middleEllipsis(n, 16)).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`
    : formatFileSize(Number(share.size) || 0);
  shareWarning.textContent = Number(share.size) > 500 * 1024 * 1024
    ? 'File besar: komputer harus tetap nyala sampai selesai. Siapa pun yang punya link bisa mengunduhnya; jangan bagikan sembarangan.'
    : 'Siapa pun yang punya link bisa unduh file ini. Jangan bagikan ke sembarang orang.';
  shareQr.src = share.qr; shareQr.classList.remove('hidden');
  shareLoading.classList.add('hidden'); shareError.classList.add('hidden'); shareFriend.classList.remove('hidden');
  shareWarning.classList.remove('hidden'); shareCountdown.classList.remove('hidden');
  setShareAnimation('share-carry'); setState('share_carry');
  shareExpiresAt = Number(share.expiresAt) || (Date.now() + 10 * 60 * 1000);
  updateShareCountdown(); shareCountdownTimer = setInterval(updateShareCountdown, 1000);
});
api.on('share:error', (result) => {
  if (shareMode === 'closing' || shareMode === 'idle') return;
  showShareError(result?.message || 'Fitur share belum bisa jalan');
});
api.on('share:expired', showShareExpired);
api.on('share:closed', () => {
  if (!shareOwner || shareMode === 'expired' || shareMode === 'closing') return;
  resetShareBubble();
});
api.on('character:share-received', (share) => {
  const card=window.BalbulShareCard.normalize(share);
  if(!card||card.expiresAt<=Date.now())return;
  if(shareOwner)api.stopShare().catch(()=>{});
  clearTimeout(bubbleTimer);clearInterval(shareCountdownTimer);clearTimeout(shareCloseTimer);
  shareOwner=false;latestShare=card;shareUrl=card.url;shareExpiresAt=card.expiresAt;shareMode='received';lastSharePath='';
  bubbleInfo=null;incomingChat=null;bubble.classList.add('share-bubble');bubble.classList.remove('hidden');
  bubbleText.textContent='';bubbleActions.classList.add('hidden');replyForm.classList.add('hidden');
  shareContent.classList.remove('hidden');shareLoading.classList.add('hidden');shareError.classList.add('hidden');
  shareTitle.textContent='Scan me!';shareSender.textContent=`Ada File dari ${card.sender} !!`;shareSender.classList.remove('hidden');
  shareName.textContent=middleEllipsis(card.name);shareName.title=card.name;shareSize.textContent=formatFileSize(card.size);
  shareQr.src=card.qr;shareQr.classList.remove('hidden');shareFriend.classList.add('hidden');shareDownload.classList.remove('hidden');
  shareCountdown.classList.remove('hidden');shareWarning.classList.add('hidden');shareBox.classList.remove('hidden');
  setShareAnimation('share-receive');setState('share_receive');setInteractive(true);
  updateShareCountdown();shareCountdownTimer=setInterval(updateShareCountdown,1000);beep('receive');
});
api.on('share:copied', () => {
  shareTitle.textContent = 'Link disalin!';
  setTimeout(() => { if (shareMode === 'ready') shareTitle.textContent = 'Scan me!'; }, 1800);
});
replyForm.addEventListener('submit', (event) => {
  event.preventDefault(); const body = replyInput.value.trim();
  if (!body || !incomingChat) return;
  api.sendQuickReply({ conversationId: incomingChat.conversationId, body });
  replyInput.value = ''; incomingChat = null; replyForm.classList.add('hidden');
  bubbleText.textContent = 'Balasan dikirim!'; bubbleTimer = setTimeout(hideBubble, 2500);
});

// ---------- klik tembus: hanya karakter & bubble yang bisa diklik ----------
let interactive = false;
let drag = null;
function setInteractive(value) {
  // Keep the native window hit-testable until pointer capture reports release.
  if (drag?.moved) value = true;
  if (value === interactive) return;
  interactive = value;
  api.ignoreMouse(!value);
}
document.addEventListener('mousemove', (e) => {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setInteractive(!!drag || shareMode !== 'idle' || (!!el && (el.id === 'char' || !!el.closest('#bubble') || !!el.closest('#ai-chat') || el.id === 'countdown')));
});
document.addEventListener('mouseleave', () => {
  if (drag || shareMode !== 'idle') return;
  setInteractive(false);
  document.body.classList.remove('lifted');
});

// macOS: proses utama mengirim posisi kursor saat jendela masih klik-tembus. Begitu kursor
// (atau file yang sedang diseret) ada di atas robot, jendela dibuat bisa menerima drop.
api.on?.('char:hover-probe', ({ x, y }) => {
  if (interactive) return;
  const r = wrap.getBoundingClientRect();
  if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) setInteractive(true);
});

// File drop target: only accept a file when the pointer is over the robot.
let fileDragOver = false;
function isRobotDrop(event) {
  const r = wrap.getBoundingClientRect();
  return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
}
function isFileDrag(event) {
  return Array.from(event.dataTransfer?.types || []).includes('Files');
}
document.addEventListener('dragenter', (event) => {
  if (!isFileDrag(event) || !isRobotDrop(event)) return;
  event.preventDefault(); fileDragOver = true; setInteractive(true);
  document.body.classList.add('share-hover'); setState('share_hover');
});
document.addEventListener('dragover', (event) => {
  if (!isFileDrag(event)) return;
  if (!isRobotDrop(event)) {
    if (fileDragOver) { fileDragOver = false; document.body.classList.remove('share-hover'); setState('idle'); setInteractive(false); }
    return;
  }
  event.preventDefault(); event.dataTransfer.dropEffect = 'copy';
  if (!fileDragOver) { fileDragOver = true; setInteractive(true); document.body.classList.add('share-hover'); setState('share_hover'); }
});
document.addEventListener('dragleave', (event) => {
  if (event.relatedTarget || !fileDragOver) return;
  fileDragOver = false; document.body.classList.remove('share-hover'); setState('idle'); setInteractive(false);
});
document.addEventListener('drop', (event) => {
  if (!isFileDrag(event) || !isRobotDrop(event)) return;
  event.preventDefault(); fileDragOver = false; document.body.classList.remove('share-hover');
  receiveDrop(Array.from(event.dataTransfer.files || []));
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && shareMode !== 'idle') { event.preventDefault(); closeShare(); }
  else if (event.key === 'Escape' && aiOpen) { event.preventDefault(); closeAIChat(); }
});
document.addEventListener('pointerdown', (event) => {
  if (shareMode !== 'idle' && !bubble.contains(event.target)) closeShare();
});
document.getElementById('share-close').addEventListener('click', closeShare);
document.getElementById('share-retry').addEventListener('click', () => {
  if (lastSharePath) showShareLoading(lastSharePath);
  if (lastSharePath) api.startShare(lastSharePath).then((result) => { if (!result?.ok && shareMode === 'loading') showShareError('Fitur share belum bisa jalan'); }).catch(() => showShareError('Fitur share belum bisa jalan'));
});
shareFriend.addEventListener('click', () => { if (latestShare) api.shareToFriend(latestShare); });
shareDownload.addEventListener('click', () => { if (shareUrl) api.openShareDownload(shareUrl); });

// ---------- geser & klik karakter ----------
api.on('character:edge', (edge) => {
  document.body.classList.toggle('edge-left', edge === 'left');
  document.body.classList.toggle('edge-right', edge === 'right');
});
api.on('character:placement', (placement) => {
  document.body.classList.toggle('bubble-below', !!placement?.bubbleBelow);
});
// Jendela akan dibesarkan setelah robot dilepas: sembunyikan isi sampai ukuran baru tergambar,
// supaya tidak ada "bayangan" robot 1 frame di atas.
let xferTimer = null;
function endXfer() {
  clearTimeout(xferTimer);
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('xfer')));
}
api.on('character:expand-prep', () => {
  document.body.classList.add('xfer');
  clearTimeout(xferTimer);
  xferTimer = setTimeout(() => document.body.classList.remove('xfer'), 400); // cadangan
  requestAnimationFrame(() => requestAnimationFrame(() => api.expandReady?.()));
});
window.addEventListener('resize', () => {
  if (document.body.classList.contains('xfer') && window.innerHeight > (img.offsetHeight || 0) * 1.3) endXfer();
});
img.addEventListener('pointerenter', () => setInteractive(true));
img.addEventListener('mouseenter', () => setInteractive(true));
img.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  setInteractive(true); // jangan menunggu mousemove pertama untuk mengaktifkan klik
  img.setPointerCapture(e.pointerId);
  drag = { sx: e.screenX, sy: e.screenY, moved: false };
  document.body.classList.add('lifted');
  setState(currentState);
});
img.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.screenX - drag.sx;
  const dy = e.screenY - drag.sy;
  if (!drag.moved) {
    if (isDocked || Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    document.body.classList.add('dragging'); // balon disembunyikan selama diseret (jendela dikecilkan)
    api.dragStart();
    sfx('drag-start');
    pumpDragFrames();
  }
  document.body.classList.toggle('facing-left', dx < -2);
});
// Kirim "frame" ke proses utama sekali per refresh layar; proses utama membaca posisi kursor
// OS dan memindahkan jendela. Lebih mulus daripada menunggu event pointermove.
function pumpDragFrames() {
  if (!drag || !drag.moved) return;
  api.dragFrame();
  drag.raf = requestAnimationFrame(pumpDragFrames);
}
function finishCharacterDrag() {
  if (!drag) return;
  const { moved, raf } = drag;
  if (raf) cancelAnimationFrame(raf);
  drag = null;
  document.body.classList.remove('lifted', 'dragging');
  setState(currentState);
  if (moved) {
    api.dragEnd();
    sfx('drop');
    setInteractive(false);
  } else {
    // Kursor masih di atas robot: tetap tangkap klik supaya klik kedua (double-click)
    // tidak tembus ke desktop. mousemove/mouseleave yang mematikannya saat kursor pergi.
    handleCharacterClick();
  }
}
img.addEventListener('pointerup', finishCharacterDrag);
img.addEventListener('pointercancel', finishCharacterDrag);
img.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.characterMenu();
});

// ---------- tombol di bubble ----------
bubbleText.addEventListener('click', () => {
  if (incomingChat) { replyInput.focus(); return; }
  api.openDashboard();
  hideBubble();
});
replyInput.addEventListener('focus', () => { clearTimeout(bubbleTimer); });
btnDone.addEventListener('click', () => {
  if (bubbleInfo) {
    if (bubbleInfo.kind === 'reminder') api.ackTask(bubbleInfo.taskId);
    else api.toggleTask(bubbleInfo.taskId);
    sfx('complete');
  }
  hideBubble();
});
document.getElementById('btn-snooze').addEventListener('click', () => {
  if (bubbleInfo) { api.snoozeTask(bubbleInfo.taskId, 10); sfx('queued'); }
  hideBubble();
});

setState('idle');
api.getSettings().then(applySettings);


// ---------- BalBul Chat: klik 1x = kolom chat, klik 2x = buka Dashboard ----------
// Klik pertama ditahan sebentar; kalau ada klik kedua, yang dibuka Dashboard (chat tidak dibuka).
const DOUBLE_CLICK_MS = 250;
const aiChat = document.getElementById('ai-chat');
const aiLog = document.getElementById('ai-log');
const aiForm = document.getElementById('ai-form');
const aiInput = document.getElementById('ai-input');
const aiSend = document.getElementById('ai-send');
const aiAsk = document.getElementById('ai-ask');
let clickTimer = null;
let aiOpen = false;
let aiWaiting = false;
let askTimer = null;

function handleCharacterClick() {
  if (isDocked) { sfx('select'); bounceDocked(); return; }
  if (clickTimer) {
    clearTimeout(clickTimer);
    clickTimer = null;
    if (aiOpen) closeAIChat({ silent: true });
    sfx('wake');
    api.clickCharacter();
    return;
  }
  clickTimer = setTimeout(() => {
    clickTimer = null;
    toggleAIChat();
  }, DOUBLE_CLICK_MS);
}

function toggleAIChat() {
  if (aiOpen) closeAIChat();
  else openAIChat();
}

function openAIChat() {
  if (shareMode !== 'idle') return; // jangan menimpa QR Share yang sedang tampil
  if (!incomingChat) hideBubble();
  aiOpen = true;
  sfx('open');
  if (!aiLog.children.length) addAIMessage('assistant', 'Halo! Aku BalBul, asisten kecil desktopmu. Ada yang bisa aku bantu hari ini? 😊');
  document.body.classList.add('ai-open');
  aiChat.classList.remove('hidden');
  // tanda tanya hanya sebentar saat chat dibuka
  aiAsk.classList.remove('hidden');
  clearTimeout(askTimer);
  askTimer = setTimeout(() => aiAsk.classList.add('hidden'), 2500);
  setInteractive(true);
  setTimeout(() => aiInput.focus(), 30);
  aiLog.scrollTop = aiLog.scrollHeight;
}

function closeAIChat({ silent = false } = {}) {
  if (aiOpen && !silent) sfx('close');
  aiOpen = false;
  document.body.classList.remove('ai-open');
  aiChat.classList.add('hidden');
  clearTimeout(askTimer); aiAsk.classList.add('hidden');
  aiInput.blur();
  setInteractive(false);
}

function plainAIText(text) {
  return String(text || '').replace(/\*\*(.+?)\*\*/gs, '$1').replace(/__(.+?)__/gs, '$1').replace(/^#{1,6}\s+/gm, '').trim();
}

function addAIMessage(role, text, extra) {
  const el = document.createElement('div');
  el.className = `ai-msg ${role}${extra ? ' ' + extra : ''}`;
  el.textContent = text;
  aiLog.append(el);
  while (aiLog.children.length > 30) aiLog.firstElementChild.remove();
  aiLog.scrollTop = aiLog.scrollHeight;
  return el;
}

function setAIWaiting(value) {
  aiWaiting = value;
  aiSend.disabled = value;
  if (value) { clearTimeout(askTimer); aiAsk.classList.add('hidden'); }
}

aiForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const message = aiInput.value.trim();
  if (!message || aiWaiting) return;
  aiInput.value = '';
  addAIMessage('user', message);
  sfx('send');
  if (handleLocalCommand(message)) return;
  const thinking = addAIMessage('assistant', 'BalBul lagi mikir…', 'thinking');
  setAIWaiting(true);
  let result;
  try { result = await api.askBalbul(message); }
  catch (_) { result = { error: 'Balasan gagal dimuat. Coba lagi ya.' }; }
  thinking.remove();
  if (result?.reply) { addAIMessage('assistant', plainAIText(result.reply)); sfx(result.created > 0 ? 'reward' : 'receive'); showHappyEyes(); }
  else { addAIMessage('assistant', result?.error || 'Balasan gagal dimuat. Coba lagi ya.', 'error'); sfx('error'); }
  setAIWaiting(false);
  if (aiOpen) aiInput.focus();
});
document.getElementById('ai-close').addEventListener('click', closeAIChat);


// ---------- perintah lokal di chat robot: hapus chat & countdown ----------
const countdownEl = document.getElementById('countdown');
let countdownEnd = 0;
let countdownLabel = '';
let countdownTimer = null;

function clearAIChat() {
  aiLog.replaceChildren();
  api.clearBalbulChat?.();
  addAIMessage('assistant', 'Percakapan sudah dihapus. Mulai dari awal ya 😊');
}

function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600); const m = Math.floor((total % 3600) / 60); const sec = total % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function renderCountdown() {
  const left = countdownEnd - Date.now();
  if (left <= 0) { finishCountdown(); return; }
  countdownEl.textContent = `⏱ ${formatCountdown(left)}`;
  countdownEl.classList.toggle('ending', left <= 10000);
}

function startCountdown(ms, label) {
  stopCountdown(true);
  countdownEnd = Date.now() + ms; countdownLabel = label || '';
  countdownEl.classList.remove('hidden');
  renderCountdown();
  countdownTimer = setInterval(renderCountdown, 250);
}

function stopCountdown(silent) {
  clearInterval(countdownTimer); countdownTimer = null; countdownEnd = 0;
  countdownEl.classList.add('hidden'); countdownEl.classList.remove('ending');
  if (!silent) sfx('close');
}

function finishCountdown() {
  const label = countdownLabel;
  stopCountdown(true);
  beep();
  setState('happy');
  showBubble(label ? `⏰ Waktu habis: ${label}!` : '⏰ Waktu habis!', 12000);
  if (aiOpen) addAIMessage('assistant', label ? `⏰ Countdown "${label}" selesai!` : '⏰ Countdown selesai!');
}
countdownEl.addEventListener('dblclick', () => stopCountdown(false));

// Mengenali: "countdown 5 menit", "hitung mundur 30 detik", "timer 1 jam 15 menit buat masak",
// "countdown sampai jam 15:30", "stop countdown", "hapus chat".
function parseCountdown(text) {
  const t = text.toLowerCase();
  if (!/(count\s*down|hitung\s*mundur|timer)/.test(t)) return null;
  if (/(stop|berhenti|batal|hentikan|matikan|cancel)/.test(t)) return { stop: true };
  const at = /(?:sampai|sampe|hingga|ke)\s*(?:jam|pukul)?\s*(\d{1,2})[:.](\d{2})/.exec(t);
  if (at) {
    const d = new Date(); d.setHours(Number(at[1]), Number(at[2]), 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    return { ms: d.getTime() - Date.now(), label: `jam ${at[1].padStart(2, '0')}:${at[2]}` };
  }
  let ms = 0;
  const unit = /(\d+(?:[.,]\d+)?)\s*(jam|j\b|h\b|hours?|menit|mnt|min(?:ute)?s?|m\b|detik|dtk|sec(?:ond)?s?|s\b)/g;
  for (const m of t.matchAll(unit)) {
    const n = Number(m[1].replace(',', '.'));
    if (/^(jam|j|h|hour)/.test(m[2])) ms += n * 3600000;
    else if (/^(menit|mnt|min|m)/.test(m[2])) ms += n * 60000;
    else ms += n * 1000;
  }
  if (!ms) { const bare = /(\d+)/.exec(t); if (bare) ms = Number(bare[1]) * 60000; } // angka saja = menit
  if (!ms) return { ask: true };
  const label = (/(?:buat|untuk|utk)\s+(.{1,40})$/.exec(text.trim()) || [])[1] || '';
  return { ms: Math.min(ms, 24 * 3600000), label };
}

function handleLocalCommand(message) {
  const t = message.toLowerCase().trim();
  if (/^(hapus|bersihkan|clear|reset)\s*(semua\s*)?(chat|chattan|obrolan|percakapan|riwayat)/.test(t)) { clearAIChat(); sfx('close'); return true; }
  const cd = parseCountdown(message);
  if (!cd) return false;
  if (cd.stop) {
    if (countdownEnd) { stopCountdown(false); addAIMessage('assistant', 'Oke, countdown dihentikan.'); }
    else addAIMessage('assistant', 'Lagi nggak ada countdown yang jalan kok.');
    return true;
  }
  if (cd.ask) { addAIMessage('assistant', 'Countdown berapa lama? Contoh: "countdown 5 menit" atau "countdown sampai jam 15:30".'); return true; }
  startCountdown(cd.ms, cd.label);
  addAIMessage('assistant', `Siap! Countdown ${formatCountdown(cd.ms)} dimulai ⏱️${cd.label ? ` (${cd.label})` : ''}. Klik 2x timernya atau ketik "stop countdown" untuk berhenti.`);
  sfx('reward'); showHappyEyes(1800);
  return true;
}


// ---------- Robot menempel di panel chat Dashboard ----------
// main.js memindahkan jendela robot ke kotak kosong di bawah chat Tanya balBul. Di sini robot
// mengisi seluruh jendela kecil itu dan bereaksi saat pengguna ngobrol dengan balBul:
// ? saat mengetik, mikir saat menunggu, mata ^ ^ saat menjawab, loncat senang saat tugas dibuat.
let isDocked = false;
let dockMood = '';
let dockBase = 'idle';
let dockMoodTimer = null;
function fitDocked() {
  if (!isDocked) return;
  const side = Math.max(40, Math.min(window.innerWidth, window.innerHeight));
  size = side;
  document.documentElement.style.setProperty('--size', `${side}px`);
}
window.addEventListener('resize', fitDocked);
function setAsk(mode) {
  clearTimeout(askTimer);
  aiAsk.classList.toggle('hidden', !mode);
  aiAsk.classList.toggle('typing', mode === 'typing');
  aiAsk.classList.toggle('busy', mode === 'busy');
}
function bounceDocked() {
  wrap.classList.remove('dock-hop');
  void wrap.offsetWidth;
  wrap.classList.add('dock-hop');
  setTimeout(() => wrap.classList.remove('dock-hop'), 900);
}
function endDockMood(ms) {
  clearTimeout(dockMoodTimer);
  dockMoodTimer = setTimeout(() => { dockMood = ''; setAsk(''); setState(dockBase); }, ms);
}
api.on('character:dock', ({ docked }) => {
  isDocked = !!docked;
  document.body.classList.toggle('docked', isDocked);
  clearTimeout(dockMoodTimer); dockMood = ''; setAsk('');
  if (isDocked) {
    if (aiOpen) closeAIChat({ silent: true });
    clearTimeout(bubbleTimer); bubble.classList.add('hidden'); bubbleInfo = null; incomingChat = null;
    dockBase = currentState === 'working' ? 'idle' : currentState;
    fitDocked();
  } else {
    document.body.classList.remove('dock-flying');
    api.getSettings().then(applySettings);
  }
});
api.on('character:dock-mood', (mood) => {
  if (mood === 'fly') { document.body.classList.add('dock-flying'); sfx('drag-start'); return; }
  if (mood === 'landed') { document.body.classList.remove('dock-flying'); bounceDocked(); showHappyEyes(1400); return; }
  if (!isDocked) return;
  clearTimeout(dockMoodTimer);
  dockMood = mood;
  if (mood === 'typing') { setAsk('typing'); setState('idle'); }
  else if (mood === 'thinking') { setAsk(''); setState('thinking'); }
  else if (mood === 'answer') { dockMood = ''; setAsk(''); setState(dockBase); showHappyEyes(2600); }
  else if (mood === 'happy') { setAsk(''); setState('happy'); bounceDocked(); setTimeout(bounceDocked, 950); endDockMood(3200); }
  else if (mood === 'error') { setAsk(''); setState('error'); endDockMood(2200); }
  else { dockMood = ''; setAsk(''); setState(dockBase); }
});
// Beri tahu main.js kalau robot sedang sibuk (QR Share, chat, drag file) supaya tidak dipindah.
let lastBusy = null;
setInterval(() => {
  const busy = shareMode !== 'idle' || aiOpen || !!drag?.moved || (fileDragOver && !isDocked);
  if (busy !== lastBusy) { lastBusy = busy; api.charBusy?.(busy); }
}, 300);
