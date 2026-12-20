"use client";
import { choiceCaption } from "@/src/lib/graph/productChoices";
import styles from "./ShoppingChat.module.css";
import { CheckoutCard } from "./CheckoutCard";
import {
  SharePreview,
  CartPreview,
  ChatChoices,
  type Panel,
} from "../Shopping";

import {
  ActionIcon,
  Box,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Text,
  Title,
  Flex,
} from "@mantine/core";

import {
  ArrowDownIcon,
  UserPlusIcon,
  SignOutIcon,
  PencilSimpleIcon,
  InfoIcon,
  EnvelopeSimpleIcon,
  CheckCircleIcon,
} from "@phosphor-icons/react";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getPusherClient } from "@/src/lib/pusher/client";

import { MessageComposer } from "./MessageComposer";

import { NomiResponse } from "./NomiResponse/NomiResponse";

import { ProcessingIndicator } from "./NomiResponse/ProcessingIndicator";

import type { BuddyConfig } from "@/src/lib/buddy/buddy-schema";

import {
  getAIResponseStream,
  getMessages,
  getGroupMembers,
} from "@/src/apis/api";

import type { AuthUser, ChatMessage } from "@/src/types/types";

import type {
  AssistantStreamEvent,
  ChatStreamEvent,
  StreamingChatMessage,
} from "@/src/types/chatStream";

import { getApiError } from "@/src/lib/api/get-api-error";

import { notify } from "@/src/lib/notifications/notifications";

import { useGroupStore } from "@/src/store/useGroupStore";

import { BACKGROUND, BORDER, GREEN, MUTED, TEXT } from "@/src/utils/constants";

import { BuddyUserAvatar } from "../Buddy/BuddyUserAvatar";

import { NomiAvatar } from "../Nomi/NomiAvatar";

// =====================================================
// CONSTANTS
// =====================================================

const MESSAGE_POLL_INTERVAL = 3000;

const STREAM_CLEANUP_INTERVAL = 15000;

const STREAM_TIMEOUT = 120000;

const SCROLL_THRESHOLD = 24;

// =====================================================
// TYPES
// =====================================================

interface DashboardChatProps {
  openShopping: (panel: Panel) => void;
  user: AuthUser;
  buddyConfig?: BuddyConfig | null;
}

interface ChatConversationProps extends DashboardChatProps {
  threadId: string | null;
  groupId: number | null;
  groupName?: string;
}

type BuddyGroupMember = {
  user_id: number;
  name: string;
  email: string;
  buddy_config?: BuddyConfig | null;
};

type StreamChunkBuffer = {
  chunks: Map<number, string>;
  content: string;
  lastSequence: number;
};

// =====================================================
// MESSAGE HELPERS
// =====================================================

function getTimestamp(message: ChatMessage): string {
  if (!message.created_at) {
    return "";
  }

  const date = new Date(message.created_at);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function compareMessages(a: ChatMessage, b: ChatMessage): number {
  const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;

  const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;

  if (timeA !== timeB) {
    return timeA - timeB;
  }

  const idA = Number(a.id);

  const idB = Number(b.id);

  if (Number.isFinite(idA) && Number.isFinite(idB)) {
    return idA - idB;
  }

  return String(a.id).localeCompare(String(b.id));
}

function getMessageStreamId(message: ChatMessage): string | null {
  const streamId = message.metadata?.stream_id;

  return typeof streamId === "string" ? streamId : null;
}

function normalizeMessage(
  data: unknown,
  fallbackThreadId?: string,
): ChatMessage | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const message = data as Record<string, unknown>;

  if (message.id == null) {
    return null;
  }

  const role = message.role ?? "user";

  if (role !== "user" && role !== "assistant" && role !== "system") {
    return null;
  }

  return {
    id: String(message.id),

    thread_id: String(
      message.thread_id ?? message.threadId ?? fallbackThreadId ?? "",
    ),

    role,

    content: String(message.content ?? ""),

    sender_id: String(
      message.sender_id ??
        message.senderId ??
        message.user_id ??
        message.userId ??
        "",
    ),

    created_at: (message.created_at ??
      message.createdAt) as ChatMessage["created_at"],

    metadata: (message.metadata ?? null) as ChatMessage["metadata"],
  };
}

function mergeMessages(
  previous: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();

  for (const message of previous) {
    byId.set(String(message.id), message);
  }

  for (const message of incoming) {
    const id = String(message.id);

    const existing = byId.get(id);

    byId.set(id, {
      ...existing,
      ...message,

      metadata: message.metadata ?? existing?.metadata ?? null,
    });
  }

  return [...byId.values()].sort(compareMessages);
}

// =====================================================
// SYSTEM MESSAGE ICONS
// =====================================================

function getSystemEventIcon(message: ChatMessage) {
  switch (message.metadata?.event_type) {
    case "member_added":
    case "household_member_added":
      return UserPlusIcon;

    case "member_invited":
    case "household_member_invited":
      return EnvelopeSimpleIcon;

    case "invitation_accepted":
    case "household_invitation_accepted":
      return CheckCircleIcon;

    case "member_left":
    case "household_member_left":
      return SignOutIcon;

    case "group_renamed":
      return PencilSimpleIcon;

    default:
      return InfoIcon;
  }
}

