'use strict';
const api = window.balbul;
const sfx = (name, opts) => window.balbulSfx?.play(name, opts);
let aiLastCreated = 0;
const ShareCard = window.BalbulShareCard;

const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const PRIORITY_LABEL = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
const REMIND_OPTIONS = ['0', '10', '30', '60', '1440'];
const REPEAT_LABEL = { daily: 'tiap hari', weekdays: 'hari kerja', weekly: 'tiap minggu' };
const KIND_HINT = {
  task: 'Pekerjaan yang dicentang kalau sudah beres. Boleh pakai deadline; balBul ngomel kalau telat.',
  reminder: 'Cuma bunyi di jam tertentu, tidak perlu dicentang. Misal "minum air tiap jam" atau "jam 17.00 pulang".',
};
const isReminder = (t) => t.kind === 'reminder';

let tasks = [];
let settings = {};
let view = 'today';
let editingId = null;
let cloud = null, cloudUser = null, cloudProfile = null;
let friendRows = [], incomingRequests = [], conversations = [], activeConversation = null, conversationMembers = [];
let pendingShareLink = null;
let aiMessages = [], aiBusy = false, aiError = '';
window.addEventListener('balbul-auth-signed-out', () => { aiMessages = []; aiBusy = false; aiError = ''; renderAISide(); });
let receiveShare = null, receivedFiles = [];
let sharedTasks = [], taskMembersById = {};
const openingDirectIds = new Set();
let realtimeChannels = [];
let unreadChats = {}, soundEnabled = localStorage.getItem('balbul-chat-sound') !== 'off';
const seenMessageIds = new Set();
function unreadStorageKey(){return 'balbul-unread-'+(cloudUser?.id||'guest');}
function loadUnreadChats(){try{unreadChats=JSON.parse(localStorage.getItem(unreadStorageKey())||'{}')||{};}catch(_){unreadChats={};}}
function saveUnreadChats(){localStorage.setItem(unreadStorageKey(),JSON.stringify(unreadChats));}
function updateChatUnread(id,on){if(on)unreadChats[id]=true;else delete unreadChats[id];saveUnreadChats();if(view==='chat')refreshChatList();updateChatNavDot();}
function updateChatNavDot(){const nav=$('#nav [data-view="chat"]');if(!nav)return;let dot=nav.querySelector('.unread-dot');const has=Object.keys(unreadChats).length>0;if(has&&!dot){dot=h('i',{class:'unread-dot','aria-label':'Pesan belum dibaca'});nav.append(dot);}else if(!has&&dot)dot.remove();}
let audioContext=null;
function playIncomingSound(){if(!soundEnabled)return;if(window.balbulSfx){sfx('mention',{force:true});return;}try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;audioContext ||= new Ctx();if(audioContext.state==='suspended')audioContext.resume();const osc=audioContext.createOscillator(),gain=audioContext.createGain();osc.type='sine';osc.frequency.setValueAtTime(880,audioContext.currentTime);osc.frequency.exponentialRampToValueAtTime(660,audioContext.currentTime+.12);gain.gain.setValueAtTime(.0001,audioContext.currentTime);gain.gain.exponentialRampToValueAtTime(.08,audioContext.currentTime+.015);gain.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.2);osc.connect(gain);gain.connect(audioContext.destination);osc.start();osc.stop(audioContext.currentTime+.21);}catch(_){}}
function toggleChatSound(){soundEnabled=!soundEnabled;localStorage.setItem('balbul-chat-sound',soundEnabled?'on':'off');updateSoundButton();if(soundEnabled)playIncomingSound();}
function updateSoundButton(){const b=$('#desktop-chat-sound');if(b){b.textContent=soundEnabled?'♫ Bunyi aktif':'♫ Bunyi mati';b.classList.toggle('sound-off',!soundEnabled);b.setAttribute('aria-pressed',String(soundEnabled));}}
function receiveDesktopIncoming(message){
  if(!message?.id||seenMessageIds.has(message.id))return;
  seenMessageIds.add(message.id);
  if(seenMessageIds.size>500)seenMessageIds.delete(seenMessageIds.values().next().value);
  if(message.sender_id===cloudUser?.id)return;
  const sameChat=activeConversation?.id===message.conversation_id;
  const shareCard=ShareCard.parse(message.body);
  const dashboardVisible=document.visibilityState==='visible'&&document.hasFocus();
  // Pesan tetap dimasukkan ke chat yang sedang terbuka, walau dashboard sedang tersembunyi.
  if(sameChat){appendCloudMessage(message);if(dashboardVisible){markDesktopConversationRead(message.conversation_id);if(!shareCard)return;}}
  playIncomingSound();
  if(!(sameChat&&dashboardVisible))updateChatUnread(message.conversation_id,true);
  const notify=()=>{
    const conv=conversations.find(c=>c.id===message.conversation_id);
    const title=conv?.kind==='group'?`${conv.title||'Grup proyek'} · ${senderName(conv,message.sender_id)}`:(shareCard?.sender||conv?.other?.[0]?.display_name||'Pesan baru');
    api.notifyChat({conversationId:message.conversation_id,title,body:message.body});
  };
  // Percakapan baru (mis. baru diajak ke grup proyek): muat daftar dulu supaya nama grup & pengirim benar.
  if(!conversations.some(c=>c.id===message.conversation_id)){loadCloudConversations().catch(()=>{}).finally(()=>{notify();scheduleProjectReload();});return;}
  notify();
}

// ---------- helper kecil untuk bikin elemen (aman dari HTML injection) ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(props)) {
    if (val == null || val === false) continue;
    if (key === 'class') el.className = val;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), val);
    else if (val === true) el.setAttribute(key, '');
    else el.setAttribute(key, val);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function shareCardElement(card){
  const link=h('button',{class:'desktop-share-download',type:'button',onclick:()=>api.openShareDownload(card.url)},'Download file');
  return h('article',{class:'desktop-share-card'},h('strong',{},`Ada File dari ${card.sender} !!`),h('b',{},'Scan me!'),
    h('small',{},card.name),h('small',{},ShareCard.formatSize(card.size)),h('img',{src:card.qr,alt:'QR untuk mengunduh file'}),link,
    h('small',{},`Link aktif 10 menit · sampai ${new Date(card.expiresAt).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}`));
}
function linkPreviewElement(link){
  return h('a',{class:'desktop-link-preview',href:link.url,target:'_blank',rel:'noopener noreferrer',onclick:(event)=>{event.preventDefault();api.openExternalLink(link.url);}},
    h('span',{class:'link-thumb','aria-hidden':'true'},link.host.slice(0,1).toUpperCase()),
    h('span',{class:'link-preview-copy'},h('strong',{},link.host),h('small',{},link.url)));
}
function chatBodyElement(text){
  const body=h('div',{class:'desktop-chat-body'}), links=ShareCard.links(text);let at=0;
  for(const link of links){if(link.start>at)body.append(document.createTextNode(text.slice(at,link.start)));body.append(h('a',{href:link.url,target:'_blank',rel:'noopener noreferrer',onclick:(event)=>{event.preventDefault();api.openExternalLink(link.url);}},link.url));at=link.end;}
  if(at<text.length)body.append(document.createTextNode(text.slice(at)));
  if(links.length)body.append(linkPreviewElement(links[0]));
  return body;
}

const $ = (sel) => document.querySelector(sel);
const sameDay = (a, b) => a.toDateString() === b.toDateString();

function isToday(t) {
  const now = new Date();
  if (t.status === 'done') return sameDay(new Date(t.updated_at), now);
  if (isReminder(t)) {
    if (!t.reminder_at) return false;
    const r = new Date(t.reminder_at);
    return r <= now || sameDay(r, now);
  }
  if (!t.deadline) return true;
  const d = new Date(t.deadline);
  return d < now || sameDay(d, now);
}

function fmtWhen(iso) {
  return new Date(iso).toLocaleString('id-ID', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

function toLocalInput(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function sortTasks(list) {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'done' ? 1 : -1;
    if (a.status === 'done') return Date.parse(b.updated_at) - Date.parse(a.updated_at);
    const key = (t) => {
      if (t.deadline) return Date.parse(t.deadline);
      return isReminder(t) && t.reminder_at ? Date.parse(t.reminder_at) : Infinity;
    };
    const da = key(a);
    const db = key(b);
    if (da !== db) return da - db;
    return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
  });
}

// ---------- tampilan ----------
function ring(done, total) {
  const r = 29;
  const c = 2 * Math.PI * r;
  const pct = total ? done / total : 0;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '70');
  svg.setAttribute('height', '70');
  svg.setAttribute('viewBox', '0 0 70 70');
  const mk = (cls) => {
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('class', cls);
    circle.setAttribute('cx', '35');
    circle.setAttribute('cy', '35');
    circle.setAttribute('r', String(r));
    return circle;
  };
  const fg = mk('fg');
  fg.setAttribute('stroke-dasharray', String(c));
  fg.setAttribute('stroke-dashoffset', String(c * (1 - pct)));
  svg.append(mk('bg'), fg);
  return h('div', { class: 'ring' }, svg,
    h('div', { class: 'label' }, h('div', {}, `${done}/${total}`, h('small', {}, `${Math.round(pct * 100)}%`))));
}

function whenLabel(t) {
  if (isReminder(t)) {
    if (!t.reminder_at) return null;
    const past = t.status === 'pending' && Date.parse(t.reminder_at) <= Date.now();
    const rep = t.repeat && t.repeat !== 'none' ? ` · ${REPEAT_LABEL[t.repeat]}` : '';
    return h('span', { class: `when${past ? ' past' : ''}` }, `${past ? 'Sudah lewat · ' : ''}${fmtWhen(t.reminder_at)}${rep}`);
  }
  if (!t.deadline) return null;
  const late = t.status === 'pending' && Date.parse(t.deadline) < Date.now();
  return h('span', { class: `when${late ? ' late' : ''}` }, (late ? 'Telat · ' : '') + fmtWhen(t.deadline));
}

// Centang to-do: judul dicoret dulu (animasi), baru pindah ke bawah (grup "Sudah selesai").
const completingIds = new Set();
let kindFilter = localStorage.getItem('balbul-kind-filter') || 'all'; // all | todo | reminder
function checkTodo(row, done, apply) {
  sfx(done ? 'check' : 'uncheck');
  if (!done || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { apply(); return; }
  row.classList.add('completing');
  completingIds.add(row.dataset.id);
  setTimeout(() => { completingIds.delete(row.dataset.id); apply(); }, 650);
}
// Pengingat tidak dicentang seperti to-do: pakai ikon lonceng + tombol "Oke" kalau sudah lewat.
// Ikon garis (SVG), bukan emoji, supaya tampil sama di Windows & Mac.
const ICON_PATHS = {
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2H4.5zM10 20.5a2 2 0 0 0 4 0',
  todo: 'M5 4.5h14a.5.5 0 0 1 .5.5v14a.5.5 0 0 1-.5.5H5a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5zM8.5 12.2l2.4 2.4 4.8-5',
  check: 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17zM8.2 12.3l2.6 2.6 5-5.2',
};
function svgIcon(name, cls = 'svg-ic') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', cls); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', ICON_PATHS[name]);
  svg.append(path);
  return svg;
}
function reminderIcon() {
  return h('span', { class: 'kind-ic reminder', title: 'Pengingat' }, svgIcon('bell'));
}
function taskRow(t) {
  const proj = t.project_id && activeProject === 'all' ? projectById(t.project_id) : null;
  const rem = isReminder(t);
  const meta = [proj ? `${proj.emoji} ${proj.title}` : null, t.description || null].filter(Boolean).join(' · ');
  const past = rem && t.status === 'pending' && t.reminder_at && Date.parse(t.reminder_at) <= Date.now() && (!t.repeat || t.repeat === 'none');
  const row = h('div', { class: `task ${t.status}${rem ? ' is-reminder' : ' is-todo'}`, 'data-id': t.id },
    rem ? reminderIcon()
      : h('input', { type: 'checkbox', checked: t.status === 'done', 'aria-label': t.status === 'done' ? 'Batalkan selesai' : 'Tandai selesai', onchange: (e) => checkTodo(row, e.target.checked, () => api.toggleTask(t.id)) }),
    h('div', { class: 'body' },
      h('div', { class: 'title' }, h('span', { class: 'title-text' }, t.title)),
      h('div', { class: 'desc' }, h('span', { class: `kind-tag ${rem ? 'reminder' : 'todo'}` }, rem ? 'Pengingat' : 'To-Do'), meta ? ` · ${meta}` : '')),
    past ? h('button', { class: 'icon-btn ack-btn', type: 'button', title: 'Tandai sudah diingatkan', onclick: () => { sfx('complete'); api.ackTask(t.id); } }, 'Oke') : null,
    h('span', { class: `chip ${t.priority}` }, PRIORITY_LABEL[t.priority]),
    whenLabel(t),
    h('div', { class: 'row-actions' },
      h('button', { class: 'icon-btn', type: 'button', title: 'Edit', onclick: () => openForm(t) }, 'Edit'),
      h('button', {
        class: 'icon-btn del',
        type: 'button',
        title: 'Hapus',
        onclick: () => { if (confirm(`Hapus "${t.title}"?`)) { sfx('delete'); api.deleteTask(t.id); } },
      }, 'Hapus')));
  return row;
}
// Satu grup daftar (To-Do / Pengingat) dengan judul, jumlah, dan bagian "Sudah selesai" di bawah.
function taskGroup(kind, rows, doneRows, extraHint) {
  const label = kind === 'reminder' ? 'Pengingat' : 'To-Do';
  const hint = extraHint || (kind === 'reminder' ? 'Bunyi di jam yang ditentukan, tidak perlu dicentang.' : 'Centang kalau sudah dikerjakan.');
  const kids = [h('div', { class: 'group-head' }, svgIcon(kind === 'reminder' ? 'bell' : 'todo', 'svg-ic group-ic'), h('strong', {}, label), h('span', { class: 'group-count' }, String(rows.length)), h('small', {}, hint))];
  if (rows.length) kids.push(h('div', { class: 'list' }, rows));
  else kids.push(h('div', { class: 'group-empty' }, kind === 'reminder' ? 'Belum ada pengingat aktif.' : 'Tidak ada to-do yang menunggu. 🎉'));
  if (doneRows.length) kids.push(h('div', { class: 'done-divider' }, h('span', {}, `✓ Sudah selesai · ${doneRows.length}`)), h('div', { class: 'list done-list' }, doneRows));
  return h('section', { class: `task-group ${kind}` }, kids);
}

function greetingWord(now) {
  const hr = now.getHours();
  return hr < 11 ? 'pagi' : hr < 15 ? 'siang' : hr < 18 ? 'sore' : 'malam';
}
function statItem(icon, value, label) {
  return h('div', { class: 'stat' }, h('span', { class: 'stat-ic', 'aria-hidden': 'true' }, ICON_PATHS[icon] ? svgIcon(icon) : icon),
    h('div', {}, h('b', {}, String(value)), h('small', {}, label)));
}

