/**
 * HDC Phetchabun KPIs (#4), MoPH Open Data (#1), and 6-Source Hub Registry Renderer
 */
import { fmtInt, fmtDec, num } from './calculations.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const SYNC_MODE_LABELS = {
  AUTO_API: 'API อัตโนมัติ (Apps Script)',
  HYBRID_CSV: 'นำเข้า CSV / กรอกข้อมูล',
  MANUAL: 'สร้าง-แก้ไขรายงานเอง',
};

const STATUS_BADGE = {
  synced: { cls: 'ok', text: 'ซิงค์ข้อมูลแล้ว' },
  active: { cls: 'ok', text: 'พร้อมใช้งาน' },
  ready: { cls: 'info', text: 'พร้อมเชื่อม API' },
  error: { cls: 'danger', text: 'ตรวจสอบการเชื่อมต่อ' },
};

/**
 * Render the 6-Source Connectivity Grid (used in Overview and Admin Hub)
 */
export function renderDataSourcesStrip(container, dataSources = []) {
  if (!container) return;
  container.innerHTML = dataSources
    .map((src, idx) => {
      const badge = STATUS_BADGE[src.status] || { cls: 'info', text: src.status || 'พร้อมใช้' };
      const modeLabel = SYNC_MODE_LABELS[src.sync_mode] || src.sync_mode;
      const linkHtml = src.portal_url
        ? `<a href="${esc(src.portal_url)}" target="_blank" rel="noopener noreferrer" class="source-link">เปิดเว็บต้นทาง ↗</a>`
        : `<span class="source-link" style="color:var(--ink-muted);">จัดการในระบบหลังบ้าน</span>`;

      return `
        <article class="source-card">
          <div class="source-card-top">
            <span class="source-index">แหล่งที่ ${idx + 1}</span>
            <span class="pill-status ${badge.cls}">${esc(badge.text)}</span>
          </div>
          <h3 class="source-title">${esc(src.name_th)}</h3>
          <p class="source-agency">${esc(src.agency)}</p>
          <div class="source-meta">
            <span>${esc(modeLabel)}</span>
            <span>รอบอัปเดต: ${esc(src.refresh_cycle || '—')}</span>
          </div>
          <div class="source-foot">
            <span style="font-size:0.75rem;color:var(--ink-muted);">อัปเดต: ${esc(src.last_synced_at || '—')}</span>
            ${linkHtml}
          </div>
        </article>
      `;
    })
    .join('');
}

/**
 * HDC Phetchabun & MoPH Open Data KPIs Controller
 */
