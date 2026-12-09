import { first, weekday } from './db.js';

export async function saturdaySession(db, device, date) {
  if (weekday(date)!==6) return null;
  return await first(db,`SELECT session_id,opened_by,opened_at,started_at,checkout_open FROM saturday_scan_sessions
    WHERE device_id=$1 AND date=$2`,device,date)??null;
}

export async function saturdayScanAllowed(db, device, date, sessionId) {
  const session=await saturdaySession(db,device,date);
  return Boolean(session && (!sessionId || session.session_id===sessionId));
}
