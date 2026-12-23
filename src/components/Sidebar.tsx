import { useMemo, useState, useRef, useEffect, type KeyboardEvent } from 'react';
import {
  Check,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { Conversation } from '../types/nova';
import { NovaLogo } from './NovaLogo';
import { getModeDefinition } from '../config/modes';
import { groupConversationsByDate } from '../utils/chatHelpers';

interface SidebarProps {
  conversations: Conversation[];
  activeId: string | null;
  isOpen: boolean;
  onCloseMobile: () => void;
  onCollapseDesktop: () => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenSettings: () => void;
}

export function Sidebar({
  conversations,
  activeId,
  isOpen,
  onCloseMobile,
  onCollapseDesktop,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onOpenSettings,
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.content.toLowerCase().includes(q))
    );
  }, [conversations, search]);

  const groups = useMemo(() => groupConversationsByDate(filtered), [filtered]);

  const startEditing = (conv: Conversation) => {
    setEditingId(conv.id);
    setDraftTitle(conv.title);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameConversation(editingId, trimmed);
    }
    setEditingId(null);
    setDraftTitle('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraftTitle('');
  };

  const handleEditKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  };

  const sidebarContent = (
    <aside
      aria-label="Conversation history"
      className="flex h-full w-[272px] flex-col border-r border-slate-200/80 dark:border-white/[0.07] bg-white/85 dark:bg-[#090B11]/92 backdrop-blur-2xl"
    >
      {/* Top logo & collapse */}
      <div className="flex items-center justify-between gap-2 px-4 h-16 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 rounded-lg"
          aria-label="NOVA AI Home"
        >
          <NovaLogo />
        </button>

        <button
          type="button"
          onClick={onCollapseDesktop}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* New Chat button */}
      <div className="px-3.5 pb-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-sm font-medium border border-slate-200 dark:border-white/[0.12] bg-slate-900 text-white dark:bg-white/[0.08] dark:text-white hover:bg-slate-800 dark:hover:bg-white/[0.13] hover:border-blue-400/40 dark:hover:border-blue-400/40 transition-all cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4 text-blue-400" />
          <span>New chat</span>
        </button>
      </div>

      {/* Search */}
      <div className="px-3.5 pb-3 shrink-0">
        <div className="relative flex items-center">
          <Search className="absolute left-3 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
          <input
            id="nova-search-chats"
            type="text"
            aria-label="Search conversations"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations…"
            className="w-full h-9 pl-8.5 pr-7 rounded-xl text-[13px] bg-slate-100/90 dark:bg-white/[0.04] border border-transparent focus:border-blue-500/40 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Conversation list */}
      <nav className="flex-1 overflow-y-auto nova-scroll px-2.5 pb-3">
        {groups.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {search.trim()
                ? 'No conversations match your search.'
                : 'Your conversations will appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.label}>
                <h2 className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-500 tracking-wide">
                  {group.label}
                </h2>
                <ul className="space-y-0.5">
                  {group.items.map((conv) => {
                    const isActive = conv.id === activeId;
                    const isEditing = conv.id === editingId;
                    const modeDef = getModeDefinition(conv.mode);

                    return (
                      <li key={conv.id} className="group relative">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-white/[0.08]">
                            <input
                              ref={editInputRef}
                              type="text"
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={handleEditKey}
                              onBlur={commitEdit}
                              aria-label="Conversation title"
                              className="flex-1 min-w-0 bg-transparent text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                commitEdit();
                              }}
                              aria-label="Save title"
                              className="p-1 rounded-md text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div
                            className={`flex items-center gap-1 rounded-xl transition-colors ${
                              isActive
                                ? 'bg-slate-200/75 dark:bg-white/[0.09] text-slate-900 dark:text-white'
                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100/90 dark:hover:bg-white/[0.045]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                onSelectConversation(conv.id);
                                onCloseMobile();
                              }}
                              className="flex-1 min-w-0 text-left px-2.5 py-2 cursor-pointer"
                            >
                              <p className="text-[13px] font-medium truncate">
                                {conv.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-500 truncate mt-0.5">
                                {modeDef.shortLabel}
                                <span aria-hidden="true" className="mx-1.5">·</span>
                                <span className="tabular-nums">
                                  {conv.messages.length} msg
                                </span>
                              </p>
                            </button>

                            <div className="flex items-center gap-0.5 pr-1.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 lg:focus-within:opacity-100 transition-opacity shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  startEditing(conv);
                                }}
                                aria-label={`Rename ${conv.title}`}
                                title="Rename"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-300/50 dark:hover:bg-white/10 transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteConversation(conv.id);
                                }}
                                aria-label={`Delete ${conv.title}`}
                                title="Delete"
                                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}
      </nav>

      {/* Bottom Settings action */}
      <div className="p-3 border-t border-slate-200/80 dark:border-white/[0.07] shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <Settings className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          <span>Settings</span>
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div
        className={`hidden lg:block h-full shrink-0 transition-all duration-250 ease-out overflow-hidden ${
          isOpen ? 'w-[272px]' : 'w-0'
        }`}
      >
        {sidebarContent}
      </div>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-2xl">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
