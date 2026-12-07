import type { Page } from "playwright-core";

export const escapeCertificateText = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, character =>
  ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[character]!);

type MembershipCertificate = {
  company: string;
  address?: string;
  representative?: string;
  category: string;
  serial: string;
  issuedOn: string;
  expiresOn: string;
  logo: string;
  qr: string;
  secretary?: string;
  president?: string;
  seal?: string;
  watermark?: string;
};

const association = "Bangladesh Handicrafts Manufacturers & Exporters Association";
const address = "Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205, Bangladesh";
const monthName = new Intl.DateTimeFormat("en-GB",{month:"long",timeZone:"UTC"});

function certificateDate(value: string) {
  const date = new Date(value+"T00:00:00Z");
  const day = date.getUTCDate();
  const suffix = day >= 11 && day <= 13 ? "th" : ["th","st","nd","rd"][day % 10] || "th";
  return { day:day + suffix, month:monthName.format(date), year:date.getUTCFullYear() };
}

const frame = `<svg class="frame" viewBox="0 0 297 210" aria-hidden="true">
  <defs>
    <g id="corner" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <path stroke-width=".55" d="M2 37C8 33 5 24 10 20c3-3 8-2 8 2 0 3-4 4-5 1M37 2C33 8 24 5 20 10c-3 3-2 8 2 8 3 0 4-4 1-5M7 17C8 8 16 5 20 7c2 1 1 4-1 4-2 0-3-2-1-3M17 7C8 8 5 16 7 20c1 2 4 1 4-1 0-2-2-3-3-1"/>
      <path stroke-width=".33" d="M2 32C5 29 4 20 9 17C3 17 1 11 5 7c3-4 9-2 9 2M32 2C29 5 20 4 17 9C17 3 11 1 7 5c-4 3-2 9 2 9M5 27c4-1 6-6 9-7M27 5c-1 4-6 6-7 9M10 29c0-3 3-5 5-5M29 10c-3 0-5 3-5 5"/>
      <path fill="currentColor" stroke="none" d="M3 38c1-3 3-4 4-4-1 3-3 5-4 4ZM38 3c-3 1-4 3-4 4 3-1 5-3 4-4ZM11 14c0-3 1-4 3-4 1 2-1 4-3 4ZM14 11c-3 0-4 1-4 3 2 1 4-1 4-3ZM3 24l2-2 1 3-2 2ZM24 3l-2 2 3 1 2-2Z"/>
      <circle cx="10.2" cy="10.2" r=".9" fill="currentColor" stroke="none"/>
      <circle cx="14.5" cy="26.5" r=".65" fill="currentColor" stroke="none"/>
      <circle cx="26.5" cy="14.5" r=".65" fill="currentColor" stroke="none"/>
    </g>
    <g id="flourish" fill="none" stroke="currentColor" stroke-width=".48" stroke-linecap="round">
      <path d="M-19 0c5 0 8-5 13-5 2.6 0 3.8 2.6 2 4.3-1.2 1.1-3.4.4-3.4-1.2M19 0c-5 0-8-5-13-5-2.6 0-3.8 2.6-2 4.3 1.2 1.1 3.4.4 3.4-1.2M-19 0c5 0 8 5 13 5 2.6 0 3.8-2.6 2-4.3-1.2-1.1-3.4-.4-3.4 1.2M19 0c-5 0-8 5-13 5-2.6 0-3.8-2.6-2-4.3 1.2-1.1 3.4-.4 3.4 1.2"/>
      <path d="M0-3.9 3.9 0 0 3.9-3.9 0Z" fill="currentColor" stroke="none"/>
      <circle cx="-22" r=".65" fill="currentColor" stroke="none"/><circle cx="22" r=".65" fill="currentColor" stroke="none"/>
    </g>
  </defs>
  <g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
    <path stroke-width=".55" d="M43 8H121m55 0h78M43 202h78m55 0h78M8 43v38m0 48v38m281-124v38m0 48v38"/>
    <path stroke-width=".2" d="M43 10H121m55 0h78M43 200h78m55 0h78M10 44v37m0 48v37m277-122v37m0 48v37"/>
    <path stroke-width=".6" d="M31 15H266L282 31V179L266 195H31L15 179V31Z"/>
    <path stroke-width=".24" d="M32 16.8H265L280.2 32V178L265 193.2H32L16.8 178V32Z"/>
  </g>
  <use href="#corner" x="3" y="3"/><use href="#corner" transform="translate(294 3) scale(-1 1)"/>
  <use href="#corner" transform="translate(3 207) scale(1 -1)"/><use href="#corner" transform="translate(294 207) scale(-1 -1)"/>
  <use href="#flourish" transform="translate(148.5 8)"/><use href="#flourish" transform="translate(148.5 202)"/>
  <use href="#flourish" transform="translate(8 105) rotate(90)"/><use href="#flourish" transform="translate(289 105) rotate(90)"/>
</svg>`;

