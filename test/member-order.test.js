import test from 'node:test';
import assert from 'node:assert/strict';
import {orderedMembers,orderResponse} from '../frontend/src/member-order.js';

const people=[
  ['TKJ','X','Ani'],['RPL','XII','Ari'],['rpl','XI','Budi'],
  [' RPL ','10','Zaki'],['RPL','Kelas X','Andi'],['RPL','11','alya'],
  ['RPL','12','Yani'],[null,null,'Guest']
].map(([division,class_name,full_name],id)=>({id,division,class_name,full_name}));
const ids=rows=>rows.map(r=>r.id);
test('Tingkat angka dan Romawi, jurusan, nama, lalu akun tanpa profil',()=>{
  for(const route of ['/picket?day=2','/attendance?date=2026-11-21','/admin/members','/admin/users'])
    assert.deepEqual(ids(orderResponse(route,people)),[4,3,0,5,2,1,6,7]);
  assert.equal(people[0].id,0);
  assert.deepEqual(ids(orderedMembers(['X-10','X-2'].map((class_name,id)=>({class_name,id})))),[1,0]);
});
test('Daftar piket dan verifikasi terurut tanpa mengubah kronologi',()=>{
  for(const route of ['/overview','/picket-attendance','/admin/reports/12/context']){
    const data=orderResponse(route,{roster:people,picket:people,attendance:people,events:people});
    for(const key of ['picket','attendance','roster'])assert.equal(data[key][0].id,4);
    assert.equal(data.events[0].id,0);
  }
  assert.equal(orderResponse('/admin/audit',people),people);
});

test('Pilihan petugas tetap berurutan lintas jurusan dan rombel',()=>{
  const rows=[
    ['XI','AK','Ayu'],['X-1','TKJ','Zaki'],['12','AK','Ali'],
    ['10-2','tkj','Budi'],['Kelas X','RPL','Wati']
  ].map(([class_name,division,full_name],id)=>({class_name,division,full_name,id}));
  assert.deepEqual(ids(orderedMembers(orderResponse('/admin/members',rows))),[4,3,1,0,2]);
});
