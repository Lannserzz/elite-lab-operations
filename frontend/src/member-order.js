const collator = new Intl.Collator('id', {numeric:true, sensitivity:'base'});
const clean = value => String(value ?? '').trim().replace(/\s+/g,' ');
const grades = new Map([['X',10],['XI',11],['XII',12],['10',10],['11',11],['12',12]]);

const classGroup = member => clean(member.class_name).toUpperCase().replace(/^KELAS\s*/,'');
const gradePattern = /^(XII|XI|X|10|11|12)(?!I|\d)/;
const gradeRank = match => match ? grades.get(match[1]) : 99;
export const memberGrade = member => gradeRank(classGroup(member).match(gradePattern));

function key(row){
  const group = classGroup(row);
  const match = group.match(gradePattern);
  return {
    division: clean(row.division),
    grade: gradeRank(match),
    section: match ? group.slice(match[0].length).replace(/^[ ._-]+/,'') : group,
    name: clean(row.full_name || row.name || row.username),
    id: row.member_id ?? row.id,
    row
  };
}

export function orderedMembers(rows){
  const compare = collator.compare;
  return rows.map(key).sort((a,b)=>
    a.grade-b.grade ||
    Number(!a.division)-Number(!b.division) ||
    compare(a.division,b.division) ||
    compare(a.name,b.name) || compare(a.section,b.section) ||
    compare(a.id,b.id)
  ).map(item=>item.row);
}

// Only order person lists. Preserve event, report and request chronology.
export function orderResponse(path,data){
  const route=path.split('?')[0];
  if(['/admin/members','/admin/users','/attendance','/picket'].includes(route) && Array.isArray(data))
    return orderedMembers(data);
  if(route==='/overview'||route==='/picket-attendance'||/^\/admin\/reports\/\d+\/context$/.test(route)){
    for(const field of ['picket','roster','adjustments','attendance','allAttendance']){
      if(Array.isArray(data?.[field]))data[field]=orderedMembers(data[field]);
    }
  }
  return data;
}
