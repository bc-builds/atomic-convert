declare module 'turndown-plugin-gfm' { import type T from 'turndown'; export const gfm: T.Plugin }
declare module 'html-to-pdfmake' { export default function f(html: string, o?: object): unknown[] }
declare module 'pdfmake/build/pdfmake' { const x: { addVirtualFileSystem(v: object): void; createPdf(d: object): { getBuffer(): Promise<Uint8Array> } }; export default x }
declare module 'pdfmake/build/vfs_fonts' { const x: object; export default x }
declare module 'mammoth' { const x: { convertToHtml(e: { arrayBuffer: ArrayBuffer }, o?: object): Promise<{ value: string }> }; export default x }
declare module 'buffer/' { export const Buffer: unknown }
declare module 'pdfjs-dist/legacy/build/pdf.min.mjs' { export * from 'pdfjs-dist' }
