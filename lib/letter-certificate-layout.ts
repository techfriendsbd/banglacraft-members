import { escapeCertificateText as escape } from "./membership-certificate-layout";

const association = "Bangladesh Handicrafts Manufacturers and Exporters Association";
const styles = `
  *{box-sizing:border-box}
  body{margin:0;color:#171717;font:12pt/1.6 Georgia,"Liberation Serif",serif}
  main{padding:6mm 9mm 0}
  header{display:grid;grid-template-columns:18mm 1fr;align-items:center;gap:6mm}
  header img{width:18mm;height:29mm;object-fit:contain}
  .names{display:grid;grid-template-columns:1fr 1.15fr;gap:4mm;border-bottom:1px solid;padding-bottom:2mm}
  .names strong,.names small{display:block}
  .names strong{font-size:19pt;line-height:1.22}
  .names [lang=bn]{font-family:"Noto Sans Bengali",sans-serif}
  .names small,.contact{font-size:9pt;line-height:1.3}
  .contact{margin:1.7mm 0 0}
  .meta{display:flex;justify-content:space-between;gap:5mm;margin:9mm 0 0;overflow-wrap:anywhere}
  .meta time{white-space:nowrap}
  .notice{text-align:center;border:1px solid #a24a30;color:#813319;margin:3mm 0;font:700 9pt/1.6 sans-serif}
  h1{text-align:center;text-decoration:underline;font-size:17pt;line-height:1.25;margin:17mm 0 9mm;overflow-wrap:anywhere;break-after:avoid}
  .member{margin:0 0 3mm;font-size:10pt}
  .prose{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;text-align:justify;orphans:2;widows:2}
  footer{margin-top:10mm;break-inside:avoid}
  .closing p{margin:0 0 2.5mm}
  .signature{display:flex;justify-content:space-between;align-items:end;gap:6mm;margin-top:8mm;line-height:1.4}
  .signature img{display:block;object-fit:contain}
  .officer img{width:36mm;height:13mm;object-position:left bottom}
  .seal{width:16mm;height:16mm}
  .noc{font-size:11pt;line-height:1.4}
  .noc .meta{margin-top:6mm}
  .noc h1{margin-top:9mm;margin-bottom:5mm}
  .noc p:not(.contact):not(.notice){margin-top:2.5mm;margin-bottom:2.5mm}
  .noc footer{margin-top:6mm}
  .noc .signature{margin-top:5mm}
  .noc h2{font-size:12pt;margin:4mm 0 2mm;break-after:avoid}
  .noc table{border-collapse:collapse;width:100%;font-size:10pt;line-height:1.35;margin:2mm 0}
  .noc th,.noc td{border:1px solid #555;padding:1mm 2mm;text-align:left;overflow-wrap:anywhere}
  .noc tr{break-inside:avoid}
  .noc .shipment th{width:34%}
  .noc .document-date{white-space:nowrap}
`;

export function letterCertificateHtml({
  reference,date,recipient,company,serial,prose,office,logo,signature,signerName,signerRole,seal,notice,nocDetails,
}: {
  reference:string; date:string; recipient:string; company:string; serial:string; prose:string;
  office:string; logo:string; signature?:string; signerName?:string; signerRole:string; seal?:string; notice?:string; nocDetails?:{purpose:string;shipmentHtml?:string};
}) {
  const printDate = date.split("-").reverse().join("/");
  const title = nocDetails ? "No Objection Certificate" : "Letter of Certification";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title}</title>
  <style>${styles}</style><body><main${nocDetails ? ' class="noc"' : ""}>
    <header><img src="${logo}" alt="Banglacraft"><div>
      <div class="names">
        <div lang="bn"><strong>বাংলাক্রাফট</strong><small>বাংলাদেশ হস্তশিল্প প্রস্তুতকারক ও রপ্তানিকারক সমিতি</small></div>
        <div><strong>BANGLACRAFT</strong><small>${association}</small></div>
      </div>
      <p class="contact">${escape(office)}<br>info@banglacraft.org · banglacraft.org</p>
    </div></header>
    <div class="meta"><span>${escape(reference)}</span><time datetime="${escape(date)}">Date: ${escape(printDate)}</time></div>
    ${notice ? `<p class="notice">${escape(notice)}</p>` : ""}
    <h1>${nocDetails ? title : escape(recipient || "To Whom It May Concern:")}</h1>
    <p class="member"><strong>${escape(company)}</strong> · Membership ID ${escape(serial)}</p>
    ${nocDetails?.purpose ? `<h2>${escape(nocDetails.purpose)}</h2>` : ""}
    ${nocDetails?.shipmentHtml || ""}
    <p class="prose">${escape(prose)}</p>
    <footer>
      <div class="closing"><p>Thanks &amp; Regards</p><p>Sincerely Yours</p></div>
      <div class="signature"><div class="officer">
        ${signature ? `<img src="${signature}" alt="${escape(signerRole)}’s signature">` : ""}
        ${signerName ? `<div>(${escape(signerName)})</div>` : ""}
        <div>${escape(signerRole)}</div><div>${association} (BANGLACRAFT)</div>
      </div>${seal ? `<img class="seal" src="${seal}" alt="Banglacraft seal">` : ""}</div>
    </footer>
  </main></body></html>`;
}
