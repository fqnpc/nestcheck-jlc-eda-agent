// NestCheck 探针 v6：重开 NestCheckProbe5 工程，验证连线拓扑是否在重载后建立
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = '00753f84126f605b95cd54ceab355551ce564129ad52afbbe30f279872426468';
  let opened = false;
  for (let i = 1; i <= 5 && !opened; i++) {
    opened = await eda.dmt_Project.openProject(uuid);
    log('openProject_try' + i, opened);
    if (!opened) await new Promise((r) => setTimeout(r, 2000));
  }
  log('waitReady', await eda.dmt_Project.waitForReady());
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  if (!p || !Array.isArray(p.data)) throw new Error('project info bad');
  log('tree', p.data.map((b) => ({
    itemType: b.itemType, name: b.name,
    schematic: b.schematic ? { uuid: b.schematic.uuid, name: b.schematic.name, pages: (b.schematic.page || []).map((x) => ({ uuid: x.uuid, name: x.name })) } : null,
  })));
  const board = p.data.find((b) => b.schematic && b.schematic.name === 'Schematic1');
  if (!board) throw new Error('Schematic1 not found');
  const pageUuid = board.schematic.page[0].uuid;
  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  log('openDocument', { tabId: tabId === undefined ? '__undefined__' : tabId });
  if (tabId) log('docReady', await eda.dmt_EditorControl.waitForDocumentReady(tabId));
  await eda.sch_Document.waitForAllDocsConsistent();
  const comps = await eda.sch_PrimitiveComponent.getAll();
  log('extract', {
    count: comps.length,
    components: comps.map((c) => c.getState_Designator() || c.getState_ComponentType()),
  });
  const verbose = await eda.sch_Drc.check(true, false, true);
  const passed = await eda.sch_Drc.check(true, false, false);
  log('drc', {
    passed,
    violationCount: Array.isArray(verbose) ? verbose.length : null,
    violations: Array.isArray(verbose)
      ? verbose.map((v) => v.rule + '(' + v.type + '):' + (v.primitives || []).map((x) => x.name).join('|'))
      : verbose,
  });
  const netFile = await eda.sch_ManufactureData.getNetlistFile('NestCheckProbe5_NET', 'Protel2');
  const netText = await netFile.text();
  log('netlist', { name: netFile.name, size: netFile.size, text: netText.slice(-3000) });
  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
