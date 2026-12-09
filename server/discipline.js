import {first,rows} from './db.js';

export async function evaluateLate(tx,memberId,date){
  const policy=await first(tx,'SELECT cutoff,consequence FROM attendance_policy WHERE id=1');
  if(!policy)return;
  await rows(tx,'UPDATE attendances SET late_after=coalesce(late_after,$3::time) WHERE member_id=$1 AND date=$2',memberId,date,policy.cutoff);
  const {count}=await first(tx,"SELECT count(*)::int AS count FROM attendances WHERE member_id=$1 AND status='present' AND check_in_time>late_after AND NOT late_resolved AND extract(year FROM date)=extract(year FROM $2::date)",memberId,date);
  if(count<3)return;
  const locked=await first(tx,'UPDATE members SET lock_reason=$2 WHERE id=$1 AND lock_reason IS NULL RETURNING user_id',memberId,policy.consequence);
  if(locked?.user_id)await rows(tx,'DELETE FROM sessions WHERE user_id=$1',locked.user_id);
}
