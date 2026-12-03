"use client";
import { useEffect, useState } from "react";
import {
  Search,
  Mail,
  Trash2,
  Shield,
  ShieldOff,
  BadgeCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useAdmin, type AdminUser, type UserFilters } from "@/hooks/useAdmin";
import { useAuth } from "@/hooks/useAuth";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";

const PLANS: AdminUser["plan"][] = ["FREE", "STARTER", "PRO", "ENTERPRISE"];
const selectClass = "rounded-xl bg-zinc-50 px-3 py-3 text-sm font-bold text-zinc-700 outline-none focus:ring-2 focus:ring-zinc-900/10";

// Matches the backend's default `limit` for GET /admin/users.
const USERS_PAGE_SIZE = 20;

export default function AdminUsersPage() {
  const { users, totalUsers, isLoading, fetchUsers, updateUser, deleteUser } = useAdmin();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<UserFilters>({ sort: "newest" });
  const [confirmDelete, setConfirmDelete] = useState<AdminUser | null>(null);
  const { user: me } = useAuth();
  const totalPages = Math.max(1, Math.ceil(totalUsers / USERS_PAGE_SIZE));
  const setFilter = (patch: UserFilters) => { setFilters((f) => ({ ...f, ...patch })); setPage(1); };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchUsers(search, page, filters);
    }, 300);
    return () => clearTimeout(timer);
  }, [search, page, filters]);

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-3xl font-black text-zinc-900 tracking-tight uppercase">User Management</h2>
          <p className="text-zinc-500 font-bold mt-1 uppercase text-xs tracking-widest">
            Manage {totalUsers.toLocaleString()} users across all tiers
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row items-center gap-4 bg-white p-3 rounded-2xl border border-zinc-200 shadow-sm">
        <div className="relative flex-1 w-full">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
          <input 
            type="text"
            placeholder="Search by name, email, or ID..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="w-full pl-12 pr-4 py-3 bg-zinc-50 border-none rounded-xl text-sm focus:ring-2 focus:ring-zinc-900/10 outline-none transition-all font-bold"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label="Filter by plan" value={filters.plan ?? ""} onChange={(e) => setFilter({ plan: e.target.value as UserFilters["plan"] })} className={selectClass}>
            <option value="">All plans</option>
            {PLANS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label="Filter by role" value={filters.role ?? ""} onChange={(e) => setFilter({ role: e.target.value as UserFilters["role"] })} className={selectClass}>
            <option value="">All roles</option>
            <option value="USER">Users</option>
            <option value="ADMIN">Admins</option>
          </select>
          <select aria-label="Filter by email verification" value={filters.verified ?? ""} onChange={(e) => setFilter({ verified: e.target.value as UserFilters["verified"] })} className={selectClass}>
            <option value="">Verified or not</option>
            <option value="true">Verified</option>
            <option value="false">Not verified</option>
          </select>
          <select aria-label="Sort users" value={filters.sort} onChange={(e) => setFilter({ sort: e.target.value as UserFilters["sort"] })} className={selectClass}>
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="name">Name</option>
            <option value="email">Email</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-zinc-200 rounded-[2rem] overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-zinc-50 border-b border-zinc-100">
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-400">User Details</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-400">Subscription</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-400">Role</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-400">Usage</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest text-zinc-400 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-50">
              {isLoading && users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-20 text-center text-zinc-400 animate-pulse font-bold uppercase tracking-widest">
                    Synchronizing User Database...
                  </td>
                </tr>
              ) : users.map((user) => (
                <tr key={user.id} className="hover:bg-zinc-50/50 transition-colors group">
                  <td className="px-6 py-5">
                    <div className="flex items-center gap-4">
                      <div className="w-10 h-10 rounded-full bg-zinc-100 border border-zinc-200 flex items-center justify-center text-zinc-900 font-bold text-sm">
                        {user.name?.charAt(0) || "U"}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-black text-zinc-900 truncate">{user.name}</p>
                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 uppercase mt-0.5 truncate">
                          <Mail size={10} />
                          {user.email}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <select
                      aria-label={`Plan for ${user.email}`}
                      value={user.plan}
                      onChange={(e) => updateUser(user.id, { plan: e.target.value as AdminUser["plan"] })}
                      className={cn(
                        "text-[10px] font-black px-2 py-1 rounded-lg uppercase tracking-tight border-none outline-none cursor-pointer",
                        user.plan === 'ENTERPRISE' ? "bg-purple-100 text-purple-700" :
                        user.plan === 'PRO' ? "bg-brand-100 text-brand-700" :
                        "bg-zinc-100 text-zinc-500"
                      )}
                    >
                      {PLANS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                    <p className="text-[10px] font-bold text-zinc-400 mt-1 uppercase tracking-widest">
                      Joined {new Date(user.createdAt).toLocaleDateString()}
                    </p>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex items-center gap-2">
                       {user.role === 'ADMIN' ? (
                         <Shield size={14} className="text-brand-600" />
                       ) : (
                         <div className="w-3.5 h-3.5 rounded-full bg-zinc-200" />
                       )}
                       <span className="text-[10px] font-black text-zinc-700 uppercase tracking-widest italic">{user.role}</span>
                    </div>
                    <p className={cn("mt-1 text-[10px] font-bold uppercase tracking-widest", user.verifiedAt ? "text-emerald-600" : "text-amber-600")}>
                      {user.verifiedAt ? "Email verified" : "Not verified"}
                    </p>
                  </td>
                  <td className="px-6 py-5">
                    <p className="text-sm font-black text-zinc-900">{user.docCount}</p>
                    <p className="text-[10px] font-bold text-zinc-400 uppercase">{user.chatCount} Sessions</p>
                  </td>
                  <td className="px-6 py-5 text-right">
                    <div className="flex justify-end gap-2">
                      {!user.verifiedAt && (
                        <button
                          onClick={() => updateUser(user.id, { verified: true })}
                          className="p-2 text-zinc-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all"
                          title="Mark email as verified"
                          aria-label={`Mark ${user.email} as verified`}
                        >
                          <BadgeCheck size={18} />
                        </button>
                      )}
                      {user.id !== me?.id && (
                        <button
                          onClick={() => updateUser(user.id, { role: user.role === 'ADMIN' ? 'USER' : 'ADMIN' })}
                          className="p-2 text-zinc-400 hover:text-brand-600 hover:bg-brand-50 rounded-xl transition-all"
                          title={user.role === 'ADMIN' ? "Remove admin role" : "Make admin"}
                          aria-label={user.role === 'ADMIN' ? `Remove admin role from ${user.email}` : `Make ${user.email} an admin`}
                        >
                          {user.role === 'ADMIN' ? <ShieldOff size={18} /> : <Shield size={18} />}
                        </button>
                      )}
                      {user.id !== me?.id && (
                        <button
                          onClick={() => setConfirmDelete(user)}
                          className="p-2 text-zinc-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                          title="Delete user"
                          aria-label={`Delete ${user.email}`}
                        >
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-6 py-4 border-t border-zinc-100">
            <p className="text-xs font-bold text-zinc-400 uppercase tracking-widest">
              Page {page} of {totalPages}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || isLoading}
                className="px-4 py-2 text-sm font-bold rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || isLoading}
                className="px-4 py-2 text-sm font-bold rounded-xl border border-zinc-200 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
      <Modal
        isOpen={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        title="Delete user?"
        description={confirmDelete ? `${confirmDelete.email} and all of their documents, chats and files will be permanently deleted.` : undefined}
        variant="danger"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button variant="danger" onClick={async () => { if (confirmDelete) await deleteUser(confirmDelete.id); setConfirmDelete(null); }}>Delete permanently</Button>
          </div>
        }
      />
    </div>
  );
}
