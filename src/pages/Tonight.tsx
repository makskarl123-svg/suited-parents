/**
 * Tonight's chat (ROUNDING_DOWN #16): after a Grades 1-3 lesson, the question to ask at the
 * dinner table, the answer to listen for, and the lesson's one "Try it" line. "We talked
 * about it" is the parent's tick; the child sees a small cheer in their app.
 *
 * No prototype screen exists for this card; it follows the parent app's calm post style and
 * the 2-minute chat in the monthly report prototype (numbered question, "listen for" hint,
 * "We talked about it"). Behind useFeature("tonightsChat").
 */
import { useEffect, useState } from "react";
import type { MoneyApi, TonightChat } from "../api";
import { Txt } from "../dirham";

const when = (iso: string): string => {
  const d = new Date(iso); const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(d); b.setHours(0, 0, 0, 0);
  const diff = Math.round((a.getTime() - b.getTime()) / 86_400_000);
  return diff <= 0 ? "Today" : diff === 1 ? "Yesterday" : d.toLocaleDateString("en-GB", { weekday: "long" });
};

export function TonightCard({ api, childId, name, say }: { api: MoneyApi; childId: string; name: string; say: (m: string) => void }) {
  const [chat, setChat] = useState<TonightChat | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setChat(null);
    api.tonight(childId).then((r) => { if (live) setChat(r.chats[0] ?? null); }, () => { if (live) setChat(null); });
    return () => { live = false; };
  }, [api, childId]);
  if (!chat) return null;
  const done = !!chat.talked;
  const tick = async (): Promise<void> => {
    setBusy(true);
    try { const r = await api.tonightTalked(childId, chat.lessonId); setChat({ ...chat, talked: { at: r.talked.at, byMe: true } }); say(`${name} will see a little cheer from you`); }
    catch { say("That didn't save. Try again in a moment"); }
    finally { setBusy(false); }
  };
  return (
    <article className="pa-post pa-tonight" aria-label="Tonight's 2-minute chat">
      <div className="pa-meta"><span className="pa-tn-ic" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4z" /></svg></span>Tonight's 2-minute chat<span className="pa-grow" /><span className="pa-tn-when">{when(chat.completedAt)} · {chat.title}</span></div>
      <div className="pa-say">Ask {name}: <em>“</em><Txt s={chat.ask} /><em>”</em></div>
      <div className="pa-tn-row"><span className="k">Listen for</span><span><Txt s={chat.answer} /></span></div>
      {chat.tryIt ? <div className="pa-tn-row try"><span className="k">Try it together</span><span><Txt s={chat.tryIt} /></span></div> : null}
      <div className="pa-acts">
        {done
          ? <span className="pa-tn-done"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0F2A12" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{chat.talked?.byMe ? "You talked about it" : "Talked about it"} · {name} got a cheer</span>
          : <button type="button" className="pa-btn block" disabled={busy} onClick={() => void tick()}>We talked about it</button>}
      </div>
      <div className="pa-small" style={{ marginTop: 10 }}>{name} sees a little cheer when you tick it. About two minutes; let {name} do the talking.</div>
    </article>
  );
}
