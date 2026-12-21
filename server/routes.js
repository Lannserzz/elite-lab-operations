import {dutyMember,registerSwaps} from './picket-swaps.js';
import {evaluateLate} from './discipline.js';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { z } from 'zod';
import { admin,fail,token,digest,passwordHash,usernameField } from './auth.js';
import { first,rows,localDate,weekday } from './db.js';
import { datedPicket,lockPicketDate } from './picket.js';
import { saturdaySession } from './saturday-session.js';
import { recordAdminChange } from './operations.js';

const date=z.iso.date();
const division=z.string().trim().min(1).max(80);
const role=z.enum(['admin','viewer']);
const kind=z.enum(['piket','dokumentasi']);
const reportKind=z.enum([...kind.options,'ekskul']);
const id=z.coerce.number().int().min(1).max(2147483647);
const time=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const upload=multer({limits:{fileSize:5*1024*1024,fields:4,files:1,fieldSize:2048}});
const slot=z.number().int().min(1).max(65535).nullable();
const memberFields=z.object({fingerprint_id:slot.optional(),full_name:z.string().trim().min(2).max(120),class_name:z.string().trim().min(1).max(50),division});
const attendanceQuery=`SELECT a.id,a.member_id,a.date::text,a.check_in_time,a.check_out_time,a.method,a.status,a.notes,
  m.full_name,m.class_name,m.division FROM attendances a JOIN members m ON m.id=a.member_id WHERE a.date=$1 ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`;
const picketQuery=`SELECT p.id,p.day_of_week,m.id AS member_id,m.full_name,m.class_name,m.division FROM picket_schedules p
  JOIN members m ON m.id=p.member_id WHERE p.day_of_week BETWEEN 1 AND 5 AND ($1::int IS NULL OR p.day_of_week=$1) AND m.is_active ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`;
const capturedQuery=`SELECT a.*,adjustment.id IS NOT NULL AS temporary FROM picket_attendance a
  LEFT JOIN picket_adjustments adjustment ON adjustment.member_id=a.member_id AND adjustment.to_date=a.date
  WHERE a.date=$1 ORDER BY lower(a.division),lower(a.class_name),lower(a.full_name),a.member_id`;
// Daftar petugas satu tanggal. Setelah ada laporan foto daftar dibekukan (salinan saat laporan). Sebelum itu, baris hasil scan
// digabung dengan jadwal sehingga petugas yang belum scan tampil sebagai belum tercatat, bukan tidak hadir.
async function picketRoster(q,day){
  const [captured,scheduled]=await Promise.all([rows(q,capturedQuery,day),datedPicket(q,day)]);

  const seen=new Set(captured.map(item=>item.member_id));
  const planned=scheduled.filter(item=>!seen.has(item.member_id));
  const key=item=>[item.division,item.class_name,item.full_name].join('\u0000').toLowerCase();
  return [...captured,...planned].sort((x,y)=>key(x).localeCompare(key(y))||x.member_id-y.member_id);
}
const reportQuery=`SELECT id,kind,date::text,division,caption,verification_status,verification_note,verified_by_username,verified_at,submitted_by_username,uploader_name,participants,evidence_member_id,created_at,
  '/api/reports/' || id || '/photo' AS photo_url,
  (SELECT jsonb_object_agg(extra.category,extra.total) FROM (
    SELECT category,1+count(*)::int AS total FROM picket_report_photos WHERE report_id=reports.id GROUP BY category
  ) extra) AS photo_counts FROM reports`;

async function encodePhoto(file){
    try {
      const source=sharp(file.buffer,{limitInputPixels:32_000_000});
      const {format,pages}=await source.metadata();
      if(!['jpeg','png','webp','heif'].includes(format)||pages>1) throw Error();
      return await source.rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true}).webp({quality:78}).toBuffer();
    } catch { throw fail(415,'Gunakan foto JPEG, PNG, HEIC, atau WebP yang dapat dibuka.'); }
}

