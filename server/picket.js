import { rows, weekday } from './db.js';

export function lockPicketDate(tx, date) {
  return rows(tx, "SELECT pg_advisory_xact_lock(531047302, $1::date - DATE '2000-01-01')", date);
}

export function datedPicket(db, date, memberId=null) {
  return rows(db,`SELECT p.id,m.id AS member_id,m.full_name,m.class_name,m.division,
    incoming.id IS NOT NULL AS temporary
    FROM members m
    LEFT JOIN picket_schedules p ON p.member_id=m.id AND p.day_of_week=$2
    LEFT JOIN picket_adjustments incoming ON incoming.member_id=m.id AND incoming.to_date=$1
    WHERE m.is_active AND ($3::integer IS NULL OR m.id=$3)
      AND (p.id IS NOT NULL OR incoming.id IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM picket_adjustments outgoing WHERE outgoing.member_id=m.id AND outgoing.from_date=$1)
    ORDER BY lower(m.division),lower(m.class_name),lower(m.full_name),m.id`,date,weekday(date),memberId);
}
