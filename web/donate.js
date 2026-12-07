// Donasi balBul: popup QRIS + ucapan terima kasih + running text donatur + unggah bukti transfer.
// Bukti masuk ke bucket privat Supabase (status pending). Nama baru tampil di running text
// setelah pemilik mengubah status donasinya jadi 'approved' di dashboard Supabase.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.119.0';
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'balbul-donate' } });
const $ = (s, root = document) => root.querySelector(s);
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };
// ?demo-donatur di URL: isi running text dengan nama contoh, khusus untuk melihat tampilannya.
const DEMO = new URLSearchParams(location.search).has('demo-donatur');
const DEMO_NAMES = ['Contoh Donatur 1', 'Contoh Donatur 2', 'Hamba Allah', 'Contoh Donatur 3', 'Contoh Donatur 4'];

const dlg = $('#donateDialog');
let donors = null;

function tickerItems(names) {
  if (!names.length) return ['✨ Jadilah donatur pertama balBul!', '☕ Tiap traktiran bikin balBul makin pinter', '💙 Terima kasih sudah mampir'];
  return names.map((n) => `💙 ${n}`);
}
function renderTicker() {
  const track = $('#donateTicker .dn-track');
  if (!track) return;
  const names = DEMO ? DEMO_NAMES : (donors || []).map((d) => d.name);
  const items = tickerItems(names);
  const make = () => items.map((t) => { const s = document.createElement('span'); s.textContent = t; return s; });
  // dua salinan berurutan supaya jalannya nyambung tanpa jeda
  track.replaceChildren(...make(), ...make());
  track.style.setProperty('--dn-dur', `${Math.max(14, items.length * 4)}s`);
  $('#donateTicker .dn-label').textContent = names.length ? (DEMO ? 'Contoh tampilan' : 'Terima kasih') : 'Donatur';
}
async function loadDonors() {
  try {
    const { data, error } = await supabase.rpc('donor_ticker');
    if (error) throw error;
    donors = data || [];
  } catch (_) { donors = donors || []; }
  renderTicker();
}

function setMsg(text, kind = '') {
  const el = $('#donateMsg');
  el.textContent = text;
  el.className = `dn-msg ${kind}`;
}

function openDonate() {
  if (!dlg) return;
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  document.body.classList.add('dn-lock');
  if (donors === null) loadDonors(); else renderTicker();
}
function closeDonate() {
  if (dlg?.open) dlg.close();
  document.body.classList.remove('dn-lock');
}

document.querySelectorAll('[data-open-donate]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); openDonate(); }));
$('#donateClose')?.addEventListener('click', closeDonate);
dlg?.addEventListener('close', () => document.body.classList.remove('dn-lock'));
dlg?.addEventListener('click', (e) => { if (e.target === dlg) closeDonate(); });
if (location.hash === '#donate') setTimeout(openDonate, 300);

// QRIS belum dipasang -> tampilkan kotak keterangan, bukan gambar rusak
const qr = $('#donateQr');
const qrMissing = () => { qr.hidden = true; $('#donateQrMissing').hidden = false; };
qr?.addEventListener('error', qrMissing);
if (qr && qr.complete && !qr.naturalWidth) qrMissing(); // gagal dimuat sebelum skrip ini jalan

const fileInput = $('#donateFile');
fileInput?.addEventListener('change', () => {
  const f = fileInput.files?.[0];
  $('#donateFileName').textContent = f ? `${f.name} · ${(f.size / 1024 / 1024).toFixed(2)} MB` : 'Belum ada file';
});

$('#donateForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#donateName').value.trim().slice(0, 40);
  const amountRaw = $('#donateAmount').value.replace(/\D/g, '');
  const amount = amountRaw ? Number(amountRaw) : null;
  const message = $('#donateNote').value.trim().slice(0, 200) || null;
  const hideName = $('#donateHide').checked;
  const file = fileInput.files?.[0];
  if (!name) { setMsg('Isi nama dulu ya (boleh nama panggilan).', 'error'); return; }
  if (!file) { setMsg('Pilih foto/screenshot bukti transfernya dulu.', 'error'); return; }
  const ext = TYPES[file.type];
  if (!ext) { setMsg('Format bukti harus gambar (PNG/JPG/WEBP) atau PDF.', 'error'); return; }
  if (file.size > MAX_BYTES) { setMsg('Ukuran file maksimal 5 MB.', 'error'); return; }
  if (amount !== null && (amount <= 0 || amount > 100000000)) { setMsg('Nominalnya kurang pas, cek lagi ya.', 'error'); return; }

  const btn = $('#donateSubmit');
  btn.disabled = true; btn.textContent = 'Mengunggah…'; setMsg('');
  try {
    const path = `receipts/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from('donation-receipts').upload(path, file, { contentType: file.type, upsert: false });
    if (up.error) throw up.error;
    const { error } = await supabase.from('donations').insert({ name, amount, message, receipt_path: path, hide_name: hideName });
    if (error) throw error;
    e.target.reset();
    $('#donateFileName').textContent = 'Belum ada file';
    $('#donateForm').hidden = true;
    $('#donateThanks').hidden = false;
  } catch (err) {
    console.error('donate_failed', err);
    setMsg('Gagal mengunggah bukti. Cek koneksi lalu coba lagi ya.', 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Kirim bukti transfer';
  }
});
$('#donateAgain')?.addEventListener('click', () => { $('#donateThanks').hidden = true; $('#donateForm').hidden = false; });

