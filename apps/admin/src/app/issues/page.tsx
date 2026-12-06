'use client';
import { t } from '@eze/client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

interface ServiceRow { id: string; name: string; category_id: string }
interface CategoryRow { id: string; name: string }
interface IssueRow { id: string; service_id: string; name: string; name_fr: string | null; sort_order: number; is_active: boolean }
interface SolutionRow { id: string; issue_id: string; title: string; title_fr: string | null; steps: string; steps_fr: string | null; sort_order: number }

const box = { background: '#fff', border: '1px solid #ddd' } as const;

/**
 * "What's going on?" choices for each service and the suggested fixes customers try before hiring a technician
 * (the 2019 app's "Select issues" and "Suggested solutions"), in English and French. Only admins can save (row-level security).
 */
export default function IssuesPage() {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [serviceId, setServiceId] = useState('');
  const [issues, setIssues] = useState<IssueRow[]>([]);
  const [solutions, setSolutions] = useState<SolutionRow[]>([]);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    void (async () => {
      const [c, s] = await Promise.all([
        supabase.from('service_categories').select('id,name').order('sort_order'),
        supabase.from('services').select('id,name,category_id').order('sort_order'),
      ]);
      setCategories((c.data as CategoryRow[]) ?? []);
      const list = (s.data as ServiceRow[]) ?? [];
      setServices(list);
      setServiceId((cur) => cur || list[0]?.id || '');
    })();
  }, []);

  const load = useCallback(async () => {
    if (!serviceId) return;
    const i = await supabase.from('service_issues').select('id,service_id,name,name_fr,sort_order,is_active').eq('service_id', serviceId).order('sort_order').order('name');
    const rows = (i.data as IssueRow[]) ?? [];
    setIssues(rows);
    const s = rows.length
      ? await supabase.from('issue_solutions').select('id,issue_id,title,title_fr,steps,steps_fr,sort_order').in('issue_id', rows.map((r) => r.id)).order('sort_order')
      : { data: [] };
    setSolutions((s.data as SolutionRow[]) ?? []);
  }, [serviceId]);
  useEffect(() => void load(), [load]);

  const done = (error: { message: string } | null, ok: string) => setMsg(error ? t('Not saved: {error}', { error: error.message }) : ok);

  async function addIssue() {
    const name = window.prompt(t('Issue in English, e.g. "Computer will not start"'))?.trim();
    if (!name) return;
    const nameFr = window.prompt(t('Same issue in French, e.g. "L\'ordinateur ne démarre pas"'))?.trim();
    const { error } = await supabase.from('service_issues').insert({ service_id: serviceId, name, name_fr: nameFr || null, sort_order: issues.length + 1 });
    done(error, t('Added "{name}"', { name }));
    await load();
  }

  async function updateIssue(i: IssueRow, patch: Partial<IssueRow>) {
    const { error } = await supabase.from('service_issues').update(patch).eq('id', i.id);
    done(error, t('Saved "{name}"', { name: patch.name ?? i.name }));
    await load();
  }

  async function renameIssue(i: IssueRow) {
    const name = window.prompt(t('Issue (English)'), i.name)?.trim();
    if (!name) return;
    const nameFr = window.prompt(t('Issue (French)'), i.name_fr ?? '')?.trim();
    await updateIssue(i, { name, name_fr: nameFr || null });
  }

  async function removeIssue(i: IssueRow) {
    if (!window.confirm(t('Delete "{name}" and its suggested fixes?', { name: i.name }))) return;
    const { error } = await supabase.from('service_issues').delete().eq('id', i.id);
    done(error, t('Deleted "{name}"', { name: i.name }));
    await load();
  }

  async function saveSolution(issueId: string, s: Partial<SolutionRow> & { title: string; steps: string }, id?: string) {
    const row = { title: s.title, title_fr: s.title_fr || null, steps: s.steps, steps_fr: s.steps_fr || null };
    const { error } = id
      ? await supabase.from('issue_solutions').update(row).eq('id', id)
      : await supabase.from('issue_solutions').insert({ ...row, issue_id: issueId, sort_order: solutions.filter((x) => x.issue_id === issueId).length + 1 });
    done(error, t('Saved "{name}"', { name: s.title }));
    await load();
  }

  async function removeSolution(s: SolutionRow) {
    if (!window.confirm(t('Delete "{name}"?', { name: s.title }))) return;
    const { error } = await supabase.from('issue_solutions').delete().eq('id', s.id);
    done(error, t('Deleted "{name}"', { name: s.title }));
    await load();
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Issues & suggested fixes')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <p className="muted">
        {t('After choosing a service, customers tick what is going on, then see these fixes one at a time with "Did this solve the problem?". Yes means no technician is needed and nothing is charged. Keep each fix short and safe for anyone to try.')}
      </p>
      {msg && <p>{msg}</p>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        <label htmlFor="service">{t('Service')}</label>
        <select id="service" value={serviceId} onChange={(e) => setServiceId(e.target.value)} style={{ padding: 10, borderRadius: 10, maxWidth: 520 }}>
          {categories.map((c) => (
            <optgroup key={c.id} label={c.name}>
              {services.filter((s) => s.category_id === c.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </optgroup>
          ))}
        </select>
        <button onClick={addIssue} disabled={!serviceId}>{t('Add issue')}</button>
      </div>
      {issues.length === 0 && <p className="muted">{t('No issues for this service yet. Customers will just describe the problem in their own words.')}</p>}
      {issues.map((i) => (
        <section key={i.id} style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 16 }}>
          <h2 style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 18, margin: 0 }}>
            <span>
              {i.name}
              <span className="muted"> · {i.name_fr ?? t('No French name yet')}</span> {!i.is_active && <span className="muted">{t('(hidden)')}</span>}
            </span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button style={box} onClick={() => renameIssue(i)}>{t('Rename')}</button>
              <button style={box} onClick={() => updateIssue(i, { is_active: !i.is_active })}>{i.is_active ? t('Hide') : t('Show')}</button>
              <button style={{ ...box, color: '#b91c1c' }} onClick={() => removeIssue(i)}>{t('Delete')}</button>
            </span>
          </h2>
          {solutions.filter((s) => s.issue_id === i.id).map((s) => (
            <SolutionEditor key={s.id} initial={s} onSave={(v) => saveSolution(i.id, v, s.id)} onDelete={() => removeSolution(s)} />
          ))}
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>{t('Add a suggested fix')}</summary>
            <SolutionEditor onSave={(v) => saveSolution(i.id, v)} />
          </details>
        </section>
      ))}
    </main>
  );
}

