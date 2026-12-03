"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown, ArrowUp, Check, Eye, EyeOff, Film, Link2, Pencil, Plus, Sparkles, Trash2, Upload, X,
} from "lucide-react";
import api, { errorMessage } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useApi } from "@/lib/hooks";
import { P } from "@/lib/permissions";
import {
  Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, PageHeader, ProgressBar, Select, Spinner, Textarea, fmtBytes,
} from "@/components/ui";
import type { Offering } from "@/lib/types";

type Review = "PENDING_REVIEW" | "APPROVED" | "REJECTED";
interface AiSource { bookTitle?: string; pageStart?: number; pageEnd?: number; method?: string }
interface Topic {
  id: string; title: string; sortOrder: number; isActive: boolean; origin: string; reviewStatus: Review;
  aiSource: AiSource | null; chapterId: string; _count: { videos: number };
}
interface Chapter {
  id: string; title: string; number: number | null; description: string | null; sortOrder: number; isActive: boolean;
  origin: string; reviewStatus: Review; aiSource: AiSource | null; topics: Topic[];
}
type Syllabus = Offering & { chapters: Chapter[]; aiDraftsPending: number };
interface TopicVideo {
  id: string; title: string; source: "UPLOAD" | "LINK"; url: string | null; mimeType: string | null; durationSec: number | null;
  sizeBytes: number | null; sortOrder: number; isActive: boolean; external: boolean; playUrl: string | null;
}

const offeringLabel = (o: Offering) => `${o.board.code} · ${o.class.name} · ${o.subject.name}${o.isActive ? "" : " (inactive)"}`;
const fmtDuration = (s: number | null) => (s == null ? "—" : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);
const fromBook = (s: AiSource | null) =>
  s?.bookTitle ? `From ${s.bookTitle}${s.pageStart ? `, p. ${s.pageStart}${s.pageEnd && s.pageEnd !== s.pageStart ? `–${s.pageEnd}` : ""}` : ""}` : null;

function ReviewBadges({ item }: { item: { reviewStatus: Review; isActive: boolean; origin: string } }) {
  return (
    <>
      {item.origin === "AI" && <Badge color="purple">AI</Badge>}
      {item.reviewStatus === "PENDING_REVIEW" && <Badge color="amber">draft: needs review</Badge>}
      {item.reviewStatus === "REJECTED" && <Badge color="red">rejected</Badge>}
      {item.reviewStatus === "APPROVED" && !item.isActive && <Badge>hidden</Badge>}
    </>
  );
}

// Chapters → topics of one syllabus, with each topic's own videos (they replace AI-made videos in the app)
export default function SyllabusPage() {
  // useSearchParams needs a Suspense boundary in Next 16
  return (
    <Suspense>
      <SyllabusEditor />
    </Suspense>
  );
}

