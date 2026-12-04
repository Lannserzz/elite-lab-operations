import { cookie,digest,fail } from './auth.js';
import { rows } from './db.js';

// Sesi akun demo disimpan di tabel users/sessions yang sama dengan akun lain.
// Setelah autentikasi, seluruh permintaan akun demo berhenti di sini: hanya data contoh yang tersedia
// dan tidak ada rute data asli yang dapat dijangkau, apa pun peran tampilannya.
export function demoSession(db) {
  return async (req,res,next)=>{
    if (!req.user.owner_demo) {
      if (req.path.startsWith('/demo/role/')) throw fail(403,'Khusus akun demo.');
      return next();
    }
    if (req.method==='POST' && /^\/demo\/role\/(admin|viewer)$/.test(req.path)) {
      await rows(db,'UPDATE sessions SET view_role=$2 WHERE token_hash=$1',digest(cookie(req,'elite_session')),req.path.split('/').pop());
      return res.json({ok:true});
    }
    const role=req.user.role;
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Jakarta'});
    const member={id:1,member_id:1,full_name:'Anggota Contoh',class_name:'XI',division:'Teknik Elektronika'};
    const day=new Date(today+'T12:00:00Z').getUTCDay();
    const sample={
      '/overview':{today,summary:{members:1,present:day===6?1:0},picket:day>=1&&day<=5?[member]:[],reports:[]},
      '/attendance':new Date(String(req.query.date)+'T12:00:00Z').getUTCDay()===6?[{...member,status:'present',check_in_time:'08:00',check_out_time:null}]:[],
      '/picket-attendance':{roster:[member],photos:[]},'/picket':[member],'/reports':[],'/insights':{trend:[{date:today,present:day===6?1:0,excused:0}],activity:[]},
    };
    if (role==='admin') {
      sample['/overview'].summary.pending=0;
      sample['/overview'].device={id:'Perangkat contoh',online:true,last_seen:new Date(),sensor_ready:true,events:[
        {created_at:new Date(),status:'unrecognized'},
        {created_at:new Date(Date.now()-60000),status:'success',type:'IN',mode:'piket',fingerprint_id:1,name:member.full_name},
      ]};
      sample['/admin/members']=[{...member,is_active:true,source:'admin'}];
      sample['/admin/users']=[{id:1,username:'anggota',name:member.full_name,role:'viewer',status:'active',is_active:true,signed_in:true}];
      sample['/admin/audit']=[];
    }
    if (req.method==='GET' && Object.hasOwn(sample,req.path)) return res.json(sample[req.path]);
    return res.status(403).json({error:'Akun demo hanya dapat melihat data contoh.'});
  };
}
