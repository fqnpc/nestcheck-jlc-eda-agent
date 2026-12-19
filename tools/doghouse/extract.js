// NestCheck 数据抽取：器件+BOM属性+网络，供审查规则引擎使用
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = '05c86f749454764994ff7b9fc9e6787ce075409a0c23319df44ad8e655784a51';
  let opened = false;
  for (let i = 0; i < 5 && !opened; i++) {
    opened = await eda.dmt_Project.openProject(uuid);
    if (!opened) await new Promise((r) => setTimeout(r, 2000));
  }
  await eda.dmt_Project.waitForReady(30000);
  const info = await eda.dmt_Project.getCurrentProjectInfo();
  const board = info.data.find((b) => b.schematic && b.schematic.uuid === '7f61ae1fefbe1f58');
  const pageUuid = board.schematic.page[0].uuid;
  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  await eda.dmt_EditorControl.waitForDocumentReady(tabId);
  await eda.sch_Document.waitForAllDocsConsistent();
  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  const netFile = await eda.sch_ManufactureData.getNetlistFile('HuskyMonitor_NET', 'Protel2');
  const netText = await netFile.text();
  const nets = {};
  for (const m of netText.matchAll(/\(\r?\n([\s\S]*?)\)/g)) {
    const lines = m[1].split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length) nets[lines[0]] = lines.slice(1).map((l) => l.split(' ')[0]);
  }
  log('extract', { bom: bomText, nets });
  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.message || e), steps };
}
