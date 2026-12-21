const eliteLogo='/elite-logo.png';
import { badge,btn,days,memberStudy,empty,formatDate,h,icon,initials,reports,roster,shortTime,tags } from './ui.js';
import { memberGrade,orderedMembers } from './member-order.js';
import { metricCards,operationsBoard,quickNav,recentActivity,reviewQueue } from './operations-view.js';

export const pages=[
  ['beranda','Beranda','house'],['dashboard','Dashboard','layout-dashboard'],['absensi','Absensi Anggota','fingerprint'],
  ['piket','Jadwal Piket','calendar-days'],['absensipiket','Absensi Piket','calendar-days'],['dokumentasi','Dokumentasi Foto','camera'],['admin','Panel Admin','shield-check'],
];
export const availablePages=user=>pages.filter(([route])=>user?.role==='admin'||(user?.member_id||user?.owner_demo? !['admin','dashboard'].includes(route):['beranda','dokumentasi'].includes(route)));
const logo=()=>'<img class="elite-wordmark" src="'+eliteLogo+'" width="540" height="180" alt="ELITE — Electronic Innovation Center">';
const link=(slug,label,glyph,current)=>'<a href="#/'+slug+'" '+(slug===current?'aria-current="page"':'')+'>'+icon(glyph,18)+'<span>'+label+'</span>'+(slug===current?'<i></i>':'')+'</a>';
function portalFooter(user) {
  if(user) return `<footer class="member-colophon"><a href="#/beranda" aria-label="Beranda ELITE">${logo()}</a><span>Robotik SMKN 2 Surabaya</span><nav aria-label="Kontak organisasi"><a href="https://elite-rho.vercel.app/">Profil ELITE</a><a href="https://www.instagram.com/official_elite10/">Instagram</a><a href="mailto:elitedrive10@gmail.com">Kontak</a></nav></footer>`;
  return `<footer class="club-footer"><div class="footer-grid"><section><a class="footer-brand" href="#/beranda">${logo()}</a><p>Electronic Innovation Center (ELITE) adalah ekstrakurikuler robotik SMKN 2 Surabaya. Di sini, siswa belajar merancang, merakit, dan menguji robot bersama.</p></section>
    <nav aria-label="Navigasi footer"><h2>Navigasi</h2>${user?'':'<a href="#akun">Akun anggota</a><a href="#kegiatan">Kegiatan ELITE</a>'}${(user?availablePages(user):[]).map(([route,title])=>`<a href="#/${route}">${title}</a>`).join('')}</nav>
    <section><h2>Temui kami</h2><address>Jl. Tentara Genie Pelajar No. 26, Petemon, Kecamatan Sawahan, Kota Surabaya, Jawa Timur 60252</address><a class="contact-link" href="https://www.google.com/maps/search/?api=1&amp;query=SMKN+2+Surabaya+Jl.+Tentara+Genie+Pelajar+No.+26" target="_blank" rel="noopener">Buka Google Maps ${icon('arrow-up-right',15)}</a></section>
    <section><h2>Hubungi ELITE</h2><a class="footer-social" href="mailto:elitedrive10@gmail.com">${icon('mail',17)} elitedrive10@gmail.com</a><a class="footer-social" href="https://www.instagram.com/official_elite10/" target="_blank" rel="noopener">${icon('camera',17)} @official_elite10</a></section></div>
    <div class="footer-base">© Electronic Innovation Center <span>SMKN 2 Surabaya</span></div></footer>`;
}
export function shell(user,demo,current) {
  const label=pages.find(x=>x[0]===current)[1];
  return `<div class="layout">
    <aside class="sidebar" id="sidebar"><a class="brand" href="#/beranda" aria-label="ELITE Beranda">${logo()}</a>
      <p class="nav-caption mono">RUANG KERJA</p>
      <nav aria-label="Navigasi utama">${availablePages(user).filter(([key])=>key!=='admin').map(x=>link(...x,current)).join('')}</nav>
      ${user.role==='admin'?'<p class="nav-caption mono manage">MANAJEMEN</p><nav aria-label="Manajemen">'+link(...pages.at(-1),current)+'</nav>':''}
    </aside>
    <div class="workspace"><header class="topbar">
      <button class="menu icon-button" aria-controls="sidebar" aria-expanded="false" data-action="menu" aria-label="Buka menu">${icon('menu')}</button>
      <a class="mobile-brand" href="#/beranda" aria-label="ELITE Beranda">${logo()}</a><div class="crumb"><span>Ruang kerja</span>${icon('chevron-right',14)}<strong>${label}</strong></div>
      <div class="top-right"><button class="search-trigger" type="button" data-action="command" aria-label="Cari halaman">${icon('search',17)}<span>Cari halaman</span></button>
      ${user.owner_demo?btn(user.role==='viewer'?'Ke Admin':'Ke Pelihat','demoRole:'+(user.role==='viewer'?'admin':'viewer'),'outline demo-switch','users'):''}<details class="account"><summary><span class="profile-avatar">${h(initials(user.name||user.username))}</span><span class="account-text"><strong>${h(user.name||user.username)}</strong><small>${user.super_admin?'Super Admin':user.role==='admin'?'Admin':user.member_id?'Anggota':'Pengunjung'}</small></span>${icon('chevron-down',15)}</summary><div class="account-menu"><span>${h(user.username)}</span>${user.owner_demo?btn(user.role==='viewer'?'Lihat sebagai Admin':'Lihat sebagai Pelihat','demoRole:'+(user.role==='viewer'?'admin':'viewer'),'outline','users'):''}${user.owner_demo?'':btn('Ubah kata sandi','changePassword','outline')}${btn('Keluar','logout','outline','log-out')}</div></details></div>
    </header><main id="main" tabindex="-1" class="content"></main>${portalFooter(user)}</div></div>`;
}

