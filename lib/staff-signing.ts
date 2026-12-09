import type { PoolClient } from "pg";
import { gatewayCertificateFees } from "./catalog";
import { check, query, type PortalRequest } from "./db";

export type SigningOffice = "secretary" | "president";
export const officeNames = { secretary:"Secretary", president:"President" };
export const signingOffice = (value: unknown): value is SigningOffice => value === "secretary" || value === "president";
export const needsTwoSigners = (kind: string) => kind === "membership" || kind === "cash-incentive" || kind === "renewal";

type Officer = { id:string; office:SigningOffice; roles:string[]; must_change:boolean; signature_version:string|null };

export async function signingRosterLock(client: PoolClient, exclusive = false) {
  await client.query(exclusive ? "select pg_advisory_xact_lock(41723063)" : "select pg_advisory_xact_lock_shared(41723063)");
}

export async function uploadedSigningActive(client?: PoolClient) {
  const sql = "select 1 from staff_signing_settings where id=1";
  return Boolean((client ? (await client.query(sql)).rows : await query(sql)).length);
}

export async function activeOfficers(client: PoolClient) {
  const {rows} = await client.query<Officer>(`select a.id,a.office,a.roles,a.must_change,
    (select id from staff_signature_versions where staff_id=a.id order by id desc limit 1) as signature_version
    from accounts a where a.kind='staff' and a.enabled and a.office in ('secretary','president')`);
  return rows;
}

export function qualifiedOfficers(officers: Officer[]): boolean {
  const secretary = officers.find(officer=>officer.office==="secretary");
  const president = officers.find(officer=>officer.office==="president");
  return Boolean(officers.length === 2 && secretary?.signature_version && president?.signature_version &&
    secretary.roles.includes("reviewer") && president.roles.includes("approver"));
}

async function recordSigner(client: PoolClient, row: PortalRequest, officer: Officer, step: string) {
  await client.query("insert into request_signers(request_id,office,step,signature_version) values($1,$2,$3,$4)",
    [row.id,officer.office,step,officer.signature_version]);
  return {account:officer.id,office:officer.office,step,version:officer.signature_version};
}

export async function recordDecisionSigner(client: PoolClient, row: PortalRequest, actor: string) {
  const step = row.state;
  const pair = needsTwoSigners(row.kind);
  if ((step !== "reviewer" || !pair) && (step !== "approver" || (!pair && !gatewayCertificateFees.has(row.kind)))) return;
  await signingRosterLock(client);
  if (!await uploadedSigningActive(client)) return;

  const officer = (await activeOfficers(client)).find(person=>person.id===actor);
  check(officer && !officer.must_change && officer.roles.includes(step) && officer.signature_version,
    `The active Secretary or President with ${step} access and an uploaded signature must record this decision.`,409);
  if (pair && step==="approver") {
    const {rows:[review]} = await client.query<{office:SigningOffice;staff_id:string}>(`select r.office,s.staff_id
      from request_signers r join staff_signature_versions s on s.id=r.signature_version
      where r.request_id=$1 and r.step='reviewer'`,[row.id]);
    check(review,"Return this application to review to record the first officer’s signature.",409);
    check(review.office!==officer.office && review.staff_id!==officer.id,
      "Approval requires a different person from the other signing office. Return the application to review if the officers have changed.",409);
  }
  return recordSigner(client,row,officer,step);
}

export async function recordRenewalSigners(client: PoolClient, row: PortalRequest) {
  await signingRosterLock(client);
  if (!await uploadedSigningActive(client)) return;
  const officers = await activeOfficers(client);
  check(qualifiedOfficers(officers),"Configure both active signing officers before releasing a renewal certificate.",409);
  return Promise.all(officers.map(officer=>recordSigner(client,row,officer,"renewal")));
}

export async function certificateSignatureVersions(requestId: string, client?: PoolClient, includeBytes = false) {
  const sql = `select r.office,r.step,s.id as version,s.staff_id,s.mime,a.name${includeBytes ? ",s.content" : ""}
    from request_signers r join staff_signature_versions s on s.id=r.signature_version
    join accounts a on a.id=s.staff_id where r.request_id=$1 order by r.office`;
  type Version = {office:SigningOffice;step:string;version:string;staff_id:string;mime:string;name:string;content?:Buffer};
  return client ? (await client.query<Version>(sql,[requestId])).rows : query<Version>(sql,[requestId]);
}
