// NestCheck 探针二：打印当前工程信息原始结构，定位图页 UUID 的真实字段路径
try {
  const p = await eda.dmt_Project.getCurrentProjectInfo();
  return { ok: true, projectInfo: p };
} catch (e) {
  return { ok: false, error: String(e && e.stack ? e.stack : e) };
}
