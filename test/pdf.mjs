// Un PDF hecho a mano: cada página dice SECRETOn, enlaza con todas las demás y sale en el índice. La 2 lleva una foto
import { writeFileSync } from 'node:fs';
export function hacerPdf(ruta, paginas, foto, tapa = 'SECRETO', enlaces = true) {
  const o = [], n = paginas, P = i => 10 + i * 3, trozo = (d, b) => Buffer.concat([Buffer.from(`<<${d}/Length ${b.length}>>stream\n`), Buffer.from(b), Buffer.from('\nendstream')]);
  o[1] = '<</Type/Catalog/Pages 2 0 R/Outlines 4 0 R>>';
  o[2] = `<</Type/Pages/Count ${n}/Kids[${Array.from({ length: n }, (_, i) => P(i) + ' 0 R').join(' ')}]>>`;
  o[3] = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>';
  o[4] = `<</Type/Outlines/First 5 0 R/Last 5 0 R/Count 1>>`;
  o[5] = `<</Title(INDICE)/Parent 4 0 R/Dest[${P(n - 1)} 0 R/Fit]>>`;
  if (foto) o[6] = trozo(`/Type/XObject/Subtype/Image/Width ${foto.w}/Height ${foto.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, foto.jpg);
  for (let i = 0; i < n; i++) {
    const conFoto = foto && i === 1;
    o[P(i)] = `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${P(i) + 1} 0 R/Annots ${P(i) + 2} 0 R/Resources<</Font<</F 3 0 R>>${conFoto ? '/XObject<</I 6 0 R>>' : ''}>>>>`;
    o[P(i) + 1] = trozo('', `BT /F 20 Tf 72 700 Td (${tapa}${i + 1}) Tj ET${conFoto ? ' q 450 0 0 300 72 300 cm /I Do Q' : ''}`);
    o[P(i) + 2] = `[${Array.from({ length: enlaces ? n : 0 }, (_, j) => `<</Type/Annot/Subtype/Link/Rect[72 ${100 + j * 20} 200 ${115 + j * 20}]/Dest[${P(j)} 0 R/Fit]>>`).join('')}]`;
  }
  const partes = [Buffer.from('%PDF-1.5\n')], sitios = [];
  let largo = partes[0].length;
  o.forEach((x, i) => { const b = Buffer.concat([Buffer.from(`${i} 0 obj\n`), Buffer.from(x), Buffer.from('\nendobj\n')]); sitios[i] = largo; partes.push(b); largo += b.length; });
  const xref = Array.from({ length: o.length }, (_, i) => sitios[i] ? String(sitios[i]).padStart(10, '0') + ' 00000 n \n' : '0000000000 65535 f \n').join('');
  partes.push(Buffer.from(`xref\n0 ${o.length}\n${xref}trailer\n<</Size ${o.length}/Root 1 0 R>>\nstartxref\n${largo}\n%%EOF`));
  writeFileSync(ruta, Buffer.concat(partes));
}
