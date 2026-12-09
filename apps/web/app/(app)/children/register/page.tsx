// The Register's old address (ADR 0166): it is the Today tab of Attendance now (ADR 0190). next.config.ts sends the browser to /attendance with
// the query it carried; this page is only what shows if that redirect does not fire.
import { Screen } from "@/components/app-frame";
import Link from "@/components/link";
import { requireStaff } from "@/lib/auth";
import { needRight } from "@/lib/rights";

export default async function OldRegister() {
  await needRight("register");
  await requireStaff();
  return (
    <Screen stage="Teaching" title="Attendance" purpose="The Register is now the Attendance page." next={null}>
      <p>
        <Link href="/attendance">Open Attendance</Link>
      </p>
    </Screen>
  );
}
