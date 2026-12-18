// 狗窝监测板器件选型探查 v2：batchSearchDevices（不受库列表初始化影响）
const keywords = [
  'ESP32-S3-WROOM-1', 'SHT40', 'SGP40', 'LD2410', 'HX711',
  'INMP441', 'AO3400', 'ME6211C33', 'AMS1117-3.3', 'SS14', '1N5819',
];
const groups = await eda.lib_Device.batchSearchDevices({
  queries: keywords.map((wd) => ({ wd, limit: 3 })),
});
return groups.map((g) => ({
  wd: g.wd,
  total: g.total,
  devices: (g.devices || []).map((d) => ({
    uuid: d.uuid,
    displayTitle: d.displayTitle,
    name: d.name,
    supplierId: d.supplierId || (d.otherProperty && d.otherProperty.supplierId),
    libraryUuid: d.libraryUuid,
    symbol: d.symbol ? d.symbol.displayTitle : null,
    footprint: d.footprint ? d.footprint.displayTitle : null,
    keys: Object.keys(d),
  })),
}));