const programs=[
  ['calendar-days','Jadwal piket','Lihat pembagian tugas dan giliran piket.'],
  ['clipboard-check','Kehadiran','Telusuri status dan catatan presensi tiap pertemuan.'],
  ['camera','Dokumentasi','Temukan foto kegiatan dan perkembangan proyek anggota.']
];
function programCards(){
  return '<section class="field-guide" id="kegiatan"><h2>Kegiatan ELITE</h2><div class="guide-grid">'+programs.map(([glyph,title,copy])=>'<article>'+icon(glyph,24)+'<h3>'+title+'</h3><p>'+copy+'</p></article>').join('')+'</div></section><section class="week-board"><h2>Pekan di ELITE</h2><div class="week-grid">'+[...days,'Sabtu'].map((d,i)=>'<div><strong>'+d+'</strong><small>'+(i===5?'Absensi ekskul':'Piket')+'</small></div>').join('')+'</div></section>';
}
const backgroundVideo='<video class="club-film" autoplay muted loop playsinline preload="metadata" poster="/elite-bersama.webp" aria-hidden="true" tabindex="-1"><source src="/kegiatan.mp4" type="video/mp4"></video>';
export function login(demo,mode='signin',approval=false,initial=false) {
  const signup=mode==='signup', reset=mode==='reset', owner=mode==='demo-signin';
  return `<main class="public-site" id="main" tabindex="-1"><header class="public-nav"><a href="#main" aria-label="ELITE">${logo()}</a><button class="btn outline" data-action="authMode:signin">Masuk</button></header>
  <div class="public-body"><div class="public-grid"><section class="club-hero public-hero club-media">${backgroundVideo}<div class="club-intro"><p class="club-kicker"><i></i> Robotik SMKN 2 Surabaya</p><h1>Electronic<br>Innovation<br><em>Center.</em></h1><p class="club-lede">Dari meja rakit sampai uji coba, ini ruang kegiatan anggota robotik SMKN 2 Surabaya.</p></div></section>
  <section class="auth-panel" id="akun"><div class="auth-tabs">${['signup','signin'].map((m,i)=>'<button type="button" aria-pressed="'+(m===mode)+'" data-action="authMode:'+m+'">'+['Daftar','Masuk'][i]+'</button>').join('')}</div>
  <h2>${signup?'Daftar':reset?'Pulihkan akun':owner?'Masuk ke demo':'Masuk ke ELITE'}</h2><p>${signup?''+(approval?'Daftarkan akunmu. Akun aktif setelah disetujui admin.':'Daftarkan akunmu. Setelah mendaftar, kamu bisa langsung masuk.')+'':reset?'Masukkan kode pemulihan yang kamu simpan saat mendaftar. Jika hilang, hubungi admin ELITE.':owner?'Gunakan kredensial demo pemilik. Perubahan anggota contoh tersimpan di browser ini.':'Gunakan username dan kata sandi yang sudah terdaftar.'}</p>
  <form id="account-form" method="post" data-mode="${mode}">${signup?'<label>Nama lengkap<input name="name" autocomplete="name" required minlength="2" maxlength="120"></label>':''}
  <label>Username<input type="text" name="username" autocomplete="username" required minlength="3" maxlength="40"></label>
  ${reset?'<label>Kode pemulihan<input name="code" autocomplete="off" required maxlength="100"></label>':''}<label>${reset?'Kata sandi baru':'Kata sandi'}<input type="password" name="password" autocomplete="${signup||reset?'new-password':'current-password'}" required minlength="${signup||reset?8:1}" maxlength="128"></label>
  ${signup||reset?'<small>Gunakan minimal 8 karakter.</small>':''}<p role="status" class="auth-message"></p><button type="submit" class="btn primary" ${initial?'disabled':''}>${signup?'Daftar akun':reset?'Simpan kata sandi baru':'Masuk'} ${icon('arrow-right',16)}</button></form>
  ${mode==='signin'?btn('Lupa kata sandi?','authMode:reset','outline'):''}${!owner?btn('Masuk ke demo','authMode:demo-signin','outline'):''}</section></div>${programCards()}</div></main>${portalFooter(null)}`;
}
const section=(title,subtitle,action='')=>`<div class="section-head"><div><h2>${title}</h2><p>${subtitle}</p></div>${action?'<div class="page-actions">'+action+'</div>':''}</div>`;
const heading=(label,title,subtitle,action='')=>`<div class="page-head"><div><p class="eyebrow"><i></i> ${label}</p><h1>${title}</h1><p>${subtitle}</p></div>${action?'<div class="page-actions">'+action+'</div>':''}</div>`;
const more=(label,slug)=>`<a class="ops-link" href="#/${slug}">${label} ${icon('chevron-right',16)}</a>`;

