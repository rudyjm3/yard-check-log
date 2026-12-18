/* =========================================================
   operations.js
   Dashboard summary (Popular LE + Penske/markdown alerts),
   Penske check-in/out confirmation, markdown log + weekly
   review, and weekly 1:1s. Loaded after app.js.
   ========================================================= */

/* -------------------------
   Shared helpers
------------------------- */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(value) {
  const num = Number(value || 0);
  return num.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function formatShortDate(isoDate) {
  if (!isoDate) return '';
  const date = new Date(`${String(isoDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function formatTime12h(time) {
  if (!time) return '';
  const [h, m] = String(time).split(':');
  const hours = parseInt(h, 10);
  if (Number.isNaN(hours)) return time;
  return `${hours % 12 || 12}:${m} ${hours >= 12 ? 'PM' : 'AM'}`;
}

function todayIso() {
  return formatAsYyyyMmDd(new Date());
}

// Monday-Sunday range, offset by whole weeks from the current week
function getWeekRangeFromOffset(offsetWeeks = 0) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) + offsetWeeks * 7);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: formatAsYyyyMmDd(monday), end: formatAsYyyyMmDd(sunday) };
}

// Whole weeks between the current week and the week containing isoDate
function weekOffsetForDate(isoDate) {
  const target = weekRangeForDate(isoDate);
  const current = getWeekRangeFromOffset(0);
  return Math.round((new Date(`${target.start}T00:00:00`) - new Date(`${current.start}T00:00:00`)) / (7 * 86400000));
}

function weekRangeForDate(isoDate) {
  const date = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(date.getTime())) return getWeekRangeFromOffset(0);
  const monday = new Date(date);
  monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: formatAsYyyyMmDd(monday), end: formatAsYyyyMmDd(sunday) };
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  let data;
  try {
    data = await response.json();
  } catch (e) {
    throw new Error(`Unexpected response from server (${response.status})`);
  }
  if (!response.ok || data.status === 'error') {
    throw new Error(data.message || `Request failed (${response.status})`);
  }
  return data;
}

function postData(url, fields) {
  const body = fields instanceof FormData ? fields : new FormData();
  if (!(fields instanceof FormData)) {
    Object.entries(fields).forEach(([key, value]) => body.append(key, value ?? ''));
  }
  return fetchJson(url, { method: 'POST', body });
}

let opsToastTimer = null;
function showOpsToast(message, isError = false) {
  const toast = document.getElementById('ops-toast');
  if (!toast) return;
  toast.textContent = message;
  toast.classList.toggle('is-error', isError);
  toast.classList.add('show');
  clearTimeout(opsToastTimer);
  opsToastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function showOpsSection(sectionId) {
  hideAllSections();
  document.getElementById(sectionId).style.display = 'block';
  if (typeof closeActiveInspectionModal === 'function') closeActiveInspectionModal({ resetForm: true });
  if (typeof hideInspectionSuccess === 'function') hideInspectionSuccess();
  setActiveMenuItem();
  const container = document.getElementById('main-content-container');
  if (container) container.scrollTo({ top: 0 });
}

function fillAssociateNames(names = []) {
  const list = document.getElementById('associate-names');
  if (list) {
    list.innerHTML = names.map(name => `<option value="${escapeHtml(name)}"></option>`).join('');
  }
  ['markdown-filter-associate', 'one-on-one-filter-associate'].forEach((id) => {
    const select = document.getElementById(id);
    if (!select) return;
    const current = select.value;
    select.innerHTML = '<option value="">All associates</option>' +
      names.map(name => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    if (names.includes(current)) select.value = current;
  });
}

function openPrintWindow(title, bodyHtml) {
  const win = window.open('', '_blank');
  if (!win) {
    showOpsToast('Allow pop-ups for this site to print.', true);
    return;
  }
  win.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escapeHtml(title)}</title>
    <style>
      body { font-family: Arial, sans-serif; color: #222; margin: 24px; font-size: 12px; }
      h1 { font-size: 20px; margin: 0 0 4px; }
      h2 { font-size: 15px; margin: 18px 0 6px; border-bottom: 1px solid #999; padding-bottom: 3px; }
      .meta { color: #555; margin-bottom: 12px; }
      table { width: 100%; border-collapse: collapse; margin-top: 6px; }
      th, td { border: 1px solid #bbb; padding: 5px 6px; text-align: left; vertical-align: top; }
      th { background: #eee; }
      .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 16px; }
      .grid div span { font-weight: bold; }
      .note { white-space: pre-wrap; border: 1px solid #ccc; min-height: 32px; padding: 5px; margin-bottom: 8px; }
      .label { font-weight: bold; margin-top: 6px; }
      @media print { body { margin: 0; } }
    </style></head><body>${bodyHtml}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

/* -------------------------
   Dashboard summary
------------------------- */

async function loadDashboardSummary() {
  const wrapper = document.getElementById('popular-le-card-wrapper');
  try {
    const data = await fetchJson('dashboard_summary.php');
    renderPopularEquipment(data.popular_equipment || []);

    currentOpsAlerts = [];
    if (data.pending_penske > 0) {
      currentOpsAlerts.push({
        title: 'Penske Hiker',
        description: `There ${data.pending_penske === 1 ? 'is 1 Penske hiker submission' : `are ${data.pending_penske} Penske hiker submissions`} to confirm.`,
        buttonLabel: 'Confirm Penske',
        onClick: () => showPenske(),
      });
    }
    if (data.pending_markdowns > 0) {
      currentOpsAlerts.push({
        title: 'Rental Markdown',
        description: `There ${data.pending_markdowns === 1 ? 'is 1 markdown' : `are ${data.pending_markdowns} markdowns`} to review.`,
        buttonLabel: 'Review Markdowns',
        onClick: () => showMarkdowns({ status: 'pending', associate: '', weekOf: data.oldest_pending_markdown_date }),
      });
    }
    displayDiscrepancyAlerts();
  } catch (error) {
    console.error('Dashboard summary failed:', error);
    if (wrapper) wrapper.innerHTML = '<p class="popular-le-empty">Unable to load this week\'s rentals.</p>';
  }
}

function renderPopularEquipment(items) {
  const wrapper = document.getElementById('popular-le-card-wrapper');
  if (!wrapper) return;
  if (!items.length) {
    wrapper.innerHTML = '<p class="popular-le-empty">No rentals logged in yard checks this week yet.</p>';
    return;
  }
  wrapper.innerHTML = items.map(item => {
    const image = item.image_url
      ? `<img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.equipment_name)}">`
      : '<i class="fa-solid fa-tractor" aria-hidden="true"></i>';
    const days = Number(item.days_rented);
    return `
      <div class="popular-le-card">
        <div class="le-img-wrapper">${image}</div>
        <div class="le-info-wrapper">
          <p class="le-name">${escapeHtml(item.equipment_name)}</p>
          <p class="le-unit">Unit ${escapeHtml(item.unit_id)}</p>
          <p class="le-days-rented"><span>${days}</span> day${days === 1 ? '' : 's'} rented</p>
        </div>
      </div>`;
  }).join('');
}

