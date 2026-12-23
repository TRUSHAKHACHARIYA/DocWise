import { useRef } from "react";
import { useChatStore } from "@/store/chatStore";
import { toast } from "@/store/toastStore";
import type { Message, ChatSession } from "@/types/chat";
import api, { isEmailUnverified, refreshAccessToken } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { API_BASE_URL } from "@/lib/apiConfig";

export function useChat() {
  const {
    sessions,
    activeSessionId,
    messages,
    isLoading,
    isStreaming,
    error,
    setSessions,
    addSession,
    removeSession,
    setActiveSession,
    setMessages,
    addMessage,
    appendStreamingToken,
    setStreaming,
    setError,
    setLoading,
    clearMessages,
  } = useChatStore();

  const abortControllerRef = useRef<AbortController | null>(null);

  // Fetch all sessions from backend
  const fetchSessions = async () => {
    setLoading(true);
    try {
      const response = await api.get("/chat");
      setSessions(response.data.sessions);
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to load chat history.");
    } finally {
      setLoading(false);
    }
  };

  // Fetch messages for a session
  const fetchSessionMessages = async (sessionId: string) => {
    try {
      const response = await api.get(`/chat/${sessionId}`);
      const session = response.data.session;
      // Another conversation may have been opened, or a question sent, meanwhile.
      const now = useChatStore.getState();
      if (now.activeSessionId === sessionId && !now.isStreaming) setMessages(session.messages);
      setSessions(useChatStore.getState().sessions.map((s) =>
        s.id === sessionId ? { ...s, ...session } : s
      ));
      return session;
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to load messages.");
      return null;
    }
  };

  // Create a new chat session
  const createSession = async (title = "New Chat", documentIds: string[] = []): Promise<ChatSession> => {
    try {
      const response = await api.post("/chat", { title, documentIds });
      const newSession = response.data.session;
      addSession(newSession);
      setActiveSession(newSession.id);
      clearMessages();
      return newSession;
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to create new chat.");
      throw err;
    }
  };

  // Rename a session
  const renameSession = async (sessionId: string, title: string) => {
    try {
      const response = await api.patch(`/chat/${sessionId}`, { title });
      setSessions(useChatStore.getState().sessions.map((s) => (s.id === sessionId ? response.data.session : s)));
      toast.success("Success", "Chat renamed.");
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to rename chat.");
    }
  };

  // Delete a session
  const deleteSession = async (sessionId: string) => {
    try {
      await api.delete(`/chat/${sessionId}`);
      removeSession(sessionId);
      if (activeSessionId === sessionId) {
        clearMessages();
      }
      toast.success("Success", "Chat deleted.");
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to delete chat.");
    }
  };

  // Update documents for current session
  const updateSessionDocuments = async (sessionId: string, documentIds: string[]) => {
    try {
      await api.patch(`/chat/${sessionId}/documents`, { documentIds });
      toast.success("Updated", "Documents for this session have been updated.");
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to update documents selection.");
    }
  };

  /**
   * Send a message and handle SSE streaming using fetch and ReadableStream
   */
  const sendMessage = async (content: string): Promise<void> => {
    if (!content.trim() || isStreaming || !activeSessionId) return;

    // Add user message to state immediately for responsiveness
    const userMessage: Message = {
      id: `user_${Date.now()}`,
      sessionId: activeSessionId,
      role: "USER",
      content,
      createdAt: new Date().toISOString(),
      tokensUsed: 0
    };
    addMessage(userMessage);

    setStreaming(true);
    setError(null);

    // Initial placeholder for AI response
    const aiMessageId = `ai_${Date.now()}`;
    const aiPlaceholder: Message = {
      id: aiMessageId,
      sessionId: activeSessionId,
      role: "ASSISTANT",
      content: "",
      createdAt: new Date().toISOString(),
      tokensUsed: 0,
      sources: []
    };
    addMessage(aiPlaceholder);
    
    abortControllerRef.current = new AbortController();

    try {
      // The API is usually on another site, so cookies aren't sent: authenticate
      // with the access token like every axios call, refreshing it once on 401.
      const send = (token: string | null) =>
        fetch(`${API_BASE_URL}/chat/${activeSessionId}/message`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ content }),
          signal: abortControllerRef.current!.signal,
          credentials: 'include',
        });
      let response = await send(useAuthStore.getState().accessToken);
      if (response.status === 401) {
        response = await send(await refreshAccessToken());
      }

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || body?.error || "Failed to send message");
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No reader available");

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.startsWith("data: ")) continue;
          const dataStr = line.replace("data: ", "");
          
          if (dataStr === "[DONE]") {
            setStreaming(false);
            continue;
          }

          let data;
          try {
            data = JSON.parse(dataStr);
          } catch (e) {
            console.error("Error parsing SSE data", e);
            continue;
          }
          // The user switched to another conversation: the answer is still
          // saved, but its text must not be added to what's on screen now.
          if (!useChatStore.getState().messages.some((m) => m.id === aiMessageId)) continue;

          if (data.text) {
            appendStreamingToken(data.text);
          }
          if (data.sources) {
            // Update the assistant message with sources once they arrive (usually first line)
            setMessages(useChatStore.getState().messages.map(m => 
              m.id === aiMessageId ? { ...m, sources: data.sources } : m
            ));
          }
          if (data.messageId) {
            // Swap the temporary id for the saved one, so the answer can be rated.
            setMessages(useChatStore.getState().messages.map(m =>
              m.id === aiMessageId ? { ...m, id: data.messageId } : m
            ));
          }
          if (data.error) {
            throw new Error(data.error);
          }
        }
      }
    } catch (err: any) {
      if (err.name === 'AbortError') return;
      
      // Don't leave an empty answer bubble behind.
      setMessages(useChatStore.getState().messages.filter((m) => m.id !== aiMessageId || m.content));
      setError(err.message || "Failed to get a response.");
      toast.error("Chat error", err.message || "Something went wrong.");
    } finally {
      setStreaming(false);
      abortControllerRef.current = null;
    }
  };

  const cancelStream = () => {
    abortControllerRef.current?.abort();
    setStreaming(false);
  };

  const updateSessionSettings = async (sessionId: string, settings: { sourceOnly?: boolean }) => {
    try {
      const response = await api.patch(`/chat/${sessionId}`, settings);
      setSessions(useChatStore.getState().sessions.map((s) =>
        s.id === sessionId ? { ...s, ...response.data.session } : s
      ));
    } catch (err) {
      if (!isEmailUnverified(err)) toast.error("Error", "Failed to update session settings.");
    }
  };

  const submitMessageFeedback = async (messageId: string, isPositive: boolean, comment?: string) => {
    if (!activeSessionId) return;
    try {
      await api.post(`/chat/${activeSessionId}/messages/${messageId}/feedback`, { isPositive, comment });
      toast.success(isPositive ? "Helpful" : "Feedback recorded", "Thank you for helping improve DocWise.");
    } catch (err) {
      console.error("Failed to submit feedback", err);
    }
  };

  return {
    sessions,
    activeSessionId,
    setActiveSessionId: setActiveSession,
    messages,
    isLoading,
    isStreaming,
    error,
    fetchSessions,
    fetchSessionMessages,
    createSession,
    deleteSession,
    renameSession,
    updateSessionDocuments,
    updateSessionSettings,
    sendMessage,
    submitMessageFeedback,
    cancelStream,
    setActiveSession,
    clearMessages,
  };
}
