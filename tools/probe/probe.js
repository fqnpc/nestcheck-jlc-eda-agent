// NestCheck CLI 全链路验证探针（通道 A）
// 在嘉立创 EDA 专业版客户端会话内通过 lceda-pro invoke 执行：
// 建工程 -> 搜器件 -> 放器件/网络标识/导线 -> 抽器件与引脚 -> DRC -> 网表/BOM
// 电路为官方文档示例的分压与滤波电路，仅用于验证链路，不作参赛作品本体。
const steps = [];
const log = (name, data) => steps.push({ name, data });

try {
  log('env', {
    isClient: eda.sys_Environment.isClient(),
    isHalfOfflineMode: eda.sys_Environment.isHalfOfflineMode(),
    version: eda.sys_Environment.getEditorCurrentVersion(),
  });

  const uuid = await eda.dmt_Project.createProject(
    'NestCheckProbe',
    'nestcheck-probe',
    undefined,
    undefined,
    'NestCheck CLI链路验证工程',
    undefined,
    EDMT_ProjectFileFormat.EPRJ3
  );
  if (!uuid) throw new Error('createProject returned undefined');
  await eda.dmt_Project.openProject(uuid);
  await eda.dmt_Project.waitForReady();
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  const pageUuid = p.data[0].schematic.page[0].uuid;
  log('project', { uuid, board: p.data[0].name, schematic: p.data[0].schematic.name, pageUuid });

  const sysLib = await eda.lib_LibrariesList.getSystemLibraryUuid();
  const wanted = [
    ['R1', '0603WAF1001T5E', 400, 610],
    ['R2', '0603WAF1002T5E', 400, 510],
    ['C1', 'CC0603KRX7R9BB104', 650, 510],
    ['R3', '0603WAF1001T5E', 150, 610],
  ];
  const libs = {};
  for (const [, keyword] of wanted) {
    if (!libs[keyword]) {
      const items = await eda.lib_Device.search(keyword);
      if (!items || !items.length) throw new Error('device not found: ' + keyword);
      libs[keyword] = { libraryType: '3', libraryUuid: items[0].libraryUuid || sysLib, uuid: items[0].uuid, name: items[0].name, lcsc: items[0].supplierId };
    }
  }
  log('devices', libs);

  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  if (!tabId || !(await eda.dmt_EditorControl.waitForDocumentReady(tabId))) {
    throw new Error('document not ready');
  }

  const placed = [];
  for (const [ref, keyword, x, y] of wanted) {
    const lib = libs[keyword];
    const c = await eda.sch_PrimitiveComponent.create(
      { libraryType: lib.libraryType, libraryUuid: lib.libraryUuid, uuid: lib.uuid },
      x, y, undefined, 90, false, true, true
    );
    const id = c.getState_PrimitiveId();
    const pre = (await eda.sch_PrimitiveComponent.get(id)).getState_OtherProperty();
    await eda.sch_PrimitiveComponent.modify(id, { designator: ref, otherProperty: pre });
    const pins = await eda.sch_PrimitiveComponent.getAllPinsByPrimitiveId(id);
    placed.push({ ref, id, value: pre.Value, pins: pins.map((pin) => ({ n: pin.pinNumber, x: pin.x, y: pin.y })) });
  }
  log('placed', placed);

  const vcc = await eda.sch_PrimitiveComponent.createNetFlag('Power', 'VCC', 400, 660, 0, false);
  const gnd = await eda.sch_PrimitiveComponent.createNetFlag('Ground', 'GND', 650, 410, 0, false);
  log('netflags', { vcc: vcc.getState_Net(), gnd: gnd.getState_Net() });

  const plan = [
    [[400, 660, 400, 630]],
    [[400, 590, 400, 530]],
    [[650, 530, 400, 530]],
    [[650, 490, 650, 410]],
    [[400, 490, 400, 410, 650, 410]],
    [[150, 630, 150, 660, 400, 660]],
    [[150, 590, 150, 410, 400, 410]],
  ];
  for (const line of plan) {
    await eda.sch_PrimitiveWire.create(line);
  }

  const comps = (await eda.sch_PrimitiveComponent.getAll()).map(
    (c) => c.getState_Designator() || c.getState_ComponentType()
  );
  const wireCount = (await eda.sch_PrimitiveWire.getAllPrimitiveId()).length;
  log('extract', { comps, wireCount });

  await eda.sch_Document.save();
  try {
    await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 });
  } catch (e) {
    log('waitConsistent', String(e));
  }
  const verbose = await eda.sch_Drc.check(true, false, true);
  const passed = await eda.sch_Drc.check(true, false, false);
  log('drc', {
    passed,
    violationCount: Array.isArray(verbose) ? verbose.length : null,
    violations: Array.isArray(verbose)
      ? verbose.map((v) => v.rule + '(' + v.type + '):' + (v.primitives || []).map((x) => x.name).join('|'))
      : verbose,
  });

  const netFile = await eda.sch_ManufactureData.getNetlistFile('NestCheckProbe_NET', 'Protel2');
  const netText = await netFile.text();
  log('netlist', { name: netFile.name, size: netFile.size, tail: netText.split('\n').slice(-20).join('\n') });

  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  log('bom', { name: bomFile.name, size: bomFile.size, head: bomText.split('\n').slice(0, 10).join('\n') });

  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
