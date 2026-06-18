import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Conversation, Memory } from './types';
import { api, ApiError } from './api/client';
import { ConversationView } from './components/ConversationView';
import { MemoryInbox } from './components/MemoryInbox';
import { MemoryProfile } from './components/MemoryProfile';
import { DebugPanel } from './components/DebugPanel';

type Tab = 'conversations' | 'review' | 'profile' | 'debug';

const PAGE_COPY: Record<Tab, { title: string; blurb: string }> = {
  conversations: {
    title: 'Conversations',
    blurb: 'Talk to the assistant as the end user. Each message runs extraction, retrieval, and a personalized reply.',
  },
  review: {
    title: 'Review queue',
    blurb: 'Every extracted memory waits here for a human decision. Nothing is used in a response until it is approved.',
  },
  profile: {
    title: 'Memory profile',
    blurb: 'The user’s approved memories — the durable profile retrieval draws from. Edit, archive, or delete with a full audit trail.',
  },
  debug: {
    title: 'Debug',
    blurb: 'Inspect what the retrieval engine considered versus what it injected for the latest response.',
  },
};

export default function App() {
  const [tab, setTab] = useState<Tab>('conversations');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [memories, setMemories] = useState<Memory[]>([]);
  const [selectedConv, setSelectedConv] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [convs, mems] = await Promise.all([
        api.listConversations(),
        api.listMemories(),
      ]);
      setConversations(convs);
      setMemories(mems);
      setLoadError(null);
      setSelectedConv((cur) => cur ?? convs[0]?.id ?? null);
    } catch (e) {
      const msg =
        e instanceof ApiError
          ? e.message
          : 'Could not reach the API. Is the server running on :4000? (npm start in /server)';
      setLoadError(msg);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const candidates = useMemo(() => memories.filter((m) => m.status === 'candidate'), [memories]);
  const approved = useMemo(() => memories.filter((m) => m.status === 'approved'), [memories]);
  const archived = useMemo(() => memories.filter((m) => m.status === 'archived'), [memories]);
  const userId = approved[0]?.user_id ?? candidates[0]?.user_id ?? memories[0]?.user_id ?? null;

  async function newConversation() {
    const title = `Conversation ${new Date().toLocaleTimeString()}`;
    const conv = await api.createConversation(title);
    await refresh();
    setSelectedConv(conv.id);
    setTab('conversations');
  }

  const copy = PAGE_COPY[tab];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="dot" />
          <div>
            <h1>Memory Console</h1>
            <div className="sub">agent-memory-engine</div>
          </div>
        </div>

        <NavItem label="Conversations" active={tab === 'conversations'} onClick={() => setTab('conversations')} />
        <NavItem label="Review queue" active={tab === 'review'} count={candidates.length} onClick={() => setTab('review')} />
        <NavItem label="Memory profile" active={tab === 'profile'} count={approved.length} onClick={() => setTab('profile')} />
        <NavItem label="Debug" active={tab === 'debug'} onClick={() => setTab('debug')} />

        <div className="sidebar-foot">
          human-in-the-loop memory.<br />candidates → approved → used.
        </div>
      </aside>

      <main className="main">
        <div className="page-head">
          <h2>{copy.title}</h2>
          <p>{copy.blurb}</p>
        </div>

        {loadError && <div className="banner error">{loadError}</div>}

        {tab === 'conversations' && (
          <ConversationView
            conversations={conversations}
            selectedId={selectedConv}
            onSelect={setSelectedConv}
            onNewConversation={newConversation}
            onTurn={refresh}
          />
        )}
        {tab === 'review' && <MemoryInbox candidates={candidates} onChanged={refresh} />}
        {tab === 'profile' && (
          <MemoryProfile approved={approved} archived={archived} userId={userId} onChanged={refresh} />
        )}
        {tab === 'debug' && (
          <DebugPanel conversations={conversations} selectedId={selectedConv} onSelect={setSelectedConv} />
        )}
      </main>
    </div>
  );
}

function NavItem({
  label,
  active,
  count,
  onClick,
}: {
  label: string;
  active: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} onClick={onClick}>
      <span>{label}</span>
      {count !== undefined && count > 0 && <span className="count">{count}</span>}
    </button>
  );
}
