import './restore.css';
import {cookies} from 'next/headers';
import {login} from '../frontend/src/views.js';
import Portal from './portal';

export default async function Page(){
  const hasSession=Boolean((await cookies()).get('elite_session')?.value);
  return <><a className="skip" href="#main">Lewati ke konten</a>
    {hasSession
      ? <div id="app"><header className="restore-header"><img src="/elite-logo.png" width="110" alt="ELITE"/></header>
        <link rel="preload" href="/api/session" as="fetch" crossOrigin="anonymous"/>
        <main id="main" tabIndex={-1}>
          <section className="restore-view">
            <p role="status">Memuat halaman ELITE…</p>
            <div className="restore-cards" aria-hidden="true">
              {[0,1,2].map(i=><div key={i}><i/><i/><i/></div>)}
            </div>
            <div className="restore-help">Masih menunggu? <a href="">Muat ulang</a></div>
          </section>
        </main></div>
      : <div id="app" dangerouslySetInnerHTML={{__html:login(false,'signin',false,true)}}/>}
    <div id="toast" role="status" aria-live="polite"/><dialog id="dialog"/><Portal/></>;
}