/* -------------------------
   Penske check-in/out
------------------------- */

function showPenske() {
  showOpsSection('penske-section');
  loadPenske();
}

async function loadPenske() {
  const list = document.getElementById('penske-list');
  const status = document.getElementById('penske-filter-status').value;
  try {
    const data = await fetchJson(`penske.php?status=${encodeURIComponent(status)}&limit=100`);
    renderPenske(data.transactions || [], status);
  } catch (error) {
    list.innerHTML = `<p class="ops-empty">Unable to load Penske submissions: ${escapeHtml(error.message)}</p>`;
  }
}

function renderPenske(rows, status) {
  const list = document.getElementById('penske-list');
  if (!rows.length) {
    list.innerHTML = `<p class="ops-empty">${status === 'pending' ? 'Nothing waiting for confirmation.' : 'No Penske submissions yet.'}</p>`;
    return;
  }
  list.innerHTML = rows.map(row => {
    const typeLabel = row.transaction_type === 'pickup' ? 'Pick-Up' : 'Drop-Off';
    const isPending = row.status === 'pending';
    const footer = isPending
      ? `<form class="ops-inline-form penske-confirm-form" data-id="${row.id}">
           <input type="text" name="confirmed_by" placeholder="Your name" required aria-label="Confirmed by">
           <button type="submit">Confirm</button>
           <button type="button" class="ops-btn-danger" data-action="delete-penske" data-id="${row.id}">Delete</button>
         </form>`
      : `<p class="ops-card-meta">Confirmed by <strong>${escapeHtml(row.confirmed_by)}</strong> on ${escapeHtml(formatShortDate(row.confirmed_at))}</p>`;
    return `
      <div class="ops-card ${isPending ? 'is-pending' : 'is-done'}">
        <div class="ops-card-header">
          <p class="ops-card-title"><i class="fa-solid fa-truck"></i> Truck ${escapeHtml(row.truck_number)} &middot; ${typeLabel}</p>
          <span class="ops-badge ${isPending ? 'badge-pending' : 'badge-valid'}">${isPending ? 'Needs confirmation' : 'Confirmed'}</span>
        </div>
        <div class="ops-card-grid">
          <p><span>When</span>${escapeHtml(formatShortDate(row.transaction_date))} ${escapeHtml(formatTime12h(row.transaction_time))}</p>
          <p><span>Hiker</span>${escapeHtml(row.hiker_name)}</p>
          <p><span>Odometer</span>${row.odometer_reading ? Number(row.odometer_reading).toLocaleString() : '&mdash;'}</p>
          <p><span>Fuel</span>${escapeHtml(row.fuel_level || '—')}</p>
          <p><span>Towing #</span>${escapeHtml(row.towing_number || '—')}</p>
          <p><span>Check-out complete</span>${row.transaction_type === 'pickup' ? 'Yes' : 'No'}</p>
        </div>
        ${row.notes ? `<p class="ops-card-notes">${escapeHtml(row.notes)}</p>` : ''}
        ${footer}
      </div>`;
  }).join('');
}

