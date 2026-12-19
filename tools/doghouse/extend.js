// 狗窝监测板补全：连接器 + 10uF 大电容，加进 HuskyMonitor8
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = '05c86f749454764994ff7b9fc9e6787ce075409a0c23319df44ad8e655784a51';
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) {
    opened = await eda.dmt_Project.openProject(uuid);
    if (!opened) await new Promise((r) => setTimeout(r, 2000));
  }
  log('openProject', opened);
  await eda.dmt_Project.waitForReady(30000);
  const info = await eda.dmt_Project.getCurrentProjectInfo();
  const board = info.data.find((b) => b.schematic && b.schematic.uuid === '7f61ae1fefbe1f58');
  const ctx = { projectId: uuid, schematicName: board.schematic.name, pageName: board.schematic.page[0].name };
  const pageUuid = board.schematic.page[0].uuid;
  log('ctx', { ...ctx, pageUuid });

  const LIB = '0819f05c4eef4c71ace90d822a990e87';
  // [位号, 器件名, x, y, 按引脚号顺序的网络]
  const parts = [
    ['J1', 'KF301-2P接线端子', 80, 120, ['5V', 'GND']],
    ['J2', 'KF301-2P接线端子', 650, 120, ['FAN_12V', 'FAN_N']],
    ['J3', 'XH-4PA', 1120, 650, ['3V3', 'CELL_A_P', 'CELL_A_N', 'GND']],
    ['J4', 'XH-3PS', 80, 780, ['3V3', 'LEVEL_ADC', 'GND']],
    ['J5', 'XH-4PA', 80, 400, ['3V3', 'UART0_TX', 'UART0_RX', 'GND']],
  ];
  const plan = [];
  let idx = 0;
  const queueStub = (x, y, side, net, pinName) => {
    const len = 15 + (idx++ % 3) * 5;
    const dx = side === 'left' ? -len : side === 'right' ? len : 0;
    const dy = side === 'top' ? len : side === 'bottom' ? -len : 0;
    plan.push({ pinName, net, line: [x, y, x + dx, y + dy], lx: x + dx, ly: y + dy });
  };
  const tab0 = await eda.dmt_EditorControl.openDocument(pageUuid);
  await eda.dmt_EditorControl.waitForDocumentReady(tab0);
  await eda.sch_Document.waitForAllDocsConsistent();
  const existing = {};
  for (const c of await eda.sch_PrimitiveComponent.getAll()) {
    const d = c.getState_Designator();
    if (d) existing[d] = c.getState_PrimitiveId ? c.getState_PrimitiveId() : undefined;
  }
  log('existing', Object.keys(existing));
  for (const [ref, name, x, y, nets] of parts) {
    let primId = existing[ref];
    if (!primId) {
      const r = await eda.sch_SourcePrimitiveComponent.add({
        ...ctx, libraryUuid: LIB, name, x, y, designator: ref, rotation: 0, mirror: false,
      });
      if (!r.ok) throw new Error(ref + ' ' + name + ' add: ' + JSON.stringify(r.error));
      primId = r.value.primitiveId;
    }
    const geo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId: primId });
    if (!geo.ok) throw new Error(ref + ' pins: ' + JSON.stringify(geo.error));
    const pins = geo.value.slice().sort((a, b) => String(a.pinNumber).localeCompare(String(b.pinNumber), undefined, { numeric: true }));
    log('placed_' + ref, pins.map((p) => ({ n: p.pinNumber, name: p.pinName, x: p.x, y: p.y, side: p.side })));
    pins.forEach((p, i) => { if (nets[i]) queueStub(p.x, p.y, p.side, nets[i], ref + '-' + p.pinNumber); });
  }
  // 10uF 大电容：C5 在 5V，C6 在 3V3
  for (const [ref, x, y, topNet] of [['C5', 200, 150, '5V'], ['C6', 380, 150, '3V3']]) {
    const r = await eda.sch_SourcePrimitiveComponent.add({
      ...ctx, libraryUuid: LIB, name: 'CL10A106KP8NNNC', x, y, designator: ref, rotation: 90, mirror: false,
    });
    if (!r.ok) throw new Error(ref + ' add: ' + JSON.stringify(r.error));
    const geo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId: r.value.primitiveId });
    const pins = geo.value;
    const top = pins.reduce((a, b) => (b.y > a.y ? b : a));
    const bottom = pins.reduce((a, b) => (b.y < a.y ? b : a));
    log('placed_' + ref, { top: [top.x, top.y], bottom: [bottom.x, bottom.y] });
    queueStub(top.x, top.y, 'top', topNet, ref + '.top');
    queueStub(bottom.x, bottom.y, 'bottom', 'GND', ref + '.bottom');
  }
  // 预检线段重叠/交叉（本批内部）
  const segHit = (a, b) => {
    const [ax1, ay1, ax2, ay2] = a; const [bx1, by1, bx2, by2] = b;
    if (ax1 === ax2 && bx1 === bx2) return ax1 === bx1 && Math.max(Math.min(ay1, ay2), Math.min(by1, by2)) <= Math.min(Math.max(ay1, ay2), Math.max(by1, by2));
    if (ay1 === ay2 && by1 === by2) return ay1 === by1 && Math.max(Math.min(ax1, ax2), Math.min(bx1, bx2)) <= Math.min(Math.max(ax1, ax2), Math.max(bx1, bx2));
    const v = ax1 === ax2 ? a : b; const h = ax1 === ax2 ? b : a;
    return v[0] >= Math.min(h[0], h[2]) && v[0] <= Math.max(h[0], h[2]) &&
           h[1] >= Math.min(v[1], v[3]) && h[1] <= Math.max(v[1], v[3]);
  };
  const collisions = [];
  for (let i = 0; i < plan.length; i++) {
    for (let j = i + 1; j < plan.length; j++) {
      if (plan[i].net !== plan[j].net && segHit(plan[i].line, plan[j].line)) {
        collisions.push({ pin: plan[i].pinName, net: plan[i].net, hits: plan[j].pinName, hitNet: plan[j].net });
      }
    }
  }
  log('preflight', { stubs: plan.length, collisions });
  if (collisions.length) throw new Error('preflight collisions: ' + JSON.stringify(collisions));
  for (const item of plan) {
    const w = await eda.sch_SourcePrimitiveWire.add({ ...ctx, line: item.line });
    if (!w.ok) throw new Error('wire ' + item.pinName + ': ' + JSON.stringify(w.error));
  }
  await new Promise((r) => setTimeout(r, 3000));
  let labelOk = 0;
  const labelErrors = [];
  for (const item of plan) {
    const l = await eda.sch_SourcePrimitiveAttribute.addNetLabel({ ...ctx, net: item.net, x: item.lx, y: item.ly });
    if (l.ok) labelOk++;
    else labelErrors.push({ pin: item.pinName, net: item.net, at: [item.lx, item.ly], error: l.error });
  }
  log('labels', { labelOk, total: plan.length, labelErrors });
  log('persist', await eda.sch_SourceDocument.waitForPersistReady({ projectId: uuid }));
  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  await eda.dmt_EditorControl.waitForDocumentReady(tabId);
  await eda.sch_Document.waitForAllDocsConsistent();
  const comps = await eda.sch_PrimitiveComponent.getAll();
  log('extract', { count: comps.length, components: comps.map((c) => c.getState_Designator() || c.getState_ComponentType()) });
  const drc = await eda.sch_Drc.check(true, false, false);
  log('drc', {
    passed: drc.passed,
    violationCount: drc.violations ? drc.violations.length : 0,
    violations: (drc.violations || []).map((v) => v.type + '(' + v.level + '):' + (v.objects || []).join('|')),
  });
  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  log('bom', { size: bomText.length, head: bomText.slice(0, 3000) });
  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.message || e), steps };
}
