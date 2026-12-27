/**
 * Source #5 — Custom Reports Public Viewer & CSV Parser Utilities
 * Supports viewing published agency-imported reports, automatic numeric totals,
 * search/filter, CSV export, and RFC-4180 CSV parsing for Admin Report Builder.
 */
import { fmtInt, fmtDec, num } from './calculations.js';

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function safeJsonParse(str, fallback) {
  if (Array.isArray(str)) return str;
  try {
    const parsed = JSON.parse(String(str || ''));
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * RFC-4180 aware CSV/TSV parser supporting Thai UTF-8, quoted values, and BOM removal
 */
export function parseCsvText(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) return { headers: [], rows: [] };

  // Detect delimiter (tab vs comma)
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',') ? '\t' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  if (!rows.length) return { headers: [], rows: [] };

  const headers = rows[0].map((h, idx) => h || `คอลัมน์ ${idx + 1}`);
  const dataRows = rows.slice(1).map((r) => headers.map((_, idx) => r[idx] ?? ''));
  return { headers, rows: dataRows };
}

export function exportCustomReportCsv(report) {
  const cols = safeJsonParse(report.columns_json, []);
  const rows = safeJsonParse(report.rows_json, []);
  const escCsv = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const lines = [cols.map(escCsv).join(','), ...rows.map((r) => r.map(escCsv).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${report.report_code || report.id}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const GEO_LABELS = {
  province: 'ระดับจังหวัด',
  district: 'ระดับอำเภอ',
  subdistrict: 'ระดับตำบล',
  facility: 'ระดับหน่วยบริการ',
};

/**
 * Public Custom Reports Catalog & Interactive Viewer
 */
export function createCustomReportsController({ container, getState, onJumpToAdmin, showToast }) {
  const local = {
    selectedId: '',
    category: 'all',
    search: '',
  };

  function render() {
    if (!container) return;
    const { db } = getState();
    if (!db) return;

    const allPublished = (db.customReports || []).filter(
      (r) => r.published === true || String(r.published).toUpperCase() === 'TRUE'
    );
    const categories = [...new Set(allPublished.map((r) => r.category).filter(Boolean))];
    const q = local.search.trim().toLowerCase();

    const filtered = allPublished.filter((r) => {
      if (local.category !== 'all' && r.category !== local.category) return false;
      if (q) {
        const hay = `${r.report_code} ${r.title_th} ${r.category} ${r.source_agency} ${r.summary_notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.some((r) => String(r.id) === String(local.selectedId))) {
      local.selectedId = filtered[0]?.id || '';
    }
    const activeReport = filtered.find((r) => String(r.id) === String(local.selectedId)) || null;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <h2 style="font-size:1.45rem;">คลังรายงานข้อมูลนำเข้าเอง (แหล่งข้อมูลที่ 5)</h2>
          <p class="lead">รวบรวมรายงานสถิติพิเศษที่หน่วยงานใน จ.เพชรบูรณ์ นำเข้าเอง (สสจ./สสอ./รพ./รพ.สต.) สามารถเพิ่ม ลบ แก้ไข และนำเข้าไฟล์ CSV ได้ในระบบหลังบ้าน</p>
        </div>
        <div class="toolbar-actions">
          <button type="button" id="btn-go-report-builder" class="btn btn-sm btn-primary">+ สร้าง / แก้ไขรายงาน (หลังบ้าน)</button>
        </div>
      </div>

      <div class="table-controls">
        <div class="control-group">
          <select id="crep-cat-select" class="field-select" aria-label="กรองตามหมวดรายงาน">
            <option value="all">ทุกหมวดรายงาน (${allPublished.length})</option>
            ${categories.map((c) => `<option value="${esc(c)}" ${c === local.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}
          </select>
          <input id="crep-search" type="search" class="field-input" value="${esc(local.search)}" placeholder="ค้นหาชื่อรายงานหรือหน่วยงาน...">
        </div>
      </div>

      <div class="charts-grid">
        <aside class="panel col-5" aria-label="รายการรายงานนำเข้าเอง">
          <div class="panel-head">
            <div>
              <h3 class="panel-title">รายการรายงานที่เผยแพร่ (${filtered.length})</h3>
              <p class="panel-desc">คลิกเลือกรายงานเพื่อดูตารางข้อมูลด้านขวา</p>
            </div>
          </div>
          <div class="report-list">
            ${
              filtered.length === 0
                ? '<div style="padding:2rem;text-align:center;color:var(--ink-muted);">ยังไม่มีรายงานที่ตรงกับเงื่อนไข</div>'
                : filtered
                    .map((r) => {
                      const rowCount = safeJsonParse(r.rows_json, []).length;
                      const isActive = String(r.id) === String(local.selectedId);
                      return `
                        <button type="button" class="report-list-item ${isActive ? 'active' : ''}" data-select-report="${esc(r.id)}">
                          <div style="display:flex;justify-content:space-between;gap:0.5rem;align-items:center;">
                            <span class="kpi-tag">${esc(r.report_code || 'CUSTOM')}</span>
                            <span style="font-size:0.75rem;color:var(--ink-muted);">ปี ${esc(r.fiscal_year)} · ${rowCount} แถว</span>
                          </div>
                          <div class="report-list-title">${esc(r.title_th)}</div>
                          <div class="report-list-meta">${esc(r.category)} · ${esc(GEO_LABELS[r.geo_level] || r.geo_level || '')}</div>
                        </button>
                      `;
                    })
                    .join('')
            }
          </div>
        </aside>

        <div class="panel col-7">
          ${activeReport ? renderReportDetail(activeReport) : '<div style="padding:2.5rem;text-align:center;color:var(--ink-muted);">เลือกรายงานจากด้านซ้ายเพื่อแสดงผล</div>'}
        </div>
      </div>
    `;

    container.querySelector('#btn-go-report-builder').addEventListener('click', () => {
      if (onJumpToAdmin) onJumpToAdmin();
    });

    container.querySelector('#crep-cat-select').addEventListener('change', (e) => {
      local.category = e.target.value;
      render();
    });

    container.querySelector('#crep-search').addEventListener('input', (e) => {
      local.search = e.target.value;
      render();
      const input = container.querySelector('#crep-search');
      if (input) {
        input.focus();
        input.setSelectionRange(local.search.length, local.search.length);
      }
    });

    container.querySelectorAll('[data-select-report]').forEach((btn) => {
      btn.addEventListener('click', () => {
        local.selectedId = btn.dataset.selectReport;
        render();
      });
    });

    container.querySelector('#btn-export-custom-csv')?.addEventListener('click', () => {
      if (!activeReport) return;
      exportCustomReportCsv(activeReport);
      showToast(`ส่งออกรายงาน ${activeReport.report_code} เป็น CSV เรียบร้อย`);
    });
  }

  function renderReportDetail(report) {
    const cols = safeJsonParse(report.columns_json, []);
    const rows = safeJsonParse(report.rows_json, []);

    // Detect numeric columns to show summary totals row automatically
    const isNumericCol = cols.map((_, ci) => {
      if (ci === 0) return false;
      const vals = rows.map((r) => r[ci]).filter((v) => v !== '' && v !== null && v !== undefined);
      return vals.length > 0 && vals.every((v) => num(String(v).replaceAll(',', '')) !== null);
    });

    const totals = cols.map((_, ci) => {
      if (!isNumericCol[ci]) return ci === 0 ? 'รวมทั้งหมด' : '';
      return rows.reduce((s, r) => s + (num(String(r[ci]).replaceAll(',', '')) || 0), 0);
    });

    return `
      <div class="panel-head">
        <div>
          <h3 class="panel-title">${esc(report.title_th)}</h3>
          <p class="panel-desc">
            รหัส: <code>${esc(report.report_code)}</code> · หน่วยงาน: ${esc(report.source_agency)} · ปี พ.ศ. ${esc(report.fiscal_year)} · ระดับ: ${esc(GEO_LABELS[report.geo_level] || report.geo_level)}
          </p>
        </div>
        <div class="toolbar-actions">
          <button type="button" id="btn-export-custom-csv" class="btn btn-sm">ส่งออก CSV</button>
          <button type="button" class="btn btn-sm" onclick="window.print()">พิมพ์รายงาน</button>
        </div>
      </div>
      <div tabindex="0" role="region" aria-label="${esc(report.title_th)}" class="table-wrapper">
        <table class="stats-table">
          <thead>
            <tr>
              ${cols.map((c) => `<th>${esc(c)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${
              rows.length === 0
                ? `<tr><td colspan="${Math.max(1, cols.length)}" style="text-align:center;padding:2rem;color:var(--ink-muted);">ยังไม่มีแถวข้อมูลในรายงานนี้</td></tr>`
                : rows
                    .map(
                      (r) => `
                        <tr>
                          ${cols
                            .map((_, ci) => {
                              const raw = r[ci] ?? '';
                              const n = isNumericCol[ci] ? num(String(raw).replaceAll(',', '')) : null;
                              const formatted =
                                n !== null ? (Number.isInteger(n) ? fmtInt(n) : fmtDec(n)) : esc(raw);
                              if (ci === 0) return `<th scope="row">${formatted}</th>`;
                              return `<td class="${isNumericCol[ci] ? 'num' : ''}">${formatted}</td>`;
                            })
                            .join('')}
                        </tr>
                      `
                    )
                    .join('')
            }
            ${
              rows.length > 1 && isNumericCol.some(Boolean)
                ? `
                  <tr class="row-total">
                    ${totals
                      .map((val, ci) => {
                        if (ci === 0) return `<th scope="row">${esc(val)}</th>`;
                        if (!isNumericCol[ci]) return '<td></td>';
                        return `<td class="num">${Number.isInteger(val) ? fmtInt(val) : fmtDec(val)}</td>`;
                      })
                      .join('')}
                  </tr>
                `
                : ''
            }
          </tbody>
        </table>
      </div>
      <div class="table-footnotes">
        ${report.summary_notes ? `<div><strong>หมายเหตุ:</strong> ${esc(report.summary_notes)}</div>` : ''}
        <div class="table-source">บันทึกโดย: ${esc(report.created_by || 'admin')} · อัปเดตล่าสุด: ${esc(report.updated_at || '—')}</div>
      </div>
    `;
  }

  return { render };
}
