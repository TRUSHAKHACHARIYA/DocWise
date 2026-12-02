// Types for authentication

export interface User {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  plan: "FREE" | "STARTER" | "PRO" | "ENTERPRISE";
  verifiedAt: string | null;
  createdAt: string;
}
