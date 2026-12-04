const success=/^Pendaftaran (?:lokal )?berhasil[.!]/i;
const failure=/^(?:Slot sudah terisi|Sensor tidak dapat memastikan slot kosong|Pendaftaran gagal|Gunakan ENROLL)/i;

export async function runSerialEnrollment({serial,slot,onLine,signal,timeoutMs=65000}){
  if(!Number.isInteger(slot)||slot<1||slot>65535) throw Error('Isi nomor slot antara 1 dan 65535.');
  if(!serial?.requestPort) throw Error('Buka portal di Chrome atau Edge desktop untuk mengakses USB serial.');
  const port=await serial.requestPort();
  signal.throwIfAborted();
  try{
    await port.open({baudRate:115200});
  }catch{
    throw Error('Port tidak bisa dibuka. Tutup Serial Monitor Arduino IDE atau aplikasi lain yang memakai port.');
  }

  let reader;
  let timeout;
  const cancel=()=>reader?.cancel().catch(()=>{});
  signal.addEventListener('abort',cancel,{once:true});
  try{
    // Allow USB-to-serial bridges that reset the board on open to settle.
    await new Promise(resolve=>setTimeout(resolve,1200));
    signal.throwIfAborted();
    if(!port.readable||!port.writable) throw Error('Koneksi USB serial terputus.');

    const writer=port.writable.getWriter();
    const command='ENROLL '+slot;
    try{
      await writer.write(new TextEncoder().encode(command+'\n'));
    }finally{
      writer.releaseLock();
    }
    onLine('> '+command);
    reader=port.readable.getReader();
    const decoder=new TextDecoder();
    let pending='';
    timeout=setTimeout(cancel,timeoutMs);
    while(!signal.aborted){
      const {value,done}=await reader.read();
      if(done) break;
      pending+=decoder.decode(value,{stream:true});
      const lines=pending.split('\n');
      pending=lines.pop().slice(-1024);
      for(const raw of lines){
        const line=raw.trim().slice(0,1024);
        if(!line) continue;
        onLine(line);
        if(success.test(line)) return true;
        if(failure.test(line)) return false;
      }
    }
    signal.throwIfAborted();
    throw Error('Belum ada konfirmasi dari sensor. Periksa hasil sebelum mengirim perintah lagi.');
  }finally{
    if(timeout!==undefined) clearTimeout(timeout);
    signal.removeEventListener('abort',cancel);
    if(reader) reader.releaseLock();
    await port.close().catch(()=>{});
  }
}
