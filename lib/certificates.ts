import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import QRCode from "qrcode";
import { chromium } from "playwright-core";
import { mail } from "./auth";
import { cashPaymentState, gatewayCertificateKinds, nocAttachmentApplication, titles } from "./catalog";
import { type PortalRequest, InputError, appOrigin, check, isoDate, query, reference, transaction } from "./db";
import { escapeCertificateText as escape, fitMembershipCertificate, membershipCertificateHtml } from "./membership-certificate-layout";
import { audit, createMember, emailUpdate } from "./workflow";
import { certificateSignatureVersions, needsTwoSigners, uploadedSigningActive } from "./staff-signing";

const img = (value: string | undefined, label: string) => value ? `<img src="${value}" alt="${label}">` : "";
const dataUrl = (mime: string, buffer: Buffer) => `data:${mime};base64,${buffer.toString("base64")}`;
const testing = () => process.env.PORTAL_TEST === "1";
async function artwork(name: string) {
  const path = process.env[name];
  if (!path) return undefined;
  const bytes = await readFile(path);
  if (bytes.subarray(0,3).equals(Buffer.from([255,216,255]))) return dataUrl("image/jpeg",bytes);
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return dataUrl("image/png",bytes);
  throw new Error("Signing assets must be JPEG or PNG.");
}
async function signers(row: PortalRequest, {preview = false,client,includeBytes = false}: {
  preview?:boolean; client?:PoolClient; includeBytes?:boolean;
} = {}) {
  if (preview) return {};
  const versions = await certificateSignatureVersions(row.id,client,includeBytes);
  const seal = testing() ? undefined : await artwork("OFFICIAL_SEAL");
  check(testing() || seal,"The official Banglacraft seal is required before issuance.",503);
  if (versions.length) {
    const steps = row.kind==="renewal" ? ["renewal"] : needsTwoSigners(row.kind) ? ["reviewer","approver"] : ["approver"];
    check(versions.length === (needsTwoSigners(row.kind) ? 2 : 1) &&
      steps.every(step=>versions.some(version=>version.step===step)) &&
      new Set(versions.map(version=>version.staff_id)).size===versions.length,
      "The recorded certificate signatures are incomplete. Contact the Secretariat.",503);
    const images = Object.fromEntries(versions.map(version=>[version.office,
      version.content ? dataUrl(version.mime,version.content) : undefined]));
    return { secretary:images.secretary,president:images.president,seal };
  }
  const kind = row.kind;
  // Officers record their signatures after payment for these services.
  if (row.state===cashPaymentState && await uploadedSigningActive(client)) return {seal};
  // Approvals and renewals already pending at activation keep their configured signers.
  if (testing()) return {};
  const names = kind === "noc" ? process.env.NOC_SIGNERS || "secretary" : kind === "membership" || kind === "renewal" || kind === "cash-incentive" ? "both" :
    kind === "letter" ? process.env.LETTER_SIGNERS : process.env.ORIGIN_SIGNERS;
  const designations = gatewayCertificateKinds.includes(kind) ? ["secretary","president"] : ["secretary","president","both"];
  check(names && designations.includes(names), "The signing designation has not been configured.",503);
  const secretary = names !== "president" ? await artwork("SECRETARY_SIGNATURE") : undefined;
  const president = names !== "secretary" ? await artwork("PRESIDENT_SIGNATURE") : undefined;
  check((secretary || names === "president") && (president || names === "secretary"),"The required signature images must be configured before issuance.",503);
  return { secretary,president,seal };
}
export async function certificateSigningProblem(row: PortalRequest, client?: PoolClient) {
  try {
    await signers(row,{client});
  } catch (error) {
    return error instanceof InputError ? error.message : "A signing image could not be read. Check the configured files.";
  }
}
export async function certificateSigningReady(row: PortalRequest, client?: PoolClient) {
  return !(await certificateSigningProblem(row,client));
}
const styles = `*{box-sizing:border-box}body{margin:0;color:#19231c;font:11pt/1.35 'Noto Sans Bengali',sans-serif}
header{display:flex;justify-content:space-between;align-items:center;gap:16px;padding-bottom:9px;border-bottom:2px solid #254838;margin-bottom:12px}
header img{width:66px;height:66px;object-fit:contain}header strong{display:block;font:700 26pt Georgia,serif;color:#17392e}
h1{text-align:center;font:700 20pt Georgia,serif;margin:12px 0}.meta{display:flex;justify-content:space-between;gap:12px}
table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{padding:5px 7px;border:1px solid #bac7bd;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f1f4ed;width:36%}
.sign{display:flex;justify-content:space-between;margin-top:16px;align-items:end;gap:12px}.sign img,.exporter img{display:block;max-width:110px;height:43px;object-fit:contain}
.exporter{text-align:right;margin:4px 0 7px;break-inside:avoid}.exporter img{margin-left:auto}.prose{white-space:pre-wrap;overflow-wrap:anywhere}.cash{font-size:9pt}
.cash h1{font:700 14pt 'Noto Sans Bengali',sans-serif}.cash td,.cash th{padding:3px 6px}.cash p{margin:4px 0}.cash .exporter img{height:30px}
.cash .declaration,.cash .sign,.cash .template-notice{break-inside:avoid}
.cash .template-notice{border:1px solid #bac7bd;padding:5px 7px;margin-top:10px;text-align:center}
.watermark{border:1px solid #a24a30;background:#fff3e7;text-align:center;color:#813319;font-weight:bold;padding:5px;margin:5px 0}
.origin .origin-top{display:flex;align-items:end;justify-content:space-between;margin:10px 0;padding-bottom:8px;border-bottom:2px solid #254838}
.origin .origin-top h1{text-align:left;margin:0;font-size:24pt}.origin .form-type{background:#e9f0e9;padding:6px 12px;font-weight:bold}
.origin .origin-ref{display:flex;justify-content:space-between;background:#eef2ed;margin-bottom:9px;padding:8px 12px}
.origin .origin-row{display:grid;grid-auto-columns:1fr;grid-auto-flow:column;border-top:1px solid #bdcbbf;border-left:1px solid #bdcbbf}
.origin .origin-row:last-of-type{border-bottom:1px solid #bdcbbf}
.origin .origin-cell{min-height:68px;border-right:1px solid #bdcbbf;padding:9px 11px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:10pt}
.origin .origin-cell b{display:block;margin-bottom:5px;color:#214438}.origin footer{margin-top:10px;font-size:8pt}
.noc{font-size:10pt}.noc h2{font-size:11pt;margin:14px 0 6px}.noc th,.noc td{padding:4px 7px}
.noc .goods th{width:auto}.noc tr,.noc .sign{break-inside:avoid}.noc .document-date{white-space:nowrap}`;
const office = "Fare Diya Complex (3rd Floor), 11/8/E, Free School Street, Panthapath, Dhaka-1205";
async function markup(row: PortalRequest, company: { name:string; serial:string; profile:Record<string,string>; category:string }, certId:string, issue:string, preview = false, client?: PoolClient) {
  const item = row.data;
  const pick = (...keys: string[]) => keys.map(key => String(item[key] ?? "")).filter(Boolean).join(" · ");
  const pair = (key: string, value: unknown) => `<tr><th>${escape(key)}</th><td>${escape(value)}</td></tr>`;
  const table = (rows: string[]) => "<table>"+rows.join("")+"</table>";
  const { secretary,president,seal } = await signers(row,{preview,client,includeBytes:true});
  const testPlaceholders = testing() && !secretary && !president;
  const signing = `<div class="sign">${secretary || testPlaceholders ? `<span>${img(secretary,"Secretary’s signature")}Secretary</span>` : ""}${img(seal,"Banglacraft seal")}${president || (testPlaceholders && row.kind!=="noc") ? `<span>${img(president,"President’s signature")}President</span>` : ""}</div>`;
  const logo = dataUrl("image/png",await readFile("public/brand/logo.png"));
  const header = `<header><div><strong>BANGLACRAFT</strong><small>Bangladesh Handicrafts Manufacturers and Exporters Association<br>${office}</small></div>${img(logo,"Banglacraft")}</header>`;
  const date = `<div class="meta"><span>${escape(row.summary.reference || reference(row.id))}</span><span>${issue}</span></div>`;
  const watermark = testing() || preview ? `<div class="watermark">${preview ? "REVIEW COPY" : "SYNTHETIC TEST DOCUMENT"}</div>` : "";
  let body: string;
  if (row.kind === "membership" || row.kind === "renewal") {
    const qr = await QRCode.toDataURL(`${appOrigin()}/verify/${certId}`,{margin:4,width:360});
    return membershipCertificateHtml({
      company:company.name,address:company.profile.address,representative:company.profile.representative,
      category:company.category,serial:company.serial,issuedOn:issue,expiresOn:`${row.year}-06-30`,
      logo,qr,secretary,president,seal,watermark:testing() ? "SYNTHETIC TEST DOCUMENT" : undefined,
    });
  } else if (row.kind === "cash-incentive") {
    const statement = "select mime,content from assets where id=$1";
    const [asset] = client ? (await client.query<{ mime:string; content:Buffer }>(statement,[row.signature])).rows : await query<{ mime:string; content:Buffer }>(statement,[row.signature]);
    check(asset,"The submitted signature is unavailable.",409);
    const signature = dataUrl(asset.mime,asset.content);
    const signatureDate = isoDate(row.submitted_at || row.created_at);
    const sig = `<div class="exporter">${img(signature,"Exporter’s authorized signature")}রপ্তানিকারকের স্বাক্ষর ও তারিখ · ${signatureDate}</div>`;
    const declaration = row.submitted_data?.cashExporterDeclaration || "রপ্তানিকারকের ঘোষণা। উপরে প্রদত্ত তথ্য এবং স্থানীয় উপকরণ ও সরবরাহকারীর বিবরণ সঠিক।";
    body = `<main class="cash">${header}${watermark}${date}<h1>নগদ সহায়তার সনদপত্র</h1>${table([
      pair("১। রপ্তানিকারক প্রতিষ্ঠানের নাম ও ঠিকানা",pick("exporter","exporterAddress")),
      pair("২। রপ্তানি চুক্তি বা ঋণপত্র",pick("contract","contractDate","contractValue")),
      pair("৩। বিদেশি ক্রেতার নাম ও ঠিকানা",pick("buyer","buyerAddress")),
      pair("৪। বিদেশি ক্রেতার ব্যাংক",pick("bank","bankAddress")),
      pair("৫। ইনভয়েস নম্বর, তারিখ, পরিমাণ ও মূল্য",pick("invoice","invoiceDate","invoiceQuantity","invoiceValue")),
      pair("৬। স্থানীয় উপকরণ ও সরবরাহকারী",pick("inputs","inputQuantity","inputValue","suppliers")),
      pair("৭। রপ্তানি পণ্যের বিবরণ",pick("goods","goodsQuantity","goodsValue")),
      pair("৮। জাহাজীকরণের তারিখ ও গন্তব্য",pick("shipmentDate","destination")),
      pair("৯। ইএক্সপি নম্বর, তারিখ ও মূল্য",pick("exp","expDate","expValue")),
      pair("১০। প্রত্যাবাসিত রপ্তানিমূল্য",pick("proceeds","proceedsDate")),
      pair("১১। প্রত্যাবাসিত রপ্তানিমূল্যের সনদ",pick("prc","prcDate")),
      pair("১২। নিট এফওবি মূল্য (USD)",row.summary.fob || pick("fob")),
    ])}<div class="declaration">${sig}<p>${escape(declaration)}</p>${sig}
    <p>রপ্তানীকারকের উপরোক্ত ঘোষণাদির যথার্থতা যাচাইয়ান্তে সঠিক পাওয়া গিয়াছে, ঘোষণা মোতাবেক সঠিক মূল্যে সংগৃহীত উৎপাদন উপকরণাদি সঠিক পরিমাণ ব্যবহারের মাধ্যমে উৎপাদিত হাতে তৈরী পণ্য রপ্তানী করা হইয়াছে। ঘোষিত রপ্তানীমূল্য যুক্তিযুক্ত ও বিদ্যমান আন্তর্জাতিক বাজার মূল্যের সঙ্গে সংগতিপূর্ণ পাওয়া গিয়াছে এবং বিদেশী ক্রেতার যথার্থতা/বিশ্বাসযোগ্যতা সম্পর্কেও নিশ্চিত হওয়া গিয়াছে। প্রত্যাবাসিত মূল্যের অনুকূলে উপরোক্ত রপ্তানীকারককে নগদ সহায়তা প্রদানের জন্য সুপারিশ করা হইল।</p></div>${preview ? "" : signing}
    <p class="template-notice">কোন প্রকার ঘষামাজা, কাটাছেঁড়া, বা সংশোধন করা হইলে এই প্রত্যয়নপত্র বাতিল বলিয়া গণ্য হইবে।</p></main>`;
  } else if (row.kind === "origin") {
    const cell = (label:string, value:string) => `<div class="origin-cell"><b>${escape(label)}</b>${escape(value)}</div>`;
    const grid = (...cells:string[]) => `<div class="origin-row">${cells.join("")}</div>`;
    const line = (label:string,...keys:string[]) => {
      const value = pick(...keys);
      return value ? `${label} ${value}` : "";
    };
    body = `<main class="origin">${header}${watermark}<div class="origin-top"><div><h1>Certificate of Origin</h1>
      Generalized System of Preferences<br>Combined declaration and certificate</div><span class="form-type">FORM A</span></div>
      <div class="origin-ref"><span>EPB reference · <b>${escape(item.epb)}</b></span><span>Issued in Bangladesh · ${issue}</span></div>
      ${grid(cell("1. Goods consigned from",[pick("exporter","exporterAddress"),line("EPB registration", "epbRegistration")].join("\n")),
              cell("2. Goods consigned to",pick("buyer","buyerAddress","country")))}
      ${grid(cell("3. Means of transport and route",[pick("route"),line("Bill of lading", "bill","billDate"),line("Vessel","vessel"),line("Container","container")].filter(Boolean).join("\n")))}
      ${grid(cell("4. Item or commercial invoice reference",pick("item","invoice")),
              cell("5. Packages and description of goods",[pick("goods"),line("PO","purchaseOrder"),line("Style","style"),line("S/C","salesContract","salesContractDate"),line("EXP","exp","expDate"),line("BIN","bin"),line("Shipping bill","shippingBill","shippingBillDate"),pick("references")].filter(Boolean).join("\n")))}
      ${grid(cell("6. Origin criterion and HS code",pick("origin","hs")),cell("7. Gross weight or other quantity",[pick("weight"),line("Net weight","netWeight"),line("Quantity","quantity")].filter(Boolean).join("\n")),
              cell("8. Invoice number and date",pick("invoice","invoiceDate")))}
      <div class="origin-row">${cell("9. Certification",`Banglacraft certifies, on the basis of the checks carried out, that the exporter’s declaration is correct. ${company.name}${company.profile.address || item.exporterAddress ? ` (${company.profile.address || item.exporterAddress})` : ""} is an active member of Banglacraft. Membership ID ${company.serial}.`)}
        <div class="origin-cell"><b>Authorized signature and seal</b>${signing}</div></div><footer>${office}</footer></main>`;
  } else if (row.kind === "letter") {
    body = `${header}${watermark}${date}<h1>Letter of Certification</h1><p>${escape(item.recipient || "To whom it may concern")}</p>
      <p><b>${escape(company.name)}</b> · Membership ID ${escape(company.serial)}</p><p class="prose">${escape(row.summary.prose)}</p>${signing}`;
  } else if (item.nocMode === nocAttachmentApplication) {
    body = `<main class="noc">${header}${watermark}${date}<h1>No Objection Certificate</h1>
      <h2>${escape(row.summary.nocPurpose)}</h2><p>${escape(item.exporter)}</p><p class="prose">${escape(row.summary.prose)}</p>${signing}</main>`;
  } else {
    const applicant = pick("exporter","exporterAddress");
    const dated = (key:string,dateKey:string) => `${escape(item[key])}${item[dateKey] ? ` · <span class="document-date">${escape(item[dateKey])}</span>` : ""}`;
    const shipments = table([
      pair("Commercial invoice",pick("invoice","invoiceDate")),pair("Packing list",pick("packing","packingDate")),
      ...(item.hawb ? [pair("House air waybill",item.hawb)] : []),pair("Master air waybill",pick("mawb","mawbDate")),
      pair("Net weight",item.weight),pair("Boxes",pick("boxes","boxMarks")),
    ]);
    const goods = Array.isArray(item.lines) ? item.lines : [];
    body = `<main class="noc">${header}${watermark}${date}<h1>No Objection Certificate</h1>
      <p>This is to certify that <b>${escape(applicant)}</b> holds bond licence ${dated("bond","bondDate")}.</p>
      <p>${escape(item.beneficiary)} supplied raw materials on a free-of-cost, returnable basis under processing contract ${dated("contract","contractDate")}.</p>
      ${shipments}<h2>Description of goods</h2>
      <table class="goods"><thead><tr><th>Description</th><th>HS code</th><th>Quantity</th><th>Import value per unit (${escape(item.currency)})</th></tr></thead>
        <tbody>${goods.map(line=>`<tr><td>${escape(line.description)}</td><td>${escape(line.hs)}</td><td>${escape(line.quantity)} ${escape(line.unit)}</td><td>${escape(line.unitValue)}</td></tr>`).join("")}</tbody>
        <tfoot><tr><th colspan="3">Declared invoice total (${escape(item.currency)})</th><td>${escape(item.invoiceValue)}</td></tr></tfoot>
      </table>
      ${item.charges ? `<p>Processing and transport charges · ${escape(item.charges)}</p>` : ""}
      ${row.summary.prose ? `<h2>${escape(row.summary.nocPurpose)}</h2><p class="prose">${escape(row.summary.prose)}</p>` :
        `<p>The applicant will process the raw materials and return the finished or processed goods to the beneficiary. No letter of credit is involved and no payment is due for the materials.</p>
        <p>Banglacraft has no objection to releasing these raw materials under bond on a free-of-cost, returnable basis.</p>`}${signing}</main>`;
  }
  return `<!doctype html><html lang="${row.kind === "cash-incentive" ? "bn" : "en"}"><meta charset="utf-8"><style>${styles}</style><body>${body}</body></html>`;
}
async function render(html: string, landscape: boolean) {
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, args:["--disable-dev-shm-usage"] });
  try {
    const page = await browser.newPage();
    await page.route("**/*",route => route.abort());
    await page.setContent(html,{ timeout:10000 });
    if (landscape) await fitMembershipCertificate(page);
    const margin = landscape ? undefined : {top:"10mm",bottom:"10mm",left:"12mm",right:"12mm"};
    return await page.pdf({format:"A4",landscape,printBackground:true,margin});
  } finally { await browser.close(); }
}
export async function issue(id: string) {
  const result = await transaction(async client => {
    const { rows: [row] } = await client.query<PortalRequest>("select * from requests where id=$1 for update",[id]);
    if (!row || row.state !== "issuing") return;
    if (gatewayCertificateKinds.includes(row.kind)) {
      const paid = await client.query(`select 1 from payments where request_id=$1 and channel='online'
        and stage='credited' and amount=$2 and gateway_test_amount is null and gateway_id is not null and settled_at is not null`,
        [id,row.amount]);
      check(row.amount > 0 && paid.rowCount,"Online payment must be verified before issuing the document.",409);
    }
    const isMember = row.kind === "membership" || row.kind === "renewal";
    const activation = row.kind === "membership" ? await createMember(client,row) : null;
    const companyId = row.company_id || activation?.companyId;
    const { rows: [company] } = await client.query("select c.*,m.serial,m.category from companies c join memberships m on m.company_id=c.id where c.id=$1",[companyId]);
    check(company,"Membership record unavailable.",409);
    const key = randomUUID();
    const issued = isoDate();
    const pdf = await render(await markup(row,company,key,issued,false,client),isMember);
    await client.query("insert into certificates(id,request_id,company_id,kind,company_name,serial,issued_on,expires_on,document) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [key,row.id,company.id,row.kind,company.name,company.serial,issued,isMember ? `${row.year}-06-30` : null,pdf]);
    if (row.kind === "renewal") await client.query("update memberships set paid_through=greatest(paid_through,$2) where company_id=$1",[company.id,row.year]);
    await client.query("update requests set state='issued',updated_at=now() where id=$1",[row.id]);
    await client.query("insert into notifications(account_id,request_id,message) values($1,$2,'Your certificate is ready to download.')",[row.account_id,row.id]);
    await audit(client,{...row,company_id:company.id},undefined,"system","Certificate released",{ certificate:key });
    return { row,credentials:activation?.credentials };
  });
  if (!result) return;
  if (result.credentials) {
    const { email,serial,password } = result.credentials;
    const signIn = `Sign in at ${appOrigin()}/portal/sign-in with your member ID or your verified email address.`;
    const instructions = password
      ? `Your temporary password is ${password}. ${signIn} Change your temporary password to download your membership certificate.`
      : `${signIn} Use the password you already chose for the portal. Your membership certificate is ready to download.`;
    await mail(email,password ? "Your Banglacraft membership credentials" : "Your Banglacraft member ID",
      `Your member ID is ${serial}. ${instructions}`).catch(error => console.error("Membership credential delivery failed",error));
  } else await emailUpdate(result.row,"Your certificate is ready");
}
export async function cashPreview(row: PortalRequest) {
  const submitted = row.submitted_data ? { ...row,data:row.submitted_data,summary:{} } : row;
  return render(await markup(submitted,{ name:"",serial:"",profile:{},category:"" },"",isoDate(row.submitted_at || row.created_at),true),false);
}
export async function issueRequests(ids: string[]) {
  for (const id of ids) {
    await issue(id).catch(error => console.error("Certificate issuance requires retry",error));
  }
}
export const certificateName = (kind: string) => kind === "renewal" || kind === "membership" ? "Membership Certificate" : titles[kind] || "Certificate";