export function home(o,admin,user,swaps) {
  const destination=admin?'dashboard':user.member_id?'absensipiket':'dokumentasi';
  const action=admin?'Buka dashboard':user.member_id?'Absensi piket':'Dokumentasi foto';
  return `<section class="club-hero club-media">${backgroundVideo}
    <div class="club-intro"><p class="club-kicker"><i></i> Robotik SMKN 2 Surabaya</p><h1>Electronic<br>Innovation <em>Center.</em></h1><p class="club-lede">Ruang anggota ELITE untuk mengikuti kegiatan, melihat jadwal piket, dan melihat dokumentasi anggota.</p><a class="btn primary" href="#/${destination}">${icon(admin?'layout-dashboard':user.member_id?'calendar-days':'camera',17)} ${action}</a></div>
    <div class="club-dateline">${icon('calendar-days',16)} ${formatDate(o.today,true)}</div></section>
    ${swaps?.requests.length?swapPanel({...swaps,requests:swaps.requests.filter((r,i)=>i<3||r.state.startsWith('pending'))},admin,true):''}
    ${admin||user.member_id?'<section class="home-section club-directory"><h2>Jelajahi portal</h2>'+quickNav(admin)+'</section>':section('Dokumentasi terbaru','')+reports(o.reports,false)}
    ${programCards()}
    ${admin||user.member_id?`<section class="home-duty"><div class="section-head"><h2>Piket hari ini</h2>${more('Lihat jadwal','piket')}</div>${roster(o.picket||[])}</section>`:''}`;
}
const deviceResults={
  read_only:['Berhasil','Sidik jari terbaca · presensi sedang ditutup'],
  unrecognized:['Gagal','Sidik jari tidak dikenali'],
  poor_image:['Gagal','Gambar sidik jari kurang jelas'],
  sensor_error:['Gagal','Sensor gagal membaca sidik jari'],
  unknown:['Gagal','Slot belum ditautkan ke anggota aktif'],
  not_scheduled:['Ditolak','Anggota tidak terjadwal piket hari ini'],
  closed:['Ditolak','Presensi tutup pada Minggu WIB'],
  IN:['Berhasil','Jam masuk tercatat'],
  OUT:['Berhasil','Jam pulang tercatat'],
  DUPLICATE:['Diabaikan','Scan berulang dalam 90 detik'],
  UNCHANGED:['Diabaikan','Catatan presensi sudah ada'],
};
const deviceTime=new Intl.DateTimeFormat('id-ID',{
  timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'medium',
});
export function devicePanel(device,historyOpen=false){
  if(!device)return '<section class="panel device-console" id="device-status"><h2>Monitor Perangkat</h2><p data-device-state>Perangkat belum terdaftar.</p></section>';
  const events=(device.events||[]).map(event=>{
    const [level,message]=event.type==='IN'&&event.mode==='piket'
      ?['Berhasil','Kehadiran piket tercatat']
      :deviceResults[event.status==='success'?event.type:event.status]||['Info','Peristiwa perangkat diterima'];
    const subject=[event.name,event.fingerprint_id&&'Slot '+event.fingerprint_id].filter(Boolean).join(' · ');
    return `<li class="device-event"><time class="mono" datetime="${h(event.created_at)}">${h(deviceTime.format(new Date(event.created_at)))} WIB</time>
      <span class="device-event-level" data-level="${level}">${level}</span>
      <span><strong>${h(message)}</strong>${subject?'<small>'+h(subject)+'</small>':''}</span></li>`;
  });
  const sensor=!device.online
    ?(device.last_seen?'Koneksi terputus':'Menunggu koneksi pertama')
    :device.sensor_ready===true?'Fingerprint terhubung'
    :device.sensor_ready===false?'Sensor gagal terhubung':'Status sensor belum dilaporkan';
  const level=!device.online||device.sensor_ready===false?'Gagal':device.sensor_ready===true?'Berhasil':'Info';
  return `<section class="panel device-console" id="device-status">
    <div class="ops-panel-head"><h2>Monitor Perangkat</h2>${badge(device.online?'Online':'Offline')}</div>
    <dl class="device-facts"><div><dt>Perangkat</dt><dd class="mono">${h(device.id)}</dd></div>
    <div><dt>Sensor fingerprint</dt><dd class="device-event-level" data-device-state data-level="${level}">${sensor}</dd></div>
    <div><dt>Heartbeat terakhir</dt><dd>${device.last_seen?h(deviceTime.format(new Date(device.last_seen)))+' WIB':'Belum pernah'}</dd></div></dl>
    <h3>Pemindaian terakhir</h3>
    ${events.length?'<ul class="device-events">'+events[0]+'</ul>'+ (events.length>1?'<details class="device-history" '+(historyOpen?'open':'')+'><summary>Lihat riwayat ('+(events.length-1)+')</summary><ul class="device-events">'+events.slice(1).join('')+'</ul></details>':''):empty('Website belum menerima hasil pemindaian.')}
  </section>`;
}
export function saturdayScanPanel(session){
  if(!session) return '';
  const step=!session.active?'open':!session.started_at?'start':!session.checkout_open?'checkout':'close';
  const labels={open:'Buka absensi masuk',start:'Mulai materi',checkout:'Buka absensi pulang',close:'Tutup sesi'};
  const status={open:'Ditutup',start:'Absensi masuk',checkout:'Materi berlangsung',close:'Absensi pulang'};
  return `<section class="panel" id="saturday-scan"><h2>Presensi Sabtu</h2>${badge(status[step])}<p>${session.started_at?'Materi dimulai '+h(deviceTime.format(new Date(session.started_at)))+' WIB.':session.available?'Waktu mulai materi menjadi batas hadir.':'Tersedia pada Sabtu WIB.'}</p>${session.available?btn(labels[step],'saturday-scan:'+step,'primary'):''}</section>`;
}
export function dashboard(o,user,queue,insights,period) {
  const isAdmin=user.role==='admin';
  const title=heading('OPERASIONAL','Dashboard',isAdmin?'Ringkasan kehadiran, piket hari ini, dan laporan yang menunggu pemeriksaan.':'Pantau absensi, petugas piket, dan aktivitas anggota.',`<span class="access-badge mono">${icon(isAdmin?'shield-check':'user-round',17)} ${isAdmin?'Admin':'Pelihat'}</span>`);
  const queueSection=isAdmin?`<section class="ops-panel dashboard-queue"><div class="ops-panel-head"><div><h2>Antrean Verifikasi Foto</h2><p>Cocokkan laporan dengan absensi dan jadwal piket.</p></div>${more('Panel Admin','admin')}</div>${reviewQueue(queue)}</section>`:'';
  const device=o.device;
  const status=isAdmin?`<div class="dashboard-stations"><div>${saturdayScanPanel(o.saturday_scan)}${queueSection}</div>${devicePanel(device)}</div>`:'';
  return title+metricCards(o,isAdmin)+status+operationsBoard(o,insights,period);
}