function bindPenske() {
  document.getElementById('penske-filter-status').addEventListener('change', loadPenske);
  const list = document.getElementById('penske-list');
  list.addEventListener('submit', async (event) => {
    const form = event.target.closest('.penske-confirm-form');
    if (!form) return;
    event.preventDefault();
    try {
      const data = await postData('penske.php', { action: 'confirm', id: form.dataset.id, confirmed_by: form.confirmed_by.value });
      showOpsToast(data.message);
      loadPenske();
      loadDashboardSummary();
    } catch (error) {
      showOpsToast(error.message, true);
    }
  });
  list.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-action="delete-penske"]');
    if (!button) return;
    if (!window.confirm('Delete this Penske submission?')) return;
    try {
      const data = await postData('penske.php', { action: 'delete', id: button.dataset.id });
      showOpsToast(data.message);
      loadPenske();
      loadDashboardSummary();
    } catch (error) {
      showOpsToast(error.message, true);
    }
  });
}

/* -------------------------
   Markdowns
------------------------- */

let markdownWeekOffset = 0;
let markdownOptions = { reasons: {}, training_issues: {} };
let markdownRows = [];
let markdownLastData = null;

function showMarkdowns(options = {}) {
  showOpsSection('markdowns-section');
  if (options.status !== undefined) {
    document.getElementById('markdown-filter-status').value = options.status;
  }
  if (options.associate !== undefined) {
    document.getElementById('markdown-filter-associate').value = options.associate;
  }
  if (options.weekOf) {
    markdownWeekOffset = weekOffsetForDate(options.weekOf);
  }
  if (options.openForm) {
    openMarkdownForm();
  }
  loadMarkdowns();
}

function fillMarkdownReasonSelect() {
  const select = document.getElementById('markdown-reason');
  const current = select.value;
  select.innerHTML = '<option value="">Select a reason</option>' +
    Object.entries(markdownOptions.reasons || {}).map(([key, label]) => `<option value="${key}">${escapeHtml(label)}</option>`).join('');
  select.value = current;
}

async function loadMarkdowns() {
  const { start, end } = getWeekRangeFromOffset(markdownWeekOffset);
  document.getElementById('markdown-week-label').textContent = formatWeekRangeLabel(start, end);
  const associate = document.getElementById('markdown-filter-associate').value;
  const status = document.getElementById('markdown-filter-status').value;
  const params = new URLSearchParams({ start, end, associate, status });
  try {
    const data = await fetchJson(`markdowns.php?${params}`);
    markdownOptions = { reasons: data.reasons, training_issues: data.training_issues };
    markdownRows = data.markdowns || [];
    markdownLastData = data;
    fillMarkdownReasonSelect();
    fillAssociateNames(data.associates || []);
    renderMarkdownSummary(data);
    renderMarkdownList(markdownRows);
  } catch (error) {
    document.getElementById('markdown-list').innerHTML = `<p class="ops-empty">Unable to load markdowns: ${escapeHtml(error.message)}</p>`;
  }
}

function renderMarkdownSummary(data) {
  const dept = data.department || {};
  const byAssociate = data.by_associate || [];
  const issues = (dept.training_issues || []).map(i => `<li>${escapeHtml(i.label)}: <strong>${i.count}</strong></li>`).join('');
  const associateRows = byAssociate.map(a => `
    <tr>
      <td>${escapeHtml(a.associate_name)}</td>
      <td>${Number(a.count)}</td>
      <td>${formatMoney(a.total)}</td>
      <td>${Number(a.pending)}</td>
      <td>${Number(a.invalid)}</td>
      <td>${Number(a.training_flags)}</td>
    </tr>`).join('');
  document.getElementById('markdown-summary').innerHTML = `
    <div class="ops-stat-row">
      <div class="ops-stat"><p class="ops-stat-value">${formatMoney(dept.total)}</p><p class="ops-stat-label">Department markdowns</p></div>
      <div class="ops-stat"><p class="ops-stat-value">${dept.count || 0}</p><p class="ops-stat-label">Markdowns logged</p></div>
      <div class="ops-stat"><p class="ops-stat-value">${dept.pending || 0}</p><p class="ops-stat-label">Need review</p></div>
      <div class="ops-stat"><p class="ops-stat-value">${dept.invalid || 0} <small>(${formatMoney(dept.invalid_total)})</small></p><p class="ops-stat-label">Not valid</p></div>
      <div class="ops-stat"><p class="ops-stat-value">${dept.training_flags || 0}</p><p class="ops-stat-label">Training issues</p></div>
    </div>
    ${byAssociate.length ? `
      <div class="ops-summary-columns">
        <table class="ops-table">
          <thead><tr><th>Associate</th><th>Count</th><th>Total</th><th>Pending</th><th>Not valid</th><th>Training</th></tr></thead>
          <tbody>${associateRows}</tbody>
        </table>
        ${issues ? `<div class="ops-issue-list"><p class="ops-stat-label">Training issues this week</p><ul>${issues}</ul></div>` : ''}
      </div>` : ''}`;
}