function SyllabusEditor() {
  const params = useSearchParams();
  const router = useRouter();
  const { can } = useAuth();
  const canEdit = can(P.MANAGE_CURRICULUM);
  const offerings = useApi<Offering[]>("/admin/offerings", []);
  const offeringId = params.get("offeringId") ?? "";
  const syllabus = useApi<Syllabus | null>(offeringId ? `/admin/offerings/${offeringId}/syllabus` : null, null);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [chapterForm, setChapterForm] = useState<{ chapter?: Chapter } | null>(null);
  const [topicForm, setTopicForm] = useState<{ chapterId: string; topic?: Topic } | null>(null);
  const [videosFor, setVideosFor] = useState<Topic | null>(null);

  const action = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await fn();
      setNotice({ kind: "success", text: success });
      await syllabus.reload();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const chapters = syllabus.data?.chapters ?? [];
  const moveChapter = (i: number, dir: -1 | 1) => {
    const ids = chapters.map((c) => c.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    return action(`move-${ids[i]}`, () => api.put(`/admin/offerings/${offeringId}/chapters/reorder`, { ids }), "Chapters reordered");
  };
  const moveTopic = (chapter: Chapter, i: number, dir: -1 | 1) => {
    const ids = chapter.topics.map((t) => t.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    return action(`move-${ids[i]}`, () => api.put(`/admin/chapters/${chapter.id}/topics/reorder`, { ids }), "Topics reordered");
  };
  const decide = (decision: "APPROVE" | "REJECT", body: { chapterIds?: string[]; topicIds?: string[] }) =>
    action(`decide-${(body.chapterIds ?? body.topicIds)![0]}`, () => api.post("/admin/syllabus/drafts/review", { decision, ...body }),
      decision === "APPROVE" ? "Approved: students can see it now" : "Rejected: hidden, and the AI won't suggest it again");

  return (
    <>
      <PageHeader
        title="Chapters & Videos"
        description="The chapters and topics students see for each syllabus, and each topic's own videos. A topic's own video replaces any AI-made video for it."
        actions={canEdit && offeringId && <Button onClick={() => setChapterForm({})}><Plus className="w-4 h-4" /> Add chapter</Button>}
      />

      <Card className="mb-4">
        <Field label="Syllabus" hint="Board, class and subject. Create syllabi under Curriculum → Syllabi.">
          <Select value={offeringId} onChange={(e) => router.replace(e.target.value ? `/dashboard/syllabus?offeringId=${e.target.value}` : "/dashboard/syllabus")}>
            <option value="">Choose a syllabus…</option>
            {offerings.data.map((o) => <option key={o.id} value={o.id}>{offeringLabel(o)}</option>)}
          </Select>
        </Field>
      </Card>

      {notice && <div className="mb-4"><Alert kind={notice.kind} onClose={() => setNotice(null)}>{notice.text}</Alert></div>}

      {!offeringId ? (
        <EmptyState title="Choose a syllabus" description="Pick a board, class and subject above to see its chapters." />
      ) : syllabus.loading && !syllabus.data ? <Spinner /> : syllabus.error ? <Alert>{syllabus.error}</Alert> : (
        <>
          {!!syllabus.data?.aiDraftsPending && (
            <div className="mb-4">
              <Alert kind="info">
                {syllabus.data.aiDraftsPending} AI draft{syllabus.data.aiDraftsPending === 1 ? "" : "s"} in this syllabus need review. Approve or reject them
                below, or all at once on <Link className="underline font-medium" href={`/dashboard/syllabus-drafts?offeringId=${offeringId}`}>AI Syllabus Drafts</Link>.
              </Alert>
            </div>
          )}
          {chapters.length === 0 ? (
            <EmptyState
              title="No chapters yet"
              description="Add chapters by hand, or upload this subject's book and the AI drafts them for you to review."
              action={canEdit && <Button onClick={() => setChapterForm({})}><Plus className="w-4 h-4" /> Add chapter</Button>}
            />
          ) : (
            <div className="space-y-4">
              {chapters.map((ch, ci) => (
                <Card key={ch.id} className={ch.isActive ? "" : "opacity-75"}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-slate-900">{ch.number != null && `Chapter ${ch.number}: `}{ch.title}</h3>
                        <ReviewBadges item={ch} />
                      </div>
                      {ch.description && <p className="text-sm text-slate-500 mt-1">{ch.description}</p>}
                      {fromBook(ch.aiSource) && <p className="text-xs text-slate-400 mt-1">{fromBook(ch.aiSource)}</p>}
                    </div>
                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1">
                        {ch.reviewStatus === "PENDING_REVIEW" && <>
                          <Button size="sm" loading={busy === `decide-${ch.id}`} onClick={() => decide("APPROVE", { chapterIds: [ch.id] })}><Check className="w-3.5 h-3.5" /> Approve</Button>
                          <Button size="sm" variant="secondary" onClick={() => confirm("Reject this chapter and its draft topics? The AI won't suggest them again.") && decide("REJECT", { chapterIds: [ch.id] })}><X className="w-3.5 h-3.5" /> Reject</Button>
                        </>}
                        <Button size="sm" variant="ghost" title="Move up" disabled={ci === 0 || !!busy} onClick={() => moveChapter(ci, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>
                        <Button size="sm" variant="ghost" title="Move down" disabled={ci === chapters.length - 1 || !!busy} onClick={() => moveChapter(ci, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>
                        <Button size="sm" variant="ghost" onClick={() => setChapterForm({ chapter: ch })}><Pencil className="w-3.5 h-3.5" /> Edit</Button>
                        {ch.reviewStatus !== "PENDING_REVIEW" && (
                          <Button size="sm" variant="ghost" loading={busy === `vis-${ch.id}`}
                            onClick={() => action(`vis-${ch.id}`, () => api.patch(`/admin/chapters/${ch.id}`, { isActive: !ch.isActive }), ch.isActive ? "Chapter hidden from students" : "Chapter shown to students")}>
                            {ch.isActive ? <><EyeOff className="w-3.5 h-3.5" /> Hide</> : <><Eye className="w-3.5 h-3.5" /> Show</>}
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" loading={busy === `del-${ch.id}`}
                          onClick={() => confirm(`Delete "${ch.title}"? Its ${ch.topics.length} topic(s) and their uploaded videos are deleted too.`) &&
                            action(`del-${ch.id}`, () => api.delete(`/admin/chapters/${ch.id}`), "Chapter deleted")}>
                          <Trash2 className="w-3.5 h-3.5 text-red-600" />
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                    {ch.topics.length === 0 && <p className="py-3 text-sm text-slate-400">No topics yet.</p>}
                    {ch.topics.map((t, ti) => (
                      <div key={t.id} className={`py-2.5 flex flex-wrap items-center justify-between gap-2 ${t.isActive ? "" : "opacity-70"}`}>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-slate-800">{t.title}</span>
                            <ReviewBadges item={t} />
                            {t._count.videos > 0 && <Badge color="green">{t._count.videos} video{t._count.videos === 1 ? "" : "s"}</Badge>}
                          </div>
                          {fromBook(t.aiSource) && <p className="text-xs text-slate-400">{fromBook(t.aiSource)}</p>}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          <Button size="sm" variant="secondary" onClick={() => setVideosFor(t)}><Film className="w-3.5 h-3.5" /> Videos</Button>
                          {canEdit && <>
                            {t.reviewStatus === "PENDING_REVIEW" && <>
                              <Button size="sm" loading={busy === `decide-${t.id}`} onClick={() => decide("APPROVE", { topicIds: [t.id] })}><Check className="w-3.5 h-3.5" /> Approve</Button>
                              <Button size="sm" variant="secondary" onClick={() => decide("REJECT", { topicIds: [t.id] })}><X className="w-3.5 h-3.5" /> Reject</Button>
                            </>}
                            <Button size="sm" variant="ghost" title="Move up" disabled={ti === 0 || !!busy} onClick={() => moveTopic(ch, ti, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>
                            <Button size="sm" variant="ghost" title="Move down" disabled={ti === ch.topics.length - 1 || !!busy} onClick={() => moveTopic(ch, ti, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>
                            <Button size="sm" variant="ghost" title="Rename or move" onClick={() => setTopicForm({ chapterId: ch.id, topic: t })}><Pencil className="w-3.5 h-3.5" /></Button>
                            {t.reviewStatus !== "PENDING_REVIEW" && (
                              <Button size="sm" variant="ghost" title={t.isActive ? "Hide from students" : "Show to students"} loading={busy === `vis-${t.id}`}
                                onClick={() => action(`vis-${t.id}`, () => api.patch(`/admin/topics/${t.id}`, { isActive: !t.isActive }), t.isActive ? "Topic hidden from students" : "Topic shown to students")}>
                                {t.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" title="Delete" loading={busy === `del-${t.id}`}
                              onClick={() => confirm(`Delete the topic "${t.title}"${t._count.videos ? ` and its ${t._count.videos} video(s)` : ""}?`) &&
                                action(`del-${t.id}`, () => api.delete(`/admin/topics/${t.id}`), "Topic deleted")}>
                              <Trash2 className="w-3.5 h-3.5 text-red-600" />
                            </Button>
                          </>}
                        </div>
                      </div>
                    ))}
                  </div>
                  {canEdit && (
                    <button className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline" onClick={() => setTopicForm({ chapterId: ch.id })}>
                      <Plus className="w-4 h-4" /> Add topic
                    </button>
                  )}
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {chapterForm && (
        <ChapterModal
          offeringId={offeringId}
          chapter={chapterForm.chapter}
          nextNumber={Math.max(0, ...chapters.map((c) => c.number ?? 0)) + 1}
          onClose={() => setChapterForm(null)}
          onSaved={async (text) => { setChapterForm(null); setNotice({ kind: "success", text }); await syllabus.reload(); }}
        />
      )}
      {topicForm && (
        <TopicModal
          chapters={chapters}
          chapterId={topicForm.chapterId}
          topic={topicForm.topic}
          onClose={() => setTopicForm(null)}
          onSaved={async (text) => { setTopicForm(null); setNotice({ kind: "success", text }); await syllabus.reload(); }}
        />
      )}
      {videosFor && <VideosModal topic={videosFor} canEdit={canEdit} onClose={() => setVideosFor(null)} onChanged={() => syllabus.reload()} />}
    </>
  );
}

function ChapterModal({ offeringId, chapter, nextNumber, onClose, onSaved }: {
  offeringId: string; chapter?: Chapter; nextNumber: number; onClose: () => void; onSaved: (text: string) => void;
}) {
  const [form, setForm] = useState({
    number: chapter ? (chapter.number?.toString() ?? "") : String(nextNumber),
    title: chapter?.title ?? "",
    description: chapter?.description ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    const number = form.number.trim() ? parseInt(form.number, 10) : undefined;
    try {
      if (chapter) {
        await api.patch(`/admin/chapters/${chapter.id}`, { title: form.title.trim(), number, description: form.description.trim() || null });
        onSaved("Chapter saved");
      } else {
        await api.post(`/admin/offerings/${offeringId}/chapters`, { title: form.title.trim(), number, description: form.description.trim() || undefined });
        onSaved("Chapter added");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={chapter ? "Edit chapter" : "Add chapter"}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!form.title.trim()} onClick={save}>Save</Button></>}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-4 gap-3">
          <Field label="Number"><Input type="number" min={1} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></Field>
          <div className="col-span-3"><Field label="Title" required><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Acids, Bases and Salts" /></Field></div>
        </div>
        <Field label="Description" hint="Optional, up to 500 characters">
          <Textarea rows={3} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        {chapter?.reviewStatus === "PENDING_REVIEW" && <p className="text-xs text-slate-500">This is an AI draft: saving corrects it, and it stays a draft until you approve it.</p>}
      </div>
    </Modal>
  );
}

function TopicModal({ chapters, chapterId, topic, onClose, onSaved }: {
  chapters: Chapter[]; chapterId: string; topic?: Topic; onClose: () => void; onSaved: (text: string) => void;
}) {
  const [title, setTitle] = useState(topic?.title ?? "");
  const [target, setTarget] = useState(chapterId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (topic) {
        await api.patch(`/admin/topics/${topic.id}`, { title: title.trim(), ...(target !== chapterId ? { chapterId: target } : {}) });
        onSaved(target !== chapterId ? "Topic saved and moved (its videos moved with it)" : "Topic saved");
      } else {
        await api.post(`/admin/chapters/${chapterId}/topics`, { title: title.trim() });
        onSaved("Topic added. Open Videos to put a video on it.");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={topic ? "Edit topic" : "Add topic"}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!title.trim()} onClick={save}>Save</Button></>}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Title" required><Input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. What happens when salt dissolves in water" /></Field>
        {topic && (
          <Field label="Chapter" hint="Move the topic to another chapter of this syllabus; its videos go with it">
            <Select value={target} onChange={(e) => setTarget(e.target.value)}>
              {chapters.map((c) => <option key={c.id} value={c.id}>{c.number != null ? `${c.number}. ` : ""}{c.title}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function VideosModal({ topic, canEdit, onClose, onChanged }: { topic: Topic; canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const { data: videos, loading, error, reload } = useApi<TopicVideo[]>(`/admin/topics/${topic.id}/videos`, []);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [mode, setMode] = useState<"upload" | "link">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [progress, setProgress] = useState<number | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await fn();
      setNotice({ kind: "success", text: success });
      await reload();
      onChanged();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const upload = () => run("add", async () => {
    const fd = new FormData();
    fd.append("file", file!);
    if (title.trim()) fd.append("title", title.trim());
    setProgress(0);
    try {
      await api.post(`/admin/topics/${topic.id}/videos/upload`, fd, { onUploadProgress: (e) => e.total && setProgress(Math.round((e.loaded / e.total) * 100)) });
    } finally {
      setProgress(null);
    }
    setFile(null);
    setTitle("");
  }, "Video uploaded. Students see it on this topic now.");

  const addLink = () => run("add", async () => {
    await api.post(`/admin/topics/${topic.id}/videos/link`, { title: title.trim(), url: url.trim() });
    setTitle("");
    setUrl("");
  }, "Video link added");

  const rename = (v: TopicVideo) => {
    const next = prompt("Video title", v.title);
    if (next && next.trim() && next.trim() !== v.title) run(`ren-${v.id}`, () => api.patch(`/admin/topic-videos/${v.id}`, { title: next.trim() }), "Title saved");
  };

  return (
    <Modal open wide onClose={onClose} title={`Videos: ${topic.title}`}>
      <div className="space-y-4">
        <p className="text-sm text-slate-500">
          Videos you add here replace any AI-made video for this topic in the app. Students see them as soon as they are added.
        </p>
        {notice && <Alert kind={notice.kind} onClose={() => setNotice(null)}>{notice.text}</Alert>}
        {loading ? <Spinner /> : error ? <Alert>{error}</Alert> : videos.length === 0 ? (
          <p className="text-sm text-slate-400">No videos on this topic yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {videos.map((v) => (
              <div key={v.id} className={`p-3 ${v.isActive ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">{v.title}</span>
                      <Badge color={v.source === "UPLOAD" ? "blue" : "gray"}>{v.source === "UPLOAD" ? "uploaded" : "link"}</Badge>
                      {!v.isActive && <Badge>hidden</Badge>}
                    </div>
                    <p className="text-xs text-slate-500">
                      {fmtDuration(v.durationSec)}{v.sizeBytes ? ` · ${fmtBytes(v.sizeBytes)}` : ""}{v.source === "LINK" && v.url ? ` · ${v.url}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {v.playUrl && (v.external
                      ? <a href={v.playUrl} target="_blank" rel="noopener" className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-lg"><Link2 className="w-3.5 h-3.5" /> Open</a>
                      : <Button size="sm" variant="ghost" onClick={() => setPreview(preview === v.id ? null : v.id)}><Film className="w-3.5 h-3.5" /> {preview === v.id ? "Close" : "Preview"}</Button>)}
                    {canEdit && <>
                      <Button size="sm" variant="ghost" loading={busy === `ren-${v.id}`} onClick={() => rename(v)}><Pencil className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" title={v.isActive ? "Hide from students" : "Show to students"} loading={busy === `vis-${v.id}`}
                        onClick={() => run(`vis-${v.id}`, () => api.patch(`/admin/topic-videos/${v.id}`, { isActive: !v.isActive }), v.isActive ? "Video hidden from students" : "Video shown to students")}>
                        {v.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </Button>
                      <Button size="sm" variant="ghost" loading={busy === `del-${v.id}`}
                        onClick={() => confirm(`Delete "${v.title}"?${v.source === "UPLOAD" ? " The uploaded file is deleted too." : ""}`) &&
                          run(`del-${v.id}`, () => api.delete(`/admin/topic-videos/${v.id}`), "Video deleted")}>
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </>}
                  </div>
                </div>
                {preview === v.id && v.playUrl && (
                  <video src={v.playUrl} controls className="mt-3 w-full max-h-80 rounded-lg bg-black" />
                )}
              </div>
            ))}
          </div>
        )}

        {canEdit && (
          <div className="rounded-lg border border-slate-200 p-4 space-y-3">
            <div className="flex gap-2">
              <Button size="sm" variant={mode === "upload" ? "primary" : "secondary"} onClick={() => setMode("upload")}><Upload className="w-3.5 h-3.5" /> Upload a file</Button>
              <Button size="sm" variant={mode === "link" ? "primary" : "secondary"} onClick={() => setMode("link")}><Link2 className="w-3.5 h-3.5" /> Add a link</Button>
            </div>
            {mode === "upload" ? (
              <>
                <Field label="Video file" hint="MP4 (H.264) plays everywhere. HEVC / H.265 files (common from iPhones and some editors) don't play on many phones and browsers: export as H.264 first.">
                  <Input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </Field>
                <Field label="Title" hint="Optional; the file name is used when left empty">
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={topic.title} />
                </Field>
                {progress != null && <div className="space-y-1"><ProgressBar value={progress} /><p className="text-xs text-slate-500">{progress < 100 ? `Uploading… ${progress}%` : "Saving to cloud storage…"}</p></div>}
                <Button loading={busy === "add"} disabled={!file} onClick={upload}><Upload className="w-4 h-4" /> Upload</Button>
              </>
            ) : (
              <>
                <Field label="Link" hint="https only. A video file link (.mp4, .webm, .mov, .m3u8) plays in the app's player; other pages, such as YouTube, open in a web player.">
                  <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
                </Field>
                <Field label="Title" required><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={topic.title} /></Field>
                <Button loading={busy === "add"} disabled={!url.trim().startsWith("https://") || !title.trim()} onClick={addLink}><Plus className="w-4 h-4" /> Add link</Button>
              </>
            )}
          </div>
        )}
        {!canEdit && <p className="text-xs text-slate-400"><Sparkles className="inline w-3 h-3" /> Changing videos needs the manage:curriculum permission.</p>}
      </div>
    </Modal>
  );
}
