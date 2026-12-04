const eliteLogo='/elite-logo.png';
import { badge,btn,days,memberStudy,empty,formatDate,h,icon,initials,reports,roster,shortTime,tags } from './ui.js';
import { metricCards,operationsBoard,quickNav,recentActivity,reviewQueue } from './operations-view.js';

export const pages=[
  ['beranda','Beranda','house'],['jelajahi','Jelajahi','images'],['dashboard','Dashboard','layout-dashboard'],['absensi','Absensi Anggota','fingerprint'],
  ['piket','Jadwal Piket','calendar-days'],['absensipiket','Absensi Piket','calendar-days'],['dokumentasi','Dokumentasi Foto','camera'],['admin','Panel Admin','shield-check'],
];
export const availablePages=admin=>admin?pages:pages.slice(0,-1);
const logo=()=>'<img class="elite-wordmark" src="'+eliteLogo+'" width="540" height="180" alt="ELITE — Electronic Innovation Center">';
const link=(slug,label,glyph,current)=>'<a href="#/'+slug+'" '+(slug===current?'aria-current="page"':'')+'>'+icon(glyph,18)+'<span>'+label+'</span>'+(slug===current?'<i></i>':'')+'</a>';
function portalFooter(user) {
  return `<footer class="club-footer${user?' workspace-footer-elite':''}"><div class="footer-grid"><section><a class="footer-brand" href="#/beranda">${logo()}</a><p>Electronic Innovation Center (ELITE) adalah ekstrakurikuler robotik SMKN 2 Surabaya. Di sini, siswa belajar merancang, merakit, dan menguji robot bersama.</p></section>
    ${user?'':'<nav aria-label="Navigasi footer"><h2>Portal</h2><a href="#akun">Akun anggota</a><a href="#kegiatan">Kegiatan ELITE</a></nav>'}
    <section><h2>Temui kami</h2><address>Jl. Tentara Genie Pelajar No. 26, Petemon, Kecamatan Sawahan, Kota Surabaya, Jawa Timur 60252</address><a class="contact-link" href="https://www.google.com/maps/search/?api=1&amp;query=SMKN+2+Surabaya+Jl.+Tentara+Genie+Pelajar+No.+26" target="_blank" rel="noopener">Buka Google Maps ${icon('arrow-up-right',15)}</a></section>
    <section><h2>Hubungi ELITE</h2><a class="footer-social" href="mailto:elitedrive10@gmail.com">${icon('mail',17)} elitedrive10@gmail.com</a><a class="footer-social" href="https://www.instagram.com/official_elite10/" target="_blank" rel="noopener">${icon('camera',17)} @official_elite10</a></section></div>
    <div class="footer-base">© Electronic Innovation Center <span>SMKN 2 Surabaya</span></div></footer>`;
}
export function shell(user,demo,current) {
  const label=pages.find(x=>x[0]===current)[1];
  return `<div class="layout">
    <aside class="sidebar" id="sidebar"><a class="brand" href="#/beranda" aria-label="ELITE Beranda">${logo()}</a>
      <p class="nav-caption">Ruang anggota</p>
      <nav aria-label="Navigasi utama">${pages.slice(0,3).map(x=>link(...x,current)).join('')}</nav>
      <p class="nav-caption manage">Kegiatan</p><nav aria-label="Kegiatan anggota">${pages.slice(3,-1).map(x=>link(...x,current)).join('')}</nav>
      ${user.role==='admin'?'<p class="nav-caption manage">Pengelolaan</p><nav aria-label="Manajemen">'+link(...pages.at(-1),current)+'</nav>':''}
    </aside>
    <div class="workspace"><header class="topbar">
      <button class="menu icon-button" aria-controls="sidebar" aria-expanded="false" data-action="menu" aria-label="Buka menu">${icon('menu')}</button>
      <a class="mobile-brand" href="#/beranda" aria-label="ELITE Beranda">${logo()}</a><div class="crumb"><span>Ruang kerja</span>${icon('chevron-right',14)}<strong>${label}</strong></div>
      <div class="top-right"><button class="search-trigger" type="button" data-action="command" aria-label="Cari halaman">${icon('search',17)}<span>Cari halaman</span></button>
      ${user.owner_demo?btn(user.role==='viewer'?'Ke Admin':'Ke Pelihat','demoRole:'+(user.role==='viewer'?'admin':'viewer'),'outline demo-switch','users'):''}<details class="account"><summary><span class="profile-avatar">${h(initials(user.name||user.username))}</span><span class="account-text"><strong>${h(user.name||user.username)}</strong><small>${user.role==='admin'?'Admin':'Pelihat'}</small></span>${icon('chevron-down',15)}</summary><div class="account-menu"><span>${h(user.username)}</span>${user.owner_demo?btn(user.role==='viewer'?'Lihat sebagai Admin':'Lihat sebagai Pelihat','demoRole:'+(user.role==='viewer'?'admin':'viewer'),'outline','users'):''}${btn('Keluar','logout','outline','log-out')}</div></details></div>
    </header><main id="main" tabindex="-1" class="content"></main>${portalFooter(user)}</div></div>`;
}

