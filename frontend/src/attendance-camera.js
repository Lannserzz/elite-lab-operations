import { evidenceViews, h, icon } from './ui.js';


const maxPhotos=5;

export const attendanceCameraMarkup=(categories=evidenceViews('ekskul'))=>`<div class="attendance-camera" data-attendance-camera>
  <video playsinline muted hidden aria-label="Pratinjau kamera"></video>
  <button class="btn outline" type="button" data-camera-start>${icon('camera',17)} Nyalakan kamera</button>
  <button class="btn outline" type="button" data-camera-switch hidden>Ganti kamera</button>
  <p class="hint" data-camera-status role="status">Izinkan akses kamera untuk mengambil foto.</p>
  <div class="attendance-camera-groups">
    ${categories.map(([key,label])=>`<div data-camera-group="${key}">
      <button class="btn outline" type="button" data-camera-capture disabled>Ambil foto ${label.toLowerCase()}</button>
      <ul data-camera-photos aria-label="Foto ${label.toLowerCase()}"></ul>
    </div>`).join('')}
  </div>
</div>`;

export function bindAttendanceCamera(dialog,categories=evidenceViews('ekskul')){
  const root=dialog.querySelector('[data-attendance-camera]');
  const video=root.querySelector('video');
  const start=root.querySelector('[data-camera-start]');
  const status=root.querySelector('[data-camera-status]');
  const photos=new Map(categories.map(([key])=>[key,[]]));
  const groups=[...root.querySelectorAll('[data-camera-group]')];
  const switchCamera=root.querySelector('[data-camera-switch]');
  let facing='environment';
  let stream=null;
  let capturing=false;

  function refresh(){
    for(const [index,[key,label]] of categories.entries()){
      const group=groups[index];
      const captures=photos.get(key);
      const button=group.querySelector('[data-camera-capture]');
      button.disabled=!stream||capturing||captures.length>=maxPhotos;
      button.textContent='Ambil foto '+label.toLowerCase()+' ('+captures.length+'/'+maxPhotos+')';
      group.querySelector('[data-camera-photos]').innerHTML=captures.map((photo,index)=>
        `<li><img src="${h(photo.url)}" alt="${label} ${index+1}"><button type="button"
          data-camera-remove="${index}" aria-label="Hapus foto ${label.toLowerCase()} ${index+1}">Hapus</button></li>`
      ).join('');
    }
  }
  function stop(){
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
    video.srcObject=null;
  }
  dialog.addEventListener('close',()=>{
    stop();
    for(const captures of photos.values()){
      for(const photo of captures) URL.revokeObjectURL(photo.url);
    }
  },{once:true});

  async function openCamera(){
    if(!navigator.mediaDevices?.getUserMedia){
      status.textContent='Kamera memerlukan browser yang mendukung akses kamera.';
      return;
    }
    start.disabled=true;
    try{
      const opened=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:facing}},audio:false});
      if(!root.isConnected||!dialog.open){opened.getTracks().forEach(track=>track.stop());return;}
      stream=opened;
      video.srcObject=stream;
      video.hidden=false;
      await video.play();
      status.textContent='Arahkan kamera lalu ambil foto sesuai kategori.';
      start.hidden=true;
      switchCamera.hidden=false;
    }catch(error){
      stop();
      video.hidden=true;
      status.textContent=error.name==='NotAllowedError'
        ?'Akses kamera ditolak. Izinkan kamera di pengaturan browser, lalu coba lagi.'
        :'Kamera belum bisa dibuka. Pastikan kamera tersedia dan tidak sedang dipakai aplikasi lain.';
      stop();
      start.hidden=false;
      switchCamera.hidden=true;
      start.disabled=false;
    }
    refresh();
  }
  start.addEventListener('click',openCamera);
  switchCamera.addEventListener('click',async()=>{
    switchCamera.disabled=true;
    stop();refresh();
    facing=facing==='user'?'environment':'user';
    try{await openCamera();}finally{switchCamera.disabled=false;}
  });

  root.addEventListener('click',async event=>{
    const group=event.target.closest('[data-camera-group]');
    if(!group) return;
    const key=group.dataset.cameraGroup;
    const captures=photos.get(key);
    const remove=event.target.closest('[data-camera-remove]');
    if(remove){
      const [photo]=captures.splice(Number(remove.dataset.cameraRemove),1);
      if(photo) URL.revokeObjectURL(photo.url);
      refresh();
      return;
    }
    if(!event.target.closest('[data-camera-capture]')||capturing||!stream||captures.length>=maxPhotos) return;
    if(!video.videoWidth||!video.videoHeight){status.textContent='Tunggu sampai pratinjau kamera terlihat.';return;}

    capturing=true;
    refresh();
    try{
      const scale=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale));
      canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
      canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88));
      if(!blob) throw Error('Kamera gagal menyimpan foto. Coba ambil lagi.');
      if(!root.isConnected||!dialog.open) return;
      const file=new File([blob],key+'.jpg',{type:blob.type});
      captures.push({file,url:URL.createObjectURL(file)});
      status.textContent='Foto diambil. Kamu bisa mengambil foto lagi atau mengirim bukti.';
    }catch(error){
      status.textContent=error.message;
    }finally{
      capturing=false;
      refresh();
    }
  });
  refresh();
  return key=>photos.get(key).map(photo=>photo.file);
}
