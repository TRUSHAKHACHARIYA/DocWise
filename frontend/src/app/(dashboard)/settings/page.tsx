"use client";

import Avatar from "@/components/ui/Avatar";
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { User, Lock, Shield, Key, Trash2, Save, History, Globe, CheckCircle } from "lucide-react";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import Modal from "@/components/ui/Modal";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";

import { toast } from "@/store/toastStore";
import api from "@/lib/api";

type TabType = 'profile' | 'security' | 'api' | 'activity';

export default function SettingsPage() {
  const router = useRouter();
  const { user, updateUser, setAccessToken, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<TabType>('profile');
  const [isLoading, setIsLoading] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const hasApiAccess =
    user?.role === "ADMIN" ||
    user?.plan === "PRO" ||
    user?.plan === "ENTERPRISE";

  // Form states
  const [profileName, setProfileName] = useState(user?.name || "");
  const [passwords, setPasswords] = useState({ current: "", new: "", confirm: "" });

  const tabs = [
    { id: 'profile', label: 'Profile Settings', icon: User },
    { id: 'security', label: 'Security', icon: Lock },
    { id: 'activity', label: 'Activity Logs', icon: History },
    { id: 'api', label: 'API Access', icon: Key },
  ];

  useEffect(() => {
    if (activeTab === 'activity') {
      fetchLogs();
    }
  }, [activeTab]);

  const fetchLogs = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/user/activity");
      setLogs(response.data.logs);
    } catch (err) {
      toast.error("Error", "Failed to load activity logs.");
    } finally {
      setIsLoading(false);
    }
  };

  const [prefsBusy, setPrefsBusy] = useState(false);
  const toggleEmailNotifications = async () => {
    const next = !user?.notifyByEmail;
    setPrefsBusy(true);
    try {
      await api.patch("/user/preferences", { notifyByEmail: next });
      updateUser({ notifyByEmail: next });
      toast.success(next ? "Email notifications on" : "Email notifications off");
    } catch (err: any) {
      toast.error("Could not save", err.response?.data?.error || "Please try again.");
    } finally {
      setPrefsBusy(false);
    }
  };

  const avatarInput = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const handleAvatarChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("Image too large", "Choose an image of 2 MB or less.");
      return;
    }
    setAvatarBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const { data } = await api.post("/user/avatar", form, { headers: { "Content-Type": "multipart/form-data" } });
      updateUser({ avatarUrl: data.avatarUrl });
      toast.success("Photo updated");
    } catch (err: any) {
      toast.error("Could not upload photo", err.response?.data?.error || "Please try again.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    setAvatarBusy(true);
    try {
      await api.delete("/user/avatar");
      updateUser({ avatarUrl: null });
      toast.success("Photo removed");
    } catch (err: any) {
      toast.error("Could not remove photo", err.response?.data?.error || "Please try again.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      const response = await api.patch("/user/profile", { name: profileName });
      updateUser(response.data.user);
      toast.success("Success", "Profile updated successfully.");
    } catch (err) {
      toast.error("Error", "Failed to update profile.");
    } finally {
      setIsLoading(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passwords.new !== passwords.confirm) {
      return toast.error("Error", "Passwords do not match.");
    }
    
    setIsLoading(true);
    try {
      // Under /auth so the new session cookie is set on the right domain.
      const { data } = await api.post("/auth/change-password", { 
        currentPassword: passwords.current, 
        newPassword: passwords.new 
      });
      setAccessToken(data.accessToken);
      setPasswords({ current: "", new: "", confirm: "" });
      toast.success("Success", "Password changed successfully.");
    } catch (err: any) {
      toast.error("Error", err.response?.data?.error || "Failed to change password.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      return toast.error("Error", "Enter your password to confirm deletion.");
    }

    setIsDeleting(true);
    try {
      await api.delete("/user/account", { data: { password: deletePassword } });
      setShowDeleteModal(false);
      logout();
      router.push("/");
      toast.success("Account deleted", "Your account and all data have been removed.");
    } catch (err: any) {
      toast.error("Error", err.response?.data?.error || "Failed to delete account.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      <div>
        <h2 className="text-3xl font-semibold text-[var(--ink)] tracking-tight">Control Center</h2>
        <p className="text-[var(--slate)] font-medium mt-1">Personalize your DocWise experience and manage security.</p>
      </div>

      <div className="flex flex-col md:flex-row gap-8">
        {/* Tabs Sidebar */}
        <aside className="w-full md:w-72 shrink-0 space-y-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={cn(
                  "w-full flex items-center gap-4 px-5 py-4 rounded-xl text-sm font-bold transition-all group",
                  activeTab === tab.id 
                    ? "bg-[var(--rust-light)] shadow-xl shadow-[rgba(11,122,97,0.12)] text-[var(--ink)]" 
                    : "text-[var(--slate)] hover:bg-white hover:text-[var(--ink)] hover:shadow-sm"
                )}
              >
                <Icon size={18} className={cn("transition-transform group-hover:scale-110", activeTab === tab.id ? "text-[var(--rust-dark)]" : "text-[var(--slate-faint)]")} />
                {tab.label}
              </button>
            );
          })}
        </aside>

        {/* Content Area */}
        <div className="flex-1 bg-white border border-slate-100 rounded-xl p-8 md:p-12 shadow-sm min-h-[600px]">
          {activeTab === 'profile' && (
            <div className="space-y-10 animate-fade-in">
              <div className="flex flex-col sm:flex-row items-center gap-8 pb-10 border-b border-slate-50">
                <div className="relative group">
                  <Avatar name={user?.name} src={user?.avatarUrl} className="w-24 h-24 rounded-xl bg-gradient-to-tr from-brand-600 to-indigo-500 text-white text-4xl font-semibold shadow-2xl shrink-0" />
                </div>
                <div className="text-center sm:text-left">
                  <h3 className="text-xl font-semibold text-[var(--ink)] tracking-tight">Identity</h3>
                  <p className="text-sm text-[var(--slate)] mt-1 font-medium">Update your profile information and picture.</p>
                  <div className="flex items-center gap-3 mt-4 justify-center sm:justify-start">
                    <input ref={avatarInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleAvatarChosen} />
                    <Button type="button" size="sm" className="rounded-xl" loading={avatarBusy} onClick={() => avatarInput.current?.click()}>
                      {user?.avatarUrl ? "Change photo" : "Upload photo"}
                    </Button>
                    {user?.avatarUrl && (
                      <Button type="button" size="sm" variant="outline" className="rounded-xl" disabled={avatarBusy} onClick={handleAvatarRemove}>Remove</Button>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[var(--slate-faint)]">PNG, JPG or WebP, up to 2 MB.</p>
                </div>
              </div>

              <form className="space-y-8" onSubmit={handleProfileUpdate}>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <Input 
                    label="Display Name" 
                    value={profileName} 
                    onChange={(e) => setProfileName(e.target.value)} 
                    placeholder="Jane Doe" 
                    className="font-bold"
                  />
                  <Input 
                    label="Email Address" 
                    defaultValue={user?.email || ""} 
                    disabled 
                    className="opacity-60 grayscale font-bold"
                  />
                </div>
                
                <div className="pt-4 flex justify-end">
                  <Button type="submit" loading={isLoading} className="gap-2 h-12 px-8 rounded-lg shadow-lg shadow-brand-500/10">
                    <Save size={18} />
                    Synchronize Profile
                  </Button>
                </div>
              </form>

              <div className="flex items-start justify-between gap-6 border-t border-slate-50 pt-8">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight text-[var(--ink)]">Email notifications</h3>
                  <p className="mt-1 text-sm text-[var(--slate)]">Email me when a document is ready or could not be processed. You always see these under the bell icon.</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!user?.notifyByEmail}
                  aria-label="Email notifications"
                  disabled={prefsBusy}
                  onClick={toggleEmailNotifications}
                  className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50", user?.notifyByEmail ? "bg-brand-600" : "bg-slate-200")}
                >
                  <span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all", user?.notifyByEmail ? "left-6" : "left-1")} />
                </button>
              </div>
            </div>
          )}

          {activeTab === 'security' && (
            <div className="space-y-10 animate-fade-in">
              <div className="space-y-8">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center text-[var(--slate)]">
                        <Lock size={20} />
                    </div>
                    <div>
                        <h3 className="text-xl font-semibold text-[var(--ink)] tracking-tight">Authentication</h3>
                        <p className="text-sm text-[var(--slate)] font-medium">Secure your account with a strong password.</p>
                    </div>
                </div>

                <form className="space-y-6 max-w-md" onSubmit={handlePasswordChange}>
                  <Input 
                    type="password" 
                    label="Current Password" 
                    placeholder="••••••••" 
                    value={passwords.current}
                    onChange={(e) => setPasswords({...passwords, current: e.target.value})}
                  />
                  <Input 
                    type="password" 
                    label="New Secure Password" 
                    placeholder="••••••••" 
                    value={passwords.new}
                    onChange={(e) => setPasswords({...passwords, new: e.target.value})}
                  />
                  <Input 
                    type="password" 
                    label="Confirm New Password" 
                    placeholder="••••••••" 
                    value={passwords.confirm}
                    onChange={(e) => setPasswords({...passwords, confirm: e.target.value})}
                  />
                  <Button type="submit" loading={isLoading} className="mt-4 h-12 w-full rounded-lg shadow-lg shadow-slate-100">Update Credentials</Button>
                </form>
              </div>

              <div className="pt-10 border-t border-slate-50">
                <h3 className="text-lg font-semibold text-rose-600 tracking-tight flex items-center gap-2">
                    <Trash2 size={18} />
                    Danger Zone
                </h3>
                <p className="text-sm font-medium text-[var(--slate)] mt-2 mb-8 max-w-sm">Account deletion is permanent. All documents, chats, and processing data will be purged.</p>
                <Button
                  variant="outline"
                  onClick={() => setShowDeleteModal(true)}
                  className="text-rose-600 border-rose-100 rounded-lg hover:bg-rose-50 hover:border-rose-300 font-bold px-8"
                >
                  Delete Account
                </Button>
              </div>
            </div>
          )}

          {activeTab === 'activity' && (
            <div className="space-y-8 animate-fade-in">
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h3 className="text-xl font-semibold text-[var(--ink)] tracking-tight">Login Activity</h3>
                  <p className="text-sm text-[var(--slate)] font-medium">Recent security events and account access.</p>
                </div>
                <Button variant="ghost" size="sm" onClick={fetchLogs} className="gap-2 text-xs font-semibold text-brand-600">
                    <History size={14} />
                    Refresh
                </Button>
              </div>

              {isLoading && logs.length === 0 ? (
                <div className="space-y-4">
                  {[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />)}
                </div>
              ) : (
                <div className="space-y-4">
                  {logs.map((log, i) => (
                    <div key={log.id} className="p-5 rounded-xl border border-slate-50 bg-slate-50/30 flex items-center gap-5 hover:bg-white hover:border-slate-100 transition-all group" style={{ animationDelay: `${i * 50}ms` }}>
                      <div className={cn(
                          "w-12 h-12 rounded-lg flex items-center justify-center shrink-0 shadow-sm",
                          log.action?.includes('PASSWORD') ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
                      )}>
                        {log.action?.includes('PASSWORD') ? <Shield size={20} /> : <CheckCircle size={20} />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-[var(--ink)] tracking-tight">{log.action?.replace(/_/g, ' ')}</p>
                        <div className="flex items-center gap-3 mt-1.5 font-bold">
                            <span className="text-[10px] text-[var(--slate-faint)] flex items-center gap-1">
                                <History size={10} />
                                {new Date(log.createdAt).toLocaleString()}
                            </span>
                            {log.ipAddress && (
                                <span className="text-[10px] text-slate-300 flex items-center gap-1">
                                    <Globe size={10} />
                                    {log.ipAddress}
                                </span>
                            )}
                        </div>
                      </div>
                    </div>
                  ))}
                  {logs.length === 0 && (
                    <div className="py-20 text-center border-2 border-dashed border-slate-100 rounded-xl">
                        <p className="text-sm font-semibold text-slate-300">No recent events recorded</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeTab === 'api' && (
            <div className="space-y-8 animate-fade-in">
              <div className="flex flex-col items-center rounded-xl border border-[rgba(11,122,97,0.16)] bg-[var(--cite-light)] p-10 text-center text-[var(--ink)]">
                <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-lg bg-[rgba(11,122,97,0.14)] text-[var(--rust-dark)]">
                    <Shield size={32} />
                </div>
                <h4 className="mb-2 text-xl font-semibold tracking-tight">Advanced API Access</h4>
                <p className="mb-10 max-w-sm text-sm font-medium leading-relaxed text-[var(--ink-muted)]">
                   Programmatically interact with your documents. Generate API keys to integrate DocWise into your own applications.
                </p>
                {hasApiAccess ? (
                  <div className="flex w-full flex-col items-center gap-4">
                    <p className="text-sm font-medium text-[var(--ink-muted)]">
                      Your plan includes API access. Manage keys in the developer settings.
                    </p>
                    <Link href="/settings/developer">
                      <Button className="gap-2 bg-[var(--rust)] text-white hover:bg-[var(--rust-dark)]">
                        <Key size={16} />
                        Manage API Keys
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="flex w-full items-center gap-4 rounded-lg border border-[rgba(11,122,97,0.16)] bg-[rgba(255,255,255,0.72)] p-4">
                    <Key size={20} className="text-[var(--rust-dark)]" />
                    <span className="flex-1 text-left text-xs font-bold text-[var(--ink-muted)]">Upgrade to <span className="text-[var(--ink)]">Pro</span> to unlock API capabilities.</span>
                    <Link href="/billing">
                      <Button size="sm" className="bg-[var(--rust)] text-white hover:bg-[var(--rust-dark)]">Upgrade</Button>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setDeletePassword("");
        }}
        title="Delete Account"
        description="This action is permanent. All documents, chat history, and vectors will be removed. Enter your password to confirm."
        variant="danger"
        footer={
          <>
            <Button
              onClick={handleDeleteAccount}
              loading={isDeleting}
              className="bg-red-600 hover:bg-red-700 shadow-red-200"
            >
              Permanently Delete
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setShowDeleteModal(false);
                setDeletePassword("");
              }}
            >
              Cancel
            </Button>
          </>
        }
      >
        <Input
          type="password"
          label="Confirm Password"
          placeholder="••••••••"
          value={deletePassword}
          onChange={(e) => setDeletePassword(e.target.value)}
        />
      </Modal>
    </div>
  );
}