export function createHdcController({ container, getState, showToast }) {
  const local = {
    group: 'all',
    search: '',
  };

  function render() {
    if (!container) return;
    const { db } = getState();
    if (!db) return;

    const kpis = db.hdcKpis || [];
    const groups = [...new Set(kpis.map((k) => k.group_name).filter(Boolean))];
    const q = local.search.trim().toLowerCase();

    const filtered = kpis.filter((k) => {
      if (local.group !== 'all' && k.group_name !== local.group) return false;
      if (q) {
        const hay = `${k.kpi_code} ${k.kpi_name_th} ${k.group_name} ${k.hdc_table_name} ${k.district_th}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const syncedCount = kpis.filter((k) => k.result_pct !== '' && k.result_pct !== null && k.result_pct !== undefined).length;
    const passedCount = kpis.filter((k) => k.status === 'ผ่านเกณฑ์').length;
    const pendingCount = kpis.length - syncedCount;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <h2 style="font-size:1.45rem;">ตัวชี้วัดสุขภาพสำคัญ HDC จังหวัดเพชรบูรณ์ & MoPH Open Data</h2>
          <p class="lead">
            ติดตามตัวชี้วัดยุทธศาสตร์จากระบบ <strong>HDC จังหวัดเพชรบูรณ์ (#4)</strong> และดึงข้อมูลอัตโนมัติจาก <strong>MoPH Open Data API (#1)</strong> รหัสจังหวัด <code>67</code>
          </p>
        </div>
        <div class="toolbar-actions">
          <a href="https://pbn.hdc.moph.go.th/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด HDC เพชรบูรณ์ ↗</a>
          <a href="https://opendata.moph.go.th/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด MoPH Open Data ↗</a>
          <button type="button" id="btn-hdc-export" class="btn btn-sm btn-primary">ส่งออก CSV ตัวชี้วัด</button>
        </div>
      </div>

      <div class="kpi-grid">
        <article class="kpi-card">
          <div class="kpi-label"><span>ตัวชี้วัดทั้งหมดในทะเบียน</span><span class="kpi-tag">HDC #4</span></div>
          <div class="kpi-value">${kpis.length}</div>
          <div class="kpi-sub">ครอบคลุม ${groups.length} หมวดยุทธศาสตร์สุขภาพ</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>มีผลดำเนินการแล้ว</span><span class="kpi-tag">Synced</span></div>
          <div class="kpi-value" style="color:var(--accent-birth);">${syncedCount}</div>
          <div class="kpi-sub">ผ่านเกณฑ์เป้าหมาย ${passedCount} ตัวชี้วัด</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>รอซิงค์ MoPH Open Data API</span><span class="kpi-tag">API #1</span></div>
          <div class="kpi-value" style="color:var(--accent-warn);">${pendingCount}</div>
          <div class="kpi-sub">กดซิงค์ได้ใน ระบบหลังบ้าน → ศูนย์เชื่อมต่อ 6 แหล่ง</div>
        </article>
      </div>

      <div class="table-controls">
        <div class="control-group">
          <select id="hdc-group-select" class="field-select" aria-label="กรองตามหมวดตัวชี้วัด">
            <option value="all">ทุกหมวดตัวชี้วัด (${kpis.length})</option>
            ${groups.map((g) => `<option value="${esc(g)}" ${g === local.group ? 'selected' : ''}>${esc(g)}</option>`).join('')}
          </select>
          <input id="hdc-search" type="search" class="field-input" value="${esc(local.search)}" placeholder="ค้นหาตัวชี้วัด หรือ tableName (เช่น s_anc12)...">
        </div>
      </div>

      <div class="panel">
        <div tabindex="0" role="region" aria-label="ตารางตัวชี้วัด HDC จังหวัดเพชรบูรณ์" class="table-wrapper">
          <table class="stats-table">
            <caption>ตัวชี้วัดสุขภาพสำคัญ จังหวัดเพชรบูรณ์ (รหัสจังหวัด 67) พร้อมรหัสตาราง MoPH Open Data API (<code>POST /api/report_data</code>)</caption>
            <thead>
              <tr>
                <th>รหัส KPI</th>
                <th>หมวดยุทธศาสตร์</th>
                <th>ชื่อตัวชี้วัด</th>
                <th>ตาราง Open Data</th>
                <th>พื้นที่ / ปี</th>
                <th>เป้าหมาย</th>
                <th>ผลงาน</th>
                <th>ความคืบหน้า</th>
                <th>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบตัวชี้วัดที่ค้นหา</td></tr>'
                  : filtered
                      .map((k) => {
                        const targetVal = num(k.target_pct);
                        const resultVal = num(k.result_pct);
                        const barWidth = resultVal !== null ? Math.min(100, Math.max(0, resultVal)) : 0;
                        const statusCls =
                          k.status === 'ผ่านเกณฑ์'
                            ? 'ok'
                            : k.status === 'ต่ำกว่าเกณฑ์' || k.status === 'เฝ้าระวัง'
                            ? 'danger'
                            : 'warn';
                        return `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);min-width:110px;">${esc(k.kpi_code)}</th>
                            <td>${esc(k.group_name)}</td>
                            <td>
                              <strong>${esc(k.kpi_name_th)}</strong>
                              ${k.target_pop ? `<span class="sub-en">ผลงาน ${fmtInt(k.result_pop)} / เป้าหมาย ${fmtInt(k.target_pop)}</span>` : ''}
                            </td>
                            <td style="font-family:var(--font-mono);font-size:0.8rem;"><code>${esc(k.hdc_table_name || '—')}</code></td>
                            <td>${esc(k.district_th || 'จังหวัดเพชรบูรณ์')}<span class="sub-en">ปี ${esc(k.fiscal_year)}</span></td>
                            <td class="num">${targetVal !== null ? `${fmtDec(targetVal)}%` : '—'}</td>
                            <td class="num"><strong>${resultVal !== null ? `${fmtDec(resultVal)}` : '—'}</strong></td>
                            <td style="min-width:120px;">
                              <div class="progress-track" aria-hidden="true">
                                <div class="progress-fill ${statusCls}" style="width:${barWidth}%;"></div>
                              </div>
                            </td>
                            <td style="text-align:center;"><span class="pill-status ${statusCls}">${esc(k.status || 'รอซิงค์ API')}</span></td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    `;

    container.querySelector('#hdc-group-select').addEventListener('change', (e) => {
      local.group = e.target.value;
      render();
    });

    container.querySelector('#hdc-search').addEventListener('input', (e) => {
      local.search = e.target.value;
      render();
      const input = container.querySelector('#hdc-search');
      if (input) {
        input.focus();
        input.setSelectionRange(local.search.length, local.search.length);
      }
    });

    container.querySelector('#btn-hdc-export').addEventListener('click', () => {
      const headers = ['kpi_code', 'fiscal_year', 'group_name', 'kpi_name_th', 'hdc_table_name', 'district_th', 'target_pct', 'target_pop', 'result_pop', 'result_pct', 'status'];
      const escCsv = (v) => {
        const s = String(v ?? '');
        return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
      };
      const csv = [headers.join(','), ...filtered.map((r) => headers.map((h) => escCsv(r[h])).join(','))].join('\n');
      const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `phetchabun_hdc_kpis_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('ส่งออกไฟล์ CSV ตัวชี้วัด HDC เรียบร้อยแล้ว');
    });
  }

  return { render };
}
