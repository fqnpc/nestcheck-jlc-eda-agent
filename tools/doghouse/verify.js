const steps = [];
const log = (name, data) => steps.push({ name, data });
const uuid = '05c86f749454764994ff7b9fc9e6787ce075409a0c23319df44ad8e655784a51';
let opened = false;
for (let i = 0; i < 5 && !opened; i++) {
  opened = await eda.dmt_Project.openProject(uuid);
  if (!opened) await new Promise((r) => setTimeout(r, 2000));
}
log('openProject', opened);
log('waitReady', await eda.dmt_Project.waitForReady(30000));
const info = await eda.dmt_Project.getCurrentProjectInfo();
let board;
for (const b of info.data) {
  if (b.schematic && b.schematic.uuid === '7f61ae1fefbe1f58') board = b;
}
const pageUuid = board.schematic.page[0].uuid;
log('ctx', { pageUuid });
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
const netFile = await eda.sch_ManufactureData.getNetlistFile('HuskyMonitor_NET', 'Protel2');
const text = await netFile.text();
const nets = {};
for (const m of text.matchAll(/\(\r?\n([\s\S]*?)\)/g)) {
  const lines = m[1].split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) continue;
  nets[lines[0]] = lines.slice(1).map((l) => l.split(' ')[0]);
}
log('netlist', { size: text.length, netCount: Object.keys(nets).length, nets });
return { ok: true, steps };
