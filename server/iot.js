import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { first,rows,localDate,weekday } from './db.js';
import { datedPicket,lockPicketDate } from './picket.js';
import { saturdaySession,saturdayScanAllowed } from './saturday-session.js';
import { claimEnrollment,enrollmentDevice } from './enrollment.js';
import { fail,digest } from './auth.js';

export function iot(app,db,cfg) {
  const shape=z.object({device_id:z.literal(cfg.device)});
  function authorize(req,res,next) {
    const supplied=req.get('X-Device-Token')??'';
    if (!cfg.deviceToken || !timingSafeEqual(Buffer.from(digest(supplied)),Buffer.from(digest(cfg.deviceToken)))) throw fail(401,'Token perangkat tidak sah.');
    next();
  }
  enrollmentDevice(app,db,cfg,authorize,shape);
  app.post('/api/iot/heartbeat',authorize,async(req,res)=>{
    const heartbeat=shape.extend({sensor_ready:z.boolean().optional(),enrollment_ready:z.boolean().optional()}).parse(req.body);
    await rows(db,'UPDATE devices SET last_seen=now(),sensor_ready=$2,web_enrollment=$3 WHERE id=$1',
      cfg.device,heartbeat.sensor_ready??null,heartbeat.enrollment_ready!==undefined);
    const enrollment=heartbeat.sensor_ready&&heartbeat.enrollment_ready?await claimEnrollment(db,cfg.device):null;
    const {date}=localDate();
    const day=weekday(date);
    const session=await saturdaySession(db,cfg.device,date);
    res.json({status:'success',scan_enabled:day!==0&&(day!==6||Boolean(session)),session_id:session?.session_id??null,enrollment});
  });
  app.post('/api/iot/scan-diagnostic',authorize,async(req,res)=>{
    const event=shape.extend({
      event_id:z.uuid(),session_id:z.uuid().optional(),
      status:z.enum(['unrecognized','poor_image','sensor_error']),
    }).parse(req.body);
    await db.transaction(async tx=>{
      await first(tx,'SELECT id FROM devices WHERE id=$1 FOR UPDATE',cfg.device);
      const {date}=localDate();
      if(weekday(date)===6 && !await saturdayScanAllowed(tx,cfg.device,date,event.session_id))
        throw fail(403,'Admin belum mengaktifkan sesi fingerprint Sabtu atau sesi sudah berakhir.');
      await rows(tx,`INSERT INTO scan_events(device_id,event_id,response)
        VALUES($1,$2,$3) ON CONFLICT(device_id,event_id) DO NOTHING`,
        cfg.device,event.event_id,JSON.stringify({status:event.status}));
    });
    res.json({status:'success'});
  });
  // Absensi piket (Senin–Jumat). Hanya menulis picket_attendance dan hanya untuk petugas terjadwal hari itu;
  // absensi ekskul (Sabtu) tetap menulis attendances. Hari menentukan jalur, sehingga satu scan tidak pernah tercatat di keduanya.
  async function picketScan(tx,member,date,scan) {
    await lockPicketDate(tx,date);
    let result;
    const [scheduled]=await datedPicket(tx,date,member.id);
    if (!scheduled) result={status:'not_scheduled',mode:'piket',name:member.full_name,message:'Bukan jadwal piket hari ini.'};
    else {
      // Scan hanya menulis baris petugas yang scan. Petugas lain tetap 'belum tercatat' sampai scan atau laporan foto.
      const marked=await first(tx,`INSERT INTO picket_attendance(date,member_id,full_name,class_name,division,status,method,device_id)
        VALUES($1,$2,$3,$4,$5,'present','fingerprint',$6)
        ON CONFLICT(date,member_id) DO UPDATE SET status='present',method='fingerprint',device_id=excluded.device_id,recorded_at=now()
        WHERE picket_attendance.status='absent' RETURNING member_id`,date,member.id,member.full_name,member.class_name,member.division,cfg.device);
      result={status:'success',mode:'piket',name:member.full_name,type:marked?'IN':'UNCHANGED'};
    }
    await rows(tx,'INSERT INTO scan_events(device_id,event_id,fingerprint_id,response) VALUES ($1,$2,$3,$4)',cfg.device,scan.event_id,scan.fingerprint_id,JSON.stringify(result));
    return result;
  }
  app.post('/api/iot/fingerprint-attendance',authorize,async(req,res)=>{
    const scan=shape.extend({fingerprint_id:z.number().int().min(1).max(65535),event_id:z.uuid(),session_id:z.uuid().optional()}).parse(req.body);
    const result=await db.transaction(async tx=>{
      await rows(tx,'UPDATE devices SET last_seen=now() WHERE id=$1',cfg.device);
      const { date,time,now }=localDate();
      if(weekday(date)===6 && !await saturdayScanAllowed(tx,cfg.device,date,scan.session_id))
        throw fail(403,'Admin belum mengaktifkan sesi fingerprint Sabtu atau sesi sudah berakhir.');
      const stored=await first(tx,'SELECT fingerprint_id,response FROM scan_events WHERE device_id=$1 AND event_id=$2',cfg.device,scan.event_id);
      if (stored) {
        if (stored.fingerprint_id!==scan.fingerprint_id) throw fail(409,'ID transaksi sudah dipakai.');
        return stored.response;
      }
      const member=await first(tx,'SELECT id,full_name,class_name,division FROM members WHERE is_active AND fingerprint_device=$1 AND fingerprint_id=$2 FOR NO KEY UPDATE',cfg.device,scan.fingerprint_id);
      if (!member){
        const result={status:'unknown',message:'ID sidik jari belum ditautkan.'};
        await rows(tx,'INSERT INTO scan_events(device_id,event_id,fingerprint_id,response) VALUES($1,$2,$3,$4)',cfg.device,scan.event_id,scan.fingerprint_id,JSON.stringify(result));
        return result;
      }
      if(weekday(date)>=1&&weekday(date)<=5) return picketScan(tx,member,date,scan);
      if(weekday(date)!==6){
        const result={status:'closed',name:member.full_name,message:'Presensi tutup pada Minggu WIB.'};
        await rows(tx,'INSERT INTO scan_events(device_id,event_id,fingerprint_id,response) VALUES ($1,$2,$3,$4)',
          cfg.device,scan.event_id,scan.fingerprint_id,JSON.stringify(result));
        return result;
      }
      const attendance=await first(tx,'SELECT status,check_in_time,check_out_time,last_scan_at FROM attendances WHERE member_id=$1 AND date=$2 FOR UPDATE',member.id,date);
      let type='IN';
      if (!attendance) {
        await rows(tx,`INSERT INTO attendances(member_id,date,check_in_time,status,method,last_scan_at,device_id)
          VALUES ($1,$2,$3,'present','fingerprint',$4,$5)`,member.id,date,time,now.toISOString(),cfg.device);
      } else if (attendance.status!=='present' || attendance.check_out_time) type='UNCHANGED';
      else if (attendance.last_scan_at && now-new Date(attendance.last_scan_at)<90000) type='DUPLICATE';
      else if (!attendance.check_in_time) {
        await rows(tx,'UPDATE attendances SET check_in_time=$3,last_scan_at=$4 WHERE member_id=$1 AND date=$2',member.id,date,time,now.toISOString());
      } else if (time>=attendance.check_in_time) {
        type='OUT';
        await rows(tx,'UPDATE attendances SET check_out_time=$3,last_scan_at=$4 WHERE member_id=$1 AND date=$2',member.id,date,time,now.toISOString());
      } else type='UNCHANGED';
      const result={status:'success',mode:'ekskul',name:member.full_name,type};
      await rows(tx,'INSERT INTO scan_events(device_id,event_id,fingerprint_id,response) VALUES ($1,$2,$3,$4)',cfg.device,scan.event_id,scan.fingerprint_id,JSON.stringify(result));
      return result;
    });
    res.status(({unknown:404,closed:400})[result.status]??200).json(result);
  });
}