// ---------- Folder Proyek (sinkron akun) ----------
let projects = [], projectMembersList = [], projectOtherTasks = [], projectPeople = {};
let activeProject = 'all', projectsReady = false, projectFormOpen = false, editingProjectId = null;
let allProjects = [], showArchivedProjects = false, friendsLoadedOnce = false;
const projectById = (id) => projects.find((p) => p.id === id);
function projectStats(id) {
  const all = [...tasks.filter((t) => t.project_id === id).map((t) => ({ kind: t.kind, done: t.status === 'done' })),
    ...projectOtherTasks.filter((t) => t.project_id === id).map((t) => ({ kind: t.kind, done: t.status === 'completed' }))];
  const todos = all.filter((t) => t.kind !== 'reminder');
  const base = todos.length ? todos : all;
  return { done: base.filter((t) => t.done).length, total: base.length, reminders: all.length - todos.length };
}
function projectDeadlineText(iso) {
  if (!iso) return 'Tanpa deadline';
  const ms = Date.parse(iso) - Date.now();
  if (ms < 0) return `⚠️ Lewat deadline · ${fmtWhen(iso)}`;
  const d = Math.floor(ms / 86400000);
  return d === 0 ? `⏰ Tinggal ${Math.max(1, Math.round(ms / 3600000))} jam · ${fmtWhen(iso)}` : `⏳ Tinggal ${d} hari · ${fmtWhen(iso)}`;
}
async function loadProjects() {
  if (!cloud || !cloudUser) return;
  const { data, error } = await cloud.from('projects').select('*').order('created_at', { ascending: true });
  if (error) { projectsReady = false; return; }
  projectsReady = true;
  allProjects = data || [];
  projects = allProjects.filter((p) => showArchivedProjects || !p.archived || p.id === activeProject);
  if (!friendsLoadedOnce) { friendsLoadedOnce = true; loadFriendData().then(() => { if (view === 'all') render(); }).catch(() => {}); }
  const ids = projects.map((p) => p.id);
  if (ids.length) {
    const [o, m] = await Promise.all([
      cloud.from('tasks').select('*').in('project_id', ids).neq('owner_id', cloudUser.id),
      cloud.from('project_members').select('*').in('project_id', ids),
    ]);
    projectOtherTasks = o.data || [];
    projectMembersList = m.data || [];
    const need = [...new Set([...projectMembersList.map((x) => x.user_id), ...projects.map((x) => x.owner_id), ...projectOtherTasks.map((x) => x.owner_id)])]
      .filter((id) => id !== cloudUser.id && !projectPeople[id]);
    if (need.length) { const { data: people } = await cloud.from('profiles').select('id,display_name,color').in('id', need); for (const x of people || []) projectPeople[x.id] = x; }
  } else { projectOtherTasks = []; projectMembersList = []; }
  if (activeProject !== 'all' && activeProject !== 'none' && !projectById(activeProject)) activeProject = 'all';
  if (dashboardReady && view === 'all') render();
}
let projectReloadTimer = null;
function scheduleProjectReload() { clearTimeout(projectReloadTimer); projectReloadTimer = setTimeout(() => loadProjects().catch(console.error), 300); }
function personLabel(id) { return id === cloudUser?.id ? 'Kamu' : (projectPeople[id]?.display_name || 'Teman'); }
const PROJECT_PHOTO_MAX = 12 * 1024 * 1024; // batas file yang boleh dipilih (sebelum dikompres)
const PROJECT_PHOTO_SIZE = 512;             // foto disimpan 512x512, cukup untuk avatar folder & grup
// Foto dikompres di aplikasi sebelum diunggah: dipotong jadi persegi (bagian tengah),
// dikecilkan ke 512px, lalu disimpan sebagai WebP. Hasilnya biasanya di bawah 100 KB.
async function compressProjectPhoto(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const sx = (bitmap.width - side) / 2, sy = (bitmap.height - side) / 2;
    const size = Math.min(PROJECT_PHOTO_SIZE, side);
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    canvas.getContext('2d').drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
    bitmap.close?.();
    const toBlob = (type, q) => new Promise((res) => canvas.toBlob(res, type, q));
    const blob = (await toBlob('image/webp', 0.82)) || (await toBlob('image/jpeg', 0.82));
    if (!blob) return { blob: file, ext: (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || 'jpg' };
    return { blob, ext: blob.type === 'image/webp' ? 'webp' : 'jpg' };
  } catch (_) {
    return { blob: file, ext: (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 4) || 'jpg' };
  }
}
// Avatar proyek: foto kalau ada, kalau tidak emoji-nya.
function projectAvatar(p, cls = '') {
  const el = h('span', { class: `project-avatar${cls ? ' ' + cls : ''}` });
  if (p?.image_url) { el.classList.add('has-photo'); el.style.backgroundImage = `url("${p.image_url}")`; }
  else el.textContent = p?.emoji || '📁';
  return el;
}
function projectForConversation(conv) {
  return conv?.project_id ? (allProjects.find((x) => x.id === conv.project_id) || projects.find((x) => x.id === conv.project_id) || null) : null;
}
// Foto grup chat = foto proyeknya; kalau belum ada foto, pakai emoji proyek.
function groupAvatar(conv) {
  const project = projectForConversation(conv);
  if (project?.image_url) {
    const el = h('span', { class: 'cloud-avatar group-avatar has-photo' });
    el.style.backgroundImage = `url("${project.image_url}")`;
    return el;
  }
  return h('span', { class: 'cloud-avatar group-avatar' }, project?.emoji || groupEmoji(conv));
}
function projectBar() {
  const chip = (key, label, sub, extra = '', project = null) => h('button', { type: 'button', class: `project-chip${activeProject === key ? ' active' : ''}${extra}`, onclick: () => { activeProject = key; sfx('select'); render(); } },
    project ? projectAvatar(project, 'tiny') : null, h('span', {}, label), sub ? h('small', {}, sub) : null);
  const items = [chip('all', 'Semua'), chip('none', 'Umum')];
  for (const p of projects) {
    const st = projectStats(p.id);
    const late = p.deadline && Date.parse(p.deadline) < Date.now() && st.done < st.total;
    const soon = p.deadline && !late && Date.parse(p.deadline) - Date.now() < 3 * 86400000;
    items.push(chip(p.id, p.image_url ? p.title : `${p.emoji} ${p.title}`, st.total ? `${st.done}/${st.total}` : '', (p.archived ? ' archived' : '') + (late ? ' late' : soon ? ' soon' : ''), p.image_url ? p : null));
  }
  const archivedCount = allProjects.filter((p) => p.archived).length;
  if (archivedCount) items.push(h('button', { type: 'button', class: 'project-chip ghosty', onclick: () => { showArchivedProjects = !showArchivedProjects; loadProjects().then(render).catch(console.error); } },
    showArchivedProjects ? 'Sembunyikan arsip' : `Arsip (${archivedCount})`));
  if (projectFormOpen) items.push(projectForm(editingProjectId ? projectById(editingProjectId) : null));
  else items.push(h('button', { type: 'button', class: 'project-chip add', onclick: () => { editingProjectId = null; projectFormOpen = true; render(); } }, '+ Proyek'));
  return h('div', { class: 'project-bar' }, items);
}
// Form buat / edit proyek (sama dengan web app: nama, ikon, deadline)
const PROJECT_EMOJIS = ['📁', '🎉', '🎬', '🎨', '📢', '🕋', '🏫', '🏡', '💼', '📚', '🚌', '⭐', '💪', '🥗', '💧', '📅'];
function toLocalValue(iso) { return iso ? toLocalInput(iso) : ''; }
function projectForm(p) {
  const input = h('input', { type: 'text', maxlength: '120', placeholder: 'Nama folder, mis. Program Gym', class: 'project-input' });
  // Foto proyek (opsional). Foto yang sama dipakai jadi foto grup chat proyek.
  let photoFile = null, photoUrl = p?.image_url || null, photoCleared = false;
  const photoBtn = h('button', { type: 'button', class: 'project-photo-btn', title: 'Foto proyek (opsional)', onclick: () => picker.click() });
  const paintPhoto = () => {
    photoBtn.replaceChildren();
    photoBtn.classList.toggle('has-photo', !!photoUrl);
    if (photoUrl) { photoBtn.style.backgroundImage = `url("${photoUrl}")`; photoBtn.append(h('i', { class: 'photo-x', title: 'Hapus foto', onclick: (e) => { e.stopPropagation(); photoFile = null; photoUrl = null; photoCleared = true; paintPhoto(); } }, '×')); }
    else { photoBtn.style.backgroundImage = ''; photoBtn.append(h('span', {}, '📷')); }
  };
  const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', class: 'project-photo-input', onchange: () => {
    const file = picker.files?.[0]; picker.value = '';
    if (!file) return;
    if (file.size > PROJECT_PHOTO_MAX) { cloudNotice('Foto terlalu besar. Maksimal 12 MB.', true); return; }
    photoFile = file; photoCleared = false;
    if (photoUrl?.startsWith('blob:')) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(file); paintPhoto();
  } });
  paintPhoto();
  input.value = p?.title || '';
  const emoji = h('select', { class: 'project-input project-emoji-select', title: 'Ikon' }, PROJECT_EMOJIS.map((e) => h('option', { value: e, selected: (p?.emoji || '📁') === e }, e)));
  if (p?.emoji && !PROJECT_EMOJIS.includes(p.emoji)) emoji.prepend(h('option', { value: p.emoji, selected: true }, p.emoji));
  const date = h('input', { type: 'datetime-local', class: 'project-input', title: 'Deadline proyek (opsional)' });
  date.value = toLocalValue(p?.deadline);
  const close = () => { projectFormOpen = false; editingProjectId = null; render(); };
  const save = async (e) => {
    const title = input.value.trim(); if (!title) { input.focus(); return; }
    const btn = e?.currentTarget; if (btn) btn.disabled = true;
    const row = { title, emoji: emoji.value || '📁', deadline: date.value ? new Date(date.value).toISOString() : null, updated_at: new Date().toISOString() };
    const { data, error } = p
      ? await cloud.from('projects').update(row).eq('id', p.id).select().single()
      : await cloud.from('projects').insert({ ...row, owner_id: cloudUser.id }).select().single();
    if (btn) btn.disabled = false;
    if (error) { cloudNotice(`Folder gagal disimpan: ${error.message}`, true); return; }
    if (photoFile || photoCleared) {
      if (btn) btn.disabled = true;
      const photo = await saveProjectPhoto(data.id, photoFile, photoCleared);
      if (btn) btn.disabled = false;
      if (!photo.ok) cloudNotice(`Folder tersimpan, tapi fotonya gagal: ${photo.message}`, true);
    }
    projectFormOpen = false; editingProjectId = null; activeProject = data.id; sfx('success'); await loadProjects(); render();
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') close(); });
  setTimeout(() => input.focus(), 30);
  return h('span', { class: 'project-new' }, photoBtn, picker, emoji, input, date,
    h('button', { type: 'button', class: 'soft-btn', onclick: save }, p ? 'Simpan' : 'Buat'),
    h('button', { type: 'button', class: 'icon-btn', onclick: close }, 'Batal'));
}
// Unggah/hapus foto proyek di bucket publik 'project-photos' (nama file: <id proyek>/<waktu>.<ext>).
async function saveProjectPhoto(projectId, file, cleared) {
  try {
    let imageUrl = null;
    if (file) {
      const { blob, ext } = await compressProjectPhoto(file);
      if (blob.size > 3 * 1024 * 1024) return { ok: false, message: 'Foto terlalu besar dan gagal dikompres. Coba foto lain.' };
      const path = `${projectId}/${Date.now()}.${ext}`;
      const { error } = await cloud.storage.from('project-photos').upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true });
      if (error) return { ok: false, message: error.message };
      imageUrl = cloud.storage.from('project-photos').getPublicUrl(path).data.publicUrl;
    } else if (!cleared) return { ok: true };
    const { error } = await cloud.from('projects').update({ image_url: imageUrl, updated_at: new Date().toISOString() }).eq('id', projectId);
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (err) { return { ok: false, message: err?.message || 'Gagal menyimpan foto.' }; }
}
async function projectAction(fn, okMsg) {
  const { error } = await fn();
  if (error) { cloudNotice(error.message, true); return false; }
  if (okMsg) cloudNotice(okMsg);
  await loadProjects(); render();
  return true;
}
function projectGroupChat(projectId) { return conversations.find((c) => c.project_id === projectId) || null; }
function projectHeader(p) {
  const st = projectStats(p.id);
  const pct = st.total ? Math.round((st.done / st.total) * 100) : 0;
  const members = [p.owner_id, ...projectMembersList.filter((m) => m.project_id === p.id).map((m) => m.user_id)];
  const mine = p.owner_id === cloudUser?.id;
  const fill = h('i'); fill.style.width = `${pct}%`; // CSP: jangan pakai atribut style
  const act = (label, fn, cls = '') => h('button', { type: 'button', class: `project-act${cls ? ' ' + cls : ''}`, onclick: fn }, label);
  const group = projectGroupChat(p.id);
  const actions = h('div', { class: 'project-head-actions' },
    group ? act('Chat grup', () => openCloudConversation(group), 'primary') : null,
    act('Edit', () => { editingProjectId = p.id; projectFormOpen = true; render(); }),
    act(p.archived ? 'Aktifkan' : 'Arsipkan', () => projectAction(() => cloud.from('projects').update({ archived: !p.archived, updated_at: new Date().toISOString() }).eq('id', p.id), p.archived ? 'Proyek diaktifkan lagi.' : 'Proyek diarsipkan.')),
    mine
      ? act('Hapus', () => { if (!confirm(`Hapus proyek "${p.title}"? To-do & pengingat di dalamnya tidak ikut terhapus, pindah ke Umum.`)) return; sfx('delete'); activeProject = 'all'; projectAction(() => cloud.from('projects').delete().eq('id', p.id), 'Proyek dihapus.'); }, 'danger')
      : act('Keluar', () => { if (!confirm(`Keluar dari proyek "${p.title}"?`)) return; activeProject = 'all'; projectAction(() => cloud.from('project_members').delete().eq('project_id', p.id).eq('user_id', cloudUser.id), 'Kamu keluar dari proyek.'); }, 'danger'));
  const chips = members.map((id) => h('span', { class: 'member-chip' }, `${personLabel(id)}${id === p.owner_id ? ' 👑' : ''}`,
    mine && id !== cloudUser.id ? h('button', { type: 'button', class: 'member-x', title: 'Keluarkan', onclick: () => {
      if (!confirm(`Keluarkan ${personLabel(id)} dari proyek?`)) return;
      projectAction(() => cloud.from('project_members').delete().eq('project_id', p.id).eq('user_id', id));
    } }, '×') : null));
  let invite = null;
  if (mine) {
    const can = friendRows.filter((f) => !members.includes(f.id));
    if (can.length) {
      invite = h('select', { class: 'invite-select', onchange: async (e) => {
        const id = e.target.value; if (!id) return; e.target.disabled = true;
        const { error } = await cloud.from('project_members').insert({ project_id: p.id, user_id: id, added_by: cloudUser.id });
        e.target.disabled = false;
        if (error) { cloudNotice(error.code === '42501' ? 'Hanya bisa mengajak teman yang sudah berteman.' : error.message, true); return; }
        sfx('success'); cloudNotice('Teman diajak. Chat grup proyek otomatis dibuat di Pesan Teman.');
        await Promise.all([loadProjects(), loadCloudConversations().catch(() => {})]); render();
      } }, h('option', { value: '' }, '+ Ajak teman…'), can.map((f) => h('option', { value: f.id }, f.display_name || 'Teman')));
    } else if (!friendRows.length) invite = h('small', { class: 'muted' }, 'Tambah teman dulu untuk kerja bareng.');
  }
  return h('section', { class: 'project-head' },
    h('div', { class: 'project-head-top' },
      projectAvatar(p, 'big'),
      h('div', { class: 'project-head-title' }, h('h3', {}, p.title + (p.archived ? ' (arsip)' : '')), h('small', {}, projectDeadlineText(p.deadline))),
      actions),
    h('div', { class: 'project-progress' }, h('div', { class: 'project-progress-bar' }, fill),
      h('small', {}, st.total ? `${st.done} dari ${st.total} selesai · ${pct}%${st.reminders ? ` · ${st.reminders} pengingat` : ''}` : 'Belum ada to-do. Tambah tugas atau minta balBul.')),
    h('div', { class: 'project-members' }, chips, invite));
}
function otherTaskRow(t) {
  const done = t.status === 'completed';
  const reminder = t.kind === 'reminder';
  const when = reminder ? t.reminder_at : t.due_at;
  const save = async (checked) => {
    const now = new Date().toISOString();
    const { error } = await cloud.from('tasks').update({ status: checked ? 'completed' : 'pending', completed_at: checked ? now : null, updated_at: now }).eq('id', t.id);
    if (error) cloudNotice(error.message, true); else scheduleProjectReload();
  };
  const row = h('div', { class: `task ${done ? 'done' : 'pending'}${reminder ? ' is-reminder' : ' is-todo'} is-other`, 'data-id': t.id },
    reminder ? reminderIcon()
      : h('input', { type: 'checkbox', checked: done, 'aria-label': 'Tandai selesai', onchange: (e) => checkTodo(row, e.target.checked, () => save(e.target.checked)) }),
    h('div', { class: 'body' }, h('div', { class: 'title' }, h('span', { class: 'title-text' }, t.title)),
      h('div', { class: 'desc' }, h('span', { class: `kind-tag ${reminder ? 'reminder' : 'todo'}` }, reminder ? 'Pengingat' : 'To-Do'), ` · oleh ${personLabel(t.owner_id)}`)),
    h('span', { class: `chip ${t.priority || 'medium'}` }, PRIORITY_LABEL[t.priority] || PRIORITY_LABEL.medium),
    when ? h('span', { class: 'when' }, fmtWhen(when)) : null);
  return row;
}

