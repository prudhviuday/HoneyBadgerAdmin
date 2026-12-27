import { useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Campaign = { id: string; name: string };
type Drop = { id: string; prize: string; remaining: number; active: boolean; ends_at: string };

export function MysteryDropPanel({ db, campaigns }: { db: SupabaseClient; campaigns: Campaign[] }) {
  const [campaign, setCampaign] = useState("");
  const [drops, setDrops] = useState<Drop[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function load(campaignId: string) {
    setDrops([]);
    if (!campaignId) return;
    const { data, error } = await db.from("mystery_qr_drops").select("id,prize,remaining,active,ends_at")
      .eq("campaign_id", campaignId).order("starts_at", { ascending: false });
    if (error) throw error;
    setDrops(data ?? []);
  }

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await run(); }
    catch (error) {
      const detail = error as { message?: string; code?: string };
      setMessage(detail.code === "PGRST202" || detail.code === "42P01"
        ? "Mystery drops are unavailable until the database migration is applied."
        : detail.message ?? "The action failed. Try again.");
    } finally { setBusy(false); }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    void action(async () => {
      const { error } = await db.rpc("create_mystery_qr_drop", {
        p_campaign: campaign, p_qr: String(values.get("qr")).trim(), p_clue: values.get("clue"),
        p_prize: values.get("prize"), p_instructions: values.get("instructions"),
        p_stock: Number(values.get("stock")), p_starts: new Date(String(values.get("starts"))).toISOString(),
        p_ends: new Date(String(values.get("ends"))).toISOString(),
      });
      if (error) throw error;
      form.reset();
      setMessage("Mystery drop created.");
      await load(campaign);
    });
  }

  function fulfill(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const ticket = String(new FormData(form).get("ticket")).trim();
    void action(async () => {
      const { data, error } = await db.rpc("fulfill_mystery_qr_prize", { p_ticket: ticket });
      if (error) throw error;
      setMessage(data ? "Prize marked collected. Hand over the prize." : "Ticket is invalid or already collected. Check before handing over a prize.");
      if (data) form.reset();
    });
  }

  return <details className="panel">
    <summary>Mystery QR drops</summary>
    {message && <p role="status">{message}</p>}
    <label>Campaign<select value={campaign} disabled={busy} onChange={event => {
      const id = event.target.value;
      setCampaign(id);
      void action(() => load(id));
    }}><option value="">Choose a campaign</option>
      {campaigns.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select></label>
    {campaign && <>
      <form className="activity-task-form" onSubmit={create}>
        <h3>Create a drop</h3>
        <label>Unused General QR record ID<input name="qr" required placeholder="Copy the record ID in QR Manager" /></label>
        <small>Use a dedicated QR with no venue or map pin. Share a clue without posting its code.</small>
        <label>Public clue<input name="clue" required maxLength={350} /></label>
        <label>Prize name<input name="prize" required maxLength={120} /></label>
        <label>Private collection instructions<textarea name="instructions" required maxLength={600} /></label>
        <label>Prize stock<input name="stock" type="number" min="1" max="100000" required /></label>
        <label>Starts (local time)<input name="starts" type="datetime-local" required /></label>
        <label>Ends (local time)<input name="ends" type="datetime-local" required /></label>
        <button className="button" disabled={busy}>Create drop</button>
      </form>
      {drops.map(drop => <div key={drop.id} className="activity-task-card">
        <strong>{drop.prize}</strong>
        <p>{drop.remaining} left · ends {new Date(drop.ends_at).toLocaleString()}</p>
        <button type="button" className="secondary" disabled={busy} onClick={() => void action(async () => {
          const { data, error } = await db.from("mystery_qr_drops").update({ active: !drop.active }).eq("id", drop.id).select("id");
          if (error) throw error;
          if (!data?.length) throw new Error("The drop could not be updated.");
          await load(campaign);
        })}>{drop.active ? "Pause" : "Resume"}</button>
      </div>)}
    </>}
    <form className="activity-task-form" onSubmit={fulfill}>
      <h3>Fulfill a prize</h3>
      <label>Ticket from the fan’s Rewards screen<input name="ticket" required /></label>
      <button className="button" disabled={busy}>Mark prize collected</button>
    </form>
  </details>;
}
