/* Materials for a job: the section the job is in (and the General Manager, ahead of time) ask; Finance raises the LPO; the CEO approves and signs it. */
(function () {
  const MS = window.MS;
  const { esc } = MS;
  const jm = (MS.jobMaterials = {});
  const sc = MS.sc;
  const TONE = { REQUESTED: 'PENDING', WITH_CEO: 'SUBMITTED', APPROVED: 'APPROVED', RETURNED: 'REJECTED', CANCELLED: 'CANCELLED' };
  const LABEL = { REQUESTED: 'Waiting for Finance', WITH_CEO: 'With the CEO', APPROVED: 'Approved', RETURNED: 'Returned by the CEO', CANCELLED: 'Cancelled' };
  jm.label = (s) => LABEL[s] || s;
  jm.pill = (s) => MS.pill(TONE[s] || s, LABEL[s] || s);

  function row(r, opts) {
    const l = r.lpo;
    return `<tr data-id="${esc(r.job_material_request_id)}">
      <td><b>${esc(r.request_number)}</b><div class="sub">${esc(r.section_name)}${opts && opts.job ? ' · job ' + esc(r.job_number) : ''}</div></td>
      <td class="wrap">${esc(r.summary)}${r.reason ? `<div class="sub">${esc(r.reason)}</div>` : ''}</td>
      <td>${esc(MS.shortDate(r.needed_by))}<div class="sub">${esc(r.requested_by_name)}</div></td>
      <td>${jm.pill(r.state)}${l && l.lpo_number ? `<div class="sub">${esc(l.lpo_number)}${l.lpo_amount && MS.can('FINANCE_VIEW') ? ' · ' + esc(MS.money(l.lpo_amount)) : ''}</div>` : ''}${r.state === 'RETURNED' && l ? `<div class="sub">${esc(l.lpo_note)}</div>` : ''}</td>
      <td class="acts">${l ? `<button type="button" data-jm="view" data-po="${esc(l.purchase_order_id)}">LPO</button>` : ''}${r.can_cancel ? '<button type="button" data-jm="cancel">Cancel</button>' : ''}</td></tr>`;
  }

  /* the compact block on the job page: filled in after the page is drawn */
  jm.panel = () => '<div class="dpanel wide" id="jmPanel" hidden></div>';

  jm.mount = async (j, reload) => {
    const box = MS.$('jmPanel');
    if (!box) return;
    let r;
    try { r = await MS.call('JOB_MATERIAL_LIST', { job_id: j.job_id }); } catch (e) { box.hidden = true; return; }
    if (!r.rows.length && !r.can_request) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `<h3>Materials ${r.can_request ? '<button type="button" class="primary sm" id="jmAsk" style="float:right">Request materials</button>' : ''}</h3>
      ${r.rows.length ? `<div class="tablewrap"><table class="inv"><thead><tr><th>Request</th><th>What</th><th>Needed by</th><th>Status</th><th></th></tr></thead><tbody>${r.rows.map((x) => row(x)).join('')}</tbody></table></div>`
        : '<p class="sub">Nothing requested yet. Ask for the materials this job needs; Finance raises the LPO and the CEO approves it.</p>'}`;
    if (MS.$('jmAsk')) MS.$('jmAsk').onclick = async () => { if (await jm.request(j, r)) reload(); };
    jm.wire(box, reload);
  };

  jm.wire = (box, after) => {
    box._after = after;
    if (box._jmWired) return;
    box._jmWired = true;
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-jm]');
      if (!b) return;
      const id = b.closest('tr') && b.closest('tr').dataset.id;
      try {
        if (b.dataset.jm === 'view') MS.docs.preview('lpo', b.dataset.po);
        else if (b.dataset.jm === 'cancel') { if (await sc.ask({ title: 'Cancel this request', info: 'Finance will be told that no LPO is needed.', label: 'Reason (optional)', button: 'Cancel request', danger: true,
          run: (t) => MS.call('JOB_MATERIAL_REQUEST_CANCEL', { job_material_request_id: id, reason: t }) })) box._after(); }
      } catch (err) { MS.alert(err.message); }
    });
  };

  const itemCols = [
    { f: 'description', label: 'Material', cls: 'grow' },
    { f: 'quantity', label: 'Quantity', type: 'number', num: true },
    { f: 'unit_text', label: 'Unit' }
  ];

  /* "Request materials" for a job: items, why, needed by, and (General Manager) which section */
  jm.request = (j, info) => {
    const secs = info.sections || [];
    const pick = info.can_choose_section
      ? `<label class="req">For section <select id="jmSec">${secs.map((s) => `<option value="${esc(s.section_id)}"${s.section_id === info.default_section_id ? ' selected' : ''}>${esc(s.section_name)}${s.section_id === info.default_section_id ? ' (now)' : ''}</option>`).join('')}</select></label>`
      : '';
    let editor;
    const done = sc.ask({ title: 'Request materials', wide: true, noText: true, button: 'Send request',
      info: `${j.job_number} · ${j.job_name}. ${info.can_choose_section ? 'You can ask for any section of the job, also before it gets there, so nothing is late.' : 'For the section the job is in now.'} Finance raises the LPO and the CEO approves it.`,
      extra: `${pick}<div id="jmLines"></div><div class="two"><label>Needed by <input id="jmBy" type="date" min="${esc(MS.todayISO())}"></label><label>Why <input id="jmWhy" type="text" maxlength="300" placeholder="For example: T-shirts for the order"></label></div>`,
      run: async () => {
        const items = editor.items();
        if (!items.length) throw new Error('Add at least one material.');
        await MS.call('JOB_MATERIAL_REQUEST_CREATE', { job_id: j.job_id, section_id: MS.$('jmSec') ? MS.$('jmSec').value : undefined, reason: MS.dc.val('jmWhy'), needed_by: MS.dc.val('jmBy'),
          items: items.map((i) => ({ description: i.description, quantity: i.quantity, unit_text: i.unit_text })) });
      } });
    editor = sc.lines(MS.$('jmLines'), itemCols, [{}]);
    return done;
  };

  /* Finance: raise (or change a returned) LPO for a request */
  jm.raise = async (id) => {
    const [r, ref] = await Promise.all([MS.call('JOB_MATERIAL_GET', { job_material_request_id: id }), sc.ref()]);
    const prev = {};
    (r.lpo_lines || []).forEach((l) => { prev[l.description] = l.unit_price; });
    const sup = (ref.suppliers || []).filter((s) => !s.status || s.status === 'ACTIVE');
    let file = null;
    const total = () => {
      const t = Array.from(document.querySelectorAll('#noteExtra [data-jmi]')).reduce((s, tr) => s + (Number(tr.querySelector('[data-q]').value) || 0) * (Number(tr.querySelector('[data-p]').value) || 0), 0);
      MS.$('jmTot').innerHTML = `<b>LPO total: ${esc(MS.money(t))}</b>`;
    };
    const done = sc.ask({ title: (r.lpo ? 'Change the LPO for ' : 'Raise an LPO for ') + r.request_number, wide: true, noText: true, button: 'Send to the CEO',
      info: `Job ${r.job_number} · ${r.section_name} · asked by ${r.requested_by_name}. The system makes the LPO and sends it to the CEO. Nothing is ordered or paid until the CEO approves and signs it.${r.lpo && r.lpo.lpo_note ? ' The CEO returned it: ' + r.lpo.lpo_note : ''}`,
      extra: `<div class="two"><label class="req">Supplier <select id="jmSup"><option value="">— choose —</option>${sup.map((s) => `<option value="${esc(s.supplier_id)}"${r.lpo && r.lpo.supplier_name === s.supplier_name ? ' selected' : ''}>${esc(s.supplier_name)}</option>`).join('')}</select></label>
        <label>Expected delivery <input id="jmExp" type="date" value="${esc(r.expected_date || r.needed_by || '')}"></label></div>
        <div class="tablewrap"><table class="inv lines"><thead><tr><th>What</th><th class="num">Quantity</th><th class="num">Price each</th></tr></thead><tbody>${r.items.map((i) => `<tr data-jmi="${esc(i.job_material_item_id)}">
          <td>${esc(i.description)}${i.unit_text ? ` <span class="sub">${esc(i.unit_text)}</span>` : ''}</td>
          <td class="q"><input data-q type="number" min="0" step="any" value="${esc(i.quantity)}" aria-label="Quantity"></td>
          <td class="p"><input data-p type="number" min="0" step="0.01" value="${esc(prev[i.description] == null ? '' : prev[i.description])}" aria-label="Price"></td></tr>`).join('')}</tbody></table></div>
        <div class="fin-left" id="jmTot"></div>
        <label>The supplier's own quotation or LPO file (optional) <input id="jmFile" type="file" accept=".pdf,.png,.jpg,.jpeg"></label>`,
      run: async () => {
        if (!MS.$('jmSup').value) throw new Error('Choose the supplier.');
        const items = Array.from(document.querySelectorAll('#noteExtra [data-jmi]')).map((tr) => ({ job_material_item_id: tr.dataset.jmi, quantity: Number(tr.querySelector('[data-q]').value), unit_price: tr.querySelector('[data-p]').value === '' ? '' : Number(tr.querySelector('[data-p]').value) }));
        if (items.some((i) => i.unit_price === '')) throw new Error('Enter a price for every line.');
        const f = MS.$('jmFile').files[0];
        if (f) file = await MS.fileForUpload(f);
        await MS.call('JOB_MATERIAL_LPO_RAISE', Object.assign({ job_material_request_id: id, supplier_id: MS.$('jmSup').value, expected_date: MS.dc.val('jmExp'), items }, file || {}));
      } });
    MS.$('noteExtra').oninput = total;
    total();
    return done;
  };

  /* CEO: approve (signs it, no password) or return with a reason */
  jm.approve = (poId, number) => sc.ask({ title: 'Approve and sign ' + number, noText: true, button: 'Approve and sign',
    info: 'Your saved signature is put on the LPO. After this the materials can be ordered and the payment can be prepared.',
    run: () => MS.call('PURCHASE_ORDER_LPO_DECIDE', { purchase_order_id: poId, decision: 'APPROVED' }) });
  jm.returnIt = (poId, number) => sc.ask({ title: 'Return ' + number + ' to Finance', label: 'Why is it returned?', required: true, button: 'Return', danger: true,
    info: 'Finance corrects it and sends it again. The requester is told.',
    run: (t) => MS.call('PURCHASE_ORDER_LPO_DECIDE', { purchase_order_id: poId, decision: 'REJECTED', note: t }) });

  jm.row = row;
})();
