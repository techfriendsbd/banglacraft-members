import Link from "next/link";
import { notFound } from "next/navigation";
import { staffingRoles, type Account } from "../../lib/db";
import { listStaff, staffRecord } from "../../lib/staff";
import { officeNames, signingOffice, uploadedSigningActive } from "../../lib/staff-signing";
import { ActionForm } from "./forms";
import { CheckField, FieldGroup, FormField } from "./form-validation";

const roleNames: Record<string,string> = { vendor:"Vendor",admin:"Admin",operator:"Operator",reviewer:"Reviewer",approver:"Approver" };

export async function StaffAccounts({ account,target }: {account:Account;target?:string}) {
  if (!target) {
    const [accounts, active] = await Promise.all([listStaff(account),uploadedSigningActive()]);
    return <>
      <div className="workspace-title"><div><h1>Staff accounts</h1><p>Manage sign-in access and role assignments for staff and vendors.</p></div>
        <Link className="btn" href="/portal/staff/new">Add staff account</Link>
      </div>
      <section className="panel">
        {!active && <ActionForm operation="activate-staff-signatures" label="Activate uploaded signatures"
          confirmation="Use the uploaded officer signatures for new certificate decisions?"
        ><p>Confirm the Secretary and President designations and upload both signatures before activating.</p></ActionForm>}
        {accounts.length>0 ? <div className="table-scroll"><table>
          <thead><tr><th scope="col">Name</th><th scope="col">Work email</th><th scope="col">Roles</th><th scope="col">Designation</th><th scope="col">Signature</th><th scope="col">Access</th></tr></thead>
          <tbody>{accounts.map(person=><tr key={person.id}>
            <td><Link href={`/portal/staff/${person.id}`}>{person.name}</Link></td><td>{person.email}</td>
            <td>{person.roles.map(role=>roleNames[role] || role).join(", ")}</td>
            <td>{signingOffice(person.office) ? officeNames[person.office] : "Other staff"}</td>
            <td>{person.has_signature ? "Uploaded" : "—"}</td><td>{person.enabled ? "Enabled" : "Disabled"}</td>
          </tr>)}</tbody>
        </table></div> : <p>No staff or vendor accounts have been created.</p>}
      </section>
    </>;
  }
  const creating = target==="new";
  if (!creating && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(target)) notFound();
  const [person,accounts] = await Promise.all([creating ? undefined : staffRecord(account,target),listStaff(account)]);
  if (!creating && !person) notFound();
  const holders = accounts.filter(other=>other.enabled && signingOffice(other.office) && other.id!==person?.id);
  const base = Object.fromEntries(holders.map(other=>[other.office+"Holder",other.id]));
  if (person) base.id=person.id;
  return <>
    <div className="workspace-title"><div><Link className="text-link" href="/portal/staff">Back to staff accounts</Link>
      <h1>{creating ? "Add staff account" : person?.name}</h1>
    </div></div>
    <section className="panel">
      <ActionForm operation="staff-accounts" multipart base={base} label={creating ? "Create staff account" : "Save staff account"}>
        <div className="fields">
          <FormField label="Full name" name="name" defaultValue={person?.name} maxLength={180} required/>
          <FormField label="Work email address" type="email" name="email" defaultValue={person?.email} maxLength={180} required/>
          <FormField label={<>Username <small>Optional</small></>} name="username" defaultValue={person?.staff_username || ""} minLength={8} maxLength={64}/>
          <FormField label={<>Phone <small>Optional</small></>} name="phone" type="tel" maxLength={25} defaultValue={person?.phone || ""}/>
          <FormField label="Designation" name="office" as="select" defaultValue={person?.office || ""}>
            <option value="">Other staff</option><option value="secretary">Secretary</option><option value="president">President</option>
          </FormField>
          <FormField label={<>Signature <small>{!person?.has_signature && "Required for Reviewers, Approvers, and signing officers. "}
            Upload the officer’s signed seal with their designation and organization name. JPEG or PNG under 5 MB.</small></>}
            name="signature" type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png"/>
          <FormField label={<>Temporary password {!creating && <small>Leave blank to retain the existing password</small>}</>}
            type="password" name="password" minLength={8} maxLength={128} autoComplete="new-password" required={creating}/>
        </div>
        <FieldGroup name="roles" className="goods-group" legend="Staff roles">
          {staffingRoles.map(role=><label className="check-field" key={role}><input type="checkbox" name="roles" value={role}
            defaultChecked={person?.roles.includes(role) ?? false}/>{roleNames[role]}</label>)}
        </FieldGroup>
        {holders.length>0 && <>
          <p className="muted">Current office holders · {holders.map(other=>`${officeNames[other.office as keyof typeof officeNames]} ${other.name}`).join(" · ")}</p>
          <CheckField name="transfer">Transfer the selected designation and disable the outgoing account</CheckField>
        </>}
        <CheckField name="enabled" defaultChecked={person?.enabled ?? true}>Enable sign-in</CheckField>
      </ActionForm>
    </section>
  </>;
}
