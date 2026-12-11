import { escapeCertificateText as escape } from "./membership-certificate-layout";

export const certificateAssociationName = "Bangladesh Handicrafts Manufacturers and Exporters Association";

export const certificateLetterheadStyles = `
  .certificate-letterhead{width:186mm;display:grid;grid-template-columns:22mm 1fr;gap:5mm;align-items:center;
    color:#171717;font:10pt/1.35 "Noto Sans Bengali",sans-serif;break-inside:avoid}
  .certificate-letterhead img{width:100%;height:31mm;object-fit:contain}
  .letterhead-names{display:grid;grid-template-columns:1fr 1.15fr;gap:4mm;align-items:start;padding-bottom:2mm;border-bottom:1px solid #333}
  .letterhead-names strong,.letterhead-names small{display:block}
  .letterhead-names strong{font:700 17pt/1.25 "Noto Serif Bengali","Noto Sans Bengali",serif}
  .letterhead-names [lang=en]{font-family:Georgia,serif}
  .letterhead-names small{margin-top:1mm;font-size:9pt}
  .letterhead-contact{margin:1.5mm 0 0;font-size:8.5pt}
`;

export function certificateLetterhead(office:string, logo:string) {
  return `<header class="certificate-letterhead"><img src="${logo}" alt="Banglacraft">
    <div><div class="letterhead-names">
      <div lang="bn"><strong>বাংলাক্রাফট</strong><small>বাংলাদেশ হস্তশিল্প প্রস্তুতকারক ও রপ্তানিকারক সমিতি</small></div>
      <div lang="en"><strong>BANGLACRAFT</strong><small>${certificateAssociationName}</small></div>
    </div><p class="letterhead-contact" lang="en">${escape(office)}<br>banglacraft.org</p></div>
  </header>`;
}
