// Types for chat sessions and messages

export type MessageRole = "USER" | "ASSISTANT";

/** A citation, as sent by the chat stream and by GET /chat/:id. */
export interface MessageSource {
  title: string;
  excerpt: string;
  page?: number;
  documentId?: string;
}

export interface Message {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: string;
  sources?: MessageSource[];
  tokensUsed: number;
  createdAt: string;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  sourceOnly?: boolean;
  createdAt: string;
  updatedAt: string;
  messages?: Message[];
  documentIds?: string[];
}
