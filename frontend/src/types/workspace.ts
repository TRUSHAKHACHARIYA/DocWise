export interface Workspace {
  id: string;
  userId: string;
  name: string;
  description?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { folders: number };
  folders?: Folder[];
  /** The signed-in user's role in this workspace. */
  role?: WorkspaceRole | null;
  owner?: { id: string; name: string };
  memberCount?: number;
}

export type WorkspaceRole = "OWNER" | "EDITOR" | "VIEWER";

export interface WorkspaceMember {
  id: string;
  email: string;
  role: "EDITOR" | "VIEWER";
  status: "PENDING" | "ACTIVE";
  createdAt: string;
  user?: { id: string; name: string } | null;
}

export interface WorkspaceInvitation {
  id: string;
  role: "EDITOR" | "VIEWER";
  createdAt: string;
  workspace: { id: string; name: string; user: { name: string } };
}

export interface Folder {
  id: string;
  userId: string;
  workspaceId?: string | null;
  name: string;
  createdAt: string;
  updatedAt: string;
  _count?: { documents: number };
  workspace?: { id: string; name: string } | null;
  isOwner?: boolean;
  /** Whether the signed-in user can put documents into this folder. */
  canAddDocuments?: boolean;
}
