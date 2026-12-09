import type { Page } from "playwright-core";
import type { PortalRequest } from "./db";
import { escapeCertificateText as escape } from "./membership-certificate-layout";

const styles = `
  *{box-sizing:border-box}
  body{margin:0;color:#171717;font:10pt/1.35 "Noto Sans Bengali",sans-serif}
  .cash-certificate{width:186mm;min-height:275mm;display:flex;flex-direction:column}
  header{display:grid;grid-template-columns:22mm 1fr;gap:5mm;align-items:center}
  header img{width:100%;height:31mm;object-fit:contain}
  .names{display:grid;grid-template-columns:1fr 1.15fr;gap:4mm;align-items:start;padding-bottom:2mm;border-bottom:1px solid #333}
  .names strong,.names small{display:block}
  .names strong{font:700 17pt/1.25 "Noto Serif Bengali","Noto Sans Bengali",serif}
  .names [lang=en]{font-family:Georgia,serif}
  .names small{margin-top:1mm;font-size:9pt}
  .contact{margin:1.5mm 0 0;font-size:8.5pt}
  .meta{display:flex;justify-content:space-between;gap:4mm;margin:4mm 0 2mm}
  .meta span:last-child{white-space:nowrap}
  .watermark{margin:1mm 0 2mm;padding:1mm 0;border:1px solid #a24a30;color:#813319;text-align:center;font:700 8pt/1.3 sans-serif}
  h1{margin:0;text-align:center;font-size:13pt;text-decoration:underline}
  .subtitle{margin:1mm 0 3mm;text-align:center;font-weight:700}
  dl{margin:0}
  .entry{display:grid;grid-template-columns:35% minmax(0,1fr);gap:3mm;margin-bottom:.55mm;break-inside:avoid}
  dt,dd{margin:0;overflow-wrap:anywhere}
  dd{position:relative;padding-left:2mm}
  dd::before{content:":";position:absolute;left:0}
  .values{display:flex;flex-wrap:wrap;gap:0 3mm;align-items:baseline;white-space:pre-line}
  .values > :first-child{flex:1 1 27mm}
  .detail{font-weight:400}
  .secondary{margin-top:.65mm;font-size:9pt}
  .subfield dt{padding-left:4mm}
  .fob{font-weight:700}
  .declaration{break-inside:avoid}
  .exporter{display:block;margin:1.5mm 0;text-align:right;font-size:9pt}
  .exporter img{display:block;width:43mm;height:10mm;margin:0 0 0 auto;object-fit:contain;object-position:right bottom}
  .statement{margin:0;text-align:justify;orphans:2;widows:2}
  footer{margin-top:auto;padding-top:4mm;break-inside:avoid}
  .signers{display:grid;grid-template-columns:1fr 24mm 1fr;align-items:end;gap:4mm;text-align:center}
  .officer{justify-self:start;width:48mm;font-weight:700}
  .officer:last-child{justify-self:end}
  .officer img{display:block;width:100%;height:13mm;object-fit:contain;object-position:center bottom}
  .seal{width:100%;height:16mm;object-fit:contain}
  .notice{margin:3mm 0 0;padding-top:2mm;border-top:1px solid #777;text-align:center;font-size:8.5pt}
`;