// ---------- Popup kalender (libur nasional, hari besar Islam, Hijriah, deadline) ----------
const CAL = window.balbulCalendar;
let calMonth = null, calSelected = null, calAnchor = null;
const MONTHS_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
function hijriLabel(date) {
  const hj = CAL?.hijriFor(date);
  return hj ? `${hj.day} ${hj.monthName} ${hj.year} H` : '';
}
function calKey(date) { return CAL ? CAL.keyOf(date) : date.toISOString().slice(0, 10); }
function deadlinesOn(key) {
  const out = [];
  const same = (iso) => iso && calKey(new Date(iso)) === key;
  for (const t of tasks) {
    if (t.kind === 'reminder') { if (same(t.reminder_at)) out.push({ kind: 'reminder', title: t.title, time: t.reminder_at, done: t.status === 'done' }); }
    else if (same(t.deadline)) out.push({ kind: 'task', title: t.title, time: t.deadline, done: t.status === 'done' });
  }
  for (const t of projectOtherTasks) if (same(t.kind === 'reminder' ? t.reminder_at : t.due_at)) out.push({ kind: t.kind === 'reminder' ? 'reminder' : 'task', title: `${t.title} (oleh ${personLabel(t.owner_id)})`, time: t.kind === 'reminder' ? t.reminder_at : t.due_at, done: t.status === 'completed' });
  for (const p of projects) if (same(p.deadline)) out.push({ kind: 'project', title: `Deadline proyek ${p.emoji} ${p.title}`, time: p.deadline, done: false });
  return out.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
function toggleCalendar(anchor) {
  const open = $('#cal-pop');
  if (open) { closeCalendar(); return; }
  calAnchor = anchor;
  const now = new Date();
  calMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  calSelected = calKey(now);
  sfx('expand');
  renderCalendar();
  setTimeout(() => document.addEventListener('mousedown', calOutside), 0);
  document.addEventListener('keydown', calKeys);
}
function closeCalendar() {
  $('#cal-pop')?.remove();
  document.removeEventListener('mousedown', calOutside);
  document.removeEventListener('keydown', calKeys);
}
function calOutside(e) { if (!e.target.closest('#cal-pop') && !e.target.closest('.date-btn')) closeCalendar(); }
function calKeys(e) {
  if (e.key === 'Escape') closeCalendar();
  else if (e.key === 'ArrowLeft' && e.altKey) shiftCalendar(-1);
  else if (e.key === 'ArrowRight' && e.altKey) shiftCalendar(1);
}
function shiftCalendar(step) { calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + step, 1); sfx('select'); renderCalendar(); }
function renderCalendar() {
  if (!CAL) return;
  const y = calMonth.getFullYear(), m = calMonth.getMonth();
  const todayKey = calKey(new Date());
  const first = new Date(y, m, 1, 12);
  const daysIn = new Date(y, m + 1, 0).getDate();
  const hStart = CAL.hijriFor(first), hEnd = CAL.hijriFor(new Date(y, m, daysIn, 12));
  const hijriRange = hStart && hEnd ? (hStart.month === hEnd.month ? `${hStart.monthName} ${hStart.year} H` : `${hStart.monthName}${hStart.year !== hEnd.year ? ' ' + hStart.year : ''} – ${hEnd.monthName} ${hEnd.year} H`) : '';
  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(h('div', { class: 'cal-cell empty' }));
  const monthEvents = [];
  for (let d = 1; d <= daysIn; d++) {
    const date = new Date(y, m, d, 12);
    const key = calKey(date);
    const ev = CAL.eventsFor(date);
    const dl = deadlinesOn(key);
    const hj = CAL.hijriFor(date);
    const national = ev.some((e) => e.type === 'national');
    const leave = ev.some((e) => e.type === 'leave');
    const islam = ev.some((e) => e.islam);
    const observance = ev.some((e) => e.type === 'observance');
    for (const e of ev) monthEvents.push({ d, ...e });
    const dots = [
      national ? h('i', { class: 'dot holiday' }) : leave ? h('i', { class: 'dot leave' }) : null,
      islam ? h('i', { class: 'dot islam' }) : null,
      observance && !national ? h('i', { class: 'dot observance' }) : null,
      dl.some((x) => !x.done) ? h('i', { class: 'dot deadline' }) : null,
    ].filter(Boolean);
    cells.push(h('button', {
      type: 'button',
      class: `cal-cell${date.getDay() === 0 || national ? ' red' : ''}${leave && !national ? ' leave' : ''}${key === todayKey ? ' today' : ''}${key === calSelected ? ' selected' : ''}`,
      title: [...ev.map((e) => e.name), ...dl.map((x) => x.title)].join('\n') || null,
      onclick: () => { calSelected = key; sfx('select'); renderCalendar(); },
    }, h('b', {}, String(d)), h('small', {}, hj ? String(hj.day) : ''), h('span', { class: 'cal-dots' }, dots)));
  }

  // detail tanggal terpilih
  const [sy, sm, sd] = calSelected.split('-').map(Number);
  const sel = new Date(sy, sm - 1, sd, 12);
  const selEv = CAL.eventsFor(sel);
  const selDl = deadlinesOn(calSelected);
  const detailItems = [
    ...selEv.map((e) => h('li', { class: `cal-item ${e.type}` }, h('i', { class: `dot ${e.type === 'national' ? 'holiday' : e.type === 'leave' ? 'leave' : e.type === 'observance' ? 'observance' : 'islam'}` }),
      h('span', {}, e.name), h('small', {}, e.type === 'national' ? 'Libur nasional' : e.type === 'leave' ? 'Cuti bersama' : e.type === 'observance' ? 'Hari peringatan · tidak libur' : 'Hari besar Islam · perkiraan'))),
    ...selDl.map((x) => h('li', { class: `cal-item deadline${x.done ? ' done' : ''}` }, h('i', { class: 'dot deadline' }),
      h('span', { class: 'cal-item-title' }, x.kind === 'project' ? '📁 ' : svgIcon(x.kind === 'reminder' ? 'bell' : 'todo', 'svg-ic cal-ic'), x.kind === 'project' ? x.title : ` ${x.title}`),
      h('small', {}, new Date(x.time).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + (x.done ? ' · selesai' : '')))),
  ];
  const detail = h('div', { class: 'cal-detail' },
    h('div', { class: 'cal-detail-head' },
      h('strong', {}, sel.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })),
      h('small', {}, hijriLabel(sel))),
    detailItems.length ? h('ul', {}, detailItems) : h('p', { class: 'cal-empty' }, 'Tidak ada libur atau deadline di tanggal ini.'));

  const holidaysThisMonth = monthEvents.filter((e) => e.type === 'national' || e.type === 'leave' || e.islam || e.type === 'observance');
  const monthList = holidaysThisMonth.length ? h('div', { class: 'cal-month-list' },
    h('div', { class: 'cal-section-title' }, `Tanggal penting ${MONTHS_ID[m]}`),
    h('ul', {}, holidaysThisMonth.map((e) => h('li', { class: `cal-item ${e.type}` },
      h('b', {}, String(e.d)), h('span', {}, e.name), h('small', {}, e.type === 'national' ? 'Libur' : e.type === 'leave' ? 'Cuti bersama' : e.type === 'observance' ? 'Peringatan' : 'Perkiraan'))))) : null;

  const pop = h('div', { id: 'cal-pop', role: 'dialog', 'aria-label': 'Kalender' },
    h('div', { class: 'cal-head' },
      h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Bulan sebelumnya', onclick: () => shiftCalendar(-1) }, '‹'),
      h('div', { class: 'cal-title' }, h('strong', {}, `${MONTHS_ID[m]} ${y}`), h('small', {}, hijriRange)),
      h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Bulan berikutnya', onclick: () => shiftCalendar(1) }, '›')),
    h('div', { class: 'cal-week' }, ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map((d, i) => h('span', { class: i === 0 ? 'red' : '' }, d))),
    h('div', { class: 'cal-grid' }, cells),
    h('div', { class: 'cal-legend' },
      h('span', {}, h('i', { class: 'dot holiday' }), 'Libur nasional'), h('span', {}, h('i', { class: 'dot leave' }), 'Cuti bersama'),
      h('span', {}, h('i', { class: 'dot islam' }), 'Hari besar Islam'), h('span', {}, h('i', { class: 'dot observance' }), 'Hari peringatan'), h('span', {}, h('i', { class: 'dot deadline' }), 'Deadline / pengingat'),
      calKey(calMonth) !== calKey(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) ? h('button', { type: 'button', class: 'cal-today', onclick: () => { const n = new Date(); calMonth = new Date(n.getFullYear(), n.getMonth(), 1); calSelected = calKey(n); renderCalendar(); } }, 'Hari ini') : null),
    detail,
    monthList,
    CAL.hasHolidayData(y) ? h('p', { class: 'cal-note' }, 'Libur sesuai SKB 3 Menteri. Tanggal Hijriah & hari besar Islam non-libur adalah perkiraan.')
      : h('p', { class: 'cal-note' }, `Daftar libur resmi ${y} belum tersedia. Tanggal Hijriah tetap ditampilkan (perkiraan).`));

  const old = $('#cal-pop');
  if (old) old.replaceWith(pop); else document.body.append(pop);
  // posisikan di bawah tulisan tanggal, tetap di dalam layar
  const r = calAnchor?.getBoundingClientRect();
  if (r) {
    const w = pop.offsetWidth, hgt = pop.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 12);
    let top = r.bottom + 8;
    if (top + hgt > window.innerHeight - 8) top = Math.max(8, window.innerHeight - hgt - 8);
    pop.style.left = `${Math.max(8, left)}px`;
    pop.style.top = `${top}px`;
  }
}

function renderTasksView() {
  const now = new Date();
  let list, title, subtitle;
  if (view === 'today') {
    list = tasks.filter(isToday);
    title = 'Hari ini';
    subtitle = 'Tugas utama yang sebaiknya kamu selesaikan hari ini.';
  } else if (view === 'done') {
    list = tasks.filter((t) => t.status === 'done');
    title = 'Selesai';
    subtitle = 'Semua yang sudah kamu tuntaskan. Mantap! 🎉';
  } else {
    list = tasks;
    title = 'Semua tugas';
    subtitle = 'To-do dan pengingat kamu, diurutkan dari yang paling dekat.';
    if (projectsReady && activeProject !== 'all') {
      list = tasks.filter((t) => activeProject === 'none' ? !t.project_id : t.project_id === activeProject);
      const p = projectById(activeProject);
      if (p) { title = `${p.emoji} ${p.title}`; subtitle = 'Isi folder proyek ini.'; }
      else if (activeProject === 'none') { title = 'Umum'; subtitle = 'To-do dan pengingat yang tidak masuk proyek.'; }
    }
  }

  const todays = tasks.filter(isToday);
  const countable = todays.filter((t) => !isReminder(t));
  const done = countable.filter((t) => t.status === 'done').length;
  const activeReminders = tasks.filter((t) => isReminder(t) && t.status !== 'done').length;
  const name = String(cloudProfile?.display_name || '').trim().split(/\s+/)[0];
  const pending = countable.length - done;

  const hero = h('header', { class: 'hero' },
    h('h1', {}, `Selamat ${greetingWord(now)}${name ? ', ' + name : ''} 👋`),
    h('button', { class: 'date date-btn', type: 'button', title: 'Buka kalender', 'aria-haspopup': 'dialog', onclick: (e) => toggleCalendar(e.currentTarget) },
      now.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      hijriLabel(now) ? h('span', { class: 'date-hijri' }, ` · ${hijriLabel(now)}`) : null,
      h('span', { class: 'date-cal-ic', 'aria-hidden': 'true' }, ' 📅')),
    h('p', { class: 'lead' }, pending > 0
      ? `Ada ${pending} to-do yang menunggu hari ini. Ayo selesaikan bersama balBul!`
      : countable.length ? 'Semua to-do hari ini beres. Keren! ✨' : 'Belum ada to-do hari ini. Tambah sendiri, atau minta balBul di panel kanan.'));

  const stats = h('div', { class: 'stats' },
    statItem('todo', countable.length, 'to-do hari ini'),
    statItem('check', done, 'selesai'),
    statItem('bell', activeReminders, 'pengingat aktif'));

  const filterBar = view === 'done' ? null : h('div', { class: 'kind-filter', role: 'tablist', 'aria-label': 'Tampilkan' },
    [['all', 'Semua', null], ['todo', 'To-Do', 'todo'], ['reminder', 'Pengingat', 'bell']].map(([key, label, ic]) =>
      h('button', { type: 'button', role: 'tab', 'aria-selected': String(kindFilter === key), class: kindFilter === key ? 'on' : '',
        onclick: () => { if (kindFilter === key) return; kindFilter = key; try { localStorage.setItem('balbul-kind-filter', key); } catch (_) {} sfx('select'); render(); } },
        ic ? svgIcon(ic) : null, label)));
  const section = h('div', { class: 'section-head' },
    h('div', {}, h('h2', {}, title), h('p', {}, subtitle), filterBar),
    view === 'done' ? null : h('div', { class: 'section-actions' },
      h('button', { class: 'soft-btn', type: 'button', onclick: () => openForm(null, 'task') }, '+ To-Do'),
      h('button', { class: 'soft-btn ghost', type: 'button', onclick: () => openForm(null, 'reminder') }, '+ Pengingat')));

  const p = view === 'all' && projectsReady ? projectById(activeProject) : null;
  const others = p ? projectOtherTasks.filter((x) => x.project_id === p.id) : [];
  let body;
  if (view === 'done') {
    const rows = sortTasks(list).map(taskRow);
    body = rows.length ? h('div', { class: 'list' }, rows) : h('div', { class: 'empty' }, 'Belum ada tugas yang selesai.');
  } else if (!list.length && !others.length) {
    body = h('div', { class: 'empty' }, 'Belum ada to-do atau pengingat. Klik "+ To-Do" atau "+ Pengingat", atau suruh balBul di panel kanan.');
  } else {
    // To-Do dan Pengingat dipisah supaya jelas mana yang dicentang dan mana yang cuma bunyi.
    const todos = kindFilter === 'reminder' ? [] : sortTasks(list.filter((t) => !isReminder(t)));
    const rems = kindFilter === 'todo' ? [] : sortTasks(list.filter(isReminder));
    const otherTodos = kindFilter === 'reminder' ? [] : others.filter((t) => t.kind !== 'reminder');
    const otherRems = kindFilter === 'todo' ? [] : others.filter((t) => t.kind === 'reminder');
    const groups = [];
    if (kindFilter !== 'reminder' && (todos.length || otherTodos.length || !rems.length || kindFilter === 'todo')) groups.push(taskGroup('todo',
      [...todos.filter((t) => t.status !== 'done').map(taskRow), ...otherTodos.filter((t) => t.status !== 'completed').map(otherTaskRow)],
      [...todos.filter((t) => t.status === 'done').map(taskRow), ...otherTodos.filter((t) => t.status === 'completed').map(otherTaskRow)]));
    if (kindFilter !== 'todo' && (rems.length || otherRems.length || kindFilter === 'reminder')) groups.push(taskGroup('reminder',
      [...rems.filter((t) => t.status !== 'done').map(taskRow), ...otherRems.filter((t) => t.status !== 'completed').map(otherTaskRow)],
      view === 'all' ? [...rems.filter((t) => t.status === 'done').map(taskRow), ...otherRems.filter((t) => t.status === 'completed').map(otherTaskRow)] : []));
    body = h('div', { class: 'task-groups' }, groups);
  }

  const projectUi = view === 'all' && projectsReady ? [projectBar(), p ? projectHeader(p) : null] : [];
  $('#main').replaceChildren(hero, stats, section, h('div', { id: 'cloud-notice', class: 'cloud-notice' }), ...projectUi.filter(Boolean), body);

}

// warna balBul: aksen tampilan + ikon avatar mengikuti warna pilihan
let myColor = null;
function syncMyColor() {
  const c = window.balbulColor?.normalizeHex(myColor);
  if (!c || !cloud || !cloudUser || (cloudProfile?.color || '').toLowerCase() === c) return;
  cloud.from('profiles').update({ color: c }).eq('id', cloudUser.id).then(({ error }) => { if (!error && cloudProfile) cloudProfile.color = c; });
}
// avatar teman memakai warna balBul mereka
const friendAvatarCache = new Map();
function paintFriendAvatars() {
  if (!window.balbulColor) return;
  document.querySelectorAll('.cloud-avatar[data-color]').forEach((el) => {
    const c = window.balbulColor.normalizeHex(el.dataset.color);
    if (!c || el.dataset.painted === c) return;
    el.dataset.painted = c;
    el.style.borderColor = window.balbulColor.theme(c).accent;
    const apply = (url) => { if (url) el.style.setProperty('--avatar-img', `url("${url}")`); };
    if (friendAvatarCache.has(c)) return apply(friendAvatarCache.get(c));
    api.getAvatar(c).then((url) => { friendAvatarCache.set(c, url); apply(url); }).catch(() => {});
  });
}
new MutationObserver(() => requestAnimationFrame(paintFriendAvatars)).observe(document.body, { childList: true, subtree: true });
// Mode tampilan: terang / gelap / ikuti Windows
let appearance = 'light';
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function applyAppearance(mode) {
  appearance = ['light', 'dark', 'system'].includes(mode) ? mode : 'light';
  const dark = appearance === 'dark' || (appearance === 'system' && !!darkQuery?.matches);
  document.documentElement.classList.toggle('theme-dark', dark);
}
darkQuery?.addEventListener?.('change', () => { if (appearance === 'system') applyAppearance('system'); });
applyAppearance('light');
api.getSettings?.().then((st) => { if (st) { applyAppearance(st.theme); applyDockSize(st.size); } }).catch(() => {});

