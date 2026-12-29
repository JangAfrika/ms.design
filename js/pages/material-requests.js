/* Material requests: the work list where Finance turns a job's material request into an LPO and the CEO approves and signs it. */
(function () {
  const MS = window.MS;
  const { $, esc } = MS;
  const jm = MS.jobMaterials;
  const state = { tab: 'todo', rows: [] };
  const mine = { raise: false, decide: false };

  MS.reload = () => load();

  function shown() {
    if (state.tab === 'todo') return state.rows.filter((r) => r.state === 'REQUESTED' || r.state === 'RETURNED');
    if (state.tab === 'ceo') return state.rows.filter((r) => r.state === 'WITH_CEO');
    return state.rows;
  }

  function draw() {
    const rows = shown();
    MS.setMsg('listMsg', rows.length + ' request' + (rows.length === 1 ? '' : 's'));
    $('listBody').innerHTML = rows.length ? rows.map((r) => {
      let x = jm.row(r, { job: true });
      const btns = [];
      if (r.can_raise && mine.raise) btns.push(`<button type="button" class="primary" data-pm="raise">${r.state === 'RETURNED' ? 'Change LPO' : 'Raise LPO'}</button>`);
      if (r.lpo && r.lpo.can_decide) btns.push('<button type="button" class="primary" data-pm="approve">Approve and sign</button><button type="button" data-pm="return">Return</button>');
      return x.replace('</td></tr>', btns.join('') + '</td></tr>');
    }).join('') : `<tr><td colspan="5" class="empty">${state.tab === 'todo' ? 'Nothing to raise.' : state.tab === 'ceo' ? 'Nothing is waiting for the CEO.' : 'No material requests yet.'}</td></tr>`;
    $('tabTodo').textContent = 'To raise' + (state.todo ? ' (' + state.todo + ')' : '');
    $('tabCeo').textContent = 'With the CEO' + (state.ceo ? ' (' + state.ceo + ')' : '');
  }

  async function load() {
    MS.setMsg('listMsg', 'Loading…');
    try {
      const r = await MS.call('JOB_MATERIAL_LIST', {});
      state.rows = r.rows; state.todo = r.to_raise; state.ceo = r.with_ceo;
      draw();
    } catch (err) { MS.setMsg('listMsg', err.message, 'error'); }
  }

  MS.boot({ page: 'material-requests', any: ['LPO_UPLOAD', 'LPO_APPROVE', 'JOB_MATERIAL_REQUEST', 'FINANCE_VIEW'] }).then(() => {
    mine.raise = MS.can('LPO_UPLOAD'); mine.decide = MS.can('LPO_APPROVE');
    if (mine.decide && !mine.raise) { state.tab = 'ceo'; $('tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tab === 'ceo')); }
    $('tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; state.tab = b.dataset.tab; $('tabs').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
    $('listBody').onclick = async (e) => {
      const b = e.target.closest('[data-pm]');
      if (!b) return;
      const tr = b.closest('tr'), r = state.rows.find((x) => x.job_material_request_id === tr.dataset.id);
      try {
        let changed = false;
        if (b.dataset.pm === 'raise') changed = await jm.raise(r.job_material_request_id);
        else if (b.dataset.pm === 'approve') changed = await jm.approve(r.lpo.purchase_order_id, r.lpo.lpo_number);
        else if (b.dataset.pm === 'return') changed = await jm.returnIt(r.lpo.purchase_order_id, r.lpo.lpo_number);
        if (changed) load();
      } catch (err) { MS.alert(err.message); }
    };
    jm.wire($('listBody'), load);
    load();
  });
})();
