/**
 * Photos from the child's verified missions, in Settings. They are kept for the
 * child's year in review and profile, privately (links that expire in minutes),
 * until the parent deletes one here or the account closes. Deleting removes the
 * photo for good; the mission stays done.
 *
 * Behind VITE_MISSION_PHOTOS=on. A Money service without the learning API wired
 * (503) or without the route (404) shows nothing.
 */
import { useEffect, useState } from "react";
import type { MissionPhoto, MoneyApi } from "../api";

export const PHOTOS_ON = (import.meta.env["VITE_MISSION_PHOTOS"] as string | undefined) === "on";

const day = (iso: string): string => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function MissionPhotos({ api, childId, name }: { api: MoneyApi; childId: string; name: string }) {
  const [photos, setPhotos] = useState<MissionPhoto[] | null>(null);
  const [retention, setRetention] = useState("");
  const [open, setOpen] = useState<MissionPhoto | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    setPhotos(null);
    api.missionPhotos(childId).then((r) => { if (live) { setPhotos(r.photos); setRetention(r.retention); } }, () => { if (live) setPhotos(null); });
    return () => { live = false; };
  }, [api, childId]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent): void => { if (e.key === "Escape") { setOpen(null); setAsking(false); } };
    window.addEventListener("keydown", k); return () => { window.removeEventListener("keydown", k); };
  }, [open]);

  if (photos === null) return null;
  const shown = all ? photos : photos.slice(0, 6);

  const remove = async (p: MissionPhoto): Promise<void> => {
    setBusy(true); setErr(null);
    try {
      await api.deleteMissionPhoto(childId, p.conceptId);
      setPhotos((xs) => (xs ?? []).filter((x) => x.conceptId !== p.conceptId));
      setOpen(null); setAsking(false);
    } catch { setErr("Couldn't delete it just now. Try again in a minute."); }
    finally { setBusy(false); }
  };

  return (
    <div className="pa-card">
      <div className="pa-row" style={{ justifyContent: "space-between" }}><span className="pa-eyebrow">{name}'s mission photos</span>{photos.length ? <span className="pa-chip off">{photos.length}</span> : null}</div>
      {photos.length === 0 ? (
        <div className="pa-muted" style={{ marginTop: 8 }}>When {name} finishes a photo mission, the photo shows here. You can delete any of them.</div>
      ) : (
        <>
          <div className="pa-photos" role="list">
            {shown.map((p) => (
              <button key={p.conceptId} type="button" role="listitem" className="ph" onClick={() => { setOpen(p); setAsking(false); setErr(null); }} aria-label={`${p.missionName}, ${day(p.verifiedAt)}`}>
                <img src={p.url} alt="" loading="lazy" referrerPolicy="no-referrer" /><span>{p.missionName}</span>
              </button>
            ))}
          </div>
          {photos.length > 6 && !all ? <button type="button" className="pa-link small" onClick={() => { setAll(true); }}>See all {photos.length}</button> : null}
        </>
      )}
      <div className="pa-small" style={{ marginTop: 10 }}>{retention || "Kept for your child's year in review and profile, until you delete it or the account closes."} Only you and {name} see them.</div>
      {open ? (
        <>
          <div className="pa-scrim" onClick={() => { setOpen(null); setAsking(false); }} />
          <div className="pa-sheet" role="dialog" aria-modal="true" aria-label={open.missionName}>
            <div className="grab" />
            <img className="pa-photo-big" src={open.url} alt={`${name}'s photo for ${open.missionName}`} referrerPolicy="no-referrer" />
            <h3 style={{ marginTop: 12 }}>{open.missionName}</h3>
            <div className="pa-muted">{open.conceptTitle} · {day(open.verifiedAt)}</div>
            {open.caption ? <div className="pa-status" style={{ marginTop: 8 }}>“{open.caption}”</div> : null}
            {asking ? (
              <div className="pa-card pa-warnbox" style={{ marginTop: 14 }}>
                <b>Delete this photo for good?</b>
                <div className="pa-small" style={{ marginTop: 4 }}>It can't be brought back, and it won't be in {name}'s year in review. The mission stays done.</div>
                {err ? <div className="pa-err" style={{ marginTop: 8 }}>{err}</div> : null}
                <div className="pa-row" style={{ gap: 8, marginTop: 12 }}>
                  <button type="button" className="pa-btn danger grow" disabled={busy} onClick={() => void remove(open)}>{busy ? "Deleting…" : "Delete photo"}</button>
                  <button type="button" className="pa-btn ghost" disabled={busy} onClick={() => { setAsking(false); }}>Keep it</button>
                </div>
              </div>
            ) : (
              <button type="button" className="pa-btn ghost block" style={{ marginTop: 14 }} onClick={() => { setAsking(true); }}>Delete this photo</button>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
