import {adminPanel,memberDirectoryResults} from '../frontend/src/views.js';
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

test('Daftar anggota menampilkan filter kelas dan jurusan serta opsi edit akun piket',()=>{
  const members=[
    {id:1,full_name:'Citra Tingkat Atas',class_name:'XII',division:'TEI',username:'citra',user_id:7},
    {id:2,full_name:'Andi Piket',class_name:'Kelas 10',division:' RPL 1 ',picket_username:'andi'},
    {id:3,full_name:'Budi Tingkat Tengah',class_name:'XI',division:'rpl-3'},
  ];
  const page=adminPanel('members',members,{});
  assert.match(page,/<select id="member-filter-grade">/);
  assert.match(page,/<select id="member-filter-division">/);
  assert.match(page,/<option value="rpl">RPL<\/option>/i);
  assert.doesNotMatch(page,/<option value="rpl[ -]\d+">/i);
  assert.match(page,/Andi Piket[\s\S]*Budi Tingkat Tengah[\s\S]*Citra Tingkat Atas/);
  const filtered=memberDirectoryResults(members,{},{grade:'10',division:'rpl'});
  assert.match(filtered,/1 dari 3 anggota/);
  assert.match(filtered,/Akun piket: andi/);
  assert.match(filtered,/data-action="editWebAccount:2"/);
  assert.doesNotMatch(filtered,/data-action="newAccount:2"|Budi Tingkat Tengah|Citra Tingkat Atas/);
  assert.match(memberDirectoryResults(members,{},{grade:'10',division:'tei'}),/Tidak ada anggota yang cocok/);
});
