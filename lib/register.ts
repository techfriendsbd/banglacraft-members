import { check, checkField, checkFields, query, transaction, hasRole, idString, isoDate, type Account } from "./db";
import { hashPassword, newPassword } from "./auth";
import { actionFieldIssues } from "./action-validation";
import { documentError, documentMime } from "./field-validation";

export async function members(search = "", page = 1) {
  return query(`select m.*,c.name,c.profile,a.name as representative,a.email,a.email_verified,a.enabled,a.id as account_id
    from memberships m join companies c on m.company_id=c.id
    left join lateral(select id,name,email,email_verified,enabled from accounts where company_id=c.id and kind='member' order by enabled desc,created_at desc limit 1)a on true
    where m.serial ilike $1 or c.name ilike $1 order by m.serial limit 30 offset $2`,["%"+search.slice(0,100)+"%",(page-1)*30]);
}
export async function memberRecord(serial: string) {
  if (!/^[0-9]{4}$/.test(serial)) return;
  return (await query(`select m.serial,m.company_id,m.category,m.status,m.paid_through,m.enrolled_on,m.ordinary_on::text,
    c.name,c.profile,c.signature,a.name as representative,a.email,a.email_verified,a.enabled,a.id as account_id
    from memberships m join companies c on m.company_id=c.id
    left join lateral(select id,name,email,email_verified,enabled from accounts where company_id=c.id and kind='member' order by enabled desc,created_at desc limit 1)a on true where m.serial=$1`,[serial]))[0];
}
export async function updateMember(account: Account, body: Record<string, unknown>) {
  check(hasRole(account,"operator","admin","vendor"),"Member record access is restricted.",403);
  const serial = String(body.serial || "");
  const name = String(body.name || "").trim().slice(0,180);
  const address = String(body.address || "").trim().slice(0,4000);
  const phone = String(body.phone || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const rep = String(body.representative || "").trim().slice(0,180);
  const requestedCategory = String(body.category || "").trim();
  const checked = body.verified === true;
  checkFields(actionFieldIssues("member",{name,representative:rep,email,phone,category:requestedCategory,verified:checked}));
  const password = body.password ? newPassword(body.password) : null;
  await transaction(async client => {
    const { rows:[record] } = await client.query(`select m.*,c.name,c.profile,c.signature,a.id as account_id,a.name as representative,a.email,a.email_verified,a.enabled
      from memberships m join companies c on c.id=m.company_id join accounts a on a.username=m.serial where m.serial=$1 for update of m,c,a`,[serial]);
    check(record,"Member record not found.",404);
    const changed = rep !== record.representative || (email || null) !== record.email || checked !== record.email_verified || password;
    check(!changed || account.office === "secretary","Only the Secretary can verify or change representative credentials.",403);
    const category = record.ordinary_on ? record.category : requestedCategory || null;
    if (!record.ordinary_on) await client.query("update memberships set category=$2 where serial=$1",[serial,category]);
    const profile = { ...record.profile,address,phone,representative:rep,email };
    await client.query("update companies set name=$2,profile=$3,signature=case when $4 then null else signature end where id=$1",[record.company_id,name,profile,rep!==record.representative]);
    if (changed) {
      await client.query("update accounts set name=$2,email=$3,email_verified=$4,password=coalesce($5,password),must_change=case when $5 is null then must_change else true end,enabled=$4 and (password is not null or $5 is not null) where id=$1",
        [record.account_id,rep,email || null,checked,password ? hashPassword(password) : null]);
      await client.query("delete from sessions where account_id=$1",[record.account_id]);
      await client.query("delete from challenges where account_id=$1",[record.account_id]);
    }
    await client.query("insert into audit(company_id,actor,role,action,detail) values($1,$2,$3,'Member record updated',$4)",
      [record.company_id,account.id,account.roles.includes("operator") ? "operator" : account.roles.includes("admin") ? "admin" : "vendor",JSON.stringify({
        before:{ name:record.name,email:record.email,representative:record.representative,category:record.category,status:record.status,paidThrough:record.paid_through,verified:record.email_verified },
        after:{ name,email,representative:rep,category,status:record.status,paidThrough:record.paid_through,verified:checked,address,phone },
        credentialsReset:Boolean(password),
      })]);
  });
  return { path:`/portal/members/${serial}` };
}
export async function historical(account: Account, form: FormData) {
  check(hasRole(account,"operator"),"Only Operators can record historical documents.",403);
  checkFields(actionFieldIssues("historical",Object.fromEntries(form)));
  const serial = String(form.get("serial") || "");
  const company = await memberRecord(serial);
  checkField(company,"serial","Member record not found.",404);
  const kind = String(form.get("kind"));
  const date = String(form.get("date") || "");
  await transaction(async client => {
    if (kind === "receipt") {
      const reference = String(form.get("reference") || "").trim().slice(0,120);
      const amount = String(form.get("amount") || "");
      const year = String(form.get("year") || "");
      const inserted = await client.query("insert into historical_receipts(company_id,reference,year,amount,receipt_date) values($1,$2,$3,$4,$5) on conflict do nothing",[company.company_id,reference,year,amount,date]);
      checkField(inserted.rowCount,"reference","A historical receipt already uses this reference.",409);
    } else {
      const file = form.get("file");
      const expires = String(form.get("expires") || "");
      check(kind === "certificate","Choose a historical record type.");
      checkField(file instanceof File,"file","Choose a PDF to upload.");
      const mime = documentMime(new Uint8Array(await file.slice(0,8).arrayBuffer()));
      const invalid = documentError(file.size,mime,"pdf");
      checkField(!invalid,"file",invalid || "Choose a PDF.");
      const doc = Buffer.from(await file.arrayBuffer());
      await client.query("insert into certificates(company_id,kind,company_name,serial,issued_on,expires_on,document,historical) values($1,'membership',$2,$3,$4,$5,$6,true)",
        [company.company_id,company.name,serial,date,expires,doc]);
    }
    await client.query("insert into audit(company_id,actor,role,action,detail) values($1,$2,'operator',$3,$4)",
      [company.company_id,account.id,`Historical ${kind} recorded`,JSON.stringify({ date })]);
  });
  return { path:`/portal/members/${serial}` };
}
export async function memberSignature(account: Account, form: FormData) {
  check(hasRole(account,"operator","admin","vendor"),"Profile editing requires staff access.",403);
  const serial = String(form.get("serial") || "");
  const file = form.get("file");
  checkField(file instanceof File,"file","Choose a signature image under 5 MB.");
  const mime = documentMime(new Uint8Array(await file.slice(0,8).arrayBuffer()));
  const invalid = documentError(file.size,mime,"signature");
  checkField(!invalid,"file",invalid || "Choose a JPEG or PNG image.");
  const content = Buffer.from(await file.arrayBuffer());
  await transaction(async client => {
    const { rows:[record] } = await client.query("select c.id,c.signature from companies c join memberships m on m.company_id=c.id where m.serial=$1 for update of c",[serial]);
    check(record,"Member record not found.",404);
    const { rows:[asset] } = await client.query("insert into assets(company_id,category,name,mime,content) values($1,'signature',$2,$3,$4) returning id",[record.id,file.name.slice(0,180),mime,content]);
    await client.query("update companies set signature=$2 where id=$1",[record.id,asset.id]);
    await client.query("insert into audit(company_id,actor,role,action,detail) values($1,$2,$3,'Authorized signature uploaded',$4)",
      [record.id,account.id,account.roles.includes("operator") ? "operator" : account.roles.includes("admin") ? "admin" : "vendor",JSON.stringify({ previousSignature:record.signature,signature:asset.id })]);
  });
  return { path:`/portal/members/${serial}` };
}
