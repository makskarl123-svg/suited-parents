/**
 * "Waiting on Lean: this step is simulated": the small note under a money step
 * whose payment the lean-sim connector marked simulated. Behind the library gate.
 */
import type { Payment } from "../../api";
import { libraryOn } from "./flag";

/** True when any of these payments (by id, from the family view) or payment refs says it is simulated. */
export function simulated(payments: readonly Payment[] | undefined, refs: readonly ({ paymentId?: string; simulated?: boolean } | undefined)[]): boolean {
  return refs.some((r) => !!r && (r.simulated === true || (!!r.paymentId && !!payments?.some((p) => p.id === r.paymentId && p.simulated === true))));
}

export function SimNote({ on }: { on: boolean }) {
  if (!libraryOn() || !on) return null;
  return <div className="lb-sim"><i aria-hidden="true" />Waiting on Lean: this step is simulated</div>;
}
