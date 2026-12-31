export function renderPanel(html, version, token) {
  const stamp = /^\s*<!--\s*dsh-bridge-ui-version:\s*([\w.-]+)\s*-->/.exec(html);
  const slot = 'window.__DSH_APP_TOKEN__ = "__DSH_APP_TOKEN__";';
  if (stamp && stamp[1] === version && html.includes(slot) && html.indexOf(slot) === html.lastIndexOf(slot)) {
    return html.replace(slot, () => 'window.__DSH_APP_TOKEN__ = ' + JSON.stringify(token) + ';');
  }
  // Older releases have neither a version stamp nor a session initialization slot.
  // Never send a partially functioning settings panel to the host.
  const reason = !html ? '缺少界面文件 / Missing UI bundle'
    : !stamp ? '旧版界面没有版本标记 / Unversioned UI bundle'
    : stamp[1] !== version ? '界面与服务版本不符 / Stale UI bundle'
    : '界面初始化标记异常 / Invalid UI initialization';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <title>DSH Bridge</title></head><body style="font:16px/1.6 system-ui;padding:24px">
    <h2 data-dsh-stale-ui="1">${reason}</h2>
    <p>请安装包含匹配版 dist/app.html 的完整插件包，再重新启用插件。源码用户可在插件目录运行 <code>npm run build:ui</code> 后重新启用。</p>
    <p lang="en">Install the matching prebuilt plugin with dist/app.html and reload it.
    For source installs, run <code>npm run build:ui</code> in the plugin directory and reload.</p></body></html>`;
}
