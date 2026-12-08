import { hashPassword, minimumPasswordLength, newPassword } from "./auth";
import { actionFieldIssues } from "./action-validation";
import { check, checkField, checkFields, idString, isSuperAdmin, query, staffingRoles, transaction, type Account } from "./db";
import { documentError, documentMime } from "./field-validation";
import { activeOfficers, qualifiedOfficers, signingOffice, signingRosterLock, uploadedSigningActive } from "./staff-signing";

type StaffRecord = {
  id: string;
  name: string;
  email: string;
  staff_username: string | null;
  phone: string | null;
  roles: string[];
  office: string | null;
  enabled: boolean;
  has_signature: boolean;
};
const managed = "kind='staff' and not ('superadmin'=any(roles))";
const fields = `id,name,email,staff_username,phone,roles,office,enabled,
  exists(select 1 from staff_signature_versions where staff_id=accounts.id) as has_signature`;

export async function listStaff(actor: Account) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  return query<StaffRecord>(`select ${fields} from accounts where ${managed} order by lower(name),id`);
}

export async function staffRecord(actor: Account, id: string) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  const [staff] = await query<StaffRecord>(`select ${fields} from accounts where id=$1 and ${managed}`,[idString(id)]);
  return staff;
}

export async function saveStaffAccount(actor: Account, body: Record<string,unknown>) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const username = typeof body.username === "string" ? body.username.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const roles = [...new Set(Array.isArray(body.roles) ? body.roles : [])];
  const enabled = body.enabled === true;
  checkFields(actionFieldIssues("staff-accounts",{name,email,username,phone,roles}));
  checkField(roles.every(role=>staffingRoles.some(available=>available===role)),"roles","Select one or more available staff roles.");
  checkField(body.office === undefined || body.office === "" || signingOffice(body.office),"office","Select a valid designation.");
  const password = body.password || !body.id ? hashPassword(newPassword(body.password,minimumPasswordLength("staff"))) : null;
  const file = body.signature instanceof File && body.signature.name ? body.signature : undefined;
  const mime = file && documentMime(new Uint8Array(await file.slice(0,8).arrayBuffer()));
  const invalid = file && documentError(file.size,mime || "","signature");
  checkField(!invalid,"signature",invalid || "Choose a JPEG or PNG signature under 5 MB.");
  const bytes = file && Buffer.from(await file.arrayBuffer());
  await transaction(async client=>{
    await signingRosterLock(client,true);
    let prior: StaffRecord | undefined;
    if (body.id) {
      const result = await client.query<StaffRecord>(`select ${fields} from accounts where id=$1 and ${managed} for update`,[idString(body.id)]);
      prior = result.rows[0];
      check(prior,"Staff record not found.",404);
    }
    const office = body.office === undefined ? prior?.office || null : body.office || null;
    const signs = signingOffice(office) || roles.includes("reviewer") || roles.includes("approver");
    checkField(!signingOffice(office) || roles.includes("reviewer") || roles.includes("approver"),
      "roles","Assign Reviewer or Approver access to a signing officer.");
    checkField(!signs || (prior && !enabled) || prior?.has_signature || bytes,
      "signature","Upload a signature for this staff account.");
    const holders = enabled && signingOffice(office) ? (await activeOfficers(client))
      .filter(officer=>officer.office===office && officer.id!==prior?.id) : [];
    const outgoing = holders[0];
    if (outgoing) {
      checkField(holders.length===1 && body.transfer === true && body[outgoing.office+"Holder"]===outgoing.id,
        "transfer","Confirm the transfer from the current office holder. Refresh if the designation has changed.",409);
      await client.query("update accounts set office=null,enabled=false where id=$1",[outgoing.id]);
      await client.query("delete from sessions where account_id=$1",[outgoing.id]);
      await client.query("delete from challenges where account_id=$1",[outgoing.id]);
    }
    const {rows:[staff]} = prior
      ? await client.query<{id:string}>(`update accounts set username=$2,email=$2,name=$3,staff_username=$4,phone=$5,
          roles=$6,enabled=$7,password=coalesce($8,password),must_change=must_change or $8 is not null,office=$9
          where id=$1 returning id`,[prior.id,email,name,username || null,phone || null,roles,enabled,password,office])
      : await client.query<{id:string}>(`insert into accounts(username,email,name,staff_username,phone,roles,enabled,password,office,kind)
          values($1,$1,$2,$3,$4,$5,$6,$7,$8,'staff') returning id`,[email,name,username || null,phone || null,roles,enabled,password,office]);
    const version = bytes && (await client.query<{id:string}>(`insert into staff_signature_versions(staff_id,uploaded_by,mime,content)
      values($1,$2,$3,$4) returning id`,[staff.id,actor.id,mime,bytes])).rows[0].id;
    if (await uploadedSigningActive(client)) {
      checkField(qualifiedOfficers(await activeOfficers(client)),"office",
        "Keep an active Secretary with Reviewer access and an active President with Approver access, each with a signature. Transfer the designation before disabling an officer.",409);
    }
    if (prior) {
      await client.query("delete from sessions where account_id=$1",[staff.id]);
      await client.query("delete from challenges where account_id=$1",[staff.id]);
    }
    await client.query("insert into audit(actor,role,action,detail) values($1,'superadmin',$2,$3)",
      [actor.id,prior ? "Staff account updated" : "Staff account created",JSON.stringify({
        account:staff.id, previousRoles:prior?.roles, roles, enabled, temporaryPasswordSet:Boolean(password),
        previousOffice:prior?.office,office,transferredFrom:outgoing?.id,signatureVersion:version || undefined,
      })]);
  });
  return { path:"/portal/staff" };
}

export async function activateStaffSignatures(actor: Account) {
  check(isSuperAdmin(actor),"Super Admin access is required.",403);
  await transaction(async client=>{
    await signingRosterLock(client,true);
    if (await uploadedSigningActive(client)) return;
    const officers = await activeOfficers(client);
    check(qualifiedOfficers(officers),
      "Assign one active Secretary with Reviewer access and one active President with Approver access, each with a signature.",409);
    await client.query("insert into staff_signing_settings(id,activated_by) values(1,$1)",[actor.id]);
    await client.query("insert into audit(actor,role,action,detail) values($1,'superadmin','Uploaded certificate signatures activated',$2)",
      [actor.id,JSON.stringify({officers:officers.map(({id,office,signature_version})=>({id,office,version:signature_version}))})]);
  });
  return {path:"/portal/staff"};
}
