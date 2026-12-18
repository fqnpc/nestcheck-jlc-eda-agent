// 哈士奇狗窝监测板：建工程 + 放主要器件 + 返回引脚表（连线依据）
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  const uuid = await eda.dmt_Project.createProject(
    'HuskyMonitor', 'husky-monitor', undefined, undefined,
    '哈士奇智能狗窝监测板 NestCheck验收案例', undefined, EDMT_ProjectFileFormat.EPRJ3
  );
  if (!uuid) throw new Error('createProject returned undefined');
  log('createProject', { uuid });
  let opened = false;
  for (let i = 1; i <= 5 && !opened; i++) {
    opened = await eda.dmt_Project.openProject(uuid);
    if (!opened) await new Promise((r) => setTimeout(r, 2000));
  }
  log('openProject', opened);
  log('waitReady', await eda.dmt_Project.waitForReady());
  const schUuid = await eda.dmt_Schematic.createSchematic();
  const pcbUuid = await eda.dmt_Pcb.createPcb();
  const boardName = await eda.dmt_Board.createBoard(schUuid, pcbUuid);
  log('skeleton', { schUuid, pcbUuid, boardName });
  log('waitReady2', await eda.dmt_Project.waitForReady());
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  const board = p.data.find((b) => b.schematic && b.schematic.uuid === schUuid);
  if (!board) throw new Error('board not found in tree');
  const ctx = {
    projectId: p.uuid,
    schematicName: board.schematic.name,
    pageName: board.schematic.page[0].name,
  };
  log('ctx', { ...ctx, pageUuid: board.schematic.page[0].uuid });

  const LIB = '0819f05c4eef4c71ace90d822a990e87';
  const parts = [
    ['U1', 'ESP32-S3-WROOM-1', 300, 500],
    ['U2', 'SHT40-AD1P-R2', 650, 650],
    ['U3', 'SGP40-D-R4', 650, 500],
    ['U4', 'HLK-LD2410C-P', 650, 350],
    ['U5', 'HX711', 900, 650],
    ['U6', 'INMP441ACEZ-R7', 900, 500],
    ['Q1', 'AO3400', 900, 350],
    ['U7', 'ME6211C33M5G', 300, 200],
    ['D1', 'SS14', 650, 200],
  ];
  const placed = {};
  for (const [ref, name, x, y] of parts) {
    const r = await eda.sch_SourcePrimitiveComponent.add({
      ...ctx, libraryUuid: LIB, name, x, y, designator: ref, rotation: 0, mirror: false,
    });
    if (!r.ok) throw new Error(ref + ' ' + name + ' add: ' + JSON.stringify(r.error));
    const id = r.value.primitiveId;
    const geo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId: id });
    if (!geo.ok) throw new Error(ref + ' pins: ' + JSON.stringify(geo.error));
    placed[ref] = {
      id, name,
      pins: geo.value.map((pin) => ({
        n: pin.pinNumber, name: pin.pinName, x: pin.x, y: pin.y, side: pin.side,
      })),
    };
    log('placed_' + ref, placed[ref]);
  }
  log('persist', await eda.sch_SourceDocument.waitForPersistReady({ projectId: ctx.projectId, timeoutMs: 60000 }));
  return { ok: true, projectUuid: uuid, ctx, pageUuid: board.schematic.page[0].uuid, placed, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
