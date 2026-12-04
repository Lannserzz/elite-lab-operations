import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { admin,fail } from './auth.js';
import { first,rows } from './db.js';
import { recordAdminChange } from './operations.js';

async function lockDevice(tx,device) {
  return first(tx,`SELECT web_enrollment,sensor_ready,
    (last_seen>now()-interval '90 seconds') AS online FROM devices WHERE id=$1 FOR UPDATE`,device);
}

async function expireJobs(tx,device) {
  await rows(tx,`UPDATE fingerprint_enrollments SET status='expired'
    WHERE device_id=$1 AND status IN ('queued','running') AND expires_at<=now()`,device);
}

export function enrollmentAdmin(app,db,cfg) {
  app.post('/api/admin/members/:id/enrollment',admin,async(req,res)=>{
    const memberId=z.coerce.number().int().min(1).max(2147483647).parse(req.params.id);
    const {slot}=z.object({slot:z.number().int().min(1).max(65535)}).parse(req.body);
    const job=await db.transaction(async tx=>{
      const device=await lockDevice(tx,cfg.device);
      await expireJobs(tx,cfg.device);
      if(!device?.web_enrollment||!device.sensor_ready||!device.online)
        throw fail(409,'Perangkat harus online, sensor siap, dan firmware mendukung pendaftaran dari web.');
      const current=await first(tx,`SELECT id,member_id,slot,status FROM fingerprint_enrollments
        WHERE device_id=$1 AND status IN ('queued','running')`,cfg.device);
      if(current){
        if(current.member_id===memberId&&current.slot===slot) return current;
        throw fail(409,'Perangkat sedang mendaftarkan sidik jari lain.');
      }
      const member=await first(tx,'SELECT fingerprint_id FROM members WHERE id=$1 AND is_active FOR NO KEY UPDATE',memberId);
      if(!member) throw fail(404,'Anggota aktif tidak ditemukan.');
      if(member.fingerprint_id!==null) throw fail(409,'Anggota sudah memiliki slot fingerprint.');
      if(await first(tx,'SELECT id FROM members WHERE fingerprint_device=$1 AND fingerprint_id=$2',cfg.device,slot))
        throw fail(409,'Slot sudah ditautkan. Pilih slot lain.');
      return first(tx,`INSERT INTO fingerprint_enrollments(id,device_id,member_id,requested_by,slot,status,expires_at)
        VALUES($1,$2,$3,$4,$5,'queued',now()+interval '60 seconds') RETURNING id,slot,status`,
        randomUUID(),cfg.device,memberId,req.user.id,slot);
    });
    res.status(202).json(job);
  });
  app.get('/api/admin/enrollment/:id',admin,async(req,res)=>{
    const job=await first(db,`SELECT id,slot,CASE WHEN status IN ('queued','running') AND expires_at<=now()
      THEN 'expired' ELSE status END AS status FROM fingerprint_enrollments WHERE id=$1 AND device_id=$2`,
      z.uuid().parse(req.params.id),cfg.device);
    if(!job) throw fail(404,'Pendaftaran tidak ditemukan.');
    res.json(job);
  });
}

export async function claimEnrollment(db,device){
  return db.transaction(async tx=>{
    await lockDevice(tx,device);
    await expireJobs(tx,device);
    return await first(tx,`UPDATE fingerprint_enrollments AS job SET status='running',expires_at=now()+interval '120 seconds'
      FROM members m WHERE job.device_id=$1 AND job.status='queued' AND job.member_id=m.id AND m.is_active
        AND m.fingerprint_id IS NULL
        AND NOT EXISTS(SELECT 1 FROM members used WHERE used.fingerprint_device=$1 AND used.fingerprint_id=job.slot)
      RETURNING job.id,job.slot`,device)??null;
  });
}

export function enrollmentDevice(app,db,cfg,authorize,deviceShape){
  app.post('/api/iot/enrollment-result',authorize,async(req,res)=>{
    const item=deviceShape.extend({
      enrollment_id:z.uuid(),
      result:z.enum(['ok','occupied','failed','invalid_slot']),
    }).parse(req.body);
    const finish=()=>db.transaction(async tx=>{
      await lockDevice(tx,cfg.device);
      const job=await first(tx,'SELECT * FROM fingerprint_enrollments WHERE id=$1 AND device_id=$2',item.enrollment_id,cfg.device);
      if(!job) throw fail(404,'Pendaftaran tidak ditemukan.');
      if(job.status==='queued') throw fail(409,'Pendaftaran belum diambil perangkat.');
      if(job.status!=='running') return job.status;
      const expiry=await first(tx,'SELECT expires_at<=now() AS expired FROM fingerprint_enrollments WHERE id=$1',job.id);
      let status=expiry.expired?(item.result==='ok'?'stored_unlinked':'expired'):item.result;
      if(status==='ok'){
        const member=await first(tx,`UPDATE members m SET fingerprint_id=$1,fingerprint_device=$2
          WHERE m.id=$3 AND m.is_active AND m.fingerprint_id IS NULL
            AND NOT EXISTS(SELECT 1 FROM members used WHERE used.fingerprint_device=$2 AND used.fingerprint_id=$1)
          RETURNING full_name`,job.slot,cfg.device,job.member_id);
        status=member?'linked':'stored_unlinked';
        if(member) await recordAdminChange(tx,{id:job.requested_by},'fingerprint_linked',job.member_id,member.full_name);
      }
      await rows(tx,'UPDATE fingerprint_enrollments SET status=$2 WHERE id=$1',job.id,status);
      return status;
    });
    let status;
    try {status=await finish();}
    catch(error) {if(error.code!=='23505') throw error;status=await finish();}
    res.json({status});
  });
}
