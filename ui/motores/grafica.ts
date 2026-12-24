/** Lo que cada marca entiende por calidad (de 0, la mejor, a 2) y por no pasar de un caudal. Lo usan los vídeos y la comprobación de src/main.ts */
export const GRAFICAS: Record<string, { marca: string; calidad: string[][]; caudal: string[] }> = {
  h264_nvenc: { marca: 'NVIDIA', calidad: [21, 26, 32].map(q => ['-preset', 'p5', '-tune', 'hq', '-rc', 'vbr', '-cq', `${q}`, '-b:v', '0']), caudal: ['-preset', 'p6', '-tune', 'hq', '-rc', 'vbr', '-multipass', 'fullres', '-spatial-aq', '1'] },
  h264_qsv: { marca: 'Intel', calidad: [21, 26, 32].map(q => ['-preset', 'medium', '-global_quality', `${q}`]), caudal: ['-preset', 'slow'] },
  h264_amf: { marca: 'AMD', calidad: [21, 26, 32].map(q => ['-usage', 'transcoding', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', `${q}`, '-qp_p', `${q + 1}`, '-qp_b', `${q + 3}`]), caudal: ['-usage', 'transcoding', '-quality', 'quality', '-rc', 'vbr_peak'] },
};
export const conCalidad = (g: string, i: number) => ['-c:v', g, ...GRAFICAS[g].calidad[i]];
export const conCaudal = (g: string, k: number) => ['-c:v', g, ...GRAFICAS[g].caudal, '-b:v', `${k}k`, '-maxrate', `${Math.round(k * 1.5)}k`, '-bufsize', `${k * 2}k`];
/** Lo que se le puede pedir a la gráfica: solo H.264 */
export const SALE = ['mp4', 'mkv', 'mov'];
