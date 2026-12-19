const steps = [];
const log = (name, data) => steps.push({ name, data });
await new Promise((r) => setTimeout(r, 10000));
const keywords = ['XH-2P', 'XH-3P', 'XH-4P', 'KF301-2P', 'TYPE-C-31-M-12', 'CL10A106KP8NNNC', 'SS34', 'KF128-2P'];
for (const kw of keywords) {
  try {
    const res = await eda.lib_Device.search(kw);
    const list = (res && res.data) || res || [];
    log(kw, (Array.isArray(list) ? list : []).slice(0, 5).map((d) => ({
      name: d.name || d.deviceName || d.title,
      uuid: d.uuid,
      lib: d.libraryUuid || d.libUuid,
    })));
  } catch (e) {
    log(kw, { error: String(e && e.message || e) });
  }
}
return { ok: true, steps };