export function attendanceTable(items,isAdmin=false,today='') {
  return items.length?`<div class="table-wrap attendance-wrap"><table><thead><tr><th>Anggota</th><th>Masuk</th><th>Pulang</th><th>Status</th><th>Sumber</th>${isAdmin?'<th>Tindakan</th>':''}</tr></thead>
  <tbody>${items.map(a=>`<tr><td><div class="table-person"><span class="avatar">${h(initials(a.full_name))}</span><span><strong>${h(a.full_name)}</strong><small>${h(memberStudy(a))}${a.notes?' · '+h(a.notes):''}</small></span></div></td><td class="mono">${shortTime(a.check_in_time)}</td><td class="mono">${shortTime(a.check_out_time)}</td><td>${badge(a.status)}${a.early_leave?' <small>Izin pulang awal · '+h(a.early_leave)+'</small>':''}${a.status==='present'&&a.late_after&&a.check_in_time>a.late_after?' <small>Terlambat · batas '+h(a.late_after.slice(0,5))+' WIB</small>':''}${a.late_count?'<small>'+Number(a.late_count)+'/3 pelanggaran aktif</small>':''}${a.lock_reason?'<small>Terkunci · '+h(a.lock_reason)+'</small>':''}</td><td>${a.method?badge(a.method==='manual'?'Manual':'Fingerprint'):'—'}</td>${isAdmin?'<td>'+btn('Koreksi','attendance:'+a.member_id,'outline')+(a.date===today&&a.status==='present'&&!a.check_out_time&&!a.early_leave?btn('Izin pulang awal','earlyLeave:'+a.member_id,'outline'):'')+'</td>':''}</tr>`).join('')}</tbody></table></div>`:empty('Belum ada catatan absensi untuk tanggal ini.');
}
export function attendance(state,items,isAdmin,photos) {
  return heading('PRESENSI','Absensi Anggota','Periksa kehadiran ekskul setiap Sabtu dan lihat catatan masuk atau pulang.',btn('Lihat rekap','previewExcel','outline')+(isAdmin&&!state.session.user.owner_demo?btn('Aturan terlambat','latePolicy','outline'):'')+(isAdmin?btn('Catat kehadiran','attendance','outline','plus'):'')+btn('Unggah bukti','upload:ekskul','primary','camera'))+
  `<section class="panel">${state.latePolicy?.cutoff?'<p><strong>Aturan keterlambatan</strong> · Batas hadir mengikuti waktu mulai materi. Setelah tiga keterlambatan dalam satu tahun kalender: '+h(state.latePolicy.consequence)+'</p>':''}<div class="filter" id="attendance-filters"><label>Tanggal <input id="attendance-date" type="date" value="${state.date}"></label><label>Cari anggota <input id="attendance-search" type="search" placeholder="Nama, kelas, atau jurusan" aria-label="Cari anggota" value="${h(state.attendanceSearch)}"></label><label>Status <select id="attendance-status"><option value="">Semua status</option><option value="present">Hadir</option><option value="absent">Tidak hadir</option><option value="unmarked">Belum tercatat</option><option value="excused">Izin</option><option value="competition">Dispensasi</option></select></label><span id="attendance-count" class="mono"></span></div><div id="attendance-list"></div></section>`+
  section('Bukti kegiatan ekskul','Foto sebelum dan sesudah kegiatan untuk tanggal yang dipilih.')+reports(photos,isAdmin);
}
export function picket(state,items,isAdmin,canAdjust,swaps) {
  return heading('ELITE','Jadwal Piket','Pembagian petugas rutin setiap hari kerja.',
    '')+
  `<section class="panel"><div class="tabs" aria-label="Hari piket">${days.map((day,i)=>`<button data-action="day:${i+1}" aria-pressed="${state.day===i+1}">${day}</button>`).join('')}</div>
    <div id="day-roster" aria-live="polite">${dayRoster(state.day,items,isAdmin)}</div></section>`+(swaps?swapPanel(swaps,isAdmin):'');
}
export function dayRoster(day,items,isAdmin){
  return `${section('Petugas hari '+days[day-1],items.length+' anggota terjadwal',isAdmin?btn('Tambah petugas rutin','picket-add','outline','plus'):'')}
    ${isAdmin&&items.length?'<ul class="roster editable">'+items.map(x=>`<li><span class="avatar">${h(initials(x.full_name))}</span><span><strong>${h(x.full_name)}</strong><small>${h(memberStudy(x))}</small></span>${btn('Hapus','picket-remove:'+x.id,'outline')}</li>`).join('')+'</ul>':roster(items)}`;
}
function swapPanel(swaps,admin,home=false){
  const labels={pending:'Menunggu teman',pending_admin:'Menunggu admin',approved:'Disetujui',rejected:'Ditolak'};
  const list=swaps.requests.map(r=>{
    const review=admin && r.state==='pending_admin' && ![r.requester_id,r.partner_id].includes(swaps.member_id);
    const recipient=r.partner_id===swaps.member_id && r.state==='pending';
    const prefix=review?'review-':'swap-';
    const actions=review||recipient?btn(review?'Setujui sebagai admin':'Setujui',prefix+'approve:'+r.id,'primary')+
      btn('Tolak',prefix+'reject:'+r.id,'outline'):'';
    const status=r.admin_reviewed?labels[r.state]+' admin':labels[r.state];
    return '<li><span><strong>'+h(r.requester)+' ↔ '+h(r.partner)+'</strong><small>'+
      formatDate(r.own_date)+' · '+h(r.requester)+' → '+h(r.partner)+'<br>'+
      formatDate(r.partner_date)+' · '+h(r.partner)+' → '+h(r.requester)+'</small></span>'+
      badge(status)+actions+'</li>';
  }).join('');
  const action=home?more('Semua permintaan','piket'):swaps.member_id?btn('Ajukan pertukaran','swap-request','primary'):'';
  return '<section class="panel" aria-live="polite">'+section(home?'Notifikasi tukar piket':'Tukar jadwal piket',
    'Jadwal berubah untuk dua tanggal setelah teman dan admin menyetujui.',action)+
    (!swaps.member_id&&!admin?'<p>Minta admin menautkan username kamu ke petugas piket.</p>':'')+
    (list?'<ul class="roster">'+list+'</ul>':empty('Belum ada permintaan pertukaran.'))+'</section>';
}
const moreReports=items=>items.length>=24?`<div class="more-report">${btn('Muat laporan lainnya','more','outline')}</div>`:'';
export function picketRecap(items){
  const n=items.filter(m=>m.status==='present').length;
  return section('Rekap petugas',n+' hadir · '+items.filter(m=>m.status==='absent').length+' tidak hadir · '+items.filter(m=>!m.status).length+' belum dicatat')+
    (items.length?'<ul class="roster">'+items.map(m=>'<li><span><strong>'+h(m.full_name)+'</strong><small>'+h(memberStudy(m))+'</small></span>'+badge(m.status||'unmarked')+(m.temporary?' <small>Sementara</small>':'')+(m.method==='fingerprint'?' <small>Fingerprint</small>':'')+' <small>'+ (m.recorded_at?new Date(m.recorded_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB':'')+'</small></li>').join('')+'</ul>':empty('Belum ada petugas untuk tanggal ini.'));
}
export function picketAttendance(date,items,photos,admin,adjustments,canAdjust,canUpload,draft){
  const day=new Date(date+'T12:00:00Z'),monday=new Date(day);
  monday.setUTCDate(day.getUTCDate()-day.getUTCDay()+1);
  const tabs=days.map((label,i)=>{
    const target=new Date(monday);target.setUTCDate(monday.getUTCDate()+i);
    const iso=target.toISOString().slice(0,10);
    return '<button data-action="picketDate:'+iso+'" aria-pressed="'+(iso===date)+'">'+label+' '+target.getUTCDate()+'</button>';
  }).join('');

  const canManage=admin&&canAdjust;
  const changes=adjustments.length?section('Perubahan jadwal','')+`<ul class="roster">${adjustments.map(change=>{
    const details=change.from_date
      ?formatDate(change.from_date,true)+' → '+formatDate(change.to_date,true)
      :'Petugas tambahan · '+formatDate(change.to_date,true);
    return `<li><span><strong>${h(change.full_name)}</strong><small>${h(details)}</small></span>
      ${canManage&&!change.swap_id?btn('Batalkan','picket-adjustment-remove:'+change.id,'outline'):''}</li>`;
  }).join('')}</ul>`:'';
  return heading('PIKET','Absensi Piket',formatDate(date,true),

    (canUpload?btn(draft?'Selesai piket':'Ambil foto sebelum','upload:piket','primary','camera'):''))+
    '<section class="panel"><label>Pilih tanggal <input type="date" id="picket-date" value="'+date+'"></label><div class="tabs">'+tabs+'</div>'+
    changes+'<div id="picket-recap">'+picketRecap(items)+'</div>'+
    '</section>'+section('Bukti kegiatan','Foto basecamp sebelum dan sesudah piket, serta selfie petugas.',canUpload?btn(draft?'Foto sesudah dan selfie':'Foto sebelum','upload:piket','primary','camera'):'')+reports(photos,admin);
}
export function gallery(items,isAdmin,day) {
  return heading('GALERI ELITE','Dokumentasi Foto','Arsip kegiatan dan sesi praktik bersama ELITE.',isAdmin?btn('Unggah dokumentasi','upload:dokumentasi','primary','camera'):'')+'<label>Tanggal kegiatan<input id="gallery-date" type="date" value="'+h(day)+'"></label>'+reports(items,isAdmin)+moreReports(items);
}

const memberGradeOptions=[['10','X'],['11','XI'],['12','XII'],['99','Lainnya']];
const divisionLabel=value=>String(value??'').trim().replace(/\s+/g,' ').replace(/(?:\s+|\s*-\s*)\d+$/,'');
const divisionValue=value=>divisionLabel(value).toLocaleLowerCase('id');

function memberDirectoryFilters(members,filters){
  const divisions=new Map();
  for(const member of members){
    const label=divisionLabel(member.division);
    const value=divisionValue(label);
    if(value&&!divisions.has(value))divisions.set(value,label);
  }
  if(filters.division&&!divisions.has(filters.division))divisions.set(filters.division,filters.division);
  const majors=[...divisions].sort((a,b)=>a[1].localeCompare(b[1],'id',{numeric:true}));
  const grades=memberGradeOptions.filter(([value])=>value!=='99'||filters.grade==='99'||members.some(m=>memberGrade(m)===99));
  const options=(items, selected)=>items.map(([value,label])=>`<option value="${h(value)}"${value===selected?' selected':''}>${h(label)}</option>`).join('');
  return `<div class="member-filters">
    <label>Kelas<select id="member-filter-grade">${options([['','Semua kelas'],...grades],filters.grade)}</select></label>
    <label>Jurusan<select id="member-filter-division">${options([['','Semua jurusan'],...majors],filters.division)}</select></label>
  </div>`;
}

function memberActions(member,user){
  const actions=[];
  const account=member.username||member.picket_username;
  if(!user.owner_demo){
    if(account)actions.push(btn('Ubah akun web','editWebAccount:'+member.id,'outline member-account-action'));
    else if(!member.user_id)actions.push(btn('Buat akun web','newAccount:'+member.id,'primary member-account-action'));
  }
  actions.push(btn('Tautkan fingerprint','link:'+member.id,'outline','fingerprint'),
    btn('Edit','editMember:'+member.id,'outline'),btn('Hapus','removeMember:'+member.id,'outline'));
  if(!user.owner_demo){
    if(!member.user_id)actions.push(btn('Tautkan akun piket','duty-account:'+member.id,'outline'));
    if(member.fingerprint_id==null)actions.push(btn('Daftarkan sidik jari','enroll:'+member.id,'primary','fingerprint'));
  }
  if(member.lock_reason)actions.push(btn('Selesaikan konsekuensi','unlock:'+member.id,'outline'));
  return `<div class="member-actions">${actions.join('')}</div>`;
}

export function memberDirectoryResults(data,user,filters={}){
  const members=orderedMembers(data.filter(member=>
    (!filters.grade||String(memberGrade(member))===filters.grade)&&
    (!filters.division||divisionValue(member.division)===filters.division)
  ));
  const count=`<p class="member-result-count" role="status">${members.length} dari ${data.length} anggota</p>`;
  if(!members.length)return count+empty(data.length?'Tidak ada anggota yang cocok dengan filter.':'Belum ada anggota.');
  return count+`<div class="table-wrap panel directory-table member-table"><table>
    <thead><tr><th>Anggota</th><th>Sumber data</th><th>Slot fingerprint</th><th>Tindakan</th></tr></thead>
    <tbody>${members.map(m=>`<tr>
      <td><strong>${h(m.full_name)}</strong><small>${h(memberStudy(m))}</small></td>
      <td data-label="Sumber data">${m.source==='register'?'Dari pendaftaran':'Ditambah admin'}<small>${m.username?'Akun login: '+h(m.username):m.picket_username?'Akun piket: '+h(m.picket_username):'Tanpa akun login'}</small></td>
      <td data-label="Slot fingerprint" class="mono">${m.fingerprint_id??'Belum terdaftar'}</td>
      <td>${memberActions(m,user)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

export function adminPanel(tab,data,user,day,memberFilters={grade:'',division:''}) {
  const tabs=[['queue','Verifikasi Foto'],['members','Daftar Anggota'],['users','Akses akun'],['audit','Riwayat Perubahan']];
  const head=heading('MANAJEMEN','Panel Admin','Kelola verifikasi, data anggota, dan akses portal.')+
    '<div class="tabs admin-tabs" aria-label="Bagian admin">'+tabs.map(([key,label])=>`<button data-action="adminTab:${key}" aria-pressed="${tab===key}">${label}</button>`).join('')+'</div>';
  if(tab==='queue') return head+'<label>Tanggal kegiatan<input type="date" id="queue-date" value="'+h(day)+'"></label>'+section('Antrean Foto','Laporan piket dan dokumentasi yang menunggu pemeriksaan.')+'<div class="ops-panel">'+reviewQueue(data)+'</div>'+moreReports(data);
  if(tab==='audit') return head+'<label>Tanggal perubahan<input type="date" id="audit-date" value="'+h(day)+'"></label>'+section('Riwayat Perubahan','30 tindakan admin terbaru yang tercatat.')+'<div class="ops-panel">'+recentActivity(data,true)+'</div>';
  if(tab==='members') return head+section('Daftar Anggota',user.owner_demo?'Anggota demo tersimpan di browser ini. Untuk daftar bersama di HP dan laptop, gunakan akun admin asli.':'Daftar anggota bersama untuk semua perangkat. Perubahan diperbarui otomatis.',btn('Tambah anggota','member','primary','plus'))+
    memberDirectoryFilters(data,memberFilters)+`<div id="member-directory-results">${memberDirectoryResults(data,user,memberFilters)}</div>`;
  return head+section('Daftar akses akun','Periksa identitas pendaftar sebelum mengaktifkan akses.',btn('Aktifkan akun','invite','primary','users'))+
    `<div class="table-wrap panel directory-table"><table><thead><tr><th>Username</th><th>Peran</th><th>Akses</th><th>Tindakan</th></tr></thead><tbody>${data.map(u=>`<tr><td><strong>${h(u.username)}</strong><small>${h([u.full_name||u.name,u.division,u.class_name].filter(Boolean).join(' · '))}</small></td><td data-label="Peran">${badge(u.username===user.username&&user.super_admin?'Super Admin':u.role==='admin'?'Admin':u.is_member?'Anggota':'Pengunjung')}</td><td data-label="Akses">${({pending:'Menunggu persetujuan',active:u.signed_in?'Aktif':'Diundang',inactive:'Nonaktif',disabled:'Diblokir'})[u.status||(u.is_active?'active':'inactive')]}</td><td>${user.super_admin&&u.id!==user.id&&u.status==='active'?btn(u.role==='admin'?'Cabut peran admin':'Jadikan admin','changeRole:'+u.id,'outline'):''} ${u.role==='viewer'||u.id===user.id?btn('Kode pemulihan','recovery:'+u.id,'outline'):''} ${u.is_active&&u.id!==user.id&&u.role!=='admin'?btn('Cabut akses','revoke:'+u.id,'outline'):(!u.is_active&&u.signed_in?btn(u.status==='pending'?'Setujui':'Aktifkan','approve:'+u.id,'primary'):'—')}</td></tr>`).join('')}</tbody></table></div>`;
}