const titleFlourish = `<svg class="title-flourish" viewBox="0 0 120 11" aria-hidden="true">
  <g fill="none" stroke="currentColor" stroke-width=".75" stroke-linecap="round">
    <path d="M2 8h30c8 0 11-6 17-6 3 0 4 3 2 4.5-1.5 1-3.3-.4-2.5-1.4M118 8H88c-8 0-11-6-17-6-3 0-4 3-2 4.5 1.5 1 3.3-.4 2.5-1.4M35 8c8 2 16 1 23-2M85 8c-8 2-16 1-23-2"/>
    <path fill="currentColor" d="m60 1 4 4-4 4-4-4Z"/>
    <circle cx="30" cy="8" r="1.2" fill="currentColor"/><circle cx="90" cy="8" r="1.2" fill="currentColor"/>
  </g>
</svg>`;

const styles = `
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{color:#17231e;font:10pt/1.25 "Noto Sans",Arial,sans-serif}
  .certificate{position:relative;width:297mm;height:209.8mm;overflow:hidden;background:#fffdf8;padding:21mm 25mm 19mm;display:grid;grid-template-rows:22mm 38mm minmax(0,1fr) 30mm;gap:1.5mm;isolation:isolate}
  .frame{color:#294332;position:absolute;inset:0;width:100%;height:100%;z-index:-1}
  .brand-watermark{position:absolute;z-index:-1;width:76mm;height:76mm;object-fit:contain;top:78mm;left:110.5mm;opacity:.065}
  .association{text-align:center}
  .association-name{font-size:15pt;font-weight:750;padding:0 1mm;letter-spacing:-.02em}
  .office-address{font-weight:650;margin-top:1.8mm;font-size:10pt}
  .registration{margin-top:1.25mm;font-size:9.25pt}
  .fraction{display:inline-grid;text-align:center;vertical-align:middle;line-height:1;font-size:.82em;margin:0 .1em}
  .fraction b{font-weight:normal;border-bottom:.4pt solid currentColor;padding:0 1px .7px}
  .fraction span{padding-top:.5px}
  .masthead{display:grid;grid-template-columns:33mm 1fr 33mm;align-items:center;text-align:center}
  .logo{width:29mm;height:29mm;object-fit:contain;justify-self:center}
  .certificate-title{color:#203b2a;line-height:1}
  h1{margin:.2mm 0 1mm;font:italic 650 25pt/1.12 "Noto Serif",Georgia,serif}
  .title-flourish{width:48mm;height:5mm;display:block;margin:auto}
  .title-flourish:last-child{transform:rotate(180deg)}
  .verification{align-self:start;justify-self:center;text-align:center;font-weight:750;font-size:11pt;white-space:nowrap}
  .verification img{display:block;width:27mm;height:27mm;margin:0 auto 1mm;background:white;image-rendering:pixelated}
  .certificate-copy{min-width:0;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:.33em;font:italic 16.5pt/1.36 "Noto Serif","Noto Sans Bengali",Georgia,serif;overflow-wrap:anywhere}
  .certificate-copy p{margin:0}
  .named-line{display:flex;align-items:baseline;gap:2.5mm}
  .named-line>span:first-child{flex:none}
  .entry{font-family:"Noto Sans","Noto Sans Bengali",Arial,sans-serif;font-weight:750;min-width:0}
  .filled-line{flex:1;border-bottom:.55pt dashed #718276;text-align:center}
  .company{text-transform:uppercase}
  .address-line{border-bottom:.55pt dashed #718276;text-align:center}
  .issue-part{padding:0 .5em;border-bottom:.55pt dashed #718276;white-space:nowrap}
  .signatures{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:end;text-align:center;padding:0 5mm}
  .signatures>div{display:grid;grid-template-rows:20mm 5mm;align-items:end;justify-items:center;gap:1mm;font-size:10pt;font-weight:700}
  .signatures img{max-width:47mm;max-height:18mm;object-fit:contain;mix-blend-mode:multiply}
  .signatures .office-seal img{max-width:21mm;max-height:21mm}
  .signature-title{width:39mm;border-top:.65pt solid #294332;padding-top:1mm}
  .office-seal .signature-title{border:0}
  .test-notice{color:#a13b2d;text-align:center;font-size:9pt;font-weight:700;position:absolute;top:77mm;left:28mm;right:28mm}
`;

