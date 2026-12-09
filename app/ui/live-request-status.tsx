import { cashPaymentState, certificatePaymentState } from "../../lib/catalog";
import { RequestStatusUpdates } from "./request-status-updates";

const activeStates = ["payment",cashPaymentState,certificatePaymentState,"operator","reviewer","approver","corrections","issuing"];

export function LiveRequestStatus({ id, state, guest }: { id: string; state: string; guest?: boolean }) {
  if (!activeStates.includes(state)) return null;
  return <RequestStatusUpdates id={id} guest={guest} realtime={Boolean(process.env.REDIS_URL)}/>;
}
