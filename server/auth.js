import { SESSION_HOURS, SESSION_MS } from './session-duration.js';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';
import { first, rows } from './db.js';

export const digest = text => createHash('sha256').update(text).digest('hex');
export const token = () => randomBytes(32).toString('base64url');
export const cookie = (req, name) => req.headers.cookie?.match(new RegExp('(?:^|; *)'+name+'=([A-Za-z0-9_-]+)'))?.[1];
export const fail = (status,message) => Object.assign(new Error(message),{status});

const derive=promisify(scrypt);
export async function passwordHash(password) {
  const salt=randomBytes(16).toString('hex');
  return salt+':'+(await derive(password,salt,64)).toString('hex');
}

export const usernameField=z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,39}$/);

export function authentication(app,db,cfg) {

  const options = { httpOnly:true,sameSite:'lax',secure:cfg.url.protocol==='https:',path:'/' };
  async function openSession(req,res,id,viewRole=null) {
    await dropSession(req,res);
    await rows(db,'DELETE FROM sessions WHERE expires_at < now()');
    const raw = token();
    await rows(db,"INSERT INTO sessions(token_hash,user_id,expires_at,view_role) VALUES ($1,$2, now() + $3::int * interval '1 hour',$4)",digest(raw),id,SESSION_HOURS,viewRole);
    res.cookie('elite_session',raw,{...options,maxAge:SESSION_MS});
  }
  async function dropSession(req,res) {
    const raw = cookie(req,'elite_session');
    if (raw) await rows(db,'DELETE FROM sessions WHERE token_hash=$1',digest(raw));
    res.clearCookie('elite_session',options);
  }
  async function current(req) {
    const raw = cookie(req,'elite_session');
    if (!raw) return null;
    return await first(db,`SELECT u.id,u.username,u.name,u.owner_demo,CASE WHEN u.owner_demo THEN coalesce(s.view_role,u.role) ELSE u.role END AS role
      FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id=u.id AND m.lock_reason IS NOT NULL) AND u.status='active'`,digest(raw)) ?? null;
  }
  app.get('/api/session',async(req,res)=>res.json({user:await current(req),demo:cfg.demo,device_id:cfg.device,approval:cfg.signupApproval}));
  app.post('/api/auth/logout',async(req,res)=>{await dropSession(req,res);res.sendStatus(204);});

  const credentials=z.object({username:usernameField,password:z.string().min(1).max(128)});
  app.post('/api/auth/signup',async(req,res)=>{
    let profile=req.body;
    if(profile?.study_group!==undefined){
      const group=z.string().trim().min(3).max(50).parse(profile.study_group).replace(/\s+/g," ");
      const match=/^(?:XII|XI|X|10|11|12)\s+([\p{L}][\p{L} .&/-]*?)(?:\s+\d+)?$/iu.exec(group);
      if(!match)throw fail(400,"Isi kelas dan jurusan seperti X RPL 1.");
      profile={...profile,class_name:group,division:match[1].trim()};
    }
    const {username,name,password,class_name,division}=credentials.extend({class_name:z.string().trim().min(1).max(50),division:z.string().trim().min(1).max(80),name:z.string().trim().min(2).max(120),password:z.string().min(8).max(128)}).parse(profile);
    if(username===cfg.demoUsername || username===cfg.adminUsername) throw fail(409,'Username sudah digunakan.');
    const recovery=token();
    const hash=await passwordHash(password);
    // Default: akun valid langsung aktif sebagai Pelihat. Persetujuan admin hanya bila SIGNUP_APPROVAL=required.
    const status=cfg.signupApproval?'pending':'active';
    await db.transaction(async tx=>{
      // Akun yang sudah dibuat admin tanpa sandi (status active) tetap active; pendaftar baru mengikuti kebijakan di atas.
      const account=await first(tx,`INSERT INTO users(username,name,password_hash,recovery_hash,role,status) VALUES ($1,$2,$3,$4,'viewer',$5)
        ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,recovery_hash=excluded.recovery_hash,name=excluded.name,status='active',role='viewer'
        WHERE users.password_hash IS NULL AND users.role='viewer' AND users.status='active' AND NOT users.owner_demo RETURNING id`,username,name,hash,digest(recovery),status);
      if(!account) throw fail(409,'Username sudah terdaftar. Gunakan formulir masuk atau hubungi admin.');
      // Profil dari formulir disimpan tetapi tidak aktif: pendaftar bisa login, namun baru masuk daftar anggota setelah admin mengonfirmasi.
      await rows(tx,"INSERT INTO members(user_id,full_name,class_name,division,is_active,source) VALUES($1,$2,$3,$4,$5,'register')",account.id,name,class_name,division,false);
    });
    res.status(201).json({recovery,status});
  });
  app.post('/api/auth/reset',async(req,res)=>{
    const {username,password,code}=credentials.extend({password:z.string().min(8).max(128),code:z.string().trim().min(1).max(100)}).parse(req.body);
    const recovery=token();
    const hash=await passwordHash(password);
    await db.transaction(async tx=>{
      const user=await first(tx,`UPDATE users SET password_hash=$3,recovery_hash=$4,recovery_expires=NULL
        WHERE username=$1 AND recovery_hash=$2 AND NOT owner_demo AND (recovery_expires IS NULL OR recovery_expires>now()) RETURNING id`,
        username,digest(code),hash,digest(recovery));
      if(!user) throw fail(400,'Username atau kode pemulihan tidak cocok atau sudah kedaluwarsa.');
      await rows(tx,'DELETE FROM sessions WHERE user_id=$1',user.id);
    });
    res.json({recovery});
  });
  // Pesan jelas per status; hanya ditampilkan setelah kata sandi benar agar daftar akun tidak bisa ditebak.
  const blocked={
    pending:'Akunmu sudah terdaftar dan menunggu persetujuan dari admin. Minta admin mana pun membuka Panel Admin → Daftar akses akun, lalu pilih Setujui.',
    inactive:'Akses akunmu sedang dinonaktifkan oleh admin. Hubungi admin untuk mengaktifkannya kembali.',
    disabled:'Akun ini diblokir. Hubungi admin untuk meminta peninjauan.',
  };
  app.post(['/api/auth/signin','/api/auth/demo-signin'],async(req,res)=>{
    const {username,password}=credentials.parse(req.body);
    const user=await first(db,'SELECT id,status,password_hash,owner_demo FROM users WHERE username=$1',username);
    const [salt,expected]=(user?.password_hash || 'unknown:'+ '0'.repeat(128)).split(':');
    const actual=await derive(password,salt,64);
    const dedicated=req.path.endsWith('/demo-signin');
    if(!timingSafeEqual(actual,Buffer.from(expected,'hex')) || !user?.password_hash || (dedicated && !user.owner_demo)) throw fail(401,'Username atau kata sandi salah.');
    const locked=await first(db,'SELECT lock_reason FROM members WHERE user_id=$1 AND lock_reason IS NOT NULL',user.id);
    if(locked)throw fail(423,'Akun terkunci karena tiga keterlambatan. Konsekuensi: '+locked.lock_reason);
    if(user.status!=='active') throw fail(403,blocked[user.status] ?? blocked.disabled);
    // Akun demo selalu mulai sebagai Pelihat; tampilan Admin demo hanya data contoh.
    await openSession(req,res,user.id,user.owner_demo?'viewer':null);
    res.json({ok:true});
  });
  return async (req,res,next)=>{
    req.user=await current(req);
    if (!req.user) throw fail(401,'Silakan masuk terlebih dahulu.');
    next();
  };
}
export function admin(req,res,next) {
  if (req.user.role!=='admin') throw fail(403,'Fitur ini khusus admin.');
  next();
}