// =====================================================
// SUGGESTIONS
// =====================================================

// DASHBOARD CHAT
// =====================================================

export function DashboardChat({
  user,
  buddyConfig,
  openShopping,
}: DashboardChatProps) {
  const groups = useGroupStore((state) => state.groups);

  const activeGroupId = useGroupStore((state) => state.activeGroupId);

  const activeGroup =
    groups.find((group) => group.id === activeGroupId) ?? null;

  const threadId = activeGroup ? `group_${activeGroup.id}` : null;

  // Remount the conversation when switching groups.
  //
  // This prevents messages, pending requests and
  // streaming state from leaking between groups.

  return (
    <ChatConversation
      openShopping={openShopping}
      key={threadId ?? "no-group"}
      user={user}
      buddyConfig={buddyConfig}
      threadId={threadId}
      groupId={activeGroup?.id ?? null}
      groupName={activeGroup?.name}
    />
  );
}

// =====================================================
// GROUP-SPECIFIC CHAT CONVERSATION
// =====================================================

function ChatConversation({
  openShopping,
  user,
  buddyConfig,
  threadId,
  groupId,
  groupName,
}: ChatConversationProps) {
  // ===================================================
  // STATE
  // ===================================================

  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [members, setMembers] = useState<BuddyGroupMember[]>([]);
  const [reply, setReply] = useState<ChatMessage>();

  const [loading, setLoading] = useState(false);

  const [loadingMessages, setLoadingMessages] = useState(true);

  const [liveIds, setLiveIds] = useState<Set<string>>(() => new Set());
  const [streamingMessages, setStreamingMessages] = useState<
    Record<string, StreamingChatMessage>
  >({});

  const [responseReceived, setResponseReceived] = useState(false);

  // ===================================================
  // REFS
  // ===================================================

  const viewportRef = useRef<HTMLDivElement>(null);

  const sendingRef = useRef(false);

  const mountedRef = useRef(true);

  const stickToBottomRef = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const completedStreamsRef = useRef(new Set<string>());

  // Tracks individual stream chunks.
  //
  // HTTP and Pusher can deliver the same chunk.
  // Sequence numbers prevent duplicate text.

  const streamChunksRef = useRef(new Map<string, StreamChunkBuffer>());

  // Tracks when streams last received an update.

  const streamActivityRef = useRef(new Map<string, number>());

  // Identifies the currently submitted user message.
  //
  // Other household members may be interacting
  // with Nomi at the same time.

  const currentUserMessageIdRef = useRef<string | null>(null);

  const senderId = String(user.id);

  // ===================================================
  // COMPONENT LIFECYCLE
  // ===================================================

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // ===================================================
  // SMART AUTO SCROLL
  // ===================================================

  const scrollToBottom = useCallback(() => {
    const viewport = viewportRef.current;

    if (!viewport || !stickToBottomRef.current) {
      return;
    }

    viewport.scrollTo({
      top: viewport.scrollHeight,
      behavior: "auto",
    });
  }, []);

  const handleScrollPositionChange = useCallback(
    ({ y }: { x: number; y: number }) => {
      const viewport = viewportRef.current;

      if (!viewport) {
        return;
      }

      const distanceFromBottom =
        viewport.scrollHeight - viewport.clientHeight - y;

      stickToBottomRef.current = distanceFromBottom < SCROLL_THRESHOLD;
      setShowJump(!stickToBottomRef.current);
    },
    [],
  );

  useEffect(() => {
    scrollToBottom();
  }, [messages, streamingMessages, loading, loadingMessages, scrollToBottom]);

  // ===================================================
  // STREAM HELPERS
  // ===================================================

  const removeStream = useCallback((streamId: string) => {
    streamChunksRef.current.delete(streamId);

    streamActivityRef.current.delete(streamId);

    setStreamingMessages((previous) => {
      if (!previous[streamId]) {
        return previous;
      }

      const next = { ...previous };

      delete next[streamId];

      return next;
    });
  }, []);

  const markStreamCompleted = useCallback(
    (streamId: string) => {
      completedStreamsRef.current.add(streamId);

      removeStream(streamId);
    },
    [removeStream],
  );

  // ===================================================
  // CHECK WHETHER STREAM BELONGS TO CURRENT REQUEST
  // ===================================================

  const isCurrentRequestStream = useCallback((event: AssistantStreamEvent) => {
    const currentMessageId = currentUserMessageIdRef.current;

    if (currentMessageId == null || event.userMessageId == null) {
      return false;
    }

    return String(event.userMessageId) === currentMessageId;
  }, []);

  // ===================================================
  // RECEIVE PERSISTED MESSAGES
  // ===================================================

  const receivePersistedMessage = useCallback(
    (data: unknown) => {
      if (!mountedRef.current || !threadId) {
        return;
      }

      const incoming = normalizeMessage(data);

      if (!incoming) {
        return;
      }

      if (incoming.thread_id !== threadId) {
        return;
      }

      const streamId = getMessageStreamId(incoming);

      if (incoming.role === "assistant" && streamId) {
        setLiveIds((ids) =>
          ids.has(streamId) ? ids : new Set([...ids, streamId].slice(-40)),
        );
        markStreamCompleted(streamId);
      }

      if (
        incoming.role === "assistant" &&
        incoming.metadata?.reply_to_message_id != null &&
        String(incoming.metadata.reply_to_message_id) ===
          currentUserMessageIdRef.current
      ) {
        setResponseReceived(true);
      }

      setMessages((previous) => mergeMessages(previous, [incoming]));
    },
    [threadId, markStreamCompleted],
  );

  // ===================================================
  // MERGE FETCHED MESSAGE HISTORY
  // ===================================================

  const mergeFetchedMessages = useCallback(
    (incomingMessages: ChatMessage[]) => {
      if (!mountedRef.current || !threadId) {
        return;
      }

      const normalizedMessages = incomingMessages
        .map((message) => normalizeMessage(message, threadId))
        .filter(
          (message): message is ChatMessage =>
            message !== null && message.thread_id === threadId,
        );

      for (const message of normalizedMessages) {
        if (message.role !== "assistant") {
          continue;
        }

        const streamId = getMessageStreamId(message);

        if (streamId) {
          markStreamCompleted(streamId);
        }

        if (
          message.metadata?.reply_to_message_id != null &&
          String(message.metadata.reply_to_message_id) ===
            currentUserMessageIdRef.current
        ) {
          setResponseReceived(true);
        }
      }

      setMessages((previous) => mergeMessages(previous, normalizedMessages));
    },
    [threadId, markStreamCompleted],
  );

  // ===================================================
  // REFRESH PERSISTED MESSAGES
  // ===================================================

  const refreshMessages = useCallback(async () => {
    if (!threadId) {
      return;
    }

    try {
      const latest = await getMessages(threadId);

      if (!mountedRef.current) {
        return;
      }

      mergeFetchedMessages(latest);
    } catch (error) {
      console.error("Unable to refresh group messages:", error);
    }
  }, [threadId, mergeFetchedMessages]);

  // ===================================================
  // ASSISTANT STREAM START
  // ===================================================

  const receiveStreamStart = useCallback(
    (event: AssistantStreamEvent) => {
      if (
        !mountedRef.current ||
        !threadId ||
        !event.streamId ||
        event.threadId !== threadId ||
        completedStreamsRef.current.has(event.streamId)
      ) {
        return;
      }

      if (isCurrentRequestStream(event)) {
        setResponseReceived(true);
      }

      streamActivityRef.current.set(event.streamId, Date.now());

      setStreamingMessages((previous) => {
        // A chunk may arrive before the start
        // event. Never overwrite existing content.

        if (previous[event.streamId]) {
          return previous;
        }

        return {
          ...previous,

          [event.streamId]: {
            streamId: event.streamId,

            threadId: event.threadId,

            content: "",

            createdAt: event.createdAt ?? new Date().toISOString(),

            sequence: 0,

            updatedAt: Date.now(),
          },
        };
      });
    },
    [threadId, isCurrentRequestStream],
  );

  // ===================================================
  // ASSISTANT STREAM CHUNK
  // ===================================================

  const receiveStreamChunk = useCallback(
    (event: AssistantStreamEvent) => {
      if (
        !mountedRef.current ||
        !threadId ||
        !event.streamId ||
        event.threadId !== threadId ||
        typeof event.content !== "string" ||
        typeof event.sequence !== "number" ||
        !Number.isSafeInteger(event.sequence) ||
        event.sequence < 1 ||
        completedStreamsRef.current.has(event.streamId)
      ) {
        return;
      }

      const streamId = event.streamId;

      const sequence = event.sequence;

      let buffer = streamChunksRef.current.get(streamId);

      if (!buffer) {
        buffer = {
          chunks: new Map<number, string>(),
          content: "",
          lastSequence: 0,
        };

        streamChunksRef.current.set(streamId, buffer);
      }

      // Ignore chunks that were already consumed.

      if (sequence <= buffer.lastSequence) {
        return;
      }

      // Ignore duplicate chunks received through
      // both HTTP streaming and Pusher.

      if (buffer.chunks.has(sequence)) {
        return;
      }

      buffer.chunks.set(sequence, event.content);

      streamActivityRef.current.set(streamId, Date.now());

      // Consume consecutive chunks only.
      //
      // Example:
      //
      // Received: 1, 3, 2
      //
      // Render 1 immediately.
      // Hold 3 until 2 arrives.
      // Then render 2 and 3 together.

      while (buffer.chunks.has(buffer.lastSequence + 1)) {
        const nextSequence = buffer.lastSequence + 1;

        const nextChunk = buffer.chunks.get(nextSequence) ?? "";

        buffer.content += nextChunk;

        buffer.lastSequence = nextSequence;

        // Release consumed chunk memory.

        buffer.chunks.delete(nextSequence);
      }

      const content = buffer.content;

      const lastSequence = buffer.lastSequence;

      if (isCurrentRequestStream(event)) {
        setResponseReceived(true);
      }

      setStreamingMessages((previous) => {
        const existing = previous[streamId];

        return {
          ...previous,

          [streamId]: {
            streamId,

            threadId: event.threadId,

            content,

            sequence: lastSequence,

            createdAt:
              existing?.createdAt ??
              event.createdAt ??
              new Date().toISOString(),

            updatedAt: Date.now(),
          },
        };
      });
    },
    [threadId, isCurrentRequestStream],
  );

  // ===================================================
  // ASSISTANT STREAM END
  // ===================================================

  const receiveStreamEnd = useCallback(
    (event: AssistantStreamEvent) => {
      if (
        !mountedRef.current ||
        !threadId ||
        !event.streamId ||
        event.threadId !== threadId
      ) {
        return;
      }

      if (isCurrentRequestStream(event)) {
        setResponseReceived(true);
      }

      if (completedStreamsRef.current.has(event.streamId)) {
        return;
      }

      // Do not immediately remove the temporary
      // message.
      //
      // Wait until the persisted database message
      // arrives through HTTP, Pusher or polling.
      //
      // This prevents the response from
      // disappearing and reappearing.

      streamActivityRef.current.set(event.streamId, Date.now());

      // Recover the final persisted message if
      // its new-message event was missed.

      void refreshMessages();
    },
    [threadId, isCurrentRequestStream, refreshMessages],
  );

  // ===================================================
  // ASSISTANT STREAM ERROR
  // ===================================================

  const receiveStreamError = useCallback(
    (event: AssistantStreamEvent) => {
      if (
        !mountedRef.current ||
        !threadId ||
        !event.streamId ||
        event.threadId !== threadId
      ) {
        return;
      }

      if (isCurrentRequestStream(event)) {
        setResponseReceived(true);
      }

      markStreamCompleted(event.streamId);

      console.error("Nomi response stream interrupted:", event.streamId);

      // An operation may already have completed
      // even if response streaming was interrupted.

      void refreshMessages();
    },
    [threadId, isCurrentRequestStream, markStreamCompleted, refreshMessages],
  );

  // ===================================================
  // SHARED STREAM EVENT HANDLER
  // ===================================================

  const receiveAssistantEvent = useCallback(
    (event: AssistantStreamEvent) => {
      switch (event.type) {
        case "start":
          receiveStreamStart(event);
          break;

        case "chunk":
          receiveStreamChunk(event);
          break;

        case "end":
          receiveStreamEnd(event);
          break;

        case "error":
          receiveStreamError(event);
          break;
      }
    },
    [
      receiveStreamStart,
      receiveStreamChunk,
      receiveStreamEnd,
      receiveStreamError,
    ],
  );

  // ===================================================
  // LOAD GROUP MEMBERS AND BUDDY CONFIGURATIONS
  // ===================================================

  useEffect(() => {
    if (groupId == null) {
      setMembers([]);

      return;
    }

    let active = true;

    const refreshMembers = async () => {
      try {
        const result = await getGroupMembers(groupId);

        if (active) {
          setMembers(result as BuddyGroupMember[]);
        }
      } catch (error) {
        console.error("Unable to load group member Buddies:", error);
      }
    };

    void refreshMembers();

    const onMembershipChange = () => {
      void refreshMembers();
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshMembers();
      }
    };

    window.addEventListener("nomi:memberships-changed", onMembershipChange);

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;

      window.removeEventListener(
        "nomi:memberships-changed",
        onMembershipChange,
      );

      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [groupId]);

  // ===================================================
  // LOAD GROUP MESSAGES
  // ===================================================

  useEffect(() => {
    if (!threadId) {
      setMessages([]);

      setLoadingMessages(false);

      return;
    }

    let active = true;

    const currentThreadId = threadId;

    async function loadMessages() {
      setLoadingMessages(true);

      try {
        const fetched = await getMessages(currentThreadId);

        if (!active) {
          return;
        }

        // Preserve real-time messages received
        // while the history request was loading.

        mergeFetchedMessages(fetched);
      } catch (error) {
        if (active) {
          notify.error({
            title: "Unable to load messages",

            message: getApiError(error).message,
          });
        }
      } finally {
        if (active) {
          setLoadingMessages(false);
        }
      }
    }

    void loadMessages();

    return () => {
      active = false;
    };
  }, [threadId, mergeFetchedMessages]);

  // ===================================================
  // PUSHER REAL-TIME MESSAGES AND STREAMING
  // ===================================================

  useEffect(() => {
    if (!threadId) {
      return;
    }

    let active = true;

    let pusher: ReturnType<typeof getPusherClient>;

    try {
      pusher = getPusherClient();
    } catch (error) {
      console.error("Unable to initialize Pusher:", error);

      return;
    }

    const channelName = `private-household-${threadId}`;

    const channel = pusher.subscribe(channelName);

    // =========================================
    // PERSISTED MESSAGE
    // =========================================

    const onNewMessage = (data: unknown) => {
      if (!active) {
        return;
      }

      receivePersistedMessage(data);
    };

    // =========================================
    // STREAM START
    // =========================================

    const onStreamStart = (data: AssistantStreamEvent) => {
      if (!active || !data) {
        return;
      }

      receiveAssistantEvent({
        ...data,
        type: "start",
      });
    };

    // =========================================
    // STREAM CHUNK
    // =========================================

    const onStreamChunk = (data: AssistantStreamEvent) => {
      if (!active || !data) {
        return;
      }

      receiveAssistantEvent({
        ...data,
        type: "chunk",
      });
    };

    // =========================================
    // STREAM END
    // =========================================

    const onStreamEnd = (data: AssistantStreamEvent) => {
      if (!active || !data) {
        return;
      }

      receiveAssistantEvent({
        ...data,
        type: "end",
      });
    };

    // =========================================
    // STREAM ERROR
    // =========================================

    const onStreamError = (data: AssistantStreamEvent) => {
      if (!active || !data) {
        return;
      }

      receiveAssistantEvent({
        ...data,
        type: "error",
      });
    };

    // =========================================
    // SUBSCRIPTION SUCCESS
    // =========================================

    const onSubscriptionSucceeded = () => {
      if (!active) {
        return;
      }

      // Recover messages that may have arrived
      // before the subscription was established.

      void refreshMessages();
    };

    // =========================================
    // SUBSCRIPTION ERROR
    // =========================================

    const onSubscriptionError = (error: unknown) => {
      console.error("Pusher subscription failed:", error);
    };

    // =========================================
    // BIND EVENTS
    // =========================================

    channel.bind("new-message", onNewMessage);

    channel.bind("assistant-stream-start", onStreamStart);

    channel.bind("assistant-stream-chunk", onStreamChunk);

    channel.bind("assistant-stream-end", onStreamEnd);

    channel.bind("assistant-stream-error", onStreamError);

    channel.bind("pusher:subscription_succeeded", onSubscriptionSucceeded);

    channel.bind("pusher:subscription_error", onSubscriptionError);

    // =========================================
    // CLEANUP
    // =========================================

    return () => {
      active = false;

      channel.unbind("new-message", onNewMessage);

      channel.unbind("assistant-stream-start", onStreamStart);

      channel.unbind("assistant-stream-chunk", onStreamChunk);

      channel.unbind("assistant-stream-end", onStreamEnd);

      channel.unbind("assistant-stream-error", onStreamError);

      channel.unbind("pusher:subscription_succeeded", onSubscriptionSucceeded);

      channel.unbind("pusher:subscription_error", onSubscriptionError);

      pusher.unsubscribe(channelName);

      // Do not disconnect the shared Pusher
      // client. Other dashboard components
      // may still be using it.
    };
  }, [
    threadId,
    receivePersistedMessage,
    receiveAssistantEvent,
    refreshMessages,
  ]);

  // ===================================================
  // REMOVE ABANDONED STREAMS
  // ===================================================

  useEffect(() => {
    const interval = window.setInterval(() => {
      const now = Date.now();

      const expiredStreams: string[] = [];

      for (const [streamId, updatedAt] of streamActivityRef.current.entries()) {
        if (now - updatedAt > STREAM_TIMEOUT) {
          expiredStreams.push(streamId);
        }
      }

      if (!expiredStreams.length) {
        return;
      }

      for (const streamId of expiredStreams) {
        markStreamCompleted(streamId);
      }

      // Recover any final messages that were
      // persisted after the stream stopped.

      void refreshMessages();
    }, STREAM_CLEANUP_INTERVAL);

    return () => {
      window.clearInterval(interval);
    };
  }, [markStreamCompleted, refreshMessages]);

  // ===================================================
  // CROSS-BROWSER SYNC FALLBACK
  // ===================================================

  useEffect(() => {
    if (!threadId) {
      return;
    }

    let active = true;

    let refreshing = false;

    const refresh = async () => {
      if (!active || refreshing) {
        return;
      }

      refreshing = true;

      try {
        await refreshMessages();
      } finally {
        refreshing = false;
      }
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, MESSAGE_POLL_INTERVAL);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };

    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;

      window.clearInterval(interval);

      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [threadId, refreshMessages]);

  // ===================================================
  // SEND MESSAGE
  // ===================================================

  const handleSend = useCallback(
    async (value: string, replyToId?: string) => {
      const text = value.trim();

      if (!text || !threadId || sendingRef.current || loadingMessages) {
        return;
      }

      sendingRef.current = true;

      stickToBottomRef.current = true;

      currentUserMessageIdRef.current = null;

      setLoading(true);

      setResponseReceived(false);

      const sentThreadId = threadId;

      // =======================================
      // HTTP STREAM EVENT HANDLER
      // =======================================

      const onEvent = (event: ChatStreamEvent) => {
        if (!mountedRef.current) {
          return;
        }

        switch (event.type) {
          // ===================================
          // REQUEST ACCEPTED
          // ===================================

          case "accepted": {
            break;
          }

          // ===================================
          // PERSISTED MESSAGE
          // ===================================

          case "message": {
            const incoming = normalizeMessage(event.message, sentThreadId);

            if (!incoming) {
              return;
            }

            if (incoming.thread_id !== sentThreadId) {
              return;
            }

            if (
              incoming.role === "user" &&
              String(incoming.sender_id) === senderId
            ) {
              currentUserMessageIdRef.current = String(incoming.id);
            }

            if (incoming.role === "assistant") {
              setResponseReceived(true);
            }

            receivePersistedMessage(incoming);

            break;
          }

          // ===================================
          // ASSISTANT STREAM EVENTS
          // ===================================

          case "start":
          case "chunk":
          case "end":
          case "error": {
            if (event.threadId !== sentThreadId) {
              return;
            }

            // HTTP events belong to the current
            // request, unlike shared Pusher events.

            setResponseReceived(true);

            receiveAssistantEvent(event);

            break;
          }

          // ===================================
          // HOUSEHOLD-ONLY MESSAGE
          // ===================================

          case "silent": {
            // Nomi intentionally does not respond.

            setResponseReceived(true);

            break;
          }

          // ===================================
          // REQUEST COMPLETED
          // ===================================

          case "done": {
            setResponseReceived(true);

            break;
          }

          // ===================================
          // REQUEST ERROR
          // ===================================

          case "request_error": {
            setResponseReceived(true);

            break;
          }
        }
      };

      try {
        // Real HTTP streaming.
        //
        // The callback is executed as each
        // NDJSON event arrives from the server.

        await getAIResponseStream(text, sentThreadId, onEvent, replyToId);

        if (!mountedRef.current) {
          return;
        }

        setResponseReceived(true);

        // Final synchronization ensures that
        // all persisted messages are available.

        await refreshMessages();
      } catch (error) {
        if (mountedRef.current) {
          setResponseReceived(true);

          notify.error({
            title: "Unable to complete response",

            message: getApiError(error).message,
          });

          // Do not automatically resend.
          //
          // Grocery operations may already
          // have succeeded on the server.

          void refreshMessages();
        }
      } finally {
        sendingRef.current = false;

        currentUserMessageIdRef.current = null;

        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [
      threadId,
      senderId,
      loadingMessages,
      receivePersistedMessage,
      receiveAssistantEvent,
      refreshMessages,
    ],
  );

  // ===================================================
  // BUILD VISIBLE MESSAGES
  // ===================================================

  const persistedStreamIds = useMemo(() => {
    return new Set(
      messages
        .filter((message) => message.role === "assistant")
        .map(getMessageStreamId)
        .filter((id): id is string => id !== null),
    );
  }, [messages]);

  const activeStreams = useMemo(() => {
    return Object.values(streamingMessages).filter(
      (stream) =>
        stream.threadId === threadId &&
        !persistedStreamIds.has(stream.streamId),
    );
  }, [streamingMessages, threadId, persistedStreamIds]);

  const visibleMessages = useMemo(() => {
    const temporaryMessages: ChatMessage[] = activeStreams.map((stream) => ({
      id: `stream-${stream.streamId}`,

      thread_id: stream.threadId,

      role: "assistant",

      sender_id: "assistant",

      content: stream.content,

      created_at: stream.createdAt,

      metadata: {
        stream_id: stream.streamId,
        is_streaming: true,
      },
    }));

    return [
      ...messages.filter(
        (message) =>
          message.role !== "assistant" || Boolean(message.content?.trim()),
      ),

      ...temporaryMessages,
    ].sort(compareMessages);
  }, [messages, activeStreams]);

  const hasHistory = visibleMessages.some((m) => m.role !== "system");
  const quickActions = (
    <nav aria-label="Shopping shortcuts" className={styles.actions}>
      {[
        { title: "Browse bread", icon: "🍞", run: () => handleSend("Bread") },
        { title: "Find butter", icon: "🧈", run: () => handleSend("Butter") },
        {
          title: "View group cart",
          icon: "🛒",
          run: () => openShopping("Cart"),
        },
      ].map((a) => (
        <button
          type="button"
          disabled={loading}
          key={a.title}
          onClick={a.run}
          className={styles.shortcut}
        >
          <span aria-hidden="true">{a.icon}</span>
          {a.title}
        </button>
      ))}
    </nav>
  );
  const showThinking = loading && !responseReceived;

  // ===================================================
  // RENDER
  // ===================================================

  return (
    <Box
      bg={BACKGROUND}
      style={{
        flex: 1,

        minHeight: 0,

        minWidth: 0,

        display: "flex",

        flexDirection: "column",

        overflow: "hidden",
      }}
    >
      {/* =====================================
          MESSAGE SCROLL AREA
          ===================================== */}

      <ScrollArea
        style={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
        }}
        viewportRef={viewportRef}
        onScrollPositionChange={handleScrollPositionChange}
        type="auto"
        px={{
          base: 14,
          sm: 28,
        }}
        py={{
          base: 18,
          sm: 24,
        }}
      >
        <Stack maw={900} mx="auto" gap={24} pb={20} miw={0}>
          {/* =================================
              LOADING CONVERSATION
              ================================= */}

          {loadingMessages && (
            <Text ta="center" c={MUTED} fz={13} py={20}>
              Loading conversation...
            </Text>
          )}

          {/* =================================
              NO GROUP SELECTED
              ================================= */}

          {!loadingMessages && !threadId && (
            <Stack align="center" gap={12} py={60}>
              <NomiAvatar size={56} />

              <Title order={3} c={TEXT} ta="center">
                Welcome to Nomi
              </Title>

              <Text c={MUTED} fz={14} ta="center" maw={340}>
                Select a group to start a conversation.
              </Text>
            </Stack>
          )}

          {/* =================================
              EMPTY CONVERSATION
              ================================= */}

          {/* =================================
              CHAT MESSAGES
              ================================= */}

          {visibleMessages.map((message) => {
            // ===============================
            // SYSTEM MESSAGES
            // ===============================

            if (message.role === "system") {
              const EventIcon = getSystemEventIcon(message);

              const timestamp = getTimestamp(message);

              return (
                <Group
                  key={`system-${message.id}`}
                  justify="center"
                  wrap="nowrap"
                >
                  <Paper
                    radius="xl"
                    px={14}
                    py={8}
                    bg="#E8EEE9"
                    style={{
                      maxWidth: "100%",

                      border: `1px solid ${BORDER}`,
                    }}
                  >
                    <Group gap={7} justify="center" wrap="nowrap">
                      <Box
                        style={{
                          flexShrink: 0,
                        }}
                      >
                        <EventIcon size={15} color={MUTED} weight="regular" />
                      </Box>

                      <Text
                        fz={12}
                        c={MUTED}
                        ta="center"
                        style={{
                          overflowWrap: "anywhere",
                        }}
                      >
                        {message.content}
                      </Text>

                      {timestamp && (
                        <Text
                          fz={10}
                          c={MUTED}
                          style={{
                            whiteSpace: "nowrap",

                            flexShrink: 0,
                          }}
                        >
                          {timestamp}
                        </Text>
                      )}
                    </Group>
                  </Paper>
                </Group>
              );
            }

            // ===============================
            // NORMAL CHAT MESSAGE
            // ===============================

            const isAssistant = message.role === "assistant";

            const choices = isAssistant
              ? message.metadata?.suggestions?.filter(
                  (c) =>
                    c.groupId === Number(groupId) &&
                    c.products.length &&
                    c.sourceMessageId != null &&
                    String(c.sourceMessageId) ===
                      String(message.metadata?.reply_to_message_id),
                )
              : undefined;
            const shareCard = isAssistant
              ? message.metadata?.shareCard
              : undefined;
            const cardOnly =
              (shareCard || message.metadata?.cartSnapshot) &&
              /^\$[\d,]+\.\d{2}$/.test(message.content);
            const caption = cardOnly
              ? ""
              : isAssistant
                ? choiceCaption(message.content, choices)
                : message.content;
            const isMine =
              !isAssistant && String(message.sender_id) === senderId;

            const isStreaming =
              isAssistant && message.metadata?.is_streaming === true;

            const member = members.find(
              (item) => String(item.user_id) === String(message.sender_id),
            );

            const senderName = isAssistant
              ? "Nomi"
              : isMine
                ? "You"
                : (member?.name ?? "Household member");

            const timestamp = getTimestamp(message);

            const streamId = getMessageStreamId(message);

            // CRITICAL:
            //
            // The streaming message and final
            // persisted message must use the
            // same React key.
            //
            // This allows NomiResponse to retain
            // its progressive rendering state.

            const messageKey = streamId
              ? `assistant-${streamId}`
              : `message-${message.id}`;

            return (
              <Flex
                key={messageKey}
                align={isAssistant ? "flex-start" : "flex-end"}
                justify={isMine ? "flex-end" : "flex-start"}
                wrap="nowrap"
                gap={{
                  base: 8,
                  sm: 12,
                }}
                style={{
                  minWidth: 0,
                  width: "100%",
                }}
              >
                {/* =========================
                    SENDER AVATAR
                    ========================= */}

                {!isMine && (
                  <Box
                    style={{
                      flexShrink: 0,
                    }}
                  >
                    {isAssistant ? (
                      <NomiAvatar size={34} />
                    ) : (
                      <BuddyUserAvatar
                        config={member?.buddy_config ?? null}
                        name={senderName}
                        size={34}
                      />
                    )}
                  </Box>
                )}

                {/* =========================
                    MESSAGE CONTENT
                    ========================= */}

                <Stack
                  gap={6}
                  style={{
                    flex: isAssistant ? 1 : undefined,

                    width: isAssistant ? "calc(100% - 46px)" : undefined,

                    maxWidth: isAssistant ? "100%" : "min(80%, 680px)",

                    minWidth: 0,

                    alignItems: isMine ? "flex-end" : "flex-start",
                  }}
                >
                  {message.metadata?.quote && (
                    <Box
                      p="xs"
                      style={{
                        borderLeft: "3px solid " + GREEN,
                        background: "#eff6f4",
                      }}
                    >
                      <Text size="xs" fw={700}>
                        {message.metadata.quote.author}
                      </Text>
                      <Text lineClamp={2} size="sm">
                        {message.metadata.quote.content}
                      </Text>
                    </Box>
                  )}
                  {!isStreaming && (
                    <button
                      type="button"
                      style={{
                        color: GREEN,
                        background: "transparent",
                        border: 0,
                        cursor: "pointer",
                        padding: 6,
                      }}
                      onClick={() => setReply(message)}
                    >
                      ↩ Reply
                    </button>
                  )}
                  {!isAssistant && (
                    <Text px={5} fz={12} fw={650} c={MUTED}>
                      {senderName}
                    </Text>
                  )}

                  {isAssistant ? (
                    <div
                      className={styles.nomiBubble}
                      data-choices={Boolean(
                        choices?.length ||
                        shareCard ||
                        message.metadata?.cartSnapshot,
                      )}
                    >
                      <Text fz={12} fw={700} c={GREEN} pr={32} mb={4}>
                        {senderName}
                      </Text>
                      {isStreaming && !message.content ? (
                        <ProcessingIndicator />
                      ) : caption ? (
                        <NomiResponse
                          content={caption}
                          streaming={isStreaming}
                          animate={!!streamId && liveIds.has(streamId)}
                          onUpdate={scrollToBottom}
                        />
                      ) : null}
                      {shareCard && (
                        <SharePreview
                          card={shareCard}
                          user={Number(user.id)}
                          openOrders={() => openShopping("Orders")}
                        />
                      )}
                      {message.metadata?.cartSnapshot && (
                        <CartPreview basket={message.metadata.cartSnapshot} />
                      )}
                      {groupId && choices && (
                        <ChatChoices
                          group={Number(groupId)}
                          user={Number(user.id)}
                          choices={choices}
                        />
                      )}
                    </div>
                  ) : (
                    /* =====================
                       HUMAN MESSAGE BUBBLE
                       ===================== */

                    <Paper
                      px={{
                        base: 13,
                        sm: 16,
                      }}
                      py={11}
                      radius="lg"
                      bg={isMine ? GREEN : "#E9EBE6"}
                      style={{
                        borderBottomRightRadius: isMine ? 5 : undefined,

                        borderBottomLeftRadius: !isMine ? 5 : undefined,

                        overflowWrap: "anywhere",

                        maxWidth: "100%",
                      }}
                    >
                      <Text
                        fz={14}
                        lh={1.65}
                        c={isMine ? "white" : TEXT}
                        style={{
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {message.content}
                      </Text>
                    </Paper>
                  )}

                  {/* Timestamp */}

                  {timestamp && !isStreaming && (
                    <Text fz={10} c={MUTED} px={isAssistant ? 0 : 5}>
                      {timestamp}
                    </Text>
                  )}
                </Stack>

                {/* =========================
                    CURRENT USER AVATAR
                    ========================= */}

                {isMine && (
                  <Box
                    style={{
                      flexShrink: 0,
                    }}
                  >
                    <BuddyUserAvatar
                      config={buddyConfig}
                      name={user.name}
                      size={34}
                    />
                  </Box>
                )}
              </Flex>
            );
          })}

          {/* =================================
              NOMI PROCESSING INDICATOR
              ================================= */}

          {!loadingMessages && threadId && !hasHistory && !loading && (
            <section className={styles.welcome}>
              <NomiAvatar size={54} />
              <h2>Hi {user.name.trim().split(" ")[0]}!</h2>
              <p>What would you like to do today?</p>
              {quickActions}
            </section>
          )}
          {groupId && !loadingMessages && (
            <CheckoutCard
              key={groupId}
              group={groupId}
              user={Number(user.id)}
              revision={visibleMessages.at(-1)?.id?.toString()}
              send={handleSend}
              disabled={loading}
              scroll={scrollToBottom}
              openCart={() => openShopping("Cart")}
            />
          )}
          {showThinking && (
            <Flex
              align="flex-start"
              gap={{
                base: 8,
                sm: 12,
              }}
              wrap="nowrap"
            >
              <Box
                style={{
                  flexShrink: 0,
                }}
              >
                <NomiAvatar size={34} />
              </Box>

              <div className={styles.nomiBubble}>
                <Text fz={12} fw={700} c={GREEN} mb={4}>
                  Nomi
                </Text>
                <ProcessingIndicator />
              </div>
            </Flex>
          )}
        </Stack>
      </ScrollArea>

      {/* =====================================
          MESSAGE COMPOSER
          ===================================== */}

      <Box
        px={{
          base: 14,
          sm: 28,
        }}
        pt={12}
        pb={{
          base: 12,
          sm: 16,
        }}
        bg={BACKGROUND}
        style={{
          flexShrink: 0,
        }}
      >
        <Box maw={900} mx="auto" pos="relative">
          {showJump && threadId && !loadingMessages && (
            <ActionIcon
              type="button"
              aria-label="Jump to latest message"
              title="Jump to latest message"
              variant="default"
              radius="xl"
              size={40}
              pos="absolute"
              bottom="calc(100% + 10px)"
              left="50%"
              style={{
                transform: "translateX(-50%)",
                zIndex: 2,
                boxShadow: "0 2px 8px rgba(24, 60, 44, 0.14)",
              }}
              onClick={() => {
                stickToBottomRef.current = true;
                setShowJump(false);
                scrollToBottom();
              }}
            >
              <ArrowDownIcon size={19} weight="bold" color={GREEN} />
            </ActionIcon>
          )}
          {reply && reply.thread_id === threadId && (
            <Box p="xs" bg="#eff6f4">
              <button onClick={() => setReply(undefined)}>Cancel reply</button>
              <Text lineClamp={2}>{reply.content}</Text>
            </Box>
          )}
          <MessageComposer
            key={threadId}
            names={["Nomi", ...members.map((m) => m.name)]}
            onSend={(value) => {
              setReply(undefined);
              return handleSend(
                value,
                reply && reply.thread_id === threadId
                  ? String(reply.id)
                  : undefined,
              );
            }}
            sending={loading}
            disabled={!threadId || loadingMessages}
            groupName={groupName}
          />

          <Text ta="center" mt={10} c={MUTED} fz={10}>
            Nomi can make mistakes. Review important details before placing
            orders.
          </Text>
        </Box>
      </Box>
    </Box>
  );
}
