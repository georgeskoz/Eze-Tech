import { Controller, Get, Header, Inject, NotFoundException, Param, Query } from '@nestjs/common';
import type { Sql } from '@eze/db';
import { Public } from '../auth/auth.guard.js';
import { SQL } from '../common/tokens.js';
import { LAST_UPDATED, PAGES, type PageLang, type PageName } from './content.js';

export interface Company { name: string; address: string | null; privacyOfficer: string | null; email: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The small markup of content.ts to HTML: "## " headings, "- " lists, **bold**, email links. */
export function toHtml(text: string): string {
  const inline = (s: string) =>
    esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '<a href="mailto:$&">$&</a>');
  const out: string[] = [];
  let list = false;
  for (const line of text.split('\n').map((l) => l.trim())) {
    const item = line.startsWith('- ');
    if (list && !item) out.push('</ul>');
    if (item && !list) out.push('<ul>');
    list = item;
    if (item) out.push(`<li>${inline(line.slice(2))}</li>`);
    else if (line.startsWith('## ')) out.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('\n');
}

export function renderPage(name: PageName, lang: PageLang, c: Company): string {
  const { title, body } = PAGES[name][lang];
  const filled = body
    .replaceAll('{company}', () => c.name)
    .replaceAll('{address}', () => (c.address ? `, ${c.address}` : ''))
    .replaceAll('{privacy_officer}', () => c.privacyOfficer ?? (lang === 'fr' ? 'la direction' : 'the management'))
    .replaceAll('{email}', () => c.email);
  const other = lang === 'fr' ? `<a href="?lang=en" lang="en">English</a>` : `<a href="?lang=fr" lang="fr">Français</a>`;
  const date = name === 'support' ? '' : `<p class="date">${lang === 'fr' ? 'Dernière mise à jour :' : 'Last updated:'} ${LAST_UPDATED[lang]}</p>`;
  return `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} | Eze-Tech</title>
<style>
body{margin:0;background:#f4f7f3;color:#1c1c1e;font:17px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
header{background:#1e5a3a;color:#fff;padding:20px}header div,main{max-width:720px;margin:0 auto}header div{display:flex;justify-content:space-between;align-items:center;font-weight:700}
header a{color:#fff}main{padding:24px 20px 60px}h1{font-size:30px;line-height:1.2;margin:8px 0}h2{font-size:20px;margin:32px 0 8px}p,ul{margin:8px 0}ul{padding-left:22px}li{margin:6px 0}a{color:#1e5a3a}.date{color:#6b7280}
</style></head><body><header><div><span>Eze-Tech</span>${other}</div></header><main><h1>${esc(title)}</h1>${date}
${toHtml(filled)}
</main></body></html>`;
}

/** Public web pages for the stores and the apps: /pages/privacy, /pages/terms-customers, /pages/terms-technicians, /pages/support (?lang=fr). */
@Controller('pages')
export class PagesController {
  constructor(@Inject(SQL) private readonly sql: Sql) {}

  @Get(':name')
  @Public()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'public, max-age=300')
  async page(@Param('name') name: string, @Query('lang') lang?: string) {
    if (!Object.hasOwn(PAGES, name)) throw new NotFoundException('Page not found');
    const rows = await this.sql<{ key: string; value: unknown }[]>`
      select key, value from public.platform_settings where key in ('company_legal_name', 'company_address', 'privacy_officer', 'support_email')`;
    // Settings start as "TODO ..." placeholders, which must never show on a public page.
    const get = (k: string) => {
      const v = rows.find((r) => r.key === k)?.value;
      return typeof v === 'string' && v.trim() && !/TODO/i.test(v) ? v.trim() : null;
    };
    return renderPage(name as PageName, lang === 'fr' ? 'fr' : 'en', {
      name: get('company_legal_name') ?? 'Eze-Tech',
      address: get('company_address'),
      privacyOfficer: get('privacy_officer'),
      email: get('support_email') ?? 'contact@ezetech.tech',
    });
  }
}
