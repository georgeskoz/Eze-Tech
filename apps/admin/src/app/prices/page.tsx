'use client';
import { formatPrice, t } from '@eze/client';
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
      setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Price removed'));
    } else {
      const cents = Math.round(Number(dollars) * 100);
      if (!Number.isFinite(cents) || cents < 0) return setMsg(t('Price must be a number'));
      const { error } = await supabase.from('service_prices').upsert({ service_id: serviceId, market_id: market.id, price_cents: cents });
      setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Saved {price} in {place}', { price: formatPrice(cents, market.currency), place: market.name }));
    }
    await load();
  }

  async function updateService(s: ServiceRow, patch: Partial<ServiceRow>) {
    const { error } = await supabase.from('services').update(patch).eq('id', s.id);
    setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Saved "{name}"', { name: s.name }));
    await load();
  }

  async function addService(categoryId: string) {
    const name = window.prompt(t('Service name in English, e.g. "Windows 10 installation with updates". Add the French name with Edit.'));
    if (!name) return;
    const { error } = await supabase.from('services').insert({ category_id: categoryId, name, slug: `${slugify(name)}-${Date.now().toString(36)}` });
    setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Added "{name}". Now set its price for each country or city.', { name }));
    await load();
  }

  async function updateCategory(c: CategoryRow, patch: Partial<CategoryRow>) {
    const { error } = await supabase.from('service_categories').update(patch).eq('id', c.id);
    setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Saved category "{name}"', { name: patch.name ?? c.name }));
    await load();
  }

  async function renameCategory(c: CategoryRow) {
    const name = window.prompt(t('Category name (English)'), c.name)?.trim();
    if (!name) return;
    const nameFr = window.prompt(t('Category name (French)'), c.name_fr ?? '')?.trim();
    await updateCategory(c, { name, name_fr: nameFr || null });
  }

  async function addSkill(categoryId: string) {
    const name = window.prompt(t('Skill name in English, e.g. "Mac repair". Technicians pick their skills; matching uses them.'))?.trim();
    if (!name) return;
    const nameFr = window.prompt(t('Skill name in French, e.g. "Réparation de Mac"'))?.trim();
    const { error } = await supabase.from('skills').insert({ category_id: categoryId, name, name_fr: nameFr || null, slug: `${slugify(name)}-${Date.now().toString(36)}` });
    setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Added skill "{name}"', { name }));
    await load();
  }

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    const nameFr = window.prompt(t('Category name (French)'))?.trim();
    const { error } = await supabase.from('service_categories').insert({ name, name_fr: nameFr || null, slug: slugify(name), sort_order: categories.length + 1 });
    setMsg(error ? t('Not saved: {error}', { error: error.message }) : t('Added category "{name}"', { name }));
    setNewCategory('');
    await load();
  }

  return (
    <main>
      <header>
        <h1><span className="brand" />{t('Services & prices')}</h1>
        <Link href="/" style={{ marginRight: 90 }}>{t('Back to dashboard')}</Link>
      </header>
      <p className="muted">
        {t('Flat price per service, before tax: the customer pays this amount (plus sales tax) by card in the app, however long the job takes. Technicians are never paid in cash.')}{' '}
        {t('A city uses its own price if it has one, otherwise the price for its country. Leave a price empty to use the country price, or to not offer the service.')}
      </p>
      {msg && <p>{msg}</p>}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 16 }}>
        <label htmlFor="market">{t('Prices for')}</label>
        <select id="market" value={marketId} onChange={(e) => setMarketId(e.target.value)} style={{ padding: 10, borderRadius: 10 }}>
          {markets.map((m) => (
            <option key={m.id} value={m.id}>
              {m.kind === 'country' ? t('{name} (whole country)', { name: m.name }) : `${m.name}, ${m.country_code}`} · {m.currency.toUpperCase()}
            </option>
          ))}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder={t('New category name (English)')} />
        <button onClick={addCategory}>{t('Add category')}</button>
      </div>

      {market && categories.map((c) => (
        <section key={c.id} style={{ marginBottom: 28 }}>
          <h2 style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>{c.name}{c.name_fr ? <span className="muted"> · {c.name_fr}</span> : null} {!c.is_active && <span className="muted">{t('(hidden)')}</span>}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => renameCategory(c)}>{t('Rename')}</button>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => updateCategory(c, { is_active: !c.is_active })}>{c.is_active ? t('Hide') : t('Show')}</button>
              <button style={{ background: '#fff', border: '1px solid #ddd' }} onClick={() => addSkill(c.id)}>{t('Add skill')}</button>
              <button onClick={() => addService(c.id)}>{t('Add service')}</button>
            </span>
          </h2>
          <table>
            <thead>
              <tr><th>{t('Service')}</th><th></th><th>{t('Price in {place} ({currency})', { place: market.name, currency: market.currency.toUpperCase() })}</th><th>{t('On site')}</th><th>{t('Remote')}</th><th>{t('Visible')}</th></tr>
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
                      {s.name_fr ? <div className="muted" style={{ fontSize: 12 }}>{s.name_fr}</div> : <div className="muted" style={{ fontSize: 12 }}>{t('No French name yet')}</div>}
                      {s.required_skill_ids.length === 0 && <div className="muted" style={{ fontSize: 12, color: '#c2410c' }}>{t('No skills set: any technician in the category can be matched')}</div>}
                    </td>
                    <td><button style={{ background: '#fff', border: '1px solid #ddd', padding: '6px 10px' }} onClick={() => setEditing(editing === s.id ? null : s.id)}>{editing === s.id ? t('Close') : t('Edit')}</button></td>
                    <td>
                      <input
                        type="number" min={0} step={1} style={{ width: 110 }}
                        defaultValue={own ? own.price_cents / 100 : ''}
                        placeholder={fallback ? t('{price} (country)', { price: fallback.price_cents / 100 }) : t('not offered')}
                        onBlur={(e) => {
                          const before = own ? String(own.price_cents / 100) : '';
                          if (e.target.value !== before) void setPrice(s.id, e.target.value);
                        }}
                        aria-label={t('Price for {name} in {place}', { name: s.name, place: market.name })}
                      />
                    </td>
                    {(['onsite', 'remote'] as const).map((m) => (
                      <td key={m}>
                        <input type="checkbox" checked={s.delivery_modes.includes(m)} aria-label={`${s.name} ${m === 'onsite' ? t('On site') : t('Remote')}`}
                          onChange={(e) => {
                            const next = e.target.checked ? [...s.delivery_modes, m] : s.delivery_modes.filter((x) => x !== m);
                            if (next.length) void updateService(s, { delivery_modes: next });
                          }} />
                      </td>
                    ))}
                    <td><input type="checkbox" checked={s.is_active} aria-label={`${s.name} ${t('Visible')}`} onChange={(e) => void updateService(s, { is_active: e.target.checked })} /></td>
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
      <label>{t('Name (English)')} <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} /></label>
      <label>{t('Name (French)')} <input value={nameFr} onChange={(e) => setNameFr(e.target.value)} placeholder={t('Shown to French-speaking customers')} style={{ width: '100%' }} /></label>
      <label>
        {t('What is included (customers see this), English')}
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} style={{ width: '100%', font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
      </label>
      <label>
        {t('What is included, French')}
        <textarea value={descriptionFr} onChange={(e) => setDescriptionFr(e.target.value)} rows={3} style={{ width: '100%', font: 'inherit', padding: 10, borderRadius: 10, border: '1px solid #ddd' }} />
      </label>
      <label>{t('Typical time in minutes (for planning only; the price stays flat)')} <input type="number" min={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} style={{ width: 110 }} /></label>
      <div>
        {t('Skills a technician needs:')}{' '}
        {skills.length === 0 && <span className="muted">{t('No skills in this category yet; use “Add skill”.')}</span>}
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
            if (n.length < 3) return alert(t('Name is too short'));
            const mins = minutes.trim() ? Math.round(Number(minutes)) : null;
            if (mins !== null && (!Number.isFinite(mins) || mins <= 0)) return alert(t('Minutes must be a number'));
            void onSave({ name: n, name_fr: nameFr.trim() || null, description: description.trim() || null, description_fr: descriptionFr.trim() || null, estimated_minutes: mins, required_skill_ids: required });
          }}
        >
          {t('Save service')}
        </button>
      </div>
    </div>
  );
}
