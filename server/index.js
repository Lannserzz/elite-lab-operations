import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { join,resolve,relative,isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtemp,mkdir,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { ZodError } from 'zod';
import { authentication,fail,passwordHash,digest } from './auth.js';
import { database,rows } from './db.js';
import { seedDemo } from './demo.js';
import { iot } from './iot.js';
import { registerRoutes } from './routes.js';
import { registerOperations } from './operations.js';
import { demoSession } from './demo-session.js';

const root = process.cwd();
export async function createApp(env=process.env,demo=false,fixturePasswords={}) {
  const productionDomain = !demo && env.VERCEL_PROJECT_PRODUCTION_URL;
  const url = new URL(env.APP_URL || (productionDomain ? 'https://' + productionDomain : (demo?'http://localhost:4173':'http://localhost:3000')));
  const host=env.HOST||'127.0.0.1';
  const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.protocol!=='https:' && !(url.protocol==='http:' && loopback)) throw Error('APP_URL harus HTTPS di luar loopback.');
  if (demo && (host!=='127.0.0.1'||!loopback)) throw Error('Demo hanya untuk loopback.');
  const connectionString=env.DATABASE_URL?.trim() || env.POSTGRES_URL?.trim();
  if (!demo && !connectionString) throw Object.assign(new Error('Database anggota belum terhubung.'),{code:'MEMBER_DB_MISSING'});
  const adminUsername=env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
  const adminPassword=env.BOOTSTRAP_ADMIN_PASSWORD;
  const setupAdmin=adminUsername && /^[a-z0-9][a-z0-9._-]{2,39}$/.test(adminUsername) && adminPassword?.length>=8 && adminPassword.length<=128;
  const demoUsernameRaw=(env.OWNER_DEMO_USERNAME||'demo').trim().toLowerCase();
  const demoReady=/^[a-z0-9][a-z0-9._-]{2,39}$/.test(demoUsernameRaw) && env.OWNER_DEMO_PASSWORD?.length>=8 && env.OWNER_DEMO_PASSWORD.length<=128;
  const cfg={demo,adminUsername,signupApproval:env.SIGNUP_APPROVAL==='required',demoUsername:demoReady?demoUsernameRaw:null,url,host,port:Number(env.PORT||url.port||4173),device:env.DEVICE_ID||'ESP32S-LAB-01',
    deviceToken:demo?'demo-local-device-token':(env.DEVICE_TOKEN?.length>=32?env.DEVICE_TOKEN:null),
    storage: demo?await mkdtemp(join(tmpdir(),'elite-demo-')):resolve(env.STORAGE_DIR||join(root,'storage')),root};
  const storageFromDist=relative(join(root,'dist'),cfg.storage);
  if (!demo && !isAbsolute(storageFromDist) && !/^\.\.(?:[\\/]|$)/.test(storageFromDist)) throw Error('Lokasi foto harus di luar folder dist.');
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(cfg.device)) throw Error('Format DEVICE_ID tidak sah.');
  const db=await database(demo?null:connectionString);
  if (!env.VERCEL) await mkdir(cfg.storage,{recursive:true});
  await rows(db,'INSERT INTO devices(id) VALUES ($1) ON CONFLICT DO NOTHING',cfg.device);
  if (demo) {
    const accounts=await seedDemo(db,cfg.device);
    for(const role of ['admin','viewer']) if(fixturePasswords[role]) await rows(db,'UPDATE users SET password_hash=$2 WHERE id=$1',accounts[role],await passwordHash(fixturePasswords[role]));
  }
  else if (setupAdmin) {
    const username=adminUsername;
    const existing=(await rows(db,'SELECT password_hash FROM users WHERE username=$1',username))[0];
    if(!existing?.password_hash) await rows(db,`INSERT INTO users(username,role,password_hash) VALUES ($1,'admin',$2)
      ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash WHERE users.role='admin' AND users.password_hash IS NULL`,
      username,await passwordHash(env.BOOTSTRAP_ADMIN_PASSWORD));
    // Admin bootstrap adalah akun darurat: pastikan tidak terkunci oleh status pending/inactive hasil migrasi.
    await rows(db,"UPDATE users SET status='active' WHERE username=$1 AND role='admin' AND status IN ('pending','inactive') AND password_hash IS NOT NULL",username);
    if(env.BOOTSTRAP_ADMIN_RECOVERY_CODE?.length>=32 && env.BOOTSTRAP_ADMIN_RECOVERY_CODE.length<=100) await rows(db,"UPDATE users SET recovery_hash=$2 WHERE username=$1 AND role='admin' AND recovery_hash IS NULL",username,digest(env.BOOTSTRAP_ADMIN_RECOVERY_CODE));
  }
  // Akun demo memakai tabel users yang sama (owner_demo=true). Tanpa konfigurasi demo, semua akun demo dinonaktifkan.
  if (cfg.demoUsername) {
    const saved=await rows(db,`INSERT INTO users(username,name,role,status,owner_demo,password_hash) VALUES ($1,'Demo ELITE','viewer','active',true,$2)
      ON CONFLICT(username) DO UPDATE SET password_hash=excluded.password_hash,status='active',name=excluded.name WHERE users.owner_demo RETURNING id`,cfg.demoUsername,await passwordHash(env.OWNER_DEMO_PASSWORD));
    if (!saved.length) { console.error('OWNER_DEMO_USERNAME bentrok dengan akun anggota; akun demo tidak dibuat.'); cfg.demoUsername=null; }
  }
  await rows(db,"UPDATE users SET status='disabled' WHERE owner_demo AND status='active' AND username IS DISTINCT FROM $1",cfg.demoUsername);
  // Kebijakan pendaftaran otomatis: pendaftar yang tertahan sebelumnya ikut diaktifkan beserta profil anggotanya.
  if (!cfg.signupApproval) await db.transaction(async tx=>{
    const released=await rows(tx,"UPDATE users SET status='active' WHERE status='pending' AND role='viewer' AND NOT owner_demo AND password_hash IS NOT NULL RETURNING id");
    for (const user of released) await rows(tx,'UPDATE members SET is_active=true WHERE user_id=$1',user.id);
  });
  const app=express();
  app.disable('x-powered-by');
  app.set('trust proxy',Number(env.TRUST_PROXY_HOPS||0));
  app.use(helmet({strictTransportSecurity:loopback?false:undefined,contentSecurityPolicy:{directives:{'upgrade-insecure-requests':loopback?null:[], 'style-src':["'self'","'unsafe-inline'"], 'img-src':["'self'",'data:','blob:']}}}));
  app.use('/api',(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && !req.path.startsWith('/iot/')) {
      const allowed=[url.origin];
      if (loopback) allowed.push('http://localhost:5173','http://127.0.0.1:5173','http://127.0.0.1:'+cfg.port);
      if (!allowed.includes(req.get('Origin'))) return next(fail(403,'Asal permintaan tidak diizinkan.'));
    }
    next();
  });
  app.use('/api/auth',rateLimit({windowMs:60000,limit:30,message:{error:'Terlalu banyak percobaan login.'}}));
  app.use('/api/iot',rateLimit({windowMs:60000,limit:180,message:{error:'Terlalu banyak permintaan perangkat.'}}));
  app.use(express.json({limit:'32kb'}));
  iot(app,db,cfg);
  const signedIn=authentication(app,db,cfg);
  app.use('/api',signedIn);
  app.use('/api',demoSession(db));
  registerRoutes(app,db,cfg);
  registerOperations(app,db);
  app.use('/api',(req,res)=>res.status(404).json({error:'Endpoint tidak ditemukan.'}));
  app.use(express.static(join(root,'dist'),{
    index:'index.html',maxAge:'1h',
    setHeaders(res,path) {
      if(path.endsWith('.html')||path.endsWith('favicon.svg')) res.setHeader('Cache-Control','no-cache');
    },
  }));
  app.use((err,req,res,next)=>{
    if (res.headersSent) return next(err);
    if (err instanceof ZodError) return res.status(400).json({error:'Periksa isian.',details:err.issues.map(i=>i.path.join('.'))});
    if (err.code==='23505') return res.status(409).json({error:'Data sudah digunakan.'});
    if (err.code==='LIMIT_FILE_SIZE') return res.status(413).json({error:'Ukuran foto maksimal 5 MB.'});
    const status=err.status || (err.name==='MulterError'?400:500);
    if (status>=500) console.error('API error',err.code||err.name);
    res.status(status).json({error:status>=500?'Terjadi gangguan pada server.':err.message});
  });
  return {app,cfg,close:async()=>{await db.close();if(demo) await rm(cfg.storage,{recursive:true,force:true});}};
}
