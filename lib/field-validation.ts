export type FieldIssue = { name:string; message:string; row?:number };

export const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const validEmail = (value:string) => value.length<=180 && emailPattern.test(value);
export const phonePattern = /^\+?[0-9][0-9 ()-]{5,24}$/;
export const staffUsernamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{7,63}$/;
export const decimalPattern = /^[0-9]{1,9}(\.[0-9]{1,2})?$/;

export function validDate(value:string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+"T00:00:00Z");
  return Number.isFinite(date.valueOf()) && date.toISOString().startsWith(value);
}

export const documentLimit = 35*1024*1024;
export const signatureLimit = 5*1024*1024;

export function documentMime(bytes:Uint8Array) {
  if ([37,80,68,70,45].every((byte,index)=>bytes[index]===byte)) return "application/pdf";
  if ([255,216,255].every((byte,index)=>bytes[index]===byte)) return "image/jpeg";
  if ([137,80,78,71,13,10,26,10].every((byte,index)=>bytes[index]===byte)) return "image/png";
  return "";
}

export function documentError(size:number, mime:string, category:string) {
  if (category==="signature") {
    if (size<=0 || size>=signatureLimit || !["image/jpeg","image/png"].includes(mime)) return "Choose a JPEG or PNG signature under 5 MB.";
    return;
  }
  if (size<=0 || size>documentLimit) return "Choose a non-empty file up to 35 MB.";
  if (category==="photo" && !["image/jpeg","image/png"].includes(mime)) return "Choose a JPEG or PNG photograph.";
  if (category==="pdf" && mime!=="application/pdf") return "Choose a PDF.";
  if (!mime) return "Choose a PDF, JPEG, or PNG file.";
}
