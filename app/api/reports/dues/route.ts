import { requireAccount } from "../../../../lib/auth";
import { check, InputError, isoDate } from "../../../../lib/db";
import { outstandingDues } from "../../../../lib/membership-dues";
import { canViewReports, reportFilters } from "../../../../lib/report-filters";

function csvCell(value: string) {
  const text = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(value) ? "'"+value : value;
  return `"${text.replaceAll('"','""')}"`;
}

export async function GET(request: Request) {
  try {
    const account = await requireAccount();
    check(canViewReports(account),"You do not have access to Back Office reports.",403);
    const {member,status} = reportFilters("dues",Object.fromEntries(new URL(request.url).searchParams));
    const rows = await outstandingDues(member,status,null,0);
    const header = ["Member ID","Company","Membership status","Membership years ending in June","Amount due (BDT)","Renewal or settlement"];
    const lines = [header,...rows.map(row=>[
      row.serial,row.company,row.status,row.years.join(", "),String(row.due),row.renewal_stage ?? "",
    ])];
    return new Response("\uFEFF"+lines.map(line=>line.map(csvCell).join(",")).join("\r\n")+"\r\n",{
      headers:{
        "Content-Type":"text/csv; charset=utf-8",
        "Content-Disposition":`attachment; filename="banglacraft-outstanding-dues-${isoDate()}.csv"`,
        "Cache-Control":"private, no-store",
        "X-Content-Type-Options":"nosniff",
      },
    });
  } catch (error) {
    if (error instanceof InputError) return new Response(error.message,{status:error.status});
    throw error;
  }
}