const programs=[
  ['calendar-days','Piket','Lihat giliran petugas Senin–Jumat.'],
  ['clipboard-check','Absensi ekskul','Periksa status hadir serta jam masuk dan pulang.'],
  ['camera','Dokumentasi','Lihat foto kegiatan dan proyek anggota.']
];
function programCards(showGuide=true){
  return (showGuide?'<section class="field-guide" id="kegiatan"><h2>Kegiatan ELITE</h2><div class="guide-grid">'+programs.map(([glyph,title,copy])=>'<article>'+icon(glyph,24)+'<h3>'+title+'</h3><p>'+copy+'</p></article>').join('')+'</div></section>':'')+'<section class="week-board"><h2>Pekan di ELITE</h2><div class="week-grid">'+[...days,'Sabtu'].map((d,i)=>'<div><strong>'+d+'</strong><small>'+(i===5?'Absensi ekskul':'Piket')+'</small></div>').join('')+'</div></section>';
}
const rover='<img class="elite-rover" src="/elite-rover.webp" width="740" height="806" alt="Maskot robot ELITE dengan lengan penjepit">';
const exploreLink='<a class="btn explore-link" href="#/jelajahi">Jelajahi ELITE '+icon('arrow-right',16)+'</a>';
function publicNav(){
  return `<header class="public-nav"><a href="#/beranda" aria-label="Beranda ELITE">${logo()}</a><nav aria-label="Menu publik"><a href="#/jelajahi">Jelajahi</a><a class="btn outline" href="#akun">Akun anggota</a></nav></header>`;
}
export function explore(member=false){
  const studio=`<section class="explore-hero"><div><p class="club-kicker">Robotik SMKN 2 Surabaya</p><h1>Jelajahi<br><em>ELITE.</em></h1><p>Di lab, anggota merakit rangka, menyambungkan sensor, dan menguji gerak robot.</p></div>${rover}</section>
    <div class="explore-stories"><figure><img src="/elite-bersama.webp" alt="Anggota klub robotik ELITE di sekolah"><figcaption>Anggota ELITE · SMKN 2 Surabaya</figcaption></figure>
    <section class="lab-film"><h2>Kegiatan di lab</h2><video controls playsinline preload="none" poster="/kegiatan-gerak.webp" aria-label="Video kegiatan ELITE"><source src="/kegiatan.mp4" type="video/mp4"></video></section></div>
    <section class="robot-parts"><h2>Kenali bagian robot</h2><div class="parts-grid">
    ${[
      ['Sensor','Membaca lingkungan','Sensor jarak mengukur seberapa dekat rintangan. Pada robot pengikut garis, sensor membaca perbedaan pantulan cahaya dari lintasan.'],
      ['Mikrokontroler','Mengolah masukan','Program di mikrokontroler membaca nilai sensor dan menentukan tindakan. ESP32 pada alat presensi ELITE juga memakai Wi-Fi untuk mengirim hasil pemindaian.'],
      ['Aktuator','Menghasilkan gerak','Motor memutar roda agar robot berpindah tempat. Servo dapat mengatur sudut lengan atau membuka dan menutup penjepit.']
    ].map(([name,task,description])=>`<details><summary><strong>${name}</strong><span>${task}</span>${icon('chevron-down',18)}</summary><p>${description}</p></details>`).join('')}</div></section>
    ${programCards(false)}${member?'<div class="explore-actions">'+more('Lihat jadwal piket','piket')+more('Buka dokumentasi','dokumentasi')+'</div>':''}`;
  return member?studio:`<main class="public-site" id="main" tabindex="-1">${publicNav()}<div class="public-body">${studio}</div></main>${portalFooter(null)}`;
}
export function login(demo,mode='signin',approval=false) {
  const signup=mode==='signup', reset=mode==='reset', owner=mode==='demo-signin';
  return `<main class="public-site" id="main" tabindex="-1">${publicNav()}
  <div class="public-body"><div class="public-grid"><section class="club-hero public-hero"><div class="club-intro"><p class="club-kicker"><i></i> Robotik SMKN 2 Surabaya</p><h1>Electronic<br>Innovation<br><em>Center</em></h1><p class="club-lede">Kami merancang, merakit, dan menguji robot bersama.</p>${exploreLink}</div>${rover}
  </section>
  <section class="auth-panel" id="akun"><div class="auth-tabs">${['signin','signup'].map((m,i)=>'<button type="button" aria-pressed="'+(m===mode)+'" data-action="authMode:'+m+'">'+['Masuk','Daftar'][i]+'</button>').join('')}</div>
  <h2>${signup?'Buat akun anggota':reset?'Pulihkan akun':owner?'Masuk ke demo':'Masuk ke ELITE'}</h2><p>${signup?''+(approval?'Admin akan meninjau pendaftaranmu sebelum akun aktif.':'Setelah mendaftar, kamu bisa langsung masuk.')+'':reset?'Masukkan kode pemulihan yang kamu simpan saat mendaftar. Jika hilang, hubungi admin ELITE.':owner?'Gunakan kredensial demo pemilik. Perubahan anggota contoh tersimpan di browser ini.':''}</p>
  <form id="account-form" data-mode="${mode}">${signup?'<label>Nama lengkap<input name="name" autocomplete="name" required minlength="2" maxlength="120"></label>':''}
  ${signup?'<label>Kelas dan jurusan<input name="study_group" required maxlength="50" placeholder="Contoh: X RPL 1"></label>':''}
  <label>Username<input type="text" name="username" autocomplete="username" required minlength="3" maxlength="40"></label>
  ${reset?'<label>Kode pemulihan<input name="code" autocomplete="off" required maxlength="100"></label>':''}<label>${reset?'Kata sandi baru':'Kata sandi'}<input type="password" name="password" autocomplete="${signup||reset?'new-password':'current-password'}" required minlength="${signup||reset?8:1}" maxlength="128"></label>
  ${signup||reset?'<small>Gunakan minimal 8 karakter.</small>':''}<p role="status" class="auth-message"></p><button type="submit" class="btn primary">${signup?'Daftar akun':reset?'Simpan kata sandi baru':'Masuk'} ${icon('arrow-right',16)}</button></form>
  <div class="auth-links">${mode==='signin'?btn('Lupa kata sandi?','authMode:reset','outline'):''}${!owner?btn('Masuk ke demo','authMode:demo-signin','outline'):''}</div></section></div>${programCards()}</div></main>${portalFooter(null)}`;
}
const section=(title,subtitle,action='')=>`<div class="section-head"><div><h2>${title}</h2><p>${subtitle}</p></div>${action}</div>`;
const heading=(title,subtitle,action='')=>`<header class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>${action?'<div class="page-actions">'+action+'</div>':''}</header>`;
const more=(label,slug)=>`<a class="ops-link" href="#/${slug}">${label} ${icon('chevron-right',16)}</a>`;

