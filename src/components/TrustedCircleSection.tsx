import { useState, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  GripVertical,
  MessageCircle,
  MessageSquare,
  Plus,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import {
  buildBulkSmsHref,
  buildSmsHref,
  buildWhatsAppHref,
  sortTrustedContactsByPriority,
  type TrustedContact,
} from '../lib/offlineEmergency';

interface TrustedCircleEditorProps {
  contacts: TrustedContact[];
  onChange: (next: TrustedContact[]) => void;
}

const MAX_CONTACTS = 5;

function renumber(list: TrustedContact[]): TrustedContact[] {
  return list.map((c, idx) => ({ ...c, priority: idx + 1 }));
}

export function TrustedCircleEditor({ contacts, onChange }: TrustedCircleEditorProps) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [relationship, setRelationship] = useState('Family');
  const [formError, setFormError] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);

  const ordered = sortTrustedContactsByPriority(contacts);

  const handleAdd = () => {
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName || !cleanPhone) {
      setFormError('Enter both a name and phone number.');
      return;
    }
    if (ordered.length >= MAX_CONTACTS) {
      setFormError(`You can add up to ${MAX_CONTACTS} trusted contacts.`);
      return;
    }
    setFormError(null);
    const nextItem: TrustedContact = {
      id: `tc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      phone: cleanPhone,
      relationship: relationship.trim() || 'Trusted',
      priority: ordered.length + 1,
    };
    onChange(renumber([...ordered, nextItem]));
    setName('');
    setPhone('');
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= ordered.length) return;
    const copy = [...ordered];
    const [item] = copy.splice(index, 1);
    copy.splice(target, 0, item);
    onChange(renumber(copy));
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIndex === null || dragIndex === targetIdx) {
      setDragIndex(null);
      setDropTargetIndex(null);
      return;
    }
    const copy = [...ordered];
    const [moved] = copy.splice(dragIndex, 1);
    copy.splice(targetIdx, 0, moved);
    onChange(renumber(copy));
    setDragIndex(null);
    setDropTargetIndex(null);
  };

  const handleRemove = (id: string) => {
    onChange(renumber(ordered.filter((c) => c.id !== id)));
  };

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-emerald-500 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Trusted Safety Circle
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Drag contacts to set exact escalation order (1 → {Math.max(ordered.length, 3)})
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono tabular-nums font-semibold text-slate-500 dark:text-slate-400 shrink-0">
          {ordered.length}/{MAX_CONTACTS}
        </span>
      </div>

      {ordered.length > 0 && (
        <div className="space-y-1.5" role="list" aria-label="Priority ordered trusted contacts">
          {ordered.map((c, idx) => {
            const isDragging = dragIndex === idx;
            const isDropTarget = dropTargetIndex === idx && dragIndex !== null && dragIndex !== idx;
            return (
              <div
                key={c.id}
                role="listitem"
                draggable
                onDragStart={(e: DragEvent<HTMLDivElement>) => {
                  setDragIndex(idx);
                  e.dataTransfer.effectAllowed = 'move';
                  e.dataTransfer.setData('text/plain', c.id);
                }}
                onDragOver={(e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropTargetIndex !== idx) setDropTargetIndex(idx);
                }}
                onDragLeave={() => {
                  if (dropTargetIndex === idx) setDropTargetIndex(null);
                }}
                onDrop={(e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  handleDrop(idx);
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                  setDropTargetIndex(null);
                }}
                className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 transition-all cursor-grab active:cursor-grabbing ${
                  isDragging
                    ? 'opacity-50 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 scale-[0.99]'
                    : isDropTarget
                      ? 'border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-50/60 dark:bg-emerald-950/40'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60'
                }`}
              >
                <GripVertical
                  className="w-4 h-4 text-slate-400 shrink-0"
                  aria-hidden="true"
                />
                <span
                  className={`w-6 h-6 rounded-lg text-[11px] font-extrabold font-mono flex items-center justify-center shrink-0 ${
                    idx === 0
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {c.name}{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">
                      · {c.relationship}
                    </span>
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {c.phone}
                  </p>
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    aria-label="Raise priority"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === ordered.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    aria-label="Lower priority"
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(c.id)}
                    aria-label="Remove contact"
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {ordered.length < MAX_CONTACTS && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Name (e.g. Ada)"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+234 803 000 0000"
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
            />
            <select
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100"
            >
              <option value="Family">Family</option>
              <option value="Spouse">Spouse</option>
              <option value="Sibling">Sibling</option>
              <option value="Friend">Friend</option>
              <option value="Colleague">Colleague</option>
            </select>
          </div>
          {formError && <p className="text-[11px] text-rose-600 dark:text-rose-400">{formError}</p>}
          <button
            type="button"
            onClick={handleAdd}
            className="w-full min-h-[38px] rounded-xl bg-slate-900 dark:bg-emerald-500 hover:bg-slate-800 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Add to Safety Circle
          </button>
        </div>
      )}
    </section>
  );
}

interface TrustedCircleDispatchProps {
  contacts: TrustedContact[];
  shareMessage: string;
  onOpenSettings: () => void;
}

export function TrustedCircleDispatch({
  contacts,
  shareMessage,
  onOpenSettings,
}: TrustedCircleDispatchProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [bulkDispatchedAt, setBulkDispatchedAt] = useState<number | null>(null);

  const ordered = sortTrustedContactsByPriority(contacts);
  const bulkSmsHref = buildBulkSmsHref(
    ordered.map((c) => c.phone),
    shareMessage,
  );

  const handleCopyFor = async (id: string, name: string) => {
    const personalized = `${name ? `Hi ${name.split(' ')[0]}, ` : ''}${shareMessage}`;
    try {
      await navigator.clipboard.writeText(personalized);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleBulkDispatch = () => {
    setBulkDispatchedAt(Date.now());
    try {
      void navigator.clipboard?.writeText(shareMessage).catch(() => {});
    } catch {
      // ignore clipboard errors
    }
  };

  if (ordered.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex items-center justify-between gap-2 text-xs">
        <div className="min-w-0">
          <p className="font-bold text-slate-900 dark:text-white">Trusted Safety Circle</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Add up to 5 priority contacts for 1-click Bulk SMS & WhatsApp alerts.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
        >
          Add Contacts
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
          Alert Trusted Safety Circle ({ordered.length})
        </h3>
        <button
          type="button"
          onClick={onOpenSettings}
          className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
        >
          Drag to reorder
        </button>
      </div>

      {/* Dedicated One-Click Bulk-SMS Dispatcher */}
      <div className="rounded-2xl bg-rose-600 text-white p-3 space-y-2">
        <a
          href={bulkSmsHref}
          onClick={handleBulkDispatch}
          className="w-full min-h-[42px] rounded-xl bg-white text-rose-700 hover:bg-rose-50 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
        >
          <Send className="w-4 h-4 shrink-0" />
          <span>Send Bulk SOS SMS to All ({ordered.length})</span>
        </a>
        <p className="text-[10px] text-rose-100 leading-snug text-center">
          {bulkDispatchedAt
            ? `Bulk SMS composer triggered for ${ordered.map((c) => c.name.split(' ')[0]).join(', ')} & copied to clipboard.`
            : `Pre-addresses priority sequence: ${ordered.map((c, i) => `${i + 1}. ${c.name.split(' ')[0]}`).join(' → ')}`}
        </p>
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {ordered.map((c, idx) => (
          <div
            key={c.id}
            className="flex items-center justify-between gap-2 px-3 py-2.5 bg-white dark:bg-slate-900/80"
          >
            <div className="min-w-0 flex items-center gap-2">
              <span
                className={`w-5 h-5 rounded-md text-[10px] font-extrabold font-mono flex items-center justify-center shrink-0 ${
                  idx === 0
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {idx + 1}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {c.name}
                </p>
                <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                  {c.relationship} · {c.phone}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href={buildSmsHref(c.phone, shareMessage)}
                className="min-h-[32px] px-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-200 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <MessageSquare className="w-3 h-3" />
                SMS
              </a>
              <a
                href={buildWhatsAppHref(c.phone, shareMessage)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[32px] px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <MessageCircle className="w-3 h-3" />
                WA
              </a>
              <button
                type="button"
                onClick={() => void handleCopyFor(c.id, c.name)}
                aria-label={`Copy alert for ${c.name}`}
                className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center"
              >
                {copiedId === c.id ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