function applyTheme(s) {
  if (s) { window.balbulSfx?.setEnabled(s.uiSound !== false); applyAppearance(s.theme); }
  if (!s || !s.color || !window.balbulColor) return;
  myColor = s.color; syncMyColor();
  const t = window.balbulColor.theme(s.color);
  const st = document.documentElement.style;
  st.setProperty('--accent', t.accent);
  st.setProperty('--accent-2', t.accent2);
  refreshSprites();
  api.getAvatar().then((url) => { if (url) st.setProperty('--avatar-img', `url("${url}")`); }).catch(() => {});
}

// gambar balBul di dashboard selalu memakai warna pilihan
const spriteNow = new WeakMap();
function setSprite(img, name) {
  spriteNow.set(img, name);
  api.getSprite(name, false).then((url) => { if (url && spriteNow.get(img) === name) img.src = url; }).catch(() => {});
}
function refreshSprites() {
  document.querySelectorAll('.brand-img').forEach((i) => setSprite(i, 'idle'));
}

let liveSizeTimer = null;
function liveSize(n) { clearTimeout(liveSizeTimer); liveSizeTimer = setTimeout(() => api.setSettings({ size: n }), 60); }
function settingRow(name, hint, control) {
  return h('div', { class: 'setting' },
    h('div', {}, h('div', { class: 'name' }, name), hint ? h('div', { class: 'hint' }, hint) : null),
    h('div', { class: 'ctl' }, control));
}

let updateState = null;
function updateStatusText(u) {
  if (!u) return 'Memuat status update…';
  switch (u.status) {
    case 'checking': return 'Sedang cek versi terbaru…';
    case 'latest': return 'Sudah versi terbaru 🎉';
    case 'downloading': return `Mengunduh versi ${u.latest || 'baru'}… ${u.percent || 0}%`;
    case 'downloaded': return `Versi ${u.latest || 'baru'} siap dipasang.`;
    case 'error': return u.message || 'Gagal cek update.';
    case 'dev': return u.message || 'Cek update hanya tersedia di aplikasi hasil install (.exe).';
    default: return 'Tekan "Cek update" untuk mencari versi terbaru.';
  }
}
function updateControl() {
  const u = updateState;
  const busy = u?.status === 'checking' || u?.status === 'downloading';
  const ready = u?.status === 'downloaded';
  const status = h('span', { class: 'update-status' + (u?.status === 'error' ? ' error' : ''), 'aria-live': 'polite' }, updateStatusText(u));
  const button = ready
    ? h('button', { class: 'cloud-btn', type: 'button', onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Memulai ulang…';
        const ok = await api.installUpdate();
        if (!ok) { e.target.disabled = false; e.target.textContent = 'Pasang & mulai ulang'; }
      } }, 'Pasang & mulai ulang')
    : h('button', { class: 'icon-btn', type: 'button', disabled: busy || u?.status === 'dev', onclick: () => {
        updateState = { ...(updateState || {}), status: 'checking' };
        refreshUpdateRow();
        api.checkForUpdate().then((state) => { if (state) { updateState = state; refreshUpdateRow(); } });
      } }, busy ? 'Mengecek…' : 'Cek update');
  return h('div', { id: 'update-ctl', class: 'update-ctl' }, status, button);
}
function refreshUpdateRow() {
  const el = document.getElementById('update-ctl');
  if (el) el.replaceWith(updateControl());
}
function updateRow() {
  const version = updateState?.current ? `Versi terpasang: ${updateState.current}` : 'Versi terpasang: –';
  return settingRow('Update aplikasi', `${version}. balBul juga cek update otomatis tiap 6 jam.`, updateControl());
}
api.on('update:state', (state) => {
  updateState = state;
  if (view !== 'settings') return;
  // Perbarui teks versi + tombol tanpa render ulang seluruh halaman.
  const row = document.getElementById('update-ctl')?.closest('.setting');
  if (row) row.replaceWith(updateRow()); else refreshUpdateRow();
});
api.getUpdateState?.().then((state) => { updateState = state; if (view === 'settings') renderSettingsView(); }).catch(() => {});

// ---------- sinkron Notion ----------
let notionStatus = null;
function notionStatusText(n) {
  if (!n) return 'Memuat…';
  if (n.busy) return 'Sedang sinkron…';
  if (n.error) return n.error;
  if (!n.connected) return 'Belum tersambung.';
  const when = n.lastSync ? new Date(n.lastSync).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '–';
  return `Tersambung ke "${n.databaseTitle}". Sinkron terakhir ${when}.`;
}
function notionControl() {
  const n = notionStatus;
  const status = h('span', { class: 'update-status' + (n?.error ? ' error' : ''), 'aria-live': 'polite' }, notionStatusText(n));
  if (n?.connected) {
    return h('div', { id: 'notion-ctl', class: 'update-ctl' }, status,
      h('button', { class: 'icon-btn', type: 'button', disabled: !!n.busy, onclick: () => { notionStatus = { ...n, busy: true }; refreshNotionRow(); api.notionSync(); } }, 'Sinkron sekarang'),
      h('button', { class: 'icon-btn', type: 'button', onclick: async () => { notionStatus = await api.notionDisconnect(); refreshNotionRow(); } }, 'Putuskan'));
  }
  const token = h('input', { type: 'password', placeholder: 'Token integrasi (ntn_…)', autocomplete: 'off' });
  const db = h('input', { type: 'text', placeholder: 'Link database Notion' });
  const btn = h('button', { class: 'cloud-btn', type: 'button', onclick: async () => {
    btn.disabled = true; btn.textContent = 'Menyambung…';
    const res = await api.notionConnect(token.value, db.value);
    if (res.ok) notionStatus = res.status;
    else notionStatus = { connected: false, error: res.error };
    refreshNotionRow();
  } }, 'Sambungkan');
  return h('div', { id: 'notion-ctl', class: 'notion-ctl' }, token, db, btn, status);
}
function refreshNotionRow() {
  const el = document.getElementById('notion-ctl');
  if (el) el.replaceWith(notionControl());
}
function notionRow() {
  const help = h('a', { href: '#', onclick: (e) => { e.preventDefault(); api.openExternalLink('https://www.notion.so/profile/integrations'); } }, 'Buat token di sini');
  return settingRow('Sinkron Notion',
    h('span', {}, 'To-do & pengingat sinkron 2 arah dengan satu database Notion. ', help,
      ', lalu di database Notion: ••• → Connections → tambahkan integrasinya.'),
    notionControl());
}
api.on('notion:status', (st) => { notionStatus = st; if (view === 'settings') refreshNotionRow(); });
api.notionStatus?.().then((st) => { notionStatus = st; if (view === 'settings') refreshNotionRow(); }).catch(() => {});

function renderSettingsView() {
  const s = settings;
  const sizeVal = h('span', {}, `${s.size}px`);
  const opacityVal = h('span', {}, `${s.opacity}%`);

  const size = h('input', {
    type: 'range', min: '100', max: '260', step: '10', value: String(s.size),
    // langsung kelihatan: balBul di Dashboard & desktop ikut membesar/mengecil selama slider digeser
    oninput: (e) => { sizeVal.textContent = `${e.target.value}px`; applyDockSize(e.target.value); liveSize(Number(e.target.value)); },
    onchange: (e) => api.setSettings({ size: Number(e.target.value) }),
  });
  const opacity = h('input', {
    type: 'range', min: '30', max: '100', step: '5', value: String(s.opacity),
    oninput: (e) => { opacityVal.textContent = `${e.target.value}%`; },
    onchange: (e) => api.setSettings({ opacity: Number(e.target.value) }),
  });
  const check = (key) => h('input', {
    type: 'checkbox', checked: !!s[key], onchange: (e) => { sfx(e.target.checked ? 'toggle-on' : 'toggle-off', { force: true }); api.setSettings({ [key]: e.target.checked }); },
  });
  const time = (key) => h('input', {
    type: 'time', value: s[key], onchange: (e) => { if (e.target.value) api.setSettings({ [key]: e.target.value }); },
  });
  const quick = [['#35e0ff', 'Biru'], ['#ff5fa8', 'Pink'], ['#9b59ff', 'Ungu'], ['#ffc933', 'Gold'], ['#f5f0e1', 'Off-white']];
  const picker = h('input', {
    type: 'color', value: window.balbulColor.normalizeHex(s.color) || '#35e0ff', title: 'Pilih warna',
    onchange: (e) => api.setSettings({ color: e.target.value }),
  });
  const colorCtl = h('div', { class: 'color-ctl' }, picker,
    quick.map(([c, name]) => {
      const dot = h('button', { type: 'button', class: 'color-dot', title: name, onclick: () => api.setSettings({ color: c }) });
      dot.style.background = c;
      return dot;
    }));
  const encourage = h('select', { onchange: (e) => api.setSettings({ encourageEveryMin: Number(e.target.value) }) },
    [[0, 'Mati'], [30, 'Tiap 30 menit'], [60, 'Tiap 1 jam'], [120, 'Tiap 2 jam']].map(([v, label]) =>
      h('option', { value: String(v), selected: v === s.encourageEveryMin }, label)));

  $('#main').replaceChildren(
    h('div', { class: 'head' }, h('h1', {}, 'Pengaturan')),
    settingRow('Tema tampilan', 'Pilih tampilan terang, gelap, atau ikuti pengaturan Windows.',
      h('div', { class: 'theme-seg', role: 'radiogroup', 'aria-label': 'Tema tampilan' },
        [['light', '☀️ Terang'], ['dark', '🌙 Gelap'], ['system', '💻 Ikuti Windows']].map(([value, label]) =>
          h('button', { type: 'button', role: 'radio', 'aria-checked': String((s.theme || 'light') === value),
            class: (s.theme || 'light') === value ? 'on' : '',
            onclick: () => { if ((s.theme || 'light') !== value) { sfx('toggle-on', { force: true }); applyAppearance(value); api.setSettings({ theme: value }); } } }, label)))),
    settingRow('Tampilkan karakter', 'Karakter balBul melayang di desktop.', check('showCharacter')),
    settingRow('balBul pindah ke Dashboard', 'Saat Dashboard dibuka, balBul terbang ke bawah chat Tanya balBul dan bereaksi waktu kamu ngobrol. Balik lagi ke desktop saat Dashboard ditutup.', check('dockInDashboard')),
    settingRow('Mata & badan ikut kursor', 'balBul diam di tempat, tapi matanya melirik dan badannya condong ke arah kursor.', check('trackCursor')),
    settingRow('Warna balBul', 'Pilih warna bebas. Karakter, gelembung, tampilan ini, dan ikon chat ikut berubah.', colorCtl),
    settingRow('Ukuran karakter', null, [size, sizeVal]),
    settingRow('Transparansi', null, [opacity, opacityVal]),
    settingRow('Posisi karakter', 'Tarik karakter dengan mouse untuk memindahkan.',
      h('button', { class: 'icon-btn', type: 'button', onclick: () => api.setSettings({ x: null, y: null }) }, 'Reset posisi')),
    settingRow('Suara notifikasi', 'Bunyi saat pengingat, pesan teman, atau file masuk.', check('sound')),
    settingRow('Efek suara UI', 'Suara sci-fi halus saat klik, ngobrol dengan balBul, dan centang tugas.', check('uiSound')),
    settingRow('Kata semangat', 'balBul sesekali menyemangati kalau masih ada tugas.', encourage),
    settingRow('Jam tidur balBul', 'Saat jam ini balBul tidur (pengingat tetap bunyi).', [time('quietStart'), '–', time('quietEnd')]),
    settingRow('Jalan otomatis saat Windows nyala', 'Hanya berfungsi di versi .exe hasil build (npm run dist).', check('autoStart')),
    notionRow(),
    updateRow());
}

function render() {
  for (const btn of document.querySelectorAll('#nav button')) {
    btn.classList.toggle('active', btn.dataset.view === view);
  }
  if (view === 'settings') renderSettingsView();
  else if (view === 'friends') renderFriendsView();
  else if (view === 'shared') renderSharedTasksView();
  else if (view === 'chat') renderChatView();
  else if (view === 'receive') renderReceiveView();
  else renderTasksView();
  updateChatNavDot();
}

// ---------- form tambah / edit ----------
const dlg = $('#dlg');
const fRemind = $('#f-remind');
let formKind = 'task';

function showError(msg) {
  const el = $('#form-error');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function setKind(kind, resetPriority) {
  formKind = kind;
  for (const btn of document.querySelectorAll('#seg button')) btn.classList.toggle('on', btn.dataset.kind === kind);
  for (const el of document.querySelectorAll('.only-task')) el.classList.toggle('hidden', kind !== 'task');
  for (const el of document.querySelectorAll('.only-reminder')) el.classList.toggle('hidden', kind !== 'reminder');
  $('#kind-hint').textContent = KIND_HINT[kind];
  if (resetPriority) $('#f-priority').value = kind === 'reminder' ? 'low' : 'medium';
  showError('');
}

function openForm(task, kind) {
  sfx('expand');
  editingId = task ? task.id : null;
  const k = task ? (isReminder(task) ? 'reminder' : 'task') : (kind || 'task');
  $('#form-title').textContent = `${task ? 'Edit' : 'Tambah'} ${k === 'reminder' ? 'Pengingat' : 'Tugas'}`;
  $('#f-title').value = task ? task.title : '';
  $('#f-desc').value = task && task.description ? task.description : '';
  $('#f-priority').value = task ? task.priority : (k === 'reminder' ? 'low' : 'medium');
  const fp = $('#f-project');
  if (fp) {
    fp.replaceChildren(h('option', { value: '' }, 'Umum (tanpa proyek)'), ...projects.map((p) => h('option', { value: p.id }, `${p.emoji} ${p.title}`)));
    fp.value = task ? (task.project_id || '') : (projectById(activeProject) ? activeProject : '');
    $('#f-project-wrap').classList.toggle('hidden', !projectsReady || !projects.length);
  }

  // isian tugas
  $('#f-deadline').value = task ? toLocalInput(task.deadline) : '';
  let remind = 'none';
  let custom = '';
  if (task && !isReminder(task) && task.reminder_at) {
    const diff = task.deadline ? Math.round((Date.parse(task.deadline) - Date.parse(task.reminder_at)) / 60000) : null;
    if (diff !== null && REMIND_OPTIONS.includes(String(diff))) remind = String(diff);
    else { remind = 'custom'; custom = toLocalInput(task.reminder_at); }
  }
  fRemind.value = remind;
  $('#f-custom').value = custom;
  $('#custom-wrap').classList.toggle('hidden', remind !== 'custom');

  // isian pengingat biasa (default: jam bulat berikutnya)
  const nextHour = new Date();
  nextHour.setMinutes(0, 0, 0);
  nextHour.setHours(nextHour.getHours() + 1);
  $('#f-rtime').value = task && isReminder(task) ? toLocalInput(task.reminder_at) : toLocalInput(nextHour.toISOString());
  $('#f-repeat').value = task && isReminder(task) ? task.repeat || 'none' : 'none';

  setKind(k, false);
  dlg.showModal();
  $('#f-title').focus();
}

$('#seg').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-kind]');
  if (btn) setKind(btn.dataset.kind, !editingId);
});
fRemind.addEventListener('change', () => {
  $('#custom-wrap').classList.toggle('hidden', fRemind.value !== 'custom');
});
$('#btn-cancel').addEventListener('click', () => { sfx('collapse'); dlg.close(); });

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('#f-title').value.trim();
  if (!title) return showError('Judul tidak boleh kosong.');

  const base = { title, description: $('#f-desc').value, priority: $('#f-priority').value };
  if (projectsReady && projects.length) base.project_id = $('#f-project').value || null;
  let data;

  if (formKind === 'reminder') {
    const value = $('#f-rtime').value;
    if (!value) return showError('Isi waktu pengingatnya dulu.');
    const repeat = $('#f-repeat').value;
    const when = new Date(value);
    if (repeat === 'none' && when.getTime() <= Date.now()) {
      return showError('Waktunya sudah lewat. Pilih waktu ke depan, atau atur ulangi.');
    }
    data = { ...base, kind: 'reminder', deadline: null, reminder_at: when.toISOString(), repeat };
  } else {
    const deadlineVal = $('#f-deadline').value;
    const deadline = deadlineVal ? new Date(deadlineVal).toISOString() : null;
    let reminderAt = null;
    if (fRemind.value === 'custom') {
      if (!$('#f-custom').value) return showError('Isi waktu pengingatnya dulu.');
      reminderAt = new Date($('#f-custom').value).toISOString();
    } else if (fRemind.value !== 'none') {
      if (!deadline) return showError('Isi deadline dulu supaya bisa diingatkan sebelum deadline.');
      reminderAt = new Date(Date.parse(deadline) - Number(fRemind.value) * 60000).toISOString();
    }
    data = { ...base, kind: 'task', deadline, reminder_at: reminderAt, repeat: 'none' };
  }

  if (editingId) await api.updateTask(editingId, data);
  else await api.addTask(data);
  sfx('success');
  dlg.close();
});

