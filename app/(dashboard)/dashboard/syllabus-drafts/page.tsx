"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, Pencil, X } from "lucide-react";
import api, { errorMessage } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useApi } from "@/lib/hooks";
import { P } from "@/lib/permissions";
import { Alert, Badge, Button, Card, EmptyState, Field, PageHeader, Select, Spinner } from "@/components/ui";
import type { Offering } from "@/lib/types";

interface AiSource { bookTitle?: string; pageStart?: number; pageEnd?: number; method?: string }
interface DraftTopic { id: string; title: string; aiSource: AiSource | null }
interface DraftChapter {
  id: string; number: number | null; title: string; reviewStatus: string; aiSource: AiSource | null;
  offering: { id: string; board: { name: string }; class: { name: string }; subject: { name: string } };
  topics: DraftTopic[];
}
interface Drafts { chapters: number; topics: number; items: DraftChapter[] }

const pages = (s: AiSource | null) => (s?.pageStart ? `p. ${s.pageStart}${s.pageEnd && s.pageEnd !== s.pageStart ? `–${s.pageEnd}` : ""}` : "");
const source = (s: AiSource | null) =>
  s ? [s.bookTitle, pages(s), s.method === "HEADINGS" ? "from the book's headings" : s.method === "LLM" ? "by the AI" : ""].filter(Boolean).join(" · ") : "";

// Chapters and topics the AI drafted from books, waiting for an admin before students see them
export default function SyllabusDraftsPage() {
  return (
    <Suspense>
      <Drafts />
    </Suspense>
  );
}

function Drafts() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const canDecide = can(P.MANAGE_CURRICULUM);
  const offeringId = params.get("offeringId") ?? "";
  const offerings = useApi<Offering[]>("/admin/offerings", []);
  const drafts = useApi<Drafts>(`/admin/syllabus/drafts${offeringId ? `?offeringId=${offeringId}` : ""}`, { chapters: 0, topics: 0, items: [] });
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const decide = async (key: string, decision: "APPROVE" | "REJECT", body: Record<string, unknown>) => {
    if (decision === "REJECT" && !confirm("Reject? Rejected drafts stay hidden and the AI won't suggest them again.")) return;
    setBusy(key);
    setNotice(null);
    try {
      await api.post("/admin/syllabus/drafts/review", { decision, ...body });
      setNotice({ kind: "success", text: decision === "APPROVE" ? "Approved: students can see it now, and its AI media starts" : "Rejected" });
      await drafts.reload();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  // Group the chapters by syllabus
  const groups = new Map<string, { label: string; chapters: DraftChapter[] }>();
  for (const c of drafts.data.items) {
    const g = groups.get(c.offering.id) ?? { label: `${c.offering.board.name} · ${c.offering.class.name} · ${c.offering.subject.name}`, chapters: [] };
    g.chapters.push(c);
    groups.set(c.offering.id, g);
  }

  return (
    <>
      <PageHeader
        title="AI Syllabus Drafts"
        description="Chapters and topics the AI drafted from uploaded books. Students only see them after you approve. Fix titles first under Chapters & Videos."
      />
      <Card className="mb-4">
        <Field label="Syllabus">
          <Select value={offeringId} onChange={(e) => router.replace(e.target.value ? `/dashboard/syllabus-drafts?offeringId=${e.target.value}` : "/dashboard/syllabus-drafts")}>
            <option value="">All syllabi</option>
            {offerings.data.map((o) => <option key={o.id} value={o.id}>{o.board.code} · {o.class.name} · {o.subject.name}</option>)}
          </Select>
        </Field>
      </Card>
      {notice && <div className="mb-4"><Alert kind={notice.kind} onClose={() => setNotice(null)}>{notice.text}</Alert></div>}

      {drafts.loading ? <Spinner /> : drafts.error ? <Alert>{drafts.error}</Alert> : groups.size === 0 ? (
        <EmptyState title="Nothing waiting for review" description="When a processed book's chapters are drafted by the AI, they show up here." />
      ) : (
        <div className="space-y-6">
          {[...groups].map(([id, g]) => (
            <Card key={id} title={g.label} actions={<div className="flex gap-2">
              <Link href={`/dashboard/syllabus?offeringId=${id}`} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"><Pencil className="w-3.5 h-3.5" /> Edit</Link>
              {canDecide && <>
                <Button size="sm" loading={busy === `all-${id}`} onClick={() => decide(`all-${id}`, "APPROVE", { offeringId: id })}><Check className="w-3.5 h-3.5" /> Approve all</Button>
                <Button size="sm" variant="secondary" onClick={() => decide(`rall-${id}`, "REJECT", { offeringId: id })}><X className="w-3.5 h-3.5" /> Reject all</Button>
              </>}
            </div>}>
              <div className="space-y-4">
                {g.chapters.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-50 rounded-t-lg">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900">{c.number != null && `Chapter ${c.number}: `}{c.title}</span>
                          {c.reviewStatus === "PENDING_REVIEW" ? <Badge color="amber">new chapter</Badge> : <Badge color="green">approved chapter</Badge>}
                        </div>
                        {source(c.aiSource) && <p className="text-xs text-slate-500">{source(c.aiSource)}</p>}
                      </div>
                      {canDecide && c.reviewStatus === "PENDING_REVIEW" && (
                        <div className="flex gap-1">
                          <Button size="sm" loading={busy === c.id} onClick={() => decide(c.id, "APPROVE", { chapterIds: [c.id] })}><Check className="w-3.5 h-3.5" /> Approve with topics</Button>
                          <Button size="sm" variant="secondary" onClick={() => decide(`r-${c.id}`, "REJECT", { chapterIds: [c.id] })}><X className="w-3.5 h-3.5" /> Reject</Button>
                        </div>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {c.topics.length === 0 && <p className="px-4 py-2.5 text-sm text-slate-400">No draft topics.</p>}
                      {c.topics.map((t) => (
                        <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                          <div>
                            <span className="text-sm text-slate-800">{t.title}</span>
                            {pages(t.aiSource) && <span className="ml-2 text-xs text-slate-400">{pages(t.aiSource)}</span>}
                          </div>
                          {canDecide && (
                            <div className="flex gap-1">
                              <Button size="sm" variant="secondary" loading={busy === t.id} onClick={() => decide(t.id, "APPROVE", { topicIds: [t.id] })}><Check className="w-3.5 h-3.5" /> Approve</Button>
                              <Button size="sm" variant="ghost" onClick={() => decide(`r-${t.id}`, "REJECT", { topicIds: [t.id] })}><X className="w-3.5 h-3.5" /> Reject</Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
