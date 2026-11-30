import express from 'express';

// Gateway tipis: semua akun (Admin, Pelihat, anggota, dan Demo) diautentikasi di index.js
// melalui satu tabel users dan satu tabel sessions. Gateway hanya memeriksa konfigurasi database
// dan memuat backend secara lazy.
export async function createApp(env=process.env,demo=false,fixtures={}){
  const app=express();
  app.disable('x-powered-by');
  app.set('trust proxy',Number(env.TRUST_PROXY_HOPS||0));
  let backend;
  app.use('/api',(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.method==='GET' && req.path==='/session' && !req.headers.cookie?.includes('elite_session='))
      return res.json({user:null,demo,approval:env.SIGNUP_APPROVAL==='required'});
    next();
  });
  app.use(async(req,res)=>{
    if(!demo && !env.DATABASE_URL?.trim() && !env.POSTGRES_URL?.trim()){
      return res.status(503).json({code:'MEMBER_DB_MISSING',error:'Database anggota belum terhubung. Hubungi pengelola ELITE.'});
    }
    try{
      backend??=import('./index.js').then(m=>m.createApp(env,demo,fixtures)).catch(e=>{backend=undefined;throw e});
      return (await backend).app(req,res);
    }catch(error){
      console.error('ELITE member service',error.code||error.name);
      res.status(503).json({error:'Layanan anggota sementara belum tersedia. Silakan coba lagi nanti.'});
    }
  });
  return {app,close:async()=>{if(backend)await (await backend).close()}};
}