// ---------- navigasi & event ----------
$('#nav').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (!btn) return;
  if (btn.dataset.view !== view) sfx('select');
  view = btn.dataset.view;
  render();
});

api.on('tasks-changed', (list) => {
  const before = tasks;
  tasks = list;
  if (view !== 'settings' && view !== 'chat') render();
  if (accountTaskSyncReady && !applyingCloudTasks) scheduleAccountTaskSync(before, list);
});
function applyDockSize(px) {
  const n = Number(px);
  if (Number.isFinite(n) && n > 0) document.documentElement.style.setProperty('--dock-size', `${Math.round(n)}px`);
}
api.on('settings-changed', (s) => {
  settings = s;
  applyTheme(s);
  applyDockSize(s.size);
  if (view === 'settings') render();
});

// perbarui label "Telat" tiap 30 detik
setInterval(() => { if (view !== 'settings' && view !== 'chat' && !dlg.open) render(); }, 30000);


function cloudNotice(message, isError = false) {
  const el = $('#cloud-notice'); if (!el) return;
  el.textContent = message || ''; el.classList.toggle('error', isError);
}
function renderFriendsView() {
  const code = cloudProfile?.friend_code || '—';
  const incoming = incomingRequests.length ? incomingRequests.map(req => h('div',{class:'cloud-person'},
    h('div',{class:'cloud-avatar','data-color':req.sender?.color},(req.sender?.display_name||'?').slice(0,1).toUpperCase()),
    h('div',{class:'cloud-person-info'},h('strong',{},req.sender?.display_name||'Pengguna balBul'),h('small',{},'Meminta untuk berteman')),
    h('button',{class:'cloud-btn small',type:'button',onclick:()=>respondFriendRequest(req,true)},'Terima'),
    h('button',{class:'cloud-btn ghost small',type:'button',onclick:()=>respondFriendRequest(req,false)},'Tolak')))
    : [h('div',{class:'cloud-empty'},'Belum ada permintaan pertemanan.')];
  const friends = friendRows.length ? friendRows.map(p=>h('div',{class:'cloud-person'},
    h('div',{class:'cloud-avatar','data-color':p.color},(p.display_name||'B').slice(0,1).toUpperCase()),
    h('div',{class:'cloud-person-info'},h('strong',{},p.display_name||'Teman'),h('small',{},p.friend_code||'')),
    h('button',{class:'cloud-btn small',type:'button',onclick:(e)=>pendingShareLink?sendShareLinkToFriend(p,e.currentTarget):openDirectChat(p,e.currentTarget)},pendingShareLink?'Kirim link':'Chat')))
    : [h('div',{class:'cloud-empty'},'Belum ada teman. Bagikan Friend ID kamu!')];
  const codeBox=h('div',{class:'cloud-code'},h('strong',{},code),
    h('button',{class:'cloud-btn',type:'button',onclick:async()=>{try{await navigator.clipboard.writeText(code);cloudNotice('Friend ID berhasil disalin.');}catch(_){cloudNotice('Friend ID: '+code,true);}}},'Salin ID'));
  const form=h('form',{class:'cloud-add-form',onsubmit:async e=>{
    e.preventDefault();const input=$('#friend-id-input');const friendCode=input.value.trim().toUpperCase();if(!friendCode)return;
    cloudNotice('Mencari Friend ID...');
    try{
      const {data:target,error}=await cloud.from('profiles').select('id,display_name,friend_code').eq('friend_code',friendCode).maybeSingle();
      if(error)throw error;if(!target)throw new Error('Friend ID tidak ditemukan.');
      if(target.id===cloudUser.id)throw new Error('Itu Friend ID kamu sendiri 😄');
      const {error:sendError}=await cloud.from('friend_requests').insert({sender_id:cloudUser.id,receiver_id:target.id});
      if(sendError)throw new Error(sendError.code==='23505'?'Permintaan sudah pernah dikirim.':sendError.message);
      input.value='';cloudNotice('Permintaan pertemanan berhasil dikirim.');await loadFriendData();
    }catch(err){cloudNotice(err.message||'Gagal mengirim permintaan.',true);}
  }},h('input',{id:'friend-id-input',placeholder:'BUL-XXXXXX',maxlength:'20',autocomplete:'off'}),
    h('button',{class:'cloud-btn',type:'submit'},'Kirim Permintaan'));
  const friendsCard=h('section',{id:'friends-list-card',class:'cloud-card'+(pendingShareLink?' share-target':'')},
    h('h2',{},pendingShareLink?'📤 Pilih teman penerima file':'Teman kamu'),
    pendingShareLink?h('p',{class:'cloud-muted'},`${pendingShareLink.name||'File'} · Klik "Kirim link" di teman tujuan. Link berlaku 10 menit dan sudah disalin juga.`):null,
    h('div',{class:'cloud-list'},friends),
    pendingShareLink?h('button',{class:'cloud-btn ghost small',type:'button',onclick:()=>{pendingShareLink='';renderFriendsView();}},'Batal kirim'):null);
  const requestsCard=h('section',{class:'cloud-card'},h('h2',{},'Permintaan masuk'),h('div',{class:'cloud-list'},incoming));
  const idCard=h('section',{class:'cloud-card'},h('h2',{},'Friend ID kamu'),codeBox);
  const addCard=h('section',{class:'cloud-card'},h('h2',{},'Tambah teman baru'),h('p',{class:'cloud-muted'},'Masukkan Friend ID temanmu.'),form);
  // Daftar teman di paling atas saat mengirim file, supaya user tidak perlu scroll mencari.
  const parts=pendingShareLink
    ? [h('div',{id:'cloud-notice',class:'cloud-notice'}),friendsCard,h('div',{class:'cloud-columns'},idCard,requestsCard),addCard]
    : [h('div',{id:'cloud-notice',class:'cloud-notice'}),h('div',{class:'cloud-columns'},friendsCard,requestsCard),idCard,addCard];
  $('#main').replaceChildren(...parts);
  if(pendingShareLink)requestAnimationFrame(()=>{$('#main').scrollTop=0;$('#friends-list-card .cloud-btn')?.focus({preventScroll:true});});
}
function renderReceiveView(){
  const qr=receiveShare?h('img',{class:'receive-qr',src:receiveShare.qr,alt:'QR untuk mengirim file dari HP ke komputer'}):null;
  const files=receivedFiles.length?receivedFiles.map(file=>h('div',{class:'receive-file'},h('span',{},file.name),h('small',{},ShareCard.formatSize(file.size)))):[h('div',{class:'cloud-empty'},'Belum ada file masuk di sesi ini.')];
  $('#main').replaceChildren(
    h('div',{class:'head'},h('div',{},h('h1',{},'BalBul Drop'),h('div',{class:'date'},'Kirim file dari HP langsung ke komputer.'))),
    h('div',{id:'cloud-notice',class:'cloud-notice'}),
    h('section',{class:'cloud-card receive-card'},
      h('div',{class:'receive-brand'},h('img',{src:'../../assets/icon.png',alt:''}),h('strong',{},'BalBul Drop')),
      h('p',{class:'cloud-muted'},'Scan QR dengan kamera HP, pilih file, lalu kirim. File masuk ke folder Downloads/BalBul Drop.'),
      qr||h('div',{class:'receive-placeholder'},'QR akan muncul di sini'),
      receiveShare?h('p',{class:'receive-url'},receiveShare.url):null,
      h('p',{class:'cloud-muted'},receiveShare?`Maksimal ${Math.floor(receiveShare.maxBytes/1048576)} MB per file dan ${Math.floor(receiveShare.maxTotalBytes/1073741824)} GB per sesi · QR aktif sampai ${new Date(receiveShare.expiresAt).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})}`:'Sesi QR berlaku 10 menit.'),
      h('div',{class:'receive-actions'},
        h('button',{class:'cloud-btn primary',type:'button',onclick:startReceiveSession},receiveShare?'Buat QR Baru':'Buat QR Terima File'),
        receiveShare?h('button',{class:'cloud-btn ghost',type:'button',onclick:()=>api.stopReceive()},'Hentikan'):null,
        h('button',{class:'cloud-btn ghost',type:'button',onclick:()=>api.openReceiveFolder()},'Buka Folder'))),
    h('section',{class:'cloud-card'},h('h2',{},`File Baru Masuk · ${receivedFiles.length}`),h('div',{class:'receive-files'},files)));
}
async function startReceiveSession(){
  receiveShare=null;receivedFiles=[];renderReceiveView();
  const button=$('.receive-actions .primary');if(button){button.disabled=true;button.textContent='Menyiapkan QR…';}
  try{const result=await api.startReceive();if(!result?.ok&&view==='receive'){renderReceiveView();cloudNotice('QR belum berhasil dibuat. Coba lagi setelah koneksi internet tersedia.',true);}}
  catch(_){if(view==='receive'){renderReceiveView();cloudNotice('QR belum berhasil dibuat. Coba lagi setelah koneksi internet tersedia.',true);}}
}
async function sendShareLinkToFriend(person, button) {
  if (!pendingShareLink || !cloud || !cloudUser) return cloudNotice('Masuk ke akun balBul untuk mengirim link. Link sudah disalin agar bisa ditempel manual.',true);
  if (button) { button.disabled=true; button.textContent='Mengirim…'; }
  const card = pendingShareLink;
  try {
    const {data:conversationId,error}=await cloud.rpc('open_direct_conversation',{p_friend_id:person.id});
    if(error)throw error;
    await loadCloudConversations();
    const conversation=conversations.find(x=>x.id===conversationId)||conversations.find(x=>x.kind==='direct'&&x.other.some(p=>p.id===person.id));
    if(!conversation)throw new Error('Chat teman belum siap. Link sudah disalin.');
    const body=ShareCard.encode({...card,sender:cloudProfile?.display_name||cloudUser.email?.split('@')[0]||'Teman'});
    const {error:sendError}=await cloud.from('messages').insert({conversation_id:conversation.id,sender_id:cloudUser.id,body}).select().single();
    if(sendError)throw sendError;
    pendingShareLink=''; activeConversation=conversation; view='chat'; render();
    cloudNotice(`Link berhasil dikirim ke ${person.display_name||'teman'}.`);
  } catch(error) {
    cloudNotice(`${error.message||'Gagal mengirim link.'} Link sudah disalin.`,true);
  } finally { if(button) { button.disabled=false; button.textContent=pendingShareLink?'Kirim link':'Chat'; } }
}
async function loadFriendData(){
  if(!cloudUser)return;
  const [{data:reqs,error:rErr},{data:links,error:lErr}]=await Promise.all([
    cloud.from('friend_requests').select('*').eq('receiver_id',cloudUser.id).eq('status','pending'),
    cloud.from('friendships').select('*').or('user_low.eq.'+cloudUser.id+',user_high.eq.'+cloudUser.id)
  ]);
  if(rErr)throw rErr;if(lErr)throw lErr;
  const ids=[...new Set([...(reqs||[]).map(x=>x.sender_id),...(links||[]).map(x=>x.user_low===cloudUser.id?x.user_high:x.user_low)])];
  const {data:people,error:pErr}=ids.length?await cloud.from('profiles').select('id,display_name,friend_code,color').in('id',ids):{data:[],error:null};
  if(pErr)throw pErr;const byId=Object.fromEntries((people||[]).map(p=>[p.id,p]));
  incomingRequests=(reqs||[]).map(req=>({...req,sender:byId[req.sender_id]}));
  friendRows=(links||[]).map(x=>byId[x.user_low===cloudUser.id?x.user_high:x.user_low]).filter(Boolean);
  if(view==='friends')renderFriendsView();
}
async function respondFriendRequest(req,accept){
  try{
    if(accept){const {error}=await cloud.rpc('accept_friend_request',{p_request_id:req.id});if(error)throw error;}
    else{const {error}=await cloud.from('friend_requests').update({status:'rejected',responded_at:new Date().toISOString()}).eq('id',req.id);if(error)throw error;}
    await loadFriendData();if(accept&&req.sender)await openDirectChat(req.sender);
  }catch(err){cloudNotice(err.message||'Gagal memproses permintaan.',true);}
}
async function loadCloudConversations(){
  const {data:memberships,error}=await cloud.from('conversation_members').select('conversation_id').eq('user_id',cloudUser.id);
  if(error)throw error;const ids=[...new Set((memberships||[]).map(x=>x.conversation_id))];
  if(!ids.length){conversations=[];activeConversation=null;if(view==='chat')renderChatView();return;}
  const {data:rows,error:e}=await cloud.from('conversations').select('*').in('id',ids).order('created_at',{ascending:false});if(e)throw e;
  const {data:members,error:m}=await cloud.from('conversation_members').select('conversation_id,user_id,last_read_at').in('conversation_id',ids);if(m)throw m;
  const keyOther=c=>c.kind==='direct'&&c.direct_key?c.direct_key.split(':').find(x=>x!==cloudUser.id):null;
  const otherIds=[...new Set([...(members||[]).filter(x=>x.user_id!==cloudUser.id).map(x=>x.user_id),...(rows||[]).map(keyOther).filter(Boolean)])];
  const {data:people,error:p}=otherIds.length?await cloud.from('profiles').select('id,display_name,color').in('id',otherIds):{data:[],error:null};if(p)throw p;
  const byId=Object.fromEntries((people||[]).map(x=>[x.id,x]));
  const mapped=(rows||[]).map(conv=>{const peers=(members||[]).filter(x=>x.conversation_id===conv.id&&x.user_id!==cloudUser.id);let other=peers.map(x=>byId[x.user_id]).filter(Boolean);if(!other.length&&keyOther(conv)&&byId[keyOther(conv)])other=[byId[keyOther(conv)]];return {...conv,other,peerReadAt:peers.length&&peers.every(x=>x.last_read_at)?peers.map(x=>x.last_read_at).sort()[0]:null};});
  const seen=new Set();conversations=mapped.filter(conv=>{if(conv.kind!=='direct')return true;const otherId=conv.other[0]?.id;if(!otherId)return true;if(seen.has(otherId))return false;seen.add(otherId);return true;});
  if(activeConversation&&!conversations.some(x=>x.id===activeConversation.id))activeConversation=null;
  if(activeConversation){const fresh=conversations.find(x=>x.id===activeConversation.id);if(fresh)activeConversation=fresh;}
  const sig=JSON.stringify(conversations.map(c=>[c.id,c.kind,c.title||'',(c.other||[]).map(o=>[o.id,o.display_name,o.color])]));
  if(dashboardReady&&view==='all'&&!projectFormOpen&&activeProject!=='all'&&activeProject!=='none'&&!document.querySelector('.invite-select:focus'))render(); // tombol "Chat grup" di kepala proyek
  const changed=sig!==lastChatListSignature;lastChatListSignature=sig;
  if(view==='chat'){if(changed||!document.querySelector('.desktop-chat-layout'))renderChatView();else renderDesktopReadStatuses();}
}
// Draft ketikan dan isi pesan harus selamat dari penggambaran ulang halaman chat.
const chatDrafts={};
let lastChatListSignature='';
function captureChatUi(){
  const input=document.querySelector('#desktop-message-input');
  if(!input)return null;
  const box=document.querySelector('#desktop-messages');
  return {id:input.dataset.conversationId||null,value:input.value,focused:document.activeElement===input,start:input.selectionStart,end:input.selectionEnd,
    nodes:box?[...box.childNodes]:[],scrollTop:box?box.scrollTop:0,nearBottom:box?(box.scrollHeight-box.scrollTop-box.clientHeight<80):true};
}
function restoreChatUi(old){
  const input=document.querySelector('#desktop-message-input');
  if(!input||!activeConversation)return;
  input.dataset.conversationId=activeConversation.id;
  if(old&&old.id)chatDrafts[old.id]=old.value;
  const same=!!old&&old.id===activeConversation.id;
  input.value=same?old.value:(chatDrafts[activeConversation.id]||'');
  if(same){
    const box=document.querySelector('#desktop-messages');
    if(box&&old.nodes.length){box.replaceChildren(...old.nodes);box.scrollTop=old.nearBottom?box.scrollHeight:old.scrollTop;}
    if(old.focused){input.focus({preventScroll:true});try{input.setSelectionRange(old.start,old.end);}catch(_){}}
  }
}
function chatListNodes(){
  return conversations.length?conversations.map(conv=>{
    const person=conv.other[0];
    const group=conv.kind==='group';
    return h('button',{class:'chat-conversation'+(group?' is-group':'')+(activeConversation?.id===conv.id?' selected':'')+(unreadChats[conv.id]?' has-unread':''),type:'button',onclick:()=>openCloudConversation(conv)},
      group?groupAvatar(conv):h('span',{class:'cloud-avatar','data-color':person?.color},(person?.display_name||'B').slice(0,1).toUpperCase()),
      h('span',{},h('strong',{},conversationName(conv)),h('small',{},group?`Grup proyek · ${conv.other.length+1} anggota`:'Chat pribadi')),
      unreadChats[conv.id]?h('i',{class:'unread-dot','aria-label':'Pesan belum dibaca'}):null);
  }):[h('div',{class:'cloud-empty'},'Belum ada percakapan. Tambahkan teman dulu.')];
}
// Nama & ikon percakapan: chat pribadi = nama teman, grup proyek = nama proyek.
function conversationName(conv){if(!conv)return 'Percakapan';if(conv.kind==='group')return String(conv.title||'Grup proyek').replace(/^\S+\s/,(m)=>/\p{Extended_Pictographic}/u.test(m)?'':m)||'Grup proyek';return conv.other?.[0]?.display_name||'Percakapan';}
function groupEmoji(conv){const m=String(conv?.title||'').match(/^(\p{Extended_Pictographic}️?)/u);return m?m[1]:'👥';}
function senderName(conv,id){return conv?.other?.find(p=>p.id===id)?.display_name||'Teman';}
function refreshChatList(){
  const el=document.querySelector('.chat-conversation-list');
  if(el)el.replaceChildren(...chatListNodes());else renderChatView();
}
function renderChatView(){
  const oldUi=captureChatUi();
  const list=chatListNodes();
  const pane=h('section',{class:'chat-pane'});
  if(!activeConversation)pane.append(h('div',{class:'cloud-empty chat-placeholder'},'Pilih teman untuk mulai ngobrol.'));
  else pane.append(h('div',{class:'chat-pane-head'},h('div',{class:'chat-peer'},activeConversation.kind==='group'?groupAvatar(activeConversation):h('span',{class:'cloud-avatar','data-color':activeConversation.other[0]?.color},(activeConversation.other[0]?.display_name||'B').slice(0,1).toUpperCase()),h('strong',{},conversationName(activeConversation)),activeConversation.kind==='group'?h('small',{class:'chat-peer-sub'},[cloudProfile?.display_name||'Kamu',...activeConversation.other.map(p=>p.display_name||'Teman')].join(', ')):null),activeConversation.kind==='group'?null:h('button',{class:'chat-leave-btn',type:'button',onclick:leaveDesktopConversation},'Hapus chat')),
    h('div',{id:'desktop-messages',class:'desktop-messages'}),
    h('form',{class:'desktop-message-form',onsubmit:sendDesktopMessage},
      h('input',{id:'desktop-message-input',maxlength:'4000',placeholder:'Tulis pesan...',autocomplete:'off'}),
      h('button',{class:'cloud-btn',type:'submit'},'Kirim')));
  $('#main').replaceChildren(h('div',{class:'head'},h('div',{},h('h1',{},'Chat realtime'),h('div',{class:'date'},'Ngobrol langsung dengan teman balBul.'),h('span',{id:'cloud-connection-status',class:'cloud-connection-status '+cloudConnectionState},cloudConnectionState==='online'?'● Online':cloudConnectionState==='offline'?'● Offline':'◌ Connecting')),h('button',{id:'desktop-chat-sound',class:'chat-sound-toggle',type:'button',onclick:toggleChatSound,'aria-pressed':String(soundEnabled)},soundEnabled?'♫ Bunyi aktif':'♫ Bunyi mati')),
    h('div',{id:'cloud-notice',class:'cloud-notice'}),h('div',{class:'desktop-chat-layout'},h('div',{class:'chat-conversation-list'},list),pane));
  restoreChatUi(oldUi);
  if(activeConversation){startChatRealtime(activeConversation.id);loadCloudMessages(activeConversation.id);}
  updateSoundButton();
}
// ---------- Panel kanan "Tanya balBul": selalu tampil di semua halaman ----------
function plainAIText(text){return String(text||'').replace(/\*\*(.+?)\*\*/gs,'$1').replace(/__(.+?)__/gs,'$1').replace(/^#{1,6}\s+/gm,'').trim();}
function renderAISide(){
  const box=$('#ai-side-messages');if(!box)return;
  const nodes=aiMessages.length?aiMessages.flatMap(m=>{
    const bubble=h('div',{class:'ai-bubble '+m.role},m.role==='assistant'?plainAIText(m.content):m.content);
    if(!m.created?.length)return [bubble];
    const rem=m.created.filter(c=>c.kind==='reminder').length, todo=m.created.length-rem;
    const label=[rem?`${rem} pengingat`:'',todo?`${todo} to-do`:''].filter(Boolean).join(' & ');
    return [bubble,h('button',{class:'ai-created',type:'button',onclick:()=>{sfx('select');view='all';render();}},`✅ ${label} ditambahkan · Lihat`)];
  }):[
    h('div',{class:'ai-bubble assistant'},'Halo! Aku BalBul, asisten kecil desktopmu. Ada yang bisa aku bantu hari ini? 😊'),
    h('button',{class:'ai-suggest',type:'button',onclick:()=>fillAISide('Ingatkan aku minum air setiap hari jam 10 pagi')},'💧 Ingatkan minum air tiap hari jam 10'),
    h('button',{class:'ai-suggest',type:'button',onclick:()=>fillAISide('Tambahin to-do: bikin postingan Tahun Baru, deadline 25 Desember')},'📝 To-do postingan Tahun Baru'),
    h('button',{class:'ai-suggest',type:'button',onclick:()=>fillAISide('Rekomendasi menu makan siang dong')},'🍜 Rekomendasi makan siang')];
  if(aiBusy)nodes.push(h('div',{class:'ai-bubble assistant thinking'},'balBul lagi mikir…'));
  box.replaceChildren(...nodes);
  box.scrollTop=box.scrollHeight;
  const err=$('#ai-side-error');if(err)err.textContent=aiError;
  const send=$('#ai-side-send');if(send)send.disabled=aiBusy;
}
function fillAISide(text){const input=$('#ai-side-input');if(!input)return;input.value=text;autoSizeAIInput();input.focus();}
function autoSizeAIInput(){const input=$('#ai-side-input');if(!input)return;input.style.height='auto';input.style.height=Math.min(input.scrollHeight,140)+'px';}
async function sendAISide(event){
  event?.preventDefault();
  const input=$('#ai-side-input');
  const message=input?.value.trim();
  if(!message||aiBusy)return;
  if(!cloud||!cloudUser){aiError='Masuk ke akun balBul dulu untuk ngobrol.';renderAISide();return;}
  input.value='';autoSizeAIInput();sfx('send');
  dockMood('thinking');
  try{await askBalbulCloud(message);sfx(aiLastCreated?'reward':'receive');dockMood(aiLastCreated?'happy':'answer');}
  catch(error){aiError=error?.message||'Balasan gagal dimuat. Periksa koneksi lalu coba lagi.';renderAISide();sfx('error');dockMood('error');}
  finally{input.focus();}
}
// ---------- Robot di panel chat: posisi kotak + ekspresi ----------
// Robot desktop "naik" ke kotak #dock-slot saat Dashboard terbuka (diatur main.js).
let lastMood='';
function dockMood(mood){if(mood===lastMood&&mood!=='happy'&&mood!=='answer')return;lastMood=mood;api.dockMood?.(mood);}
function reportDockSlot(){
  const el=$('#dock-slot');if(!el||!api.dockSlot)return;
  const r=el.getBoundingClientRect();
  const side=$('#ai-side');
  const visible=document.body.classList.contains('authenticated')&&!!side&&getComputedStyle(side).display!=='none'&&r.width>40&&r.height>40;
  api.dockSlot({x:r.left,y:r.top,width:r.width,height:r.height,visible});
}
let dockSlotRaf=0;
function scheduleDockSlot(){cancelAnimationFrame(dockSlotRaf);dockSlotRaf=requestAnimationFrame(reportDockSlot);}
window.addEventListener('resize',scheduleDockSlot);
if(window.ResizeObserver){const ro=new ResizeObserver(scheduleDockSlot);const slot=$('#dock-slot');if(slot)ro.observe(slot);const side=$('#ai-side');if(side)ro.observe(side);}
new MutationObserver(scheduleDockSlot).observe(document.body,{attributes:true,attributeFilter:['class']});
setTimeout(reportDockSlot,300);
function typingMood(){const input=$('#ai-side-input');if(aiBusy)return;const typing=!!input&&document.activeElement===input&&!!input.value.trim();if(typing)dockMood('typing');else if(lastMood==='typing')dockMood('idle');}
$('#ai-side-input')?.addEventListener('input',typingMood);
$('#ai-side-input')?.addEventListener('blur',()=>{if(!aiBusy&&lastMood==='typing')dockMood('idle');});
$('#ai-side-input')?.addEventListener('focus',typingMood);
$('#ai-side-form')?.addEventListener('submit',sendAISide);
$('#ai-side-input')?.addEventListener('input',autoSizeAIInput);
$('#ai-side-input')?.addEventListener('keydown',(e)=>{
  // Enter = kirim, Shift+Enter = baris baru (abaikan saat sedang mengetik huruf IME)
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();sendAISide();}
});
renderAISide();
// Riwayat dipangkas agar selalu lolos batas fungsi balbul-chat:
// maks 10 pesan, tiap pesan maks 4000 karakter, total (termasuk pesan baru) maks 12000.
function buildBalbulAIHistory(messageLength){
  const picked=[];let total=messageLength;
  for(let i=aiMessages.length-1;i>=0&&picked.length<10;i--){
    const item=aiMessages[i];
    const content=String(item.content||'').trim().slice(0,4000);
    if(!content||(item.role!=='user'&&item.role!=='assistant'))continue;
    if(total+content.length>12000)break;
    total+=content.length;
    picked.unshift({role:item.role,content});
  }
  return picked;
}
// Satu jalur untuk semua chat AI (halaman "Tanya BalBul" dan kolom chat di robot).
// Riwayat disimpan bersama di aiMessages supaya percakapan nyambung di dua tempat.
async function askBalbulCloud(message){
  if(!cloud||!cloudUser)throw new Error('Masuk ke akun BalBul dulu lewat Dashboard ya.');
  if(aiBusy)throw new Error('BalBul lagi jawab pertanyaan lain. Tunggu sebentar ya.');
  const history=buildBalbulAIHistory(message.length);
  aiMessages.push({role:'user',content:message});
  aiBusy=true;aiError='';aiLastCreated=0;
  renderAISide();
  try{
    const {data:sessionData,error:sessionError}=await cloud.auth.getSession();
    if(sessionError)throw sessionError;
    if(!sessionData.session?.access_token)throw new Error('Sesi akun berakhir. Silakan masuk ulang.');
    const {data,error}=await cloud.functions.invoke('balbul-chat',{body:{message,history,tz_offset_minutes:new Date().getTimezoneOffset(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||''}});
    if(error){
      let serverMessage='';
      try{const body=await error.context?.json?.();serverMessage=body?.error||'';}catch{}
      const status=error?.context?.status;
      if(status===401)throw new Error('Sesi akun berakhir. Silakan masuk ulang.');
      if(status===502||status===503)throw new Error('BalBul lagi susah dihubungi. Coba lagi sebentar ya.');
      throw new Error(serverMessage||'Balasan gagal dimuat. Periksa koneksi lalu coba lagi.');
    }
    if(typeof data?.reply!=='string'||!data.reply.trim())throw new Error('BalBul belum memberi balasan. Coba lagi.');
    const reply=plainAIText(data.reply);
    aiLastCreated=(Array.isArray(data.created)?data.created.length:0)+(Number(data.changed)||0);
    const createdItems=Array.isArray(data.created)?data.created:[];
    aiMessages.push({role:'assistant',content:reply,created:createdItems.map(c=>({kind:c.kind==='reminder'?'reminder':'task'}))});
    // Tugas/reminder baru disimpan server ke Supabase; tarik sekarang supaya langsung muncul.
    if(((Array.isArray(data.created)&&data.created.length)||Number(data.changed)>0)&&accountTaskSyncReady)syncAccountTasks().catch(console.error);
    if(data.project||Number(data.changed)>0)scheduleProjectReload();
    return reply;
  }finally{
    aiBusy=false;
    renderAISide();
  }
}
// Cadangan realtime: kalau sinyal Realtime terlewat (HP/laptop tidur, Wi-Fi putus), tetap tarik tiap 45 detik
// dan langsung saat koneksi kembali.
setInterval(()=>{if(accountTaskSyncReady&&navigator.onLine)syncAccountTasks().catch(console.error);},45000);
window.addEventListener('online',()=>{if(accountTaskSyncReady)syncAccountTasks().catch(console.error);});
api.on('ai:clear',()=>{aiMessages=[];aiError='';renderAISide();});
api.on('ai:request',async({id,message})=>{
  try{const reply=await askBalbulCloud(String(message||'').trim());api.respondBalbul({id,reply,created:aiLastCreated});}
  catch(error){api.respondBalbul({id,error:error?.message||'Balasan gagal dimuat.'});}
});
async function openDirectChat(person,button){
  if(openingDirectIds.has(person.id))return;
  openingDirectIds.add(person.id);
  const original=button?.textContent;
  if(button){button.disabled=true;button.textContent='Membuka…';button.classList.add('is-loading');}
  try{
    const {data:conversationId,error}=await cloud.rpc('open_direct_conversation',{p_friend_id:person.id});
    if(error)throw error;
    await loadCloudConversations();
    activeConversation=conversations.find(x=>x.id===conversationId)||conversations.find(x=>x.kind==='direct'&&x.other.some(p=>p.id===person.id))||null;
    view='chat';render();
  }catch(err){cloudNotice(err.message||'Gagal membuka chat.',true);}
  finally{openingDirectIds.delete(person.id);if(button){button.disabled=false;button.textContent=original||'Chat';button.classList.remove('is-loading');}}
}
async function leaveDesktopConversation(){
  if(!activeConversation||!window.confirm('Hapus chat ini dari daftar kamu? Riwayat pesan temanmu tidak akan dihapus.'))return;
  const id=activeConversation.id;
  const {error}=await cloud.from('conversation_members').delete().eq('conversation_id',id).eq('user_id',cloudUser.id);
  if(error){cloudNotice(error.message,true);return;}
  activeConversation=null;
  await loadCloudConversations();
  view='chat';render();cloudNotice('Chat dihapus dari daftar kamu. Riwayat temanmu tetap aman.');
}
function openCloudConversation(conv){activeConversation=conv;updateChatUnread(conv.id,false);view='chat';render();}
async function loadCloudMessages(id){
  const box=$('#desktop-messages');if(!box)return;
  const [{data,error},{data:members,error:memberError}]=await Promise.all([
    cloud.from('messages').select('*').eq('conversation_id',id).order('created_at',{ascending:true}).limit(150),
    cloud.from('conversation_members').select('conversation_id,user_id,last_read_at').eq('conversation_id',id)
  ]);
  if(error||memberError){cloudNotice((error||memberError).message,true);return;}if(!$('#desktop-messages')||activeConversation?.id!==id)return;
  conversationMembers=members||[];
  const peers=conversationMembers.filter(m=>m.user_id!==cloudUser.id);
  activeConversation.peerReadAt=peers.length&&peers.every(m=>m.last_read_at)?peers.map(m=>m.last_read_at).sort()[0]:null;
  const have=[...box.querySelectorAll('.desktop-message')].map(x=>x.dataset.messageId),want=(data||[]).map(m=>m.id);
  if(have.length===want.length&&have.every((v,i)=>v===want[i])){renderDesktopReadStatuses();markDesktopConversationRead(id);return;}
  box.replaceChildren(...messageNodes(data||[]));box.scrollTop=box.scrollHeight;renderDesktopReadStatuses();markDesktopConversationRead(id);
}
// Pembatas tanggal di chat: "Hari ini", "Kemarin", lalu "Senin, 8 Desember 2026".
function chatDayKey(iso){const d=new Date(iso);return Number.isNaN(d.getTime())?'':`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;}
function chatDayLabel(iso){
  const d=new Date(iso);if(Number.isNaN(d.getTime()))return '';
  const midnight=(x)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();
  const diff=Math.round((midnight(new Date())-midnight(d))/86400000);
  if(diff===0)return 'Hari ini';
  if(diff===1)return 'Kemarin';
  return d.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
}
function chatDaySeparator(iso){return h('div',{class:'chat-day','data-day':chatDayKey(iso)},h('span',{},chatDayLabel(iso)));}
// Sisipkan pembatas sebelum pesan baru kalau harinya berbeda dari pesan terakhir.
function ensureChatDay(box,iso){
  if(!box||!iso)return;
  const key=chatDayKey(iso);if(!key)return;
  const msgs=box.querySelectorAll('.desktop-message');
  const last=msgs[msgs.length-1];
  if(last&&chatDayKey(last.dataset.createdAt)===key)return;
  if(!last&&box.querySelector(`.chat-day[data-day="${key}"]`))return;
  box.append(chatDaySeparator(iso));
}
// Daftar pesan + pembatas tanggal di antara hari yang berbeda.
function messageNodes(list){
  const out=[];let day='';
  for(const m of list){
    const key=chatDayKey(m.created_at);
    if(key&&key!==day){day=key;out.push(chatDaySeparator(m.created_at));}
    out.push(messageElement(m));
  }
  return out;
}
function messageElement(message){
  const el=h('div',{class:'desktop-message'+(message.sender_id===cloudUser.id?' mine':'')});
  el.dataset.messageId=message.id;el.dataset.rawBody=message.body;el.dataset.createdAt=message.created_at;
  const card=ShareCard.parse(message.body);
  const conv=conversations.find(c=>c.id===message.conversation_id);
  if(conv?.kind==='group'&&message.sender_id!==cloudUser.id)el.append(h('b',{class:'message-sender'},senderName(conv,message.sender_id)));
  el.append(card?shareCardElement(card):chatBodyElement(message.body),h('time',{},new Date(message.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})));
  if(message.sender_id===cloudUser.id)setMessageSendState(el,'sent');
  return el;
}
function setMessageSendState(el,state){
  if(!el)return;
  el.dataset.sendState=state;
  let label=el.querySelector('.message-send-state');
  if(!label){label=h('small',{class:'message-send-state'});el.append(label);}
  label.textContent=state==='sending'?'◷ Mengirim…':state==='sent'?'✓ Terkirim':state==='read'?'✓✓ Dibaca':state==='failed'?'Gagal terkirim · klik untuk coba lagi':'';
  label.className='message-send-state '+state;
}
function renderDesktopReadStatuses(){
  if(!activeConversation)return;
  const readAt=Date.parse(activeConversation.peerReadAt||'');
  document.querySelectorAll('#desktop-messages .desktop-message.mine[data-send-state="sent"],#desktop-messages .desktop-message.mine[data-send-state="read"]').forEach(el=>{
    const created=Date.parse(el.dataset.createdAt||'');
    setMessageSendState(el,readAt&&created&&readAt>=created?'read':'sent');
  });
}
async function markDesktopConversationRead(conversationId){
  if(!cloudUser||!cloud||!conversationId||document.visibilityState==='hidden'||!document.hasFocus()||view!=='chat'||activeConversation?.id!==conversationId)return;
  const now=new Date().toISOString();
  const {error}=await cloud.from('conversation_members').update({last_read_at:now}).eq('conversation_id',conversationId).eq('user_id',cloudUser.id);
  if(error){console.warn('Gagal memperbarui status baca desktop:',error.message);return;}
  const me=conversationMembers.find(m=>m.user_id===cloudUser.id);if(me)me.last_read_at=now;
}
async function retryDesktopMessage(el,conversationId,body){
  if(!el||el.dataset.sendState==='sending')return;
  setMessageSendState(el,'sending');
  const {data,error}=await cloud.from('messages').insert({conversation_id:conversationId,sender_id:cloudUser.id,body}).select().single();
  if(error){setMessageSendState(el,'failed');cloudNotice('Pesan belum terkirim. Klik label Gagal untuk mencoba lagi.',true);return;}
  el.dataset.messageId=data.id;el.dataset.createdAt=data.created_at;el.querySelector('time').textContent=new Date(data.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
  setMessageSendState(el,'sent');renderDesktopReadStatuses();
}
function appendCloudMessage(message){
  if(!activeConversation||message.conversation_id!==activeConversation.id)return;
  const box=$('#desktop-messages');if(!box||box.querySelector('[data-message-id="'+message.id+'"]'))return;
  if(message.sender_id===cloudUser?.id){
    const pending=[...box.querySelectorAll('[data-send-state="sending"]')].find(el=>el.dataset.rawBody===message.body);
    if(pending){pending.dataset.messageId=message.id;pending.dataset.createdAt=message.created_at;const time=pending.querySelector('time');if(time)time.textContent=new Date(message.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});setMessageSendState(pending,'sent');renderDesktopReadStatuses();return;}
  }
  ensureChatDay(box,message.created_at);box.append(messageElement(message));box.scrollTop=box.scrollHeight;
}
async function sendDesktopMessage(e){
  e.preventDefault();const input=$('#desktop-message-input');const body=input?.value.trim();if(!body||!activeConversation||!cloudUser)return;
  const conversationId=activeConversation.id;
  const box=$('#desktop-messages');const tempId='pending-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  const el=h('div',{class:'desktop-message mine', 'data-message-id':tempId});el.dataset.rawBody=body;el.dataset.createdAt=new Date().toISOString();ensureChatDay(box,el.dataset.createdAt);el.append(chatBodyElement(body),h('time',{},new Date().toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'})));
  box?.append(el);if(box)box.scrollTop=box.scrollHeight;
  input.value='';delete chatDrafts[conversationId];input.focus();setMessageSendState(el,'sending');
  const submit=e.submitter; if(submit)submit.disabled=true;
  try{
    const {data,error}=await cloud.from('messages').insert({conversation_id:conversationId,sender_id:cloudUser.id,body}).select().single();
    if(error)throw error;
    el.dataset.messageId=data.id;el.dataset.createdAt=data.created_at;el.querySelector('time').textContent=new Date(data.created_at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
    setMessageSendState(el,'sent');renderDesktopReadStatuses();
  }catch(error){
    setMessageSendState(el,'failed');
    el.querySelector('.message-send-state').title=error.message||'Periksa koneksi lalu klik untuk mencoba lagi';
    el.querySelector('.message-send-state').style.cursor='pointer';
    el.querySelector('.message-send-state').addEventListener('click',()=>{if(el.dataset.sendState==='failed')retryDesktopMessage(el,conversationId,body);});
    cloudNotice('Pesan gagal dikirim. Klik “Gagal terkirim” pada pesan untuk mencoba lagi.',true);
  }finally{if(submit)submit.disabled=false;}
}
let cloudConnectionState='connecting';
let realtimeStates={};
let reconnectTimer=null;
let reconnectAttempt=0;
let cloudSyncBusy=false;
let accountTaskSyncReady=false, accountTaskSyncBusy=false, accountTaskSyncAgain=false, applyingCloudTasks=false, accountTaskSyncTimer=null;
const TASK_OWNER_KEY='balbul-desktop-task-owner-v1';
const taskIdsKey=(id)=>'balbul-desktop-task-ids-v1-'+id;
const taskPersonal=(t)=>t.visibility!=='shared';
const dateValue=(v)=>{const n=Date.parse(v||'');return Number.isFinite(n)?n:0;};
function saveTaskIds(ids){try{localStorage.setItem(taskIdsKey(cloudUser.id),JSON.stringify([...ids]));}catch(_){}}
function readTaskIds(){try{return new Set(JSON.parse(localStorage.getItem(taskIdsKey(cloudUser.id))||'[]'));}catch(_){return new Set();}}
function remoteTaskToLocal(row, prior){
  const reminder=row.kind==='reminder', when=row.reminder_at||row.due_at||null;
  return { ...(prior||{}), id:row.id, kind:reminder?'reminder':'task', repeat:reminder?(row.repeat||'none'):'none', title:row.title||'', description:row.description||null, priority:row.priority||'medium', status:['completed','cancelled'].includes(row.status)?'done':'pending', deadline:reminder?null:(row.due_at||null), reminder_at:reminder?when:null, created_at:row.created_at, updated_at:row.updated_at, visibility:'personal', reminded:prior?.reminded??(reminder&&dateValue(when)>0&&dateValue(when)<=Date.now()), overdue_notified:prior?.overdue_notified??(!reminder&&dateValue(row.due_at)>0&&dateValue(row.due_at)<=Date.now()), snooze_until:prior?.snooze_until||null, project_id:('project_id' in row)?(row.project_id||null):(prior?.project_id||null) };
}
function localTaskToRemote(t){return {id:t.id,owner_id:cloudUser.id,created_by:cloudUser.id,title:t.title,description:t.description||null,status:t.status==='done'?'completed':'pending',priority:t.priority||'medium',visibility:'personal',kind:t.kind==='reminder'?'reminder':'task',repeat:t.kind==='reminder'?(t.repeat||'none'):'none',due_at:t.kind==='reminder'?null:(t.deadline||null),reminder_at:t.kind==='reminder'?(t.reminder_at||null):null,created_at:t.created_at||new Date().toISOString(),updated_at:t.updated_at||new Date().toISOString(),completed_at:t.status==='done'?(t.updated_at||new Date().toISOString()):null,...(projectsReady?{project_id:(t.project_id&&projectById(t.project_id))?t.project_id:null}:{})};}
function scheduleAccountTaskSync(before=tasks, after=tasks){
  if(!accountTaskSyncReady||!cloudUser||!cloud)return;
  const priorIds=new Set((before||[]).filter(taskPersonal).map(t=>t.id));
  const currentIds=new Set((after||[]).filter(taskPersonal).map(t=>t.id));
  const known=readTaskIds();
  for(const id of priorIds)if(!currentIds.has(id)&&known.has(id)){const key='balbul-desktop-task-deleted-v1-'+cloudUser.id;try{const removed=new Set(JSON.parse(localStorage.getItem(key)||'[]'));removed.add(id);localStorage.setItem(key,JSON.stringify([...removed]));}catch(_){}}
  clearTimeout(accountTaskSyncTimer);accountTaskSyncTimer=setTimeout(()=>syncAccountTasks().catch(err=>{console.error('Task sync failed:',err);cloudNotice('Tugas belum tersinkron. Coba lagi saat online.',true);}),250);
}
// Kirim satu tugas lokal ke Supabase.
// Baris baru: INSERT. Baris yang sudah ada: UPDATE hanya kolom yang boleh diubah
// (id/pemilik/tanggal dibuat dikunci database; upsert dengan kolom itu ditolak 403
// dan dulu membuat seluruh sinkron berhenti, sehingga tugas dari web/BalBul tidak masuk).
async function pushLocalTask(local, existsRemote){
  const row=localTaskToRemote(local);
  let error;
  if(existsRemote){
    const {id,owner_id,created_by,created_at,visibility,...patch}=row;
    ({error}=await cloud.from('tasks').update(patch).eq('id',id).eq('owner_id',cloudUser.id));
  }else{
    ({error}=await cloud.from('tasks').insert(row));
    if(error&&error.code==='23505'){ // sudah ada di server: perbarui saja
      const {id,owner_id,created_by,created_at,visibility,...patch}=row;
      ({error}=await cloud.from('tasks').update(patch).eq('id',id).eq('owner_id',cloudUser.id));
    }
  }
  if(error){console.error('Sinkron tugas gagal untuk',local.id,error.code||'',error.message||error);return false;}
  return true;
}
async function syncAccountTasks(){
  if(!accountTaskSyncReady||!cloudUser||!cloud)return;
  if(accountTaskSyncBusy){accountTaskSyncAgain=true;return;}
  accountTaskSyncBusy=true;
  try{
    const userId=cloudUser.id, oldOwner=localStorage.getItem(TASK_OWNER_KEY);
    let hasAccountCache=false;
    if(oldOwner&&oldOwner!==userId){
      const previous=tasks.filter(taskPersonal);
      try{localStorage.setItem('balbul-desktop-task-cache-v1-'+oldOwner,JSON.stringify(previous));}catch(_){}
      let cached=[];try{const cacheText=localStorage.getItem('balbul-desktop-task-cache-v1-'+userId);if(cacheText!==null){cached=JSON.parse(cacheText);hasAccountCache=Array.isArray(cached);}}catch(_){cached=[];hasAccountCache=false;}
      const safeCache=Array.isArray(cached)?cached:[];
      tasks=[...tasks.filter(t=>!taskPersonal(t)),...safeCache];
      applyingCloudTasks=true;await api.replaceCloudPersonalTasks(safeCache);applyingCloudTasks=false;if(view!=='chat')render();
    }
    const {data:remote,error}=await cloud.from('tasks').select('*').eq('owner_id',userId).eq('visibility','personal');
    if(error)throw error;
    const remoteRows=remote||[], remoteById=new Map(remoteRows.map(t=>[t.id,t]));
    const localRows=tasks.filter(taskPersonal), localById=new Map(localRows.map(t=>[t.id,t]));
    const synced=(oldOwner===userId||hasAccountCache)?readTaskIds():new Set();
    const removedKey='balbul-desktop-task-deleted-v1-'+userId;
    let removed=new Set();try{removed=new Set(JSON.parse(localStorage.getItem(removedKey)||'[]'));}catch(_){removed=new Set();}
    const next=[];
    if(oldOwner===userId){
      const deleteIds=[...removed].filter(id=>remoteById.has(id));
      if(deleteIds.length){const {error:deleteError}=await cloud.from('tasks').delete().in('id',deleteIds).eq('owner_id',userId).eq('visibility','personal');if(deleteError)throw deleteError;deleteIds.forEach(id=>remoteById.delete(id));}
      for(const local of localRows){const row=remoteById.get(local.id);if(!row){if(synced.has(local.id))continue;if(!(await pushLocalTask(local,false))){next.push(local);continue;}next.push(local);remoteById.set(local.id,localTaskToRemote(local));synced.add(local.id);continue;}
        if(dateValue(local.updated_at)>dateValue(row.updated_at)){await pushLocalTask(local,true);next.push(local);}
        else next.push(remoteTaskToLocal(row,local));
        synced.add(local.id);remoteById.delete(local.id);
      }
      for(const row of remoteById.values()){if(synced.has(row.id))continue;next.push(remoteTaskToLocal(row,null));synced.add(row.id);}
    }else{
      // Account pertama pada perangkat ini: gabungkan data lokal dengan akun. Jika akun sebelumnya berbeda, jangan unggah tugas akun lama.
      if(hasAccountCache){const deleteIds=[...removed].filter(id=>remoteById.has(id));if(deleteIds.length){const {error:deleteError}=await cloud.from('tasks').delete().in('id',deleteIds).eq('owner_id',userId).eq('visibility','personal');if(deleteError)throw deleteError;deleteIds.forEach(id=>remoteById.delete(id));}}
      for(const local of localRows){const row=remoteById.get(local.id);if(row){if(dateValue(local.updated_at)>dateValue(row.updated_at)){await pushLocalTask(local,true);next.push(local);}else next.push(remoteTaskToLocal(row,local));remoteById.delete(local.id);synced.add(local.id);}else if(!oldOwner||hasAccountCache&&!synced.has(local.id)){if(!(await pushLocalTask(local,false))){next.push(local);continue;}next.push(local);synced.add(local.id);}}
      for(const row of remoteById.values()){if(hasAccountCache&&synced.has(row.id))continue;next.push(remoteTaskToLocal(row,null));synced.add(row.id);}
    }
    if(oldOwner!==userId||JSON.stringify(localRows)!==JSON.stringify(next)){
      applyingCloudTasks=true;tasks=[...tasks.filter(t=>!taskPersonal(t)),...next];await api.replaceCloudPersonalTasks(next);applyingCloudTasks=false;if(view!=='chat')render();
    }
    localStorage.setItem(TASK_OWNER_KEY,userId);saveTaskIds(synced);localStorage.removeItem(removedKey);
    localStorage.setItem('balbul-desktop-task-cache-v1-'+userId,JSON.stringify(next));
  }finally{applyingCloudTasks=false;accountTaskSyncBusy=false;if(accountTaskSyncAgain){accountTaskSyncAgain=false;syncAccountTasks().catch(console.error);}}
}
function updateCloudConnectionState(){
  const states=Object.values(realtimeStates);
  const next=!navigator.onLine?'offline':(states.length&&states.every(x=>x==='SUBSCRIBED')?'online':'connecting');
  cloudConnectionState=next;
  const label=next==='online'?'● Online':next==='offline'?'● Offline':'◌ Connecting';
  document.querySelectorAll('.cloud-connection-status').forEach(badge=>{
    badge.className='cloud-connection-status '+next;
    badge.textContent=label;
  });
}
function scheduleCloudReconnect(){
  if(!cloudUser||!navigator.onLine||reconnectTimer)return;
  const delay=Math.min(30000,1500*Math.pow(2,reconnectAttempt++));
  updateCloudConnectionState();
  reconnectTimer=setTimeout(()=>{reconnectTimer=null;startCloudRealtime();},delay);
}
async function syncCloudState(){
  if(!cloudUser||!cloud||cloudSyncBusy)return;
  cloudSyncBusy=true;
  try{
    const jobs=[loadFriendData(),loadCloudConversations(),loadSharedTasks(),loadProjects()];
    if(activeConversation?.id)jobs.push(loadCloudMessages(activeConversation.id));
    const results=await Promise.allSettled(jobs);
    const failed=results.find(x=>x.status==='rejected');
    if(failed)console.error('Cloud resync failed:',failed.reason);
  }finally{cloudSyncBusy=false;}
}
function startCloudRealtime(){
  if(!cloudUser||!cloud)return;
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  realtimeChannels.forEach(ch=>cloud.removeChannel(ch));
  realtimeChannels=[];
  realtimeStates={};
  const subscribe=(name,channel)=>{
    realtimeStates[name]='connecting';
    channel.subscribe(status=>{
      realtimeStates[name]=status;
      updateCloudConnectionState();
      if(status==='SUBSCRIBED'){
        if(Object.values(realtimeStates).every(x=>x==='SUBSCRIBED')){reconnectAttempt=0;syncCloudState();}
      }else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))scheduleCloudReconnect();
    });
    realtimeChannels.push(channel);
  };
  const friendsChannel=cloud.channel('balbul-desktop-friends-'+cloudUser.id)
    .on('postgres_changes',{event:'*',schema:'public',table:'friend_requests',filter:'receiver_id=eq.'+cloudUser.id},()=>loadFriendData().catch(console.error))
    .on('postgres_changes',{event:'*',schema:'public',table:'friendships'},()=>loadFriendData().catch(console.error));
  const tasksChannel=cloud.channel('balbul-desktop-tasks-'+cloudUser.id)
    .on('postgres_changes',{event:'*',schema:'public',table:'tasks'},()=>{if(accountTaskSyncReady)syncAccountTasks().catch(console.error);loadSharedTasks().catch(console.error);})
    .on('postgres_changes',{event:'*',schema:'public',table:'task_members'},()=>loadSharedTasks().catch(console.error));
  const profileChannel=cloud.channel('balbul-desktop-profile-'+cloudUser.id)
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'profiles',filter:'id=eq.'+cloudUser.id},payload=>{
      const color=window.balbulColor?.normalizeHex(payload.new?.color);
      if(!color)return;
      cloudProfile={...cloudProfile,...payload.new};
      if(color.toLowerCase()!==String(settings.color||'').toLowerCase())api.setSettings({color});
    });
  const membersChannel=cloud.channel('balbul-desktop-members-'+cloudUser.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'conversation_members',filter:'user_id=eq.'+cloudUser.id},()=>syncCloudState());
  const messagesChannel=cloud.channel('balbul-all-messages-'+cloudUser.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>receiveDesktopIncoming(payload.new));
  subscribe('friends',friendsChannel);
  subscribe('tasks',tasksChannel);
  subscribe('profile',profileChannel);
  subscribe('members',membersChannel);
  subscribe('messages',messagesChannel);
  // Proyek: channel terpisah supaya kalau tabel belum ada, realtime lain tetap jalan.
  const projectsChannel=cloud.channel('balbul-desktop-projects-'+cloudUser.id)
    .on('postgres_changes',{event:'*',schema:'public',table:'projects'},()=>{scheduleProjectReload();if(accountTaskSyncReady)syncAccountTasks().catch(console.error);})
    .on('postgres_changes',{event:'*',schema:'public',table:'project_members'},()=>scheduleProjectReload())
    .on('postgres_changes',{event:'*',schema:'public',table:'tasks'},()=>scheduleProjectReload());
  projectsChannel.subscribe();
  realtimeChannels.push(projectsChannel);
  updateCloudConnectionState();
}
window.addEventListener('online',()=>{updateCloudConnectionState();reconnectAttempt=0;startCloudRealtime();});
window.addEventListener('offline',()=>updateCloudConnectionState());
window.addEventListener('focus',()=>{if(navigator.onLine)syncCloudState();});

function startChatRealtime(id){
  const channelName='balbul-desktop-chat-'+id;
  const existing=realtimeChannels.find(ch=>ch.topic==='realtime:'+channelName);
  if(existing&&['joined','joining'].includes(existing.state))return;
  realtimeChannels.filter(ch=>ch.topic==='realtime:'+channelName).forEach(ch=>{cloud.removeChannel(ch);realtimeChannels=realtimeChannels.filter(x=>x!==ch);});
  const ch=cloud.channel(channelName)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+id},payload=>receiveDesktopIncoming(payload.new))
    .on('postgres_changes',{event:'UPDATE',schema:'public',table:'conversation_members',filter:'conversation_id=eq.'+id},payload=>{
      const idx=conversationMembers.findIndex(m=>m.user_id===payload.new.user_id);
      if(idx>=0)conversationMembers[idx]=payload.new;else conversationMembers.push(payload.new);
      if(payload.new.user_id!==cloudUser?.id)activeConversation.peerReadAt=payload.new.last_read_at||null;
      renderDesktopReadStatuses();
    }).subscribe();
  realtimeChannels.push(ch);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&activeConversation){if(unreadChats[activeConversation.id])updateChatUnread(activeConversation.id,false);markDesktopConversationRead(activeConversation.id);}});
window.addEventListener('focus',()=>{if(activeConversation)markDesktopConversationRead(activeConversation.id);});
api.on('chat:open-conversation',async ({conversationId})=>{
  if(!cloudUser||!conversationId)return;
  await loadCloudConversations();
  const conv=conversations.find(c=>c.id===conversationId);
  if(!conv)return;
  activeConversation=conv;view='chat';updateChatUnread(conversationId,false);render();
  requestAnimationFrame(()=>$('#desktop-message-input')?.focus());
});
api.on('share:pick-friend', (value) => {
  const card=ShareCard.normalize(value);
  if(!card||card.expiresAt<=Date.now())return;
  pendingShareLink=card; view='friends';
  render();
  if(!cloudUser) cloudNotice('Link disalin. Masuk ke akun balBul untuk mengirimkannya ke teman.',true);
  else loadFriendData().catch(error=>cloudNotice(error.message||'Gagal memuat teman. Link sudah disalin.',true));
});
api.on('receive:ready',(data)=>{receiveShare=data;receivedFiles=[];if(view==='receive')renderReceiveView();});
api.on('receive:file',(file)=>{receivedFiles.unshift(file);if(view==='receive')renderReceiveView();else cloudNotice(`File diterima: ${file.name}`);});
api.on('receive:error',(error)=>{receiveShare=null;if(view==='receive'){renderReceiveView();cloudNotice(error?.message||'QR gagal dibuat.',true);}});
api.on('receive:expired',()=>{receiveShare=null;if(view==='receive'){renderReceiveView();cloudNotice('QR sudah kedaluwarsa. Buat QR baru untuk menerima file.');}});
api.on('receive:closed',()=>{receiveShare=null;if(view==='receive')renderReceiveView();});
api.on('chat:quick-reply', async ({conversationId,body}) => {
  if(!cloudUser||!cloud||!conversationId||!body)return;
  try { const {error}=await cloud.from('messages').insert({conversation_id:conversationId,sender_id:cloudUser.id,body}); if(error)throw error; if(activeConversation?.id===conversationId)await loadCloudMessages(conversationId); }
  catch(err){console.error('Quick reply failed:',err);api.notifyChat({conversationId,title:'Balasan gagal',body:'Buka Dashboard untuk mencoba lagi.'});}
});
window.addEventListener('balbul-auth-ready',async event=>{
  accountTaskSyncReady=false;
  cloud=window.balbulCloud?.supabase;cloudUser=event.detail.user;cloudProfile=event.detail.profile;loadUnreadChats();
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  try{await syncCloudState();startCloudRealtime();}
  catch(err){console.error('Friend/chat init failed:',err);cloudNotice(err.message||'Gagal memuat teman dan chat.',true);scheduleCloudReconnect();}
  if(pendingShareLink){view='friends';renderFriendsView();if(!cloudUser)cloudNotice('Link disalin. Masuk ke akun balBul untuk mengirimkannya ke teman.',true);}
});


async function loadSharedTasks(){
  if(!cloudUser)return;
  const {data:mine,error:mineError}=await cloud.from('tasks').select('*').eq('owner_id',cloudUser.id).eq('visibility','shared').order('created_at',{ascending:false});
  if(mineError)throw mineError;
  const {data:memberships,error:memError}=await cloud.from('task_members').select('task_id,user_id,added_by').eq('user_id',cloudUser.id);
  if(memError)throw memError;
  const memberTaskIds=[...new Set((memberships||[]).map(x=>x.task_id))];
  const other=memberTaskIds.length?await cloud.from('tasks').select('*').in('id',memberTaskIds).eq('visibility','shared'):{data:[],error:null};
  if(other.error)throw other.error;
  const byId=new Map([...(mine||[]),...(other.data||[])].map(t=>[t.id,t]));
  sharedTasks=[...byId.values()].sort((a,b)=>new Date(b.updated_at)-new Date(a.updated_at));
  const ids=sharedTasks.map(t=>t.id);
  taskMembersById={};
  if(ids.length){
    const {data:allMembers,error}=await cloud.from('task_members').select('task_id,user_id,added_by').in('task_id',ids);
    if(error)throw error;
    const userIds=[...new Set([...(allMembers||[]).map(x=>x.user_id),...sharedTasks.map(t=>t.owner_id)])];
    const {data:people,error:pErr}=userIds.length?await cloud.from('profiles').select('id,display_name').in('id',userIds):{data:[],error:null};
    if(pErr)throw pErr;
    const names=Object.fromEntries((people||[]).map(p=>[p.id,p.display_name]));
    for(const task of sharedTasks)(taskMembersById[task.id] ||= []).push({user_id:task.owner_id,name:names[task.owner_id]||'Pemilik',role:'owner'});
    for(const m of allMembers||[])(taskMembersById[m.task_id] ||= []).push({user_id:m.user_id,name:names[m.user_id]||'Teman',role:'member'});
  }
  if(view==='shared')renderSharedTasksView();
}
function renderSharedTasksView(){
  const friendOptions=friendRows.map(p=>h('option',{value:p.id},p.display_name||p.friend_code||'Teman'));
  const form=h('form',{class:'shared-create-form',onsubmit:async e=>{
    e.preventDefault();
    const title=$('#shared-title').value.trim(), friendId=$('#shared-friend').value;
    if(!title||!friendId)return cloudNotice('Isi judul dan pilih teman dulu.',true);
    const due=$('#shared-due').value;
    cloudNotice('Membuat tugas bersama...');
    try{
      const {error}=await cloud.rpc('create_shared_task',{
        p_friend_id:friendId,
        p_title:title,
        p_description:$('#shared-description').value.trim()||null,
        p_priority:$('#shared-priority').value,
        p_due_at:due?new Date(due).toISOString():null
      });
      if(error)throw error;
      await loadSharedTasks();
      cloudNotice('Tugas bersama berhasil dibuat dan dibagikan!');
      $('#shared-create-form').reset();
    }catch(err){cloudNotice(err.message||'Gagal membuat tugas bersama.',true);}
  }});
  form.id='shared-create-form';
  form.append(
    h('input',{id:'shared-title',required:true,maxlength:'200',placeholder:'Contoh: Selesaikan desain brosur'}),
    h('textarea',{id:'shared-description',rows:'2',maxlength:'2000',placeholder:'Catatan tugas (opsional)'}),
    h('select',{id:'shared-friend',required:true},h('option',{value:''},'Pilih teman...'),friendOptions),
    h('select',{id:'shared-priority'},['low','medium','high','urgent'].map(x=>h('option',{value:x},({low:'Low',medium:'Medium',high:'High',urgent:'Urgent'})[x]))),
    h('input',{id:'shared-due',type:'datetime-local'}),
    h('button',{class:'cloud-btn',type:'submit'},'Buat & Bagikan'));
  const cards=sharedTasks.map(task=>{
    const members=taskMembersById[task.id]||[];
    const status=h('select',{class:'shared-status',value:task.status,onchange:async e=>{
      const next=e.target.value;
      const {error}=await cloud.from('tasks').update({status:next,updated_at:new Date().toISOString(),completed_at:next==='completed'?new Date().toISOString():null}).eq('id',task.id);
      if(error){cloudNotice(error.message,true);e.target.value=task.status;}else{cloudNotice('Status tugas berhasil disinkronkan.');await loadSharedTasks();}
    }},[
      h('option',{value:'pending',selected:task.status==='pending'},'Belum mulai'),
      h('option',{value:'in_progress',selected:task.status==='in_progress'},'Sedang dikerjakan'),
      h('option',{value:'completed',selected:task.status==='completed'},'Selesai'),
      h('option',{value:'cancelled',selected:task.status==='cancelled'},'Dibatalkan')
    ]);
    const owner=task.owner_id===cloudUser.id;
    return h('article',{class:'shared-task-card'},
      h('div',{class:'shared-task-top'},h('div',{},h('h3',{},task.title),h('p',{class:'cloud-muted'},task.description||'Tidak ada catatan')),
        h('span',{class:'shared-owner'},owner?'Dibuat kamu':'Dibagikan ke kamu')),
      h('div',{class:'shared-task-meta'},
        h('span',{},'Prioritas: '+task.priority),
        h('span',{},task.due_at?'Deadline: '+new Date(task.due_at).toLocaleString('id-ID'):'Tanpa deadline')),
      h('div',{class:'shared-task-members'},'Anggota: '+members.map(m=>m.name).join(', ')),
      h('label',{class:'shared-status-label'},'Status bersama ',status));
  });
  $('#main').replaceChildren(
    h('div',{class:'head'},h('div',{},h('h1',{},'Tugas Bersama'),h('div',{class:'date'},'Kerjakan bareng, progres tersinkron otomatis.'))),
    h('div',{id:'cloud-notice',class:'cloud-notice'}),
    h('section',{class:'cloud-card'},h('h2',{},'Buat tugas bersama'),friendRows.length?form:h('p',{class:'cloud-muted'},'Tambahkan teman terlebih dahulu untuk membuat tugas bersama.')),
    h('section',{class:'cloud-card'},h('h2',{},'Daftar tugas bersama'),cards.length?h('div',{class:'shared-task-list'},cards):h('div',{class:'cloud-empty'},'Belum ada tugas bersama.')));
}

let dashboardReady = false;
window.addEventListener('balbul-auth-ready', async () => {
  try {
    const [list, localSettings] = await Promise.all([api.listTasks(), api.getSettings()]);
    tasks = list;
    let s=localSettings;
    const cloudColor=window.balbulColor?.normalizeHex(cloudProfile?.color);
    if(cloudColor&&cloudColor.toLowerCase()!==String(s.color||'').toLowerCase())s=await api.setSettings({color:cloudColor});
    settings = s;
    applyTheme(s);
    dashboardReady = true;
    render();
    accountTaskSyncReady=true;
    await loadProjects().catch(console.error);
    await syncAccountTasks();
  } catch (error) {
    console.error('Gagal memuat dashboard:', error);
    cloudNotice(error.message||'Gagal menyinkronkan tugas.',true);
  }
});
window.addEventListener('balbul-auth-signed-out',()=>{
  accountTaskSyncReady=false;
  clearTimeout(accountTaskSyncTimer);
  if(reconnectTimer){clearTimeout(reconnectTimer);reconnectTimer=null;}
  realtimeChannels.forEach(ch=>cloud?.removeChannel(ch));realtimeChannels=[];realtimeStates={};
  cloudUser=null;cloudProfile=null;cloud=null;activeConversation=null;conversations=[];friendRows=[];incomingRequests=[];
  updateCloudConnectionState();
});

