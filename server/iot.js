import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { first,rows,localDate,weekday } from './db.js';
import { fail,digest } from './auth.js';

export function iot(app,db,cfg) {
  const shape=z.object({device_id:z.literal(cfg.device)});
  function authorize(req,res,next) {
    const supplied=req.get('X-Device-Token')??'';
    if (!cfg.deviceToken || !timingSafeEqual(Buffer.from(digest(supplied)),Buffer.from(digest(cfg.deviceToken)))) throw fail(401,'Token perangkat tidak sah.');
    next();
  }
  app.post('/api/iot/heartbeat',authorize,async(req,res)=>{
    shape.parse(req.body);
    await rows(db,'UPDATE devices SET last_seen=now() WHERE id=$1',cfg.device);
    res.json({status:'success'});
  });
  // Absensi piket (Senin–Jumat). Hanya menulis picket_attendance dan hanya untuk petugas terjadwal hari itu;
  // absensi ekskul (Sabtu) tetap menulis attendances. Hari menentukan jalur, sehingga satu scan tidak pernah tercatat di keduanya.
  async function picketScan(tx,member,date,scan) {
    const day=weekday(date);
    let result;
    const scheduled=await first(tx,'SELECT 1 AS ok FROM picket_schedules WHERE day_of_week=$1 AND member_id=$2',day,member.id);
    if (!scheduled) result={status:'not_scheduled',mode:'piket',name:member.full_name,message:'Bukan jadwal piket hari ini.'};
    else {
      // Scan pertama pada hari itu membekukan daftar petugas terjadwal sebagai 'absent', sama seperti laporan foto pertama.
      await rows(tx,`INSERT INTO picket_attendance(date,member_id,full_name,class_name,division,status)
        SELECT $1,m.id,m.full_name,m.class_name,m.division,'absent' FROM picket_schedules p JOIN members m ON m.id=p.member_id
        WHERE p.day_of_week=$2 AND m.is_active AND NOT EXISTS (SELECT 1 FROM picket_attendance WHERE date=$1) ON CONFLICT DO NOTHING`,date,day);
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
    const scan=shape.extend({fingerprint_id:z.number().int().min(1).max(65535),event_id:z.uuid()}).parse(req.body);
    const result=await db.transaction(async tx=>{
      await rows(tx,'UPDATE devices SET last_seen=now() WHERE id=$1',cfg.device);
      const stored=await first(tx,'SELECT fingerprint_id,response FROM scan_events WHERE device_id=$1 AND event_id=$2',cfg.device,scan.event_id);
      if (stored) {
        if (stored.fingerprint_id!==scan.fingerprint_id) throw fail(409,'ID transaksi sudah dipakai.');
        return stored.response;
      }
      const member=await first(tx,'SELECT id,full_name,class_name,division FROM members WHERE is_active AND fingerprint_device=$1 AND fingerprint_id=$2 FOR UPDATE',cfg.device,scan.fingerprint_id);
      if (!member){
        const result={status:'unknown',message:'ID sidik jari belum ditautkan.'};
        await rows(tx,'INSERT INTO scan_events(device_id,event_id,fingerprint_id,response) VALUES($1,$2,$3,$4)',cfg.device,scan.event_id,scan.fingerprint_id,JSON.stringify(result));
        return result;
      }
      const { date,time,now }=localDate();
      if(weekday(date)>=1&&weekday(date)<=5) return picketScan(tx,member,date,scan);
      if(weekday(date)!==6) throw fail(400,'Absensi dibuka Senin–Jumat (piket) dan Sabtu (ekskul) WIB.');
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
    res.status(result.status==='unknown'?404:200).json(result);
  });
}
