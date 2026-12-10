    (() => {
      const STORAGE_KEY = 'noctapos_wa_outreach_v1';

      const BIZ_LABELS = {
        konter: 'Konter & BRILink',
        ritel: 'Warung / Ritel',
        fnb: 'F&B / Kedai',
        umum: 'Umum / Jasa'
      };

      const STAGE_LABELS = {
        awal: 'Penawaran Awal',
        followup: 'Follow-Up',
        aktivasi: 'Aktivasi & Referral'
      };

      const STATUS_LABELS = {
        sudah_dichat: 'Sudah Dichat',
        respon: 'Respon / Tanya-Tanya',
        trial: 'Lagi Trial 7 Hari',
        lunas: 'Lunas (Founding Member)',
        skip: 'Belum Minat / Skip'
      };

      const PKG_INFO = {
        starter: {
          name: 'Starter',
          monthly: 'Rp 39.200/bln',
          normalDaily: 'Rp 1.300-an/hari',
          promoDaily: 'Rp 650-an/hari',
          prefix: 'mulai'
        },
        pro: {
          name: 'Pro',
          monthly: 'Rp 63.200/bln',
          normalDaily: 'Rp 2.100-an/hari',
          promoDaily: 'Rp 1.000-an/hari',
          prefix: 'Paket Pro cuma'
        },
        ultimate: {
          name: 'Ultimate',
          monthly: 'Rp 103.200/bln',
          normalDaily: 'Rp 3.400-an/hari',
          promoDaily: 'Rp 1.700-an/hari',
          prefix: 'Paket Ultimate (Multi-Cabang) cuma'
        }
      };

      const state = {
        stage: 'awal',
        greeting: 'Bos',
        biz: 'konter',
        pkg: 'starter',
        manualEdited: false,
        editingId: null,
        filterStatus: 'all',
        search: '',
        prospects: []
      };

      // DOM Elements
      const el = {
        inputNama: document.getElementById('inputNama'),
        inputUsaha: document.getElementById('inputUsaha'),
        inputCatatan: document.getElementById('inputCatatan'),
        inputStatus: document.getElementById('inputStatus'),
        chkRahmatika: document.getElementById('chkRahmatika'),
        pkgGroup: document.getElementById('pkgGroup'),
        previewText: document.getElementById('previewText'),
        charCounter: document.getElementById('charCounter'),
        customEditBadge: document.getElementById('customEditBadge'),
        editBanner: document.getElementById('editBanner'),
        editBannerText: document.getElementById('editBannerText'),
        btnCancelEdit: document.getElementById('btnCancelEdit'),
        btnResetForm: document.getElementById('btnResetForm'),
        btnSyncTemplate: document.getElementById('btnSyncTemplate'),
        btnSendWA: document.getElementById('btnSendWA'),
        btnCopySave: document.getElementById('btnCopySave'),
        btnCopyOnly: document.getElementById('btnCopyOnly'),
        btnSaveOnly: document.getElementById('btnSaveOnly'),
        prospectList: document.getElementById('prospectList'),
        searchInput: document.getElementById('searchInput'),
        filterStatusSelect: document.getElementById('filterStatusSelect'),
        btnExportCSV: document.getElementById('btnExportCSV'),
        btnExportJSON: document.getElementById('btnExportJSON'),
        btnImportJSON: document.getElementById('btnImportJSON'),
        fileImport: document.getElementById('fileImport'),
        toast: document.getElementById('toast'),
        statAll: document.getElementById('statAll'),
        statChat: document.getElementById('statChat'),
        statRespon: document.getElementById('statRespon'),
        statTrial: document.getElementById('statTrial'),
        statLunas: document.getElementById('statLunas')
      };

      /* ---------- penyimpanan: Cloudflare D1 lewat /api/admin/prospects ---------- */
      const API = '/api/admin/prospects';
      let synced = new Map();           // id -> JSON yang sudah ada di server
      let queue = Promise.resolve();    // request dijalankan berurutan
      let pending = 0;

      async function api(url, opt = {}) {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...opt });
        const body = await res.json().catch(() => null);
        if (res.status === 401) throw new Error('Sesi login habis, muat ulang halaman.');
        if (!res.ok || body === null) throw new Error((body && body.error) || `Gagal (${res.status}).`);
        return body;
      }

      const upload = items => api(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(items)
      });

      function enqueue(task, label) {
        pending++;
        queue = queue.then(task)
          .catch(err => showToast(`${label}: ${err.message}`))
          .finally(() => { pending--; });
      }

      const isDirty = p => synced.get(p.id) !== JSON.stringify(p);
      const deletedIds = () => {
        const ids = new Set(state.prospects.map(p => p.id));
        return [...synced.keys()].filter(id => !ids.has(id));
      };

      // Pindahkan data lama di browser ini ke server (sekali saja, salinan lokal tidak dihapus)
      async function migrateLocal() {
        let items = [];
        try {
          if (localStorage.getItem(STORAGE_KEY + '_migrated')) return;
          items = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
        } catch (err) { return; }
        if (!Array.isArray(items)) return;
        items = items.filter(p => p && p.id);
        for (let i = 0; i < items.length; i += 500) await upload(items.slice(i, i + 500));
        try { localStorage.setItem(STORAGE_KEY + '_migrated', '1'); } catch (err) {}
      }

      function loadData() {
        enqueue(async () => {
          await migrateLocal();
          const server = await api(API);
          const removed = new Set(deletedIds());
          const local = state.prospects.filter(isDirty);
          const localIds = new Set(local.map(p => p.id));
          synced = new Map(server.map(p => [p.id, JSON.stringify(p)]));
          state.prospects = server.filter(p => !removed.has(p.id) && !localIds.has(p.id)).concat(local);
          renderTracker();
          if (local.length || removed.size) saveData();   // ulangi yang sebelumnya gagal
        }, 'Gagal memuat data');
      }

      function saveData() {
        enqueue(async () => {
          const changed = state.prospects.filter(isDirty);
          for (let i = 0; i < changed.length; i += 500) {
            const part = changed.slice(i, i + 500);
            const snapshot = part.map(p => [p.id, JSON.stringify(p)]);
            await upload(part);
            snapshot.forEach(([id, json]) => synced.set(id, json));
          }
          for (const id of deletedIds()) {
            await api(`${API}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
            synced.delete(id);
          }
        }, 'Belum tersimpan ke server');
      }

      window.addEventListener('beforeunload', e => {
        if (pending || state.prospects.some(isDirty) || deletedIds().length) {
          e.preventDefault();
          e.returnValue = '';
        }
      });

      // Muat data terbaru setiap tab WA Outreach dibuka (setelah login)
      document.querySelector('[data-tab="wa"]').addEventListener('click', loadData);

      let toastTimer = null;
      function showToast(msg) {
        el.toast.textContent = msg;
        el.toast.classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
      }

      function formatSapaan(greeting, nama) {
        const g = (greeting || '').trim();
        const n = (nama || '').trim();
        if (g && n) return `${g} ${n}`;
        if (g) return g;
        if (n) return n;
        return 'Bos';
      }

      function formatPanggilanRingkas(greeting, nama) {
        const g = (greeting || '').trim();
        const n = (nama || '').trim();
        if (g) return g;
        if (n) return n;
        return 'Bos';
      }

      function buildMessage() {
        const nama = el.inputNama.value.trim();
        const usaha = el.inputUsaha.value.trim();
        const sebutRahmatika = el.chkRahmatika.checked;
        const sapaanPenuh = formatSapaan(state.greeting, nama);
        const sapaanSingkat = formatPanggilanRingkas(state.greeting, nama);
        const pkg = PKG_INFO[state.pkg] || PKG_INFO.starter;

        const introAsal = sebutRahmatika
          ? 'aplikasi kasir yang biasa aku pakai harian di Rahmatika Cell'
          : 'aplikasi kasir & pembukuan yang aku pakai harian di 2 cabang tokoku';

        const introAsalUmum = sebutRahmatika
          ? 'aplikasi kasir & pembukuan yang aku pakai harian di Rahmatika Cell (2 cabang)'
          : 'aplikasi kasir & pembukuan yang aku pakai sendiri di 2 cabang tokoku';

        const hargaBaris = state.pkg === 'starter'
          ? `Ada *Trial Gratis 7 Hari* dulu. Kalau cocok, paketnya mulai ${pkg.monthly} (${pkg.normalDaily}). Khusus *Founding Member*, *bayar 1 bulan langsung dapat 2 bulan aktif* — jatuhnya cuma *${pkg.promoDaily}* 🔥`
          : `Ada *Trial Gratis 7 Hari* dulu. Kalau cocok, ${pkg.prefix} ${pkg.monthly} (${pkg.normalDaily}). Khusus *Founding Member*, *bayar 1 bulan langsung dapat 2 bulan aktif* — jatuhnya cuma *${pkg.promoDaily}* 🔥`;

        const targetTempat = usaha
          ? `*${usaha}*`
          : (state.biz === 'konter' ? 'konter' : state.biz === 'fnb' ? 'kedai' : state.biz === 'ritel' ? 'toko' : 'usahanya');

        const targetDiTempat = usaha ? `di *${usaha}*` : `di ${targetTempat}`;

        if (state.stage === 'awal') {
          if (state.biz === 'konter') {
            return [
              `Halo ${sapaanPenuh}, apa kabar? Semoga ${usaha ? `*${usaha}*` : 'konternya'} makin rame ya 🙏`,
              '',
              `Mau sharing sekalian nawarin nih, ${introAsal} sekarang udah aku buka buat umum, namanya *NoctaPOS*.`,
              '',
              `Pas banget buat konter & agen BRILink:`,
              `✅ Pisah kas laci, saldo BRILink, & QRIS biar anti selisih`,
              `✅ Tetap lancar transaksi meski internet mati (*Offline-First*)`,
              `✅ Scan barcode, SN/IMEI, buka/tutup kas, sampai saran kulakan AI`,
              `✅ Cetak struk thermal & kirim struk langsung via WA`,
              '',
              `Cek fiturnya di sini ya: https://noctapos.id/`,
              '',
              hargaBaris,
              '',
              `Kalau mau coba-coba santai dulu ${targetDiTempat} kabari aja ya, nanti aku bantu arahin sampai jalan!`
            ].join('\n');
          }

          if (state.biz === 'ritel') {
            return [
              `Halo ${sapaanPenuh}, sehat selalu ya 🙏 Semoga ${usaha ? `*${usaha}*` : 'tokonya'} makin lancar dan rame!`,
              '',
              `Izin info nih, ${introAsalUmum} sekarang udah aku buka buat umum, namanya *NoctaPOS*.`,
              '',
              `Praktis tinggal pakai HP/laptop, cocok banget buat warung atau toko ritel:`,
              `✅ Kasir cepat & *Offline-First* (sinyal mati tetap jalan)`,
              `✅ Cek stok barang, barcode, grosir, & saran kulakan pakai AI`,
              `✅ Buku kas, catatan hutang/kasbon, & laporan laba rugi otomatis`,
              `✅ Cetak struk thermal atau kirim struk langsung ke WA`,
              '',
              `Detail fiturnya bisa dicek di sini: https://noctapos.id/`,
              '',
              hargaBaris,
              '',
              `Kalau mau nyoba santai dulu ${targetDiTempat}, chat aku aja ya, nanti aku bantu sampai siap pakai!`
            ].join('\n');
          }

          if (state.biz === 'fnb') {
            return [
              `Halo ${sapaanPenuh}, apa kabar? Semoga ${usaha ? `*${usaha}*` : 'kedainya'} makin laris terus ya 🙏`,
              '',
              `Mau info santai nih, ${introAsalUmum} sekarang udah aku buka untuk umum, namanya *NoctaPOS*.`,
              '',
              `Udah ada mode khusus F&B / kedai juga, tinggal pakai HP/laptop:`,
              `✅ Kasir cepat & *Offline-First* (Wi-Fi/sinyal mati tetap lancar order)`,
              `✅ Support menu non-stok & kalkulator HPP resep biar margin aman`,
              `✅ Pisah kas laci vs QRIS/transfer, buku kas, & laporan laba rugi otomatis`,
              `✅ Cetak struk thermal & kirim struk langsung via WA`,
              '',
              `Cek detail fiturnya di sini ya: https://noctapos.id/`,
              '',
              hargaBaris,
              '',
              `Kalau tertarik tes dulu ${targetDiTempat}, kabari aku aja ya, nanti aku bantu setup!`
            ].join('\n');
          }

          // umum
          return [
            `Halo ${sapaanPenuh}, sehat selalu ya 🙏 Semoga ${usaha ? `*${usaha}*` : 'usahanya'} makin berkembang terus!`,
            '',
            `Izin info santai nih, ${introAsalUmum} sekarang udah aku buka buat umum, namanya *NoctaPOS*.`,
            '',
            `Praktis tinggal pakai HP/laptop tanpa ribet:`,
            `✅ Kasir cepat & *Offline-First* (internet mati tetap lancar)`,
            `✅ Pisah kas tunai/transfer, buku hutang, & laporan laba rugi otomatis`,
            `✅ Absensi karyawan (GPS+wajah), slip gaji, & rekomendasi stok AI`,
            `✅ Cetak struk thermal atau kirim nota langsung ke WA pelanggan`,
            '',
            `Bisa intip fiturnya dulu di sini: https://noctapos.id/`,
            '',
            hargaBaris,
            '',
            `Kalau mau coba dulu ${targetDiTempat}, kabari aja ya, nanti aku bantu sampai beres!`
          ].join('\n');
        }

        if (state.stage === 'followup') {
          return [
            `Halo ${sapaanPenuh}, gimana kabarnya? Semoga ${usaha ? `*${usaha}*` : 'usahanya'} lancar terus ya 🙏`,
            '',
            `Cuma mau follow up santai soal *NoctaPOS* kemarin nih. Kalau ${sapaanSingkat} sempat mau nyoba-nyoba *Trial Gratis 7 Hari*-nya atau ada yang mau ditanyain soal fitur ${BIZ_LABELS[state.biz]}, kabari aku aja ya.`,
            '',
            `Promo *Founding Member* (bayar 1 bulan dapat 2 bulan aktif — jatuhnya cuma *${pkg.promoDaily}*) masih aku simpenin kuotanya buat kenalan awal 🔥`,
            '',
            `Linknya di sini kalau mau lihat lagi: https://noctapos.id/`,
            `Santai aja ya ${sapaanSingkat}, kalau butuh aku bantu setup tinggal balas chat ini!`
          ].join('\n');
        }

        // aktivasi
        return [
          `Siap ${sapaanPenuh}, pembayaran *NoctaPOS* untuk ${targetTempat} udah masuk ya ✅`,
          '',
          `Sesuai promo *Founding Member*, bonus *+30 hari* udah langsung aku tambahkan ke akunnya, jadi sekarang aktif *2 bulan penuh*. Makasih banyak udah jadi pengguna awal ya 🙏 Kalau pas dipakai harian ada kendala atau butuh bantuan, langsung chat aku aja.`,
          '',
          `Oh iya info santai aja — kalau nanti ada teman sesama pemilik usaha yang ikut langganan dari rekomendasi ${sapaanSingkat}, tinggal sebut nama ${targetTempat} ke aku ya. Tiap teman aktif langganan, masa aktif tokomu langsung dapat tambahan bonus hari gratis lagi 😉`
        ].join('\n');
      }

      function renderPreview(force = false) {
        el.pkgGroup.style.display = state.stage === 'aktivasi' ? 'none' : 'block';
        if (!state.manualEdited || force) {
          el.previewText.value = buildMessage();
          state.manualEdited = false;
          el.customEditBadge.style.display = 'none';
        }
        updateCharCount();
      }

      function updateCharCount() {
        const len = el.previewText.value.length;
        const lines = el.previewText.value.split('\n').length;
        el.charCounter.textContent = `${len} karakter • ${lines} baris`;
      }

      function setActiveChip(containerSelector, attr, value) {
        document.querySelectorAll(`${containerSelector} [${attr}]`).forEach(btn => {
          btn.classList.toggle('active', btn.getAttribute(attr) === value);
        });
      }

      function formatDateShort(ts) {
        try {
          return new Date(ts).toLocaleString('id-ID', {
            day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
          });
        } catch (e) {
          return '-';
        }
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function saveOrUpdateProspect(defaultStatusOverride = null) {
        const nama = el.inputNama.value.trim();
        const usaha = el.inputUsaha.value.trim();
        const catatan = el.inputCatatan.value.trim();
        const status = defaultStatusOverride || el.inputStatus.value || 'sudah_dichat';
        const now = Date.now();

        if (!nama && !usaha) {
          showToast('Isi minimal Nama Kontak atau Nama Usaha agar tersimpan di tracker.');
          return null;
        }

        if (state.editingId) {
          const idx = state.prospects.findIndex(p => p.id === state.editingId);
          if (idx !== -1) {
            state.prospects[idx] = {
              ...state.prospects[idx],
              greeting: state.greeting,
              nama,
              usaha,
              biz: state.biz,
              pkg: state.pkg,
              stage: state.stage,
              catatan,
              status,
              sebutRahmatika: el.chkRahmatika.checked,
              updatedAt: now
            };
            saveData();
            clearEditMode();
            renderTracker();
            return state.prospects[idx];
          }
        }

        // Cek apakah nama + usaha yang sama persis sudah ada (update daripada duplikat)
        const existingIdx = state.prospects.findIndex(p =>
          (p.nama || '').toLowerCase() === nama.toLowerCase() &&
          (p.usaha || '').toLowerCase() === usaha.toLowerCase()
        );

        if (existingIdx !== -1) {
          state.prospects[existingIdx] = {
            ...state.prospects[existingIdx],
            greeting: state.greeting,
            biz: state.biz,
            pkg: state.pkg,
            stage: state.stage,
            catatan: catatan || state.prospects[existingIdx].catatan,
            status,
            sebutRahmatika: el.chkRahmatika.checked,
            updatedAt: now
          };
          saveData();
          renderTracker();
          return state.prospects[existingIdx];
        }

        const item = {
          id: 'p_' + now + '_' + Math.random().toString(36).slice(2, 6),
          greeting: state.greeting,
          nama,
          usaha,
          biz: state.biz,
          pkg: state.pkg,
          stage: state.stage,
          catatan,
          status,
          sebutRahmatika: el.chkRahmatika.checked,
          createdAt: now,
          updatedAt: now
        };

        state.prospects.unshift(item);
        saveData();
        renderTracker();
        return item;
      }

      async function copyTextToClipboard(text) {
        if (navigator.clipboard && window.isSecureContext) {
          try {
            await navigator.clipboard.writeText(text);
            return true;
          } catch (e) {}
        }
        const temp = document.createElement('textarea');
        temp.value = text;
        temp.style.position = 'fixed';
        temp.style.left = '-9999px';
        document.body.appendChild(temp);
        temp.select();
        let ok = false;
        try {
          ok = document.execCommand('copy');
        } catch (e) {}
        document.body.removeChild(temp);
        return ok;
      }

      function clearEditMode() {
        state.editingId = null;
        el.editBanner.classList.remove('show');
      }

      function resetForm() {
        clearEditMode();
        el.inputNama.value = '';
        el.inputUsaha.value = '';
        el.inputCatatan.value = '';
        el.inputStatus.value = 'sudah_dichat';
        state.stage = 'awal';
        state.greeting = 'Bos';
        state.biz = 'konter';
        state.pkg = 'starter';
        state.manualEdited = false;
        el.chkRahmatika.checked = true;

        setActiveChip('.stage-tabs', 'data-stage', state.stage);
        setActiveChip('#greetingChips', 'data-greeting', state.greeting);
        setActiveChip('#bizGrid', 'data-biz', state.biz);
        setActiveChip('#pkgGrid', 'data-pkg', state.pkg);

        renderPreview(true);
        el.inputNama.focus();
      }

      function loadProspectToForm(id, targetStage = null) {
        const item = state.prospects.find(p => p.id === id);
        if (!item) return;

        state.editingId = item.id;
        state.greeting = item.greeting !== undefined ? item.greeting : 'Bos';
        state.biz = item.biz || 'konter';
        state.pkg = item.pkg || 'starter';
        state.stage = targetStage || item.stage || 'awal';
        state.manualEdited = false;

        el.inputNama.value = item.nama || '';
        el.inputUsaha.value = item.usaha || '';
        el.inputCatatan.value = item.catatan || '';
        el.inputStatus.value = targetStage === 'aktivasi' ? 'lunas' : (item.status || 'sudah_dichat');
        el.chkRahmatika.checked = item.sebutRahmatika !== false;

        setActiveChip('.stage-tabs', 'data-stage', state.stage);
        setActiveChip('#greetingChips', 'data-greeting', state.greeting);
        setActiveChip('#bizGrid', 'data-biz', state.biz);
        setActiveChip('#pkgGrid', 'data-pkg', state.pkg);

        const label = [item.nama, item.usaha].filter(Boolean).join(' — ');
        el.editBannerText.textContent = `Mode ${STAGE_LABELS[state.stage]}: ${label}`;
        el.editBanner.classList.add('show');

        renderPreview(true);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        showToast(`Data ${label} dimuat ke form.`);
      }

      function renderStats() {
        const all = state.prospects;
        el.statAll.textContent = all.length;
        el.statChat.textContent = all.filter(p => p.status === 'sudah_dichat').length;
        el.statRespon.textContent = all.filter(p => p.status === 'respon').length;
        el.statTrial.textContent = all.filter(p => p.status === 'trial').length;
        el.statLunas.textContent = all.filter(p => p.status === 'lunas').length;

        document.querySelectorAll('#statsGrid .stat-box').forEach(box => {
          box.classList.toggle('active', box.getAttribute('data-filter') === state.filterStatus);
        });
        el.filterStatusSelect.value = state.filterStatus;
      }

      function renderTracker() {
        renderStats();
        const q = state.search.trim().toLowerCase();

        const filtered = state.prospects
          .filter(p => state.filterStatus === 'all' || p.status === state.filterStatus)
          .filter(p => {
            if (!q) return true;
            const hay = [
              p.nama, p.usaha, p.catatan,
              BIZ_LABELS[p.biz], PKG_INFO[p.pkg]?.name, STATUS_LABELS[p.status]
            ].join(' ').toLowerCase();
            return hay.includes(q);
          })
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

        if (filtered.length === 0) {
          el.prospectList.innerHTML = `
            <div class="empty-state">
              ${state.prospects.length === 0
                ? 'Belum ada prospek tersimpan. Isi Nama / Usaha di atas lalu klik <strong>Kirim &amp; Pilih Kontak di WA</strong> atau <strong>Copy Teks &amp; Simpan</strong>.'
                : 'Tidak ada prospek yang cocok dengan filter / pencarian saat ini.'}
            </div>`;
          return;
        }

        el.prospectList.innerHTML = filtered.map(p => {
          const displayTitle = p.nama
            ? `${p.greeting ? p.greeting + ' ' : ''}${p.nama}${p.usaha ? ' — ' + p.usaha : ''}`
            : (p.usaha || 'Tanpa Nama');
          const bizLabel = BIZ_LABELS[p.biz] || p.biz;
          const pkgName = PKG_INFO[p.pkg]?.name || 'Starter';
          const stageLabel = STAGE_LABELS[p.stage] || 'Penawaran Awal';
          const statusClass = `status-${p.status || 'sudah_dichat'}`;

          const statusOptions = Object.entries(STATUS_LABELS).map(([val, label]) =>
            `<option value="${val}" ${p.status === val ? 'selected' : ''}>${label}</option>`
          ).join('');

          return `
            <div class="prospect-item" data-id="${escapeHtml(p.id)}">
              <div class="prospect-main">
                <div class="prospect-name-row">
                  <span class="prospect-name">${escapeHtml(displayTitle)}</span>
                  <span class="badge badge-biz">${escapeHtml(bizLabel)}</span>
                  <span class="badge badge-pkg">${escapeHtml(pkgName)}</span>
                </div>
                <div class="prospect-meta">
                  <span>Tahap terakhir: <strong>${escapeHtml(stageLabel)}</strong></span>
                  <span>•</span>
                  <span>Update: ${escapeHtml(formatDateShort(p.updatedAt || p.createdAt))}</span>
                </div>
                ${p.catatan ? `<div class="prospect-note">Catatan: ${escapeHtml(p.catatan)}</div>` : ''}
              </div>
              <div>
                <select class="status-select ${statusClass}" data-action="change-status" data-id="${escapeHtml(p.id)}" aria-label="Ubah status prospek">
                  ${statusOptions}
                </select>
              </div>
              <div class="item-actions">
                <button type="button" class="btn-mini" data-action="followup" data-id="${escapeHtml(p.id)}">Follow-Up</button>
                <button type="button" class="btn-mini" data-action="aktivasi" data-id="${escapeHtml(p.id)}">Aktivasi</button>
                <button type="button" class="btn-mini" data-action="edit" data-id="${escapeHtml(p.id)}">Edit</button>
                <button type="button" class="btn-mini danger" data-action="delete" data-id="${escapeHtml(p.id)}">Hapus</button>
              </div>
            </div>
          `;
        }).join('');
      }

      // Event Bindings
      document.querySelectorAll('.stage-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          state.stage = btn.getAttribute('data-stage');
          setActiveChip('.stage-tabs', 'data-stage', state.stage);
          if (state.stage === 'aktivasi') {
            el.inputStatus.value = 'lunas';
          }
          state.manualEdited = false;
          renderPreview(true);
        });
      });

      document.querySelectorAll('#greetingChips .chip').forEach(btn => {
        btn.addEventListener('click', () => {
          state.greeting = btn.getAttribute('data-greeting');
          setActiveChip('#greetingChips', 'data-greeting', state.greeting);
          renderPreview();
        });
      });

      document.querySelectorAll('#bizGrid .select-card').forEach(btn => {
        btn.addEventListener('click', () => {
          state.biz = btn.getAttribute('data-biz');
          setActiveChip('#bizGrid', 'data-biz', state.biz);
          renderPreview();
        });
      });

      document.querySelectorAll('#pkgGrid .select-card').forEach(btn => {
        btn.addEventListener('click', () => {
          state.pkg = btn.getAttribute('data-pkg');
          setActiveChip('#pkgGrid', 'data-pkg', state.pkg);
          renderPreview();
        });
      });

      [el.inputNama, el.inputUsaha].forEach(inp => {
        inp.addEventListener('input', () => renderPreview());
      });

      el.chkRahmatika.addEventListener('change', () => renderPreview());

      el.previewText.addEventListener('input', () => {
        state.manualEdited = true;
        el.customEditBadge.style.display = 'inline';
        updateCharCount();
      });

      el.btnSyncTemplate.addEventListener('click', () => {
        state.manualEdited = false;
        renderPreview(true);
        showToast('Pesan dikembalikan sesuai template.');
      });

      el.btnResetForm.addEventListener('click', () => {
        resetForm();
        showToast('Form dibersihkan.');
      });

      el.btnCancelEdit.addEventListener('click', () => {
        clearEditMode();
        showToast('Mode update dibatalkan.');
      });

      el.btnSendWA.addEventListener('click', () => {
        const text = el.previewText.value.trim();
        if (!text) {
          showToast('Pesan masih kosong.');
          return;
        }
        const saved = (el.inputNama.value.trim() || el.inputUsaha.value.trim())
          ? saveOrUpdateProspect()
          : null;

        const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
        window.open(waUrl, '_blank', 'noopener,noreferrer');
        showToast(saved ? 'Data disimpan & WhatsApp dibuka (tinggal pilih kontak)!' : 'WhatsApp dibuka (isi Nama/Usaha jika ingin tersimpan).');
      });

      el.btnCopySave.addEventListener('click', async () => {
        const text = el.previewText.value.trim();
        if (!text) return;
        const copied = await copyTextToClipboard(text);
        const saved = saveOrUpdateProspect();
        if (copied && saved) {
          showToast('Teks disalin & prospek tersimpan di tracker!');
        } else if (copied) {
          showToast('Teks berhasil disalin!');
        }
      });

      el.btnCopyOnly.addEventListener('click', async () => {
        const text = el.previewText.value.trim();
        if (!text) return;
        const ok = await copyTextToClipboard(text);
        showToast(ok ? 'Teks berhasil disalin ke clipboard!' : 'Gagal menyalin otomatis, blok manual ya.');
      });

      el.btnSaveOnly.addEventListener('click', () => {
        const saved = saveOrUpdateProspect();
        if (saved) showToast('Prospek berhasil disimpan ke tracker!');
      });

      // Tracker filters & actions
      document.querySelectorAll('#statsGrid .stat-box').forEach(box => {
        box.addEventListener('click', () => {
          state.filterStatus = box.getAttribute('data-filter');
          renderTracker();
        });
      });

      el.filterStatusSelect.addEventListener('change', () => {
        state.filterStatus = el.filterStatusSelect.value;
        renderTracker();
      });

      el.searchInput.addEventListener('input', () => {
        state.search = el.searchInput.value;
        renderTracker();
      });

      el.prospectList.addEventListener('change', (e) => {
        const target = e.target;
        if (target.getAttribute('data-action') === 'change-status') {
          const id = target.getAttribute('data-id');
          const idx = state.prospects.findIndex(p => p.id === id);
          if (idx !== -1) {
            state.prospects[idx].status = target.value;
            state.prospects[idx].updatedAt = Date.now();
            saveData();
            renderTracker();
            showToast(`Status diubah ke "${STATUS_LABELS[target.value]}".`);
          }
        }
      });

      el.prospectList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-action');
        const id = btn.getAttribute('data-id');
        if (action === 'followup') loadProspectToForm(id, 'followup');
        else if (action === 'aktivasi') loadProspectToForm(id, 'aktivasi');
        else if (action === 'edit') loadProspectToForm(id, null);
        else if (action === 'delete') {
          const item = state.prospects.find(p => p.id === id);
          const label = item ? ([item.nama, item.usaha].filter(Boolean).join(' - ') || 'prospek ini') : 'prospek ini';
          if (confirm(`Hapus data ${label} dari tracker?`)) {
            state.prospects = state.prospects.filter(p => p.id !== id);
            if (state.editingId === id) clearEditMode();
            saveData();
            renderTracker();
            showToast('Prospek dihapus.');
          }
        }
      });

      // Export CSV
      el.btnExportCSV.addEventListener('click', () => {
        if (state.prospects.length === 0) {
          showToast('Belum ada data untuk di-export.');
          return;
        }
        const headers = ['Sapaan', 'Nama', 'Usaha', 'Jenis Bisnis', 'Paket', 'Tahap Terakhir', 'Status', 'Catatan', 'Update Terakhir'];
        const csvCell = v => `"${String(v || '').replace(/"/g, '""')}"`;
        const rows = state.prospects.map(p => [
          p.greeting || '',
          p.nama || '',
          p.usaha || '',
          BIZ_LABELS[p.biz] || p.biz,
          PKG_INFO[p.pkg]?.name || p.pkg,
          STAGE_LABELS[p.stage] || p.stage,
          STATUS_LABELS[p.status] || p.status,
          p.catatan || '',
          new Date(p.updatedAt || p.createdAt).toLocaleString('id-ID')
        ].map(csvCell).join(','));

        const csvContent = '\uFEFF' + [headers.map(csvCell).join(','), ...rows].join('\n');
        downloadFile(csvContent, `noctapos-prospek-${todayStr()}.csv`, 'text/csv;charset=utf-8;');
        showToast('File CSV berhasil diunduh!');
      });

      // Backup JSON
      el.btnExportJSON.addEventListener('click', () => {
        if (state.prospects.length === 0) {
          showToast('Belum ada data untuk di-backup.');
          return;
        }
        const json = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), prospects: state.prospects }, null, 2);
        downloadFile(json, `noctapos-prospek-backup-${todayStr()}.json`, 'application/json');
        showToast('Backup JSON berhasil diunduh!');
      });

      // Import JSON
      el.btnImportJSON.addEventListener('click', () => el.fileImport.click());
      el.fileImport.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(reader.result);
            const incoming = Array.isArray(parsed) ? parsed : parsed.prospects;
            if (!Array.isArray(incoming)) throw new Error('Format tidak valid');
            const existingIds = new Set(state.prospects.map(p => p.id));
            let added = 0;
            incoming.forEach(item => {
              if (item && (item.nama || item.usaha) && !existingIds.has(item.id)) {
                state.prospects.push(item);
                added++;
              }
            });
            saveData();
            renderTracker();
            showToast(`Import selesai: ${added} prospek baru ditambahkan.`);
          } catch (err) {
            showToast('File backup JSON tidak valid.');
          }
          el.fileImport.value = '';
        };
        reader.readAsText(file);
      });

      function todayStr() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      }

      function downloadFile(content, filename, mime) {
        const blob = new Blob([content], { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }

      // Init
      renderPreview(true);
      renderTracker();
    })();
