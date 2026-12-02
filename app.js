(() => {
  const $ = (id) => document.getElementById(id);
  const photos = [null, null]; // {blob, url}
  let slot = 0;

  // ---------- helpers ----------
  const toast = (t) => {
    const el = $('toast'); el.textContent = t; el.classList.add('on');
    clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2600);
  };
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = () => { const d = new Date(); return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`; };
  const niceDate = () => new Date().toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' });
  const slug = (s) => s.replace(/[çÇ]/g,'c').replace(/[ğĞ]/g,'g').replace(/[ıİ]/g,'i').replace(/[öÖ]/g,'o').replace(/[şŞ]/g,'s').replace(/[üÜ]/g,'u')
    .replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,30) || 'rapor';
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  // ---------- photo picking ----------
  const openPick = (i) => { slot = i; $('ov').classList.add('on'); $('pick').classList.add('on'); };
  const closePick = () => { $('ov').classList.remove('on'); $('pick').classList.remove('on'); };
  [0, 1].forEach((i) => $('p' + i).addEventListener('click', () => openPick(i)));
  $('ov').addEventListener('click', closePick);
  $('b-cancel').addEventListener('click', closePick);
  $('b-cam').addEventListener('click', () => { closePick(); $('cam').click(); });
  $('b-gal').addEventListener('click', () => { closePick(); $('gal').click(); });

  async function shrink(file, max = 1600) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  }

  async function onFile(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const blob = await shrink(f);
      if (photos[slot]) URL.revokeObjectURL(photos[slot].url);
      photos[slot] = { blob, url: URL.createObjectURL(blob) };
      const el = $('p' + slot);
      el.classList.add('filled'); el.classList.remove('err');
      el.innerHTML = `<img src="${photos[slot].url}" alt=""><span class="re">Değiştir</span>`;
      if (photos[0] && photos[1]) $('m-photo').classList.remove('on');
    } catch (err) { toast('Fotoğraf yüklenemedi, tekrar deneyin.'); }
  }
  $('cam').addEventListener('change', onFile);
  $('gal').addEventListener('change', onFile);

  // ---------- outputs ----------
  function readForm() {
    return {
      title: $('title').value.trim(),
      s: [$('s1').value, $('s2').value, $('s3').value],
      note: $('note').value.trim(),
    };
  }

  async function makePdf(d) {
    const sheet = $('sheet');
    sheet.innerHTML = `
      <h2>${esc(d.title)}</h2>
      <div class="date">${niceDate()}</div>
      ${d.s.map((v, i) => `<div class="row"><b>Seçim ${i+1}</b><span>${esc(v) || '-'}</span></div>`).join('')}
      <div class="row" style="margin-top:18px"><b>Ek not</b></div>
      <div class="box">${esc(d.note) || '-'}</div>
      <div class="imgs">
        <div><span>Fotoğraf 1</span><img src="${photos[0].url}"></div>
        <div><span>Fotoğraf 2</span><img src="${photos[1].url}"></div>
      </div>`;
    await Promise.all([...sheet.querySelectorAll('img')].map((im) => im.decode().catch(() => {})));
    const canvas = await html2canvas(sheet, { scale: 2, backgroundColor: '#ffffff' });
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const pw = 210, ph = 297;
    const h = canvas.height * pw / canvas.width;
    const data = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(data, 'JPEG', 0, 0, pw, h);
    for (let y = ph; y < h - 1; y += ph) { pdf.addPage(); pdf.addImage(data, 'JPEG', 0, -y, pw, h); }
    sheet.innerHTML = '';
    return pdf.output('blob');
  }

  function makeXlsx(d) {
    const rows = [
      ['Alan', 'Değer'],
      ['Tarih', niceDate()],
      ['Başlık', d.title],
      ['Seçim 1', d.s[0]], ['Seçim 2', d.s[1]], ['Seçim 3', d.s[2]],
      ['Ek not', d.note],
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws['!cols'] = [{ wch: 14 }, { wch: 60 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Rapor');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    return new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------- saving files one by one ----------
  let outputs = [];
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  async function saveOne(o, btn) {
    try {
      // On iPhone, photos go to the Photos app through the share sheet ("Save Image")
      if (o.photo && isIOS && navigator.canShare) {
        const f = new File([o.blob], o.name, { type: o.blob.type });
        if (navigator.canShare({ files: [f] })) { await navigator.share({ files: [f] }); btn.textContent = o.label.replace(' kaydet', '') + ' (kaydedildi)'; return; }
      }
      download(o.blob, o.name);
      btn.textContent = o.label.replace(' kaydet', '') + ' (kaydedildi)';
    } catch (err) { if (err.name !== 'AbortError') { download(o.blob, o.name); btn.textContent = o.label.replace(' kaydet', '') + ' (kaydedildi)'; } }
  }
  function renderFiles() {
    const box = $('files'); box.innerHTML = '';
    outputs.forEach((o) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn ghost'; b.textContent = o.label;
      b.addEventListener('click', () => saveOne(o, b));
      box.appendChild(b);
    });
  }

  // ---------- submit ----------
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = readForm();
    let first = null;
    const bad = (el, msg) => { el.classList.add('err'); if (msg) $(msg).classList.add('on'); first = first || el; };
    $('title').classList.remove('err'); $('m-title').classList.remove('on');
    if (!d.title) bad($('title'), 'm-title');
    photos.forEach((p, i) => { if (!p) bad($('p' + i), 'm-photo'); });
    if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); toast('Eksik alanları doldurun.'); return; }

    const btn = $('save'); btn.disabled = true; btn.textContent = 'Kaydediliyor…';
    try {
      const base = `Rapor_${slug(d.title)}_${stamp()}`;
      outputs = [
        { label: 'PDF kaydet', name: base + '.pdf', blob: await makePdf(d) },
        { label: 'Excel kaydet', name: base + '.xlsx', blob: makeXlsx(d) },
        { label: 'Fotoğraf 1 kaydet', name: `${base}_foto1.jpg`, blob: photos[0].blob, photo: true },
        { label: 'Fotoğraf 2 kaydet', name: `${base}_foto2.jpg`, blob: photos[1].blob, photo: true },
      ];
      renderFiles();
      $('ov').classList.add('on'); $('done').classList.add('on');
    } catch (err) {
      console.error(err); toast('Kaydedilemedi: ' + err.message);
    } finally { btn.disabled = false; btn.textContent = 'Kaydet'; }
  });
  $('title').addEventListener('input', () => { $('title').classList.remove('err'); $('m-title').classList.remove('on'); });

  // ---------- new report ----------
  $('again').addEventListener('click', () => {
    $('form').reset();
    [0, 1].forEach((i) => {
      if (photos[i]) URL.revokeObjectURL(photos[i].url);
      photos[i] = null;
      const el = $('p' + i);
      el.classList.remove('filled', 'err');
      el.innerHTML = `<span class="ic">+</span>Fotoğraf ${i + 1}`;
    });
    $('done').classList.remove('on'); $('ov').classList.remove('on');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