export function home(o,admin) {
  const weekday=new Date(o.today+'T12:00:00Z').getUTCDay();
  const saturday=weekday===6, sunday=weekday===0;
  const route=saturday?'absensi':sunday?'piket':'absensipiket';
  const action=saturday?'Lihat absensi anggota':sunday?'Lihat jadwal pekan ini':'Buka absensi piket';
  return `<div class="home-lead"><section class="club-hero home-robot"><div class="club-intro"><p class="club-kicker">Robotik SMKN 2 Surabaya</p><h1>Electronic<br>Innovation <em>Center</em></h1>${exploreLink}</div>${rover}</section>
    <section class="today-agenda"><time datetime="${h(o.today)}">${icon('calendar-days',18)} ${formatDate(o.today,true)}</time>
    <h2>${saturday?'Pertemuan Sabtu':sunday?'Agenda pekan ini':'Piket hari ini'}</h2>
    ${saturday?'<p>Periksa jam masuk, jam pulang, dan foto kegiatan anggota.</p>':sunday?'<p>Piket berlangsung Senin sampai Jumat. Pertemuan ekskul diadakan hari Sabtu.</p>':o.picket.length?roster(o.picket):'<p>Belum ada petugas terjadwal hari ini.</p>'}
    <a class="btn primary" href="#/${route}">${action} ${icon('arrow-right',16)}</a></section></div>
    <section class="home-section club-directory"><h2>Akses cepat</h2>${quickNav(admin)}</section>${programCards(false)}`;
}
const deviceResults={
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
export function devicePanel(device){
  if(!device) return '';
  const events=(device.events||[]).map(event=>{
    const [level,message]=event.type==='IN'&&event.mode==='piket'
      ?['Berhasil','Kehadiran piket tercatat']
      :deviceResults[event.status==='success'?event.type:event.status]||['Info','Peristiwa perangkat diterima'];
    const subject=[event.name,event.fingerprint_id&&'Slot '+event.fingerprint_id].filter(Boolean).join(' · ');
    return `<li class="device-event"><time class="mono" datetime="${h(event.created_at)}">${h(deviceTime.format(new Date(event.created_at)))} WIB</time>
      <span class="device-event-level" data-level="${level}">${level}</span>
      <span><strong>${h(message)}</strong>${subject?'<small>'+h(subject)+'</small>':''}</span></li>`;
  }).join('');
  const sensor=!device.online?'Menunggu perangkat':
    device.sensor_ready===true?'Siap':device.sensor_ready===false?'Gagal terhubung · cek UART dan catu daya':'Belum dilaporkan';
  return `<section class="panel device-console" id="device-status">
    <div class="ops-panel-head"><h2>Monitor Perangkat</h2>${badge(device.online?'Online':'Offline')}</div>
    <dl class="device-facts"><div><dt>Perangkat</dt><dd class="mono">${h(device.id)}</dd></div>
    <div><dt>Sensor fingerprint</dt><dd>${sensor}</dd></div>
    <div><dt>Heartbeat terakhir</dt><dd>${device.last_seen?h(deviceTime.format(new Date(device.last_seen)))+' WIB':'Belum pernah'}</dd></div></dl>
    <h3>Aktivitas terbaru</h3>
    ${events?'<ul class="device-events">'+events+'</ul>':empty('Menunggu aktivitas dari perangkat.')}
  </section>`;
}
export function saturdayScanPanel(session){
  if(!session) return '';
  const status=session.active?'Aktif':session.available?'Ditutup':'Khusus Sabtu WIB';
  const help=session.available
    ?(session.active?'Fingerprint menerima presensi sampai sesi ditutup atau hari Sabtu berakhir.':'Buka sesi saat kegiatan dimulai agar fingerprint dapat menerima presensi.')
    :'Kontrol ini tersedia pada hari Sabtu.';
  const details=session.active&&session.opened_at
    ?'<p class="hint">Dibuka oleh '+h(session.opened_by)+' · '+h(deviceTime.format(new Date(session.opened_at)))+' WIB</p>':'';
  return `<section class="panel" id="saturday-scan"><div class="ops-panel-head">
    <h2>Fingerprint Sabtu</h2>${badge(status)}</div><p>${help}</p>${details}
    ${session.available?btn(session.active?'Tutup sesi fingerprint':'Buka sesi fingerprint',
      'saturday-scan:'+(session.active?'close':'open'),session.active?'outline':'primary'):''}
    </section>`;
}
export function dashboard(o,user,queue,insights,period) {
  const isAdmin=user.role==='admin';
  const title=heading('Dashboard',isAdmin?'Ringkasan kehadiran, piket hari ini, dan laporan yang menunggu pemeriksaan.':'Pantau absensi, petugas piket, dan aktivitas anggota.',`<time class="dashboard-date" datetime="${h(o.today)}">${icon('calendar-days',17)} ${formatDate(o.today,true)}</time>`);
  const queueSection=isAdmin?`<section class="ops-panel dashboard-queue"><div class="ops-panel-head"><div><h2>Antrean Verifikasi Foto</h2><p>Cocokkan laporan dengan absensi dan jadwal piket.</p></div>${more('Panel Admin','admin')}</div>${reviewQueue(queue)}</section>`:'';
  const device=o.device;
  const status=isAdmin&&(o.saturday_scan||device)?'<div class="dashboard-device">'+saturdayScanPanel(o.saturday_scan)+devicePanel(device)+'</div>':'';
  return title+metricCards(o,isAdmin)+status+queueSection+operationsBoard(o,insights,period);
}

export function attendanceTable(items,isAdmin=false) {
  return items.length?`<div class="table-wrap attendance-wrap"><table><thead><tr><th>Anggota</th><th>Masuk</th><th>Pulang</th><th>Status</th><th>Sumber</th>${isAdmin?'<th>Tindakan</th>':''}</tr></thead>
  <tbody>${items.map(a=>`<tr><td><div class="table-person"><span class="avatar">${h(initials(a.full_name))}</span><span><strong>${h(a.full_name)}</strong><small>${h(memberStudy(a))}${a.notes?' · '+h(a.notes):''}</small></span></div></td><td class="mono">${shortTime(a.check_in_time)}</td><td class="mono">${shortTime(a.check_out_time)}</td><td>${badge(a.status)}</td><td>${a.method?badge(a.method==='manual'?'Manual':'Fingerprint'):'—'}</td>${isAdmin?'<td>'+btn('Koreksi','attendance:'+a.member_id,'outline')+'</td>':''}</tr>`).join('')}</tbody></table></div>`:empty('Belum ada catatan absensi untuk tanggal ini.');
}
export function attendance(state,items,isAdmin,photos) {
  return heading('Absensi Anggota','Kehadiran dan jam masuk–pulang ekskul Sabtu.',(isAdmin?btn('Catat kehadiran','attendance','outline','plus'):'')+btn('Ambil foto bukti','upload:ekskul','primary','camera'))+
  `<section class="panel"><div class="filter"><label>Tanggal <input id="attendance-date" type="date" value="${state.date}"></label><label>Cari anggota <input id="attendance-search" type="search" placeholder="Nama, kelas, atau jurusan" aria-label="Cari anggota" value="${h(state.attendanceSearch)}"></label><label>Status <select id="attendance-status"><option value="">Semua status</option><option value="present">Hadir</option><option value="absent">Tidak hadir</option><option value="unmarked">Belum tercatat</option><option value="excused">Izin</option><option value="competition">Dispensasi</option></select></label><span id="attendance-count" class="mono"></span></div><div id="attendance-list">${attendanceTable(items,isAdmin)}</div></section>`+
  section('Bukti kegiatan ekskul','Foto sebelum dan sesudah kegiatan untuk tanggal yang dipilih.')+reports(photos,isAdmin);
}
export function picket(state,items,isAdmin,canAdjust) {
  return heading('Jadwal Piket','Jadwal petugas rutin Senin–Jumat.',
    isAdmin&&canAdjust?btn('Atur petugas sementara','picket-temporary','primary','calendar-days'):'')+
  `<section class="panel"><div class="tabs" aria-label="Hari piket">${days.map((day,i)=>`<button data-action="day:${i+1}" aria-pressed="${state.day===i+1}">${day}</button>`).join('')}</div>
    ${section('Petugas hari '+days[state.day-1],items.length+' anggota terjadwal',isAdmin?btn('Tambah petugas rutin','picket-add','outline','plus'):'')}
    ${isAdmin&&items.length?'<ul class="roster editable">'+items.map(x=>`<li><span class="avatar">${h(initials(x.full_name))}</span><span><strong>${h(x.full_name)}</strong><small>${h(memberStudy(x))}</small></span>${btn('Hapus','picket-remove:'+x.id,'outline')}</li>`).join('')+'</ul>':roster(items)}</section>`;
}
const moreReports=items=>items.length>=24?`<div class="more-report">${btn('Muat laporan lainnya','more','outline')}</div>`:'';
export function picketRecap(items){
  const n=items.filter(m=>m.status==='present').length;
  return section('Rekap petugas',n+' hadir · '+items.filter(m=>m.status==='absent').length+' tidak hadir · '+items.filter(m=>!m.status).length+' belum dicatat')+
    (items.length?'<ul class="roster">'+items.map(m=>'<li><span><strong>'+h(m.full_name)+'</strong><small>'+h(memberStudy(m))+'</small></span>'+badge(m.status||'unmarked')+(m.temporary?' <small>Sementara</small>':'')+(m.method==='fingerprint'?' <small>Fingerprint</small>':'')+' <small>'+ (m.recorded_at?new Date(m.recorded_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB':'')+'</small></li>').join('')+'</ul>':empty('Belum ada petugas untuk tanggal ini.'));
}
export function picketAttendance(date,items,photos,admin,adjustments,canAdjust){
  const day=new Date(date+'T12:00:00Z'),monday=new Date(day);
  monday.setUTCDate(day.getUTCDate()-day.getUTCDay()+1);
  const tabs=days.map((label,i)=>{
    const target=new Date(monday);target.setUTCDate(monday.getUTCDate()+i);
    const iso=target.toISOString().slice(0,10);
    return '<button data-action="picketDate:'+iso+'" aria-pressed="'+(iso===date)+'">'+label+' '+target.getUTCDate()+'</button>';
  }).join('');
  const canUpload=day.getUTCDay()>=1&&day.getUTCDay()<=5;
  const canManage=admin&&canAdjust;
  const changes=adjustments.length?section('Perubahan jadwal','')+`<ul class="roster">${adjustments.map(change=>{
    const details=change.from_date
      ?formatDate(change.from_date,true)+' → '+formatDate(change.to_date,true)
      :'Petugas tambahan · '+formatDate(change.to_date,true);
    return `<li><span><strong>${h(change.full_name)}</strong><small>${h(details)}</small></span>
      ${canManage?btn('Batalkan','picket-adjustment-remove:'+change.id,'outline'):''}</li>`;
  }).join('')}</ul>`:'';
  return heading('Absensi Piket',formatDate(date,true),
    (canManage?btn('Atur petugas sementara','picket-temporary','outline','calendar-days'):'')+
    (canUpload?btn('Ambil foto bukti','upload:piket','primary','camera'):''))+
    '<section class="panel"><label>Pilih tanggal <input type="date" id="picket-date" value="'+date+'"></label><div class="tabs">'+tabs+'</div>'+
    changes+'<div id="picket-recap">'+picketRecap(items)+'</div>'+
    '</section>'+section('Bukti kegiatan','Foto sebelum, sesudah, dan foto bersama petugas.',canUpload?btn('Tambah foto bukti','upload:piket','primary','camera'):'')+reports(photos,admin);
}
export function gallery(items,isAdmin) {
  const archive=items.length?reports(items,isAdmin):`<section class="archive-empty">${icon('camera',32)}<h2>Belum ada dokumentasi</h2><p>${isAdmin?'Unggah foto kegiatan pertama untuk membuka arsip ELITE.':'Foto kegiatan yang telah disetujui akan muncul di sini.'}</p></section>`;
  return heading('Dokumentasi Foto','Arsip kegiatan dan sesi praktik bersama ELITE.',isAdmin?btn('Unggah dokumentasi','upload:dokumentasi','primary','camera'):'')+archive+moreReports(items);
}
export function adminPanel(tab,data,user) {
  const tabs=[['queue','Verifikasi Foto'],['members','Daftar Anggota'],['users','Akses akun'],['audit','Riwayat Perubahan']];
  const head=heading('Panel Admin','Kelola verifikasi, data anggota, dan akses portal.')+
    '<div class="tabs admin-tabs" aria-label="Bagian admin">'+tabs.map(([key,label])=>`<button data-action="adminTab:${key}" aria-pressed="${tab===key}">${label}</button>`).join('')+'</div>';
  if(tab==='queue') return head+section('Antrean Foto','Laporan piket dan dokumentasi yang menunggu pemeriksaan.')+'<div class="ops-panel">'+reviewQueue(data)+'</div>'+moreReports(data);
  if(tab==='audit') return head+section('Riwayat Perubahan','30 tindakan admin terbaru yang tercatat.')+'<div class="ops-panel">'+recentActivity(data,true)+'</div>';
  if(tab==='members') return head+section('Daftar Anggota',user.owner_demo?'Anggota demo tersimpan di browser ini. Untuk daftar bersama di HP dan laptop, gunakan akun admin asli.':'Daftar anggota bersama untuk semua perangkat. Perubahan diperbarui otomatis.',btn('Tambah anggota','member','primary','plus'))+
    (data.length?`<div class="table-wrap panel"><table><thead><tr><th>Anggota</th><th>Sumber data</th><th>Slot fingerprint</th><th>Tindakan</th></tr></thead><tbody>${data.map(m=>`<tr><td><strong>${h(m.full_name)}</strong><small>${h(memberStudy(m))}</small></td><td>${m.source==='register'?'Dari pendaftaran':'Ditambah admin'}<small>${m.username?'Akun login: '+h(m.username):'Tanpa akun login'}</small></td><td class="mono">${m.fingerprint_id??'Belum terdaftar'}</td><td>${(!user.owner_demo&&m.fingerprint_id==null?btn('Daftarkan sidik jari','enroll:'+m.id,'primary','fingerprint')+' ':'')+btn('Tautkan fingerprint','link:'+m.id,'outline','fingerprint')+' '+btn('Edit','editMember:'+m.id,'outline')+' '+btn('Hapus','removeMember:'+m.id,'outline')}</td></tr>`).join('')}</tbody></table></div>`:empty('Belum ada anggota.'));
  return head+section('Daftar akses akun','Periksa identitas pendaftar sebelum mengaktifkan akses.',btn('Aktifkan akun','invite','primary','users'))+
    `<div class="table-wrap panel"><table><thead><tr><th>Username</th><th>Peran</th><th>Akses</th><th>Tindakan</th></tr></thead><tbody>${data.map(u=>`<tr><td><strong>${h(u.username)}</strong><small>${h(u.name||'')}</small></td><td>${badge(u.role)}</td><td>${({pending:'Menunggu persetujuan',active:u.signed_in?'Aktif':'Diundang',inactive:'Nonaktif',disabled:'Diblokir'})[u.status||(u.is_active?'active':'inactive')]}</td><td>${u.role==='viewer'||u.id===user.id?btn('Kode pemulihan','recovery:'+u.id,'outline'):''} ${u.is_active&&u.id!==user.id?btn('Cabut akses','revoke:'+u.id,'outline'):(!u.is_active&&u.signed_in?btn(u.status==='pending'?'Setujui':'Aktifkan','approve:'+u.id,'primary'):'—')}</td></tr>`).join('')}</tbody></table></div>`;
}
