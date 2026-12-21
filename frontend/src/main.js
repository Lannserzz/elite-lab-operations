import {orderedMembers,orderResponse} from './member-order.js';
import { runSerialEnrollment } from './serial-enrollment.js';
import { attendanceCameraMarkup,bindAttendanceCamera } from './attendance-camera.js';
import { api as request,compress } from './api.js';
import { initials,badge,btn,evidenceImages,evidenceViews,empty,formatDate,h,icon,roster,memberStudy } from './ui.js';
import { dayRoster,adminPanel,attendance,attendanceTable,availablePages,dashboard,devicePanel,gallery,home,login,memberDirectoryResults,pages,picket,picketAttendance,picketRecap,saturdayScanPanel,shell } from './views.js';
import { commandLinks,recentActivity,trendChart } from './operations-view.js';

import {demoMembers} from './demo-members.js';
import {demoEvidence,saveDemoEvidence} from './demo-evidence.js';

const $=(selector,el=document)=>el.querySelector(selector);
const root=$('#app'),dialog=$('#dialog');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
function applyMotion(){
  document.documentElement.dataset.motion=reduced.matches?'calm':'on';
}
reduced.addEventListener('change',applyMotion);
const state={day:0,date:'',statusFilter:'',attendanceSearch:'',period:7,insights:null,tab:'queue',memberFilters:{grade:'',division:''},page:'',items:[],photos:[],overview:null,session:null};
let busy=false,selectedForm,noticeTimer,paintVersion=0;
// Only retain short-lived list reads in this tab. Never cache auth or device state.
const listsCache=new Map();
function invalidateLists(){
  listsCache.clear();
}
async function api(path,method='GET',body){
  if(method!=='GET'){
    invalidateLists();
    try{return await readApi(path,method,body);}
    finally{invalidateLists();}
  }
  const cacheable=/^\/(admin\/(members|users|audit)|picket|picket-swaps|picket-attendance|attendance|attendance-policy|reports)(?:\?|$)/.test(path);
  if(!cacheable||state.session?.user?.owner_demo)return readApi(path,method,body);
  const now=Date.now();
  for(const [key,item] of listsCache)if(item.until<=now)listsCache.delete(key);
  if(listsCache.has(path))return listsCache.get(path).promise;
  const promise=readApi(path,method,body);
  listsCache.set(path,{promise,until:now+8000});
  try{return await promise;}
  catch(error){
    if(listsCache.get(path)?.promise===promise)listsCache.delete(path);
    throw error;
  }
}
async function readApi(path,method,body){
  const result=await loadData(path,method,body);
  return method==='GET'?orderResponse(path,result):result;
}
async function loadData(path,method,body){
  const user=state.session?.user;
  if(user?.owner_demo && /^\/admin\/members(?:\/|$)/.test(path)){
    if(user.role!=='admin')throw Error('Khusus Admin demo.');
    return demoMembers(user.username,path,method,body);
  }
  const result=await request(path,method,body);
  if(user?.owner_demo && ['/overview','/attendance','/picket','/picket-attendance'].includes(path.split('?')[0])){

    const members=await demoMembers(user.username,'/admin/members','GET');
    const scheduled=rows=>rows.flatMap(row=>{
      const member=members.find(m=>m.id===row.member_id);
      return member?[{...row,...member,member_id:member.id}]:[];
    });
    if(path==='/overview'){
      result.summary.members=members.length;
      if(!members.some(m=>m.id===1))result.summary.present=0;
      result.picket=scheduled(result.picket);
      if(user.role==='admin')result.summary.unenrolled=members.filter(m=>!m.fingerprint_id).length;
    }else if(path.startsWith('/picket-attendance'))result.roster=scheduled(result.roster);
    else if(path.startsWith('/picket?'))return scheduled(result);
    else if(path.startsWith('/attendance?')&&result.length)return members.map(m=>({...result.find(r=>r.member_id===m.id),...m,member_id:m.id,status:result.find(r=>r.member_id===m.id)?.status||'unmarked'}));
  }
  return result;
}
const isAdmin=()=>state.session.user?.role==='admin';
function notice(message,error=false) {
  const toast=$('#toast');
  toast.textContent=message;
  toast.className=error?'visible error-toast':'visible';
  clearTimeout(noticeTimer);
  noticeTimer=setTimeout(()=>{toast.className='';},4200);
}
function revealItems(items){
  items.forEach((item,index)=>{
    item.style.setProperty('--entry-distance',(reduced.matches?3:12+Math.min(index,5)*4)+'px');
    item.classList.add('ui-enter');
  });
}
const reveals=new IntersectionObserver(entries=>{
  const visible=entries.filter(entry=>entry.isIntersecting).map(entry=>entry.target);
  revealItems(visible);
  visible.forEach(item=>reveals.unobserve(item));
},{threshold:0});
function startBackgroundVideo(){
  const film=root.querySelector('.club-film');
  if(!film)return;
  const hero=film.closest('.club-media');
  const fallback=()=>hero.classList.add('film-fallback');
  film.muted=true;
  film.playsInline=true;
  film.addEventListener('playing',()=>hero.classList.remove('film-fallback'));
  film.addEventListener('error',fallback);
  film.addEventListener('waiting',fallback);
  film.play().catch(fallback);
}
function watchSections(){
  reveals.disconnect();
  const elements=root.querySelectorAll('.club-intro h1,.club-lede,.auth-panel,.guide-grid article,.week-board,.quick-link,.ops-metric,.ops-panel,.page-head,.panel,.report,.empty,.admin-tabs,.section-head');
  for(const item of elements) reveals.observe(item);
}
function updateNavigation(page){
  for(const link of root.querySelectorAll('.sidebar nav a')){
    if(link.hash==='#/'+page) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('.crumb strong').textContent=pages.find(([slug])=>slug===page)[1];
  $('.layout').classList.remove('nav-open');
  $('.menu').setAttribute('aria-expanded','false');
}
function currentPage() {
  const requested=location.hash.match(/^#\/([a-z]+)$/)?.[1];
  return availablePages(state.session.user).some(([key])=>key===requested)?requested:'beranda';
}
const reportUrl=page=>page==='admin'?'/reports?pending=true':page==='piket'?'/reports?kind=piket':'/reports?kind=dokumentasi';
const json=(path,method,data)=>api(path,method,data);
async function paint({replace=false,append=false,direction=null}={}) {
  if(!state.session.user||state.session.user.lock) return;
  const version=++paintVersion, page=state.page, admin=isAdmin(), tab=state.tab;
  const operational=page==='dashboard';
  const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'});
  const needsOverview=operational||page==='beranda';
  const [overview,insights,queue,homeSwaps]=await Promise.all([
    needsOverview?(state.overview?.today===today&&!operational?state.overview:api('/overview')):{today},
    operational?api('/insights'):null,
    operational&&admin?api('/reports?pending=true'):[],
    page==='beranda'&&state.session.user.member_id?api('/picket-swaps'):null,
  ]);
  if(version!==paintVersion) return;
  if(needsOverview)state.overview=overview;
  state.insights=insights;
  const recentSaturday=new Date(overview.today+'T12:00:00Z');
  recentSaturday.setUTCDate(recentSaturday.getUTCDate()-(recentSaturday.getUTCDay()+1)%7);
  state.date ||= recentSaturday.toISOString().slice(0,10);
  const weekdayNow=new Date(overview.today+"T12:00:00Z").getUTCDay();
  state.day ||= weekdayNow >= 1 && weekdayNow <= 5 ? weekdayNow : 1;
  const day=state.day;
  let output,items,photos,canLoadMore;
  if(page==='beranda'){
    const swaps=homeSwaps;
    if(version!==paintVersion)return;
    state.homeKey=JSON.stringify([overview.today,overview.picket,swaps]);
    output=home(overview,admin,state.session.user,swaps);
  }
  if(page==='dashboard') {
    output=dashboard(overview,state.session.user,queue.slice(0,4),insights,state.period);
  }
  if(page==='absensi') {
    const date=state.date;
    const demo=state.session.user.owner_demo;
    const [roster,reports,policy]=await Promise.all([
      api('/attendance?roster=true&date='+date),
      demo?demoEvidence(state.session.user.username):api('/reports?kind=ekskul&date='+date),
      demo?{}:api('/attendance-policy'),
    ]);
    if(version!==paintVersion)return;
    items=roster;
    photos=demo?reports.filter(report=>report.kind==='ekskul'&&report.date===date):reports;
    state.latePolicy=policy;
    output=attendance(state,items,admin,photos);
  }
  if(page==='piket'){
    if(admin&&!state.session.user.owner_demo)api('/admin/members').catch(()=>{});
    const [week,swaps]=await Promise.all([api('/picket?day=week'),state.session.user.owner_demo?null:api('/picket-swaps')]);
    if(version!==paintVersion)return;
    state.swapKey=JSON.stringify(swaps);
    state.week=week;
    items=week.filter(row=>!row.day_of_week||row.day_of_week===day);
    output=picket(state,items,admin,!state.session.user.owner_demo,swaps);
  }
  if(page==='absensipiket'){
    if(!state.picketDate){
      const d=new Date(overview.today+'T12:00:00Z');
      if(weekdayNow===0||weekdayNow===6)d.setUTCDate(d.getUTCDate()-(weekdayNow===0?2:1));
      state.picketDate=d.toISOString().slice(0,10);
    }
    const daily=await api('/picket-attendance?date='+state.picketDate);
    if(version!==paintVersion)return;
    state.dutyDraft=daily.draft;
    items=daily.roster;photos=daily.photos;
    if(state.session.user.owner_demo){
      photos=(await demoEvidence(state.session.user.username)).filter(r=>r.kind==='piket'&&r.date===state.picketDate);
      if(photos.some(r=>r.present_ids))items=items.map(m=>({...m,status:photos.some(r=>r.present_ids?.includes(m.member_id))?'present':'absent',recorded_at:photos[0].created_at}));
    }
    output=picketAttendance(state.picketDate,items,photos,admin,daily.adjustments||[],!state.session.user.owner_demo,daily.can_upload,daily.draft);
  }
  if(page==='dokumentasi'||(page==='admin'&&tab==='queue')) {
    const cursor=append&&state.photos.length?'&before='+state.photos.at(-1).id:'';
    const key=page==='admin'?'queueDate':'galleryDate';
    const latest=!state[key]&&!state.session.user.owner_demo;
    photos=await api(reportUrl(page)+cursor+(latest?'&latest=true':state[key]?'&date='+state[key]:''));
    if(version!==paintVersion)return;
    if(latest){
      state[key]=photos[0]?.date||overview.today;
      // Reuse the first page under its resolved date.
      const entry=listsCache.get(reportUrl(page)+'&latest=true');
      if(entry)listsCache.set(reportUrl(page)+'&date='+state[key],entry);
    }
    canLoadMore=photos.length===24;
    if(append) photos=[...state.photos,...photos];
    if(page==='dokumentasi') output=gallery(photos,admin,state.galleryDate||overview.today);
    else output=adminPanel(tab,photos,state.session.user,state.queueDate||overview.today);
  }
  if(page==='admin'&&tab!=='queue') {
    items=await api('/admin/'+tab+(tab==='audit'&&state.auditDate?'?date='+state.auditDate:''));
    if(version!==paintVersion)return;
    if(tab==='audit'&&!state.auditDate){
      state.auditDate=items.length?new Date(items[0].created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'}):overview.today;
      items=items.filter(row=>new Date(row.created_at).toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'})===state.auditDate);
      const entry=listsCache.get('/admin/audit');
      if(entry)listsCache.set('/admin/audit?date='+state.auditDate,{until:entry.until,promise:Promise.resolve(items)});
    }
    output=adminPanel(tab,items,state.session.user,state.auditDate,state.memberFilters);
  }
  if(version!==paintVersion) return;
  {
    state.items=items||[];
    state.photos=photos||[];
    if(replace||!$('#main',root)||!$('.layout',root)) root.innerHTML=shell(state.session.user,state.session.demo,page);
    if(direction) updateNavigation(page);
    $('#main').removeAttribute('aria-busy');
    $('#main').innerHTML=output;
    startBackgroundVideo();
    if(direction){window.scrollTo(0,0);$('#main').focus({preventScroll:true});}
    if(replace) watchSections();
    else reveals.disconnect();
    if(canLoadMore===false) $('.more-report')?.remove();
    if(page==='absensi') drawAttendance();
    if(!state.session.user.owner_demo && !navigator.connection?.saveData){
      if(page==='absensi'&&admin)warm(['/admin/members'],version);
      if(page==='admin')warm(['/admin/members','/admin/users','/admin/audit'+(state.auditDate?'?date='+state.auditDate:'')],version);
      if(page==='absensipiket'){
        const dates=Array.from(root.querySelectorAll('[data-action^="picketDate:"]'),b=>b.dataset.action.split(':')[1]);
        const start=dates.indexOf(state.picketDate);
        const others=dates.slice(start+1).concat(dates.slice(0,start));
        warm(others.map(d=>'/picket-attendance?date='+d),version);
      }
    }
  }
}
// Limit background reads to two at a time and stop on navigation or sign-out.
async function warm(paths,version){
  while(paths.length&&version===paintVersion&&!document.hidden&&!state.session.user?.lock){
    const results=await Promise.allSettled(paths.splice(0,2).map(path=>api(path)));
    if(results.some(r=>r.status==='rejected'))return;
  }
}
function prepareNavigation(event){
  const user=state.session?.user;
  if(!user||user.lock||user.owner_demo||navigator.connection?.saveData||busy)return;
  const target=event.target.closest('a[href^="#/"]');
  if(!target)return;
  const page=target.hash.slice(2);
  if(page===state.page||!availablePages(user).some(([key])=>key===page))return;
  if(page==='piket')warm(['/picket?day=week','/picket-swaps'],paintVersion);
  if(page==='absensi'&&state.date)warm(['/attendance?roster=true&date='+state.date,'/reports?kind=ekskul&date='+state.date,'/attendance-policy'],paintVersion);
  if(page==='absensipiket'&&state.picketDate)warm(['/picket-attendance?date='+state.picketDate],paintVersion);
  if(page==='dokumentasi')warm([reportUrl(page)+(state.galleryDate?'&date='+state.galleryDate:'&latest=true')],paintVersion);
}
root.addEventListener('pointerdown',prepareNavigation);
root.addEventListener('focusin',prepareNavigation);
function drawAttendance() {
  const filter=$('#attendance-status');
  if(!filter) return;
  filter.value=state.statusFilter;
  const search=state.attendanceSearch.trim().toLocaleLowerCase('id');
  const visible=state.items.filter(x=>(!state.statusFilter||x.status===state.statusFilter)&&(!search||(x.full_name+' '+memberStudy(x)).toLocaleLowerCase('id').includes(search)));
  $('#attendance-list').innerHTML=attendanceTable(visible,isAdmin(),currentDate());
  $('#attendance-count').textContent=visible.length+' catatan';
}
async function navigate(first=false) {
  const next=currentPage();
  if(!state.session?.user || state.session.user.lock || (state.page===next&&!first)) return;


  state.page=next;
  try {
    if(!first && $('#main')){
      $('#main').removeAttribute('aria-busy');
      updateNavigation(next);
      $('#main').innerHTML='<header class="page-head"><h1>'+h(pages.find(([key])=>key===next)[1])+'</h1></header><p class="route-progress" role="status">Memuat data…</p>';
      window.scrollTo(0,0);
    }
    await paint({replace:first,direction:!first});
  } catch(error) {
    if(state.page===next){
      state.page='';
      if($('#main')) $('#main').innerHTML='<p class="empty">'+h(error.message)+' '+btn('Coba lagi','retryPage','outline')+'</p>';
      notice(error.message,true);
    }
  }
}
function showDialog(title,body,handler=null,submit='Simpan') {
  selectedForm=handler;
  dialog.className=title==='Verifikasi foto'?'wide':title==='Cari halaman'?'command-dialog':'';
  dialog.setAttribute('aria-labelledby','dialog-title');
  dialog.innerHTML=`<div class="dialog-head"><h2 id="dialog-title">${h(title)}</h2><button type="button" class="icon-button" data-action="close" aria-label="Tutup">${icon('x')}</button></div>
   <form id="modal-form"><div class="dialog-content">${body}<p id="form-error" role="alert" class="error" hidden></p></div>
   ${handler?`<div class="dialog-actions">${btn('Batal','close','outline')}<button class="btn primary" type="submit">${h(submit)}</button></div>`:''}</form>`;
  if(dialog.querySelector('.people'))dialog.querySelector('[type=submit]').disabled=true;
  if(!dialog.open) dialog.showModal();
}
function openCommand() {
  showDialog('Cari halaman',commandLinks(availablePages(state.session.user)));
  $('#command-search').focus();
}
const field=(label,control)=>'<label>'+label+control+'</label>';
const option=(value,label,selected=false)=>'<option value="'+h(value)+'" '+(selected?'selected':'')+'>'+h(label)+'</option>';
function memberSelect(rows,partner=false){
  const name=partner?'partner':'member_id';
  const choices=orderedMembers(rows.filter(m=>partner||m.is_active));
  return `<fieldset class="people"><legend>${partner?'Teman yang bertukar':'Pilih anggota'}</legend>
    <input type="search" autocomplete="off" aria-label="Cari anggota" placeholder="Cari nama, jurusan, atau kelas">
    <div class="people-list">${choices.map(m=>`<label>
      <span class="people-avatar">${h(initials(m.full_name))}</span>
      <span><strong>${h(m.full_name)}</strong><small>${h(m.division||'Tanpa jurusan')} · Kelas ${h(m.class_name)}</small></span>
      <input type="radio" name="${name}" value="${partner?m.member_id:m.id}" required>
    </label>`).join('')}</div>
    <small role="status">${choices.length} anggota</small></fieldset>`;
}
dialog.addEventListener('input',event=>{
  const picker=event.target.closest('.people');
  if(!picker)return;
  const query=picker.querySelector('input[type=search]').value.trim().toLowerCase();
  let count=0;
  for(const row of picker.querySelectorAll('label')){
    row.hidden=!row.querySelector('span:nth-child(2)').textContent.toLowerCase().includes(query);
    if(!row.hidden)count++;
    else row.querySelector('input').checked=false;
  }
  const selected=picker.querySelector('input:checked');
  picker.querySelector('[role=status]').textContent=selected?'Dipilih · '+selected.closest('label').querySelector('strong').textContent:count?count+' anggota':'Tidak ada anggota yang cocok';
  dialog.querySelector('[type=submit]').disabled=!selected;
});
const currentDate=()=>new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'});
function persist(path,method,makeBody) {
  return async values=>api(path,method,makeBody(values));
}
function slotField(member){
  const guidance=state.session.user.owner_demo?'Masukkan nomor contoh untuk mencoba penautan.':'Isi hanya jika sidik jari sudah tersimpan di sensor. Untuk mendaftarkan jari baru, simpan anggota dulu, lalu pilih Daftarkan sidik jari di Daftar Anggota.';
  return field('Nomor slot fingerprint (opsional)','<input name="fingerprint_id" type="number" min="1" max="65535" value="'+h(member?.fingerprint_id)+'">')+'<p class="hint">'+guidance+' Kosongkan untuk menyimpan anggota tanpa tautan.</p>';
}
async function openAction(action,value) {
  const item=state.items.find(x=>x.id===Number(value));
  if(action==='saturday-scan' && isAdmin()) {
    const active=value!=='close';
    await api('/attendance/session','PUT',{active,step:['start','checkout'].includes(value)?value:undefined});
    await paint();
    notice('Tahap presensi diperbarui.');
    return;
  }
  if(action==='earlyLeave'){
    showDialog('Izinkan pulang lebih awal',field('Alasan','<input name="reason" maxlength="300" required>'),persist('/attendance/early-leave','POST',v=>({member:Number(value),reason:v.reason})));
    return;
  }
  if(action==='newAccount'&&item){
    const stem=item.full_name.toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.+|\.+$/g,'').slice(0,24)||'anggota';
    const suggested=stem+'.'+item.id;
    showDialog('Buat akun '+item.full_name,
      field('Username','<input name="username" required autocomplete="off" autocapitalize="none" spellcheck="false" minlength="3" maxlength="40" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{2,39}" value="'+h(suggested)+'">')+
      field('Kata sandi awal (opsional)','<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" placeholder="Minimal 8 karakter">')+
      '<p class="hint">Username bisa diubah. Kosongkan kata sandi untuk membuatnya otomatis.</p>',
      persist('/admin/members/'+item.id+'/account','POST',v=>({username:v.username,password:v.password||undefined})),'Buat akun');
    return;
  }
  const memberUsername=item?.username||item?.picket_username;
  if(action==='editWebAccount'&&memberUsername&&isAdmin()){
    const names=item.full_name.toLowerCase().trim().split(/\s+/);
    const preferred=(names[0]==='muhammad'?names[1]:names[0])?.replace(/[^a-z0-9._-]/g,'');
    const suggested=preferred?.length>=3?preferred:memberUsername;
    showDialog('Ubah akun web '+item.full_name,
      field('Username','<input name="username" required minlength="3" maxlength="40" autocomplete="off" value="'+h(suggested)+'">')+
      field('Kata sandi baru','<input name="password" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>')+
      '<label><input type="checkbox" name="archive_duplicate"> Arsipkan akun pengunjung dengan nama yang sama jika username sudah dipakai</label>'+
      '<p class="hint">Perubahan ini mengakhiri sesi akun yang terdampak. Profil dan slot fingerprint tetap sama.</p>',
      persist('/admin/members/'+item.id+'/account','PATCH',v=>({username:v.username,password:v.password,archive_duplicate:v.archive_duplicate==='on'})),'Simpan');
    return;
  }
  if(action==='changePassword'){
    showDialog('Ubah kata sandi',field('Kata sandi saat ini','<input required type="password" autocomplete="current-password" name="current_password">')+field('Kata sandi baru','<input required minlength="8" maxlength="128" type="password" autocomplete="new-password" name="password">'),persist('/auth/change-password','POST',v=>v));
    return;
  }
  if(action==='changeRole'&&item){
    const role=item.role==='admin'?'viewer':'admin';
    showDialog('Ubah peran '+item.username,role==='admin'?'Berikan akses pengelolaan portal?':'Cabut hak admin akun ini?',persist('/admin/users/'+item.id+'/role','PATCH',()=>({role})));
    return;
  }
  if(action==='previewExcel'){
    state.preview={date:state.date,items:state.items.slice()};
    const {recapPreview}=await import('./export-attendance.js');
    showDialog('Rekap absensi · '+formatDate(state.preview.date),recapPreview(state.preview.items)+'<div class="dialog-actions">'+btn('Unduh Excel','exportExcel','primary')+btn('Cetak','printRecap','outline')+'</div>');
    dialog.classList.add('wide','recap-print');
    return;
  }
  if(action==='printRecap'){window.print();return;}
  if(action==='exportExcel'){
    const {exportAttendance}=await import('./export-attendance.js');
    await exportAttendance(state.preview.date,state.preview.items);return;
  }
  if(action==='latePolicy'){
    const policy=await api('/attendance-policy');
    showDialog('Aturan tiga keterlambatan','<p>Batas hadir mengikuti waktu admin menekan Mulai materi.</p>'+
      field('Konsekuensi yang harus diselesaikan','<textarea required minlength="3" maxlength="400" name="consequence">'+h(policy.consequence)+'</textarea>')+
      '<p>Setelah tiga tanggal terlambat, akses portal dan fingerprint dikunci sampai admin mengonfirmasi konsekuensi selesai.</p>',
      persist('/attendance-policy','PUT',v=>v));return;
  }
  if(action==='unlock'&&item?.lock_reason){
    showDialog('Buka akses '+item.full_name,'<p>'+h(item.lock_reason)+'</p><label><input name="completed" type="checkbox" required> Konsekuensi telah selesai</label>',persist('/admin/members/'+item.id+'/unlock','POST',()=>({completed:true})),'Buka akses');return;
  }
  if(action==='invite') {
    showDialog('Aktifkan akun',field('Username terdaftar','<input name="username" type="text" placeholder="anggota" required>')+
      field('Peran','<select name="role"><option value="viewer">Akses biasa</option>'+(state.session.user.super_admin?'<option value="admin">Admin</option>':'')+'</select>')+
      '<p class="hint">Pastikan identitas pemilik akun sebelum memberikan akses.</p>',persist('/admin/users','POST',x=>x),'Aktifkan akses');
  }
  if(action==='member'||action==='editMember'){
    const existing=action==='editMember'?item:null;
    const demo=state.session.user.owner_demo;
    showDialog(existing?'Edit anggota':'Tambah anggota',
      field('Nama lengkap','<input name="full_name" required maxlength="120" value="'+h(existing?.full_name)+'">')+
      (!existing&&!demo?field('Username yang sudah terdaftar (opsional)','<input name="existing_username" autocomplete="off" placeholder="Kosongkan untuk membuat akun baru">'):'')+
      field('Kelas','<input name="class_name" required maxlength="50" value="'+h(existing?.class_name)+'">')+
      field('Jurusan','<input name="division" required maxlength="80" value="'+h(existing?.division)+'">')+slotField(existing)+'<p class="hint">Anggota baru mendapat username dan kata sandi saat disimpan.</p>',
      persist('/admin/members'+(existing?'/'+existing.id:''),existing?'PATCH':'POST',values=>({...Object.fromEntries(Object.entries(values).filter(([,v])=>v!=='')),fingerprint_id:values.fingerprint_id?Number(values.fingerprint_id):null})));
  }
  if(action==='removeMember'&&item)showDialog('Hapus anggota','<p>Hapus '+h(item.full_name)+' dari daftar aktif dan cabut akses masuknya? Riwayat kehadiran tetap tersimpan.</p>',persist('/admin/members/'+item.id,'DELETE',()=>null),'Hapus anggota');
  if(action==='enroll' && item && isAdmin() && !state.session.user.owner_demo){
    const used=new Set(state.items.map(member=>member.fingerprint_id));
    let suggested=1;
    while(used.has(suggested)) suggested++;
    showDialog('Serial Monitor · Daftarkan sidik jari',
      '<p><strong>'+h(item.full_name)+'</strong></p>'+
      field('Nomor slot kosong','<input id="serial-slot" type="number" min="1" max="65535" required value="'+suggested+'">')+
      '<p class="hint">Sambungkan ESP32 lewat USB dan tutup Serial Monitor Arduino IDE agar port tersedia.</p>'+
      '<div class="dialog-actions"><button type="button" class="btn primary" id="serial-enroll">Kirim ENROLL via USB</button>'+
      '<button type="button" class="btn outline" id="serial-link" hidden>Tautkan slot ke anggota</button></div>'+
      '<p id="serial-status" role="status" class="hint">Pilih port ESP32 saat browser meminta izin.</p>'+
      '<pre id="serial-log" class="device-events serial-enrollment-log" aria-label="Output serial"></pre>');
    const slot=$('#serial-slot');
    const send=$('#serial-enroll');
    const link=$('#serial-link');
    const status=$('#serial-status');
    const log=$('#serial-log');
    const controller=new AbortController();
    let savedSlot;
    dialog.addEventListener('close',()=>controller.abort(),{once:true});
    send.addEventListener('click',async()=>{
      const number=slot.valueAsNumber;
      if(!slot.reportValidity()) return;
      if(used.has(number)){status.textContent='Slot ini sudah tertaut ke anggota. Pilih slot lain.';return;}
      send.disabled=slot.disabled=true;
      link.hidden=true;
      log.textContent='';
      status.textContent='Pilih port ESP32 untuk mengirim perintah.';
      try{
        const enrolled=await runSerialEnrollment({serial:navigator.serial,slot:number,signal:controller.signal,onLine:line=>{
          log.textContent=(log.textContent+'\n'+line).trimStart().slice(-6000);
          log.scrollTop=log.scrollHeight;
          if(line.startsWith('Tempel jari')) status.textContent='Tempel jari, lepas, lalu tempel kembali jari yang sama.';
        }});
        savedSlot=enrolled?number:undefined;
        link.hidden=!enrolled;
        status.textContent=enrolled?'Sensor berhasil menyimpan sidik jari. Kamu bisa menautkan slot ini ke anggota.':
          'Sensor menolak pendaftaran atau proses gagal. Periksa respons di bawah.';
      }catch(error){
        if(!controller.signal.aborted) status.textContent=error.name==='NotFoundError'?'Port belum dipilih. Coba lagi.':error.message;
      }finally{send.disabled=slot.disabled=false;}
    });
    link.addEventListener('click',async()=>{
      link.disabled=send.disabled=slot.disabled=true;
      try{
        await api('/admin/members/'+item.id+'/fingerprint','PATCH',{fingerprint_id:savedSlot});
        dialog.close();
        await paint();
        notice('Slot sidik jari berhasil ditautkan.');
      }catch(error){
        if(dialog.open) status.textContent=error.message;
        else notice('Slot tersimpan. Muat ulang daftar anggota.');
      }finally{link.disabled=send.disabled=slot.disabled=false;}
    });
    return;
  }
  if(action==='link'&&item) showDialog('Tautkan fingerprint',`<p>${h(item.full_name)}</p>`+
    slotField(item),
    persist('/admin/members/'+item.id+'/fingerprint','PATCH',x=>({fingerprint_id:x.fingerprint_id?Number(x.fingerprint_id):null})));
  if(action==='approve'&&item) showDialog('Aktifkan akun',`<p>Aktifkan akses <strong>${h(item.username)}</strong> sebagai ${item.role==='admin'?'Admin':'Pelihat'}? Pastikan kamu mengenal pemilik akun ini.</p>`,persist('/admin/users','POST',()=>({username:item.username,role:item.role})),'Aktifkan akses');
  if(action==='revoke'&&item) showDialog('Cabut akses akun',`<p>Akhiri semua sesi dan cabut akses <strong>${h(item.username)}</strong>?</p>`,persist('/admin/users/'+item.id,'DELETE',()=>null),'Cabut akses');
  if(action==='picket-remove'&&item) showDialog('Hapus jadwal petugas',`<p>Hapus <strong>${h(item.full_name)}</strong> dari jadwal hari ini?</p>`,persist('/picket/'+item.id,'DELETE',()=>null),'Hapus jadwal');
  if(action==='duty-account'&&item&&isAdmin())showDialog('Tautkan akun piket',
    '<p>Petugas: '+h(item.full_name)+'</p>'+field('Username akun aktif','<input name="username" value="'+h(item.picket_username||'')+'">')+'<p class="hint">Akun ini akan memakai jadwal petugas tersebut. Kosongkan untuk melepas tautan.</p>',
    persist('/admin/members/'+item.id+'/picket-account','PUT',x=>({username:x.username})));
  if(action==='swap-request'){
    const week=await api('/picket?day=week');
    const members=orderedMembers([...new Map(week.filter(m=>m.member_id!==state.session.user.member_id).map(m=>[m.member_id,m])).values()]);
    const dateInput=name=>'<input required type="date" min="'+h(currentDate())+'" name="'+name+'">';
    showDialog('Ajukan pertukaran piket',field('Tanggal jadwalmu',dateInput('own_date'))+
      memberSelect(members,true)+
      field('Tanggal jadwal teman',dateInput('partner_date')),persist('/picket-swaps','POST',x=>({...x,partner:Number(x.partner)})),'Kirim permintaan');
  }
  if(['swap-approve','swap-reject','review-approve','review-reject'].includes(action)){
    const review=action.startsWith('review-');
    const approve=action.endsWith('-approve');
    showDialog(approve?'Setujui pertukaran':'Tolak pertukaran',approve?(review?'Jadwal kedua petugas akan ditukar pada dua tanggal yang diajukan.':'Permintaan diteruskan ke admin. Jadwal tetap sampai admin menyetujui.'):'Kedua petugas tetap mengikuti jadwal semula.',persist((review?'/admin':'')+'/picket-swaps/'+value,'PATCH',()=>({state:approve?'approved':'rejected'})),approve?'Setujui':'Tolak');
  }
  if(action==='picket-add') {
    const members=await api('/admin/members'),day=state.day;
    showDialog('Tambah petugas piket',memberSelect(members),persist('/picket','POST',x=>({day,member_id:Number(x.member_id)})));
  }
  if(action==='picket-adjustment-remove' && /^\d+$/.test(value)) {
    showDialog('Batalkan perubahan jadwal','<p>Kembalikan jadwal untuk tanggal yang terkait?</p>',
      persist('/picket-adjustments/'+value,'DELETE',()=>null),'Batalkan perubahan');
  }
  if(action==='attendance') {
    const record=state.items.find(x=>x.member_id===Number(value));
    const members=record?null:await api('/admin/members');
    showDialog(record?'Koreksi kehadiran':'Catat kehadiran',(record?'<p class="selected-person"><strong>'+h(record.full_name)+'</strong><br>'+h(memberStudy(record))+'</p><input type="hidden" name="member_id" value="'+record.member_id+'">':memberSelect(members))+
      field('Tanggal','<input type="date" name="date" required '+(record?'readonly ':'')+'value="'+state.date+'">')+
      field('Status','<select name="status">'+['present','absent','excused','competition'].map((key,i)=>option(key,['Hadir','Tidak hadir','Izin','Lomba / Dispensasi'][i],key===record?.status)).join('')+'</select>')+
      '<div class="form-row">'+field('Jam masuk','<input type="time" name="check_in_time" value="'+(record?.check_in_time?.slice(0,5)||'')+'">')+
      field('Jam pulang','<input type="time" name="check_out_time" value="'+(record?.check_out_time?.slice(0,5)||'')+'">')+'</div>'+
      field('Catatan','<textarea name="notes" maxlength="400" rows="2">'+h(record?.notes)+'</textarea>'),
      persist('/attendance','PUT',x=>({...x,member_id:Number(x.member_id),check_in_time:x.check_in_time||null,check_out_time:x.check_out_time||null})));
    syncTimes();
  }
  if(action==='upload' && (value==='piket'||value==='ekskul')){
    const picket=value==='piket';
    const date=picket?state.picketDate:state.date;
    const categories=picket&&!state.session.user.owner_demo?(state.dutyDraft?[['after','Sesudah'],['group','Selfie']]:[['before','Sebelum']]):evidenceViews(value);
    let cameraFiles;
    showDialog(picket?(state.dutyDraft?'Selesai piket · foto sesudah dan selfie':'Mulai piket · foto sebelum'):'Unggah bukti ekskul',
      field(picket?'Tanggal piket':'Tanggal ekskul','<input type="date" name="date" readonly value="'+h(date)+'">')+
      attendanceCameraMarkup(categories)+
      '<p class="hint">'+(picket?'Pilih':'Ambil')+' 1–5 foto per kategori. Foto dikompresi otomatis dengan batas 4 MB per kiriman.</p>'+
      '<p class="hint">Diunggah sebagai '+h(state.session.user.name||state.session.user.username)+(state.session.user.owner_demo?'. Bukti demo tersimpan di browser ini.':'.')+'</p>',
      async(values,form)=>{
        const day=new Date(values.date+'T12:00:00Z').getUTCDay();
        if(picket?![1,2,3,4,5].includes(day):day!==6) throw Error(picket?'Pilih hari Senin sampai Jumat.':'Pilih tanggal Sabtu.');
        const groups=categories.map(([key])=>[key,cameraFiles(key)]);
        if(groups.some(([,files])=>files.length<1||files.length>5))
          throw Error(picket?'Pilih 1–5 foto untuk setiap kategori.':'Ambil 1–5 foto untuk setiap kategori.');
        const maxBytes=Math.floor(4_000_000/groups.reduce((total,[,files])=>total+files.length,0));
        const payload=new FormData();let size=0;
        payload.set('date',values.date);
        if(picket) payload.set('stage',state.dutyDraft?'finish':'before');
        for(const [key,files] of groups){
          for(const file of files){
            const image=await compress(file,maxBytes);size+=image.size;
            payload.append(key,image,file.name);
          }
        }
        if(size>4_000_000) throw Error('Total foto terlalu besar. Pilih foto berukuran lebih kecil.');
        if(state.session.user.owner_demo) await saveDemoEvidence(state.session.user,payload,state.items,value);
        else await api(picket?'/picket-reports':'/attendance-reports','POST',payload);
      },'Kirim bukti');
    cameraFiles=bindAttendanceCamera(dialog,categories);
    return;
  }
  if(action==='upload') {
    const doc=value==='dokumentasi';
    showDialog(doc?'Unggah dokumentasi':'Unggah bukti piket',
      field('Tanggal kegiatan','<input name="date" type="date" required value="'+currentDate()+'">')+
      (doc?field('Jurusan','<input name="division" required maxlength="80" placeholder="Contoh: Teknik Pemesinan">'):'')+
      field('Keterangan','<textarea name="caption" required minlength="3" maxlength="500" rows="3" placeholder="Siapa yang hadir dan apa kegiatannya?"></textarea>')+
      field('Pilih file foto','<input type="file" accept="image/*" name="photo">')+
      field('Atau ambil dari kamera HP','<input type="file" accept="image/*" capture="environment" name="camera">')+
      '<p class="hint">Jika keduanya terisi, foto kamera yang dipakai. Foto dikompresi otomatis.</p>',
      async(values,form)=>{
        const photo=[form.elements.camera.files[0],form.elements.photo.files[0]].find(Boolean);
        if(!photo) throw new Error('Pilih atau ambil foto terlebih dahulu.');
        const payload=new FormData();
        for(const key of ['date','division','caption']) if(values[key]) payload.append(key,values[key]);
        payload.append('kind',value);
        payload.append('photo',await compress(photo),'laporan.webp');
        await api('/reports','POST',payload);
      },'Unggah foto');
  }
  if(action==='photo') {
    const source=document.querySelector('[data-action="photo:'+Number(value)+'"] img');
    if(source) showDialog('Foto laporan','<img class="full-photo" src="'+h(source.dataset.full||source.getAttribute('src'))+'" alt="'+h(source.alt)+'"><p>'+h(source.alt)+'</p>');
  }
  if(action==='review') {
    const {report,attendance:matches,allAttendance,picket:planned}=await api('/admin/reports/'+Number(value)+'/context');
    showDialog('Verifikasi foto',`<div class="review-grid"><section>${report.participants||report.kind==='ekskul'?evidenceImages(report):'<img class="full-photo" src="'+h(report.photo_url)+'" alt="Foto laporan">'}${report.participants?'<p>Petugas: '+h(report.participants)+'</p>':''}<h3>${h(report.caption)}</h3><p>${formatDate(report.date,true)} · Diunggah oleh ${h(report.uploader_name||report.submitted_by_username)}</p>${badge(report.verification_status)}</section><section><h3>${report.kind==='piket'?'Kehadiran piket':'Absensi pembanding'}</h3>${report.kind==='piket'?matches.map(m=>'<p>'+h(m.full_name)+' · '+badge(m.status)+'</p>').join('')||empty('Belum ada catatan piket.'):attendanceTable(matches)}${allAttendance.length>matches.length?'<details><summary>Seluruh absensi tanggal ini</summary>'+attendanceTable(allAttendance)+'</details>':''}${report.kind==='ekskul'?'':'<h3>Petugas terjadwal</h3>'+roster(planned)}</section></div>`+
      field('Keputusan','<select name="status" required><option value="">Pilih keputusan</option><option value="approved">Disetujui</option><option value="rejected">Perlu revisi</option></select>')+
      field('Catatan verifikasi','<textarea name="note" maxlength="500" rows="2" placeholder="Wajib jika perlu revisi"></textarea>'),
      persist('/admin/reports/'+report.id,'PATCH',x=>x),'Simpan keputusan');
  }
}
function syncTimes() {
  const form=$('#modal-form');
  if(!form?.elements.check_in_time) return;
  const present=form.elements.status.value==='present';
  form.elements.check_in_time.disabled=!present;
  form.elements.check_out_time.disabled=!present;
  form.elements.check_in_time.required=present;
}
function showRecovery(code,username=''){
  showDialog(username?'Kode pemulihan · '+username:'Kode pemulihan', '<p>'+(username?'Sampaikan kode secara privat setelah identitas pemilik akun diperiksa. Berlaku 15 menit.':'Simpan kode sekali pakai ini di tempat pribadi untuk memulihkan akunmu.')+'</p><label>Kode pemulihan<input readonly value="'+h(code)+'" style="width:100%" /></label>'+btn('Sudah disimpan','close','primary'));
}
function renderAccount(mode) {
  root.innerHTML=login(state.session.demo,mode,state.session.approval);
  startBackgroundVideo();
  watchSections();
}
root.addEventListener('submit',async event=>{
  const form=event.target;
  if(form.id!=='account-form') return;
  event.preventDefault();
  const submit=form.querySelector('[type=submit]');
  if(submit.disabled) return;
  const values=Object.fromEntries(new FormData(form));
  const signup=form.dataset.mode==='signup';
  const originalLabel=submit.textContent;
  submit.disabled=true;
  submit.textContent=signup?'Mendaftarkan…':'Memeriksa…';
  form.setAttribute('aria-busy','true');
  try {
    const result=await api('/auth/'+form.dataset.mode,'POST',values);
    if(result.recovery) {
      renderAccount('signin');
      const next=$('#account-form');
      next.elements.username.value=values.username;
      next.querySelector('.auth-message').textContent=signup?(result.status==='active'?'Akun terdaftar dan sudah aktif. Silakan masuk.':'Akun terdaftar dan menunggu persetujuan admin. Kamu bisa masuk setelah disetujui.'):'Kata sandi sudah diganti. Silakan masuk kembali.';
      showRecovery(result.recovery);

    } else {state.page='';await getSession();}
  } catch(error) {form.querySelector('.auth-message').textContent=error.message;}
  finally {submit.disabled=false;submit.textContent=originalLabel;form.removeAttribute('aria-busy');}
});
async function getSession(boot=false) {
  invalidateLists();
  state.week=null;
  state.session=await api('/session');
  if(!state.session.user) {state.page='';renderAccount('signin');return;}
  const lock=state.session.user.lock;
  if(lock){
    ++paintVersion;
    if(dialog.open)dialog.close();
    state.page='locked';
    state.overview=null;
    root.innerHTML=`<main class="content"><section class="panel" role="alert" style="max-width:34rem;margin:10vh auto;padding:2rem">
      <p>ELITE · ${h(state.session.user.username)}</p><h1>Akun terkunci</h1>
      <p>${Number(lock.violations)} keterlambatan belum diselesaikan. Akses terkunci setelah 3 kali terlambat dalam satu tahun kalender.</p>
      <h2>Konsekuensi</h2><p style="white-space:pre-wrap;overflow-wrap:anywhere">${h(lock.lock_reason)}</p>
      <p>Setelah selesai, hubungi admin untuk membuka akses.</p>
      ${btn('Periksa akses','check-lock','primary')} ${btn('Keluar','logout','outline')}
    </section></main>`;
    return;
  }
  if(boot) {
    state.page=currentPage();
    await paint({replace:true});
  } else await navigate(true);
}
document.addEventListener('click',async event=>{
  const image=event.target.closest('[data-evidence]');
  if(image){
    event.preventDefault();
    const photo=image.querySelector('img');
    const full=image.href;
    if(dialog.open){window.open(full,'_blank','noopener');return;}
    showDialog(photo.alt,'<img class="full-photo" alt="'+h(photo.alt)+'" src="'+h(photo.src)+'">');return;
  }
  const route=event.target.closest('.command-links a');
  if(route) {dialog.close();return;}
  const button=event.target.closest('[data-action]');
  if(!button||busy) return;
  const [action,value]=button.dataset.action.split(':');
  if(action==='day'&&state.page==='piket'){
    const day=Number(value);
    if(!state.week||day===state.day)return;
    ++paintVersion;
    state.day=day;
    state.items=state.week.filter(row=>!row.day_of_week||row.day_of_week===day);
    for(const tab of button.parentElement.querySelectorAll('button'))tab.setAttribute('aria-pressed',String(tab===button));
    $('#day-roster').innerHTML=dayRoster(day,state.items,isAdmin());
    return;
  }
  if(['adminTab','picketDate'].includes(action)){
    if(action==='adminTab'&&state.page!=='admin'){state.tab=value;location.hash='/admin';return;}
    const key=action==='adminTab'?'tab':action;
    if(String(state[key])===value&&!$('#main')?.hasAttribute('aria-busy'))return;
    const previous=state[key];
    state[key]=value;
    const main=$('#main');
    main.setAttribute('aria-busy','true');
    button.setAttribute('aria-busy','true');
    button.dataset.loading='true';
    const expected=paintVersion+1;
    try{await paint();}
    catch(error){if(expected===paintVersion){state[key]=previous;notice(error.message,true);}}
    finally{
      button.removeAttribute('aria-busy');
      delete button.dataset.loading;
      if(expected===paintVersion)main.removeAttribute('aria-busy');
    }
    return;
  }
  if($('#main')?.hasAttribute('aria-busy')&&button.closest('#main'))return;
  try {
    if(action==='check-lock')return await getSession(true);
    if(action==='authMode') {renderAccount(value);$('#account-form input').focus();return;}
    if(action==='close') return dialog.close();
    if(action==='menu') {
      const opened=$('.layout').classList.toggle('nav-open');
      button.setAttribute('aria-expanded',opened);
      return;
    }
    if(action==='retryPage') return navigate();
    if(action==='command') return openCommand();
    if(action==='period') {
      state.period=Number(value);
      const container=$('#attendance-trend');
      container.innerHTML=trendChart(state.insights.trend,state.period);
      container.querySelector('[aria-pressed=true]').focus({preventScroll:true});
      return;
    }
    if(action==='chartDay') {
      for(const bar of document.querySelectorAll('.trend-bar')) bar.setAttribute('aria-pressed',bar===button);
      const { date,value:present,excused }=button.dataset;
      $('.trend-selection').textContent=date+' · '+present+' hadir · '+excused+' izin atau dispensasi';
      return;
    }
    if(action==='recovery'){
      const person=state.items.find(p=>p.id===Number(value));
      if(!person)return;
      busy=true;
      const result=await api('/admin/users/'+person.id+'/recovery','POST',{});
      showRecovery(result.recovery,person.username);
      return;
    }
    busy=true;
    if(action==='demoRole' && state.session.user?.owner_demo){
      await json('/demo/role/'+value,'POST',null);
      if(value==='viewer' && state.page==='admin') history.replaceState(null,'',location.pathname+location.search+'#/dashboard');
      state.tab='queue';
      await getSession(true);
      return;
    }
    if(action==='logout') {
      if(dialog.open) dialog.close();
      await json('/auth/logout','POST',null);
      state.page='';
      Object.assign(state,{tab:'queue',overview:null,items:[],photos:[],galleryDate:'',queueDate:'',auditDate:'',date:'',picketDate:'',preview:null});
      history.replaceState(null,'',location.pathname+'#/beranda');
      return await getSession();
    }
    if(action==='more') return await paint({append:true});
    button.setAttribute('aria-busy','true');
    button.style.opacity='.65';
    try{await openAction(action,value);}
    finally{button.removeAttribute('aria-busy');button.style.opacity='';}
  } catch(error) {notice(error.message,true);}
  finally {busy=false;}
});
document.addEventListener('input',event=>{
  if(event.target.id==='attendance-search') {state.attendanceSearch=event.target.value;drawAttendance();}
  if(event.target.id==='command-search') {
    const query=event.target.value.trim().toLocaleLowerCase('id');
    const links=[...dialog.querySelectorAll('.command-links a')];
    for(const link of links) link.hidden=!link.textContent.toLocaleLowerCase('id').includes(query);
    $('.command-empty').hidden=links.some(link=>!link.hidden);
  }
});
document.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&state.session?.user&&!state.session.user.lock&&!dialog.open) {
    event.preventDefault();
    openCommand();
  }
  if(event.key==='Enter'&&event.target.id==='command-search') {
    event.preventDefault();
    dialog.querySelector('.command-links a:not([hidden])')?.click();
  }
});
document.addEventListener('change',async event=>{
  if(event.target.id==='picket-date'){
    const date=event.target.value;
    if(![1,2,3,4,5].includes(new Date(date+'T12:00:00Z').getUTCDay())){event.target.value=state.picketDate;notice('Pilih Senin sampai Jumat.',true);return;}
    state.picketDate=date;
    try{await paint();}catch(error){notice(error.message,true);}return;
  }
  if(event.target.name==='status') {
    syncTimes();
    const note=$('#modal-form')?.elements.note;
    if(note) note.required=event.target.value==='rejected';
  }
  if(event.target.id==='member-filter-grade'||event.target.id==='member-filter-division'){
    const key=event.target.id==='member-filter-grade'?'grade':'division';
    state.memberFilters[key]=event.target.value;
    $('#member-directory-results').innerHTML=memberDirectoryResults(state.items,state.session.user,state.memberFilters);
    return;
  }
  if(event.target.id==='attendance-status') {state.statusFilter=event.target.value;drawAttendance();}
  if(event.target.id==='attendance-date'&&event.target.value) {
    if(new Date(event.target.value+'T12:00:00Z').getUTCDay()!==6){event.target.value=state.date;notice('Pilih hari Sabtu untuk melihat absensi ekskul.',true);return;}
    state.date=event.target.value;
    try { await paint(); } catch(error) { notice(error.message,true); }
  }
});
dialog.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!selectedForm||busy) return;
  const form=event.target,submit=event.submitter,error=$('#form-error');
  const values=Object.fromEntries(new FormData(form).entries());
  busy=true;
  error.hidden=true;
  if(submit) submit.disabled=true;
  try {
    const saved=await selectedForm(values,form);
    dialog.close();
    if(saved?.recovery)showRecovery(saved.recovery);
    if(saved?.password)showDialog('Akun anggota berhasil dibuat','<p>Berikan kredensial ini kepada anggota. Kata sandi hanya ditampilkan sekali.</p>'+field('Username','<input readonly value="'+h(saved.username)+'">')+field('Kata sandi awal','<input readonly value="'+h(saved.password)+'">'));
    notice('Perubahan tersimpan.');
    try {await paint();} catch(failure) {notice('Tersimpan. Muat ulang untuk memperbarui tampilan.',true);}
  } catch(failure) {error.textContent=failure.message;error.hidden=false;}
  finally {busy=false;if(submit)submit.disabled=false;}
});
dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
$('.skip').addEventListener('click',event=>{
  event.preventDefault();
  const main=$('#main');
  main?.focus();
  main?.scrollIntoView({block:'start'});
});
window.addEventListener('hashchange',()=>navigate());
let fetchingMembers=false;
function viewingMembers(){
  return !document.querySelector('#main[aria-busy=true]') && state.session?.user?.role==='admin' && state.page==='admin' && state.tab==='members' && !document.hidden && !dialog.open && !busy;
}
async function refreshMembers(){
  if(!viewingMembers()||fetchingMembers)return;
  fetchingMembers=true;
  const version=paintVersion;
  try{
    const members=await api('/admin/members');
    if(version!==paintVersion||!viewingMembers()||JSON.stringify(members)===JSON.stringify(state.items))return;
    state.items=members;
    $('#main').innerHTML=adminPanel('members',members,state.session.user,undefined,state.memberFilters);
  }finally{fetchingMembers=false;}
}
document.addEventListener('visibilitychange',()=>{invalidateLists();refreshMembers().catch(()=>{});});
let polling=false;
setInterval(async()=>{
  if(polling||document.querySelector('#main[aria-busy=true]')||!state.session?.user||document.hidden||busy) return;
  polling=true;
  const version=paintVersion;
  try {
    if(state.session.user.member_id){
      const session=await api('/session');
      if(version!==paintVersion||busy||!state.session?.user)return;
      if(!session.user || JSON.stringify(session.user.lock)!==JSON.stringify(state.session.user.lock))return await getSession(true);
      if(session.user.lock)return;
    }
    if(dialog.open||busy)return;
    if(state.page==='piket'&&!state.session.user.owner_demo){
      const [week,swaps]=await Promise.all([api('/picket?day=week'),api('/picket-swaps')]);
      if(version===paintVersion&&!busy&&!dialog.open&&(JSON.stringify(swaps)!==state.swapKey||JSON.stringify(week)!==JSON.stringify(state.week)))await paint();
      return;
    }
    if(state.page==='admin'&&state.tab==='members'){await refreshMembers();return;}
    if(!['dashboard','beranda','absensi','absensipiket'].includes(state.page))return;
    if(state.page==='beranda'&&!state.session.user.member_id)return;
    const overview=['absensi','absensipiket'].includes(state.page)
      ? {today:currentDate()} : await api('/overview').catch(error=>{
      const panel=$('#device-status');
      if(version===paintVersion&&panel){
        panel.dataset.stale='true';
        panel.querySelector('[data-device-state]').textContent='Status terbaru belum dapat dimuat';
      }
      throw error;
    });
    if(version!==paintVersion||!state.session?.user)return;
    if(state.page==='beranda'&&state.session.user.member_id){
      const swaps=await api('/picket-swaps');
      const key=JSON.stringify([overview.today,overview.picket,swaps]);
      if(version===paintVersion&&!busy&&!dialog.open&&key!==state.homeKey){
        state.homeKey=key;state.overview=overview;
        $('#main').innerHTML=home(overview,isAdmin(),state.session.user,swaps);
        startBackgroundVideo();
      }
      return;
    }
    if(overview.summary){
      const previous=state.overview;
      const sessionChanged=JSON.stringify(overview.saturday_scan)!==JSON.stringify(state.overview?.saturday_scan);
      state.overview=overview;
      const sessionPanel=$('#saturday-scan');
      if(sessionPanel&&sessionChanged&&!busy) sessionPanel.outerHTML=saturdayScanPanel(overview.saturday_scan);
      const rate=overview.summary.members?Math.round(overview.summary.present/overview.summary.members*100):0;
      for (const [key,value] of Object.entries({present:overview.summary.present,members:overview.summary.members,rate,picket:overview.picket.length,pending:overview.summary.pending,reports:overview.reports.length})) {
        const element=document.querySelector('[data-kpi="'+key+'"]');
        if(element && value!==undefined) element.textContent=value;
      }
      const panel=$('#device-status');
      if(panel&&isAdmin()&&(panel.dataset.stale||JSON.stringify(overview.device)!==JSON.stringify(previous?.device))){
        const history=panel.querySelector('details');
        const restoreFocus=history?.querySelector('summary')===document.activeElement;
        const scrollTop=history?.querySelector('ul')?.scrollTop||0;
        panel.outerHTML=devicePanel(overview.device,Boolean(history?.open));
        const updated=$('#device-status details');
        if(updated?.open) updated.querySelector('ul').scrollTop=scrollTop;
        if(restoreFocus) updated?.querySelector('summary')?.focus({preventScroll:true});
      }
      const activity=$('#recent-activity');
      if(activity) {
        const insights=await api('/insights');
        if(activity.isConnected) {
          if(JSON.stringify(insights.activity)!==JSON.stringify(state.insights?.activity))activity.innerHTML=recentActivity(insights.activity);
          const chart=$('#attendance-trend');
          const selected=chart.querySelector('.trend-bar[aria-pressed=true]');
          const trendChanged=JSON.stringify(insights.trend)!==JSON.stringify(state.insights?.trend);
          if(trendChanged && !chart.contains(document.activeElement) && selected?.closest('.today-bar')) chart.innerHTML=trendChart(insights.trend,state.period);
          state.insights=insights;
          if(JSON.stringify(overview.picket)!==JSON.stringify(previous?.picket))$('#today-roster').innerHTML=roster(overview.picket);
        }
      }
    }
    if(state.page==='absensi' && state.date===overview.today) {
      const date=state.date,items=await api('/attendance?roster=true&date='+date);
      if(state.page==='absensi' && state.date===date && !dialog.open && JSON.stringify(items)!==JSON.stringify(state.items)) {state.items=items;drawAttendance();}
    }
    if(state.page==='absensipiket' && state.picketDate===overview.today && !state.session.user.owner_demo) {
      const date=state.picketDate,version=paintVersion;
      const daily=await api('/picket-attendance?date='+date);
      if(version===paintVersion&&!dialog.open&&(Boolean(document.querySelector('[data-action="upload:piket"]'))!==daily.can_upload||Boolean(daily.draft)!==Boolean(state.dutyDraft))){await paint();return;}
      const {roster}=daily;
      if(version===paintVersion && state.page==='absensipiket' && state.picketDate===date && !dialog.open &&
         JSON.stringify(roster)!==JSON.stringify(state.items)) {
        state.items=roster;
        $('#picket-recap').innerHTML=picketRecap(roster);
      }
    }
  } catch(error) {
    try {
      const session=await api('/session');
      if(!session.user||session.user.lock) await getSession();
    } catch { /* Browser may be offline. */ }
  } finally {polling=false;}
},12000);
applyMotion();
getSession(true).catch(()=>{
  if($('.restore-header')){
    const main=$('#main');
    main.removeAttribute('aria-busy');
    main.className='content';
    main.innerHTML='<p>Sesi belum bisa diperiksa. Periksa koneksi, lalu coba lagi.</p><button class="btn outline" type="button">Coba lagi</button>';
    main.querySelector('button').addEventListener('click',()=>location.reload());
    return;
  }
  state.session={user:null,demo:false};
  renderAccount('signin');
  notice('Koneksi ke layanan anggota sedang terganggu.',true);
});

root.addEventListener('change',event=>{const key={'gallery-date':'galleryDate','queue-date':'queueDate','audit-date':'auditDate'}[event.target.id];if(key&&event.target.value){state[key]=event.target.value;paint().catch(e=>notice(e.message,true));}});