function markdownStatusBadge(status) {
  if (status === 'valid') return '<span class="ops-badge badge-valid">Valid</span>';
  if (status === 'invalid') return '<span class="ops-badge badge-invalid">Not valid</span>';
  return '<span class="ops-badge badge-pending">Needs review</span>';
}

function renderMarkdownList(rows) {
  const list = document.getElementById('markdown-list');
  if (!rows.length) {
    list.innerHTML = '<p class="ops-empty">No markdowns match this week and filter.</p>';
    return;
  }
  const issueOptions = Object.entries(markdownOptions.training_issues || {});
  list.innerHTML = rows.map(row => {
    const reasonLabel = (markdownOptions.reasons || {})[row.reason_category] || row.reason_category;
    const issueSelect = issueOptions.map(([key, label]) =>
      `<option value="${key}" ${row.training_issue === key ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('');
    return `
      <div class="ops-card ${row.review_status === 'pending' ? 'is-pending' : 'is-done'}">
        <div class="ops-card-header">
          <p class="ops-card-title">RA ${escapeHtml(row.rental_agreement_number)} &middot; ${formatMoney(row.amount)}</p>
          ${markdownStatusBadge(row.review_status)}
        </div>
        <div class="ops-card-grid">
          <p><span>Date</span>${escapeHtml(formatShortDate(row.markdown_date))}</p>
          <p><span>Associate</span>${escapeHtml(row.associate_name)}</p>
          <p><span>Reason</span>${escapeHtml(reasonLabel)}</p>
        </div>
        ${row.reason_details ? `<p class="ops-card-notes">${escapeHtml(row.reason_details)}</p>` : ''}
        <form class="ops-inline-form markdown-review-form" data-id="${row.id}">
          <label>Review
            <select name="review_status">
              <option value="pending" ${row.review_status === 'pending' ? 'selected' : ''}>Needs review</option>
              <option value="valid" ${row.review_status === 'valid' ? 'selected' : ''}>Valid</option>
              <option value="invalid" ${row.review_status === 'invalid' ? 'selected' : ''}>Not valid</option>
            </select>
          </label>
          <label>Training issue
            <select name="training_issue">${issueSelect}</select>
          </label>
          <input type="text" name="review_notes" placeholder="Review notes" value="${escapeHtml(row.review_notes || '')}" aria-label="Review notes">
          <button type="submit">Save Review</button>
          <button type="button" data-action="edit-markdown" data-id="${row.id}">Edit</button>
          <button type="button" class="ops-btn-danger" data-action="delete-markdown" data-id="${row.id}">Delete</button>
        </form>
      </div>`;
  }).join('');
}

function openMarkdownForm(row = null) {
  const form = document.getElementById('markdown-form');
  form.reset();
  form.elements.id.value = row ? row.id : '';
  document.getElementById('markdown-form-title').textContent = row ? 'Edit Markdown' : 'Log a Markdown';
  form.markdown_date.value = row ? row.markdown_date : todayIso();
  if (row) {
    form.rental_agreement_number.value = row.rental_agreement_number;
    form.associate_name.value = row.associate_name;
    form.amount.value = row.amount;
    form.reason_category.value = row.reason_category;
    form.reason_details.value = row.reason_details || '';
  }
  form.style.display = 'block';
  form.rental_agreement_number.focus();
}

function closeMarkdownForm() {
  const form = document.getElementById('markdown-form');
  form.reset();
  form.style.display = 'none';
}

function printMarkdownWeek() {
  if (!markdownLastData) return;
  const { start, end } = markdownLastData;
  // Totals from the rows being printed, so they match the table when a filter is on
  const totals = markdownRows.reduce((acc, row) => {
    acc.count += 1;
    acc.total += Number(row.amount || 0);
    if (row.review_status === 'invalid') acc.invalid += 1;
    if (row.training_issue && row.training_issue !== 'none') acc.training += 1;
    return acc;
  }, { count: 0, total: 0, invalid: 0, training: 0 });
  const associateFilter = document.getElementById('markdown-filter-associate').value;
  const statusSelect = document.getElementById('markdown-filter-status');
  const filters = [
    associateFilter ? `Associate: ${associateFilter}` : '',
    statusSelect.value ? `Status: ${statusSelect.options[statusSelect.selectedIndex].text}` : '',
  ].filter(Boolean).join(' &middot; ');
  const rows = markdownRows.map(row => `
    <tr>
      <td>${escapeHtml(row.markdown_date)}</td>
      <td>${escapeHtml(row.rental_agreement_number)}</td>
      <td>${escapeHtml(row.associate_name)}</td>
      <td>${escapeHtml((markdownOptions.reasons || {})[row.reason_category] || row.reason_category)}${row.reason_details ? `<br><em>${escapeHtml(row.reason_details)}</em>` : ''}</td>
      <td>${formatMoney(row.amount)}</td>
      <td>${row.review_status === 'valid' ? 'Valid' : row.review_status === 'invalid' ? 'Not valid' : 'Needs review'}</td>
      <td>${row.training_issue && row.training_issue !== 'none' ? escapeHtml(markdownOptions.training_issues[row.training_issue] || row.training_issue) : ''}${row.review_notes ? `<br>${escapeHtml(row.review_notes)}` : ''}</td>
    </tr>`).join('');
  openPrintWindow('Markdown Review', `
    <h1>Rental Markdown Review</h1>
    <p class="meta">${escapeHtml(formatWeekRangeLabel(start, end))}${filters ? ` &middot; Filtered by ${escapeHtml(filters).replace(/&amp;middot;/g, '&middot;')}` : ' &middot; All associates'}</p>
    <p class="meta">${totals.count} markdowns &middot; ${formatMoney(totals.total)} total &middot; ${totals.invalid} not valid &middot; ${totals.training} training issues</p>
    <table>
      <thead><tr><th>Date</th><th>RA #</th><th>Associate</th><th>Reason</th><th>Amount</th><th>Review</th><th>Training / Notes</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">No markdowns this week.</td></tr>'}</tbody>
    </table>`);
}

function bindMarkdowns() {
  const form = document.getElementById('markdown-form');
  document.getElementById('markdown-log-toggle').addEventListener('click', () => {
    if (form.style.display === 'none') openMarkdownForm(); else closeMarkdownForm();
  });
  document.getElementById('markdown-form-cancel').addEventListener('click', closeMarkdownForm);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    fields.append('action', 'save');
    try {
      const data = await postData('markdowns.php', fields);
      showOpsToast(data.message);
      // Jump to the week the markdown belongs to so it shows in the list
      markdownWeekOffset = weekOffsetForDate(form.markdown_date.value);
      closeMarkdownForm();
      loadMarkdowns();
      loadDashboardSummary();
    } catch (error) {
      showOpsToast(error.message, true);
    }
  });

  document.getElementById('markdown-prev-week').addEventListener('click', () => { markdownWeekOffset -= 1; loadMarkdowns(); });
  document.getElementById('markdown-next-week').addEventListener('click', () => { markdownWeekOffset += 1; loadMarkdowns(); });
  document.getElementById('markdown-print-week').addEventListener('click', printMarkdownWeek);
  document.getElementById('markdown-filter-associate').addEventListener('change', loadMarkdowns);
  document.getElementById('markdown-filter-status').addEventListener('change', loadMarkdowns);

  const list = document.getElementById('markdown-list');
  list.addEventListener('submit', async (event) => {
    const reviewForm = event.target.closest('.markdown-review-form');
    if (!reviewForm) return;
    event.preventDefault();
    try {
      const data = await postData('markdowns.php', {
        action: 'review',
        id: reviewForm.dataset.id,
        review_status: reviewForm.review_status.value,
        training_issue: reviewForm.training_issue.value,
        review_notes: reviewForm.review_notes.value,
      });
      showOpsToast(data.message);
      loadMarkdowns();
      loadDashboardSummary();
    } catch (error) {
      showOpsToast(error.message, true);
    }
  });
  list.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const id = button.dataset.id;
    if (button.dataset.action === 'edit-markdown') {
      const row = markdownRows.find(r => String(r.id) === String(id));
      if (row) openMarkdownForm(row);
    } else if (button.dataset.action === 'delete-markdown') {
      if (!window.confirm('Delete this markdown?')) return;
      try {
        const data = await postData('markdowns.php', { action: 'delete', id });
        showOpsToast(data.message);
        loadMarkdowns();
        loadDashboardSummary();
      } catch (error) {
        showOpsToast(error.message, true);
      }
    }
  });
}

/* -------------------------
   Weekly 1:1s
------------------------- */

let oneOnOneRows = [];
let oneOnOneMetrics = null;
let oneOnOneMetricsTimer = null;
let oneOnOneMetricsRequestId = 0;

function showOneOnOnes() {
  showOpsSection('one-on-ones-section');
  loadOneOnOnes();
}

async function loadOneOnOnes() {
  const list = document.getElementById('one-on-one-list');
  const associate = document.getElementById('one-on-one-filter-associate').value;
  try {
    const data = await fetchJson(`one_on_ones.php?${new URLSearchParams({ associate, limit: 100 })}`);
    oneOnOneRows = data.one_on_ones || [];
    fillAssociateNames(data.associates || []);
    renderOneOnOneList();
  } catch (error) {
    list.innerHTML = `<p class="ops-empty">Unable to load 1:1s: ${escapeHtml(error.message)}</p>`;
  }
}

function renderOneOnOneList() {
  const list = document.getElementById('one-on-one-list');
  if (!oneOnOneRows.length) {
    list.innerHTML = '<p class="ops-empty">No 1:1s saved yet. Start one with the button above.</p>';
    return;
  }
  list.innerHTML = oneOnOneRows.map(row => {
    const md = (row.markdown_snapshot && row.markdown_snapshot.associate) || {};
    return `
      <div class="ops-card ops-card-compact">
        <div class="ops-card-header">
          <p class="ops-card-title">${escapeHtml(row.associate_name)} &middot; ${escapeHtml(formatWeekRangeLabel(row.week_start, row.week_end))}</p>
          <span class="ops-card-meta">Met ${escapeHtml(formatShortDate(row.meeting_date))}${row.ds_name ? ` with ${escapeHtml(row.ds_name)}` : ''}</span>
        </div>
        <p class="ops-card-meta">Markdowns that week: ${md.count || 0} (${formatMoney(md.total)})${md.invalid ? `, ${md.invalid} not valid` : ''}</p>
        <div class="ops-inline-form">
          <button type="button" data-action="open-ooo" data-id="${row.id}">Open</button>
          <button type="button" data-action="print-ooo" data-id="${row.id}">Print</button>
          <button type="button" class="ops-btn-danger" data-action="delete-ooo" data-id="${row.id}">Delete</button>
        </div>
      </div>`;
  }).join('');
}

function updateSalesDifference() {
  const form = document.getElementById('one-on-one-form');
  const plan = parseFloat(form.sales_plan.value) || 0;
  const actual = parseFloat(form.actual_sales.value) || 0;
  const output = document.getElementById('ooo-sales-difference');
  const diff = actual - plan;
  output.textContent = `${diff < 0 ? '-' : ''}${formatMoney(Math.abs(diff))}`;
  output.classList.toggle('goal-missed', diff < 0 && (plan || actual));
  output.classList.toggle('goal-met', diff >= 0 && Boolean(plan || actual));
  renderOneOnOneMetrics();
}

function applyGoalHighlight(input) {
  const value = parseFloat(input.value);
  input.classList.remove('goal-met', 'goal-missed');
  if (Number.isNaN(value)) return;
  if (input.dataset.goalMin) input.classList.add(value >= parseFloat(input.dataset.goalMin) ? 'goal-met' : 'goal-missed');
  if (input.dataset.goalMax) input.classList.add(value <= parseFloat(input.dataset.goalMax) ? 'goal-met' : 'goal-missed');
}

function scheduleOneOnOneMetrics() {
  clearTimeout(oneOnOneMetricsTimer);
  oneOnOneMetricsTimer = setTimeout(loadOneOnOneMetrics, 350);
}

async function loadOneOnOneMetrics() {
  const form = document.getElementById('one-on-one-form');
  const associate = form.associate_name.value.trim();
  const start = form.week_start.value;
  const end = form.week_end.value;
  if (!start || !end) return;
  const requestId = ++oneOnOneMetricsRequestId;
  try {
    const data = await fetchJson(`one_on_ones.php?${new URLSearchParams({ metrics: 1, associate, start, end })}`);
    // A newer request was started (associate or week changed); ignore this one
    if (requestId !== oneOnOneMetricsRequestId) return;
    oneOnOneMetrics = data;
    renderOneOnOneMetrics();
    renderPreviousOneOnOne();
  } catch (error) {
    if (requestId !== oneOnOneMetricsRequestId) return;
    document.getElementById('ooo-markdown-metrics').innerHTML = `<p class="ops-empty">Unable to load markdown totals: ${escapeHtml(error.message)}</p>`;
  }
}

function markdownPercentOfSales(total) {
  const actual = parseFloat(document.getElementById('one-on-one-form').actual_sales.value);
  if (!actual || actual <= 0) return null;
  return (Number(total || 0) / actual) * 100;
}

function renderOneOnOneMetrics() {
  const target = document.getElementById('ooo-markdown-metrics');
  if (!oneOnOneMetrics) return;
  const { associate, department } = oneOnOneMetrics.markdowns || {};
  const deptPct = markdownPercentOfSales(department && department.total);
  const assocIssues = associate && associate.training_issues && associate.training_issues.length
    ? `<p class="ops-card-meta">Training issues flagged: ${associate.training_issues.map(i => `${escapeHtml(i.label)} (${i.count})`).join(', ')}</p>`
    : '';
  target.innerHTML = `
    <div class="ops-stat-row">
      ${associate ? `
        <div class="ops-stat"><p class="ops-stat-value">${formatMoney(associate.total)}</p><p class="ops-stat-label">Associate markdowns (${associate.count})</p></div>
        <div class="ops-stat"><p class="ops-stat-value">${associate.invalid}</p><p class="ops-stat-label">Associate not valid (${formatMoney(associate.invalid_total)})</p></div>
        <div class="ops-stat"><p class="ops-stat-value">${associate.pending}</p><p class="ops-stat-label">Associate still to review</p></div>
      ` : '<div class="ops-stat"><p class="ops-stat-label">Enter the associate name to see their markdowns.</p></div>'}
      <div class="ops-stat"><p class="ops-stat-value">${formatMoney(department && department.total)}</p><p class="ops-stat-label">Department markdowns (${(department && department.count) || 0})</p></div>
      <div class="ops-stat"><p class="ops-stat-value">${deptPct === null ? '&mdash;' : `${deptPct.toFixed(2)}%`}</p><p class="ops-stat-label">Logged markdowns as % of actual sales</p></div>
    </div>
    ${assocIssues}`;
}

function renderPreviousOneOnOne() {
  const box = document.getElementById('ooo-previous');
  const prev = oneOnOneMetrics && oneOnOneMetrics.previous;
  const form = document.getElementById('one-on-one-form');
  if (!prev || String(prev.id) === String(form.elements.id.value)) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const notes = prev.notes || {};
  const item = (label, value) => (value ? `<p><strong>${label}:</strong> ${escapeHtml(value)}</p>` : '');
  const body = item('Associate actions', notes.associate_actions) + item('Rental Center actions', notes.rc_actions) + item('Roadblocks', notes.roadblocks);
  box.innerHTML = `<p class="ops-stat-label">Last 1:1 (${escapeHtml(formatWeekRangeLabel(prev.week_start, prev.week_end))}) follow-up</p>${body || '<p>No action items were recorded.</p>'}`;
  box.style.display = 'block';
}

function openOneOnOneForm(row = null) {
  const form = document.getElementById('one-on-one-form');
  form.reset();
  form.querySelectorAll('.goal-met, .goal-missed').forEach(el => el.classList.remove('goal-met', 'goal-missed'));
  oneOnOneMetrics = null;
  oneOnOneMetricsRequestId += 1; // drop any response still in flight for the previous form
  document.getElementById('ooo-markdown-metrics').innerHTML = '<p class="ops-empty">Loading markdown totals...</p>';
  form.elements.id.value = row ? row.id : '';
  document.getElementById('one-on-one-form-title').textContent = row ? `Weekly 1:1 with ${row.associate_name}` : 'New Weekly 1:1';

  if (row) {
    form.meeting_date.value = row.meeting_date;
    form.week_start.value = row.week_start;
    form.week_end.value = row.week_end;
    form.ds_name.value = row.ds_name || '';
    form.associate_name.value = row.associate_name;
    Object.entries({ ...(row.metrics || {}), ...(row.notes || {}) }).forEach(([key, value]) => {
      if (form.elements[key]) form.elements[key].value = value ?? '';
    });
  } else {
    // Default to last week, since 1:1s review a finished week
    const lastWeek = getWeekRangeFromOffset(-1);
    form.meeting_date.value = todayIso();
    form.week_start.value = lastWeek.start;
    form.week_end.value = lastWeek.end;
  }
  form.querySelectorAll('[data-goal-min], [data-goal-max]').forEach(applyGoalHighlight);
  form.style.display = 'block';
  updateSalesDifference();
  loadOneOnOneMetrics();
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function closeOneOnOneForm() {
  const form = document.getElementById('one-on-one-form');
  form.reset();
  form.style.display = 'none';
}

function buildOneOnOnePrintHtml(data) {
  const m = data.metrics || {};
  const n = data.notes || {};
  const md = data.markdown_snapshot || {};
  const assoc = md.associate || {};
  const dept = md.department || {};
  const plan = parseFloat(m.sales_plan) || 0;
  const actual = parseFloat(m.actual_sales) || 0;
  const field = (label, value) => `<div>${label}: <span>${escapeHtml(value ?? '') || '&mdash;'}</span></div>`;
  const note = (label, value) => `<p class="label">${label}</p><div class="note">${escapeHtml(value || '')}</div>`;
  return `
    <h1>Rental Associate Weekly 1:1</h1>
    <p class="meta">${escapeHtml(data.associate_name)} &middot; Week of ${escapeHtml(formatWeekRangeLabel(data.week_start, data.week_end))} &middot; Met ${escapeHtml(formatShortDate(data.meeting_date))}${data.ds_name ? ` &middot; DS: ${escapeHtml(data.ds_name)}` : ''}</p>
    <h2>Sales Summary</h2>
    <div class="grid">
      ${field('D78 sales plan', plan ? formatMoney(plan) : '')}
      ${field('Actual sales', actual ? formatMoney(actual) : '')}
      ${field('Difference', plan || actual ? formatMoney(actual - plan) : '')}
    </div>
    <h2>Markdowns (from the markdown log)</h2>
    <div class="grid">
      ${field('Associate markdowns', `${assoc.count || 0} / ${formatMoney(assoc.total)}`)}
      ${field('Associate not valid', `${assoc.invalid || 0} / ${formatMoney(assoc.invalid_total)}`)}
      ${field('Department markdowns', `${dept.count || 0} / ${formatMoney(dept.total)}`)}
    </div>
    <h2>Rental Center Metrics</h2>
    <div class="grid">
      ${field('Staffing AvF %', m.avf)}
      ${field('Contracts created', m.contracts_created)}
      ${field('Contracts closed out', m.contracts_closed)}
      ${field('DP % (store, goal 85%)', m.dp_store)}
      ${field('DP % (associate, goal 85%)', m.dp_associate)}
      ${field('VOC - LTRA % (goal 85%)', m.voc_ltra)}
      ${field('Rental GET % (goal 85%)', m.rental_get)}
      ${field('ROPIS prep % (goal 85%)', m.ropis)}
      ${field('Total markdowns % (goal 3%)', m.markdowns_pct)}
      ${field('Critical down tools w/o parts', m.critical_down)}
      ${field('Tech contract activity % (goal &lt;15%)', m.tech_contract_activity)}
    </div>
    <h2>Opportunities and Action Plan</h2>
    ${note('Rental Center opportunities (Find)', n.rc_opportunities)}
    ${note('Know &amp; Grow actions (Rental Center)', n.rc_actions)}
    ${note('Associate opportunities (Find)', n.associate_opportunities)}
    ${note('Know &amp; Grow actions (Associate)', n.associate_actions)}
    <h2>Discussion Points</h2>
    ${note('Roadblocks', n.roadblocks)}
    ${note('Resources needed', n.resources)}
    ${note('Strengths to celebrate', n.strengths)}
    <p style="margin-top:28px">Associate signature: ____________________ &nbsp;&nbsp; DS signature: ____________________</p>`;
}

function oneOnOneFromForm() {
  const form = document.getElementById('one-on-one-form');
  const get = name => (form.elements[name] ? form.elements[name].value : '');
  const metricKeys = ['sales_plan', 'actual_sales', 'avf', 'contracts_created', 'contracts_closed', 'dp_store', 'dp_associate',
    'voc_ltra', 'rental_get', 'ropis', 'markdowns_pct', 'critical_down', 'tech_contract_activity'];
  const noteKeys = ['rc_opportunities', 'rc_actions', 'associate_opportunities', 'associate_actions', 'roadblocks', 'resources', 'strengths'];
  return {
    associate_name: get('associate_name'),
    ds_name: get('ds_name'),
    meeting_date: get('meeting_date'),
    week_start: get('week_start'),
    week_end: get('week_end'),
    metrics: Object.fromEntries(metricKeys.map(k => [k, get(k)])),
    notes: Object.fromEntries(noteKeys.map(k => [k, get(k)])),
    markdown_snapshot: (oneOnOneMetrics && oneOnOneMetrics.markdowns) || {},
  };
}

function bindOneOnOnes() {
  const form = document.getElementById('one-on-one-form');
  document.getElementById('one-on-one-new-btn').addEventListener('click', () => openOneOnOneForm());
  document.getElementById('one-on-one-cancel-btn').addEventListener('click', closeOneOnOneForm);
  document.getElementById('one-on-one-filter-associate').addEventListener('change', loadOneOnOnes);
  document.getElementById('one-on-one-print-btn').addEventListener('click', () => {
    const data = oneOnOneFromForm();
    openPrintWindow(`1:1 - ${data.associate_name}`, buildOneOnOnePrintHtml(data));
  });

  form.sales_plan.addEventListener('input', updateSalesDifference);
  form.actual_sales.addEventListener('input', updateSalesDifference);
  form.querySelectorAll('[data-goal-min], [data-goal-max]').forEach(input => {
    input.addEventListener('input', () => applyGoalHighlight(input));
  });
  form.associate_name.addEventListener('input', scheduleOneOnOneMetrics);
  form.week_start.addEventListener('change', () => {
    // Keep the week Monday-Sunday when the start date changes
    if (form.week_start.value) {
      const range = weekRangeForDate(form.week_start.value);
      form.week_start.value = range.start;
      form.week_end.value = range.end;
    }
    scheduleOneOnOneMetrics();
  });
  form.week_end.addEventListener('change', scheduleOneOnOneMetrics);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    fields.append('action', 'save');
    try {
      const data = await postData('one_on_ones.php', fields);
      form.elements.id.value = data.id;
      document.getElementById('one-on-one-form-title').textContent = `Weekly 1:1 with ${form.associate_name.value}`;
      showOpsToast(data.message);
      loadOneOnOnes();
    } catch (error) {
      showOpsToast(error.message, true);
    }
  });

  document.getElementById('one-on-one-list').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const row = oneOnOneRows.find(r => String(r.id) === String(button.dataset.id));
    if (!row) return;
    if (button.dataset.action === 'open-ooo') {
      openOneOnOneForm(row);
    } else if (button.dataset.action === 'print-ooo') {
      openPrintWindow(`1:1 - ${row.associate_name}`, buildOneOnOnePrintHtml(row));
    } else if (button.dataset.action === 'delete-ooo') {
      if (!window.confirm(`Delete the 1:1 with ${row.associate_name}?`)) return;
      try {
        const data = await postData('one_on_ones.php', { action: 'delete', id: row.id });
        showOpsToast(data.message);
        if (String(form.elements.id.value) === String(row.id)) closeOneOnOneForm();
        loadOneOnOnes();
      } catch (error) {
        showOpsToast(error.message, true);
      }
    }
  });
}

/* -------------------------
   Init
------------------------- */

document.addEventListener('DOMContentLoaded', () => {
  bindPenske();
  bindMarkdowns();
  bindOneOnOnes();
  // The dashboard summary loads from showDashboard() in app.js
});
