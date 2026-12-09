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
const picketQuery=`SELECT p.id,m.id AS member_id,m.full_name,m.class_name,m.division FROM picket_schedules p
  JOIN members m ON m.id=p.member_id WHERE p.day_of_week BETWEEN 1 AND 5 AND p.day_of_week=$1 AND m.is_active ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`;
const capturedQuery=`SELECT a.*,adjustment.id IS NOT NULL AS temporary FROM picket_attendance a
  LEFT JOIN picket_adjustments adjustment ON adjustment.member_id=a.member_id AND adjustment.to_date=a.date
  WHERE a.date=$1 ORDER BY lower(a.division),lower(a.class_name),lower(a.full_name),a.member_id`;
// Daftar petugas satu tanggal. Setelah ada laporan foto daftar dibekukan (salinan saat laporan). Sebelum itu, baris hasil scan
// digabung dengan jadwal sehingga petugas yang belum scan tampil sebagai belum tercatat, bukan tidak hadir.
async function picketRoster(q,day){
  const captured=await rows(q,capturedQuery,day);
  if(captured.some(item=>item.report_id!==null)) return captured;
  const seen=new Set(captured.map(item=>item.member_id));
  const planned=(await datedPicket(q,day)).filter(item=>!seen.has(item.member_id));
  const key=item=>[item.division,item.class_name,item.full_name].join('\u0000').toLowerCase();
  return [...captured,...planned].sort((x,y)=>key(x).localeCompare(key(y))||x.member_id-y.member_id);
}
const reportQuery=`SELECT id,kind,date::text,division,caption,verification_status,verification_note,verified_by_username,verified_at,submitted_by_username,uploader_name,participants,created_at,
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
  app.get('/api/overview',async(req,res)=>{
    const today=localDate().date;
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
    if(req.user.role==='viewer') { delete summary.pending; delete summary.unenrolled; }
    res.json({today,summary,device:req.user.role==='admin'?device:null,picket,reports,
      ...(req.user.role==='admin'?{saturday_scan:{available:weekday(today)===6,active:Boolean(session),opened_at:session?.opened_at,opened_by:session?.opened_by}}:{}),
    });
  });
  app.put('/api/attendance/session',admin,async(req,res)=>{
    const {active}=z.object({active:z.boolean()}).parse(req.body);
    await db.transaction(async tx=>{
      // Shares the device row lock with fingerprint submissions.
      await first(tx,'SELECT id FROM devices WHERE id=$1 FOR UPDATE',cfg.device);
      const {date:today}=localDate();
      if(weekday(today)!==6) throw fail(400,'Sesi fingerprint ekskul hanya dapat diatur pada hari Sabtu WIB.');
      if(active){
        await rows(tx,`INSERT INTO saturday_scan_sessions(device_id,date,session_id,opened_by)
          VALUES($1,$2,$3,$4) ON CONFLICT(device_id,date) DO NOTHING`,cfg.device,today,randomUUID(),req.user.username);
      }else await rows(tx,'DELETE FROM saturday_scan_sessions WHERE device_id=$1 AND date=$2',cfg.device,today);
    });
    res.json({active});
  });
  app.get('/api/attendance-policy',async(req,res)=>res.json(await first(db,'SELECT cutoff,consequence FROM attendance_policy WHERE id=1')||{}));
  app.put('/api/attendance-policy',admin,async(req,res)=>{
    const policy=z.object({cutoff:time,consequence:z.string().trim().min(3).max(400)}).parse(req.body);
    await rows(db,'INSERT INTO attendance_policy(id,cutoff,consequence) VALUES(1,$1,$2) ON CONFLICT(id) DO UPDATE SET cutoff=excluded.cutoff,consequence=excluded.consequence',policy.cutoff,policy.consequence);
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
    if(req.query.roster!=='true'||weekday(day)!==6) return res.json(await rows(db,attendanceQuery,day));
    res.json(await rows(db,`SELECT a.id,m.id AS member_id,$1::date::text AS date,
      (SELECT count(*)::int FROM attendances v WHERE v.member_id=m.id AND v.status='present' AND v.check_in_time>v.late_after AND NOT v.late_resolved AND extract(year FROM v.date)=extract(year FROM $1::date)) AS late_count,a.late_after,m.lock_reason,a.check_in_time,a.check_out_time,a.method,a.notes,coalesce(a.status,'unmarked') AS status,
      m.full_name,m.class_name,m.division FROM members m
      LEFT JOIN attendances a ON a.member_id=m.id AND a.date=$1
      WHERE m.is_active OR a.id IS NOT NULL ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`,day));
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
  app.get('/api/picket',async(req,res)=>res.json(await rows(db,picketQuery,z.coerce.number().int().min(1).max(5).parse(req.query.day))));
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
  app.post('/api/picket-adjustments',admin,async(req,res)=>{
    const item=z.object({member_id:id,from_date:date.nullable(),to_date:date}).parse(req.body);
    const dates=[item.from_date,item.to_date].filter(Boolean);
    if(dates.some(day=>weekday(day)<1||weekday(day)>5)) throw fail(400,'Pilih tanggal Senin sampai Jumat.');
    if(item.from_date===item.to_date) throw fail(400,'Tanggal asal dan tujuan harus berbeda.');
    const result=await db.transaction(async tx=>{
      if(!await first(tx,'SELECT id FROM members WHERE id=$1 AND is_active FOR NO KEY UPDATE',item.member_id))
        throw fail(404,'Anggota aktif tidak ditemukan.');
      await checkPicketAdjustment(tx,item);
      if(await first(tx,'SELECT id FROM picket_adjustments WHERE member_id=$1 AND (from_date=ANY($2::date[]) OR to_date=ANY($2::date[]))',item.member_id,dates))
        throw fail(409,'Anggota sudah punya perubahan jadwal pada tanggal tersebut.');
      if(item.from_date&&!(await datedPicket(tx,item.from_date,item.member_id)).length)
        throw fail(400,'Anggota tidak memiliki jadwal pada tanggal asal.');
      if((await datedPicket(tx,item.to_date,item.member_id)).length)
        throw fail(409,'Anggota sudah terjadwal pada tanggal tujuan.');
      return first(tx,'INSERT INTO picket_adjustments(member_id,from_date,to_date) VALUES($1,$2,$3) RETURNING id',
        item.member_id,item.from_date,item.to_date);
    });
    res.status(201).json(result);
  });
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
  app.get('/api/reports',async(req,res)=>{
    const query=z.object({kind:reportKind.optional(),date:date.optional(),pending:z.enum(['true']).optional(),before:id.optional()}).parse(req.query);
    if(query.pending && req.user.role!=='admin') throw fail(403,'Antrean khusus admin.');
    res.json(await rows(db,reportQuery+` WHERE ($1::text IS NULL OR kind=$1)
      AND ($2::boolean = false OR verification_status='pending') AND ($3::integer IS NULL OR id<$3)
      AND ($4::date IS NULL OR date=$4)
      ORDER BY id DESC LIMIT 24`,query.kind??null,Boolean(query.pending),query.before??null,query.date??null));
  });
  app.get('/api/reports/:id/photo',async(req,res,next)=>{
    const view=z.enum(['group','before','after']).parse(req.query.view??'group');
    const position=z.coerce.number().int().min(1).max(5).parse(req.query.position??1);
    const reportId=id.parse(req.params.id);
    if(position>1){
      const extra=await first(db,'SELECT photo_data FROM picket_report_photos WHERE report_id=$1 AND category=$2 AND position=$3',reportId,view,position);
      if(!extra) throw fail(404,'Foto tidak ditemukan.');
      return res.type('image/webp').send(Buffer.from(extra.photo_data));
    }
    const column=req.query.view===undefined
      ?"CASE WHEN kind='ekskul' THEN coalesce(photo_data,before_photo) ELSE photo_data END"
      :{before:'before_photo',after:'after_photo',group:'photo_data'}[view];
    const report=await first(db,'SELECT kind,photo_key,demo_asset,'+column+' AS photo_data FROM reports WHERE id=$1',reportId);
    if(!report) throw fail(404,'Foto tidak ditemukan.');
    if(report.photo_data) return res.type('image/webp').send(Buffer.from(report.photo_data));
    if(view!=='group') throw fail(404,'Foto tidak ditemukan.');
    const path=report.demo_asset ? join(cfg.root,'server','demo-assets',report.photo_key+'.webp') : join(cfg.storage,report.kind,report.photo_key);
    res.set('Content-Type','image/webp');
    res.sendFile(path,{cacheControl:false},error=>{if(error) next(error);});
  });
  app.get('/api/picket-attendance',async(req,res)=>{
    const day=date.parse(req.query.date);
    if(weekday(day)<1||weekday(day)>5)throw fail(400,'Pilih hari kerja.');
    const roster=await picketRoster(db,day);
    const photos=await rows(db,reportQuery+" WHERE kind='piket' AND date=$1 ORDER BY id DESC",day);
    const adjustments=await rows(db,`SELECT a.id,a.swap_id,a.from_date::text,a.to_date::text,m.full_name
      FROM picket_adjustments a JOIN members m ON m.id=a.member_id
      WHERE a.from_date=$1 OR a.to_date=$1 ORDER BY lower(m.full_name),a.id`,day);
    const member=await dutyMember(db,req.user);
    res.json({roster,photos,adjustments,can_upload:roster.some(row=>row.member_id===member?.id)});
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
    const present=z.array(id).max(300).parse(String(req.body.present_ids??'').split(',').filter(Boolean));
    if(![1,2,3,4,5].includes(weekday(day))) throw fail(400,'Piket berlangsung Senin sampai Jumat.');
    const photos=await encodeEvidence(req,picketCategories);
    const result=await db.transaction(async tx=>{
      await lockPicketDate(tx,day);
      const snapshot=await picketRoster(tx,day);
      const member=await dutyMember(tx,req.user);
      if(!snapshot.some(row=>row.member_id===member?.id))throw fail(403,'Hanya akun petugas yang terjadwal pada tanggal ini dapat mengunggah bukti.');
      if(snapshot.length&&!present.length)throw fail(400,'Pilih petugas yang hadir.');
      if(present.some(id=>!snapshot.some(m=>m.member_id===id)))throw fail(400,'Pilih petugas terjadwal.');
      const participants=snapshot.filter(m=>present.includes(m.member_id)).map(m=>m.full_name).join(', ')||'Tanpa petugas terjadwal';
      const report=await saveEvidence(tx,{kind:'piket',day,user:req.user,photos,participants,snapshot});
      for(const m of snapshot){
        await rows(tx,`INSERT INTO picket_attendance(date,member_id,full_name,class_name,division,status,report_id) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(date,member_id) DO UPDATE SET status=CASE WHEN picket_attendance.status='absent' AND excluded.status='present' THEN 'present' ELSE picket_attendance.status END,method=CASE WHEN picket_attendance.status='absent' AND excluded.status='present' THEN 'manual' ELSE picket_attendance.method END,recorded_at=CASE WHEN picket_attendance.status='absent' AND excluded.status='present' THEN now() ELSE picket_attendance.recorded_at END,report_id=CASE WHEN picket_attendance.status='absent' AND excluded.status='present' THEN excluded.report_id ELSE coalesce(picket_attendance.report_id,excluded.report_id) END`,day,m.member_id,m.full_name,m.class_name,m.division,present.includes(m.member_id)?'present':'absent',report.id);
      }
      return report;
    });
    res.status(201).json(result);
  });
  app.post('/api/reports',admin,upload.single('photo'),async(req,res)=>{
    const item=z.object({kind,date,division:division.optional(),caption:z.string().trim().min(3).max(500)}).parse(req.body);
    if (item.kind==='piket' && ![1,2,3,4,5].includes(weekday(item.date))) throw fail(400,'Piket berlangsung Senin sampai Jumat.');
    if (!req.file || (item.kind==='dokumentasi' && !item.division)) throw fail(400,'Pilih foto dan jurusan yang sesuai.');
    const output=await encodePhoto(req.file);
    const key=randomUUID()+'.webp';
    const result=await db.transaction(async tx=>{
        let snapshot=null;
        if(item.kind==='piket'){
          await lockPicketDate(tx,item.date);
          const roster=await picketRoster(tx,item.date);
          const member=await dutyMember(tx,req.user);
          if(!roster.some(row=>row.member_id===member?.id))throw fail(403,'Hanya petugas terjadwal dapat mengunggah bukti piket.');
          snapshot=JSON.stringify(roster);
        }
        return first(tx,`INSERT INTO reports(kind,date,division,caption,photo_key,submitted_by_username,picket_snapshot,photo_data)
          VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING id`,item.kind,item.date,item.division??null,item.caption,key,req.user.username,snapshot,output);
      });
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
  // Daftar anggota dikelola admin dan terpisah dari akun login: menambah anggota tidak membuat akun atau kata sandi.
  app.post('/api/admin/members',admin,async(req,res)=>{
    const item=memberFields.parse(req.body);
    res.status(201).json(await first(db,"INSERT INTO members(full_name,class_name,division,fingerprint_id,fingerprint_device,source) VALUES($1,$2,$3,$4,$5,'admin') RETURNING id",item.full_name,item.class_name,item.division,item.fingerprint_id??null,item.fingerprint_id?cfg.device:null));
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
  app.get('/api/admin/users',admin,async(req,res)=>res.json(await rows(db,"SELECT id,username,name,role,status,is_active,(password_hash IS NOT NULL) AS signed_in FROM users WHERE NOT owner_demo ORDER BY (status='pending') DESC,(status='active') DESC,username")));
  app.post('/api/admin/users',admin,async(req,res)=>{
    const item=z.object({username:usernameField,role}).parse(req.body);
    const result=await db.transaction(async tx=>{
      const saved=await first(tx,`UPDATE users SET status='active',role=$2,invited_by=$3 WHERE username=$1 AND (status<>'active' OR EXISTS(SELECT 1 FROM members m WHERE m.user_id=users.id AND NOT m.is_active)) AND NOT owner_demo AND password_hash IS NOT NULL RETURNING id`,item.username,item.role,req.user.id);
      if(!saved) throw fail(409,'Pilih akun terdaftar yang belum aktif.');
      await rows(tx,'UPDATE members SET is_active=true WHERE user_id=$1',saved.id);
      await recordAdminChange(tx,req.user,'access_granted',saved.id,item.username+' · '+(item.role==='admin'?'Admin':'Pelihat'));
      return saved;
    });
    res.status(201).json(result);
  });
  app.delete('/api/admin/users/:id',admin,async(req,res)=>{
    const target=id.parse(req.params.id);
    if (target===req.user.id) throw fail(409,'Akses akun sendiri tidak dapat dicabut.');
    await db.transaction(async tx=>{
      const admins=await rows(tx,"SELECT id FROM users WHERE status='active' AND role='admin' ORDER BY id FOR UPDATE");
      if(!admins.some(user=>user.id===req.user.id)) throw fail(403,'Akses admin sudah dicabut.');
      const changed=await first(tx,"UPDATE users SET status='inactive' WHERE id=$1 AND status='active' AND NOT owner_demo RETURNING username",target);
      if(!changed) return;
      await rows(tx,'DELETE FROM sessions WHERE user_id=$1',target);
      await recordAdminChange(tx,req.user,'access_revoked',target,changed.username);
    });
    res.sendStatus(204);
  });
}