export function cashIncentiveCertificateHtml({
  row,reference,date,signatureDate,office,logo,exporterSignature,secretary,president,seal,notice,preview,
}: {
  row:PortalRequest; reference:string; date:string; signatureDate:string; office:string; logo:string; exporterSignature:string;
  secretary?:string; president?:string; seal?:string; notice?:string; preview:boolean;
}) {
  const data = row.data;
  const text = (key:string) => escape(data[key]);
  const detail = (label:string,value:unknown,prefix = "") =>
    value ? `<span class="detail">${label} ${prefix}${escape(value)}</span>` : "";
  const dates = (key:string) => detail("তারিখ",data[key]);
  const money = (key:string,currency = "USD") => detail("মূল্য",data[key],currency+" ");
  const values = (primary:string,...details:string[]) =>
    `<div class="values"><span>${primary}</span>${details.join("")}</div>`;
  const address = (key:string) => data[key] ? `<div class="secondary">ঠিকানা · ${text(key)}</div>` : "";
  const entry = (label:string,content:string,className = "") =>
    `<div class="entry ${className}"><dt>${label}</dt><dd>${content}</dd></div>`;
  const signature = `<div class="exporter"><img src="${exporterSignature}" alt="Exporter’s authorized signature">
    (রপ্তানিকারকের স্বাক্ষর ও তারিখ · ${escape(signatureDate)})</div>`;
  const declaration = row.submitted_data?.cashExporterDeclaration ||
    "রপ্তানিকারকের ঘোষণা। উপরে প্রদত্ত তথ্য এবং স্থানীয় উপকরণ ও সরবরাহকারীর বিবরণ সঠিক।";
  const officer = (role:string,signatureUrl?:string) =>
    `<div class="officer">${signatureUrl ? `<img src="${signatureUrl}" alt="${role}">` : ""}${role}<br>বাংলাক্রাফট</div>`;

  return `<!doctype html><html lang="bn"><meta charset="utf-8"><title>নগদ সহায়তার সনদপত্র</title>
    <style>${styles}</style><body><main class="cash-certificate">
    <header><img src="${logo}" alt="Banglacraft">
      <div><div class="names">
        <div><strong>বাংলাক্রাফট</strong><small>বাংলাদেশ হস্তশিল্প প্রস্তুতকারক ও রপ্তানিকারক সমিতি</small></div>
        <div lang="en"><strong>BANGLACRAFT</strong><small>Bangladesh Handicrafts Manufacturers and Exporters Association</small></div>
      </div><p class="contact" lang="en">${escape(office)}<br>banglacraft.org</p></div>
    </header>
    <div class="meta"><span>${escape(reference)}</span><span>তারিখ · ${escape(date)}</span></div>
    ${notice ? `<div class="watermark">${notice}</div>` : ""}
    <h1>নগদ সহায়তার সনদপত্র</h1><p class="subtitle">হাতে তৈরি পণ্য</p>
    <div class="cash-copy">
    <dl>
      ${entry("১। রপ্তানিকারক প্রতিষ্ঠানের নাম",values(text("exporter"))+address("exporterAddress"))}
      ${entry("২। রপ্তানি চুক্তি বা ঋণপত্র নম্বর",values(text("contract"),dates("contractDate"),money("contractValue")))}
      ${entry("৩। বিদেশি ক্রেতার নাম",values(text("buyer"))+address("buyerAddress"))}
      ${entry("৪। বিদেশি ক্রেতার ব্যাংকের নাম",values(text("bank"))+address("bankAddress"))}
      ${entry("৫। ইনভয়েস নম্বর",values(text("invoice"),dates("invoiceDate")))}
      ${entry("পরিমাণ ও মূল্য",values(text("invoiceQuantity"),money("invoiceValue")),"subfield")}
      ${entry("৬। ব্যবহৃত স্থানীয় উপকরণের বিবরণ",values(text("inputs")))}
      ${entry("পরিমাণ ও মূল্য",values(text("inputQuantity"),money("inputValue","BDT")),"subfield")}
      ${entry("সরবরাহকারীর নাম ও ঠিকানা",values(text("suppliers")),"subfield")}
      ${entry("৭। রপ্তানি পণ্যের বিবরণ",values(text("goods")))}
      ${entry("পরিমাণ ও মূল্য",values(text("goodsQuantity"),money("goodsValue")),"subfield")}
      ${entry("৮। জাহাজীকরণের তারিখ",values(text("shipmentDate"),detail("গন্তব্য",data.destination)))}
      ${entry("৯। ইএক্সপি নম্বর",values(text("exp"),dates("expDate"),money("expValue")))}
      ${entry("১০। মোট প্রত্যাবাসিত রপ্তানিমূল্য",values(data.proceeds ? `USD ${text("proceeds")}` : "",dates("proceedsDate")))}
      ${entry("১১। প্রত্যাবাসিত রপ্তানিমূল্যের সনদ নম্বর",values(text("prc"),dates("prcDate")))}
      ${entry("১২। নিট এফওবি মূল্য",values(`USD ${escape(row.summary.fob || data.fob)}`),"fob")}
    </dl>
    <section class="declaration">${signature}<p class="statement">${escape(declaration)}</p></section>
    <section class="declaration">${signature}<p class="statement">রপ্তানীকারকের উপরোক্ত ঘোষণাদির যথার্থতা যাচাইয়ান্তে সঠিক পাওয়া গিয়াছে, ঘোষণা মোতাবেক সঠিক মূল্যে সংগৃহীত উৎপাদন উপকরণাদি সঠিক পরিমাণ ব্যবহারের মাধ্যমে উৎপাদিত হাতে তৈরী পণ্য রপ্তানী করা হইয়াছে। ঘোষিত রপ্তানীমূল্য যুক্তিযুক্ত ও বিদ্যমান আন্তর্জাতিক বাজার মূল্যের সঙ্গে সংগতিপূর্ণ পাওয়া গিয়াছে এবং বিদেশী ক্রেতার যথার্থতা/বিশ্বাসযোগ্যতা সম্পর্কেও নিশ্চিত হওয়া গিয়াছে। প্রত্যাবাসিত মূল্যের অনুকূলে উপরোক্ত রপ্তানীকারককে নগদ সহায়তা প্রদানের জন্য সুপারিশ করা হইল।</p></section>
    </div>
    <footer>${preview ? "" : `<div class="signers">${officer("সচিব",secretary)}
      <div>${seal ? `<img class="seal" src="${seal}" alt="Banglacraft seal">` : ""}</div>${officer("সভাপতি",president)}</div>`}
      <p class="notice">কোন প্রকার ঘষামাজা, কাটাছেঁড়া, বা সংশোধন করা হইলে এই প্রত্যয়নপত্র বাতিল বলিয়া গণ্য হইবে।</p>
    </footer></main></body></html>`;
}

export async function fitCashIncentiveCertificate(page: Pick<Page,"evaluate">) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const sheet = document.querySelector<HTMLElement>(".cash-certificate")!;
    const copy = sheet.querySelector<HTMLElement>(".cash-copy")!;
    const printHeight = Math.ceil(parseFloat(getComputedStyle(sheet).minHeight));
    const fits = () => sheet.getBoundingClientRect().height <= printHeight;
    if (fits()) return;

    // Fit the form and declarations while keeping the letterhead and officer signatures at full size.
    let lower = 0;
    let upper = 100;
    while (upper - lower > 1) {
      const scale = Math.floor((lower + upper) / 2);
      copy.style.zoom = String(scale / 100);
      if (fits()) lower = scale;
      else upper = scale;
    }
    copy.style.zoom = String(lower / 100);
  });
}