/** One suggested fix: a short title and the steps, in English and French. */
function SolutionEditor({ initial, onSave, onDelete }: { initial?: SolutionRow; onSave: (v: { title: string; title_fr: string; steps: string; steps_fr: string }) => Promise<void>; onDelete?: () => void }) {
  const [v, setV] = useState({ title: initial?.title ?? '', title_fr: initial?.title_fr ?? '', steps: initial?.steps ?? '', steps_fr: initial?.steps_fr ?? '' });
  const area = { width: '100%', minHeight: 90, padding: 10, borderRadius: 10, border: '1px solid #ddd', font: 'inherit' } as const;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12, paddingTop: 12, borderTop: '1px solid #eee' }}>
      <input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder={t('Title (English)')} aria-label={t('Title (English)')} />
      <input value={v.title_fr} onChange={(e) => setV({ ...v, title_fr: e.target.value })} placeholder={t('Title (French)')} aria-label={t('Title (French)')} />
      <textarea value={v.steps} maxLength={2000} onChange={(e) => setV({ ...v, steps: e.target.value })} placeholder={t('Steps (English)')} aria-label={t('Steps (English)')} style={area} />
      <textarea value={v.steps_fr} maxLength={2000} onChange={(e) => setV({ ...v, steps_fr: e.target.value })} placeholder={t('Steps (French)')} aria-label={t('Steps (French)')} style={area} />
      <div style={{ display: 'flex', gap: 8 }}>
        <button disabled={!v.title.trim() || !v.steps.trim()} onClick={() => void onSave(v).then(() => { if (!initial) setV({ title: '', title_fr: '', steps: '', steps_fr: '' }); })}>{t('Save')}</button>
        {onDelete && <button style={{ ...box, color: '#b91c1c' }} onClick={onDelete}>{t('Delete')}</button>}
      </div>
    </div>
  );
}
