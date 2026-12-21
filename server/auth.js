import { SESSION_HOURS, SESSION_MS, SESSION_RENEW_BELOW_HOURS } from './session-duration.js';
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
  async function current(req,res) {
    const raw = cookie(req,'elite_session');
    if (!raw) return null;
    const tokenHash=digest(raw);
    const user=await first(db,`SELECT s.expires_at < now() + $3::int * interval '1 hour' AS should_renew,
      u.id,u.username,u.name,u.owner_demo,(u.role='admin' AND NOT u.owner_demo AND u.username=$2) AS super_admin,
      (SELECT m.id FROM members m LEFT JOIN picket_accounts pa ON pa.member_id=m.id WHERE m.is_active AND (m.user_id=u.id OR pa.user_id=u.id) ORDER BY (pa.user_id=u.id) DESC NULLS LAST LIMIT 1) AS member_id,CASE WHEN u.owner_demo THEN coalesce(s.view_role,u.role) ELSE u.role END AS role
      FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.expires_at > now() AND u.status='active'`,tokenHash,cfg.adminUsername,SESSION_RENEW_BELOW_HOURS) ?? null;
    if(user?.member_id && !user.super_admin && !user.owner_demo){
      const lock=await first(db,`SELECT lock_reason,
        (SELECT count(*)::int FROM attendances WHERE member_id=m.id AND status='present'
          AND check_in_time>late_after AND NOT late_resolved) AS violations
        FROM members m WHERE id=$1 AND lock_reason IS NOT NULL`,user.member_id);
      if(lock)user.lock=lock;
    }
    if(user?.should_renew && !user.lock && res){
      const renewed=await first(db,`UPDATE sessions SET expires_at=now() + $2::int * interval '1 hour'
        WHERE token_hash=$1 AND expires_at>now() AND expires_at<now() + $3::int * interval '1 hour'
          AND EXISTS (SELECT 1 FROM users WHERE id=sessions.user_id AND status='active')
        RETURNING token_hash`,tokenHash,SESSION_HOURS,SESSION_RENEW_BELOW_HOURS);
      if(renewed)res.cookie('elite_session',raw,{...options,maxAge:SESSION_MS});
    }
    if(user)delete user.should_renew;
    return user;
  }
  app.post('/api/auth/change-password',async(req,res)=>{
    const user=await current(req);
    if(user?.lock)throw fail(423,'Akun terkunci.');
    if(!user||user.owner_demo)throw fail(403,'Masuk dengan akun pribadi.');
    const {current_password,password}=z.object({current_password:z.string().min(1).max(128),password:z.string().min(8).max(128)}).parse(req.body);
    const recovery=token();
    await db.transaction(async tx=>{
      const record=await first(tx,'SELECT password_hash FROM users WHERE id=$1 FOR UPDATE',user.id);
      const [salt,hash]=record.password_hash.split(':');
      if(!timingSafeEqual(await derive(current_password,salt,64),Buffer.from(hash,'hex')))throw fail(400,'Kata sandi saat ini salah.');
      await rows(tx,'UPDATE users SET password_hash=$2,recovery_hash=$3,recovery_expires=NULL WHERE id=$1',user.id,await passwordHash(password),digest(recovery));
      await rows(tx,'DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2',user.id,digest(cookie(req,'elite_session')));
    });
    res.json({recovery});
  });
  app.get('/api/session',async(req,res)=>res.json({user:await current(req,res),demo:cfg.demo,device_id:cfg.device,approval:cfg.signupApproval}));
  app.post('/api/auth/logout',async(req,res)=>{await dropSession(req,res);res.sendStatus(204);});

  const credentials=z.object({username:usernameField,password:z.string().min(1).max(128)});
  app.post('/api/auth/signup',async(req,res)=>{
    const {username,name,password}=credentials.extend({name:z.string().trim().min(2).max(120),password:z.string().min(8).max(128)}).parse(req.body);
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
    if(user.status!=='active') throw fail(403,blocked[user.status] ?? blocked.disabled);
    // Akun demo selalu mulai sebagai Pelihat; tampilan Admin demo hanya data contoh.
    await openSession(req,res,user.id,user.owner_demo?'viewer':null);
    res.json({ok:true});
  });
  return async (req,res,next)=>{
    req.user=await current(req,res);
    if (!req.user) throw fail(401,'Silakan masuk terlebih dahulu.');
    if(req.user.lock)return res.status(423).json({error:'Akun terkunci.',lock:req.user.lock});
    next();
  };
}
export function admin(req,res,next) {
  if (req.user.role!=='admin') throw fail(403,'Fitur ini khusus admin.');
  next();
}