export function registerRoutes(app,db,cfg) {
  app.use('/api', (req,res,next)=>{
    if(req.user.role==='admin'||req.user.owner_demo)return next();
    const publicRead=req.method==='GET' && (/^\/reports(?:\/\d+\/photo)?$/.test(req.path)||['/overview','/report-dates'].includes(req.path));
    if(!req.user.member_id&&!publicRead)throw fail(403,'Fitur ini khusus anggota.');
    if(req.path==='/insights')throw fail(403,'Ringkasan ini khusus admin.');
    next();
  });
  app.get('/api/overview',async(req,res)=>{
    const today=localDate().date;
    if(req.user.role!=='admin'){
      const reports=await rows(db,reportQuery+" WHERE kind='dokumentasi' AND verification_status='approved' ORDER BY date DESC,id DESC LIMIT 3");
      return res.json({today,device:null,summary:{},picket:req.user.member_id?await datedPicket(db,today):[],reports});
    }
    const [summary,device,picket,reports,session]=await Promise.all([
      first(db,`SELECT (SELECT count(*)::int FROM members WHERE is_active) AS members,
        (SELECT count(*)::int FROM attendances a JOIN members m ON m.id=a.member_id WHERE a.date=$1 AND a.status='present' AND m.is_active) AS present,
        (SELECT count(*)::int FROM reports WHERE verification_status='pending') AS pending,
        (SELECT count(*)::int FROM members WHERE is_active AND fingerprint_id IS NULL) AS unenrolled`,today),
      req.user.role==='admin'?first(db,`SELECT id,last_seen,sensor_ready,
        (last_seen IS NOT NULL AND last_seen>now()-interval '90 seconds') AS online,
        (SELECT coalesce(jsonb_agg(log ORDER BY log.created_at DESC,log.event_id DESC),'[]'::jsonb) FROM (
          SELECT event_id,created_at,fingerprint_id,response->>'name' AS name,response->>'mode' AS mode,
                 response->>'status' AS status,response->>'type' AS type
          FROM scan_events WHERE device_id=devices.id ORDER BY created_at DESC,event_id DESC LIMIT 20
        ) log) AS events FROM devices WHERE id=$1`,cfg.device):null,
      datedPicket(db,today),
      rows(db,reportQuery+' ORDER BY date DESC,id DESC LIMIT 3'),
      req.user.role==='admin'?saturdaySession(db,cfg.device,today):null,
    ]);
    res.json({today,summary,device,picket,reports,saturday_scan:{available:weekday(today)===6,active:Boolean(session),
      started_at:session?.started_at,checkout_open:session?.checkout_open,opened_at:session?.opened_at,opened_by:session?.opened_by}});

  });
  app.put('/api/attendance/session',admin,async(req,res)=>{
    const {active,step}=z.object({active:z.boolean(),step:z.enum(['start','checkout']).optional()}).parse(req.body);
    await db.transaction(async tx=>{
      // Shares the device row lock with fingerprint submissions.
      await first(tx,'SELECT id FROM devices WHERE id=$1 FOR UPDATE',cfg.device);
      const {date:today}=localDate();
      if(weekday(today)!==6) throw fail(400,'Sesi fingerprint ekskul hanya dapat diatur pada hari Sabtu WIB.');
      if(step){
        const condition=step==='start'?'started_at IS NULL':'started_at IS NOT NULL AND NOT checkout_open';
        const started=new Date().toISOString();
        const assignment=step==='start'?'started_at=$3':'checkout_open=true';
        const changed=await first(tx,'UPDATE saturday_scan_sessions SET '+assignment+' WHERE device_id=$1 AND date=$2 AND '+condition+' RETURNING session_id',cfg.device,today,...(step==='start'?[started]:[]));
        if(!changed)throw fail(409,'Tahap sesi sudah berubah.');
        if(step==='start')await rows(tx,'INSERT INTO material_days(date,started_at) VALUES($1,$2) ON CONFLICT(date) DO NOTHING',today,started);
      }else if(active){
        await rows(tx,`INSERT INTO saturday_scan_sessions(device_id,date,session_id,opened_by,started_at)
          VALUES($1,$2,$3,$4,(SELECT started_at FROM material_days WHERE date=$2)) ON CONFLICT(device_id,date) DO NOTHING`,cfg.device,today,randomUUID(),req.user.username);
      }else await rows(tx,'DELETE FROM saturday_scan_sessions WHERE device_id=$1 AND date=$2',cfg.device,today);
    });
    res.json({active});
  });
  app.post('/api/attendance/early-leave',admin,async(req,res)=>{
    const {member,reason}=z.object({member:id,reason:z.string().trim().min(1).max(300)}).parse(req.body);
    const day=localDate().date;
    if(!await saturdaySession(db,cfg.device,day))throw fail(409,'Sesi Sabtu belum dibuka.');
    const saved=await first(db,"UPDATE attendances SET early_leave=$3 WHERE date=$1 AND member_id=$2 AND status='present' AND check_out_time IS NULL RETURNING id",day,member,reason);
    if(!saved)throw fail(409,'Anggota belum hadir atau sudah pulang.');
    res.sendStatus(204);
  });
  app.get('/api/attendance-policy',async(req,res)=>res.json(await first(db,'SELECT cutoff,consequence FROM attendance_policy WHERE id=1')||{}));
  app.put('/api/attendance-policy',admin,async(req,res)=>{
    const policy=z.object({cutoff:time.optional(),consequence:z.string().trim().min(3).max(400)}).parse(req.body);
    await rows(db,'INSERT INTO attendance_policy(id,cutoff,consequence) VALUES(1,$1,$2) ON CONFLICT(id) DO UPDATE SET cutoff=excluded.cutoff,consequence=excluded.consequence',policy.cutoff||'13:15',policy.consequence);
    res.sendStatus(204);
  });
  app.post('/api/admin/members/:id/unlock',admin,async(req,res)=>{
    const memberId=id.parse(req.params.id);
    if(req.body?.completed!==true)throw fail(400,'Konfirmasi penyelesaian konsekuensi.');
    await db.transaction(async tx=>{
      const m=await first(tx,'UPDATE members SET lock_reason=NULL WHERE id=$1 AND lock_reason IS NOT NULL RETURNING id',memberId);
      if(!m)throw fail(409,'Anggota tidak sedang terkunci.');
      await rows(tx,"UPDATE attendances SET late_resolved=true WHERE member_id=$1 AND status='present' AND check_in_time>late_after",memberId);
    });res.sendStatus(204);
  });
  app.get('/api/attendance',async(req,res)=>{
    const day=date.parse(req.query.date??localDate().date);
    if(req.user.role==='admin' && (req.query.roster!=='true'||weekday(day)!==6)) return res.json(await rows(db,attendanceQuery,day));
    res.json(await rows(db,`SELECT a.id,m.id AS member_id,$1::date::text AS date,
      (SELECT count(*)::int FROM attendances v WHERE v.member_id=m.id AND v.status='present' AND v.check_in_time>v.late_after AND NOT v.late_resolved AND extract(year FROM v.date)=extract(year FROM $1::date)) AS late_count,a.early_leave,a.late_after,m.lock_reason,a.check_in_time,a.check_out_time,a.method,a.notes,coalesce(a.status,'unmarked') AS status,
      m.full_name,m.class_name,m.division FROM members m
      LEFT JOIN attendances a ON a.member_id=m.id AND a.date=$1
      WHERE (m.is_active OR a.id IS NOT NULL) AND ($2::int IS NULL OR m.id=$2) ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`,day,req.user.role==='admin'?null:req.user.member_id));
  });
  app.put('/api/attendance',admin,async(req,res)=>{
    const item=z.object({member_id:id,date,status:z.enum(['present','absent','excused','competition']),check_in_time:time.nullable(),check_out_time:time.nullable(),notes:z.string().trim().max(400)}).parse(req.body);
    if (weekday(item.date)!==6) throw fail(400,'Absensi ekskul hanya untuk hari Sabtu.');
    if ((item.status==='present' && !item.check_in_time) || (item.status!=='present' && (item.check_in_time||item.check_out_time)) || (item.check_out_time && item.check_out_time<item.check_in_time)) throw fail(400,'Periksa jam masuk dan pulang.');
    await db.transaction(async tx=>{
      const member=await first(tx,'SELECT full_name FROM members WHERE id=$1 AND is_active FOR UPDATE',item.member_id);
      if (!member) throw fail(404,'Anggota aktif tidak ditemukan.');
      const saved=await first(tx,`INSERT INTO attendances(member_id,date,status,check_in_time,check_out_time,notes,method)
        VALUES ($1,$2,$3,$4,$5,$6,'manual') ON CONFLICT (member_id,date) DO UPDATE SET status=excluded.status,
        check_in_time=excluded.check_in_time,check_out_time=excluded.check_out_time,notes=excluded.notes,last_scan_at=NULL RETURNING id`,
        item.member_id,item.date,item.status,item.check_in_time,item.check_out_time,item.notes);
      await evaluateLate(tx,item.member_id,item.date);
      await recordAdminChange(tx,req.user,'attendance_saved',saved.id,member.full_name+' · '+item.date+' · '+({present:'Hadir',absent:'Tidak hadir',excused:'Izin',competition:'Dispensasi'}[item.status]));
    });
    res.json({ok:true});
  });
  app.get('/api/picket',async(req,res)=>res.json(await rows(db,picketQuery,req.query.day==='week'?null:z.coerce.number().int().min(1).max(5).parse(req.query.day))));
  app.post('/api/picket',admin,async(req,res)=>{
    const item=z.object({day:z.number().int().min(1).max(5),member_id:id}).parse(req.body);
    const result=await first(db,`INSERT INTO picket_schedules(day_of_week,member_id)
      SELECT $1,id FROM members WHERE id=$2 AND is_active ON CONFLICT DO NOTHING RETURNING id`,item.day,item.member_id);
    if (!result) throw fail(409,'Anggota sudah dijadwalkan atau tidak aktif.');
    res.status(201).json(result);
  });
  app.delete('/api/picket/:id',admin,async(req,res)=>{
    await rows(db,'DELETE FROM picket_schedules WHERE id=$1',id.parse(req.params.id));
    res.sendStatus(204);
  });
  async function checkPicketAdjustment(tx,item) {
    const dates=[item.from_date,item.to_date].filter(Boolean).sort();
    for(const day of dates) await lockPicketDate(tx,day);
    if(await first(tx,`SELECT 1 FROM reports WHERE kind='piket' AND before_photo IS NOT NULL AND date=ANY($1::date[])
      UNION ALL SELECT 1 FROM picket_attendance WHERE member_id=$2 AND date=ANY($1::date[]) LIMIT 1`,dates,item.member_id)){
      throw fail(409,'Jadwal tidak dapat diubah setelah presensi anggota atau laporan foto tercatat.');
    }
  }
  registerSwaps(app,db,checkPicketAdjustment);
  app.post('/api/picket-adjustments',admin,(_req,_res)=>{throw fail(410,'Gunakan pertukaran antaranggota.');});
  app.delete('/api/picket-adjustments/:id',admin,async(req,res)=>{
    const adjustmentId=id.parse(req.params.id);
    await db.transaction(async tx=>{
      const item=await first(tx,'SELECT member_id,from_date::text,to_date::text,swap_id FROM picket_adjustments WHERE id=$1',adjustmentId);
      if(!item) return;
      if(item.swap_id)throw fail(409,'Kedua jadwal terikat pada pertukaran yang disetujui.');
      await first(tx,'SELECT id FROM members WHERE id=$1 FOR NO KEY UPDATE',item.member_id);
      await checkPicketAdjustment(tx,item);
      await rows(tx,'DELETE FROM picket_adjustments WHERE id=$1',adjustmentId);
    });
    res.sendStatus(204);
  });
  const photoScope="(kind='dokumentasi' AND verification_status='approved' OR submitted_by_username=";
  app.get('/api/report-dates',async(req,res)=>{
    const category=reportKind.optional().parse(req.query.kind);
    const pending=req.query.pending==='true';
    if(pending&&req.user.role!=='admin')throw fail(403,'Khusus admin.');
    const dates=await rows(db,'SELECT DISTINCT date::text AS date FROM reports WHERE ($1::text IS NULL OR kind=$1) AND ($2::boolean OR '+photoScope+"$3)) AND (NOT $4 OR verification_status='pending') ORDER BY date DESC",category??null,req.user.role==='admin',req.user.username,pending);
    res.json(dates.map(r=>r.date));
  });
  app.get('/api/reports',async(req,res)=>{
    const query=z.object({kind:reportKind.optional(),latest:z.literal('true').optional(),date:date.optional(),pending:z.enum(['true']).optional(),before:id.optional()}).parse(req.query);
    if(query.pending && req.user.role!=='admin') throw fail(403,'Antrean khusus admin.');
    res.json(await rows(db,reportQuery+` WHERE ($1::text IS NULL OR kind=$1)
      AND ($2::boolean = false OR verification_status='pending') AND ($3::integer IS NULL OR id<$3)
      AND ($4::date IS NULL OR date=$4) AND ($5 OR (kind='dokumentasi' AND verification_status='approved' OR submitted_by_username=$6))
      AND (NOT $7::boolean OR date=(SELECT max(r.date) FROM reports r
        WHERE ($1::text IS NULL OR r.kind=$1) AND (NOT $2 OR r.verification_status='pending')
        AND ($5 OR (r.kind='dokumentasi' AND r.verification_status='approved' OR r.submitted_by_username=$6))))
      ORDER BY id DESC LIMIT 24`,query.kind??null,Boolean(query.pending),query.before??null,query.date??null,req.user.role==='admin',req.user.username,Boolean(query.latest)));
  });
  async function sendPhoto(req,res,bytes){
    const image=Buffer.from(bytes);
    res.type('image/webp').send(req.query.size==='thumb'?await sharp(image).resize(320,240,{fit:'inside',withoutEnlargement:true}).webp({quality:65}).toBuffer():image);
  }
  app.get('/api/reports/:id/photo',async(req,res,next)=>{
    const view=z.enum(['group','before','after']).parse(req.query.view??'group');
    const position=z.coerce.number().int().min(1).max(5).parse(req.query.position??1);
    const reportId=id.parse(req.params.id);
    if(req.user.role!=='admin'&&!await first(db,'SELECT 1 FROM reports WHERE id=$1 AND '+photoScope+'$2)',reportId,req.user.username))throw fail(404,'Foto tidak ditemukan.');
    if(position>1){
      const extra=await first(db,'SELECT photo_data FROM picket_report_photos WHERE report_id=$1 AND category=$2 AND position=$3',reportId,view,position);
      if(!extra) throw fail(404,'Foto tidak ditemukan.');
      return sendPhoto(req,res,extra.photo_data);
    }
    const column=req.query.view===undefined
      ?"CASE WHEN kind='ekskul' THEN coalesce(photo_data,before_photo) ELSE photo_data END"
      :{before:'before_photo',after:'after_photo',group:'photo_data'}[view];
    const report=await first(db,'SELECT kind,photo_key,demo_asset,'+column+' AS photo_data FROM reports WHERE id=$1',reportId);
    if(!report) throw fail(404,'Foto tidak ditemukan.');
    if(report.photo_data) return sendPhoto(req,res,report.photo_data);
    if(view!=='group') throw fail(404,'Foto tidak ditemukan.');
    const path=report.demo_asset ? join(cfg.root,'server','demo-assets',report.photo_key+'.webp') : join(cfg.storage,report.kind,report.photo_key);
    if(req.query.size==='thumb')return res.type('image/webp').send(await sharp(path).resize(320,240,{fit:'inside',withoutEnlargement:true}).webp({quality:65}).toBuffer());
    res.set('Content-Type','image/webp');
    res.sendFile(path,{cacheControl:false},error=>{if(error) next(error);});
  });
  app.get('/api/picket-attendance',async(req,res)=>{
    const day=date.parse(req.query.date);
    if(weekday(day)<1||weekday(day)>5)throw fail(400,'Pilih hari kerja.');
    const [roster,photos,adjustments,member]=await Promise.all([
      picketRoster(db,day),
      rows(db,reportQuery+" WHERE kind='piket' AND date=$1 AND ($2 OR submitted_by_username=$3) ORDER BY id DESC",day,req.user.role==='admin',req.user.username),
      rows(db,`SELECT a.id,a.swap_id,a.from_date::text,a.to_date::text,m.full_name,m.division,m.class_name
      FROM picket_adjustments a JOIN members m ON m.id=a.member_id
      WHERE a.from_date=$1 OR a.to_date=$1 ORDER BY lower(m.full_name),a.id`,day),
      dutyMember(db,req.user)
    ]);
    const mine=roster.find(row=>row.member_id===member?.id);
    const draft=member&&await first(db,'SELECT 1 FROM duty_evidence_drafts WHERE member_id=$1 AND date=$2',member.id,day);
    const can_upload=day===localDate().date && mine?.method==='fingerprint' && !mine.report_id;
    res.json({roster:req.user.role==='admin'?roster:roster.filter(row=>row.member_id===member?.id),photos,adjustments,can_upload:Boolean(can_upload),draft:Boolean(draft)});
  });
  const attendanceCategories=['before','after'];
  const picketCategories=[...attendanceCategories,'group'];
  const maxPhotos=5;
  const evidenceFields=categories=>multer({
    limits:{files:categories.length*maxPhotos,fileSize:4_000_000,fields:2,fieldSize:2048},
  }).fields(categories.map(name=>({name,maxCount:maxPhotos})));
  async function encodeEvidence(req,categories){
    const groups=categories.map(category=>[category,req.files?.[category]??[]]);
    if(groups.some(([,files])=>!files.length)) throw fail(400,'Pilih minimal satu foto untuk setiap kategori.');
    if(groups.flatMap(([,files])=>files).reduce((total,file)=>total+file.size,0)>4_000_000)
      throw fail(400,'Total foto dalam satu kiriman maksimal 4 MB.');
    const photos={};
    for(const [category,files] of groups){
      const encoded=[];
      for(const file of files) encoded.push(await encodePhoto(file));
      photos[category]=encoded;
    }
    return photos;
  }
  async function saveEvidence(tx,{kind:reportKind,day,user,photos,participants=null,snapshot=null}){
    const {before:[before],after:[after],group:[group]=[]}=photos;
    const report=await first(tx,`INSERT INTO reports(kind,date,caption,photo_key,submitted_by_username,uploader_name,
      participants,picket_snapshot,before_photo,after_photo,photo_data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11) RETURNING id`,
      reportKind,day,reportKind==='piket'?'Bukti piket':'Bukti kegiatan ekskul',randomUUID()+'.webp',
      user.username,user.name,participants,snapshot===null?null:JSON.stringify(snapshot),before,after,group??null);
    for(const [category,images] of Object.entries(photos)){
      for(const [offset,photo] of images.slice(1).entries()){
        await rows(tx,'INSERT INTO picket_report_photos(report_id,category,position,photo_data) VALUES($1,$2,$3,$4)',
          report.id,category,offset+2,photo);
      }
    }
    return report;
  }
  app.post('/api/attendance-reports',evidenceFields(attendanceCategories),async(req,res)=>{
    const day=date.parse(req.body.date);
    if(weekday(day)!==6) throw fail(400,'Bukti kegiatan ekskul hanya untuk hari Sabtu.');
    const photos=await encodeEvidence(req,attendanceCategories);
    const report=await db.transaction(tx=>saveEvidence(tx,{kind:'ekskul',day,user:req.user,photos}));
    res.status(201).json(report);
  });
  app.post('/api/picket-reports',evidenceFields(picketCategories),async(req,res)=>{
    const day=date.parse(req.body.date);
    const start=req.body.stage==='before';
    const member=await dutyMember(db,req.user);
    if(!member||day!==localDate().date)throw fail(403,'Khusus petugas hari ini.');
    const categories=start?['before']:['after','group'];
    if(Object.keys(req.files||{}).some(key=>!categories.includes(key)))throw fail(400,'Kategori foto tidak sesuai tahap.');
    const photos=await encodeEvidence(req,categories);
    const result=await db.transaction(async tx=>{
      await lockPicketDate(tx,day);
      const mark=await first(tx,"SELECT * FROM picket_attendance WHERE member_id=$1 AND date=$2 AND method='fingerprint' AND status='present' FOR UPDATE",member.id,day);
      if(!mark||!(await datedPicket(tx,day,member.id)).length)throw fail(403,'Scan fingerprint sesuai jadwal terlebih dahulu.');
      if(mark.report_id)throw fail(409,'Bukti milikmu sudah terkirim.');
      if(start){
        if(await first(tx,'SELECT 1 FROM duty_evidence_drafts WHERE member_id=$1 AND date=$2',member.id,day))throw fail(409,'Foto sebelum sudah tersimpan.');
        for(const [position,image] of photos.before.entries())await rows(tx,'INSERT INTO duty_evidence_drafts(member_id,date,position,image) VALUES($1,$2,$3,$4)',member.id,day,position,image);
      }else{
        const drafts=await rows(tx,'SELECT image FROM duty_evidence_drafts WHERE member_id=$1 AND date=$2 ORDER BY position',member.id,day);
        if(!drafts.length)throw fail(409,'Ambil foto sebelum terlebih dahulu.');
        await rows(tx,'DELETE FROM duty_evidence_drafts WHERE member_id=$1 AND date=$2',member.id,day);
        const report=await saveEvidence(tx,{kind:'piket',day,user:req.user,photos:{...photos,before:drafts.map(row=>Buffer.from(row.image))},participants:mark.full_name,snapshot:[mark]});
        await rows(tx,'UPDATE reports SET evidence_member_id=$2 WHERE id=$1',report.id,member.id);
        await rows(tx,'UPDATE picket_attendance SET report_id=$3 WHERE member_id=$1 AND date=$2',member.id,day,report.id);
        return report;
      }
      return {draft:true};
    });
    res.status(201).json(result);
  });
  app.post('/api/reports',admin,upload.single('photo'),async(req,res)=>{
    const item=z.object({kind,date,division:division.optional(),caption:z.string().trim().min(3).max(500)}).parse(req.body);
    if(item.kind!=='dokumentasi')throw fail(403,'Gunakan alur kamera setelah scan piket.');
    if(!req.file||!item.division)throw fail(400,'Pilih foto dan jurusan.');
    const output=await encodePhoto(req.file);
    const result=await first(db,'INSERT INTO reports(kind,date,division,caption,photo_key,submitted_by_username,photo_data) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id',
      item.kind,item.date,item.division,item.caption,randomUUID()+'.webp',req.user.username,output);
    res.status(201).json(result);
  });
  app.get('/api/admin/reports/:id/context',admin,async(req,res)=>{
    const report=await first(db,reportQuery+' WHERE id=$1',id.parse(req.params.id));
    if(!report) throw fail(404,'Laporan tidak ditemukan.');
    const [attendance,snapshot]=await Promise.all([report.kind==='piket'?rows(db,'SELECT full_name,class_name,division,member_id,status FROM picket_attendance WHERE date=$1 ORDER BY lower(division),lower(class_name),lower(full_name),member_id',report.date):rows(db,attendanceQuery,report.date),first(db,'SELECT picket_snapshot FROM reports WHERE id=$1',report.id)]);
    const picket=report.kind==='ekskul'?[]:snapshot?.picket_snapshot??await datedPicket(db,report.date);
    const planned = new Set(picket.map(item=>item.member_id));
    const comparison=report.kind==='piket'?attendance.filter(item=>planned.has(item.member_id)):report.kind==='ekskul'?attendance:attendance.filter(item=>item.division===report.division);
    res.json({report,attendance:comparison,allAttendance:attendance,picket});
  });
  app.patch('/api/admin/reports/:id',admin,async(req,res)=>{
    const item=z.object({status:z.enum(['approved','rejected']),note:z.string().trim().max(500)}).parse(req.body);
    if(item.status==='rejected' && !item.note) throw fail(400,'Isi catatan revisi.');
    const reportId=id.parse(req.params.id);
    await db.transaction(async tx=>{
      const result=await first(tx,`UPDATE reports SET verification_status=$2,verification_note=$3,verified_by_username=$4,verified_at=now()
        WHERE id=$1 AND verification_status='pending' RETURNING caption`,reportId,item.status,item.note,req.user.username);
      if(!result) throw fail(409,'Laporan sudah diperiksa atau tidak ditemukan.');
      await recordAdminChange(tx,req.user,item.status==='approved'?'report_approved':'report_revision',reportId,result.caption);
    });
    res.json({id:reportId});
  });
  app.get('/api/admin/members',admin,async(req,res)=>res.json(await rows(db,'SELECT m.*,(SELECT pu.username FROM picket_accounts p JOIN users pu ON pu.id=p.user_id WHERE p.member_id=m.id) AS picket_username,u.username,u.status AS account_status FROM members m LEFT JOIN users u ON u.id=m.user_id WHERE m.is_active ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id')));
  async function provisionMember(tx,memberId,name,existingUsername,credentials={}){
    if(existingUsername){
      const user=await first(tx,"SELECT id FROM users WHERE username=$1 AND role='viewer' AND status='active' AND NOT owner_demo FOR UPDATE",usernameField.parse(existingUsername));
      if(!user)throw fail(404,'Akun pengunjung aktif tidak ditemukan.');
      const linked=await first(tx,'SELECT 1 FROM members WHERE user_id=$1 UNION ALL SELECT 1 FROM picket_accounts WHERE user_id=$1 LIMIT 1',user.id);
      if(linked)throw fail(409,'Username sudah tertaut ke profil. Gunakan profil yang sudah ada.');
      await rows(tx,'UPDATE members SET user_id=$2 WHERE id=$1',memberId,user.id);
      return {id:memberId,username:existingUsername};
    }
    const username=credentials.username??('anggota.'+randomUUID().slice(0,12));
    if(username===cfg.adminUsername||username===cfg.demoUsername)throw fail(409,'Username sudah digunakan. Pilih username lain.');
    const password=credentials.password??token().slice(0,16);
    const hash=await passwordHash(password);
    const user=await first(tx,"INSERT INTO users(username,name,password_hash,role,status) VALUES($1,$2,$3,'viewer','active') ON CONFLICT(username) DO NOTHING RETURNING id",username,name,hash);
    if(!user)throw fail(409,'Username sudah digunakan. Pilih username lain.');
    await rows(tx,'UPDATE members SET user_id=$2 WHERE id=$1',memberId,user.id);
    return {id:memberId,username,password};
  }
  app.post('/api/admin/members',admin,async(req,res)=>{
    const item=memberFields.parse(req.body);
    const created=await db.transaction(async tx=>{
      const member=await first(tx,"INSERT INTO members(full_name,class_name,division,fingerprint_id,fingerprint_device,source) VALUES($1,$2,$3,$4,$5,'admin') RETURNING id",item.full_name,item.class_name,item.division,item.fingerprint_id??null,item.fingerprint_id?cfg.device:null);
      return provisionMember(tx,member.id,item.full_name,req.body.existing_username);
    });
    res.status(201).json(created);
  });
  app.post('/api/admin/members/:id/account',admin,async(req,res)=>{
    const credentials=z.object({username:usernameField.optional(),password:z.string().min(8).max(128).optional(),existing_username:usernameField.optional()}).parse(req.body??{});
    if(credentials.existing_username&&(credentials.username||credentials.password))throw fail(400,'Pilih membuat akun baru atau menautkan akun yang sudah ada.');
    const result=await db.transaction(async tx=>{
      const member=await first(tx,'SELECT id,full_name,user_id FROM members WHERE id=$1 AND is_active FOR UPDATE',id.parse(req.params.id));
      if(!member||member.user_id||await first(tx,'SELECT 1 FROM picket_accounts WHERE member_id=$1',member.id))throw fail(409,'Anggota sudah memiliki akun atau tidak aktif.');
      return provisionMember(tx,member.id,member.full_name,credentials.existing_username,credentials);
    });
    res.status(201).json(result);
  });
  app.patch('/api/admin/members/:id/account',admin,async(req,res)=>{
    const memberId=id.parse(req.params.id);
    const {username,password,archive_duplicate}=z.object({
      username:usernameField,password:z.string().min(8).max(128),archive_duplicate:z.boolean().default(false),
    }).parse(req.body);
    if(req.user.owner_demo)throw fail(403,'Gunakan akun admin asli.');
    if(username===cfg.adminUsername||username===cfg.demoUsername)throw fail(409,'Username ini dicadangkan.');
    const hash=await passwordHash(password);
    await db.transaction(async tx=>{
      const member=await first(tx,`SELECT m.full_name,COALESCE(m.user_id,(SELECT p.user_id FROM picket_accounts p WHERE p.member_id=m.id)) AS account_id
        FROM members m WHERE m.id=$1 AND m.is_active FOR UPDATE`,memberId);
      if(!member?.account_id)throw fail(404,'Akun web anggota tidak ditemukan.');
      const accounts=await rows(tx,'SELECT id,username,name,role,status,owner_demo FROM users WHERE id=$1 OR username=$2 ORDER BY id FOR UPDATE',member.account_id,username);
      const account=accounts.find(u=>u.id===member.account_id);
      if(account?.role!=='viewer'||account.owner_demo||account.status!=='active')throw fail(409,'Akun ini tidak bisa diubah melalui daftar anggota.');
      const duplicate=accounts.find(u=>u.username===username&&u.id!==account.id);
      if(duplicate){
        const sameName=(value)=>value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
        if(!archive_duplicate)throw fail(409,'Username sudah dipakai akun lain.');
        if(duplicate.role!=='viewer'||duplicate.owner_demo||sameName(duplicate.name)!==sameName(member.full_name)){
          throw fail(409,'Akun pemilik username ini bukan akun pengunjung dengan nama anggota yang sama.');
        }
        const linked=await first(tx,`SELECT 1 FROM members WHERE user_id=$1 AND is_active
          UNION ALL SELECT 1 FROM picket_accounts p JOIN members m ON m.id=p.member_id
          WHERE p.user_id=$1 AND m.is_active LIMIT 1`,duplicate.id);
        if(linked)throw fail(409,'Username sudah tertaut pada anggota aktif lain.');
        await rows(tx,`UPDATE users SET username=$2,status='inactive',recovery_hash=NULL,recovery_expires=NULL WHERE id=$1`,
          duplicate.id,'arsip.'+randomUUID().replaceAll('-',''));
        await rows(tx,'DELETE FROM sessions WHERE user_id=$1',duplicate.id);
        await recordAdminChange(tx,req.user,'access_revoked',duplicate.id,'Akun ganda diarsipkan · '+username);
      }
      await rows(tx,'UPDATE users SET username=$2,password_hash=$3,recovery_hash=NULL,recovery_expires=NULL WHERE id=$1',account.id,username,hash);
      await rows(tx,'DELETE FROM sessions WHERE user_id=$1',account.id);
      await recordAdminChange(tx,req.user,'access_granted',account.id,'Username diubah · '+account.username+' → '+username);
    });
    res.sendStatus(204);
  });
  app.patch('/api/admin/members/:id',admin,async(req,res)=>{
    const item=memberFields.parse(req.body);
    await db.transaction(async tx=>{
      const member=await first(tx,'UPDATE members SET full_name=$2,class_name=$3,division=$4 WHERE id=$1 AND is_active RETURNING user_id',id.parse(req.params.id),item.full_name,item.class_name,item.division);
      if(!member) throw fail(404,'Anggota tidak ditemukan.');
      if(item.fingerprint_id!==undefined) await rows(tx,'UPDATE members SET fingerprint_id=$2,fingerprint_device=$3 WHERE id=$1',id.parse(req.params.id),item.fingerprint_id,item.fingerprint_id?cfg.device:null);
      if(member.user_id) await rows(tx,'UPDATE users SET name=$2 WHERE id=$1 AND NOT owner_demo',member.user_id,item.full_name);
    });
    res.sendStatus(204);
  });
  app.delete('/api/admin/members/:id',admin,async(req,res)=>{
    await db.transaction(async tx=>{
      const member=await first(tx,'UPDATE members SET is_active=false,fingerprint_device=NULL,fingerprint_id=NULL WHERE id=$1 AND is_active RETURNING user_id',id.parse(req.params.id));
      if(!member)throw fail(404,'Anggota tidak ditemukan.');
      if(member.user_id){
        const account=await first(tx,'SELECT role FROM users WHERE id=$1 FOR UPDATE',member.user_id);
        if(account.role==='admin')throw fail(409,'Ubah peran admin sebelum menghapus anggota.');
        await rows(tx,"UPDATE users SET status='inactive' WHERE id=$1 AND NOT owner_demo",member.user_id);
        await rows(tx,'DELETE FROM sessions WHERE user_id=$1',member.user_id);
      }
    });
    res.sendStatus(204);
  });
  app.patch('/api/admin/members/:id/fingerprint',admin,async(req,res)=>{
    const item=z.object({fingerprint_id:z.number().int().min(1).max(65535).nullable()}).parse(req.body);
    const memberId=id.parse(req.params.id);
    await db.transaction(async tx=>{
      const result=await first(tx,'UPDATE members SET fingerprint_id=$2,fingerprint_device=$3 WHERE id=$1 AND is_active RETURNING full_name',memberId,item.fingerprint_id,item.fingerprint_id?cfg.device:null);
      if(!result) throw fail(404,'Anggota aktif tidak ditemukan.');
      await recordAdminChange(tx,req.user,item.fingerprint_id?'fingerprint_linked':'fingerprint_unlinked',memberId,result.full_name);
    });
    res.json({id:memberId});
  });
  app.post('/api/admin/users/:id/recovery',admin,async(req,res)=>{
    const recovery=token();
    const target=await first(db,"UPDATE users SET recovery_hash=$2,recovery_expires=now()+interval '15 minutes' WHERE id=$1 AND NOT owner_demo AND (role='viewer' OR id=$3) RETURNING id",id.parse(req.params.id),digest(recovery),req.user.id);
    if(!target) throw fail(403,'Pemulihan akun ini tidak tersedia.');
    res.json({recovery});
  });
  app.get('/api/admin/users',admin,async(req,res)=>res.json(await rows(db,`SELECT u.id,u.username,u.name,u.role,u.status,u.is_active,
      profile.full_name,profile.class_name,profile.division,profile.id IS NOT NULL AS is_member,
      u.password_hash IS NOT NULL AS signed_in
    FROM users u LEFT JOIN LATERAL (
      SELECT m.id,m.full_name,m.class_name,m.division FROM members m
      LEFT JOIN picket_accounts p ON p.member_id=m.id
      WHERE m.is_active AND (m.user_id=u.id OR p.user_id=u.id)
      ORDER BY (p.user_id=u.id) DESC NULLS LAST,m.id LIMIT 1
    ) profile ON true WHERE NOT u.owner_demo ORDER BY u.username`)));
  app.post('/api/admin/users',admin,async(req,res)=>{
    const item=z.object({username:usernameField,role}).parse(req.body);
    if(item.role==='admin'&&!req.user.super_admin)throw fail(403,'Khusus super admin.');
    const result=await db.transaction(async tx=>{
      const saved=await first(tx,`UPDATE users SET status='active',role=$2,invited_by=$3 WHERE username=$1 AND role='viewer' AND (status<>'active' OR EXISTS(SELECT 1 FROM members m WHERE m.user_id=users.id AND NOT m.is_active)) AND NOT owner_demo AND password_hash IS NOT NULL RETURNING id`,item.username,item.role,req.user.id);
      if(!saved) throw fail(409,'Pilih akun terdaftar yang belum aktif.');
      await rows(tx,'UPDATE members SET is_active=true WHERE user_id=$1',saved.id);
      await recordAdminChange(tx,req.user,'access_granted',saved.id,item.username+' · '+(item.role==='admin'?'Admin':'Pelihat'));
      return saved;
    });
    res.status(201).json(result);
  });
  app.patch('/api/admin/users/:id/role',admin,async(req,res)=>{
    if(!req.user.super_admin)throw fail(403,'Khusus super admin.');
    const next=role.parse(req.body.role);
    const changed=await first(db,"UPDATE users SET role=$2 WHERE id=$1 AND status='active' AND NOT owner_demo AND id<>$3 RETURNING id",id.parse(req.params.id),next,req.user.id);
    if(!changed)throw fail(409,'Peran akun ini tidak dapat diubah.');
    res.sendStatus(204);
  });
  app.delete('/api/admin/users/:id',admin,async(req,res)=>{
    const target=id.parse(req.params.id);
    if (target===req.user.id) throw fail(409,'Akses akun sendiri tidak dapat dicabut.');
    await db.transaction(async tx=>{
      const admins=await rows(tx,"SELECT id FROM users WHERE status='active' AND role='admin' ORDER BY id FOR UPDATE");
      if(!admins.some(user=>user.id===req.user.id)) throw fail(403,'Akses admin sudah dicabut.');
      const changed=await first(tx,"UPDATE users SET status='inactive' WHERE id=$1 AND status='active' AND NOT owner_demo AND role='viewer' RETURNING username",target);
      if(!changed) throw fail(409,'Akses akun ini tidak dapat dicabut.');
      await rows(tx,'DELETE FROM sessions WHERE user_id=$1',target);
      await recordAdminChange(tx,req.user,'access_revoked',target,changed.username);
    });
    res.sendStatus(204);
  });
}
