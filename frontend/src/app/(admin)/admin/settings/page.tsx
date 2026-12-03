"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";
import Button from "@/components/ui/Button";
import { toast } from "@/store/toastStore";
import { cn } from "@/lib/utils";

interface Settings {
  signupsEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", checked ? "bg-zinc-900" : "bg-zinc-200")}
    >
      <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", checked ? "left-6" : "left-1")} />
    </button>
  );
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get("/admin/settings")
      .then(({ data }) => { setSettings(data.settings); setMessage(data.settings.maintenanceMessage); })
      .catch(() => toast.error("Could not load settings"));
  }, []);

  const save = async (patch: Partial<Settings>, done?: string) => {
    setSaving(true);
    try {
      const { data } = await api.patch("/admin/settings", patch);
      setSettings(data.settings);
      setMessage(data.settings.maintenanceMessage);
      if (done) toast.success(done);
    } catch (err: any) {
      toast.error("Could not save", err.response?.data?.error || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!settings) return <p className="text-sm font-bold text-zinc-400">Loading settings…</p>;

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h2 className="text-3xl font-black uppercase tracking-tight text-zinc-900">System Settings</h2>
        <p className="mt-1 text-xs font-bold uppercase tracking-widest text-zinc-500">Changes apply to everyone within about 15 seconds.</p>
      </div>

      <section className="flex items-start justify-between gap-6 rounded-[2rem] border border-zinc-200 bg-white p-8">
        <div>
          <h3 className="font-black text-zinc-900">New sign-ups</h3>
          <p className="mt-1 text-sm text-zinc-500">When off, the sign-up page says registration is closed. Existing users can still log in.</p>
        </div>
        <Switch label="Allow new sign-ups" checked={settings.signupsEnabled} disabled={saving}
          onChange={(v) => save({ signupsEnabled: v }, v ? "Sign-ups opened" : "Sign-ups closed")} />
      </section>

      <section className={cn("space-y-5 rounded-[2rem] border bg-white p-8", settings.maintenanceMode ? "border-amber-300" : "border-zinc-200")}>
        <div className="flex items-start justify-between gap-6">
          <div>
            <h3 className="font-black text-zinc-900">Maintenance mode</h3>
            <p className="mt-1 text-sm text-zinc-500">Pauses the app for everyone except admins. Users see the message below. Log-in, health checks and payment webhooks keep working.</p>
          </div>
          <Switch label="Maintenance mode" checked={settings.maintenanceMode} disabled={saving}
            onChange={(v) => save({ maintenanceMode: v, maintenanceMessage: message }, v ? "Maintenance mode is on" : "Maintenance mode is off")} />
        </div>
        <label className="block text-sm font-bold text-zinc-700">
          Message shown to users
          <textarea value={message} maxLength={300} rows={2} onChange={(e) => setMessage(e.target.value)}
            className="mt-2 w-full rounded-xl border border-zinc-200 px-3 py-2 text-sm font-normal outline-none focus:ring-2 focus:ring-zinc-900/10" />
        </label>
        <div className="flex justify-end">
          <Button size="sm" variant="outline" disabled={saving || message === settings.maintenanceMessage}
            onClick={() => save({ maintenanceMessage: message }, "Message saved")}>Save message</Button>
        </div>
      </section>
    </div>
  );
}
