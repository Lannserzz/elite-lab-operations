import svgFiles from './icons.js';
export function icon(name,size=20) {
  return (svgFiles['/node_modules/lucide/icons/'+name+'.svg']||'').replace('<svg','<svg aria-hidden="true"').replace('width="24"','width="'+size+'"').replace('height="24"','height="'+size+'"');
}
export const h=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export const initials=name=>String(name??'ELITE').trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
export const shortTime=value=>value?.slice(0,5)||'—';
export const formatDate=(value,full=false)=>new Intl.DateTimeFormat('id-ID',{...(full?{weekday:'long'}:{}),day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Jakarta'}).format(new Date(value+'T12:00:00+07:00'));
export const days=['Senin','Selasa','Rabu','Kamis','Jumat'];
export function memberStudy(member) {
  const major=['Programming','Elektronik','Mekanik'].includes(member.division)?'':member.division;
  if(major && (' '+member.class_name.toLowerCase()+' ').includes(' '+major.toLowerCase()+' '))return member.class_name;
  return [member.class_name,major].filter(Boolean).join(' · ');
}
export const labels={present:'Hadir',absent:'Tidak hadir',unmarked:'Belum tercatat',excused:'Izin',competition:'Lomba / Dispensasi',pending:'Menunggu Cek Admin',approved:'Disetujui',rejected:'Perlu Revisi',admin:'Admin',viewer:'Pelihat'};
export const badge=status=>'<span class="badge '+h(status)+'"><i></i>'+h(labels[status]??status)+'</span>';
export const tags=values=>values.map(value=>'<option>'+h(value)+'</option>').join('');
export const empty=(message)=>'<p class="empty">'+h(message)+'</p>';
export const btn=(label,action,style='primary',glyph='')=>'<button type="button" class="btn '+style+'" data-action="'+action+'">'+(glyph?icon(glyph,17):'')+h(label)+'</button>';
export function roster(items) {
  if(!items.length) return empty('Belum ada petugas terjadwal.');
  return '<ul class="roster">'+items.map(x=>'<li><span class="avatar">'+h(initials(x.full_name))+'</span><span><strong>'+h(x.full_name)+'</strong><small>'+h(memberStudy(x))+'</small></span></li>').join('')+'</ul>';
}
const attendanceEvidenceViews=[['before','Sebelum'],['after','Sesudah']];
export function evidenceViews(kind){
  return kind==='ekskul'?attendanceEvidenceViews:[...attendanceEvidenceViews,['group','Foto bersama']];
}
export function evidenceImages(r){
  const layout=r.kind==='ekskul'?' attendance-evidence':'';
  return '<div class="evidence-strip'+layout+'">'+evidenceViews(r.kind).map(([key,category])=>{
    const label=r.evidence_member_id&&key==='group'?'Selfie':category;
    const local=r.demoImages?.[key];
    const urls=local?(Array.isArray(local)?local:[local]):Array.from({length:r.photo_counts?.[key]||1},
      (_,index)=>r.photo_url+'?view='+key+(index?'&position='+(index+1):''));
    return '<figure><figcaption>'+label+(urls.length>1?' · '+urls.length+' foto':'')+'</figcaption>'+
      urls.map((url,index)=>{
        const caption=label+(urls.length>1?' '+(index+1):'');
        return '<a href="'+h(url)+'" data-evidence><img loading="lazy" src="'+h(local?url:url+'&size=thumb')+'" alt="'+h(caption)+'"></a>';
      }).join('')+'</figure>';
  }).join('')+'</div>';
}
export function reports(items,isAdmin=false) {
  if(!items.length) return empty('Belum ada laporan foto.');
  return '<div class="report-grid">'+items.map(r=>'<article class="report">'+(r.participants||r.kind==='ekskul'?evidenceImages(r):'<button class="report-image" type="button" data-action="photo:'+r.id+'" aria-label="Buka foto '+h(r.caption)+'"><img src="'+h(r.photo_url)+'?size=thumb" data-full="'+h(r.photo_url)+'" loading="lazy" width="480" height="260" alt="'+h(r.caption)+'"></button>')+'<div class="report-body"><div class="report-meta"><span>'+h(r.kind==='piket'?'Piket':r.kind==='ekskul'?'Ekskul Sabtu':r.division)+'</span><span>'+formatDate(r.date)+'</span></div><h3>'+h(r.caption)+'</h3>'+(r.participants?'<p>Petugas: '+h(r.participants)+'</p>':'')+'<small>Diunggah oleh '+h(r.uploader_name||r.submitted_by_username)+'</small><div class="report-status">'+badge(r.verification_status)+(isAdmin&&!r.demoImages&&r.verification_status==='pending'?btn('Periksa','review:'+r.id,'outline','shield-check'):'')+'</div>'+(r.verification_note?'<p class="note">'+h(r.verification_note)+'</p>':'')+'</div></article>').join('')+'</div>';
}
