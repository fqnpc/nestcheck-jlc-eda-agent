// 哈士奇狗窝监测板一键生成：建工程+放器件+连线+DRC/网表/BOM
// 哈士奇狗窝监测板：建工程 + 放主要器件 + 返回引脚表（连线依据）
const steps = [];
const log = (name, data) => steps.push({ name, data });
try {
  let uuid;
  for (const suffix of ['8', '9', '10', '11']) {
    uuid = await eda.dmt_Project.createProject(
      'HuskyMonitor' + suffix, 'husky-monitor' + suffix, undefined, undefined,
      '哈士奇智能狗窝监测板 NestCheck验收案例', undefined, EDMT_ProjectFileFormat.EPRJ3
    );
    if (uuid) { log('projectName', 'HuskyMonitor' + suffix); break; }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (!uuid) throw new Error('createProject returned undefined after retries');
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
  const pageUuid = board.schematic.page[0].uuid;
  log('ctx', { ...ctx, pageUuid });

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
  // 无源器件：10k 上拉/下拉、100R 栅极电阻、100nF 去耦（竖放，top/bottom 引脚）
  const passives = [
    ['R1', '0603WAF1002T5E', 460, 650], // I2C SDA 上拉
    ['R2', '0603WAF1002T5E', 520, 600], // I2C SCL 上拉
    ['R3', '0603WAF1002T5E', 150, 560], // EN 上拉
    ['R4', '0603WAF1000T5E', 800, 300], // 风扇栅极电阻 100R
    ['R5', '0603WAF1002T5E', 850, 250], // 栅极下拉
    ['C1', 'CC0603KRX7R9BB104', 100, 640], // ESP32 去耦
    ['C2', 'CC0603KRX7R9BB104', 150, 260], // LDO 输入去耦
    ['C3', 'CC0603KRX7R9BB104', 450, 260], // LDO 输出去耦
    ['C4', 'CC0603KRX7R9BB104', 460, 500], // 传感器去耦
  ];
  const passivePins = {};
  for (const [ref, name, x, y] of passives) {
    const r = await eda.sch_SourcePrimitiveComponent.add({
      ...ctx, libraryUuid: LIB, name, x, y, designator: ref, rotation: 90, mirror: false,
    });
    if (!r.ok) throw new Error(ref + ' add: ' + JSON.stringify(r.error));
    const geo = await eda.sch_SourcePin.getGeometry({ ...ctx, primitiveId: r.value.primitiveId });
    if (!geo.ok) throw new Error(ref + ' pins: ' + JSON.stringify(geo.error));
    const pins = geo.value;
    passivePins[ref] = {
      top: pins.reduce((a, b) => (b.y > a.y ? b : a)),
      bottom: pins.reduce((a, b) => (b.y < a.y ? b : a)),
    };
  }
  log('passives', Object.fromEntries(Object.entries(passivePins).map(([k,v])=>[k,{top:[v.top.x,v.top.y],bottom:[v.bottom.x,v.bottom.y]}])));

  // 已放置器件引脚坐标（place.js 实测）
  const P = {
    U1_3V3: [255, 515, 'left'], U1_EN: [255, 505, 'left'],
    U1_RXD0: [255, 495, 'left'], U1_TXD0: [255, 485, 'left'],
    U1_EPAD: [345, 300, 'right'], U1_GND40: [345, 330, 'right'], U1_GND1: [345, 340, 'right'],
    U1_IO21: [345, 490, 'right'], U1_IO20: [345, 500, 'right'], U1_IO19: [345, 510, 'right'],
    U1_IO18: [345, 520, 'right'], U1_IO17: [345, 530, 'right'], U1_IO16: [345, 540, 'right'],
    U1_IO14: [345, 560, 'right'], U1_IO13: [345, 570, 'right'], U1_IO12: [345, 580, 'right'],
    U1_IO11: [345, 590, 'right'], U1_IO10: [345, 600, 'right'], U1_IO9: [345, 610, 'right'],
    U1_IO8: [345, 620, 'right'], U1_IO4: [345, 660, 'right'], U1_IO0: [345, 700, 'right'],
    U2_EP: [680, 660, 'right'], U2_VSS: [680, 650, 'right'], U2_VDD: [680, 640, 'right'],
    U2_SCL: [610, 640, 'left'], U2_SDA: [610, 650, 'left'],
    U3_VDD: [610, 510, 'left'], U3_VSS: [610, 500, 'left'], U3_SDA: [610, 490, 'left'],
    U3_VDDH: [690, 500, 'right'], U3_SCL: [690, 510, 'right'], U3_GND: [650, 540, 'top'],
    U4_TXD: [625, 370, 'left'], U4_RXD: [625, 360, 'left'], U4_OUT: [625, 350, 'left'],
    U4_GND: [625, 340, 'left'], U4_VCC: [625, 330, 'left'],
    U5_VSUP: [835, 685, 'left'], U5_BASE: [835, 675, 'left'], U5_AVDD: [835, 665, 'left'],
    U5_VFB: [835, 655, 'left'], U5_AGND: [835, 645, 'left'], U5_VBG: [835, 635, 'left'],
    U5_INNA: [835, 625, 'left'], U5_INPA: [835, 615, 'left'],
    U5_INNB: [965, 615, 'right'], U5_INPB: [965, 625, 'right'], U5_PD_SCK: [965, 635, 'right'],
    U5_DOUT: [965, 645, 'right'], U5_XI: [965, 665, 'right'], U5_RATE: [965, 675, 'right'],
    U5_DVDD: [965, 685, 'right'],
    U6_GND9: [940, 520, 'right'], U6_CHIPEN: [940, 510, 'right'], U6_VDD: [940, 500, 'right'],
    U6_GND6: [940, 490, 'right'], U6_GND5: [850, 485, 'left'], U6_LR: [850, 495, 'left'],
    U6_WS: [850, 505, 'left'], U6_SD: [850, 515, 'left'], U6_SCK: [850, 525, 'left'],
    Q1_S: [900, 330, 'bottom'], Q1_G: [880, 350, 'left'], Q1_D: [900, 370, 'top'],
    U7_VIN: [260, 210, 'left'], U7_VSS: [260, 200, 'left'], U7_CE: [260, 190, 'left'],
    U7_VOUT: [340, 210, 'right'],
    D1_A: [670, 200, 'right'], D1_K: [630, 200, 'left'],
  };
  // 引脚 -> 网络（IO 分配避开 strapping 脚 IO0/IO3/IO45/IO46）
  const nets = {
    U1_3V3: '3V3', U1_EN: 'EN', U1_RXD0: 'UART0_RX', U1_TXD0: 'UART0_TX',
    U1_EPAD: 'GND', U1_GND40: 'GND', U1_GND1: 'GND',
    U1_IO21: 'HX_DOUT', U1_IO18: 'RADAR_OUT', U1_IO17: 'RADAR_RX', U1_IO16: 'RADAR_TX',
    U1_IO14: 'HX_SCK', U1_IO13: 'MIC_WS', U1_IO12: 'MIC_SCK', U1_IO11: 'MIC_SD',
    U1_IO10: 'FAN_PWM', U1_IO9: 'I2C_SCL', U1_IO8: 'I2C_SDA', U1_IO4: 'LEVEL_ADC',
    U2_EP: 'GND', U2_VSS: 'GND', U2_VDD: '3V3', U2_SCL: 'I2C_SCL', U2_SDA: 'I2C_SDA',
    U3_VDD: '3V3', U3_VSS: 'GND', U3_SDA: 'I2C_SDA', U3_VDDH: '3V3', U3_SCL: 'I2C_SCL', U3_GND: 'GND',
    U4_TXD: 'RADAR_TX', U4_RXD: 'RADAR_RX', U4_OUT: 'RADAR_OUT', U4_GND: 'GND', U4_VCC: '5V',
    U5_VSUP: '5V', U5_AVDD: '3V3', U5_AGND: 'GND', U5_INNA: 'CELL_A_N', U5_INPA: 'CELL_A_P',
    U5_INNB: 'GND', U5_INPB: 'GND', U5_PD_SCK: 'HX_SCK', U5_DOUT: 'HX_DOUT',
    U5_XI: 'GND', U5_RATE: 'GND', U5_DVDD: '3V3',
    U6_GND9: 'GND', U6_CHIPEN: '3V3', U6_VDD: '3V3', U6_GND6: 'GND', U6_GND5: 'GND',
    U6_LR: 'GND', U6_WS: 'MIC_WS', U6_SD: 'MIC_SD', U6_SCK: 'MIC_SCK',
    Q1_S: 'GND', Q1_G: 'FAN_GATE', Q1_D: 'FAN_N',
    U7_VIN: '5V', U7_VSS: 'GND', U7_CE: '5V', U7_VOUT: '3V3',
    D1_A: 'FAN_N', D1_K: 'FAN_12V',
  };
  const passiveNets = {
    R1: ['3V3', 'I2C_SDA'], R2: ['3V3', 'I2C_SCL'], R3: ['3V3', 'EN'],
    R4: ['FAN_PWM', 'FAN_GATE'], R5: ['FAN_GATE', 'GND'],
    C1: ['3V3', 'GND'], C2: ['5V', 'GND'], C3: ['3V3', 'GND'], C4: ['3V3', 'GND'],
  };

  let idx = 0;
  const plan = [];
  const queueStub = (x, y, side, net, pinName) => {
    const len = 15 + (idx++ % 3) * 5;
    const dx = side === 'left' ? -len : side === 'right' ? len : 0;
    const dy = side === 'top' ? len : side === 'bottom' ? -len : 0;
    plan.push({ pinName, net, line: [x, y, x + dx, y + dy], lx: x + dx, ly: y + dy });
  };
  for (const [pin, net] of Object.entries(nets)) {
    const [x, y, side] = P[pin];
    queueStub(x, y, side, net, pin);
  }
  for (const [ref, [topNet, bottomNet]] of Object.entries(passiveNets)) {
    queueStub(passivePins[ref].top.x, passivePins[ref].top.y, 'top', topNet, ref + '.top');
    queueStub(passivePins[ref].bottom.x, passivePins[ref].bottom.y, 'bottom', bottomNet, ref + '.bottom');
  }
  // 预检：标签端点不能落在异网导线段上
  const onSeg = (px, py, [x1, y1, x2, y2]) =>
    px >= Math.min(x1, x2) && px <= Math.max(x1, x2) &&
    py >= Math.min(y1, y2) && py <= Math.max(y1, y2) &&
    (x1 === x2 ? px === x1 : py === y1);
  const collisions = [];
  for (const a of plan) {
    for (const b of plan) {
      if (a !== b && a.net !== b.net && onSeg(a.lx, a.ly, b.line)) {
        collisions.push({ pin: a.pinName, net: a.net, at: [a.lx, a.ly], hits: b.pinName, hitNet: b.net });
      }
    }
  }
  const segHit = (a, b) => {
    const [ax1, ay1, ax2, ay2] = a; const [bx1, by1, bx2, by2] = b;
    if (ax1 === ax2 && bx1 === bx2) return ax1 === bx1 && Math.max(Math.min(ay1, ay2), Math.min(by1, by2)) <= Math.min(Math.max(ay1, ay2), Math.max(by1, by2));
    if (ay1 === ay2 && by1 === by2) return ay1 === by1 && Math.max(Math.min(ax1, ax2), Math.min(bx1, bx2)) <= Math.min(Math.max(ax1, ax2), Math.max(bx1, bx2));
    const v = ax1 === ax2 ? a : b; const h = ax1 === ax2 ? b : a;
    return v[0] >= Math.min(h[0], h[2]) && v[0] <= Math.max(h[0], h[2]) &&
           h[1] >= Math.min(v[1], v[3]) && h[1] <= Math.max(v[1], v[3]);
  };
  for (let i = 0; i < plan.length; i++) {
    for (let j = i + 1; j < plan.length; j++) {
      if (plan[i].net !== plan[j].net && segHit(plan[i].line, plan[j].line)) {
        collisions.push({ pin: plan[i].pinName, net: plan[i].net, hits: plan[j].pinName, hitNet: plan[j].net, kind: 'segment' });
      }
    }
  }
  log('preflight', { stubs: plan.length, collisions });
  if (collisions.length) throw new Error('preflight collisions: ' + JSON.stringify(collisions));
  // 第一批：全部导线
  for (const item of plan) {
    const w = await eda.sch_SourcePrimitiveWire.add({ ...ctx, line: item.line });
    if (!w.ok) throw new Error('wire ' + item.pinName + ' ' + item.net + ': ' + JSON.stringify(w.error));
  }
  await new Promise((r) => setTimeout(r, 3000));
  // 第二批：全部标签，失败只记录
  let labelOk = 0;
  const labelErrors = [];
  for (const item of plan) {
    const l = await eda.sch_SourcePrimitiveAttribute.addNetLabel({ ...ctx, net: item.net, x: item.lx, y: item.ly });
    if (l.ok) labelOk++;
    else labelErrors.push({ pin: item.pinName, net: item.net, at: [item.lx, item.ly], error: l.error });
  }
  log('labels', { labelOk, total: plan.length, labelErrors });
  log('stubs', plan.length);
  log('persist', await eda.sch_SourceDocument.waitForPersistReady({ projectId: ctx.projectId, timeoutMs: 60000 }));

  const tabId = await eda.dmt_EditorControl.openDocument(pageUuid);
  if (tabId) await eda.dmt_EditorControl.waitForDocumentReady(tabId);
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
  const netFile = await eda.sch_ManufactureData.getNetlistFile('HuskyMonitor_NET', 'Protel2');
  const netText = await netFile.text();
  const netsSection = netText.slice(netText.indexOf('('));
  log('netlist', { name: netFile.name, size: netFile.size, nets: netsSection.slice(0, 4000) });
  const bomFile = await eda.sch_ManufactureData.getBomFile('BOM', 'csv');
  const bomText = await bomFile.text();
  log('bom', { name: bomFile.name, size: bomFile.size, head: bomText.split('\n').slice(0, 25).join('\n') });
  return { ok: true, steps };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e), steps };
}
