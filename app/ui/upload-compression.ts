import { documentMime } from "../../lib/field-validation";

const uploadCompressionThreshold = 1024*1024;
const jpegQuality = 0.95;
const maxImagePixels = 24_000_000;
const pdfTimeout = 8000;

type PdfCompressor = {
  load(): Promise<void>;
  exec(args: string[], options: {files:{name:string;data:Blob}[];outputs:string[];timeoutMs:number}):
    Promise<{files:{name:string;data:Uint8Array<ArrayBuffer>}[]}>;
};
let pdfCompressor: Promise<PdfCompressor> | undefined;

function loadPdfCompressor() {
  const baseUrl = new URL("/vendor/qpdf/",location.origin).href;
  return new Promise<PdfCompressor>((resolve,reject) => {
    const script = document.createElement("script");
    const timeout = window.setTimeout(() => {
      script.remove();
      reject(new Error("PDF compression took too long to load."));
    },15000);
    function finish() {
      window.clearTimeout(timeout);
      script.remove();
    }
    function fail() {
      finish();
      reject(new Error("Could not load PDF compression."));
    }
    script.onerror = fail;
    script.onload = () => {
      const api = (window as Window & {WasmZooQpdf?:{loadHosted(options:{baseUrl:string}):PdfCompressor}}).WasmZooQpdf;
      if (!api) return fail();
      const compressor = api.loadHosted({baseUrl});
      void compressor.load().then(() => { finish(); resolve(compressor); },fail);
    };
    script.src = new URL("browser-qpdf.js",baseUrl).href;
    document.head.append(script);
  });
}

async function compressPdf(file: File) {
  const qpdf = await (pdfCompressor ??= loadPdfCompressor());
  const input = "/input.pdf";
  const metadata = "/metadata.json";
  const output = "/output.pdf";
  const options = {files:[{name:input,data:file}],timeoutMs:pdfTimeout};
  const inspection = await qpdf.exec(["--json=2","--json-key=qpdf",input,metadata],{...options,outputs:[metadata]});
  const structure = inspection.files[0]?.data;
  // Rewriting these PDFs can invalidate signatures, certification, or encryption.
  if (!structure?.length || /"\/(?:AcroForm|ByteRange|DocMDP|Encrypt|Perms|SigFlags)"\s*:|"\/(?:Sig|DocTimeStamp)"/.test(new TextDecoder().decode(structure))) return;

  const result = await qpdf.exec(["--compress-streams=y","--recompress-flate",input,output],{...options,outputs:[output]});
  const bytes = result.files[0]?.data;
  if (bytes && documentMime(bytes)==="application/pdf") return new Blob([bytes],{type:"application/pdf"});
}

async function compressJpeg(file: File) {
  const image = await createImageBitmap(file,{imageOrientation:"from-image"});
  try {
    if (image.width*image.height>maxImagePixels) return;
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(image,0,0);
    return await new Promise<Blob|null>(resolve => canvas.toBlob(resolve,"image/jpeg",jpegQuality));
  } finally {
    image.close();
  }
}

export async function compressUpload(file: File, category: string, onStart: () => void) {
  if (category==="signature" || file.size<uploadCompressionThreshold) return file;
  try {
    const mime = documentMime(new Uint8Array(await file.slice(0,8).arrayBuffer()));
    if (mime!=="application/pdf" && mime!=="image/jpeg") return file;
    onStart();
    const compressed = mime==="application/pdf" ? await compressPdf(file) : await compressJpeg(file);
    if (compressed?.type===mime && compressed.size>0 && compressed.size<=file.size*0.95) {
      return new File([compressed],file.name,{type:mime,lastModified:file.lastModified});
    }
  } catch {
    // An unsupported or unreadable file can still be submitted as selected.
  }
  return file;
}
