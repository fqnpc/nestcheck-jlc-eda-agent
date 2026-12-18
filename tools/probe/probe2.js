// NestCheck CLI 全链路验证探针 v2（按官方 For AI 文档修正）
// createProject 只建空工程，必须显式 createSchematic/Page/Pcb/Board 并 waitForReady。
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = await eda.dmt_Project.createProject(
    'NestCheckProbe2', 'nestcheck-probe2', undefined, undefined,
    'NestCheck CLI链路验证工程2', undefined, EDMT_ProjectFileFormat.EPRJ3
  );
  if (!uuid) throw new Error('createProject returned undefined');
  log('createProject', { uuid });
  log('openProject', await eda.dmt_Project.openProject(uuid));
  log('waitReady1', await eda.dmt_Project.waitForReady());
  const schUuid = await eda.dmt_Schematic.createSchematic();
  const pageUuid = await eda.dmt_Schematic.createSchematicPage(schUuid);
  const pcbUuid = await eda.dmt_Pcb.createPcb();
  const boardName = await eda.dmt_Board.createBoard(schUuid, pcbUuid);
  log('skeleton', { schUuid, pageUuid, pcbUuid, boardName });
  log('waitReady2', await eda.dmt_Project.waitForReady());
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  log('projectInfo', p === undefined ? '__undefined__' : p);
  if (!p) throw new Error('getCurrentProjectInfo still undefined after skeleton+waitForReady');
  const ctx = {
    projectId: p.uuid,
    schematicName: p.data[0].schematic.name,
    pageName: p.data[0].schematic.page[0].name,
  };
  log('ctx', ctx);

  const LIB = '0819f05c4eef4c71ace90d822a990e87';
  const wanted = [
    ['R1', '0603WAF1001T5E', 400, 610],
    ['R2', '0603WAF1002T5E', 400, 510],
    ['C1', 'CC0603KRX7R9BB104', 650, 510],
    ['R3', '0603WAF1001T5E', 150, 610],
  ];
  const placed = {};
  for (const [ref, name, x, y] of wanted) {
    const r = await eda.sch_SourcePrimitiveComponent.add({
      ...ctx, libraryUuid: LIB, name, x, y, designator: ref, rotation: 90, mirror: false,
    });
    if (!r.ok) throw new Error(ref + ' add: ' + JSON.stringify(r.error));
    const id = r.value.primitiveId;
    const geo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId: id });
    if (!geo.ok) throw new Error(ref + ' pins: ' + JSON.stringify(geo.error));
    placed[ref] = { id, pins: geo.value };
    log('placed_' + ref, placed[ref]);
  }

  const vcc = await eda.sch_SourcePrimitiveComponent.addNetFlag({
    ...ctx, type: 'Power', net: 'VCC', x: 400, y: 660, rotation: 0, mirror: false,
  });
  const gnd = await eda.sch_SourcePrimitiveComponent.addNetFlag({
    ...ctx, type: 'Ground', net: 'GND', x: 650, y: 410, rotation: 0, mirror: false,
  });
  log('netflags', { vcc, gnd });

  const pin = (ref, n) => {
    const found = placed[ref].pins.find((x) => String(x.pinNumber ?? x.number ?? x.n) === String(n));
    if (!found) throw new Error('pin not found ' + ref + '.' + n + ' pins=' + JSON.stringify(placed[ref].pins));
    return found;
  };
  const pt = (x) => [x.x ?? x.connectionX ?? x.point?.x, x.y ?? x.connectionY ?? x.point?.y];
  const wire = async (a, b, net) => {
    const [x1, y1] = a; const [x2, y2] = b;
    const line = (x1 === x2 || y1 === y2) ? [x1, y1, x2, y2] : [x1, y1, x2, y1, x2, y2];
    const opts = { ...ctx, line };
    if (net) opts.net = net;
    const r = await eda.sch_SourcePrimitiveWire.add(opts);
    if (!r.ok) throw new Error('wire ' + JSON.stringify(line) + ': ' + JSON.stringify(r.error));
    return r.value;
  };
  // 引脚编号方向以 getGeometry 实测为准，这里按官方示例的连接关系连线
  log('wires', [
    await wire([400, 660], pt(pin('R1', 1)), 'VCC'),
    await wire(pt(pin('R1', 2)), pt(pin('R2', 1))),
    await wire(pt(pin('C1', 1)), pt(pin('R2', 1))),
    await wire(pt(pin('C1', 2)), [650, 410], 'GND'),
    await wire(pt(pin('R2', 2)), [650, 410]),
    await wire(pt(pin('R3', 1)), [400, 660]),
    await wire(pt(pin('R3', 2)), [650, 410]),
  ]);

  const persist = await eda.sch_SourceDocument.waitForPersistReady({ projectId: ctx.projectId, timeoutMs: 60000 });
  log('persist', persist);

  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  log('openDocument', { tabId: tabId === undefined ? '__undefined__' : tabId });
  if (tabId) log('docReady', await eda.dmt_EditorControl.waitForDocumentReady(tabId));
  const comps = await eda.sch_PrimitiveComponent.getAll();
  log('extract', {
    count: comps.length,
    components: comps.map((c) => c.getState_Designator() || c.getState_ComponentType()),
  });

  await eda.sch_Document.save();
  await eda.sch_Document.waitForAllDocsConsistent();
  const verbose = await eda.sch_Drc.check(true, false, true);
  const passed = await eda.sch_Drc.check(true, false, false);
  log('drc', {
    passed,
    violationCount: Array.isArray(verbose) ? verbose.length : null,
    violations: Array.isArray(verbose)
      ? verbose.map((v) => v.rule + '(' + v.type + '):' + (v.primitives || []).map((x) => x.name).join('|'))
      : verbose,
  });

  const netFile = await eda.sch_ManufactureData.getNetlistFile('NestCheckProbe2_NET', 'Protel2');
  const netText = await netFile.text();
  log('netlist', { name: netFile.name, size: netFile.size, tail: netText.split('\n').slice(-20).join('\n') });
  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  log('bom', { name: bomFile.name, size: bomFile.size, head: bomText.split('\n').slice(0, 10).join('\n') });

  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
