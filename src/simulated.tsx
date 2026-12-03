/**
 * "Waiting on Lean: this step is simulated" (LEAN_PLUG_IN.md §2).
 *
 * SHIM: Lane H's PR adds the shared component at this same path (with useSimulated()).
 * When both are merged, keep Lane H's version; the report only uses <SimulatedNote />.
 */
export function SimulatedNote() {
  return <div className="pa-simnote" role="note">Waiting on Lean: this step is simulated</div>;
}
