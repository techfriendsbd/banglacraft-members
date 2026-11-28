import Link from "next/link";
import { notFound } from "next/navigation";
import { staffingRoles, type Account } from "../../lib/db";
import { listStaff, staffRecord } from "../../lib/staff";
import { ActionForm } from "./forms";

const roleNames: Record<string,string> = { vendor:"Vendor",admin:"Admin",operator:"Operator",reviewer:"Reviewer",approver:"Approver" };

export async function StaffAccounts({ account,target }: {account:Account;target?:string}) {
  if (!target) {
    const accounts = await listStaff(account);
    return <>
      <div className="workspace-title"><div><h1>Staff accounts</h1><p>Manage sign-in access and role assignments for staff and vendors.</p></div>
        <Link className="btn" href="/portal/staff/new">Add staff account</Link>
      </div>
      <section className="panel">
        {accounts.length>0 ? <div className="table-scroll"><table>
          <thead><tr><th scope="col">Name</th><th scope="col">Work email</th><th scope="col">Roles</th><th scope="col">Access</th></tr></thead>
          <tbody>{accounts.map(person=><tr key={person.id}>
            <td><Link href={`/portal/staff/${person.id}`}>{person.name}</Link></td><td>{person.email}</td>
            <td>{person.roles.map(role=>roleNames[role] || role).join(", ")}</td><td>{person.enabled ? "Enabled" : "Disabled"}</td>
          </tr>)}</tbody>
        </table></div> : <p>No staff or vendor accounts have been created.</p>}
      </section>
    </>;
  }
  const creating = target==="new";
  if (!creating && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(target)) notFound();
  const person = creating ? undefined : await staffRecord(account,target);
  if (!creating && !person) notFound();
  return <>
    <div className="workspace-title"><div><Link className="text-link" href="/portal/staff">Back to staff accounts</Link>
      <h1>{creating ? "Add staff account" : person?.name}</h1>
      {person?.office && <p>Office designation · {person.office}</p>}
    </div></div>
    <section className="panel">
      <ActionForm operation="staff-accounts" base={person ? {id:person.id} : undefined} label={creating ? "Create staff account" : "Save staff account"}>
        <div className="fields">
          <label className="field"><span>Full name</span><input name="name" defaultValue={person?.name} maxLength={180} required/></label>
          <label className="field"><span>Work email address</span><input type="email" name="email" defaultValue={person?.email} maxLength={180} required/></label>
          <label className="field"><span>Username <small>Optional</small></span><input name="username" defaultValue={person?.staff_username || ""} minLength={8} maxLength={64}/></label>
          <label className="field"><span>Phone <small>Optional</small></span><input name="phone" type="tel" maxLength={25} defaultValue={person?.phone || ""}/></label>
          <label className="field"><span>Temporary password {!creating && <small>Leave blank to retain the existing password</small>}</span>
            <input type="password" name="password" minLength={8} maxLength={128} autoComplete="new-password" required={creating}/>
          </label>
        </div>
        <fieldset className="goods-group"><legend>Staff roles</legend>
          {staffingRoles.map(role=><label className="check-field" key={role}><input type="checkbox" name="roles" value={role}
            defaultChecked={person?.roles.includes(role) ?? false}/>{roleNames[role]}</label>)}
        </fieldset>
        <label className="check-field"><input type="checkbox" name="enabled" defaultChecked={person?.enabled ?? true}/>Enable sign-in</label>
      </ActionForm>
    </section>
  </>;
}
