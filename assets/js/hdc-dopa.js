/**
 * Strategic Planning Group Health Intelligence (#4 — excl. Budget & Projects),
 * MoPH Open Data (#1), and 6-Source Hub Registry Renderer
 */
import { DEFAULT_CONFIG } from './config.js';
import { fmtInt, fmtDec, num } from './calculations.js';
import { formatThaiDateTime, getThaiDateStr } from './time.js';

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

function getIndicatorUnit(kpi) {
  const name = String(kpi.kpi_name_th || '');
  const tbl = String(kpi.hdc_table_name || '');
  if (tbl === 's_person_pyramid' || name.includes('(คน)')) return ' คน';
  if (name.includes('ร้อยละ') || tbl === 's_dm_control' || tbl === 's_ht_control' || tbl === 's_aged10') return '%';
  if (name.includes('ต่อพัน') || name.includes('ต่อประชากร 1,000')) return '‰';
  if (name.includes('ต่อแสน') || name.includes('แสนคน')) return ' / แสน';
  if (name.includes('ปี')) return ' ปี';
  return '';
}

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
            <span style="font-size:0.75rem;color:var(--ink-muted);">อัปเดต: ${esc(formatThaiDateTime(src.last_synced_at))}</span>
            ${linkHtml}
          </div>
        </article>
      `;
    })
    .join('');
}

/**
 * Strategic Planning Group Health Situation & Indicators Controller (Source #4 + #1)
 * Strictly excludes budget (งบประมาณ) and project (โครงการ) data.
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
    const openDataCount = kpis.filter((k) => k.hdc_table_name && !String(k.hdc_table_name).startsWith('manual')).length;
    const pendingCount = kpis.length - syncedCount;

    const src04 = (db.dataSources || []).find((s) => s.id === 'src-04');
    const strategicUrl = src04?.portal_url || DEFAULT_CONFIG.STRATEGIC_PORTAL_URL;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <h2 style="font-size:1.45rem;">ข้อมูลกลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข จ.เพชรบูรณ์ & MoPH Open Data</h2>
          <p class="lead">
            บูรณาการข้อมูลสถานการณ์สุขภาพ ระบาดวิทยา ปิรามิดประชากร ผู้สูงอายุ (ADL) และตัวชี้วัดยุทธศาสตร์ด้านสุขภาพ จาก<strong>ระบบข้อมูลกลุ่มงานพัฒนายุทธศาสตร์ฯ (#4)</strong> และ <strong>MoPH Open Data API (#1)</strong> รหัสจังหวัด <code>67</code>
          </p>
        </div>
        <div class="toolbar-actions">
          <a href="${esc(strategicUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิดระบบกลุ่มงานยุทธศาสตร์ ↗</a>
          <a href="https://opendata.moph.go.th/" target="_blank" rel="noopener noreferrer" class="btn btn-sm">เปิด MoPH Open Data ↗</a>
          <button type="button" id="btn-hdc-export" class="btn btn-sm btn-primary">ส่งออก CSV ตัวชี้วัด</button>
        </div>
      </div>

      <div class="notice-bar ok" style="margin-bottom:1rem;">
        <div class="notice-content">
          <strong>ขอบเขตข้อมูลแหล่งที่ 4 (ระบบข้อมูลกลุ่มงานพัฒนายุทธศาสตร์สาธารณสุข)</strong>
          <span>ครอบคลุมเฉพาะข้อมูลสถานการณ์สุขภาพ 4 เสาหลัก (พลวัตประชากร/LE, ผู้สูงอายุ ADL, โรค NCDs และภัยสุขภาพเฉพาะพื้นที่) — <strong>ไม่รวมข้อมูลงบประมาณและแผนงาน/โครงการ</strong></span>
        </div>
      </div>

      <div class="kpi-grid">
        <article class="kpi-card">
          <div class="kpi-label"><span>ตัวชี้วัดยุทธศาสตร์สุขภาพทั้งหมด</span><span class="kpi-tag">ยุทธศาสตร์ #4</span></div>
          <div class="kpi-value">${kpis.length}</div>
          <div class="kpi-sub">ครอบคลุม ${groups.length} เสาหลักสถานการณ์สุขภาพ (ไม่รวมงบประมาณ/โครงการ)</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>มีผลดำเนินการแล้ว</span><span class="kpi-tag">Synced</span></div>
          <div class="kpi-value" style="color:var(--accent-birth);">${syncedCount}</div>
          <div class="kpi-sub">เชื่อมโยงฐานสถิติชีพ T-1.5 และผลซิงค์ Open Data</div>
        </article>
        <article class="kpi-card">
          <div class="kpi-label"><span>ตารางเชื่อม MoPH Open Data API</span><span class="kpi-tag">API #1</span></div>
          <div class="kpi-value" style="color:var(--accent-warn);">${openDataCount}</div>
          <div class="kpi-sub">รอซิงค์/รอกรอกผล ${pendingCount} รายการ · กดซิงค์ได้ที่ระบบหลังบ้าน</div>
        </article>
      </div>

      <div class="table-controls">
        <div class="control-group">
          <select id="hdc-group-select" class="field-select" aria-label="กรองตามเสาหลักสถานการณ์สุขภาพ">
            <option value="all">ทุกหมวดสถานการณ์สุขภาพ (${kpis.length})</option>
            ${groups.map((g) => `<option value="${esc(g)}" ${g === local.group ? 'selected' : ''}>${esc(g)}</option>`).join('')}
          </select>
          <input id="hdc-search" type="search" class="field-input" value="${esc(local.search)}" placeholder="ค้นหาตัวชี้วัด หรือตาราง OpenData (เช่น s_dm_control, s_aged10)...">
        </div>
      </div>

      <div class="panel">
        <div tabindex="0" role="region" aria-label="ตารางข้อมูลสถานการณ์สุขภาพและตัวชี้วัดกลุ่มงานยุทธศาสตร์" class="table-wrapper">
          <table class="stats-table">
            <caption>ข้อมูลสถานการณ์สุขภาพและตัวชี้วัดยุทธศาสตร์ จังหวัดเพชรบูรณ์ (รหัสจังหวัด 67 · เฉพาะด้านสุขภาพ ไม่รวมงบประมาณและโครงการ) เชื่อมโยง MoPH Open Data API (<code>POST /api/report_data</code>)</caption>
            <thead>
              <tr>
                <th>รหัสตัวชี้วัด</th>
                <th>เสาหลัก / หมวดข้อมูล</th>
                <th>ชื่อตัวชี้วัดสถานการณ์สุขภาพ</th>
                <th>ตาราง Open Data / แหล่ง</th>
                <th>พื้นที่ / ปี</th>
                <th>เกณฑ์เป้าหมาย</th>
                <th>ผลล่าสุด</th>
                <th>ระดับความคืบหน้า</th>
                <th>สถานะ</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? '<tr><td colspan="9" style="text-align:center;padding:2rem;color:var(--ink-muted);">ไม่พบข้อมูลที่ค้นหา</td></tr>'
                  : filtered
                      .map((k) => {
                        const unit = getIndicatorUnit(k);
                        const isPct = unit === '%';
                        const targetVal = num(k.target_pct);
                        const resultVal = num(k.result_pct);
                        const barWidth =
                          resultVal !== null
                            ? isPct
                              ? Math.min(100, Math.max(0, resultVal))
                              : targetVal && targetVal > 0
                              ? Math.min(100, Math.max(0, (resultVal / targetVal) * 100))
                              : 100
                            : 0;
                        const statusCls =
                          k.status === 'ผ่านเกณฑ์' || k.status === 'ซิงค์แล้ว'
                            ? 'ok'
                            : k.status === 'ต่ำกว่าเกณฑ์' || k.status === 'เฝ้าระวัง'
                            ? 'danger'
                            : 'warn';
                        return `
                          <tr>
                            <th scope="row" style="font-family:var(--font-mono);min-width:120px;">${esc(k.kpi_code)}</th>
                            <td>${esc(k.group_name)}</td>
                            <td>
                              <strong>${esc(k.kpi_name_th)}</strong>
                              ${k.target_pop ? `<span class="sub-en">จำนวน/ผลงาน ${fmtInt(k.result_pop)} · ฐานเป้าหมาย ${fmtInt(k.target_pop)}</span>` : ''}
                            </td>
                            <td style="font-family:var(--font-mono);font-size:0.8rem;"><code>${esc(k.hdc_table_name || '—')}</code></td>
                            <td>${esc(k.district_th || 'จังหวัดเพชรบูรณ์')}<span class="sub-en">ปี ${esc(k.fiscal_year)}</span></td>
                            <td class="num">${targetVal !== null ? `${fmtDec(targetVal)}${esc(unit)}` : 'เทียบ YoY'}</td>
                            <td class="num"><strong>${resultVal !== null ? `${unit === ' คน' ? fmtInt(resultVal) : fmtDec(resultVal)}${esc(unit)}` : '—'}</strong></td>
                            <td style="min-width:115px;">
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
      a.download = `phetchabun_strategic_health_${getThaiDateStr()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('ส่งออกไฟล์ CSV ข้อมูลกลุ่มงานยุทธศาสตร์เรียบร้อยแล้ว');
    });
  }

  return { render };
}
