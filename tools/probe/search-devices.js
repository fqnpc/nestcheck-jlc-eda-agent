// 狗窝监测板器件选型探查：在系统库搜索候选器件，返回名称/立创编号/库UUID
const keywords = [
  'ESP32-S3-WROOM-1',
  'SHT40',
  'SGP40',
  'LD2410',
  'HX711',
  'INMP441',
  'AO3400',
  'ME6211',
  'AMS1117-3.3',
  'SS14',
  '1N5819',
];
const out = {};
for (const kw of keywords) {
  try {
    const items = await eda.lib_Device.search(kw);
    out[kw] = (items || []).slice(0, 5).map((i) => ({
      name: i.name,
      uuid: i.uuid,
      libraryUuid: i.libraryUuid,
      lcsc: i.otherProperty ? i.otherProperty.supplierId : undefined,
    }));
  } catch (e) {
    out[kw] = { error: String(e) };
  }
}
return out;
