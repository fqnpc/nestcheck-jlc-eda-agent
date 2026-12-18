// NestCheck CLI 全链路验证探针 v5
// 实测修正：createProject 已自动建 Board/Schematic/P1/PCB/Panel，不要再显式建骨架；
// openDocument 必须用 getCurrentProjectInfo 里 data[0] 那张图页的 uuid。
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = await eda.dmt_Project.createProject(
    'NestCheckProbe5', 'nestcheck-probe5', undefined, undefined,
    'NestCheck CLI链路验证工程5', undefined, EDMT_ProjectFileFormat.EPRJ3
  );
  if (!uuid) throw new Error('createProject returned undefined');
  log('createProject', { uuid });
  let opened = false;
  for (let i = 1; i <= 5 && !opened; i++) {
    opened = await eda.dmt_Project.openProject(uuid);
    log('openProject_try' + i, opened);
    if (!opened) await new Promise((r) => setTimeout(r, 2000));
  }
  log('allUuid', await eda.dmt_Project.getAllProjectsUuid());
  log('readyState', await eda.dmt_Project.getReadyState());
  log('waitReady', await eda.dmt_Project.waitForReady());
  const schUuid = await eda.dmt_Schematic.createSchematic();
  const pcbUuid = await eda.dmt_Pcb.createPcb();
  const boardName = await eda.dmt_Board.createBoard(schUuid, pcbUuid);
  log('skeleton', { schUuid, pcbUuid, boardName });
  log('waitReady2', await eda.dmt_Project.waitForReady());
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  if (!p || !Array.isArray(p.data)) throw new Error('project info bad: ' + JSON.stringify(p));
  log('tree', p.data.map((b) => ({
    itemType: b.itemType, name: b.name,
    schematic: b.schematic ? { uuid: b.schematic.uuid, name: b.schematic.name, pages: (b.schematic.page || []).map((x) => ({ uuid: x.uuid, name: x.name })) } : null,
    pcb: b.pcb ? { uuid: b.pcb.uuid, name: b.pcb.name } : null,
  })));
  const board = p.data.find((b) => b.schematic && b.schematic.uuid === schUuid) || p.data[0];
  if (!board || !board.schematic || !board.schematic.page || !board.schematic.page[0]) {
    throw new Error('no board/schematic/page in tree');
  }
  const ctx = {
    projectId: p.uuid,
    schematicName: board.schematic.name,
    pageName: board.schematic.page[0].name,
  };
  const pageUuid = board.schematic.page[0].uuid;
  log('ctx', { ...ctx, pageUuid, boardName: board.name });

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

  const top = (ref) => placed[ref].pins.reduce((a, b) => (b.y > a.y ? b : a));
  const bottom = (ref) => placed[ref].pins.reduce((a, b) => (b.y < a.y ? b : a));
  const wire = async (a, b, net) => {
    const [x1, y1] = a; const [x2, y2] = b;
    const line = (x1 === x2 || y1 === y2) ? [x1, y1, x2, y2] : [x1, y1, x2, y1, x2, y2];
    const opts = { ...ctx, line };
    if (net) opts.net = net;
    const r = await eda.sch_SourcePrimitiveWire.add(opts);
    if (!r.ok) throw new Error('wire ' + JSON.stringify(line) + ': ' + JSON.stringify(r.error));
    return { line, value: r.value };
  };
  log('wires', [
    await wire([400, 660], [top('R1').x, top('R1').y], 'VCC'),
    await wire([bottom('R1').x, bottom('R1').y], [top('R2').x, top('R2').y]),
    await wire([top('C1').x, top('C1').y], [top('R2').x, top('R2').y]),
    await wire([bottom('C1').x, bottom('C1').y], [650, 410], 'GND'),
    await wire([bottom('R2').x, bottom('R2').y], [650, 410]),
    await wire([top('R3').x, top('R3').y], [400, 660]),
    await wire([bottom('R3').x, bottom('R3').y], [650, 410]),
  ]);

  log('persist', await eda.sch_SourceDocument.waitForPersistReady({ projectId: ctx.projectId, timeoutMs: 60000 }));

  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  log('openDocument', { tabId: tabId === undefined ? '__undefined__' : tabId });
  if (tabId) log('docReady', await eda.dmt_EditorControl.waitForDocumentReady(tabId));
  await eda.sch_Document.waitForAllDocsConsistent();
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

  const netFile = await eda.sch_ManufactureData.getNetlistFile('NestCheckProbe5_NET', 'Protel2');
  const netText = await netFile.text();
  log('netlist', { name: netFile.name, size: netFile.size, tail: netText.split('\n').slice(-24).join('\n') });
  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  log('bom', { name: bomFile.name, size: bomFile.size, head: bomText.split('\n').slice(0, 10).join('\n') });

  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
