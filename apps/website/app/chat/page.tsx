import type { Metadata } from "next";
import { ChatFriend } from "../../components/chat-friend";

export const metadata: Metadata = {
  title: "Chat in English",
  description:
    "Chat in English with a friendly AI friend at your level. Keep the conversation going, and see your mistakes corrected as you write.",
  alternates: { canonical: "/chat" },
};

/** Chatting (ADR 0046): chat with an AI friend; each message's real errors are marked under it. */
export default function ChatPage() {
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="font-sans text-sm font-semibold uppercase tracking-wide text-accent">Chat</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Chat with an AI friend</h1>
        <p className="max-w-2xl text-muted">
          Chat in English like you would with a friend. When a message has a mistake, you&apos;ll see it marked in red
          with the fix in green, and the chat goes on. Your chat stays on this device only.
        </p>
      </header>
      <ChatFriend />
    </div>
  );
}
