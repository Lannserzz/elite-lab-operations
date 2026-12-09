import {h,labels} from './ui.js';

const columns=['Nama anggota','Kelas','Jurusan','Status','Masuk','Pulang','Sumber','Keterangan','Catatan'];
function recapRows(items){
  return items.map(m=>[m.full_name,m.class_name,m.division,labels[m.status]||m.status,m.check_in_time?.slice(0,5),m.check_out_time?.slice(0,5),m.method?(m.method==='manual'?'Manual':'Fingerprint'):'',
    [m.status==='present'&&m.late_after&&m.check_in_time>m.late_after?'Terlambat':'',m.early_leave?'Izin pulang awal · '+m.early_leave:''].filter(Boolean).join(' · '),m.notes]);
}
export function recapPreview(items){
  return '<div class="table-wrap"><table><thead><tr>'+columns.map(x=>'<th>'+h(x)+'</th>').join('')+'</tr></thead><tbody>'+
    recapRows(items).map(row=>'<tr>'+row.map(cell=>'<td>'+h(cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
export async function exportAttendance(date,items){
  const {default:ExcelJS}=await import('exceljs');
  const book=new ExcelJS.Workbook();
  const sheet=book.addWorksheet('Absensi Ekskul',{views:[{state:'frozen',ySplit:3}]});
  sheet.mergeCells('A1:I1');
  sheet.getCell('A1').value='ELITE  /  Electronic Innovation Center';
  sheet.mergeCells('A2:I2');
  sheet.getCell('A2').value='Absensi ekskul · '+date+' · WIB';
  sheet.addRow(columns);
  for(const row of recapRows(items))sheet.addRow(row);
  for(const [i,w] of [30,18,24,18,12,12,18,20,42].entries())sheet.getColumn(i+1).width=w;
  for(const [n,color] of [[1,'FF151C2C'],[2,'FF283347'],[3,'FFFFAB57']]){
    const row=sheet.getRow(n);row.height=n===1?34:24;
    row.eachCell(cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:color}};cell.font={bold:true,color:{argb:n===3?'FF151C2C':'FFFFFFFF'},size:n===1?17:11};});
  }
  sheet.autoFilter='A3:I3';
  const url=URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
  const link=document.createElement('a');link.href=url;link.download='ELITE-Absensi-'+date+'.xlsx';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
