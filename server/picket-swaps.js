import {first,rows,localDate,weekday} from './db.js';
import {admin,fail} from './auth.js';
import {datedPicket} from './picket.js';
import {z} from 'zod';

const id=z.coerce.number().int().positive();
export function dutyMember(db,user){
  return first(db,`SELECT m.id FROM members m LEFT JOIN picket_accounts p ON p.member_id=m.id
    WHERE m.is_active AND (p.user_id=$1 OR (m.user_id=$1 AND NOT EXISTS
    (SELECT 1 FROM picket_accounts a JOIN members linked ON linked.id=a.member_id WHERE a.user_id=$1 AND linked.is_active)))`,user.id);
}

export function registerSwaps(app,db,checkAdjustment){
  app.put('/api/admin/members/:id/picket-account',admin,async(req,res)=>{
    const member=id.parse(req.params.id);
    const {username}=z.object({username:z.string().trim().max(100)}).parse(req.body);
    await db.transaction(async tx=>{
      const target=await first(tx,'SELECT user_id FROM members WHERE id=$1 AND is_active FOR UPDATE',member);
      if(!target||target.user_id)throw fail(409,'Profil ini sudah memiliki akun atau tidak aktif.');
      await rows(tx,'DELETE FROM picket_accounts WHERE member_id=$1',member);
      if(!username)return;
      const user=await first(tx,"SELECT id FROM users WHERE username=$1 AND status='active' AND NOT owner_demo FOR UPDATE",username);
      if(!user)throw fail(404,'Username akun aktif tidak ditemukan.');
      if(await first(tx,'SELECT 1 FROM picket_accounts WHERE user_id=$1 UNION ALL SELECT 1 FROM members WHERE user_id=$1 AND is_active LIMIT 1',user.id))throw fail(409,'Akun sudah ditautkan ke petugas lain.');
      await rows(tx,'INSERT INTO picket_accounts(member_id,user_id) VALUES($1,$2)',member,user.id);
    });
    res.sendStatus(204);
  });

  async function validate(tx,requester,partner,own,other){
    if(requester===partner||own===other||[own,other].some(d=>d<localDate().date||![1,2,3,4,5].includes(weekday(d))))
      throw fail(400,'Pilih dua petugas dan dua tanggal piket berbeda mulai hari ini.');
    const members=await rows(tx,'SELECT id FROM members WHERE id=ANY($1::int[]) AND is_active ORDER BY id FOR NO KEY UPDATE',[requester,partner]);
    if(members.length!==2)throw fail(409,'Petugas sudah tidak aktif.');
    for(const [member,from,to] of [[requester,own,other],[partner,other,own]]){
      await checkAdjustment(tx,{member_id:member,from_date:from,to_date:to});
      if(await first(tx,'SELECT 1 FROM picket_adjustments WHERE member_id=$1 AND (from_date=ANY($2::date[]) OR to_date=ANY($2::date[]))',member,[from,to]))
        throw fail(409,'Tanggal ini sudah memiliki perubahan jadwal.');
      if(!(await datedPicket(tx,from,member)).length||(await datedPicket(tx,to,member)).length)
        throw fail(409,'Periksa jadwal rutin kedua petugas pada tanggal yang dipilih.');
    }
  }
  app.get('/api/picket-swaps',async(req,res)=>{
    const member=await dutyMember(db,req.user);
    const requests=await rows(db,`SELECT s.id,s.requester AS requester_id,s.partner AS partner_id,
      CASE WHEN s.state='pending' AND s.partner_accepted_at IS NOT NULL THEN 'pending_admin' ELSE s.state END AS state,
      s.reviewed_by IS NOT NULL AS admin_reviewed,s.own_date::text,s.partner_date::text,a.full_name AS requester,b.full_name AS partner
      FROM picket_swaps s JOIN members a ON a.id=s.requester JOIN members b ON b.id=s.partner
      WHERE $1::boolean OR $2 IN (s.requester,s.partner) ORDER BY (s.state='pending') DESC,s.decided_at DESC NULLS LAST,s.id DESC`,req.user.role==='admin',member?.id??null);
    res.json({member_id:member?.id,requests});
  });
  app.post('/api/picket-swaps',async(req,res)=>{
    const {partner,own_date,partner_date}=z.object({partner:id,own_date:z.iso.date(),partner_date:z.iso.date()}).parse(req.body);
    await db.transaction(async tx=>{
      const member=await dutyMember(tx,req.user);
      if(!member)throw fail(403,'Minta admin menautkan akun ke petugas piket.');
      const recipient=await first(tx,"SELECT 1 FROM members m LEFT JOIN picket_accounts p ON p.member_id=m.id JOIN users u ON u.id=coalesce(p.user_id,m.user_id) WHERE m.id=$1 AND u.status='active' AND NOT u.owner_demo",partner);
      if(!recipient)throw fail(409,'Petugas tujuan belum memiliki akun aktif untuk menyetujui pertukaran.');
      await validate(tx,member.id,partner,own_date,partner_date);
      const saved=await first(tx,'INSERT INTO picket_swaps(requester,partner,own_date,partner_date) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id',member.id,partner,own_date,partner_date);
      if(!saved)throw fail(409,'Permintaan ini sudah menunggu persetujuan.');
    });
    res.sendStatus(201);
  });
  app.patch('/api/picket-swaps/:id',decide(false));
  app.patch('/api/admin/picket-swaps/:id',admin,decide(true));

  function decide(review){
    return async (req,res)=>{
      const state=z.enum(['approved','rejected']).parse(req.body.state);
      await db.transaction(async tx=>{
        const swap=await first(tx,"SELECT partner_accepted_at,requester,partner,own_date::text,partner_date::text FROM picket_swaps WHERE id=$1 AND state='pending' FOR UPDATE",id.parse(req.params.id));
        if(!swap)throw fail(409,'Permintaan sudah diproses atau tidak ditemukan.');
        const {requester,partner,own_date,partner_date}=swap;
        const actor=(await dutyMember(tx,req.user))?.id;
        if(review){
          if(!swap.partner_accepted_at)throw fail(409,'Menunggu persetujuan teman.');
          if(actor===requester||actor===partner)throw fail(403,'Minta admin lain memeriksa pertukaran ini.');
        }else{
          if(swap.partner_accepted_at)throw fail(409,'Sudah diteruskan ke admin.');
          if(actor!==partner)throw fail(403,'Hanya penerima permintaan dapat menjawab.');
        }
        if(state==='approved'){
          await validate(tx,requester,partner,own_date,partner_date);
          if(!review){
            await rows(tx,'UPDATE picket_swaps SET partner_accepted_at=now() WHERE id=$1',req.params.id);
            return;
          }
          await rows(tx,'INSERT INTO picket_adjustments(member_id,from_date,to_date,swap_id) VALUES($1,$3,$4,$5),($2,$4,$3,$5)',requester,partner,own_date,partner_date,req.params.id);
        }
        await rows(tx,'UPDATE picket_swaps SET state=$2,reviewed_by=$3,decided_at=now() WHERE id=$1',req.params.id,state,review?req.user.id:null);
      });
      res.sendStatus(204);
    };
  }
}