export function membershipCertificateHtml(details: MembershipCertificate) {
  const text = escapeCertificateText;
  const issue = certificateDate(details.issuedOn);
  const expires = certificateDate(details.expiresOn);
  const category = (details.category || "").trim().replace(/^\S/u,character=>character.toUpperCase());
  const signing = (uri: string | undefined, label: string) =>
    uri ? `<img src="${text(uri)}" alt="${label}">` : "<span></span>";
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Membership Certificate</title><style>${styles}</style><body>
  <main class="certificate">
    ${frame}<img class="brand-watermark" alt="" src="${text(details.logo)}">
    <header class="association">
      <div class="association-name">${text(association)} (Banglacraft)</div>
      <div class="office-address">Address: ${text(address)}</div>
      <div class="registration">Registration No. T.O. <span class="fraction" aria-label="138 over 5"><b>138</b><span>5</span></span>/80 Dated October 3, 1980</div>
    </header>
    <div class="masthead">
      <img class="logo" alt="Banglacraft" src="${text(details.logo)}">
      <div class="certificate-title">${titleFlourish}<h1>Membership Certificate</h1>${titleFlourish}</div>
      <div class="verification"><img src="${text(details.qr)}" alt="Certificate verification QR code">BM-ID: ${text(details.serial)}</div>
    </div>
    ${details.watermark ? `<div class="test-notice">${text(details.watermark)}</div>` : ""}
    <section class="certificate-copy">
      <p class="named-line"><span>This is to certify that M/s</span><strong class="entry filled-line company">${text(details.company)}</strong></p>
      <p class="entry address-line">${text(details.address) || "&nbsp;"}</p>
      <p>is ${category ? `an <strong>${text(category)}</strong>` : "a"} Member of ${text(association)} (Banglacraft). The firm is engaged in handicrafts business.</p>
      <p class="named-line"><span>It is represented by</span><strong class="entry filled-line">${text(details.representative) || "&nbsp;"}</strong></p>
      <p>This Membership Certificate shall remain valid through <strong>${expires.day} ${expires.month} ${expires.year}</strong>, issued under the Common Seal of the Association this <b class="entry issue-part">${issue.day}</b> day of <b class="entry issue-part">${issue.month} ${issue.year}</b>.</p>
    </section>
    <footer class="signatures">
      <div class="office-seal">${signing(details.seal,"Banglacraft seal")}<span class="signature-title">Seal of Issuing Office</span></div>
      <div>${signing(details.secretary,"Secretary signature")}<span class="signature-title">Secretary</span></div>
      <div>${signing(details.president,"President signature")}<span class="signature-title">President</span></div>
    </footer>
  </main></body></html>`;
}


export async function fitMembershipCertificate(page: Pick<Page,"evaluate">) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const copy = document.querySelector<HTMLElement>(".certificate-copy");
    if (!copy) return;
    let fontSize = parseFloat(window.getComputedStyle(copy).fontSize);
    while (copy.scrollHeight > copy.clientHeight && fontSize > 8) {
      fontSize -= 0.5;
      copy.style.fontSize = fontSize + "px";
    }
  });
}
