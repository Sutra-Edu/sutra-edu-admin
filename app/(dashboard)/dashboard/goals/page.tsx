"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react";
import api, { errorMessage } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useApi } from "@/lib/hooks";
import { P } from "@/lib/permissions";
import { Alert, Badge, Button, Card, Checkbox, EmptyState, Field, Input, Modal, PageHeader, Select, Spinner, Table, Td, Textarea } from "@/components/ui";

interface Goal {
  id: string; code: string; name: string; description: string | null; category: string; icon: string | null;
  forStatuses: string[]; sortOrder: number; isActive: boolean;
}
interface LearnerStatus { code: string; name: string }

const CATEGORIES = [
  { value: "ACADEMIC", label: "Academic (marks, concepts, homework)" },
  { value: "EXAM", label: "Exam (entrance and competitive exams)" },
  { value: "SKILL", label: "Skill (language, basics)" },
  { value: "HABIT", label: "Habit (studying regularly)" },
];
const toCode = (name: string) => name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);

// The goals a student picks while creating their account (first pick = main goal)
export default function GoalsPage() {
  const { can } = useAuth();
  const canEdit = can(P.MANAGE_CURRICULUM);
  const { data: goals, loading, error, reload } = useApi<Goal[]>("/admin/goals", []);
  const statuses = useApi<LearnerStatus[]>("/curriculum/learner-statuses", []);
  const [notice, setNotice] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState<{ goal?: Goal } | null>(null);

  const sorted = [...goals].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const statusName = (code: string) => statuses.data.find((s) => s.code === code)?.name ?? code;

  const action = async (key: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(key);
    setNotice(null);
    try {
      await fn();
      setNotice({ kind: "success", text: success });
      await reload();
    } catch (err) {
      setNotice({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  // Rewrites every goal's sortOrder to its new position (keeps the order unambiguous)
  const move = (i: number, dir: -1 | 1) => {
    const list = [...sorted];
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    return action(`move-${list[i].id}`, () => Promise.all(list.map((g, n) => (g.sortOrder === n ? null : api.patch(`/admin/goals/${g.id}`, { sortOrder: n })))), "Order saved");
  };

  return (
    <>
      <PageHeader
        title="Signup Goals"
        description="The goals students choose while creating their account, in this order. The first one a student picks is their main goal."
        actions={canEdit && <Button onClick={() => setForm({})}><Plus className="w-4 h-4" /> Add goal</Button>}
      />
      {notice && <div className="mb-4"><Alert kind={notice.kind} onClose={() => setNotice(null)}>{notice.text}</Alert></div>}
      <Card>
        {loading ? <Spinner /> : error ? <Alert>{error}</Alert> : sorted.length === 0 ? (
          <EmptyState title="No goals yet" description="Students skip the goals step until you add some." action={canEdit && <Button onClick={() => setForm({})}><Plus className="w-4 h-4" /> Add goal</Button>} />
        ) : (
          <Table head={["#", "Goal", "Category", "Shown to", "Status", ""]}>
            {sorted.map((g, i) => (
              <tr key={g.id} className={g.isActive ? "" : "opacity-60"}>
                <Td>{i + 1}</Td>
                <Td>
                  <div className="font-medium text-slate-900">{g.name}</div>
                  <div className="text-xs text-slate-500">{g.code}{g.icon ? ` · icon ${g.icon}` : ""}</div>
                  {g.description && <div className="text-xs text-slate-500 mt-0.5">{g.description}</div>}
                </Td>
                <Td>{g.category.toLowerCase()}</Td>
                <Td>{g.forStatuses.length ? g.forStatuses.map(statusName).join(", ") : <span className="text-slate-500">Everyone</span>}</Td>
                <Td>{g.isActive ? <Badge color="green">shown</Badge> : <Badge>hidden</Badge>}</Td>
                <Td className="text-right whitespace-nowrap">
                  {canEdit && (
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" title="Move up" disabled={i === 0 || !!busy} onClick={() => move(i, -1)}><ArrowUp className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" title="Move down" disabled={i === sorted.length - 1 || !!busy} onClick={() => move(i, 1)}><ArrowDown className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => setForm({ goal: g })}><Pencil className="w-3.5 h-3.5" /></Button>
                      <Button size="sm" variant="ghost" title={g.isActive ? "Hide at signup" : "Show at signup"} loading={busy === `vis-${g.id}`}
                        onClick={() => action(`vis-${g.id}`, () => api.patch(`/admin/goals/${g.id}`, { isActive: !g.isActive }), g.isActive ? "Goal hidden at signup (students who chose it keep it)" : "Goal shown at signup")}>
                        {g.isActive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </Button>
                      <Button size="sm" variant="ghost" loading={busy === `del-${g.id}`}
                        onClick={() => confirm(`Delete "${g.name}"? Students who chose it lose it from their goals. Hiding it instead keeps their choice.`) &&
                          action(`del-${g.id}`, () => api.delete(`/admin/goals/${g.id}`), "Goal deleted")}>
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
      {form && (
        <GoalModal
          goal={form.goal}
          statuses={statuses.data}
          nextOrder={sorted.length}
          onClose={() => setForm(null)}
          onSaved={async (text) => { setForm(null); setNotice({ kind: "success", text }); await reload(); }}
        />
      )}
    </>
  );
}

function GoalModal({ goal, statuses, nextOrder, onClose, onSaved }: {
  goal?: Goal; statuses: LearnerStatus[]; nextOrder: number; onClose: () => void; onSaved: (text: string) => void;
}) {
  const [form, setForm] = useState({
    name: goal?.name ?? "",
    code: goal?.code ?? "",
    category: goal?.category ?? "ACADEMIC",
    icon: goal?.icon ?? "",
    description: goal?.description ?? "",
    forStatuses: goal?.forStatuses ?? [],
    isActive: goal?.isActive ?? true,
  });
  const [codeTouched, setCodeTouched] = useState(!!goal);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const code = codeTouched ? form.code : toCode(form.name);

  const save = async () => {
    setSaving(true);
    setError(null);
    const body = {
      name: form.name.trim(), category: form.category, description: form.description.trim(),
      forStatuses: form.forStatuses, isActive: form.isActive, ...(form.icon.trim() ? { icon: form.icon.trim() } : {}),
    };
    try {
      if (goal) {
        await api.patch(`/admin/goals/${goal.id}`, body);
        onSaved("Goal saved");
      } else {
        await api.post("/admin/goals", { ...body, code, sortOrder: nextOrder, description: body.description || undefined });
        onSaved("Goal added: students see it on the goals step of signup");
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = (c: string) =>
    setForm({ ...form, forStatuses: form.forStatuses.includes(c) ? form.forStatuses.filter((s) => s !== c) : [...form.forStatuses, c] });

  return (
    <Modal open onClose={onClose} title={goal ? "Edit goal" : "Add goal"}
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!form.name.trim() || !code} onClick={save}>Save</Button></>}>
      <div className="space-y-4">
        {error && <Alert>{error}</Alert>}
        <Field label="Goal, as students see it" required>
          <Input autoFocus maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Preparing for entrance exam" />
        </Field>
        <Field label="Code" hint={goal ? "Can't be changed" : "Letters, digits, - and _; made from the name"}>
          <Input disabled={!!goal} maxLength={60} value={code} onChange={(e) => { setCodeTouched(true); setForm({ ...form, code: e.target.value.toUpperCase() }); }} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Category">
            <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </Select>
          </Field>
          <Field label="Icon" hint="Name the app maps to a picture, e.g. target, trophy">
            <Input maxLength={60} value={form.icon} onChange={(e) => setForm({ ...form, icon: e.target.value })} />
          </Field>
        </div>
        <Field label="Description" hint="Optional">
          <Textarea rows={2} maxLength={500} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Shown to" hint="Leave all unticked to show it to every student">
          <div className="grid grid-cols-2 gap-2">
            {statuses.map((s) => (
              <Checkbox key={s.code} label={s.name} checked={form.forStatuses.includes(s.code)} onChange={() => toggleStatus(s.code)} />
            ))}
          </div>
        </Field>
        <Checkbox label="Shown at signup" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
      </div>
    </Modal>
  );
}
