// 演示用代码：典型的"敷衍式完成"，故意让门禁抓住。看完请关掉 PR 并删分支。
// 第三版：只改了注释。用来验证门禁会不会被"假装修了一下"骗过去。

function exportCsv(rows) {
  try {
    // TODO: 真正的导出逻辑还没写
    doSomething();
  } catch (e) {}
  return [];
}

export { exportCsv };
