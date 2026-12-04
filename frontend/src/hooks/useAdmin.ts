import { useState } from "react";
import api from "@/lib/api";
import { toast } from "@/store/toastStore";

export interface AdminStats {
  userCount: number;
  docCount: number;
  chatCount: number;
  messageCount: number;
  activeUsers: number;
  planDistribution: { plan: string; count: number }[];
}

export interface UserFilters {
  role?: "" | "USER" | "ADMIN";
  plan?: "" | "FREE" | "STARTER" | "PRO" | "ENTERPRISE";
  verified?: "" | "true" | "false";
  sort?: "newest" | "oldest" | "name" | "email";
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  plan: 'FREE' | 'STARTER' | 'PRO' | 'ENTERPRISE';
  verifiedAt?: string | null;
  createdAt: string;
  docCount: number;
  chatCount: number;
}

export interface GrowthData {
  history: {
    date: string;
    users: number;
    documents: number;
    messages: number;
  }[];
}

export interface AnalyticsSummary {
  totalUsers: number;
  paidUsers: number;
  conversionRate: number;
  avgChatLength: number;
  questionsLast30Days: number;
  planDistribution: { plan: string; count: number }[];
}

export interface AuditLog {
  id: string;
  actorId: string | null;
  action: string;
  targetId: string | null;
  targetType: string | null;
  metadata: any;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface DeadLetterJob {
  id: string;
  name: string;
  data: any;
  timestamp: number;
  finishedOn?: number;
  failedReason?: string;
}

export function useAdmin() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [growthData, setGrowthData] = useState<GrowthData | null>(null);
  const [analyticsSummary, setAnalyticsSummary] = useState<AnalyticsSummary | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [deadLetterJobs, setDeadLetterJobs] = useState<DeadLetterJob[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [totalLogs, setTotalLogs] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const fetchStats = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/admin/stats");
      setStats(response.data);
    } catch (err) {
      toast.error("Error", "Failed to load admin stats.");
    } finally {
      setIsLoading(false);
    }
  };

  const fetchGrowthData = async () => {
    try {
      const response = await api.get("/admin/analytics/growth");
      setGrowthData(response.data);
    } catch (err) {
      console.error("Failed to load growth data", err);
    }
  };

  const fetchAnalyticsSummary = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/admin/analytics/summary");
      setAnalyticsSummary(response.data);
    } catch (err) {
      toast.error("Error", "Failed to load analytics summary.");
    } finally {
      setIsLoading(false);
    }
  };

  const fetchUsers = async (search = "", page = 1, filters: UserFilters = {}) => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams({ search, page: String(page) });
      Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
      const response = await api.get(`/admin/users?${params.toString()}`);
      setUsers(response.data.users);
      setTotalUsers(response.data.total);
    } catch (err) {
      toast.error("Error", "Failed to load users.");
    } finally {
      setIsLoading(false);
    }
  };

  const fetchLogs = async (search = "", page = 1) => {
    setIsLoading(true);
    try {
      const response = await api.get(`/admin/logs?search=${encodeURIComponent(search)}&page=${page}`);
      setLogs(response.data.logs);
      setTotalLogs(response.data.total);
    } catch (err) {
      toast.error("Error", "Failed to load audit logs.");
    } finally {
      setIsLoading(false);
    }
  };

  const updateUser = async (id: string, data: { role?: AdminUser["role"]; plan?: AdminUser["plan"]; verified?: true }) => {
    try {
      const response = await api.patch(`/admin/users/${id}`, data);
      toast.success("User updated");
      setUsers(prev => prev.map(u => u.id === id ? { ...u, ...response.data.user } : u));
    } catch (err: any) {
      toast.error("Could not update user", err.response?.data?.error || "Please try again.");
    }
  };

  const deleteUser = async (id: string) => {
    try {
      await api.delete(`/admin/users/${id}`);
      toast.success("User deleted");
      setUsers(prev => prev.filter(u => u.id !== id));
      setTotalUsers(t => Math.max(0, t - 1));
    } catch (err: any) {
      toast.error("Could not delete user", err.response?.data?.error || "Please try again.");
    }
  };

  const fetchDeadLetterJobs = async () => {
    setIsLoading(true);
    try {
      const response = await api.get("/admin/queue/dead-letter");
      setDeadLetterJobs(response.data.jobs);
    } catch (err) {
      toast.error("Error", "Failed to load dead-letter queue.");
    } finally {
      setIsLoading(false);
    }
  };

  const retryJob = async (id: string) => {
    try {
      await api.post(`/admin/queue/dead-letter/retry/${id}`);
      toast.success("Success", "Job rescheduled successfully.");
      setDeadLetterJobs(prev => prev.filter(j => j.id !== id));
    } catch (err) {
      toast.error("Error", "Failed to retry job.");
    }
  };

  return {
    stats,
    growthData,
    analyticsSummary,
    users,
    logs,
    deadLetterJobs,
    totalUsers,
    totalLogs,
    isLoading,
    fetchStats,
    fetchGrowthData,
    fetchAnalyticsSummary,
    fetchUsers,
    fetchLogs,
    fetchDeadLetterJobs,
    updateUser,
    deleteUser,
    retryJob
  };
}
