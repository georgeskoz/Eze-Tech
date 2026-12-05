'use client';
import { formatPrice } from '@eze/client';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

interface MarketRow { id: string; slug: string; name: string; kind: 'city' | 'country'; country_code: string; currency: string; is_active: boolean }
interface CategoryRow { id: string; name: string; name_fr: string | null; sort_order: number; is_active: boolean }
interface SkillRow { id: string; category_id: string; slug: string; name: string; name_fr: string | null; is_active: boolean }
interface ServiceRow { id: string; category_id: string; name: string; name_fr: string | null; description: string | null; description_fr: string | null; delivery_modes: ('onsite' | 'remote')[]; required_skill_ids: string[]; estimated_minutes: number | null; is_active: boolean }
interface PriceRow { service_id: string; market_id: string; price_cents: number }

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Categories, services and flat prices per city and country, in local currency.
 * A city's own price wins; a city without one uses its country's price; with neither, the service isn't offered there.
 * Price changes apply to new requests only. Only admins can save (enforced by database row-level security).
 */
export default function PricesPage() {
  const [markets, setMarkets] = useState<MarketRow[]>([]);
  const [marketId, setMarketId] = useState<string>('');
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [prices, setPrices] = useState<PriceRow[]>([]);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState('');
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [m, c, s, p, k] = await Promise.all([
      supabase.from('markets').select('id,slug,name,kind,country_code,currency,is_active').order('country_code').order('kind', { ascending: false }).order('name'),
      supabase.from('service_categories').select('id,name,name_fr,sort_order,is_active').order('sort_order'),
      supabase.from('services').select('id,category_id,name,name_fr,description,description_fr,delivery_modes,required_skill_ids,estimated_minutes,is_active').order('sort_order'),
      supabase.from('service_prices').select('service_id,market_id,price_cents'),
      supabase.from('skills').select('id,category_id,slug,name,name_fr,is_active').order('name'),
    ]);
    setSkills((k.data as SkillRow[]) ?? []);
    const ms = (m.data as MarketRow[]) ?? [];
    setMarkets(ms);
    setMarketId((cur) => cur || ms[0]?.id || '');
    setCategories((c.data as CategoryRow[]) ?? []);
    setServices((s.data as ServiceRow[]) ?? []);
    setPrices((p.data as PriceRow[]) ?? []);
  }, []);
  useEffect(() => void load(), [load]);

  const market = markets.find((m) => m.id === marketId);
  const countryMarket = market && markets.find((m) => m.kind === 'country' && m.country_code === market.country_code);
  const priceAt = (serviceId: string, mId?: string) => prices.find((p) => p.service_id === serviceId && p.market_id === mId);

  async function setPrice(serviceId: string, dollars: string) {
    if (!market) return;
    if (dollars.trim() === '') {
      const { error } = await supabase.from('service_prices').delete().eq('service_id', serviceId).eq('market_id', market.id);
      setMsg(error ? `Not saved: ${error.message}` : 'Price removed');
    } else {
      const cents = Math.round(Number(dollars) * 100);
      if (!Number.isFinite(cents) || cents < 0) return setMsg('Price must be a number');
      const { error } = await supabase.from('service_prices').upsert({ service_id: serviceId, market_id: market.id, price_cents: cents });
      setMsg(error ? `Not saved: ${error.message}` : `Saved ${formatPrice(cents, market.currency)} in ${market.name}`);
    }
    await load();
  }

  async function updateService(s: ServiceRow, patch: Partial<ServiceRow>) {
    const { error } = await supabase.from('services').update(patch).eq('id', s.id);
    setMsg(error ? `Not saved: ${error.message}` : `Saved "${s.name}"`);
    await load();
  }

  async function addService(categoryId: string) {
    const name = window.prompt('Service name, e.g. "Windows 10 installation with updates"');
    if (!name) return;
    const { error } = await supabase.from('services').insert({ category_id: categoryId, name, slug: `${slugify(name)}-${Date.now().toString(36)}` });
    setMsg(error ? `Not saved: ${error.message}` : `Added "${name}". Now set its price for each country or city.`);
    await load();
  }

  async function updateCategory(c: CategoryRow, patch: Partial<CategoryRow>) {
    const { error } = await supabase.from('service_categories').update(patch).eq('id', c.id);
    setMsg(error ? `Not saved: ${error.message}` : `Saved category "${patch.name ?? c.name}"`);
    await load();
  }

  async function renameCategory(c: CategoryRow) {
    const name = window.prompt('Category name (English)', c.name)?.trim();
    if (!name) return;
    const nameFr = window.prompt('Category name (French)', c.name_fr ?? '')?.trim();
    await updateCategory(c, { name, name_fr: nameFr || null });
  }

  async function addSkill(categoryId: string) {
    const name = window.prompt('Skill name in English, e.g. "Mac repair". Technicians pick their skills; matching uses them.')?.trim();
    if (!name) return;
    const nameFr = window.prompt('Skill name in French, e.g. "Réparation de Mac"')?.trim();
    const { error } = await supabase.from('skills').insert({ category_id: categoryId, name, name_fr: nameFr || null, slug: `${slugify(name)}-${Date.now().toString(36)}` });
    setMsg(error ? `Not saved: ${error.message}` : `Added skill "${name}"`);
    await load();
  }

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    const { error } = await supabase.from('service_categories').insert({ name, slug: slugify(name), sort_order: categories.length + 1 });
    setMsg(error ? `Not saved: ${error.message}` : `Added category "${name}"`);
    setNewCategory('');
    await load();
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />Services & prices</h1>
        <Link href="/">Back to dashboard</Link>
      </header>
      <p className="muted">
        Flat price per service: the customer pays this amount by card in the app, however long the job takes. Technicians are never paid in cash.
        A city uses its own price if it has one, otherwise its country&apos;s price. Leave a price empty to use the country price, or to not offer the service.
      </p>
      {msg && <p>{msg}</p>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        <label htmlFor="market">Prices for</label>
        <select id="market" value={marketId} onChange={(e) => setMarketId(e.target.value)} style={{ padding: 10, borderRadius: 10 }}>
          {markets.map((m) => (
            <option key={m.id} value={m.id}>
              {m.kind === 'country' ? `${m.name} (whole country)` : `${m.name}, ${m.country_code}`} · {m.currency.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="New category name" />
        <button onClick={addCategory}>Add category</button>
      </div>

      {market && categories.map((c) => (
        <section key={c.id} style={{ marginBottom: 28 }}>
          <h2 style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{c.name}{c.name_fr ? <span className="muted"> · {c.name_fr}</span> : null} {!c.is_active && <span className="muted">(hidden)</span>}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => renameCategory(c)}>Rename</button>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => updateCategory(c, { is_active: !c.is_active })}>{c.is_active ? 'Hide' : 'Show'}</button>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => addSkill(c.id)}>Add skill</button>
              <button onClick={() => addService(c.id)}>Add service</button>
            </span>
          </h2>
          <table>
            <thead>
              <tr><th>Service</th><th></th><th>Price in {market.name} ({market.currency.toUpperCase()})</th><th>On site</th><th>Remote</th><th>Visible</th></tr>
            </thead>
            <tbody>
              {services.filter((s) => s.category_id === c.id).map((s) => {
                const own = priceAt(s.id, market.id);
                const fallback = market.kind === 'city' ? priceAt(s.id, countryMarket?.id) : undefined;
                return (
                  <Fragment key={`${s.id}-${market.id}`}>
                  <tr>
                    <td>
                      {s.name}
                      {s.name_fr ? <div className="muted" style={{ fontSize: 12 }}>{s.name_fr}</div> : <div className="muted" style={{ fontSize: 12 }}>No French name yet</div>}
                      {s.required_skill_ids.length === 0 && <div className="muted" style={{ fontSize: 12, color: '#c2410c' }}>No skills set: any technician in the category can be matched</div>}
                    </td>
                    <td><button style={{ background: '#fff', border: '1px solid #ddd', padding: '6px 10px' }} onClick={() => setEditing(editing === s.id ? null : s.id)}>{editing === s.id ? 'Close' : 'Edit'}</button></td>
                    <td>
                      <input
                        type="number" min={0} step={1} style={{ width: 110 }}
                        defaultValue={own ? own.price_cents / 100 : ''}
                        placeholder={fallback ? `${fallback.price_cents / 100} (country)` : 'not offered'}
                        onBlur={(e) => {
                          const before = own ? String(own.price_cents / 100) : '';
                          if (e.target.value !== before) void setPrice(s.id, e.target.value);
                        }}
                        aria-label={`Price for ${s.name} in ${market.name}`}
                      />
                    </td>
                    {(['onsite', 'remote'] as const).map((m) => (
                      <td key={m}>
                        <input type="checkbox" checked={s.delivery_modes.includes(m)} aria-label={`${s.name} ${m}`}
                          onChange={(e) => {
                            const next = e.target.checked ? [...s.delivery_modes, m] : s.delivery_modes.filter((x) => x !== m);
                            if (next.length) void updateService(s, { delivery_modes: next });
                          }} />
                      </td>
                    ))}
                    <td><input type="checkbox" checked={s.is_active} aria-label={`${s.name} visible`} onChange={(e) => void updateService(s, { is_active: e.target.checked })} /></td>
                  </tr>
                  {editing === s.id && (
                    <tr>
                      <td colSpan={6}>
                        <ServiceEditor service={s} skills={skills.filter((k) => k.category_id === c.id)} onSave={(patch) => updateService(s, patch)} />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </main>
  );
}

/** Name, description, typical time and the skills a technician needs for this service (used by matching). */
function ServiceEditor({ service, skills, onSave }: { service: ServiceRow; skills: SkillRow[]; onSave: (patch: Partial<ServiceRow>) => Promise<void> }) {
  const [name, setName] = useState(service.name);
  const [nameFr, setNameFr] = useState(service.name_fr ?? '');
  const [description, setDescription] = useState(service.description ?? '');
  const [descriptionFr, setDescriptionFr] = useState(service.description_fr ?? '');
  const [minutes, setMinutes] = useState(service.estimated_minutes ? String(service.estimated_minutes) : '');
  const [required, setRequired] = useState<string[]>(service.required_skill_ids);
  const toggle = (id: string) => setRequired((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]));
  return (
    <div style={{ display: 'grid', gap: 10, padding: 8 }}>
      <label>Name (English) <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} /></label>
      <label>Name (French) <input value={nameFr} onChange={(e) => setNameFr(e.target.value)} placeholder="Shown to French-speaking customers" style={{ width: '100%' }} /></label>
      <label>
        What&apos;s included (customers see this), English
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} style={{ width: '100%', font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
      </label>
      <label>
        What&apos;s included, French
        <textarea value={descriptionFr} onChange={(e) => setDescriptionFr(e.target.value)} rows={3} style={{ width: '100%', font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
      </label>
      <label>Typical time in minutes (for planning only; the price stays flat) <input type="number" min={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} style={{ width: 110 }} /></label>
      <div>
        Skills a technician needs:{' '}
        {skills.length === 0 && <span className="muted">no skills in this category yet; use “Add skill”.</span>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 6 }}>
          {skills.map((k) => (
            <label key={k.id} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={required.includes(k.id)} onChange={() => toggle(k.id)} /> {k.name}
            </label>
          ))}
        </div>
      </div>
      <div>
        <button
          onClick={() => {
            const n = name.trim();
            if (n.length < 3) return alert('Name is too short');
            const mins = minutes.trim() ? Math.round(Number(minutes)) : null;
            if (mins !== null && (!Number.isFinite(mins) || mins <= 0)) return alert('Minutes must be a number');
            void onSave({ name: n, name_fr: nameFr.trim() || null, description: description.trim() || null, description_fr: descriptionFr.trim() || null, estimated_minutes: mins, required_skill_ids: required });
          }}
        >
          Save service
        </button>
      </div>
    </div>
  );
}
